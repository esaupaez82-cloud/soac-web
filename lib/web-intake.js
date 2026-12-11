import {failure} from './m02-session.js';

export const workbook='1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const operations=new Map([['contado','COMPRA CONTADO'],['financiamiento','COMPRA FINANCIAMIENTO'],['venta','SOLO VENTA'],['toma','TOMA A CUENTA']]);
export const headers=['Cliente / solicitante','Teléfono','Vehículo / interés','Operación','Etapa','Siguiente acción','Responsable','Próximo contacto','WhatsApp','Control de contacto','Folios SOAC','Financiera','Folio financiera','Expediente completo','Faltantes / cotejo','Cita registrada','Carpeta expediente','INE registrada','Correo','Último contacto','Observaciones de cruce','Fuentes y filas','Enlaces de origen','ID directorio','Resultado de gestión','Fecha de gestión','Prioridad de revisión'];
const norm=v=>String(v??'').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().replace(/\s+/g,' ').toUpperCase();
const phone=v=>{const s=String(v??'').trim(),d=s.replace(/\D/g,'');return /^\+?[0-9 ()-]{10,32}$/.test(s)&&/^(521?)?\d{10}$/.test(d)?d.slice(-10):''};
const pad=r=>Array.from({length:27},(_,i)=>String(r[i]??''));
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const restriction=r=>r.some(v=>/\bNO\s+(?:VOLVER\s+A\s+)?CONTACTAR\b|\bNO\s+RECONTACTAR\b|\bNO\s+ENVIAR\s+MENSAJES\b|\bCANCELAR\s+TODA\s+GESTION\b/.test(norm(v)));
const safe=(value,max,required=false)=>{
 if(typeof value!=='string'||value.length>max||/[\u0000-\u001f\u007f]/.test(value)||(required&&!value.trim()))throw failure(400,'Revisa los datos de la solicitud.');
 return value.trim();
};

export function prepareWebIntake(input,now){
 const {requestId,operation,consent,contact,vehicle,preference,rating}=input??{};
 if(!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(requestId??'')||!operations.has(operation)||consent!==true||!['whatsapp','llamada','correo','evaluacion'].includes(preference))throw failure(400,'Solicitud o autorización no válida.');
 const name=safe(contact?.name,160,true),tel=phone(contact?.phone),email=safe(contact?.email,120,true).toLowerCase();
 if(!tel||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)||!Number.isInteger(rating??0)||(rating??0)<0||(rating??0)>5)throw failure(400,'Revisa teléfono, correo y calificación.');
 const version=input.consentVersion===undefined?'':safe(input.consentVersion,80,true);if(version&&!/^[A-Za-z0-9_.-]+$/.test(version))throw failure(400,'Versión de consentimiento inválida.');
 const interest=safe(vehicle,200,true),stamp=new Date(now).toISOString(),seller=operation==='venta'||operation==='toma';
 const row=Array(27).fill('');
 row[0]=name;row[1]=tel;row[2]=interest;row[3]=operations.get(operation);
 row[4]='NUEVO · SEGUIMIENTO PENDIENTE';
 row[5]=seller?'COTEJAR IDENTIDAD Y PREPARAR PROPUESTA AUTORIZADA':'COTEJAR IDENTIDAD, RESERVA Y SIGUIENTE GESTIÓN';
 row[6]=seller?'YANELLI':'BDC CLASA';
 row[9]='REVISIÓN DE TELÉFONO Y CONSENTIMIENTO ANTES DE CONTACTAR';row[10]='M02-WEB-'+requestId.toLowerCase();
 row[18]=email;row[20]='WEB · consentimiento declarado · canal '+preference+' · satisfacción '+(rating||'sin calificar')+' · solicitud '+requestId.toLowerCase()+(version?' · aviso '+version:'');
 row[21]='WEB CLASA';row[25]=stamp;row[26]='REVISAR IDENTIDAD Y CONSENTIMIENTO';
 return row;
}

