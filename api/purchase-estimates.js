import {createHash, randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {database, session} from '../lib/m02-providers.js';
import {handleJson, failure} from '../lib/m02-session.js';
import {purchaseEstimate} from '../lib/purchase-estimate.js';

let schema;
function ensureSchema() {
  schema ??= readFile(new URL('../db/003_m04_purchase_estimates.sql', import.meta.url), 'utf8')
    .then(sql=>database.query(sql)).catch(error=>{schema=undefined;throw error;});
  return schema;
}

async function save(db, folio, actor, data) {
  const vehicle=typeof data?.vehicle==='string'?data.vehicle.trim():'';
  if(!vehicle||vehicle.length>200||!Array.isArray(data.comparables)||data.comparables.length>20||
     data.comparables.some(item=>typeof item?.source!=='string'||item.source.length>2000)) {
    throw failure(400,'Revisa el vehículo y las fuentes de los comparables.');
  }
  const inputs={vehicle,comparables:data.comparables.map(({price,source,date})=>({price,source,date})),
    costs:data.costs,margin:data.margin,marketAdjustment:data.marketAdjustment};
  let result;
  try {result={...purchaseEstimate(inputs),version:'mediana-v1'};}
  catch(error){throw failure(400,error.message);}
  const fingerprint=createHash('sha256').update(JSON.stringify({inputs,version:result.version})).digest('hex');
  const {rows}=await db.query(
    `INSERT INTO soac_m02.purchase_estimates (id,ficha_folio,actor_uid,fingerprint,inputs,result)
     SELECT $1,folio,$3,$4,$5::jsonb,$6::jsonb FROM soac_m02.fichas WHERE folio=$2
     ON CONFLICT (ficha_folio,actor_uid,fingerprint) DO UPDATE SET fingerprint=EXCLUDED.fingerprint
     RETURNING id,created_at,result`,
    [randomUUID(),folio,actor,fingerprint,JSON.stringify(inputs),JSON.stringify(result)]);
  if(!rows.length)throw failure(404,'El folio de Centro Digital no existe.');
  return rows[0];
}

export default function purchaseEstimates(req,res){
  return handleJson(res,async()=>{
    session.requireSetup();
    const user=await session.get(req);
    const folio=new URL(req.url,'http://localhost').searchParams.get('folio')?.trim();
    if(!folio||folio.length>200)throw failure(400,'Abre Compra Inteligente desde la ficha.');
    if(req.method==='POST'){
      session.requireOrigin(req);
      if(!user.write)throw failure(403,'Tu cuenta tiene acceso de consulta.');
      if(!req.is('application/json'))throw failure(415,'Formato inválido.');
      await ensureSchema();
      return save(database,folio,user.uid,req.body);
    }
    if(req.method!=='GET')throw failure(405,'Método no permitido.');
    await ensureSchema();
    const {rows}=await database.query(
      'SELECT id,inputs,result,created_at FROM soac_m02.purchase_estimates WHERE ficha_folio=$1 ORDER BY created_at DESC,id DESC LIMIT 20',[folio]);
    return {estimates:rows,write:user.write};
  });
}

export async function probePurchaseStorage(){
  await ensureSchema();
  const db=await database.connect();
  try{
    await db.query('BEGIN');
    const {rows}=await db.query('SELECT folio FROM soac_m02.fichas ORDER BY id LIMIT 1');
    if(!rows.length)return 'schema ready; no case available';
    const data={vehicle:'Vehículo ficticio',costs:10000,margin:20000,marketAdjustment:0,
      comparables:[200000,210000,220000].map((price,i)=>({price,source:'https://example.invalid/'+i,date:'2026-11-28'}))};
    const first=await save(db,rows[0].folio,'soac-m04-smoke',data);
    const second=await save(db,rows[0].folio,'soac-m04-smoke',data);
    const stored=await db.query('SELECT result FROM soac_m02.purchase_estimates WHERE id=$1',[first.id]);
    if(first.id!==second.id||stored.rows[0]?.result?.estimated!==180000)throw Error('Purchase verification failed');
    return 'write, deduplication and readback verified';
  }finally{
    try{await db.query('ROLLBACK');}
    catch(error){db.release(error);throw error;}
    db.release();
  }
}
