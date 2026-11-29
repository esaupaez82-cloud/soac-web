import {randomUUID} from 'node:crypto';
import {GoogleAuth} from 'google-auth-library';
import {database,session} from '../lib/m02-providers.js';
import {failure,handleJson} from '../lib/m02-session.js';

const workbook='1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const endpoint='https://sheets.googleapis.com/v4/spreadsheets/'+workbook;
const dateField='Fecha Próximo Seguimiento';
const stageField='Estado Análisis';
const stages=['PENDIENTE','EN ANÁLISIS','REQUIERE INFORMACIÓN'];
const auditTitle='BITACORA_GESTIONES_SOAC';
const auditFields=['ID EVENTO','FECHA CDMX','TIPO EVENTO','MÓDULO / ORIGEN','CLIENTE / OPERACIÓN','FOLIO SOAC','GESTIÓN / HECHO REGISTRADO','NIVEL DE VERIFICACIÓN','SIGUIENTE ACCIÓN / ALERTA','RESPONSABLE','REFERENCIA / EVIDENCIA','CORTE','NOTA DE CONTROL'];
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

async function read(client,range,format='FORMATTED_VALUE'){
  const {data}=await client.request({url:endpoint+'/values/'+encodeURIComponent(range)+'?'+new URLSearchParams({valueRenderOption:format}),
    timeout:10000});
  return data.values??[];
}

export function followupTarget(headers,rows,folio,input){
  const {lender,previous,date,stage,action}=input??{};
  const stageChange=action==='stage';
  if(action!==undefined&&!stageChange)throw failure(400,'Acción de seguimiento inválida.');
  if(stageChange&&(!stages.includes(stage)||!['',...stages].includes(previous)))throw failure(400,'Selecciona una etapa operativa válida.');
  const time=typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)?Date.parse(date+'T00:00:00Z'):NaN;
  if(typeof lender!=='string'||!lender.trim()||lender.length>200||typeof previous!=='string'||previous.length>100||
     (!stageChange&&(!Number.isFinite(time)||new Date(time).toISOString().slice(0,10)!==date||date<'2000-01-01'||date>'2100-12-31'))){
    throw failure(400,'Indica una financiera y una fecha de seguimiento válida.');
  }
  const key=headers.indexOf('Folio SOAC'), name=headers.indexOf('Financiera'), column=headers.indexOf(stageChange?stageField:dateField);
  if(key<0||name<0||column<0)throw failure(503,'Los encabezados de Financiamiento cambiaron.');
  const matches=rows.flatMap((row,index)=>String(row[key]??'').trim()===folio&&String(row[name]??'').trim()===lender?[index]:[]);
  if(matches.length!==1)throw failure(409,'El seguimiento no identifica una operación única.');
  const index=matches[0];
  const current=String(rows[index][column]??'').trim();
  if(current!==previous)throw failure(409,'La fecha cambió. Actualiza antes de guardar.');
  return {rowNumber:index+5,column,key,name,date,serial:time/86400000+25569,stageChange,value:stageChange?stage:time/86400000+25569};
}

function verifyAudit(headers) {
  if(auditFields.some((field,i)=>headers?.[i]!==field))throw failure(503,'La estructura de la bitácora cambió.');
}

export async function probeFinancingFollowup(){
  const client=await sheets(false);
  const [headers]=await read(client,'FINANCIAMIENTO!A4:BD4');
  const [audit]=await read(client,auditTitle+'!A1:M1');
  selectFinancingCases(headers??[],[],'ENSAYO');
  verifyAudit(audit);
}

async function sheets(write){
  const credentials=process.env.SOAC_M02_IMPORT_GOOGLE_JSON;
  if(!credentials)throw failure(503,'No se pudo abrir la fuente operativa.');
  const scope='https://www.googleapis.com/auth/spreadsheets'+(write?'':'.readonly');
  if(write)return new GoogleAuth({credentials:JSON.parse(credentials),scopes:[scope]}).getClient();
  auth??=new GoogleAuth({credentials:JSON.parse(credentials),scopes:[scope]});
  return auth.getClient();
}

