import express from 'express';
import OpenAI from 'openai';
import pg from 'pg';
import { timingSafeEqual } from 'node:crypto';
const {Pool}=pg;
const app=express();
app.use(express.json({limit:'1mb'}));
const hasAI=Boolean(process.env.OPENAI_API_KEY);
const hasDB=Boolean(process.env.DATABASE_URL);
const ai=hasAI?new OpenAI({apiKey:process.env.OPENAI_API_KEY}):null;
const pool=hasDB?new Pool({connectionString:process.env.DATABASE_URL,ssl:{rejectUnauthorized:false}}):null;

const BDC_WRITES_ENABLED=process.env.SOAC_BDC_WRITES_ENABLED==='true';
function opsAuthorized(req){
 const expected=process.env.SOAC_OPS_TOKEN||'';
 const supplied=String(req.headers['x-soac-token']||'');
 const expectedBytes=Buffer.from(expected),suppliedBytes=Buffer.from(supplied);
 if(!expectedBytes.length||expectedBytes.length!==suppliedBytes.length)return false;
 return timingSafeEqual(expectedBytes,suppliedBytes);
}

const RULES=`Eres el asistente comercial digital de AUTOMOTRIZ CLASA® y BDC CLASA. Atiendes cuatro operaciones nuevas de CLASA: COMPRA CONTADO, COMPRA FINANCIAMIENTO, SOLO VENTA, TOMA A CUENTA. Conserva los expedientes históricos de consignación, pero no la ofrezcas ni abras solicitudes nuevas de esa modalidad. Si la compra directa no procede, escala a Dirección; cualquier alternativa externa queda pendiente de autorización y configuración, sin transferir datos. Si faltan datos para distinguirlas, pregunta una vez y usa POR CLASIFICAR.
Compradores: prioriza cita con horarios verificables; una cita propuesta no equivale a cita confirmada. Si no tienes acceso a agenda, ofrece consultar disponibilidad sin confirmar.
Solo venta y toma a cuenta: primero cotejar datos y preparar propuesta comercial autorizada; no ofrecer revisión física hasta cumplir ese requisito. Compra directa desde 2013, sin factura de aseguradora ni vehículos legalizados o con pedimento. No prometer monto ni aceptación.
Responsables: BDC CLASA para atención, clasificación, citas y seguimiento; YANELLI para compra directa y toma a cuenta; ESAU para validaciones, financiamiento y cierre.
No inventes inventario, precio, disponibilidad, citas, aprobación, folio ni registro. Cotización no equivale a validación; viable no equivale a aprobado. Enganche de referencia 35% desde 2012 y 50% hasta 2011, sujeto a condiciones confirmadas.
No solicites INE, estados de cuenta, datos bancarios, contraseñas ni códigos en chat público. No pidas información ya entregada. Documentación por portal privado autorizado únicamente. Respeta NO CONTACTAR; ofrece atención humana. No afirmes que el cliente se registró, ni envíes mensajes o reserves citas por tu cuenta.
Devuelve JSON con intent, operation, vehicle, stage, ownerRole, appointmentNeeded, quoteRequested, viabilityRequested, suggestedReply, nextAction, confidence.`;

