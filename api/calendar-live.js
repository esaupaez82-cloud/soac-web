import {GoogleAuth} from 'google-auth-library';
import {database,session} from '../lib/m02-providers.js';
import {failure,handleJson} from '../lib/m02-session.js';
const calendar='9888de5bfef9e01a458ab86577cc59a317e697db7d861407e44db1bac5839cb3@group.calendar.google.com';
const email=v=>String(v??'').trim().toLowerCase();
const blocked=r=>r.some(v=>/\bNO\s+(?:VOLVER\s+A\s+)?CONTACTAR\b|\bNO\s+RECONTACTAR\b|\bNO\s+ENVIAR\s+MENSAJES\b/i.test(String(v??'')));
export function matchCalendarEvent(event,rows){
 const guestEmails=[...new Set((event.attendees??[]).filter(a=>!a.self&&!a.organizer&&!a.resource&&a.responseStatus!=='declined').map(a=>email(a.email)).filter(Boolean))];
 const matching=rows.filter(r=>email(r[18])&&guestEmails.includes(email(r[18])));
 const unique=matching.length===1&&guestEmails.length===1;
 const valid=event.status==='confirmed'&&!!event.start?.dateTime&&!!event.end?.dateTime&&!!event.id;
 const record=unique&&String(matching[0][10]??'').trim()?matching[0]:null;
 return {id:String(event.id??''),start:event.start?.dateTime??'',end:event.end?.dateTime??'',title:String(event.summary??'Cita sin título').slice(0,180),status:valid?'EVENTO CONFIRMADO EN GOOGLE':event.status==='tentative'?'TENTATIVO':'REVISAR EVENTO',link:record&&valid?{folio:String(record[10]??''),restricted:blocked(record)}:null,review:matching.length>1||guestEmails.length>1?'COINCIDENCIA AMBIGUA':record?'COINCIDENCIA POR CORREO; COTEJAR IDENTIDAD':'SIN FICHA IDENTIFICADA'};
}
export async function readLiveCalendar(pool=database,env=process.env,now=new Date()){
 if(!env.SOAC_M02_IMPORT_GOOGLE_JSON)throw failure(503,'Agenda oficial no configurada.');
 const client=await new GoogleAuth({credentials:JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON),scopes:['https://www.googleapis.com/auth/calendar.readonly']}).getClient();
 const end=new Date(now.getTime()+14*86400000);
 const query={timeMin:now.toISOString(),timeMax:end.toISOString(),singleEvents:true,orderBy:'startTime',showDeleted:false,maxResults:250,fields:'items(id,status,summary,start,end,attendees(email,self,organizer,resource,responseStatus)),nextPageToken'};
 let items=[],pageToken;const seenPages=new Set();
 do{
  const {data}=await client.request({url:'https://www.googleapis.com/calendar/v3/calendars/'+encodeURIComponent(calendar)+'/events',params:{...query,...(pageToken?{pageToken}:{})},timeout:10000});
  if(!Array.isArray(data?.items))throw failure(503,'Agenda sin respuesta verificable.');
  items.push(...data.items);pageToken=data.nextPageToken;if(pageToken){if(seenPages.has(pageToken)||seenPages.size>=10)throw failure(503,'Agenda requiere revisión de paginación.');seenPages.add(pageToken);}
  if(items.length>1000||pageToken&&items.length===0)throw failure(503,'Agenda requiere revisión de paginación.');
 }while(pageToken);
 const {rows}=await pool.query('SELECT values_json FROM soac_m02.fichas ORDER BY id');
 const events=items.filter(e=>e.status!=='cancelled'&&e.start?.dateTime&&e.end?.dateTime).map(e=>matchCalendarEvent(e,rows.map(r=>r.values_json)));
 return {source:'CITAS AUTOMOTRIZ CLASA®',from:now.toISOString(),to:end.toISOString(),events};
}
export default function calendarLive(req,res){
 return handleJson(res,async()=>{
  session.requireSetup();await session.get(req);
  if(req.method!=='GET')throw failure(405,'Método no permitido.');
  const data=await readLiveCalendar();
  if(req.bdcScope&&!req.bdcScope.supervisor){const allowed=new Set(req.bdcScope.folios);data.events=data.events.filter(e=>e.link?.folio&&allowed.has(e.link.folio));}
  return data;
 });
}