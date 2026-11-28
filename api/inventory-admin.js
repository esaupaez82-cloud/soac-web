import {randomUUID} from 'node:crypto';
import {GoogleAuth} from 'google-auth-library';
import {database, session} from '../lib/m02-providers.js';
import {planInventoryRegistration} from '../lib/inventory-registration.js';
import {failure, handleJson} from '../lib/m02-session.js';

const workbook = '1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const endpoint = 'https://sheets.googleapis.com/v4/spreadsheets/' + workbook;
const columns = {
  folio: ['Folio Unidad', 0], marca: ['Marca', 5], modelo: ['Modelo', 6],
  anio: ['Año', 7], estado: ['Estado Comercial', 15], precio: ['Precio Venta', 17],
  publicar: ['Publicar IA', 25], disponibilidad: ['Disponibilidad declarada SOAC', 44]
};
let tail = Promise.resolve();
let access;
let accessUntil = 0;

function editorCredential(){
  return process.env.SOAC_INVENTORY_EDITOR_GOOGLE_JSON || process.env.SOAC_M02_IMPORT_GOOGLE_JSON;
}

export async function inventoryWriteAvailable(){
  const raw=editorCredential();
  if(!raw)return false;
  if(Date.now()>=accessUntil){
    accessUntil=Date.now()+60000;
    access=(async()=>{
      const client=await sheets(true);
      const nonce='SOAC-write-permission-'+randomUUID();
      const {data}=await client.request({
        url:endpoint+':batchUpdate',method:'POST',timeout:10000,
        data:{requests:[{findReplace:{
          find:nonce,replacement:nonce,matchCase:true,matchEntireCell:true,
          range:{sheetId:1001,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:1}
        }}]}
      });
      return data.spreadsheetId===workbook && data.replies?.length===1 &&
        Number(data.replies[0]?.findReplace?.occurrencesChanged??0)===0;
    })().catch(error=>{
      const code=Number(error.response?.status??0);
      if(code)console.log('M03 Google Sheets write probe HTTP '+code);
      return false;
    });
  }
  return access;
}


async function sheets(write) {
  const raw = write ? editorCredential() : process.env.SOAC_M02_IMPORT_GOOGLE_JSON;
  if (!raw) throw failure(503, 'La conexión del inventario aún no está configurada.');
  return new GoogleAuth({
    credentials: JSON.parse(raw),
    scopes: ['https://www.googleapis.com/auth/spreadsheets' + (write ? '' : '.readonly')]
  }).getClient();
}

async function read(client, range, valueRenderOption = 'FORMATTED_VALUE') {
  const {data} = await client.request({
    url: endpoint + '/values/' + encodeURIComponent(range) + '?' + new URLSearchParams({valueRenderOption}),
    timeout: 10000
  });
  return data.values ?? [];
}

function unit(row) {
  return Object.fromEntries(Object.entries(columns).map(([key, [, index]]) => [key, String(row[index] ?? '')]));
}

async function inventory(client) {
  const [headers = [], ...rows] = await read(client, 'INVENTARIO!A4:AS');
  if (Object.values(columns).some(([name,index]) => headers[index] !== name)) {
    throw failure(503, 'Los encabezados del inventario cambiaron.');
  }
  return rows;
}

function cells(values) {
  return {values: values.map(value => ({userEnteredValue: typeof value === 'number' ? {numberValue:value} : {stringValue:value}}))};
}

async function save(client, user, body) {
  const {previous, changes} = body ?? {};
  if (!previous || !changes || typeof previous.folio !== 'string' || !previous.folio.trim()) {
    throw failure(400, 'Selecciona una unidad del inventario.');
  }
  const entries = Object.entries(changes);
  const normalize = {
    precio: value => Number.isSafeInteger(value) && value > 0,
    estado: value => ['DISPONIBLE','APARTADO','VENDIDO','NO PUBLICAR'].includes(value),
    publicar: value => ['SI','NO'].includes(value)
  };
  if (!entries.length || entries.some(([key, value]) => !Object.hasOwn(normalize,key) || !normalize[key](value))) {
    throw failure(400, 'Revisa los cambios de precio, estado y publicación.');
  }
  if ((changes.publicar === 'SI' && ['VENDIDO','APARTADO','NO PUBLICAR'].includes(changes.estado))) {
    throw failure(400, 'Solo se puede autorizar la publicación de una unidad disponible.');
  }
  const rows = await inventory(client);
  const matches = rows.flatMap((row, index) => unit(row).folio === previous.folio ? [index] : []);
  if (matches.length !== 1) throw failure(409, 'El folio dejó de ser único o ya no existe.');
  const rowNumber = matches[0] + 5;
  const range = 'INVENTARIO!A' + rowNumber + ':AS' + rowNumber;
  const [latest = []] = await read(client, range);
  const [formulas = []] = await read(client, range, 'FORMULA');
  const current = unit(latest);
  const desired = {...current,...changes};
  if (changes.publicar === 'SI' && desired.estado !== 'DISPONIBLE') {
    throw failure(400, 'Solo se puede autorizar la publicación de una unidad disponible.');
  }
  if (Object.keys(columns).some(key => current[key] !== previous[key]) ||
      entries.some(([key]) => String(formulas[columns[key][1]] ?? '').startsWith('='))) {
    throw failure(409, 'La unidad cambió o el campo contiene una fórmula. Actualiza el inventario.');
  }
  const stamp = new Date().toISOString();
  const requests = entries.map(([key,value]) => ({
    updateCells: {start:{sheetId:1001,rowIndex:rowNumber-1,columnIndex:columns[key][1]},
      rows:[cells([value])],fields:'userEnteredValue'}
  }));
  requests.push({appendCells:{sheetId:9515810,rows:entries.map(([key,value]) =>
    cells([stamp,user.uid,'EDICIÓN',current.folio,rowNumber,key,current[key],String(value)])),fields:'userEnteredValue'}});
  await client.request({url:endpoint+':batchUpdate',method:'POST',data:{requests},timeout:10000});
  const [verified = []] = await read(client, range, 'UNFORMATTED_VALUE');
  if (String(verified[0] ?? '') !== current.folio ||
      entries.some(([key,value]) => String(verified[columns[key][1]]) !== String(value))) {
    throw failure(502, 'No se confirmó el guardado. Actualiza la ficha antes de reintentar.');
  }
  return {ok:true, folio:current.folio};
}

