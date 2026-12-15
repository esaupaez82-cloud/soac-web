import {cert,getApps,initializeApp} from 'firebase-admin/app';
import {getAuth} from 'firebase-admin/auth';
import {GoogleAuth} from 'google-auth-library';
import {database} from '../lib/m02-providers.js';
import {failure,handleJson} from '../lib/m02-session.js';
import {reactivateCustomer} from '../lib/customer-reactivation.js';
import {approvedProfileConfig,publicOrigin,registerVerifiedProfile} from '../lib/public-profile.js';
import {headers as profileHeaders} from '../lib/web-intake.js';
const cookieName='__Host-clasa_customer',ttl=3600000;
const workbook='1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const normalized=v=>String(v??'').trim().toLowerCase();
const phone=v=>{const s=String(v??'').trim(),d=s.replace(/\D/g,'');return /^\+?[0-9 ()-]{10,32}$/.test(s)&&/^(521?)?\d{10}$/.test(d)?d.slice(-10):''};
const validEmail=e=>/^[^\s@]+@gmail\.com$/.test(e);
const operations=new Map([['COMPRA CONTADO','Compra de contado'],['COMPRA FINANCIAMIENTO','Compra con financiamiento'],['SOLO VENTA','Venta de tu automóvil'],['TOMA A CUENTA','Toma a cuenta']]);
const pending=()=>({state:'review'});
export function resolveCustomer(claims,official,stored){
 const email=normalized(claims?.email);
 if(claims?.email_verified!==true||claims?.firebase?.sign_in_provider!=='google.com'||!validEmail(email))return pending();
 const match=rows=>rows.filter(r=>normalized(r[18])===email);
 const a=match(official),b=match(stored);
 if(a.length!==1||b.length!==1)return pending();
 const x=a[0],y=b[0],tel=phone(x[1]),folio=String(x[10]??'').trim();
 if(!tel||!folio||phone(y[1])!==tel||String(y[10]??'').trim()!==folio||normalized(x[0])!==normalized(y[0])||!normalized(x[0])||/POR IDENTIFICAR|SIN NOMBRE|DESCONOCIDO/i.test(String(x[0])))return pending();
 if(official.filter(r=>phone(r[1])===tel||String(r[10]??'').trim()===folio).length!==1||stored.filter(r=>phone(r[1])===tel||String(r[10]??'').trim()===folio).length!==1)return pending();
 if(normalized(x[3])!==normalized(y[3]))return pending();
 // Minimal customer-facing data only; never return notes, credit, files, phone or other clients.
 const operation=operations.get(String(x[3]??'').trim().toUpperCase());
 return {state:'linked',operation:operation??'Atención comercial'};
}
function requireSetup(env){
 if(env.SOAC_CUSTOMER_PORTAL_ENABLED!=='true'||env.SOAC_M02_IMPORT_WORKBOOK_ID!==workbook||!env.SOAC_FIREBASE_ADMIN_JSON||!env.SOAC_M02_IMPORT_GOOGLE_JSON)throw failure(503,'Acceso temporalmente no disponible.');
}
function auth(env){
 const name='soac-customer-portal';
 const app=getApps().find(a=>a.name===name)??initializeApp({credential:cert(JSON.parse(env.SOAC_FIREBASE_ADMIN_JSON))},name);
 return getAuth(app);
}
function requireOrigin(req,env){
 if(req.headers.origin!==env.SOAC_M02_ORIGIN)throw failure(403,'Origen no autorizado.');
}
const cookie=(value,age)=>cookieName+'='+value+'; Path=/; Secure; HttpOnly; SameSite=Strict; Max-Age='+age;
const extract=req=>req.headers.cookie?.split(';').map(p=>p.trim()).find(p=>p.startsWith(cookieName+'='))?.slice(cookieName.length+1);
const limits=new Map();
function limit(uid,now=Date.now()){
 for(const [k,v] of limits)if(v.until<=now)limits.delete(k);
 const v=limits.get(uid)??{n:0,until:now+60000};
 if(v.n>=5||(!limits.has(uid)&&limits.size>=2000))throw failure(429,'Intenta nuevamente en un minuto.');
 limits.set(uid,{n:v.n+1,until:v.until});
}
export async function lookupCustomer(claims,pool=database,env=process.env){
 if(claims?.email_verified!==true||claims?.firebase?.sign_in_provider!=='google.com'||!validEmail(normalized(claims.email)))return pending();
 const client=await new GoogleAuth({credentials:JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON),scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']}).getClient();
 const {data}=await client.request({url:'https://sheets.googleapis.com/v4/spreadsheets/'+workbook+'/values/'+encodeURIComponent("'CENTRO_DIGITAL_SOAC'!A6:AA"),params:{valueRenderOption:'FORMATTED_VALUE'},timeout:10000});
 const [h,...rows]=data?.values??[];
 if(h?.length!==27||h[0]!=='Cliente / solicitante'||h[1]!=='Teléfono'||h[10]!=='Folios SOAC'||h[18]!=='Correo')throw failure(503,'Fuente oficial no verificada.');
 const stored=(await pool.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(r=>r.values_json);
 return resolveCustomer(claims,rows,stored);
}
async function writableSource(env){
 const client=await new GoogleAuth({credentials:JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON),scopes:['https://www.googleapis.com/auth/spreadsheets']}).getClient();
 const endpoint='https://sheets.googleapis.com/v4/spreadsheets/'+workbook+'/values/';
 const range="'CENTRO_DIGITAL_SOAC'!A6:AA";
 const headers=['Cliente / solicitante','Teléfono','Vehículo / interés','Operación','Etapa','Siguiente acción','Responsable','Próximo contacto','WhatsApp','Control de contacto','Folios SOAC','Financiera','Folio financiera','Expediente completo','Faltantes / cotejo','Cita registrada','Carpeta expediente','INE registrada','Correo','Último contacto','Observaciones de cruce','Fuentes y filas','Enlaces de origen','ID directorio','Resultado de gestión','Fecha de gestión','Prioridad de revisión'];
 const pad=r=>Array.from({length:27},(_,i)=>String(r?.[i]??''));
 const equal=(a,b)=>JSON.stringify(pad(a))===JSON.stringify(pad(b));
 const read=async()=>{
  const {data}=await client.request({url:endpoint+encodeURIComponent(range),params:{valueRenderOption:'FORMATTED_VALUE'},timeout:10000});
  const [h,...rows]=data?.values??[];
  if(!Array.isArray(h)||JSON.stringify(h)!==JSON.stringify(headers))throw failure(503,'Fuente oficial no verificada.');
  return {rows};
 };
 return {read,async updateAction(folio,previous,next){
  const {rows}=await read();
  const found=rows.flatMap((r,i)=>String(r[10]??'')===folio?[{r,i}]:[]);
  if(found.length!==1||!equal(found[0].r,previous))throw failure(409,'La ficha cambió durante la consulta.');
  const rowNumber=found[0].i+7,cell="'CENTRO_DIGITAL_SOAC'!F"+rowNumber;
  const {data:raw}=await client.request({url:endpoint+encodeURIComponent(cell),params:{valueRenderOption:'FORMULA'},timeout:10000});
  const value=String(raw?.values?.[0]?.[0]??'');
  if(value.startsWith('=')||value!==String(previous[5]??''))throw failure(409,'La acción anterior requiere revisión.');
  const {data}=await client.request({url:endpoint+encodeURIComponent(cell),method:'PUT',params:{valueInputOption:'RAW'},data:{range:cell,majorDimension:'ROWS',values:[[next]]},timeout:10000});
  if(data?.spreadsheetId!==workbook||data?.updatedCells!==1)throw failure(503,'Escritura oficial pendiente.');
 }};
}
async function verifiedClaims(req,env){
 const value=extract(req);if(!value||value.length>10000)throw failure(401,'Inicia sesión.');
 let claims;try{claims=await auth(env).verifySessionCookie(value,true)}catch{throw failure(401,'Inicia sesión.');}
 if(claims.email_verified!==true||claims.firebase?.sign_in_provider!=='google.com'||!validEmail(normalized(claims.email)))throw failure(403,'Cuenta no verificada.');
 limit(claims.uid||claims.sub);return claims;
}
async function profileSource(env){
 const client=await new GoogleAuth({credentials:JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON),scopes:['https://www.googleapis.com/auth/spreadsheets']}).getClient();
 const root='https://sheets.googleapis.com/v4/spreadsheets/'+workbook+'/values/'+encodeURIComponent("'CENTRO_DIGITAL_SOAC'!A6:AA");
 return {async read(){
  const {data}=await client.request({url:root,params:{valueRenderOption:'FORMATTED_VALUE'},timeout:10000});
  const [headers,...rows]=data?.values??[];
  if(JSON.stringify(headers)!==JSON.stringify(profileHeaders))throw failure(503,'Fuente oficial no verificada.');
  return {headers,rows:rows.filter(r=>r.some(v=>String(v??'').trim()))};
 },async append(row){
  const {data}=await client.request({url:root+':append',method:'POST',params:{valueInputOption:'RAW',insertDataOption:'INSERT_ROWS'},data:{majorDimension:'ROWS',values:[row]},timeout:10000});
  if(data?.spreadsheetId!==workbook||data?.updates?.updatedRows!==1)throw failure(503,'Registro pendiente de verificar.');
 }};
}
const profileBudget={n:0,until:0};
function checkProfileBudget(now=Date.now()){
 if(profileBudget.until<=now){profileBudget.n=0;profileBudget.until=now+60000;}
 if(++profileBudget.n>30)throw failure(429,'Intenta nuevamente en un minuto.');
}
async function publicProfile(req,res,env,action){
 const origin=req.headers.origin;
 if(origin!==publicOrigin)throw failure(403,'Origen no autorizado.');
 res.setHeader('Access-Control-Allow-Origin',publicOrigin);
 res.setHeader('Vary','Origin');
 res.setHeader('Access-Control-Allow-Methods','GET, POST, OPTIONS');
 res.setHeader('Access-Control-Allow-Headers','Content-Type');
 const config=approvedProfileConfig(env);
 if(req.method==='OPTIONS'){res.statusCode=200;return {ok:true};}
 if(action==='profile-config'&&req.method==='GET'){
  if(!config)return {enabled:false};
  const c=JSON.parse(env.SOAC_FIREBASE_WEB_CONFIG_JSON);
  return {enabled:true,privacy:config,firebase:Object.fromEntries(['apiKey','authDomain','projectId','appId','messagingSenderId'].filter(k=>typeof c[k]==='string').map(k=>[k,c[k]]))};
 }
 if(!config)throw failure(503,'Registro de perfil pendiente de habilitar.');
 if(action!=='register-profile'||req.method!=='POST'||!req.is('application/json'))throw failure(405,'Método no permitido.');
 checkProfileBudget();
 const token=req.body?.idToken;
 if(typeof token!=='string'||!token||token.length>10000)throw failure(401,'Confirma tu correo con Google.');
 let claims;try{claims=await auth(env).verifyIdToken(token,true)}catch{throw failure(401,'Confirma tu correo con Google.');}
 limit(claims.uid||claims.sub);
 return registerVerifiedProfile(database,await profileSource(env),claims,req.body,config);
}

