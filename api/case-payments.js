import {GoogleAuth} from 'google-auth-library';
import {database,session} from '../lib/m02-providers.js';
import {failure,handleJson} from '../lib/m02-session.js';
import {paymentSchedule} from '../lib/payment-schedule.js';

const workbook='1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
let auth;

export default function casePayments(req,res){
  return handleJson(res,async()=>{
    session.requireSetup();
    const actor=await session.get(req);
    if(req.method!=='GET')throw failure(405,'Método no permitido.');
    if(!actor.write)throw failure(403,'Tu cuenta no tiene acceso a Pagos y Cobranza.');
    const folio=new URL(req.url,'http://localhost').searchParams.get('folio')?.trim();
    if(!folio||folio.length>200)throw failure(400,'Abre Pagos y Cobranza desde la ficha.');
    const {rows}=await database.query('SELECT 1 FROM soac_m02.fichas WHERE folio=$1',[folio]);
    if(!rows.length)throw failure(404,'El folio de Centro Digital no existe.');
    if(!process.env.SOAC_M02_IMPORT_GOOGLE_JSON)throw failure(503,'No se pudo abrir la fuente operativa.');
    auth??=new GoogleAuth({credentials:JSON.parse(process.env.SOAC_M02_IMPORT_GOOGLE_JSON),
      scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']});
    const client=await auth.getClient();
    const range=encodeURIComponent('PAGOS_COBRANZA!A5:Y');
    const {data}=await client.request({url:'https://sheets.googleapis.com/v4/spreadsheets/'+workbook+'/values/'+range,timeout:10000});
    const [headers=[],...entries]=data.values??[];
    return {payments:paymentSchedule(headers,entries,folio)};
  });
}
