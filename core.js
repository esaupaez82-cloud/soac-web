import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import OpenAI from 'openai';
import pg from 'pg';
import { installRecovery } from './recovery.js';
const {Pool}=pg;
const app=express();
app.use(express.json({limit:'1mb'}));
const hasAI=Boolean(process.env.OPENAI_API_KEY);
const hasDB=Boolean(process.env.DATABASE_URL);
const ai=hasAI?new OpenAI({apiKey:process.env.OPENAI_API_KEY}):null;
const pool = hasDB ? new Pool({
  connectionString: process.env.DATABASE_URL,
  connectionTimeoutMillis: 2000,
  statement_timeout: 2000,
  query_timeout: 2500,
  max: 4
}) : null;
const apiToken = process.env.SOAC_CORE_API_TOKEN || '';
const schemaChecks = [
  'SELECT id, folio, client_name, whatsapp, operation, vehicle_interest, stage, status, owner_role, next_action, metadata, created_at, updated_at FROM public.soac_contacts LIMIT 0',
  'SELECT id, folio, channel, direction, event_type, message, classification, created_at FROM public.soac_agent_events LIMIT 0',
  'SELECT id, user_name, folio, action, duration_ms, save_ms, metadata, created_at FROM public.soac_audit LIMIT 0'
];

let probe;
let ready = false;
let retryDelay = 1000;
let retryAt = 0;
let retryTimer;

function logDatabaseError(context, error) {
  const code = /^[A-Z0-9_]{2,30}$/.test(error?.code ?? '') ? error.code : 'DB_UNAVAILABLE';
  console.error(JSON.stringify({ service: 'SOAC Core', context, code }));
}

function checkDatabase() {
  if (!pool || Date.now() < retryAt) return Promise.resolve(false);
  if (probe) return probe;
  probe = (async () => {
    try {
      if (ready) {
        await pool.query('SELECT 1');
      } else {
        for (const sql of schemaChecks) await pool.query(sql);
        const { rows: [permissions] } = await pool.query(
          "SELECT has_table_privilege('public.soac_contacts','INSERT') AND has_table_privilege('public.soac_contacts','UPDATE') AND has_table_privilege('public.soac_agent_events','INSERT') AND has_sequence_privilege(pg_get_serial_sequence('public.soac_contacts','id'),'USAGE') AND has_sequence_privilege(pg_get_serial_sequence('public.soac_agent_events','id'),'USAGE') AND EXISTS (SELECT 1 FROM pg_index WHERE indrelid='public.soac_contacts'::regclass AND indisunique AND indpred IS NULL AND indnkeyatts=1 AND indkey[0]=(SELECT attnum FROM pg_attribute WHERE attrelid='public.soac_contacts'::regclass AND attname='folio')) AS allowed"
        );
        if (!permissions.allowed) throw Object.assign(new Error('Schema or grants incompatible'), { code: 'DB_SCHEMA_INCOMPATIBLE' });
        console.info('SOAC Core: PostgreSQL listo');
      }
      ready = true;
      retryAt = 0;
      retryDelay = 1000;
      return true;
    } catch (error) {
      ready = false;
      logDatabaseError('readiness', error);
      retryAt = Date.now() + retryDelay;
      clearTimeout(retryTimer);
      retryTimer = setTimeout(() => {
        retryAt = 0;
        void checkDatabase();
      }, retryDelay).unref();
      retryDelay = Math.min(retryDelay * 2, 30000);
      return false;
    }
  })().finally(() => { probe = undefined; });
  return probe;
}

pool?.on('error', error => {
  ready = false;
  logDatabaseError('idle_connection', error);
});

function requireApiToken(req, res, next) {
  if (!apiToken) return res.status(503).json({ error: 'Core API sin configurar' });
  const supplied = Buffer.from(req.get('authorization') || '');
  const expected = Buffer.from('Bearer ' + apiToken);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ error: 'Acceso restringido' });
  }
  next();
}

async function requireDatabase(_req, res, next) {
  if (!await checkDatabase()) return res.status(503).json({ error: 'Base central no disponible' });
  next();
}

const RULES=`Eres el Agente Digital SOAC® de Automotriz CLASA®. Regla superior: LA CITA ES PRIMERO.
No inventes datos, horarios, disponibilidad, aprobaciones ni precios.
Una cita solo se confirma cuando el cliente acepta día y hora concretos.
No pidas INE ni correo para cotizar o agendar.
Cotización o viabilidad -> ESAU. Solo venta/compra directa/toma a cuenta -> YANELLI.
Citas/reagendas/confirmaciones -> VIANEY. Cierre/validación final -> ESAU.
Devuelve JSON con intent, operation, vehicle, stage, ownerRole, appointmentNeeded, quoteRequested, viabilityRequested, suggestedReply, nextAction, confidence.`;

