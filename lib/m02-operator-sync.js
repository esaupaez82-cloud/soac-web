import {failure} from './m02-session.js';
import {writeFicha,prepareOperatorCreate,insertOperatorRow} from './m02-writes.js';
import {headers} from './web-intake.js';
const pad=r=>Array.from({length:27},(_,i)=>String(r?.[i]??''));
const eq=(a,b)=>JSON.stringify(pad(a))===JSON.stringify(pad(b));
async function lockVerifiedMirror(db){
 await db.query('LOCK TABLE soac_m02.fichas IN SHARE ROW EXCLUSIVE MODE');
 const result=await db.query("SELECT labels FROM soac_m02.source_headers WHERE source='main' FOR SHARE");
 if(JSON.stringify(result.rows[0]?.labels)!==JSON.stringify(headers))throw failure(503,'Encabezados BDC no verificados.');
}
const match=(rows,folio)=>rows.filter(r=>String(r[10]??'')===folio);
const review=()=>failure(409,'La ficha requiere conciliación. No dupliques ni sobrescribas el registro.');
// Operator edits only. Existing validation and audit writer is reused under the
// same lock used by web intake. Source writes must check the entire prior row,
// reject formula replacement, and verify the new row. No automatic overwrite.
export async function syncOperatorEdit(pool,uid,body,source,writer=writeFicha){
 if(typeof body?.folio!=='string'||!body.folio.trim()||!Array.isArray(body.changes)||!body.changes.length)throw failure(400,'Edición inválida.');
 const folio=body.folio,db=await pool.connect();let committed=false;
 try{
  await db.query('BEGIN');
  await lockVerifiedMirror(db);
  const official=await source.read();
  if(JSON.stringify(official.headers)!==JSON.stringify(headers))throw failure(503,'Encabezados oficiales no verificados.');
  const a=match(official.rows,folio),b=(await db.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[folio])).rows;
  if(a.length!==1||b.length!==1)throw review();
  const previous=pad(b[0].values_json);
  // Writer enforces editable fields, identity permissions, compare-and-set and audit.
  // It runs inside the open transaction; a failed source write rolls back the DB.
  if(!eq(a[0],previous)){
   // Recovery only if the exact requested change applied to the DB row produces
   // the official row. The writer still validates every change before committing.
   const expected=[...previous],columns=new Set();
   for(const change of body.changes){
    const c=change?.column;
    if(!Number.isInteger(c)||c<0||c>=27||columns.has(c)||typeof change.value!=='string'||previous[c]!==change.previous)throw review();
    columns.add(c);expected[c]=change.value;
   }
   if(!eq(a[0],expected))throw review();
  }
  const result=await writer(db,uid,'edit',structuredClone(body));
  if(!result?.ok||result.folio!==folio||!Array.isArray(result.values)||result.values.length!==27)throw failure(503,'Escritura BDC no verificada.');
  const expected=pad(result.values);
  // Completing missing identity must not join two clients, even when only one
  // of the sources contains the competing record.
  const identity=body.changes.map(c=>c.column).filter(c=>[0,1,18].includes(c));
  async function checkIdentity(rows){
   if(!identity.length)return;
   const mirror=(await db.query('SELECT values_json FROM soac_m02.fichas WHERE folio<>$1',[folio])).rows;
   const other=[...rows.filter(r=>r[10]!==folio),...mirror.map(x=>x.values_json)];
   if(other.some(r=>identity.some(i=>i===1?phone(r[i])===phone(expected[i]):norm(r[i])===norm(expected[i]))))throw review();
  }
  await checkIdentity(official.rows);
  if(!eq(a[0],expected)){
   if(!eq(a[0],previous))throw review();
   await source.update(folio,previous,expected,body.changes.map(c=>c.column));
  }
  const after=await source.read(),found=match(after.rows,folio);
  await checkIdentity(after.rows);
  if(found.length!==1||!eq(found[0],expected))throw failure(503,'Relectura oficial pendiente.');
  const inTx=(await db.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[folio])).rows;
  if(inTx.length!==1||!eq(inTx[0].values_json,expected))throw failure(503,'Relectura BDC pendiente.');
  await db.query('COMMIT');committed=true;
  const finalRows=(await source.read()).rows;
  await checkIdentity(finalRows);
  const final=match(finalRows,folio),mirror=(await db.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[folio])).rows;
  if(final.length!==1||mirror.length!==1||!eq(final[0],expected)||!eq(mirror[0].values_json,expected))throw failure(503,'Guardado sin relectura final. Revisa el mismo folio antes de reintentar.');
  return {...result,verifiedSources:true};
 }catch(e){if(!committed)await db.query('ROLLBACK').catch(()=>{});throw e;}
 finally{db.release();}
}

const norm=v=>String(v??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().replace(/\s+/g,' ').toUpperCase();
const phone=v=>String(v??'').replace(/\D/g,'').slice(-10);
const related=(rows,row)=>rows.filter(r=>norm(r[10])===norm(row[10])||phone(r[1])===row[1]||(row[18]&&norm(r[18])===norm(row[18]))||norm(r[0])===norm(row[0]));
// Stable client request ID is mandatory for the canonical create path.
export async function syncOperatorCreate(pool,uid,body,source){
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(body?.requestId??''))throw failure(400,'Conserva el identificador de la solicitud.');
 const db=await pool.connect();let committed=false;
 try{
  await db.query('BEGIN');
  await lockVerifiedMirror(db);
  const {row,columns}=await prepareOperatorCreate(db,body,'M02-'+body.requestId.toLowerCase());
  if(/^(POR IDENTIFICAR|SIN NOMBRE|DESCONOCIDO|CLIENTE SIN IDENTIFICAR)$/.test(norm(row[0])))throw failure(400,'Escribe el nombre real del cliente.');
  const folio=row[10],official=await source.read();
  if(JSON.stringify(official.headers)!==JSON.stringify(headers))throw failure(503,'Encabezados oficiales no verificados.');
  const current=(await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
  const a=related(official.rows,row),b=related(current,row);
  if(a.length>1||b.length>1||a.some(r=>!eq(r,row))||b.some(r=>!eq(r,row))||(!a.length&&b.length))throw review();
  if(!a.length)await source.append(row);
  const after=related((await source.read()).rows,row);
  if(after.length!==1||!eq(after[0],row))throw failure(503,'Relectura oficial pendiente; conserva la solicitud.');
  if(!b.length){
   const saved=await insertOperatorRow(db,uid,row,columns);
   if(saved.folio!==folio||!eq(saved.values,row))throw failure(503,'Escritura BDC pendiente.');
  }
  const inTx=(await db.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[folio])).rows;
  if(inTx.length!==1||!eq(inTx[0].values_json,row))throw failure(503,'Relectura BDC pendiente.');
  await db.query('COMMIT');committed=true;
  const final=related((await source.read()).rows,row),mirror=(await db.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[folio])).rows;
  if(final.length!==1||mirror.length!==1||!eq(final[0],row)||!eq(mirror[0].values_json,row))throw failure(503,'Guardado sin relectura final; conserva la solicitud.');
  return {ok:true,folio,values:row,verifiedSources:true,created:!b.length};
 }catch(e){if(!committed)await db.query('ROLLBACK').catch(()=>{});throw e;}
 finally{db.release();}
}
