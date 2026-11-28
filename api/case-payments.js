import {randomUUID} from 'node:crypto';
import {GoogleAuth} from 'google-auth-library';
import {database,session} from '../lib/m02-providers.js';
import {failure,handleJson} from '../lib/m02-session.js';
import {paymentSchedule} from '../lib/payment-schedule.js';

const workbook='1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const endpoint='https://sheets.googleapis.com/v4/spreadsheets/'+workbook;
const audit='BITACORA_GESTIONES_SOAC';
const auditHeaders=['ID EVENTO','FECHA CDMX','TIPO EVENTO','MÓDULO / ORIGEN','CLIENTE / OPERACIÓN','FOLIO SOAC','GESTIÓN / HECHO REGISTRADO','NIVEL DE VERIFICACIÓN','SIGUIENTE ACCIÓN / ALERTA','RESPONSABLE','REFERENCIA / EVIDENCIA','CORTE','NOTA DE CONTROL'];
let auth;

async function sheets(write){
  const raw=process.env.SOAC_M02_IMPORT_GOOGLE_JSON;
  if(!raw)throw failure(503,'No se pudo abrir Pagos y Cobranza.');
  const scope='https://www.googleapis.com/auth/spreadsheets'+(write?'':'.readonly');
  if(write)return new GoogleAuth({credentials:JSON.parse(raw),scopes:[scope]}).getClient();
  auth??=new GoogleAuth({credentials:JSON.parse(raw),scopes:[scope]});
  return auth.getClient();
}
async function read(client,range,format='FORMATTED_VALUE'){
  const {data}=await client.request({url:endpoint+'/values/'+encodeURIComponent(range)+'?'+new URLSearchParams({valueRenderOption:format}),timeout:10000});
  return data.values??[];
}

export function receiptTarget(headers,rows,folio,body){
  const {note,proof}=body??{};
  let url;
  try{url=new URL(proof);}catch{}
  const id=url?.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{10,200})(?:\/view)?\/?$/)?.[1];
  if(typeof note!=='string'||!note.trim()||note.length>100||url?.origin!=='https://drive.google.com'||!id){
    throw failure(400,'Selecciona un pagaré y el enlace directo al comprobante de Drive.');
  }
  const key=headers.indexOf('Folio SOAC®'), number=headers.indexOf('Pagaré');
  const proofColumn=headers.indexOf('Comprobante / liga'), review=headers.indexOf('Revisión de evidencia');
  if([key,number,proofColumn,review].some(i=>i<0))throw failure(503,'Los encabezados de Cobranza cambiaron.');
  const match=rows.flatMap((row,index)=>
    String(row[key]??'').trim()===folio&&String(row[number]??'').trim()===note?[index]:[]);
  if(match.length!==1)throw failure(409,'No se encontró un pagaré único para este folio.');
  const row=rows[match[0]], prior=String(row[proofColumn]??'').trim();
  const state=String(row[review]??'').trim().toUpperCase();
  const canonical='https://drive.google.com/file/d/'+id+'/view';
  if((state&&state!=='PENDIENTE')||(prior&&prior!==canonical)){
    throw failure(409,'El comprobante ya fue registrado o revisado. Verifica el pagaré antes de hacer cambios.');
  }
  return {key,number,proofColumn,review,rowNumber:match[0]+6,canonical,prior,state};
}

export async function probePaymentReceipt(){
  const client=await sheets(false);
  const [headers=[]]=await read(client,'PAGOS_COBRANZA!A5:Y5');
  paymentSchedule(headers,[],'ENSAYO');
  const [journal=[]]=await read(client,audit+'!A1:M1');
  if(auditHeaders.some((field,i)=>journal[i]!==field))throw Error('Audit headers changed');
}

