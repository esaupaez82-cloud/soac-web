import {GoogleAuth} from 'google-auth-library';
import {database,session} from '../lib/m02-providers.js';
import {failure,handleJson} from '../lib/m02-session.js';

const workbook='1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const fields=['Financiera','Estado Validación','Expediente Completo','Fecha Envío',
  'Estado Informado Financiera','Estado Análisis','Fecha Respuesta','Fecha Próximo Seguimiento','ESTADO FINAL'];
let auth;

export function selectFinancingCases(headers,rows,folio){
  const indexes=fields.map(field=>headers.indexOf(field));
  const key=headers.indexOf('Folio SOAC');
  if(key<0||indexes.some(index=>index<0))throw failure(503,'Los encabezados de Financiamiento cambiaron.');
  return rows.filter(row=>String(row[key]??'').trim()===folio).map(row=>
    Object.fromEntries(fields.map((field,i)=>[field,String(row[indexes[i]]??'').trim()])));
}

export default function financingCase(req,res){
  return handleJson(res,async()=>{
    session.requireSetup();
    const actor=await session.get(req);
    if(req.method!=='GET')throw failure(405,'Método no permitido.');
    if(!actor.write)throw failure(403,'Tu cuenta no tiene acceso a Gestión de Financiamiento.');
    const folio=new URL(req.url,'http://localhost').searchParams.get('folio')?.trim();
    if(!folio||folio.length>200)throw failure(400,'Abre Gestión de Financiamiento desde la ficha.');
    const {rows}=await database.query('SELECT 1 FROM soac_m02.fichas WHERE folio=$1',[folio]);
    if(!rows.length)throw failure(404,'El folio de Centro Digital no existe.');
    if(!process.env.SOAC_M02_IMPORT_GOOGLE_JSON)throw failure(503,'No se pudo abrir la fuente operativa.');
    auth??=new GoogleAuth({credentials:JSON.parse(process.env.SOAC_M02_IMPORT_GOOGLE_JSON),
      scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']});
    const client=await auth.getClient();
    const range=encodeURIComponent('FINANCIAMIENTO!A4:BD');
    const {data}=await client.request({url:'https://sheets.googleapis.com/v4/spreadsheets/'+workbook+'/values/'+range,timeout:10000});
    const [headers=[],...entries]=data.values??[];
    return {cases:selectFinancingCases(headers,entries,folio)};
  });
}