function fallback(message=''){
 const m=message.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 let operation='POR CLASIFICAR',intent='CLIENTE_NUEVO',ownerRole='BDC CLASA';
 const quoteRequested=/cotiz|mensual|enganche|precio/.test(m),viabilityRequested=/viable|viabilidad|buro|financ|credito/.test(m);
 if(/no (me |nos )?(contact|escrib|llam|mand|envi)|deje[n]? de (contact|escrib|llam)|darme de baja|no quiero (recibir|mas mensajes)|baja de (publicidad|mensajes)/.test(m))return {intent:'NO_CONTACTAR',operation,vehicle:'',stage:'RESTRICCION_CONTACTO',ownerRole,appointmentNeeded:false,quoteRequested:false,viabilityRequested:false,suggestedReply:'Entendido. Respetaremos tu solicitud de no recibir más comunicaciones.',nextAction:'REGISTRAR RESTRICCION DE CONTACTO Y VERIFICAR',confidence:.9,engine:'SOAC_RULES'};
 if(/toma a cuenta|a cuenta|reciben mi|parte de pago|cambio mi/.test(m)){operation='TOMA A CUENTA';intent='TOMA_A_CUENTA'}
 else if(/consigna|venderlo por mi|ayuden a vender/.test(m)){return {intent:'CONSULTA_CONSIGNACION',operation:'POR CLASIFICAR',vehicle:'',stage:'REVISION_DIRECCION',ownerRole:'ESAU',appointmentNeeded:false,quoteRequested:false,viabilityRequested:false,suggestedReply:'Vamos a revisar tu solicitud con Dirección para confirmar las alternativas disponibles, sin abrir una operación distinta ni prometer una propuesta.',nextAction:'REVISAR SOLICITUD DE CONSIGNACION CON DIRECCION',confidence:.9,engine:'SOAC_RULES'}}
 else if(/vendo|vender mi|solo venta|compran mi|compran autos/.test(m)){operation='SOLO VENTA';intent='SOLO_VENTA'}
 else if(viabilityRequested){operation='COMPRA FINANCIAMIENTO';intent='VIABILIDAD'}
 else if(/contado|pago completo/.test(m)){operation='COMPRA CONTADO';intent='COMPRA_CONTADO'}
 else if(/reagend|otra hora|otro dia/.test(m))intent='REAGENDA';
 else if(/confirm/.test(m)&&/cita/.test(m))intent='CONFIRMACION';
 else if(/cita|visita|conocer|ver el/.test(m))intent='CITA';
 else if(quoteRequested)intent='COTIZACION';
 const seller=['SOLO VENTA','TOMA A CUENTA'].includes(operation);
 const buyer=['COMPRA CONTADO','COMPRA FINANCIAMIENTO'].includes(operation);
 if(seller)ownerRole='YANELLI';else if(viabilityRequested||quoteRequested)ownerRole='ESAU';
 const suggestedReply=seller?'Con gusto revisamos tu operación. Primero analizaremos los datos de tu vehículo y prepararemos una propuesta autorizada antes de coordinar una revisión física.':buyer?'Con gusto te orientamos. Podemos revisar las opciones disponibles y consultar horarios para tu visita. ¿Qué vehículo te interesa?':'Con gusto te atendemos. ¿Buscas comprar de contado, financiar, vender tu auto o tomarlo a cuenta?';
 return {intent,operation,vehicle:'',stage:'CONTACTO',ownerRole,appointmentNeeded:buyer,quoteRequested,viabilityRequested,suggestedReply,nextAction:seller?'COTEJAR DATOS Y PREPARAR PROPUESTA AUTORIZADA':buyer?'CONSULTAR DISPONIBILIDAD Y PROPONER CITA':'CLASIFICAR OPERACION Y COTEJAR HISTORIAL',confidence:.72,engine:'SOAC_RULES'};
}

async function init(){
 if(!pool)return;
 // Official M02 schema must be inspected, never created automatically at startup.
 const result=await pool.query("SELECT tablename FROM pg_catalog.pg_tables WHERE schemaname='public' AND tablename IN ('soac_contacts','soac_agent_events','soac_audit') ORDER BY tablename");
 console.log('SOAC_M02_SCHEMA_READONLY: '+JSON.stringify({knownTables:result.rows.map(x=>x.tablename),automaticDDL:false}));
}

