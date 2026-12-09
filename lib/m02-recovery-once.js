import {GoogleAuth} from 'google-auth-library';
import {reconciliationCounts} from './m02-reconciliation.js';

const workbook='1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const clean=v=>String(v??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().replace(/\s+/g,' ').toUpperCase();
const phone=v=>{
 const raw=String(v??'').trim(),d=raw.replace(/\D/g,'');
 return /^\+?[0-9 ()-]{10,32}$/.test(raw)&&/^(521?)?\d{10}$/.test(d)?d.slice(-10):'';
};
const nonempty=r=>clean(r[0])||clean(r[1]);
const pad=r=>Array.from({length:27},(_,i)=>String(r[i]??''));
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const indexes=rows=>{
 const m={name:new Map(),phone:new Map(),folio:new Map()};
 for(const r of rows.filter(nonempty)){
  const e={name:clean(r[0]),phone:phone(r[1]),folio:clean(r[10])};
  for(const k of Object.keys(m))if(e[k])m[k].set(e[k],(m[k].get(e[k])??0)+1);
 }
 return m;
};
export function recoveryCandidates(official,current){
 if(!Array.isArray(official)||!Array.isArray(current)||[...official,...current].some(r=>!Array.isArray(r)||r.length>27||r.some(v=>typeof v!=='string')))throw Error('invalid rows');
 const a=indexes(official), b=indexes(current);
 return official.filter(r=>{
  const keys={name:clean(r[0]),phone:phone(r[1]),folio:clean(r[10])};
  return Object.keys(keys).every(k=>keys[k]&&a[k].get(keys[k])===1&&!b[k].has(keys[k]))&&
   [0,1,5,6,10].every(i=>String(r[i]??'').trim());
 }).map(pad);
}

