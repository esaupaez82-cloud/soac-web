import {createHmac,timingSafeEqual} from 'node:crypto';
import {failure,handleJson} from './m02-session.js';

// New integrations deny access until explicit UID assignments have been approved.
// No change to existing production roles is implied by this module.
export function authorizedCase(actor,folio,assignments,supervisors){
  return Boolean(actor?.uid&&typeof folio==='string'&&folio.length>0&&folio.length<=200&&
    (supervisors.has(actor.uid)||assignments.some(a=>a.uid===actor.uid&&a.folio===folio)));
}
export function mexicoPhone(value){
  const s=String(value??'').trim(),d=s.replace(/\D/g,'');
  return /^\+?[0-9 ()-]{10,32}$/.test(s)&&/^(521?)?\d{10}$/.test(d)?d.slice(-10):null;
}
function equal(a,b){
  if(typeof a!=='string'||typeof b!=='string')return false;
  const x=Buffer.from(a),y=Buffer.from(b);
  return x.length===y.length&&timingSafeEqual(x,y);
}
export function signatureValid(raw,header,secret){
  if(typeof secret!=='string'||secret.length<16||!Buffer.isBuffer(raw)||!/^sha256=[a-f0-9]{64}$/.test(header??''))return false;
  return equal(header,'sha256='+createHmac('sha256',secret).update(raw).digest('hex'));
}
export function extractInbound(body,phoneId){
  if(body?.object!=='whatsapp_business_account'||typeof phoneId!=='string'||!phoneId)return [];
  const result=[];
  for(const entry of Array.isArray(body.entry)?body.entry:[]){
    for(const change of Array.isArray(entry?.changes)?entry.changes:[]){
      const value=change?.value;
      if(change?.field!=='messages'||value?.metadata?.phone_number_id!==phoneId)continue;
      for(const message of Array.isArray(value.messages)?value.messages:[]){
        const phone=mexicoPhone(message?.from),id=message?.id,rawTime=String(message?.timestamp??'');
        if(!phone||typeof id!=='string'||!id.startsWith('wamid.')||id.length>300||!/^\d{10}$/.test(rawTime))continue;
        const time=new Date(Number(rawTime)*1000);
        if(!Number.isFinite(time.getTime()))continue;
        const type=String(message.type??'').slice(0,30);
        const text=type==='text'&&typeof message.text?.body==='string'?message.text.body.slice(0,4096):null;
        // Attachments are acknowledged by type only; download is not authorized here.
        result.push({id,phone,type,text,time:time.toISOString()});
      }
    }
  }
  return result;
}
export function prepareFinanceEvidence(input){
  const lender=String(input?.lender??'').trim(),externalFolio=String(input?.externalFolio??'').trim(),response=String(input?.response??'').trim(),evidence=String(input?.evidence??'').trim();
  if(!['RapidAuto','Atria','Kuna','CLASA'].includes(lender)||!externalFolio||externalFolio.length>150||!response||response.length>3000||!evidence||evidence.length>500)throw failure(400,'Completa financiera, folio, respuesta literal y referencia de evidencia.');
  if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(input?.requestId??''))throw failure(400,'Identificador de registro inválido.');
  return {requestId:input.requestId,lender,externalFolio,response,evidence};
}
const schema=`
CREATE TABLE IF NOT EXISTS soac_m02.case_assignments (
 folio text NOT NULL REFERENCES soac_m02.fichas(folio), uid text NOT NULL CHECK(length(uid)>0),
 assigned_at timestamptz NOT NULL DEFAULT now(), assigned_by text NOT NULL CHECK(length(assigned_by)>0),
 PRIMARY KEY(folio,uid)
);
CREATE TABLE IF NOT EXISTS soac_m02.whatsapp_inbound (
 provider_id text PRIMARY KEY, folio text NOT NULL REFERENCES soac_m02.fichas(folio),
 phone text NOT NULL, message_type text NOT NULL, message_text text,
 provider_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS whatsapp_inbound_folio ON soac_m02.whatsapp_inbound(folio,provider_at DESC);
CREATE TABLE IF NOT EXISTS soac_m02.finance_evidence (
 id uuid PRIMARY KEY, folio text NOT NULL REFERENCES soac_m02.fichas(folio),
 actor_uid text NOT NULL, lender text NOT NULL, external_folio text NOT NULL,
 response text NOT NULL, evidence_ref text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS finance_evidence_folio ON soac_m02.finance_evidence(folio,recorded_at DESC);
REVOKE ALL ON soac_m02.case_assignments,soac_m02.whatsapp_inbound,soac_m02.finance_evidence FROM PUBLIC;
`;
export function installCaseIntegrations(app,{database,session,raw,json,env=process.env}){
  let readyPromise;
  const enabled=()=>env.SOAC_CASE_INTEGRATIONS_ENABLED==='true';
  const supervisors=()=>new Set(String(env.SOAC_CASE_SUPERVISOR_UIDS??'').split(',').map(x=>x.trim()).filter(Boolean));
  const ready=()=>readyPromise??=(database.query(schema).catch(e=>{readyPromise=undefined;throw e;}));
  const whatsappReady=()=>enabled()&&env.SOAC_WA_RECEIVE_ENABLED==='true'&&
     typeof env.WHATSAPP_APP_SECRET==='string'&&env.WHATSAPP_APP_SECRET.length>=16&&
     Boolean(env.WHATSAPP_VERIFY_TOKEN&&env.WHATSAPP_PHONE_NUMBER_ID);
  async function caseAccess(req){
    if(!enabled())throw failure(503,'Integración aún no habilitada.');
    session.requireSetup();
    const actor=await session.get(req);
    const folio=new URL(req.url,'http://localhost').searchParams.get('folio')?.trim();
    if(!folio||folio.length>200)throw failure(400,'Folio inválido.');
    await ready();
    const {rows}=await database.query('SELECT uid,folio FROM soac_m02.case_assignments WHERE uid=$1 AND folio=$2',[actor.uid,folio]);
    if(!authorizedCase(actor,folio,rows,supervisors()))throw failure(403,'No tienes acceso a esta ficha.');
    const exists=await database.query('SELECT 1 FROM soac_m02.fichas WHERE folio=$1',[folio]);
    if(!exists.rows.length)throw failure(404,'Ficha inexistente.');
    return {actor,folio};
  }
  app.get('/api/whatsapp/webhook',(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!whatsappReady())return res.sendStatus(503);
    if(req.query['hub.mode']!=='subscribe'||!equal(req.query['hub.verify_token'],env.WHATSAPP_VERIFY_TOKEN)||typeof req.query['hub.challenge']!=='string')return res.sendStatus(403);
    return res.type('text/plain').send(req.query['hub.challenge']);
  });
  app.post('/api/whatsapp/webhook',raw({type:'application/json',limit:'256kb'}),async(req,res)=>{
    res.set('Cache-Control','no-store');
    if(!whatsappReady())return res.sendStatus(503);
    if(!signatureValid(req.body,req.headers['x-hub-signature-256'],env.WHATSAPP_APP_SECRET))return res.sendStatus(401);
    let payload;try{payload=JSON.parse(req.body.toString('utf8'));}catch{return res.sendStatus(400);}
    try{
      await ready();
      for(const m of extractInbound(payload,env.WHATSAPP_PHONE_NUMBER_ID)){
        // Insert only if a canonical phone belongs to exactly one current ficha.
        // Unmatched messages are not attached or exposed to another customer.
        await database.query(`INSERT INTO soac_m02.whatsapp_inbound(provider_id,folio,phone,message_type,message_text,provider_at)
          SELECT $1,folio,$2,$3,$4,$5 FROM soac_m02.fichas WHERE phone=$2
          AND (SELECT count(*) FROM soac_m02.fichas WHERE phone=$2)=1
          ON CONFLICT(provider_id) DO NOTHING`,[m.id,m.phone,m.type,m.text,m.time]);
      }
      return res.sendStatus(200);
    }catch{return res.sendStatus(503);}
  });
  app.get('/api/bdc/conversation',(req,res)=>handleJson(res,async()=>{
    const {actor,folio}=await caseAccess(req);
    if(!whatsappReady())return {state:'not_configured',messages:[]};
    const {rows}=await database.query(`SELECT w.provider_id,w.message_type,w.message_text,w.provider_at,w.received_at
       FROM soac_m02.whatsapp_inbound w JOIN soac_m02.fichas f ON f.folio=w.folio AND f.phone=w.phone
       WHERE w.folio=$1 AND ($2::boolean OR EXISTS(SELECT 1 FROM soac_m02.case_assignments a WHERE a.folio=w.folio AND a.uid=$3))
       ORDER BY w.provider_at DESC,w.provider_id DESC LIMIT 100`,[folio,supervisors().has(actor.uid),actor.uid]);
    return {state:'inbound_only',messages:rows};
  }));
  app.get('/api/bdc/finance-evidence',(req,res)=>handleJson(res,async()=>{
    const {actor,folio}=await caseAccess(req);
    const {rows}=await database.query(`SELECT lender,external_folio,response,evidence_ref,recorded_at
       FROM soac_m02.finance_evidence e WHERE folio=$1 AND ($2::boolean OR EXISTS(SELECT 1 FROM soac_m02.case_assignments a WHERE a.folio=e.folio AND a.uid=$3))
       ORDER BY recorded_at DESC LIMIT 50`,[folio,supervisors().has(actor.uid),actor.uid]);
    return {source:'manual_operator_evidence',entries:rows};
  }));
  app.post('/api/bdc/finance-evidence',json({limit:'16kb'}),async(req,res)=>handleJson(res,async()=>{
    const {actor,folio}=await caseAccess(req);session.requireOrigin(req);
    if(!actor.write)throw failure(403,'Cuenta de consulta.');
    if(!req.is('application/json'))throw failure(415,'Formato inválido.');
    const x=prepareFinanceEvidence(req.body);
    const {rows}=await database.query(`INSERT INTO soac_m02.finance_evidence(id,folio,actor_uid,lender,external_folio,response,evidence_ref)
       SELECT $1,$2,$3,$4,$5,$6,$7 WHERE ($8::boolean OR EXISTS(SELECT 1 FROM soac_m02.case_assignments WHERE folio=$2 AND uid=$3))
       ON CONFLICT(id) DO UPDATE SET id=EXCLUDED.id WHERE finance_evidence.folio=EXCLUDED.folio AND finance_evidence.actor_uid=EXCLUDED.actor_uid
       AND finance_evidence.lender=EXCLUDED.lender AND finance_evidence.external_folio=EXCLUDED.external_folio
       AND finance_evidence.response=EXCLUDED.response AND finance_evidence.evidence_ref=EXCLUDED.evidence_ref
       RETURNING id,recorded_at`,[x.requestId,folio,actor.uid,x.lender,x.externalFolio,x.response,x.evidence,supervisors().has(actor.uid)]);
    if(!rows.length)throw failure(409,'Registro no confirmado; revisa folio y permisos.');
    return {ok:true,source:'manual_operator_evidence',...rows[0]};
  }));
}