function fallback(message=''){
 const m=message.toLowerCase(); let intent='CLIENTE_NUEVO',ownerRole='VIANEY',operation='POR DEFINIR';
 const quoteRequested=/cotiz|mensual|enganche|precio/.test(m), viabilityRequested=/viable|viabilidad|bur[oó]|financ|cr[eé]dito/.test(m);
 if(/reagend|otra hora|otro d[ií]a/.test(m)) intent='REAGENDA';
 else if(/confirm/.test(m)&&/cita/.test(m)) intent='CONFIRMACION';
 else if(/cita|visita|conocer|ver el/.test(m)) intent='CITA';
 else if(/vendo|vender mi|solo venta/.test(m)){intent='SOLO_VENTA';ownerRole='YANELLI';operation='SOLO VENTA'}
 else if(/toma a cuenta|reciben mi|cambio mi/.test(m)){intent='TOMA_A_CUENTA';ownerRole='YANELLI';operation='TOMA A CUENTA'}
 else if(quoteRequested){intent='COTIZACION';ownerRole='ESAU'}
 else if(viabilityRequested){intent='VIABILIDAD';ownerRole='ESAU';operation='COMPRA FINANCIAMIENTO'}
 return {intent,operation,vehicle:'',stage:'CONTACTO',ownerRole,appointmentNeeded:intent!=='SOLO_VENTA',quoteRequested,viabilityRequested,suggestedReply:intent==='SOLO_VENTA'?'Gracias. Yanelli revisará tu vehículo. Compártenos marca, modelo, año, kilometraje y tipo de factura.':'Con gusto te ayudamos. ¿Qué día y horario te funciona mejor entre 10:00 y 17:00?',nextAction:intent==='SOLO_VENTA'?'REVISAR OPERACIÓN':'LLEVAR A CITA',confidence:.72,engine:'SOAC_RULES'};
}

app.get('/health', async (_req, res) => {
  const database = await checkDatabase();
  const ok = database && Boolean(apiToken);
  res.set('Cache-Control', 'no-store').status(ok ? 200 : 503).json({
    ok, service: 'SOAC Core', database, apiConfigured: Boolean(apiToken),
    openai: hasAI, sheet: Boolean(process.env.SOAC_SHEET_ID),
    calendar: Boolean(process.env.SOAC_CALENDAR_ID), whatsapp: 'pending'
  });
});
app.post('/api/agent', requireApiToken, requireDatabase, async(q,r)=>{const b=q.body||{},message=typeof b.message==='string'?b.message.trim():'';if(!message)return r.status(400).json({error:'message required'});let result;
 try{if(ai){const resp=await ai.responses.create({model:process.env.OPENAI_MODEL||'gpt-5.6-luna',input:[{role:'system',content:RULES},{role:'user',content:message}],text:{format:{type:'json_object'}}});result=JSON.parse(resp.output_text);result.engine='OPENAI'}else result=fallback(message);
 await pool.query(`insert into public.soac_agent_events(folio,channel,direction,event_type,message,classification) values($1,'web','in','classified',$2,$3)`,[b.folio||null,message,result])
 r.json(result)}catch(e){logDatabaseError('agent_request', e);r.status(503).json({error:'No se pudo completar la gestión'})}});
app.post('/api/contacts', requireApiToken, requireDatabase, async(q,r)=>{const b=q.body||{};if(typeof b.folio!=='string'||!b.folio.trim())return r.status(400).json({error:'folio required'});
 const x=await pool.query(`insert into public.soac_contacts(folio,client_name,whatsapp,operation,vehicle_interest,stage,status,owner_role,next_action,metadata) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict(folio) do update set client_name=excluded.client_name,whatsapp=excluded.whatsapp,operation=excluded.operation,vehicle_interest=excluded.vehicle_interest,stage=excluded.stage,status=excluded.status,owner_role=excluded.owner_role,next_action=excluded.next_action,metadata=excluded.metadata,updated_at=now() returning *`,[b.folio,b.clientName||'',b.whatsapp||'',b.operation||'',b.vehicle||'',b.stage||'',b.status||'ACTIVO',b.ownerRole||'',b.nextAction||'',b.metadata||{}]);r.json(x.rows[0])});
app.get('/',(_q,r)=>r.send('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SOAC Core</title><style>body{font-family:Arial;background:#09090b;color:#fff;padding:30px}.ok{color:#67df86}.warn{color:#ffd166}</style></head><body><h1>SOAC® CORE · AUTOMOTRIZ CLASA®</h1><p>Backend central para Agente Digital y base de datos.</p><div id="s">Verificando…</div><script>fetch("/health").then(r=>r.json()).then(x=>s.innerHTML="<p class=ok>Servidor: "+(x.ok?"LISTO":"NO DISPONIBLE")+"</p><p class="+(x.openai?"ok":"warn")+">OpenAI: "+(x.openai?"CONFIGURADO":"PENDIENTE CLAVE")+"</p><p class="+(x.database?"ok":"warn")+">Base central: "+(x.database?"CONECTADA":"PENDIENTE ENLACE")+"</p><p class="+(x.sheet?"ok":"warn")+">SOAC Sheets: "+(x.sheet?"CONFIGURADO":"PENDIENTE")+"</p><p class="+(x.calendar?"ok":"warn")+">Calendar: "+(x.calendar?"CONFIGURADO":"PENDIENTE")+"</p>")</script></body></html>'));
installRecovery(app, pool);
app.use((error, _req, res, next) => {
  if (res.headersSent) return next(error);
  logDatabaseError('request', error);
  res.status(503).json({ error: 'No se pudo completar la operación' });
});

const server = app.listen(process.env.PORT || 10000, '0.0.0.0', () => {
  console.info('SOAC Core: HTTP disponible');
  void checkDatabase();
});
process.once('SIGTERM', () => {
  clearTimeout(retryTimer);
  server.close(() => { void pool?.end(); });
});