app.get('/health',async(_q,r)=>{let db=false;if(pool){try{await pool.query('select 1');db=true}catch{}}r.json({ok:true,service:'SOAC Core',openai:hasAI,database:db,sheet:Boolean(process.env.SOAC_SHEET_ID),calendar:Boolean(process.env.SOAC_CALENDAR_ID),whatsapp:'pending'});});
// Web clients must use an authenticated server-side gateway, never a browser token.
// No model invocation until explicitly enabled and configured; no customer persistence here.
function agentInput(body){
 if(typeof body?.message!=='string')return null;
 const message=body.message.trim();
 return message.length>0&&message.length<=2000?message:null;
}
function agentOutputValid(x){
 const str=(v,n)=>typeof v==='string'&&v.length<=n;
 return x&&typeof x==='object'&&!Array.isArray(x)&&
 ['COMPRA CONTADO','COMPRA FINANCIAMIENTO','SOLO VENTA','TOMA A CUENTA','POR CLASIFICAR'].includes(x.operation)&&
 ['BDC CLASA','ESAU','YANELLI'].includes(x.ownerRole)&&
 str(x.intent,80)&&str(x.vehicle,200)&&str(x.stage,80)&&str(x.suggestedReply,2500)&&x.suggestedReply.trim().length>0&&
 typeof x.appointmentNeeded==='boolean'&&str(x.nextAction,500)&&
 typeof x.quoteRequested==='boolean'&&typeof x.viabilityRequested==='boolean'&&
 typeof x.confidence==='number'&&Number.isFinite(x.confidence)&&x.confidence>=0&&x.confidence<=1&&
 (!x.appointmentNeeded||['COMPRA CONTADO','COMPRA FINANCIAMIENTO'].includes(x.operation));
}
function protectAgentResult(base,result){
 if(!agentOutputValid(result)||base.operation!=='POR CLASIFICAR'&&result.operation!==base.operation)return base;
 return {...result,engine:'OPENAI'};
}
function privateInput(message){
 const m=message.normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 return /\b[A-Z]{4}\d{6}[HM][A-Z]{5}[A-Z\d]\d\b/i.test(m)||
 /(?:\d[ -]?){16,19}(?!\d)/.test(m)||
 /\b(?:contrasena|password|nip|codigo de seguridad|codigo sms|clabe|numero de cuenta)\s*[:=]\s*\S+/i.test(m);
}
let aiWindowStart=0,aiCalls=0,aiInFlight=0;
function reserveAgentCall(now=Date.now()){
 const configured=Number(process.env.SOAC_AI_REQUESTS_PER_MINUTE||20);
 const limit=Number.isInteger(configured)&&configured>=1&&configured<=60?configured:20;
 if(now-aiWindowStart>=60000){aiWindowStart=now;aiCalls=0}
 if(aiCalls>=limit||aiInFlight>=2)return false;
 aiCalls++;aiInFlight++;return true;
}
app.post('/api/agent',async(q,r)=>{
 if(!opsAuthorized(q))return r.status(401).json({error:'Acceso restringido'});
 const message=agentInput(q.body);
 if(!message)return r.status(400).json({error:'Mensaje inválido o demasiado largo'});
 const base=fallback(message);
 if(base.intent==='NO_CONTACTAR'||base.intent==='CONSULTA_CONSIGNACION')return r.json(base);
 if(privateInput(message))return r.json({...base,suggestedReply:'Para proteger tu información, no compartas identificadores, claves ni datos bancarios en este chat. El equipo te indicará el canal privado autorizado.',nextAction:'ORIENTAR AL CANAL PRIVADO AUTORIZADO',engine:'SOAC_RULES'});
 // Non-persistent classification only; the canonical M02 workflow must verify all writes.
 if(!ai||process.env.SOAC_AI_ENABLED!=='true'||!process.env.OPENAI_MODEL||!reserveAgentCall())return r.json(base);
 try{
  const response=await ai.responses.create({model:process.env.OPENAI_MODEL,input:[{role:'system',content:RULES},{role:'user',content:message}],text:{format:{type:'json_object'}},max_output_tokens:700,store:false},{timeout:12000,maxRetries:0});
  return r.json(protectAgentResult(base,JSON.parse(response.output_text)));
 }catch(_error){return r.json(base)}finally{aiInFlight--}
});
app.post('/api/contacts',async(q,r)=>{if(!opsAuthorized(q))return r.status(401).json({error:'Acceso restringido'});if(!BDC_WRITES_ENABLED)return r.status(503).json({error:'BDC writes disabled pending canonical record verification'});const b=q.body||{};if(!b.folio)return r.status(400).json({error:'folio required'});if(!pool)return r.status(503).json({error:'DATABASE_URL pending'});
 const x=await pool.query(`insert into soac_contacts(folio,client_name,whatsapp,operation,vehicle_interest,stage,status,owner_role,next_action,metadata) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) on conflict(folio) do update set client_name=excluded.client_name,whatsapp=excluded.whatsapp,operation=excluded.operation,vehicle_interest=excluded.vehicle_interest,stage=excluded.stage,status=excluded.status,owner_role=excluded.owner_role,next_action=excluded.next_action,metadata=excluded.metadata,updated_at=now() returning *`,[b.folio,b.clientName||'',b.whatsapp||'',b.operation||'',b.vehicle||'',b.stage||'',b.status||'ACTIVO',b.ownerRole||'',b.nextAction||'',b.metadata||{}]);r.json(x.rows[0])});
app.get('/',(_q,r)=>r.send('<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>SOAC Core</title><style>body{font-family:Arial;background:#09090b;color:#fff;padding:30px}.ok{color:#67df86}.warn{color:#ffd166}</style></head><body><h1>SOAC® CORE · AUTOMOTRIZ CLASA®</h1><p>Backend central para Agente Digital y base de datos.</p><div id="s">Verificando…</div><script>fetch("/health").then(r=>r.json()).then(x=>s.innerHTML="<p class=ok>Servidor: ONLINE</p><p class="+(x.openai?"ok":"warn")+">OpenAI: "+(x.openai?"CONECTADO":"PENDIENTE CLAVE")+"</p><p class="+(x.database?"ok":"warn")+">Base central: "+(x.database?"CONECTADA":"PENDIENTE ENLACE")+"</p><p class="+(x.sheet?"ok":"warn")+">SOAC Sheets: "+(x.sheet?"CONFIGURADO":"PENDIENTE")+"</p><p class="+(x.calendar?"ok":"warn")+">Calendar: "+(x.calendar?"CONFIGURADO":"PENDIENTE")+"</p>")</script></body></html>'));
init().catch((err)=>{console.error('SOAC Core DB initialization failed; HTTP diagnostic service remains available:',err?.code||'DB_INIT_ERROR');}).finally(()=>app.listen(process.env.PORT||10000,()=>console.log('SOAC Core online')));

import {installRecovery} from './recovery.js';installRecovery(app,pool);


