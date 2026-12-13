import {failure,handleJson} from './m02-session.js';

// Scope enforcement is intentionally opt-in until supervisor UIDs and
// every required assignment have been verified against the official roster.
const enabled=env=>env.SOAC_CASE_SCOPE_ENFORCED==='true';
const ids=v=>new Set(String(v??'').split(',').map(x=>x.trim()).filter(Boolean));
const casePaths=new Set(['/api/seguimiento','/api/cotizaciones','/api/propuestas-compra','/api/expediente','/api/gestion-financiamiento','/api/pagos-cobranza']);
const publicPaths=new Set(['/api/auth','/api/catalogo','/api/customer-portal']);
export function scopeDecision({path,method,query,body,folios,supervisor}){
 if(publicPaths.has(path)||path==='/api/m02'&&method==='GET'&&query.action==='mode')return 'public';
 if(supervisor)return 'supervisor';
 if(path==='/api/m02'){
   if(method==='GET'&&(!query.source||query.source==='main')&&(!query.action||query.action==='mode'))return 'list';
   if(method==='POST'&&['edit','draft'].includes(query.action||'edit')&&folios.has(body?.folio))return 'case';
   return 'deny';
 }
 if(path==='/api/calendar-live'&&method==='GET')return 'calendar';
 if(casePaths.has(path)&&folios.has(query.folio))return 'case';
 return 'deny';
}
const schema=`
CREATE TABLE IF NOT EXISTS soac_m02.case_assignments (
 folio text NOT NULL REFERENCES soac_m02.fichas(folio), uid text NOT NULL CHECK(length(uid)>0),
 assigned_at timestamptz NOT NULL DEFAULT now(), assigned_by text NOT NULL CHECK(length(assigned_by)>0), PRIMARY KEY(folio,uid));
CREATE TABLE IF NOT EXISTS soac_m02.case_assignment_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, folio text NOT NULL REFERENCES soac_m02.fichas(folio),
 uid text NOT NULL, action text NOT NULL CHECK(action IN ('assign','revoke')), actor_uid text NOT NULL, recorded_at timestamptz NOT NULL DEFAULT now());
REVOKE ALL ON soac_m02.case_assignments,soac_m02.case_assignment_audit FROM PUBLIC;
`;
export function installScopedAccess(app,{database,session,env=process.env}){
 let ready;
 const init=()=>ready??=(database.query(schema).catch(e=>{ready=undefined;throw e;}));
 const supervisors=()=>ids(env.SOAC_CASE_SUPERVISOR_UIDS);
 const allowed=()=>new Set([...ids(env.SOAC_M02_READER_UIDS),...ids(env.SOAC_M02_EDITOR_UIDS)]);
 const requireSupervisor=async req=>{
  if(!enabled(env))throw failure(503,'Control por ficha aún no habilitado.');
  session.requireSetup();const actor=await session.get(req);
  if(!supervisors().has(actor.uid)||!actor.write)throw failure(403,'Se requiere supervisor autorizado.');
  return actor;
 };
 app.get('/api/bdc/assignments',(req,res)=>handleJson(res,async()=>{
  await requireSupervisor(req);await init();
  const folio=String(req.query.folio??'').trim();
  if(!folio||folio.length>200)throw failure(400,'Folio inválido.');
  const {rows}=await database.query('SELECT uid,assigned_at FROM soac_m02.case_assignments WHERE folio=$1 ORDER BY assigned_at',[folio]);
  return {assignments:rows};
 }));
 app.post('/api/bdc/assignments',(req,res)=>handleJson(res,async()=>{
  const actor=await requireSupervisor(req);session.requireOrigin(req);
  if(!req.is('application/json'))throw failure(415,'Formato inválido.');
  const {folio,uid,action}=req.body??{};
  if(typeof folio!=='string'||!folio||folio.length>200||typeof uid!=='string'||!allowed().has(uid)||!['assign','revoke'].includes(action))throw failure(400,'Confirma folio, cuenta individual autorizada y acción.');
  await init();
  const client=await database.connect();
  try{
   await client.query('BEGIN');
   const target=await client.query('SELECT 1 FROM soac_m02.fichas WHERE folio=$1 FOR UPDATE',[folio]);
   if(!target.rows.length)throw failure(404,'Ficha inexistente.');
   const changed=action==='assign'
    ?await client.query('INSERT INTO soac_m02.case_assignments(folio,uid,assigned_by) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING uid',[folio,uid,actor.uid])
    :await client.query('DELETE FROM soac_m02.case_assignments WHERE folio=$1 AND uid=$2 RETURNING uid',[folio,uid]);
   if(changed.rows.length)await client.query('INSERT INTO soac_m02.case_assignment_audit(folio,uid,action,actor_uid) VALUES($1,$2,$3,$4)',[folio,uid,action,actor.uid]);
   await client.query('COMMIT');
   return {ok:true,changed:changed.rows.length===1};
  }catch(e){await client.query('ROLLBACK').catch(()=>{});throw e;}
  finally{client.release();}
 }));
 app.use(async(req,res,next)=>{
  if(!enabled(env))return next();
  const path=req.path.toLowerCase().replace(/\/+$/,'');
  if(!path.startsWith('/api/')||publicPaths.has(path)||path==='/api/m02'&&req.method==='GET'&&req.query.action==='mode')return next();
  try{
   session.requireSetup();const actor=await session.get(req);
   // Misconfiguration fails closed; never infer supervisor from editor status.
   const sup=supervisors();if(!sup.size||[...sup].some(uid=>!allowed().has(uid)))throw failure(503,'Asignación de supervisores no validada.');
   await init();
   const supervisor=sup.has(actor.uid);
   const rows=supervisor?[]:(await database.query('SELECT folio FROM soac_m02.case_assignments WHERE uid=$1',[actor.uid])).rows;
   const folios=new Set(rows.map(r=>r.folio));
   const decision=scopeDecision({path,method:req.method,query:req.query,body:req.body,folios,supervisor});
   if(decision==='deny')throw failure(403,'Acceso no autorizado para esta cuenta o ficha.');
   req.bdcScope={actorUid:actor.uid,supervisor,folios:[...folios]};
   return next();
  }catch(e){return handleJson(res,async()=>{throw e;});}
 });
}