async function updateFollowup(folio,actor,input){
  const connection=await database.connect();
  try{
    await connection.query('BEGIN');
    await connection.query('SELECT pg_advisory_xact_lock($1)',[1559351007]);
    const client=await sheets(true);
    const [headers=[],...entries]=await read(client,'FINANCIAMIENTO!A4:BD');
    const target=followupTarget(headers,entries,folio,input);
    const range='FINANCIAMIENTO!A'+target.rowNumber+':BD'+target.rowNumber;
    const [audit]=await read(client,auditTitle+'!A1:M1');
    verifyAudit(audit);
    const [latest=[]]=await read(client,range);
    const [formulas=[]]=await read(client,range,'FORMULA');
    if(String(latest[target.key]??'').trim()!==folio||String(latest[target.name]??'').trim()!==input.lender||
       String(latest[target.column]??'').trim()!==input.previous||String(formulas[target.column]??'').startsWith('=')){
      throw failure(409,'La fila cambió o la fecha proviene de una fórmula.');
    }
    const [before=[]]=await read(client,range,'UNFORMATTED_VALUE');
    if(before[target.column]===target.value)return {ok:true,date:target.date,display:input.previous};
    const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Mexico_City',dateStyle:'short',timeStyle:'medium'}).format(new Date());
    const log=[randomUUID(),time,target.stageChange?'CAMBIO DE ETAPA OPERATIVA':'REPROGRAMACIÓN DE SEGUIMIENTO','M07 Financiamiento',input.lender,folio,
      (target.stageChange?'Etapa':'Fecha')+' anterior: '+(input.previous||'sin registro')+' · Nuevo valor: '+(target.stageChange?target.value:target.date),
      'REGISTRADO EN SOAC',target.stageChange?'Revisar siguiente acción':'Seguimiento programado para '+target.date,actor.uid,'FINANCIAMIENTO fila '+target.rowNumber,'','Seguimiento operativo sin cambio de dictamen'];
    const cell=target.stageChange?{userEnteredValue:{stringValue:target.value}}:
      {userEnteredValue:{numberValue:target.value},userEnteredFormat:{numberFormat:{type:'DATE',pattern:'dd/mm/yyyy'}}};
    await client.request({url:endpoint+':batchUpdate',method:'POST',timeout:10000,data:{requests:[
      {updateCells:{start:{sheetId:1006,rowIndex:target.rowNumber-1,columnIndex:target.column},
        rows:[{values:[cell]}],fields:target.stageChange?'userEnteredValue':'userEnteredValue,userEnteredFormat.numberFormat'}},
      {appendCells:{sheetId:211720260,rows:[{values:log.map(value=>({userEnteredValue:{stringValue:value}}))}],fields:'userEnteredValue'}}
    ]}});
    const [verified=[]]=await read(client,range,'UNFORMATTED_VALUE');
    if(String(verified[target.key]??'').trim()!==folio||verified[target.column]!==target.value){
      throw failure(502,'No se confirmó el cambio. Consulta el seguimiento antes de reintentar.');
    }
    const [formatted=[]]=await read(client,range);
    return {ok:true,date:target.date,display:String(formatted[target.column]??'').trim()};
  }finally{
    try{await connection.query('ROLLBACK');}
    catch(error){connection.release(error);throw error;}
    connection.release();
  }
}

export default function financingCase(req,res){
  return handleJson(res,async()=>{
    session.requireSetup();
    const actor=await session.get(req);
    if(!['GET','POST'].includes(req.method))throw failure(405,'Método no permitido.');
    if(!actor.write)throw failure(403,'Tu cuenta no tiene acceso a Gestión de Financiamiento.');
    const folio=new URL(req.url,'http://localhost').searchParams.get('folio')?.trim();
    if(!folio||folio.length>200)throw failure(400,'Abre Gestión de Financiamiento desde la ficha.');
    const {rows}=await database.query('SELECT 1 FROM soac_m02.fichas WHERE folio=$1',[folio]);
    if(!rows.length)throw failure(404,'El folio de Centro Digital no existe.');
    if(req.method==='POST'){
      session.requireOrigin(req);
      if(!req.is('application/json'))throw failure(415,'Formato inválido.');
      return updateFollowup(folio,actor,req.body);
    }
    const [headers=[],...entries]=await read(await sheets(false),'FINANCIAMIENTO!A4:BD');
    return {cases:selectFinancingCases(headers,entries,folio),stages};
  });
}
