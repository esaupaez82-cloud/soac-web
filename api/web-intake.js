import {GoogleAuth} from 'google-auth-library';
import {database,session} from '../lib/m02-providers.js';
import {failure,handleJson} from '../lib/m02-session.js';
import {workbook,registerWebIntake} from '../lib/web-intake.js';

const endpoint='https://sheets.googleapis.com/v4/spreadsheets/'+workbook;
const range="'CENTRO_DIGITAL_SOAC'!A6:AA";
const calendar='9888de5bfef9e01a458ab86577cc59a317e697db7d861407e44db1bac5839cb3@group.calendar.google.com';

export async function officialSource(env=process.env){
 if(env.SOAC_M02_IMPORT_WORKBOOK_ID!==workbook||!env.SOAC_M02_IMPORT_GOOGLE_JSON)throw failure(503,'Fuente oficial sin verificar.');
 const client=await new GoogleAuth({credentials:JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON),scopes:['https://www.googleapis.com/auth/spreadsheets']}).getClient();
 return {
  async read(){
   const {data}=await client.request({url:endpoint+'/values/'+encodeURIComponent(range)+'?valueRenderOption=FORMATTED_VALUE',timeout:10000});
   const [headers,...rows]=data?.values??[];
   if(!Array.isArray(headers))throw failure(503,'Fuente oficial no disponible.');
   return {headers,rows:rows.filter(r=>r.some(v=>String(v??'').trim()))};
  },
  async append(row){
   const {data}=await client.request({url:endpoint+'/values/'+encodeURIComponent(range)+':append?valueInputOption=RAW&insertDataOption=INSERT_ROWS',method:'POST',timeout:10000,data:{majorDimension:'ROWS',values:[row]}});
   if(data?.spreadsheetId!==workbook||data?.updates?.updatedRows!==1)throw failure(503,'Escritura oficial pendiente de confirmar.');
  }
 };
}

// A read-only aggregate probe: never exposes calendar entries or writes an event.
export async function calendarCapability(env=process.env){
 if(!env.SOAC_M02_IMPORT_GOOGLE_JSON)return false;
 try{
  const client=await new GoogleAuth({credentials:JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON),scopes:['https://www.googleapis.com/auth/calendar.freebusy']}).getClient();
  const start=new Date(),end=new Date(start.getTime()+86400000);
  const {data}=await client.request({url:'https://www.googleapis.com/calendar/v3/freeBusy',method:'POST',timeout:10000,data:{timeMin:start.toISOString(),timeMax:end.toISOString(),timeZone:'America/Mexico_City',items:[{id:calendar}]}});
  const entry=data?.calendars?.[calendar];
  return !!entry&&Array.isArray(entry.busy)&&!entry.errors?.length;
 }catch{return false;}
}

export default function webIntake(req,res){
 return handleJson(res,async()=>{
  session.requireSetup();
  const user=await session.get(req);
  if(!user.write)throw failure(403,'Se requiere un operador autorizado.');
  if(req.method==='GET'){
   const source=await officialSource();
   const official=await source.read();
   return {officialReadable:official.headers.length===27,operatorIntakeEnabled:process.env.SOAC_WEB_INTAKE_ENABLED==='true',calendarFreeBusy:await calendarCapability(),publicIntakeEnabled:false,creditCheckEnabled:false};
  }
  if(req.method!=='POST')throw failure(405,'Método no permitido.');
  session.requireOrigin(req);
  if(!req.is('application/json'))throw failure(415,'Formato inválido.');
  if(process.env.SOAC_WEB_INTAKE_ENABLED!=='true')throw failure(503,'Recepción de solicitudes web pendiente de habilitar.');
  const source=await officialSource();
  return registerWebIntake(database,user.uid,req.body,source);
 });
}