async function registerReceipt(folio,uid,input){
  const db=await database.connect();
  try{
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock($1)',[1559351008]);
    const client=await sheets(true);
    const [headers=[],...entries]=await read(client,'PAGOS_COBRANZA!A5:Y');
    const t=receiptTarget(headers,entries,folio,input);
    const range='PAGOS_COBRANZA!A'+t.rowNumber+':Y'+t.rowNumber;
    const [latest=[]]=await read(client,range);
    const [formulas=[]]=await read(client,range,'FORMULA');
    const [journal=[]]=await read(client,audit+'!A1:M1');
    if(auditHeaders.some((field,i)=>journal[i]!==field))throw failure(503,'Cambió la estructura de la bitácora.');
    if(String(latest[t.key]??'').trim()!==folio||String(latest[t.number]??'').trim()!==input.note||
       String(latest[t.proofColumn]??'').trim()!==t.prior||String(latest[t.review]??'').trim().toUpperCase()!==t.state||
       [t.proofColumn,t.review].some(col=>String(formulas[col]??'').startsWith('='))){
      throw failure(409,'El pagaré cambió. Actualiza antes de guardar.');
    }
    if(t.prior===t.canonical&&t.state==='PENDIENTE')return {ok:true};
    const time=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Mexico_City',dateStyle:'short',timeStyle:'medium'}).format(new Date());
    const auditRow=[randomUUID(),time,'COMPROBANTE REGISTRADO','M08 Pagos y Cobranza',input.note,folio,
      'Comprobante recibido para revisión','PENDIENTE','Revisar evidencia con el responsable',uid,t.canonical,'','No altera el cobro verificado'];
    const cell=value=>({userEnteredValue:{stringValue:value}});
    const requests=[[t.proofColumn,t.canonical],[t.review,'PENDIENTE']].map(([column,value])=>({
      updateCells:{start:{sheetId:2011202620,rowIndex:t.rowNumber-1,columnIndex:column},
        rows:[{values:[cell(value)]}],fields:'userEnteredValue'}
    }));
    requests.push({appendCells:{sheetId:211720260,rows:[{values:auditRow.map(cell)}],fields:'userEnteredValue'}});
    await client.request({url:endpoint+':batchUpdate',method:'POST',data:{requests},timeout:10000});
    const [confirmed=[]]=await read(client,range);
    if(confirmed[t.proofColumn]!==t.canonical||confirmed[t.review]!=='PENDIENTE'){
      throw failure(502,'El comprobante no se confirmó. Consulta el pagaré antes de reintentar.');
    }
    return {ok:true};
  }finally{
    try{await db.query('ROLLBACK');}
    catch(error){db.release(error);throw error;}
    db.release();
  }
}

export default function casePayments(req,res){
  return handleJson(res,async()=>{
    session.requireSetup();
    const actor=await session.get(req);
    if(!['GET','POST'].includes(req.method))throw failure(405,'Método no permitido.');
    if(!actor.write)throw failure(403,'Tu cuenta no tiene acceso a Pagos y Cobranza.');
    const folio=new URL(req.url,'http://localhost').searchParams.get('folio')?.trim();
    if(!folio||folio.length>200)throw failure(400,'Indica el folio exacto de Centro Digital o Ventas.');
    const {rows}=await database.query('SELECT 1 FROM soac_m02.fichas WHERE folio=$1',[folio]);
    if(!rows.length){
      const [headers=[],...sales]=await read(await sheets(false),'VENTAS!A4:A');
      if(headers[0]!=='Folio SOAC')throw failure(503,'No se confirmó el encabezado de Ventas.');
      if(!sales.some(row=>String(row[0]??'').trim()===folio)){
        throw failure(404,'El folio no existe en Centro Digital ni en Ventas.');
      }
    }
    if(req.method==='POST'){
      session.requireOrigin(req);
      if(!req.is('application/json'))throw failure(415,'Formato inválido.');
      return registerReceipt(folio,actor.uid,req.body);
    }
    const [headers=[],...entries]=await read(await sheets(false),'PAGOS_COBRANZA!A5:Y');
    return {payments:paymentSchedule(headers,entries,folio)};
  });
}