export function decideWebIntake(row,official,current){
 const all=[official,current];
 for(const rows of all){
  if(!Array.isArray(rows)||rows.some(r=>!Array.isArray(r)||r.length>27))throw failure(503,'Fuente de clientes no verificada.');
 }
 const related=rows=>rows.filter(r=>phone(r[1])===row[1]||norm(r[0])===norm(row[0])||norm(r[18])===norm(row[18])||norm(r[10])===norm(row[10]));
 const a=related(official),b=related(current);
 if([...a,...b].some(restriction))return {mode:'review'};
 const exact=r=>[0,1,2,3,6,10,18,20,21].every(i=>norm(r[i])===norm(row[i]));
 if(a.length===1&&exact(a[0])&&b.length<=1&&b.every(exact)){
  if(b.length&&!eq(pad(a[0]),pad(b[0])))return {mode:'review'};
  return {mode:b.length?'verified':'mirror',row:pad(a[0])};
 }
 if(a.length||b.length)return {mode:'review'};
 return {mode:'create',row};
}

// Only called after operator authorization or verified customer identity and consent gate. No personal data in logs.
// The official sheet is written first. If mirroring fails, a retry of the SAME
// requestId can recover the exact row without appending again.
export async function registerWebIntake(pool,actor,input,source,now=Date.now()){
 const wanted=prepareWebIntake(input,now);
 const db=await pool.connect();let committed=false;
 try{
  await db.query('BEGIN');
  await db.query('LOCK TABLE soac_m02.fichas IN SHARE ROW EXCLUSIVE MODE');
  const canonical=await source.read();
  if(!eq(canonical.headers.map(norm),headers.map(norm)))throw failure(503,'Encabezados oficiales no verificados.');
  const dbHeaders=(await db.query("SELECT labels FROM soac_m02.source_headers WHERE source='main'")).rows[0]?.labels;
  if(!Array.isArray(dbHeaders)||!eq(dbHeaders.map(norm),headers.map(norm)))throw failure(503,'Encabezados BDC no verificados.');
  const current=(await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json);
  let plan=decideWebIntake(wanted,canonical.rows,current);
  if(plan.mode==='review'){await db.query('ROLLBACK');return {ok:false,status:'NO REGISTRADO',reason:'Revisión de identidad o ficha existente requerida.'};}
  const expected=plan.row;
  const created=plan.mode==='create';
  if(created){
   await source.append(expected);
   const after=await source.read();
   const matched=after.rows.filter(r=>norm(r[10])===norm(expected[10]));
   if(matched.length!==1||!eq(pad(matched[0]),expected))throw failure(503,'Guardado oficial pendiente de verificar. Reintenta con la misma solicitud.');
   const replan=decideWebIntake(expected,after.rows,current);
   if(replan.mode!=='mirror')throw failure(503,'La identidad cambió durante el guardado.');
   plan=replan;
  }
  if(plan.mode==='mirror'){
   const insert=await db.query('INSERT INTO soac_m02.fichas(values_json) VALUES($1::jsonb) RETURNING id,folio,values_json',[JSON.stringify(expected)]);
   const x=insert.rows[0];
   if(insert.rows.length!==1||x.folio!==expected[10]||!eq(x.values_json,expected))throw failure(503,'Guardado BDC pendiente de verificar.');
   await db.query("INSERT INTO soac_m02.audit_events(ficha_id,actor_uid,action,changed_fields) VALUES($1,$2,'create',$3::int[])",[x.id,actor,expected.flatMap((v,i)=>v?[i]:[])]);
  }
  const inTransaction=(await db.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[expected[10]])).rows;
  if(inTransaction.length!==1||!eq(inTransaction[0].values_json,expected))throw failure(503,'Relectura BDC no confirmada.');
  await db.query('COMMIT');committed=true;
  const officialAgain=await source.read();
  const matches=officialAgain.rows.filter(r=>norm(r[10])===norm(expected[10]));
  const mirror=(await pool.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[expected[10]])).rows;
  if(matches.length!==1||!eq(pad(matches[0]),expected)||mirror.length!==1||!eq(mirror[0].values_json,expected))return {ok:false,status:'NO REGISTRADO',reason:'Escritura realizada; relectura final pendiente. Revisa la misma solicitud.'};
  return {ok:true,status:'REGISTRADO Y VERIFICADO',folio:expected[10],created};
 }catch(error){if(!committed)await db.query('ROLLBACK').catch(()=>{});throw failure(503,'No se confirmó el registro. Conserva el mismo identificador y verifica antes de reintentar.');}
 finally{db.release();}
}