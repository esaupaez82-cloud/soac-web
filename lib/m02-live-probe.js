import {randomUUID} from 'node:crypto';
import {GoogleAuth} from 'google-auth-library';
const calendar='9888de5bfef9e01a458ab86577cc59a317e697db7d861407e44db1bac5839cb3@group.calendar.google.com';
const workbook='1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const testPhone='5500000099';
const eq=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
export async function probeSave(pool){
 const db=await pool.connect();const folio='INTERNAL-ROLLBACK-'+randomUUID();let id;let verified=false;
 try{
  await db.query('BEGIN');
  await db.query("SET LOCAL lock_timeout='3000ms'");
  await db.query('LOCK TABLE soac_m02.fichas IN SHARE ROW EXCLUSIVE MODE');
  const old=await db.query('SELECT id FROM soac_m02.fichas WHERE phone=$1 OR folio=$2',[testPhone,folio]);
  if(old.rows.length)return {status:'blocked_existing_test_identity'};
  const v=Array(27).fill('');v[0]='PRUEBA INTERNA SIN PERSISTENCIA';v[1]=testPhone;v[2]='TEST';v[3]='COMPRA FINANCIAMIENTO';v[4]='PRUEBA';v[5]='NO CONTACTAR';v[6]='BDC CLASA';v[9]='NO CONTACTAR';v[10]=folio;
  const ins=await db.query('INSERT INTO soac_m02.fichas(values_json) VALUES($1::jsonb) RETURNING id,folio,values_json',[JSON.stringify(v)]);
  if(ins.rows.length!==1||ins.rows[0].folio!==folio||!eq(ins.rows[0].values_json,v))throw Error('insert_readback');
  id=ins.rows[0].id;
  await db.query("INSERT INTO soac_m02.audit_events(ficha_id,actor_uid,action,changed_fields) VALUES($1,'internal-rollback-probe','create',$2::int[])",[id,[0,1,2,3,4,5,6,9,10]]);
  const reread=await db.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[folio]);
  const audit=await db.query("SELECT count(*)::int AS n FROM soac_m02.audit_events WHERE ficha_id=$1 AND actor_uid='internal-rollback-probe'",[id]);
  const dup=[...v];dup[10]=folio+'-DUP';
  const second=await db.query('INSERT INTO soac_m02.fichas(values_json) VALUES($1::jsonb) ON CONFLICT(phone) DO NOTHING RETURNING id',[JSON.stringify(dup)]);
  verified=reread.rows.length===1&&eq(reread.rows[0].values_json,v)&&audit.rows[0]?.n===1&&second.rows.length===0;
 }finally{
  try{await db.query('ROLLBACK')}catch(error){db.release(error);throw error}
  db.release();
 }
 const after=await pool.query('SELECT count(*)::int AS n FROM soac_m02.fichas WHERE folio=$1 OR folio=$2',[folio,folio+'-DUP']);
 const auditAfter=await pool.query("SELECT count(*)::int AS n FROM soac_m02.audit_events WHERE ficha_id=$1 AND actor_uid='internal-rollback-probe'",[id??-1]);
 return {status:verified&&after.rows[0]?.n===0&&auditAfter.rows[0]?.n===0?'verified':'failed',insertReadback:verified,rollbackClean:after.rows[0]?.n===0&&auditAfter.rows[0]?.n===0};
}
export async function probeCalendar(env=process.env,now=new Date()){
 if(!env.SOAC_M02_IMPORT_GOOGLE_JSON)return {status:'missing_credentials'};
 try{
  const auth=new GoogleAuth({credentials:JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON),scopes:['https://www.googleapis.com/auth/calendar.readonly']});
  const client=await auth.getClient(),end=new Date(now.getTime()+14*86400000);
  const {data:busy}=await client.request({url:'https://www.googleapis.com/calendar/v3/freeBusy',method:'POST',timeout:10000,data:{timeMin:now.toISOString(),timeMax:end.toISOString(),timeZone:'America/Mexico_City',items:[{id:calendar}]}});
  const entry=busy?.calendars?.[calendar],freeBusy=Array.isArray(entry?.busy)&&!entry.errors?.length;
  let eventsReadable=false;
  try{const {data}=await client.request({url:'https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(calendar)+'/events',params:{timeMin:now.toISOString(),timeMax:end.toISOString(),maxResults:1,fields:'items(id,status,start,end),nextPageToken'},timeout:10000});eventsReadable=Array.isArray(data?.items);}catch{}
  return {status:freeBusy&&eventsReadable?'verified':'calendar_permission_pending',freeBusy,eventsReadable};
 }catch(e){return {status:'calendar_unavailable',httpStatus:Number(e?.response?.status)||null};}
}
export async function probeOfficialRead(env=process.env){
 if(env.SOAC_M02_IMPORT_WORKBOOK_ID!==workbook||!env.SOAC_M02_IMPORT_GOOGLE_JSON)return {status:'configuration_pending'};
 const client=await new GoogleAuth({credentials:JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON),scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']}).getClient();
 const {data}=await client.request({url:'https://sheets.googleapis.com/v4/spreadsheets/'+workbook+'/values/'+encodeURIComponent("'CENTRO_DIGITAL_SOAC'!A6:AA6"),timeout:10000});
 const h=data?.values?.[0];
 return {status:h?.length===27&&h[0]==='Cliente / solicitante'&&h[1]==='Teléfono'&&h[10]==='Folios SOAC'?'verified':'header_mismatch'};
}