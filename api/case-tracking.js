import {GoogleAuth} from 'google-auth-library';
import {database,session} from '../lib/m02-providers.js';
import {handleJson,failure} from '../lib/m02-session.js';

const workbook='1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const timeFormat=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Mexico_City',dateStyle:'short',timeStyle:'medium'});
const eventsFromBook=new Map([
  ['REPROGRAMACIÓN DE SEGUIMIENTO',['M07','Fecha de seguimiento actualizada']],
  ['CAMBIO DE ETAPA OPERATIVA',['M07','Etapa de financiamiento actualizada']],
  ['COMPROBANTE REGISTRADO',['M08','Comprobante registrado para revisión']]
]);
let auth;

export function bookTracking(journal,sales,folio){
  const [log=[],...records]=journal;
  const [columns=[],...transactions]=sales;
  if(log[1]!=='FECHA CDMX'||log[2]!=='TIPO EVENTO'||log[5]!=='FOLIO SOAC'||
     columns[0]!=='Folio SOAC'||columns[1]!=='Folio Unidad'){
    throw Error('Invalid workbook headers');
  }
  const events=[];
  for(const row of records){
    if(String(row[5]??'').trim()!==folio)continue;
    const entry=eventsFromBook.get(String(row[2]??'').trim());
    const time=String(row[1]??'').trim();
    if(entry&&/^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2}:\d{2})?$/.test(time)){
      events.push({module:entry[0],label:entry[1],time});
    }
  }
  const units=[...new Set(transactions.filter(row=>String(row[0]??'').trim()===folio)
    .map(row=>String(row[1]??'').trim()).filter(id=>id.length>0&&id.length<=200))];
  return {events,units};
}

async function loadBook(folio){
  const raw=process.env.SOAC_M02_IMPORT_GOOGLE_JSON;
  if(!raw)throw Error('Missing workbook access');
  auth??=new GoogleAuth({credentials:JSON.parse(raw),scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']});
  const client=await auth.getClient();
  const params=new URLSearchParams({valueRenderOption:'FORMATTED_VALUE'});
  params.append('ranges','BITACORA_GESTIONES_SOAC!A1:F');
  params.append('ranges','VENTAS!A4:B');
  const {data}=await client.request({url:'https://sheets.googleapis.com/v4/spreadsheets/'+workbook+'/values:batchGet?'+params,timeout:7000});
  return bookTracking(data.valueRanges?.[0]?.values??[],data.valueRanges?.[1]?.values??[],folio);
}

export default function caseTracking(req,res){
  return handleJson(res,async()=>{
    session.requireSetup();
    const actor=await session.get(req);
    if(req.method!=='GET')throw failure(405,'Método no permitido.');
    if(!actor.write)throw failure(403,'Tu cuenta no tiene permiso de seguimiento integral.');
    const folio=new URL(req.url,'http://localhost').searchParams.get('folio')?.trim();
    if(!folio||folio.length>200)throw failure(400,'Selecciona una ficha en Centro Digital.');
    const {rows:[record]}=await database.query(
      `SELECT id, values_json ->> 4 AS stage, values_json ->> 5 AS next_action, values_json ->> 6 AS responsible
       FROM soac_m02.fichas WHERE folio=$1`,[folio]);
    if(!record)throw failure(404,'La ficha no existe en Centro Digital.');
    const [db,book]=await Promise.all([
      database.query(`SELECT module,label,created_at FROM (
        SELECT 'M02' AS module, CASE action WHEN 'create' THEN 'Ficha creada' ELSE 'Ficha actualizada' END AS label,created_at
        FROM soac_m02.audit_events WHERE ficha_id=$1
        UNION ALL SELECT 'M04','Propuesta de compra guardada',created_at FROM soac_m02.purchase_estimates WHERE ficha_folio=$2
        UNION ALL SELECT 'M05','Cotización guardada',created_at FROM soac_m02.financing_quotes WHERE ficha_folio=$2
        UNION ALL SELECT 'M06','Seguimiento documental registrado',created_at FROM soac_m02.document_events WHERE ficha_folio=$2
      ) AS events ORDER BY created_at DESC LIMIT 100`,[record.id,folio]),
      loadBook(folio).catch(()=>null)
    ]);
    const {id,...current}=record;
    const events=db.rows.map(({module,label,created_at})=>({module,label,time:timeFormat.format(created_at)}));
    events.push(...(book?.events??[]));
    events.sort((first,second)=>second.time.localeCompare(first.time));
    return {current,events:events.slice(0,100),units:book?.units??[],bookAvailable:Boolean(book)};
  });
}

export async function probeTracking(){
  await loadBook('SOAC-FOLIO-DE-ENSAYO');
  await database.query(`SELECT 1 FROM soac_m02.fichas LIMIT 1`);
}
