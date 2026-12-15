import {headers} from './web-intake.js';
import {failure} from './m02-session.js';
const val=(r,i)=>String(r?.[i]??'');
const pad=r=>Array.from({length:27},(_,i)=>val(r,i));
const equal=(a,b)=>JSON.stringify(pad(a))===JSON.stringify(pad(b));
const normalize=s=>String(s??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().toUpperCase();
const ops=new Set(['COMPRA CONTADO','COMPRA FINANCIAMIENTO','SOLO VENTA','TOMA A CUENTA']);
export function planReactivation(a,b,requestId){
 if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(requestId??''))throw failure(400,'Identificador de solicitud inválido.');
 if(!a||!b||!ops.has(normalize(a[3]))||normalize(a[3])!==normalize(b[3]))return {mode:'review'};
 if([...a,...b].some(v=>/\b(?:NO\s+(?:VOLVER\s+A\s+)?CONTACTAR|NO\s+RECONTACTAR|NO\s+ENVIAR\s+MENSAJES|CANCELAR\s+TODA\s+GESTION)\b/.test(normalize(v))))return {mode:'review'};
 const marker='SOLICITUD WEB DE REACTIVACIÓN '+requestId+' · REVISAR CON EL TITULAR; NO IMPLICA APROBACIÓN';
 const previous=val(b,5),already=val(a,5).includes(marker),mirrored=previous.includes(marker);
 if(equal(a,b)&&already&&mirrored)return {mode:'verified',expected:pad(a)};
 if(already&&!mirrored){
  const expected=pad(b);expected[5]=previous?previous+'\n'+marker:marker;
  if(equal(a,expected))return {mode:'mirror',expected};
 }
 if(!equal(a,b))return {mode:'review'};
 if(/SOLICITUD WEB DE REACTIVACI[ÓO]N [0-9a-f-]{36}/i.test(previous))return {mode:'pending'};
 if(previous.length+marker.length+1>8000)return {mode:'review'};
 const expected=pad(b);expected[5]=previous?previous+'\n'+marker:marker;
 return {mode:'write',expected};
}
export async function reactivateCustomer(pool,source,actor,claims,requestId,resolve){
 const db=await pool.connect();let committed=false;
 const find=(rows,folio)=>rows.filter(r=>val(r,10)===folio);
 const identify=(official,current)=>{
  if(resolve(claims,official,current).state!=='linked')return null;
  const email=String(claims.email).trim().toLowerCase();
  const a=official.find(r=>val(r,18).trim().toLowerCase()===email),b=current.find(r=>val(r,18).trim().toLowerCase()===email);
  return {a,b,folio:val(a,10)};
 };
 const review=()=>({ok:false,status:'NO REGISTRADO',review:true});
 try{
  await db.query('BEGIN');
  await db.query('LOCK TABLE soac_m02.fichas IN SHARE ROW EXCLUSIVE MODE');
  const schema=await db.query("SELECT labels FROM soac_m02.source_headers WHERE source='main' FOR SHARE");
  if(JSON.stringify(schema.rows[0]?.labels)!==JSON.stringify(headers))throw failure(503,'Encabezados BDC no verificados.');
  const official=await source.read(),current=(await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
  const matched=identify(official.rows,current);
  if(!matched){await db.query('ROLLBACK');return review();}
  const {a,b,folio}=matched,plan=planReactivation(a,b,requestId);
  if(plan.mode==='review'||plan.mode==='pending'){await db.query('ROLLBACK');return {...review(),pending:plan.mode==='pending'};}
  const expected=plan.expected;
  if(plan.mode==='write'){
   await source.update(folio,a,expected,[5]);
   const after=await source.read(),rows=find(after.rows,folio);
   if(rows.length!==1||!equal(rows[0],expected)||!identify(after.rows,current))throw failure(503,'Relectura oficial pendiente.');
  }
  if(plan.mode==='write'||plan.mode==='mirror'){
   const update=await db.query("UPDATE soac_m02.fichas SET values_json=jsonb_set(values_json,'{5}',to_jsonb($2::text)),updated_at=now() WHERE folio=$1 AND values_json=$3::jsonb RETURNING id,values_json",[folio,expected[5],JSON.stringify(b)]);
   if(update.rows.length!==1||!equal(update.rows[0].values_json,expected))throw failure(503,'Actualización BDC pendiente.');
   await db.query("INSERT INTO soac_m02.audit_events(ficha_id,actor_uid,action,changed_fields) VALUES($1,$2,'edit',$3::int[])",[update.rows[0].id,actor,[5]]);
  }
  await db.query('COMMIT');committed=true;
  // Reuse the checked-out connection after commit, even with a one-client pool.
  const final=await source.read();
  const stored=(await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
  const confirmed=identify(final.rows,stored);
  if(!confirmed||confirmed.folio!==folio||!equal(confirmed.a,expected)||!equal(confirmed.b,expected))return review();
  return {ok:true,status:'EXISTENTE ACTUALIZADO Y VERIFICADO',requestId};
 }catch(e){if(!committed)await db.query('ROLLBACK').catch(()=>{});throw failure(503,'No se confirmó la solicitud. Conserva el identificador para reintentar; no dupliques la ficha.');}
 finally{db.release();}
}
