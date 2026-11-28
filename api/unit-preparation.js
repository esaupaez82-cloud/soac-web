import {GoogleAuth} from 'google-auth-library';
import {session} from '../lib/m02-providers.js';
import {handleJson,failure} from '../lib/m02-session.js';

const workbook='1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const fields=['Folio Servicio','Tipo Servicio','Prioridad','Fecha Solicitud','Fecha Inicio',
  'Fecha Compromiso','Hora Compromiso','Estado','Control Calidad','Regreso a Inventario'];
let auth;

export function selectServices(headers,rows,unit){
  const key=headers.indexOf('Folio Unidad');
  const indexes=fields.map(field=>headers.indexOf(field));
  if(key<0||indexes.some(index=>index<0))throw failure(503,'Los encabezados de Preparación cambiaron.');
  return rows.filter(row=>String(row[key]??'').trim()===unit).map(row=>
    Object.fromEntries(fields.map((field,i)=>[field,String(row[indexes[i]]??'').trim()])));
}

export default function unitPreparation(req,res){
  return handleJson(res,async()=>{
    session.requireSetup();
    const actor=await session.get(req);
    if(req.method!=='GET')throw failure(405,'Método no permitido.');
    if(!actor.write)throw failure(403,'Tu cuenta no tiene acceso a Preparación.');
    const unit=new URL(req.url,'http://localhost').searchParams.get('unidad')?.trim();
    if(!unit||unit.length>200)throw failure(400,'Abre Preparación desde una unidad de Inventario.');
    if(!process.env.SOAC_M02_IMPORT_GOOGLE_JSON)throw failure(503,'No se pudo abrir la fuente de Preparación.');
    auth??=new GoogleAuth({credentials:JSON.parse(process.env.SOAC_M02_IMPORT_GOOGLE_JSON),
      scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']});
    const client=await auth.getClient();
    const range=encodeURIComponent('LAVADO_ESTETICA!A4:V');
    const {data}=await client.request({url:'https://sheets.googleapis.com/v4/spreadsheets/'+workbook+'/values/'+range,timeout:10000});
    const [headers=[],...entries]=data.values??[];
    return {services:selectServices(headers,entries,unit)};
  });
}