async function registrationPlan(client,body){
  const [headers=[],...rows]=await read(client,'INVENTARIO!A4:BI1497','FORMULA');
  const year=Number(new Intl.DateTimeFormat('en',{year:'numeric',timeZone:'America/Mexico_City'}).format(new Date()));
  const purchases=await read(client,'COMPRAS_TOMA!N5:AQ','UNFORMATTED_VALUE');
  const reserved=purchases.map(row=>({vin:row[0],folio:row[29]}));
  return planInventoryRegistration(headers,rows,body,year,reserved);
}

export async function probeInventoryRegistration(){
  const client=await sheets(false);
  const {entries}=await registrationPlan(client,{vin:'S0AC0000000000001',
    origen:'Ensayo',marca:'Ensayo',modelo:'Ensayo',anio:2022,version:'Ensayo',kilometraje:0,precio:1});
  const state=entries.find(entry=>entry.column===15)?.value;
  const publishing=entries.find(entry=>entry.column===25)?.value;
  if(state!=='NO PUBLICAR'||publishing!=='NO')throw Error('Unsafe registration defaults');
}
async function register(client,user,body){
  const db=await database.connect();
  try{
    await db.query('BEGIN');
    await db.query('SELECT pg_advisory_xact_lock($1)',[1559351003]);
    const {folio,rowNumber,entries}=await registrationPlan(client,body);
    const stamp=new Date().toISOString();
    const requests=entries.map(({column,value})=>({
      updateCells:{start:{sheetId:1001,rowIndex:rowNumber-1,columnIndex:column},
        rows:[cells([value])],fields:'userEnteredValue'}
    }));
    requests.push({appendCells:{sheetId:9515810,rows:entries.map(({field,value})=>
      cells([stamp,user.uid,'ALTA',folio,String(rowNumber),field,'',String(value)])),fields:'userEnteredValue'}});
    await client.request({url:endpoint+':batchUpdate',method:'POST',data:{requests},timeout:10000});
    const [verified=[]]=await read(client,'INVENTARIO!A'+rowNumber+':AS'+rowNumber,'UNFORMATTED_VALUE');
    if(entries.some(({column,value})=>String(verified[column])!==String(value))){
      throw failure(502,'No se confirmó el alta. Busca la unidad por folio antes de reintentar.');
    }
    return {ok:true,folio};
  }finally{
    try{await db.query('ROLLBACK');}
    catch(error){db.release(error);throw error;}
    db.release();
  }
}

export default function inventoryAdmin(req,res) {
  return handleJson(res, async () => {
    session.requireSetup();
    const user = await session.get(req);
    const allowlist = new Set((process.env.SOAC_INVENTORY_EDITOR_UIDS ?? '').split(',').map(uid=>uid.trim()).filter(Boolean));
    const assigned=user.write && allowlist.has(user.uid);
    if (req.method === 'GET') {
      if (!user.write) throw failure(403,'La cuenta no tiene acceso al inventario interno.');
      const rows = await inventory(await sheets(false));
      return {vehicles:rows.map(unit).filter(row=>row.folio && row.marca && row.modelo),write:assigned&&await inventoryWriteAvailable()};
    }
    if (req.method !== 'POST') throw failure(405,'Método no permitido.');
    session.requireOrigin(req);
    if (!assigned) throw failure(403,'La cuenta no tiene permiso de edición de inventario.');
    if (!await inventoryWriteAvailable()) throw failure(503,'Google Drive aún no confirma permiso de edición en el inventario oficial.');
    if (!req.is('application/json')) throw failure(415,'Formato inválido.');
    const job = tail.then(async () => {
      const client=await sheets(true);
      return req.body?.action==='create' ? register(client,user,req.body) : save(client,user,req.body);
    });
    tail = job.catch(() => {});
    return job;
  });
}
