import {failure} from './m02-session.js';
import {writeFicha} from './m02-writes.js';
import {headers} from './web-intake.js';
const pad=r=>Array.from({length:27},(_,i)=>String(r?.[i]??''));
const eq=(a,b)=>JSON.stringify(pad(a))===JSON.stringify(pad(b));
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
  await db.query('LOCK TABLE soac_m02.fichas IN SHARE ROW EXCLUSIVE MODE');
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
  if(!eq(a[0],expected)){
   if(!eq(a[0],previous))throw review();
   await source.update(folio,previous,expected,body.changes.map(c=>c.column));
  }
  const after=await source.read(),found=match(after.rows,folio);
  if(found.length!==1||!eq(found[0],expected))throw failure(503,'Relectura oficial pendiente.');
  const inTx=(await db.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[folio])).rows;
  if(inTx.length!==1||!eq(inTx[0].values_json,expected))throw failure(503,'Relectura BDC pendiente.');
  await db.query('COMMIT');committed=true;
  const final=match((await source.read()).rows,folio),mirror=(await pool.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[folio])).rows;
  if(final.length!==1||mirror.length!==1||!eq(final[0],expected)||!eq(mirror[0].values_json,expected))throw failure(503,'Guardado sin relectura final. Revisa el mismo folio antes de reintentar.');
  return {...result,verifiedSources:true};
 }catch(e){if(!committed)await db.query('ROLLBACK').catch(()=>{});throw e;}
 finally{db.release();}
}
