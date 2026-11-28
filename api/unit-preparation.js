import {randomUUID} from 'node:crypto';
import {GoogleAuth} from 'google-auth-library';
import {database,session} from '../lib/m02-providers.js';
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

const endpoint='https://sheets.googleapis.com/v4/spreadsheets/'+workbook;
const states=new Set(['PENDIENTE','PROGRAMADA','EN PROCESO','TERMINADA','LIBERADA','REQUIERE CORRECCIÓN','CANCELADA']);
const auditHeaders=['ID EVENTO','FECHA CDMX','TIPO EVENTO','MÓDULO / ORIGEN','CLIENTE / OPERACIÓN','FOLIO SOAC','GESTIÓN / HECHO REGISTRADO','NIVEL DE VERIFICACIÓN','SIGUIENTE ACCIÓN / ALERTA','RESPONSABLE','REFERENCIA / EVIDENCIA','CORTE','NOTA DE CONTROL'];

async function sheets(write){
  const raw=process.env.SOAC_M02_IMPORT_GOOGLE_JSON;
  if(!raw)throw failure(503,'No se pudo abrir la fuente de Preparación.');
  const scope='https://www.googleapis.com/auth/spreadsheets'+(write?'':'.readonly');
  if(write)return new GoogleAuth({credentials:JSON.parse(raw),scopes:[scope]}).getClient();
  auth??=new GoogleAuth({credentials:JSON.parse(raw),scopes:[scope]});
  return auth.getClient();
}

async function read(client,range,format='FORMATTED_VALUE'){
  const {data}=await client.request({url:endpoint+'/values/'+encodeURIComponent(range)+'?'+new URLSearchParams({valueRenderOption:format}),timeout:10000});
  return data.values??[];
}

export function preparationTarget(headers,rows,unit,input){
  const {service,previous,state}=input??{};
  if(typeof service!=='string'||!service||service.length>200||typeof previous!=='string'||previous.length>100||!states.has(state)){
    throw failure(400,'Selecciona un servicio y un estado válido.');
  }
  const key=headers.indexOf('Folio Unidad'), ref=headers.indexOf('Folio Servicio');
  const stateCol=headers.indexOf('Estado'), qc=headers.indexOf('Control Calidad');
  if([key,ref,stateCol,qc].some(i=>i<0))throw failure(503,'Los encabezados de Preparación cambiaron.');
  const idx=rows.flatMap((row,i)=>String(row[key]??'').trim()===unit&&String(row[ref]??'').trim()===service?[i]:[]);
  if(idx.length!==1)throw failure(409,'El servicio no identifica un registro único.');
  const current=rows[idx[0]];
  const quality=String(current[qc]??'').trim();
  if(String(current[stateCol]??'').trim()!==previous)throw failure(409,'El estado cambió. Actualiza antes de guardar.');
  if(state==='LIBERADA'&&quality!=='APROBADO')throw failure(409,'Control de Calidad debe estar aprobado antes de liberar.');
  return {rowNumber:idx[0]+5,key,ref,stateCol,qc,quality};
}

export async function probePreparationUpdate(){
  const client=await sheets(false);
  const [headers=[]]=await read(client,'LAVADO_ESTETICA!A4:V4');
  selectServices(headers,[],'ENSAYO');
  await checkAudit(client);
}

async function checkAudit(client){
  const [audit=[]]=await read(client,'BITACORA_GESTIONES_SOAC!A1:M1');
  if(auditHeaders.some((field,i)=>audit[i]!==field))throw failure(503,'Cambió la estructura de la bitácora.');
}

async function updatePreparation(unit,actor,input){
  const db=await database.connect();
  try{
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock($1)',[1559351009]);
    const client=await sheets(true);
    const [headers=[],...rows]=await read(client,'LAVADO_ESTETICA!A4:V');
    const t=preparationTarget(headers,rows,unit,input);
    const range='LAVADO_ESTETICA!A'+t.rowNumber+':V'+t.rowNumber;
    const [latest=[]]=await read(client,range);
    const [formulas=[]]=await read(client,range,'FORMULA');
    if(String(latest[t.key]??'').trim()!==unit||String(latest[t.ref]??'').trim()!==input.service||
       String(latest[t.stateCol]??'').trim()!==input.previous||String(latest[t.qc]??'').trim()!==t.quality||
       String(formulas[t.stateCol]??'').startsWith('=')){
      throw failure(409,'La orden cambió o el estado contiene una fórmula. Actualiza antes de guardar.');
    }
    if(input.state===input.previous)return {ok:true,state:input.state};
    await checkAudit(client);
    const stamp=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Mexico_City',dateStyle:'short',timeStyle:'medium'}).format(new Date());
    const log=[randomUUID(),stamp,'ESTADO DE PREPARACIÓN','M09 Preparación',input.service,unit,
      (input.previous||'Sin estado')+' → '+input.state,'REGISTRADO EN SOAC','Revisar orden de servicio',actor.uid,'LAVADO_ESTETICA fila '+t.rowNumber,'','El cambio actualiza la orden de servicio'];
    const cell=value=>({userEnteredValue:{stringValue:value}});
    await client.request({url:endpoint+':batchUpdate',method:'POST',timeout:10000,data:{requests:[
      {updateCells:{start:{sheetId:843318095,rowIndex:t.rowNumber-1,columnIndex:t.stateCol},
        rows:[{values:[cell(input.state)]}],fields:'userEnteredValue'}},
      {appendCells:{sheetId:211720260,rows:[{values:log.map(cell)}],fields:'userEnteredValue'}}
    ]}});
    const [confirmed=[]]=await read(client,range);
    if(String(confirmed[t.ref]??'').trim()!==input.service||confirmed[t.stateCol]!==input.state){
      throw failure(502,'No se confirmó el cambio. Consulta la orden antes de reintentar.');
    }
    return {ok:true,state:input.state};
  }finally{
    try{await db.query('ROLLBACK');}
    catch(error){db.release(error);throw error;}
    db.release();
  }
}

export default function unitPreparation(req,res){
  return handleJson(res,async()=>{
    session.requireSetup();
    const actor=await session.get(req);
    if(!['GET','POST'].includes(req.method))throw failure(405,'Método no permitido.');
    if(!actor.write)throw failure(403,'Tu cuenta no tiene acceso a Preparación.');
    const unit=new URL(req.url,'http://localhost').searchParams.get('unidad')?.trim();
    if(!unit||unit.length>200)throw failure(400,'Abre Preparación desde una unidad de Inventario.');
    if(req.method==='POST'){
      session.requireOrigin(req);
      if(!req.is('application/json'))throw failure(415,'Formato inválido.');
      return updatePreparation(unit,actor,req.body);
    }
    const [headers=[],...entries]=await read(await sheets(false),'LAVADO_ESTETICA!A4:V');
    return {services:selectServices(headers,entries,unit)};
  });
}
