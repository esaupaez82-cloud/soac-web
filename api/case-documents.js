import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {database,session} from '../lib/m02-providers.js';
import {handleJson,failure} from '../lib/m02-session.js';

const types=new Set(['Identificación','Comprobante de domicilio','Comprobante de ingresos','Factura','Tarjeta de circulación','Otro documento']);
const states=new Set(['SOLICITADO','RECIBIDO','EN REVISIÓN']);
let schema;
function ready(){
  schema??=readFile(new URL('../db/004_m06_documents.sql',import.meta.url),'utf8')
    .then(sql=>database.query(sql)).catch(error=>{schema=undefined;throw error;});
  return schema;
}

function fields(input){
  const {type,status,drive}=input??{};
  if(!types.has(type)||!states.has(status))throw failure(400,'Selecciona un documento y su estado.');
  let fileId=null;
  if(typeof drive==='string'&&drive.trim()){
    let url;
    try{url=new URL(drive.trim());}catch{}
    const match=url?.pathname.match(/^\/file\/d\/([A-Za-z0-9_-]{10,200})(?:\/|$)/);
    if(url?.origin!=='https://drive.google.com'||!match)throw failure(400,'Usa un enlace directo de Google Drive al archivo.');
    fileId=match[1];
  }
  if(status!=='SOLICITADO'&&!fileId)throw failure(400,'Indica el archivo de Drive para respaldar este estado.');
  return [type,status,fileId];
}

export async function record(db,folio,uid,input){
  const [type,status,fileId]=fields(input);
  const key=input.requestId;
  if(typeof key!=='string'||!/^([a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$/i.test(key)){
    throw failure(400,'Identificador de la solicitud inválido.');
  }
  const {rows}=await db.query(
    `INSERT INTO soac_m02.document_events (id,ficha_folio,document_type,status,drive_file_id,actor_uid)
     SELECT $1,folio,$3,$4,$5,$6 FROM soac_m02.fichas WHERE folio=$2
     ON CONFLICT (id) DO UPDATE SET id=EXCLUDED.id
     WHERE document_events.ficha_folio=EXCLUDED.ficha_folio
       AND document_events.actor_uid=EXCLUDED.actor_uid
       AND document_events.document_type=EXCLUDED.document_type
       AND document_events.status=EXCLUDED.status
       AND document_events.drive_file_id IS NOT DISTINCT FROM EXCLUDED.drive_file_id
     RETURNING id`,[key,folio,type,status,fileId,uid]);
  if(!rows.length)throw failure(409,'No se confirmó el registro para ese folio. Actualiza el expediente.');
  return {ok:true,id:rows[0].id};
}

export default function caseDocuments(req,res){
  return handleJson(res,async()=>{
    session.requireSetup();
    const actor=await session.get(req);
    const folio=new URL(req.url,'http://localhost').searchParams.get('folio')?.trim();
    if(!folio||folio.length>200)throw failure(400,'Abre el expediente desde la ficha.');
    if(req.method==='POST'){
      session.requireOrigin(req);
      if(!actor.write)throw failure(403,'Tu cuenta tiene acceso de consulta.');
      if(!req.is('application/json'))throw failure(415,'Formato inválido.');
      await ready();
      return record(database,folio,actor.uid,req.body);
    }
    if(req.method!=='GET')throw failure(405,'Método no permitido.');
    await ready();
    const {rows}=await database.query(
      'SELECT id,document_type,status,CASE WHEN $2 THEN drive_file_id END AS drive_file_id,created_at FROM soac_m02.document_events WHERE ficha_folio=$1 ORDER BY created_at DESC,id DESC LIMIT 100',[folio,actor.write]);
    return {events:rows,write:actor.write};
  });
}

export async function probeDocumentStorage(){
  await ready();
  const db=await database.connect();
  try{
    await db.query('BEGIN');
    const {rows}=await db.query('SELECT folio FROM soac_m02.fichas ORDER BY id LIMIT 1');
    if(!rows.length)return 'schema ready; no case available';
    const input={requestId:randomUUID(),type:'Factura',status:'SOLICITADO'};
    const first=await record(db,rows[0].folio,'soac-m06-smoke',input);
    const second=await record(db,rows[0].folio,'soac-m06-smoke',input);
    const check=await db.query('SELECT status FROM soac_m02.document_events WHERE id=$1',[first.id]);
    if(first.id!==second.id||check.rows[0]?.status!=='SOLICITADO')throw Error('Document verification failed');
    return 'write, deduplication and readback verified';
  }finally{
    try{await db.query('ROLLBACK');}
    catch(error){db.release(error);throw error;}
    db.release();
  }
}
