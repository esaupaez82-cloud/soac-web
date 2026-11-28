import OpenAI from 'openai';
import {database,session} from '../lib/m02-providers.js';
import {handleJson,failure} from '../lib/m02-session.js';

export function reportRange(value,now=new Date()) {
  if(!['7','30','90'].includes(value))throw failure(400,'Selecciona un periodo de 7, 30 o 90 días.');
  const today=new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',dateStyle:'short'}).formatToParts(now);
  const parts=Object.fromEntries(today.map(({type,value})=>[type,value]));
  const end=new Date(Date.UTC(Number(parts.year),Number(parts.month)-1,Number(parts.day)+1));
  const start=new Date(end);
  start.setUTCDate(start.getUTCDate()-Number(value));
  return [start.toISOString().slice(0,10),end.toISOString().slice(0,10)];
}

export default function operationsReport(req,res){
  return handleJson(res,async()=>{
    session.requireSetup();
    const actor=await session.get(req);
    if(!['GET','POST'].includes(req.method))throw failure(405,'Método no permitido.');
    if(!actor.write)throw failure(403,'Tu cuenta no tiene acceso a Reportes.');
    const value=new URL(req.url,'http://localhost').searchParams.get('dias')??'30';
    if(req.method==='GET')return readOperationsReport(value);
    session.requireOrigin(req);
    if(!process.env.OPENAI_API_KEY)throw failure(503,'El resumen con IA aún no está configurado.');
    const report=await readOperationsReport(value);
    return {summary:await summarizeOperations(report)};

  });
}

export async function readOperationsReport(value){
  const [start,end]=reportRange(value);
  const {rows}=await database.query(
    `WITH dates AS (
      SELECT $1::date::timestamp AT TIME ZONE 'America/Mexico_City' AS start_at,
             $2::date::timestamp AT TIME ZONE 'America/Mexico_City' AS end_at
    )
    SELECT
      (SELECT count(*)::int FROM soac_m02.audit_events a,dates d WHERE a.action='create' AND a.created_at>=d.start_at AND a.created_at<d.end_at) AS new_cases,
         (SELECT count(*)::int FROM soac_m02.purchase_estimates a,dates d WHERE a.created_at>=d.start_at AND a.created_at<d.end_at) AS purchase_estimates,
         (SELECT count(*)::int FROM soac_m02.financing_quotes a,dates d WHERE a.created_at>=d.start_at AND a.created_at<d.end_at) AS financing_quotes,
         (SELECT count(*)::int FROM soac_m02.document_events a,dates d WHERE a.created_at>=d.start_at AND a.created_at<d.end_at) AS document_events`,
    [start,end]);
  return {start,end,metrics:rows[0]};
}


export async function summarizeOperations(report,client){
  const openai=client??new OpenAI({timeout:12000,maxRetries:0});
  try{
    const reply=await openai.responses.create({
      model:process.env.SOAC_M02_OPENAI_MODEL||'gpt-4.1-mini',
      store:false,max_output_tokens:280,
      instructions:'Resume en español de México la actividad de SOAC en dos o tres frases. Usa solo los conteos recibidos. No inventes importes, tendencias ni causas. La fecha final es exclusiva. Distingue propuestas, cotizaciones y registros documentales de ventas o aprobaciones.',
      input:JSON.stringify(report)
    });
    const summary=reply.output_text?.trim();
    if(!summary||summary.length>1800)throw Error('Invalid summary');
    return summary;
  }catch{
    throw failure(502,'El resumen de IA no está disponible en este momento.');
  }
}