// Generic identity labels are not real names. Only phone and pre-existing folio
// may identify these rows, and both must be unique in the source and absent in DB.
export function unidentifiedCandidates(official,current){
 if(!Array.isArray(official)||!Array.isArray(current)||[...official,...current].some(r=>!Array.isArray(r)||r.length>27||r.some(v=>typeof v!=='string')))throw Error('invalid rows');
 const a=indexes(official), b=indexes(current);
 return official.filter(r=>clean(r[0])==='POR IDENTIFICAR'&&
  [1,5,6,10].every(i=>String(r[i]??'').trim())&&
  phone(r[1])&&a.phone.get(phone(r[1]))===1&&!b.phone.has(phone(r[1]))&&
  clean(r[10])&&a.folio.get(clean(r[10]))===1&&!b.folio.has(clean(r[10]))).map(pad);
}
export async function previewUnidentified(pool,env=process.env,read=officialRows){
 const source=await read(env);
 const current=(await pool.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
 return {official:source.rows.length,database:current.length,candidates:unidentifiedCandidates(source.rows,current).length};
}

async function officialRows(env){
 if(env.SOAC_M02_IMPORT_WORKBOOK_ID!==workbook||!env.SOAC_M02_IMPORT_GOOGLE_JSON)throw Error('source not verified');
 const auth=await new GoogleAuth({credentials:JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON),scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']}).getClient();
 const {data}=await auth.request({url:'https://sheets.googleapis.com/v4/spreadsheets/'+workbook+'/values/'+encodeURIComponent("'CENTRO_DIGITAL_SOAC'!A6:AA")+'?valueRenderOption=FORMATTED_VALUE',timeout:10000});
 const [headers,...rows]=data?.values??[];
 if(!headers||headers.length!==27||!/^TEL[EÉ]FONO$/i.test(headers[1])||!/folio/i.test(headers[10]))throw Error('headers not verified');
 return {headers,rows:rows.filter(nonempty)};
}
// One explicitly authorized batch. Refuse changed counts and preserve every existing row.
export async function recoverVerified(pool,env=process.env,read=officialRows){
 const mode=env.SOAC_M02_RECOVER_ONCE==='401:299:26'?'original':env.SOAC_M02_RECOVER_ONCE?.startsWith('unidentified:')?'unidentified':'disabled';
 if(mode==='disabled')return {status:'disabled'};
 const match=mode==='unidentified'?/^unidentified:401:325:([1-9][0-9]?)$/.exec(env.SOAC_M02_RECOVER_ONCE):null;
 if(mode==='unidentified'&&!match)return {status:'disabled'};
 const expectedCurrent=mode==='original'?299:325, expectedCandidates=mode==='original'?26:Number(match[1]);
 let source, db;
 try { source=await read(env); db=await pool.connect(); }
 catch { throw Error('source or database unavailable'); }
 let committed=false;
 try{
  await db.query('BEGIN');
  await db.query('LOCK TABLE soac_m02.fichas IN SHARE ROW EXCLUSIVE MODE');
  const headers=(await db.query("SELECT labels FROM soac_m02.source_headers WHERE source = 'main'")).rows[0]?.labels;
  if(!Array.isArray(headers)||headers.length!==27||!same(headers.map(clean),source.headers.map(clean)))throw Error('header mismatch');
  const current=(await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
  if(source.rows.length!==401||current.length!==expectedCurrent){await db.query('ROLLBACK');return {status:'counts_changed',official:source.rows.length,database:current.length};}
  const candidates=mode==='original'?recoveryCandidates(source.rows,current):unidentifiedCandidates(source.rows,current);
  if(candidates.length!==expectedCandidates){await db.query('ROLLBACK');return {status:'candidate_count_changed',candidates:candidates.length};}
  for(const row of candidates){
   const inserted=await db.query("INSERT INTO soac_m02.fichas(values_json) VALUES($1::jsonb) RETURNING id,folio,values_json",[JSON.stringify(row)]);
   const x=inserted.rows[0];
   if(inserted.rows.length!==1||x.folio!==row[10]||!same(x.values_json,row))throw Error('insert mismatch');
   await db.query("INSERT INTO soac_m02.audit_events(ficha_id,actor_uid,action,changed_fields) VALUES($1,$2,'create',$3::int[])",[x.id,mode==='original'?'direction-recovery-20261209':'direction-recovery-unidentified-20261209',Array.from({length:27},(_,i)=>i)]);
  }
  const after=(await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
  if(after.length!==expectedCurrent+expectedCandidates||!same(after.slice(0,current.length),current)||candidates.some(r=>!after.some(x=>same(x,r))))throw Error('readback mismatch');
  const again=await read(env);
  if(!same(source,again))throw Error('source changed during transaction');
  await db.query('COMMIT');committed=true;
  const reread=(await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
  if(candidates.some(r=>!reread.some(x=>same(x,r))))return {status:'committed_readback_failed',inserted:expectedCandidates};
  return {status:'verified',inserted:expectedCandidates,database:reread.length,reconciliation:reconciliationCounts(again.rows,reread)};
 }catch(error){if(!committed)await db.query('ROLLBACK').catch(()=>{});throw Error(committed?'post-commit verification failed':'recovery rolled back');}
 finally{db.release()}
}

const authorizedAction='Cotejar historial y preparar propuesta autorizada antes de ofrecer revisión física.';
const raw=v=>String(v??'').trim();
export function approvedRoutingPairs(official,current){
 const a=indexes(official),b=indexes(current);
 const byPhone=new Map(current.filter(nonempty).map(r=>[phone(r[1]),r]));
 return official.flatMap(r=>{
  const p=phone(r[1]),folio=clean(r[10]),q=byPhone.get(p);
  if(!p||!folio||!q||a.phone.get(p)!==1||b.phone.get(p)!==1||a.folio.get(folio)!==1||b.folio.get(folio)!==1||
   raw(r[0])!==raw(q[0])||raw(r[10])!==raw(q[10])||raw(r[5])!==authorizedAction||clean(q[5])!=='OFRECER CITA'||
   !['SOLO VENTA','TOMA A CUENTA','CONSIGNACION'].includes(clean(r[3]))||
   ![2,3,4,6,7,9].every(i=>raw(r[i])===raw(q[i]))||clean(r[9])!=='REVISION ANTES DE CONTACTAR'||
   [...r,...q].some(v=>/\bNO\s+(?:VOLVER\s+A\s+)?CONTACTAR\b/.test(clean(v))))return [];
  const updated=q.slice();updated[5]=r[5];return [{before:q,after:updated}];
 });
}
export async function syncApprovedRouting(pool,env=process.env,read=officialRows){
 if(env.SOAC_M02_SYNC_ROUTING_ONCE!=='401:400:11')return {status:'disabled'};
 let source,db;
 try{source=await read(env);db=await pool.connect();}catch{throw Error('source or database unavailable');}
 let committed=false;
 try{
  await db.query('BEGIN');
  await db.query('LOCK TABLE soac_m02.fichas IN SHARE ROW EXCLUSIVE MODE');
  const headers=(await db.query("SELECT labels FROM soac_m02.source_headers WHERE source = 'main'")).rows[0]?.labels;
  if(!Array.isArray(headers)||!same(headers.map(clean),source.headers.map(clean)))throw Error('header mismatch');
  const current=(await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
  if(source.rows.length!==401||current.length!==400){await db.query('ROLLBACK');return {status:'counts_changed'};}
  const pairs=approvedRoutingPairs(source.rows,current);
  if(pairs.length!==11){await db.query('ROLLBACK');return {status:'candidate_count_changed',candidates:pairs.length};}
  for(const pair of pairs){
   const r=await db.query("UPDATE soac_m02.fichas SET values_json=$1::jsonb,updated_at=now() WHERE folio=$2 AND values_json=$3::jsonb RETURNING id,values_json",[JSON.stringify(pair.after),pair.before[10],JSON.stringify(pair.before)]);
   if(r.rows.length!==1||!same(r.rows[0].values_json,pair.after))throw Error('update mismatch');
   await db.query("INSERT INTO soac_m02.audit_events(ficha_id,actor_uid,action,changed_fields) VALUES($1,$2,'edit',$3::int[])",[r.rows[0].id,'direction-routing-sync-20261209',[5]]);
  }
  const map=new Map(pairs.map(p=>[p.before[10],p.after]));
  const expected=current.map(r=>map.get(r[10])??r);
  const after=(await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
  if(!same(after,expected))throw Error('readback mismatch');
  const again=await read(env);if(!same(source,again))throw Error('source changed');
  await db.query('COMMIT');committed=true;
  const reread=(await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
  if(!pairs.every(p=>reread.some(r=>same(r,p.after))))return {status:'committed_readback_failed',updated:11};
  return {status:'verified',updated:11,database:reread.length,reconciliation:reconciliationCounts(again.rows,reread)};
 }catch{if(!committed)await db.query('ROLLBACK').catch(()=>{});throw Error(committed?'post-commit verification failed':'routing sync rolled back');}
 finally{db.release();}
}