export default function customerPortal(req,res){
 return handleJson(res,async()=>{
  const env=process.env;requireSetup(env);
  const action=new URL(req.url,'http://localhost').searchParams.get('action');
  if(action==='profile-config'||action==='register-profile')return publicProfile(req,res,env,action);
  if(req.method==='GET'&&action==='config'){
   const c=JSON.parse(env.SOAC_FIREBASE_WEB_CONFIG_JSON);
   return {firebase:Object.fromEntries(['apiKey','authDomain','projectId','appId','messagingSenderId'].filter(k=>typeof c[k]==='string').map(k=>[k,c[k]]))};
  }
  if(req.method==='POST'){
   requireOrigin(req,env);
   if(action==='logout'){res.setHeader('Set-Cookie',cookie('',0));return {ok:true};}
   if(action==='reactivate'){
    if(env.SOAC_CUSTOMER_REACTIVATION_ENABLED!=='true')throw failure(503,'Reactivación pendiente de habilitar.');
    if(!req.is('application/json')||typeof req.body?.requestId!=='string'||req.body?.confirm!==true)throw failure(400,'Confirma la solicitud.');
    const claims=await verifiedClaims(req,env);
    return reactivateCustomer(database,await writableSource(env),'customer:'+String(claims.uid||claims.sub),claims,req.body.requestId,resolveCustomer);
   }
   if(action!=='login'||!req.is('application/json'))throw failure(400,'Solicitud inválida.');
   const token=req.body?.idToken;
   if(typeof token!=='string'||token.length>10000)throw failure(401,'Acceso no verificado.');
   let claims;try{claims=await auth(env).verifyIdToken(token,true)}catch{throw failure(401,'Acceso no verificado.');}
   const age=Date.now()/1000-claims.auth_time;
   if(!Number.isFinite(age)||age< -30||age>300||claims.email_verified!==true||claims.firebase?.sign_in_provider!=='google.com')throw failure(401,'Vuelve a iniciar sesión con Google.');
   limit(claims.uid||claims.sub);
   const result=await lookupCustomer(claims);
   if(result.state!=='linked'){res.setHeader('Set-Cookie',cookie('',0));return result;}
   res.setHeader('Set-Cookie',cookie(await auth(env).createSessionCookie(token,{expiresIn:ttl}),ttl/1000));
   return result;
  }
  if(req.method==='GET'&&action==='session'){
   const value=extract(req);if(!value||value.length>10000)throw failure(401,'Inicia sesión.');
   let claims;try{claims=await auth(env).verifySessionCookie(value,true)}catch{throw failure(401,'Inicia sesión.');}
   limit(claims.uid||claims.sub);
   return lookupCustomer(claims);
  }
  throw failure(405,'Método no permitido.');
 });
}