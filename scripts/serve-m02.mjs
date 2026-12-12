import express from 'express';
import {execFile} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import auth from '../api/auth.js';
import customerPortal from '../api/customer-portal.js';
import m02 from '../api/m02.js';
import calendarLive,{readLiveCalendar} from '../api/calendar-live.js';
import caseTracking, {probeTracking} from '../api/case-tracking.js';
import directionOverview, {readDirection} from '../api/direction-overview.js';
import operationsReport, {readOperationsReport,summarizeOperations} from '../api/operations-report.js';
import unitPreparation, {probePreparationUpdate} from '../api/unit-preparation.js';
import casePayments, {probePaymentReceipt} from '../api/case-payments.js';
import financingCase, {probeFinancingFollowup} from '../api/financing-case.js';
import caseDocuments, {probeDocumentStorage} from '../api/case-documents.js';
import purchaseEstimates, {probePurchaseStorage} from '../api/purchase-estimates.js';
import financingQuotes, {probeQuoteStorage} from '../api/financing-quotes.js';
import catalogInventory from '../api/catalog-inventory.js';
import inventoryAdmin, {inventoryWriteAvailable,probeInventoryRegistration} from '../api/inventory-admin.js';
import {generateDraft} from '../lib/m02-drafts.js';
import {database} from '../lib/m02-providers.js';
import {readReconciliation} from '../lib/m02-reconciliation.js';
import {recoverVerified,previewUnidentified,syncApprovedRouting} from '../lib/m02-recovery-once.js';

const app = express();
app.disable('x-powered-by');
app.use(express.json({limit:'64kb'}));
app.get('/api/catalogo', catalogInventory);
app.all('/api/inventario', inventoryAdmin);
app.get('/modulo-03.html', (_req, res) => res.set('Cache-Control', 'no-store').sendFile(fileURLToPath(new URL('../public/inventario-soac.html', import.meta.url))));
app.get('/modulo-05.html', (_req, res) => res.set('Cache-Control', 'no-store').set('Referrer-Policy', 'no-referrer').sendFile(fileURLToPath(new URL('../public/financiamiento-soac.html', import.meta.url))));
app.get('/financiamiento-calculo.mjs', (_req, res) => res.type('text/javascript').sendFile(fileURLToPath(new URL('../public/financiamiento-calculo.mjs', import.meta.url))));
app.all('/api/cotizaciones', financingQuotes);
app.all('/api/propuestas-compra', purchaseEstimates);
app.get('/modulo-04.html', (_req,res)=>res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer').sendFile(fileURLToPath(new URL('../public/compra-soac.html',import.meta.url))));
app.get('/purchase-estimate.mjs', (_req,res)=>res.type('text/javascript').sendFile(fileURLToPath(new URL('../lib/purchase-estimate.js',import.meta.url))));
app.all('/api/expediente',caseDocuments);
app.get('/modulo-06.html', (_req,res)=>res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer').sendFile(fileURLToPath(new URL('../public/expediente-soac.html',import.meta.url))));
app.all('/api/gestion-financiamiento', financingCase);
app.get('/modulo-07.html', (_req,res)=>res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer').sendFile(fileURLToPath(new URL('../public/gestion-financiamiento-soac.html',import.meta.url))));
app.all('/api/pagos-cobranza', casePayments);
app.get('/modulo-08.html', (_req,res)=>res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer').sendFile(fileURLToPath(new URL('../public/pagos-cobranza-soac.html',import.meta.url))));
app.all('/api/preparacion', unitPreparation);
app.get('/modulo-09.html', (_req,res)=>res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer').sendFile(fileURLToPath(new URL('../public/preparacion-soac.html',import.meta.url))));
app.all('/api/reportes', operationsReport);
app.get('/portal-soac.html', (_req,res)=>res.set('Cache-Control','no-store').sendFile(fileURLToPath(new URL('../public/portal-soac.html',import.meta.url))));
app.get('/modulo-10.html', (_req,res)=>res.set('Cache-Control','no-store').sendFile(fileURLToPath(new URL('../public/reportes-soac.html',import.meta.url))));
app.get('/api/direccion', directionOverview);
app.get('/modulo-01.html', (_req,res)=>res.set('Cache-Control','no-store').sendFile(fileURLToPath(new URL('../public/direccion-soac.html',import.meta.url))));
app.get('/soac-premium.css', (_req,res)=>res.set('Cache-Control','public, max-age=300').type('text/css').sendFile(fileURLToPath(new URL('../public/soac-premium.css',import.meta.url))));
app.get('/soac-clasa.webp', (_req,res)=>res.set('Cache-Control','public, max-age=3600').type('image/webp').sendFile(fileURLToPath(new URL('../public/soac-clasa.webp',import.meta.url))));
app.get('/api/seguimiento',caseTracking);
app.get('/seguimiento-soac.html', (_req,res)=>res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer').sendFile(fileURLToPath(new URL('../public/seguimiento-soac.html',import.meta.url))));
app.get('/health', (_req, res) => res.status(204).end());
app.get(['/', '/firebase-login.html'], (_req, res) => res.set('Cache-Control', 'no-store').set('Cross-Origin-Opener-Policy', 'same-origin-allow-popups').type('html').send("<!doctype html><html lang=\"es\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\"><title>Business Development Center (BDC) CLASA®</title><style>body{font:1rem system-ui;background:#f4f4f5;color:#151515;margin:0;padding:2rem}main{max-width:32rem;margin:12vh auto;padding:2rem;background:#fff;border-radius:1rem}button{background:#a30019;color:white;border:0;border-radius:.5rem;padding:.8rem 1rem;font:inherit}button:disabled{opacity:.55}#status{min-height:1.5rem}</style><main><h1>Business Development Center (BDC) CLASA®</h1><button id=\"login\" disabled>Entrar con Google</button><button id=\"same-tab\" disabled>Entrar en esta pestaña</button><p role=\"status\" id=\"status\">Cargando acceso…</p></main><script type=\"module\">\nimport {initializeApp} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-app.js';\nimport {getAuth,GoogleAuthProvider,signInWithPopup,signInWithRedirect,getRedirectResult} from 'https://www.gstatic.com/firebasejs/11.10.0/firebase-auth.js';\nconst button=document.getElementById('login');\nconst returnPath=(()=>{\n try{\n  const target=new URL(new URLSearchParams(location.search).get('next')||'/modulo-02.html',location.origin);\n  if(target.origin===location.origin&&/^\\/(?:modulo-(?:0[1-9]|10)|portal-soac|seguimiento-soac)\\.html$/.test(target.pathname))return target.pathname+target.search;\n }catch{}\n return '/modulo-02.html';\n})();\nconst status=document.getElementById('status');\nasync function finish(user) {\n      const result=await fetch('/api/auth?action=firebase',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({idToken:await user.getIdToken()})});\n      if(result.ok){location.replace(returnPath);return;}\n      const payload=await result.json().catch(()=>({}));\n      status.textContent=result.status===403?'Cuenta pendiente de autorización.':(payload.error||'No se pudo iniciar sesión.');\n}\nasync function start() {\n  const current=await fetch('/api/auth?action=session',{cache:'no-store'}).catch(()=>null);\n  if(current?.ok){\n    location.replace(returnPath);\n    return;\n  }\ntry {\n  const response=await fetch('/api/auth?action=client-config');\n  if(!response.ok) throw Error();\n  const {firebase}=await response.json();\n  const auth=getAuth(initializeApp(firebase));\n  status.textContent='';\n  const sameTab=document.getElementById('same-tab');\n  sameTab.disabled=false;\n  sameTab.onclick=async()=>{\n    sameTab.disabled=true;\n    try {\n      sessionStorage.setItem('soac-redirect','1');\n      await signInWithRedirect(auth,new GoogleAuthProvider());\n    } catch(error) {\n      sessionStorage.removeItem('soac-redirect');\n      status.textContent='Google no pudo abrirse en esta pestaña ('+(error.code||'error')+').';\n      sameTab.disabled=false;\n    }\n  };\n  button.disabled=false;\n  getRedirectResult(auth).then(async outcome=>{\n    if(outcome?.user) await finish(outcome.user);\n    else if(sessionStorage.getItem('soac-redirect')) status.textContent='Google regresó sin confirmar tu sesión.';\n  }).catch(error=>{\n    status.textContent='Google no confirmó el regreso ('+(error.code||'error')+').';\n  }).finally(()=>sessionStorage.removeItem('soac-redirect'));\n  button.addEventListener('click',async()=>{\n    button.disabled=true;\n    status.textContent='Verificando sesión…';\n    try {\n      const {user}=await signInWithPopup(auth,new GoogleAuthProvider());\n      await finish(user);\n    } catch(error) {\n      status.textContent=error.code==='auth/unauthorized-domain'?'Este dominio aún debe autorizarse en Firebase.':['auth/popup-blocked','auth/popup-closed-by-user'].includes(error.code)?'La ventana de Google se cerró. Prueba Entrar en esta pestaña.':('No se pudo iniciar sesión con Google'+(error.code?.startsWith('auth/')?' ('+error.code+')':'')+'.');\n    } finally {button.disabled=false;}\n  });\n} catch { status.textContent='El acceso aún no está configurado.'; }\n}\nvoid start();\n</script></html>"));
app.get('/modulo-02.html', (_req, res) => res.set('Cache-Control', 'no-store').type('html').sendFile(fileURLToPath(new URL('../public/modulo-02.html',import.meta.url))));
app.get('/mi-espacio-clasa.html',(_req,res)=>res.set('Cache-Control','no-store').set('Referrer-Policy','no-referrer').set('Cross-Origin-Opener-Policy','same-origin-allow-popups').set('X-Frame-Options','DENY').sendFile(fileURLToPath(new URL('../public/mi-espacio-clasa.html',import.meta.url))));
app.all('/api/customer-portal',customerPortal);
app.all('/api/auth', auth);
app.all('/api/m02', m02);
app.all('/api/calendar-live',calendarLive);
const port = Number(process.env.PORT || 10000);
app.listen(port, '0.0.0.0', async () => {
  if (process.env.RENDER !== 'true') return;
  try {
    const response = await fetch('http://127.0.0.1:' + port + '/health', {
      redirect:'manual', signal:AbortSignal.timeout(5000)
    });
    console.log('M02 route: internal health ' + response.status);
  } catch {
    console.log('M02 route: internal health unavailable');
  }
});

async function checkPrivateDatabase() {
  if (!process.env.SOAC_M02_DATABASE_URL) {
    console.log('M02 readiness: database configuration missing');
    return;
  }
  try {
    const {rows} = await database.query("SELECT to_regclass('soac_m02.fichas') IS NOT NULL AS schema_ready");
    console.log('M02 readiness: database connected; schema ' + (rows[0].schema_ready ? 'ready' : 'missing'));
  } catch {
    console.log('M02 readiness: database connection failed');
  }
  for (const key of ['SOAC_M02_IMPORT_GOOGLE_JSON', 'SOAC_M02_IMPORT_WORKBOOK_ID', 'SOAC_FIREBASE_ADMIN_JSON']) {
    console.log('M02 readiness: ' + key + (process.env[key] ? ' configured' : ' missing'));
  }
}
if (process.env.RENDER === 'true') void checkPrivateDatabase();

// Internal aggregate-only probe: no customer details and no writes.
if (process.env.RENDER === 'true') {
  void readReconciliation(database)
    .then(result => console.log('M02 canonical reconciliation: ' + JSON.stringify(result)))
    .catch(() => console.log('M02 canonical reconciliation: unavailable'));
}

// Explicit one-shot recovery; no data or credentials in logs.
if (process.env.RENDER === 'true') {
  void previewUnidentified(database).then(result=>console.log('M02 unidentified preview: '+JSON.stringify(result)))
    .catch(()=>console.log('M02 unidentified preview: unavailable'));
}
if (process.env.RENDER === 'true' && (process.env.SOAC_M02_RECOVER_ONCE === '401:299:26' || /^unidentified:401:325:[1-9][0-9]?$/.test(process.env.SOAC_M02_RECOVER_ONCE||''))) {
  void recoverVerified(database).then(result => console.log('M02 controlled recovery: '+JSON.stringify(result)))
    .catch(error => console.log('M02 controlled recovery: '+error.message));
}

if (process.env.RENDER === 'true' && process.env.SOAC_M02_RUN_IMPORT === 'true') {
  const script = fileURLToPath(new URL('./import-m02-official.mjs', import.meta.url));
  execFile(process.execPath, [script], {timeout:180000}, (error, stdout, stderr) => {
    if (error) {
      const code = /Código: ([A-Za-z0-9_]+)/.exec(stderr)?.[1] || 'unknown';
      console.log('M02 import stopped: ' + code);
      return;
    }
    try {
      const {counts, clearedInvalidPhones, alreadyImported} = JSON.parse(stdout);
      console.log('M02 import verified: ' + JSON.stringify({counts, clearedInvalidPhones, alreadyImported}));
    } catch {
      console.log('M02 import result could not be verified');
    }
  });
}

if (process.env.RENDER === 'true' && process.env.SOAC_M02_SYNC_ROUTING_ONCE === '401:400:11') {
  void syncApprovedRouting(database).then(result=>console.log('M02 approved routing sync: '+JSON.stringify(result)))
    .catch(error=>console.log('M02 approved routing sync: '+error.message));
}

async function checkFirebaseAdmin() {
  const credentialJson = process.env.SOAC_FIREBASE_ADMIN_JSON;
  if (!credentialJson) return;
  let credential;
  let web;
  try {
    credential = JSON.parse(credentialJson.trim());
    web = JSON.parse(process.env.SOAC_FIREBASE_WEB_CONFIG_JSON);
  } catch {
    console.log('M02 Firebase: invalid JSON');
    return;
  }
  if (credential.project_id !== 'soac-centro-digital-acceso' || web.projectId !== credential.project_id) {
    console.log('M02 Firebase: project mismatch');
    return;
  }
  try {
    const {cert, initializeApp, deleteApp} = await import('firebase-admin/app');
    const {getAuth} = await import('firebase-admin/auth');
    const app = initializeApp({credential:cert(credential)}, 'soac-m02-readiness');
    try {
      await getAuth(app).listUsers(1);
      console.log('M02 Firebase: admin connection verified');
    } finally {
      await deleteApp(app);
    }
  } catch {
    console.log('M02 Firebase: admin connection rejected');
  }
}
if (process.env.RENDER === 'true') void checkFirebaseAdmin();

async function checkTestFicha() {
  try {
    const {rows} = await database.query(
      "SELECT count(*)::int AS total, count(*) FILTER (WHERE phone = $1 AND lower(values_json ->> 0) LIKE 'prueba soac%')::int AS matched FROM soac_m02.fichas",
      ['5500000099']
    );
    console.log('M02 test ficha: matches=' + rows[0].matched + ' total=' + rows[0].total);
    const audit = await database.query(
      "SELECT count(*)::int AS creates, count(DISTINCT ficha_id)::int AS distinct_records FROM soac_m02.audit_events WHERE action = 'create'"
    );
    console.log('M02 create audit: saves=' + audit.rows[0].creates + ' distinct=' + audit.rows[0].distinct_records);
  } catch {
    console.log('M02 test ficha: verification unavailable');
  }
}
if (process.env.RENDER === 'true') void checkTestFicha();

async function checkDraftReadiness() {
  if (!process.env.OPENAI_API_KEY) {
    console.log('M02 draft readiness: key missing');
    return;
  }
  try {
    await generateDraft('Cita');
    console.log('M02 draft readiness: generation verified');
  } catch {
    console.log('M02 draft readiness: generation unavailable');
  }
}
if (process.env.RENDER === 'true') void checkDraftReadiness();

if (process.env.RENDER === 'true') {
  void probeQuoteStorage().then(result=>console.log('M05 storage: '+result))
    .catch(()=>console.log('M05 storage: verification failed'));
}

if (process.env.RENDER === 'true') {
  void probePurchaseStorage().then(result=>console.log('M04 storage: '+result))
    .catch(()=>console.log('M04 storage: verification failed'));
}

if (process.env.RENDER === 'true') {
  void probeDocumentStorage().then(result=>console.log('M06 storage: '+result))
    .catch(()=>console.log('M06 storage: verification failed'));
}

if (process.env.RENDER === 'true') {
  void readOperationsReport('30').then(({metrics})=>{
    if(Object.keys(metrics).length!==4||!Object.values(metrics).every(Number.isInteger))throw Error('Invalid metrics');
    console.log('M10 report: query verified');
  }).catch(()=>console.log('M10 report: verification failed'));
}

if (process.env.RENDER === 'true') {
  void readDirection().then(metrics=>{
    if(Object.keys(metrics).length!==5||!Object.values(metrics).every(Number.isInteger))throw Error('Invalid metrics');
    console.log('M01 direction: query verified');
  }).catch(()=>console.log('M01 direction: verification failed'));
}

if (process.env.RENDER === 'true' && process.env.OPENAI_API_KEY) {
  const report={start:'2026-11-01',end:'2026-11-02',metrics:{new_cases:2,purchase_estimates:1,financing_quotes:3,document_events:0}};
  void summarizeOperations(report).then(()=>console.log('M10 AI: generation verified'))
    .catch(()=>console.log('M10 AI: verification failed'));
}

if (process.env.RENDER === 'true') {
  void inventoryWriteAvailable().then(canEdit=>console.log('M03 write access: '+(canEdit?'confirmed':'not confirmed')))
    .catch(()=>console.log('M03 write access: not confirmed'));
}

if(process.env.RENDER==='true'){
  void probeInventoryRegistration().then(()=>console.log('M03 registration: live template verified'))
    .catch(()=>console.log('M03 registration: verification failed'));
}

if(process.env.RENDER==='true'){
  void probeFinancingFollowup().then(()=>console.log('M07 followup: workbook and audit verified'))
    .catch(()=>console.log('M07 followup: verification failed'));
}

if(process.env.RENDER==='true'){
  void probePaymentReceipt().then(()=>console.log('M08 receipt: workbook and audit verified'))
    .catch(()=>console.log('M08 receipt: verification failed'));
}

if(process.env.RENDER==='true'){
  void probePreparationUpdate().then(()=>console.log('M09 preparation: workbook and audit verified'))
    .catch(()=>console.log('M09 preparation: verification failed'));
}

if(process.env.RENDER==='true'){
  void probeTracking().then(()=>console.log('SOAC tracking: workbook and database verified'))
    .catch(()=>console.log('SOAC tracking: verification failed'));
}

// Explicit reversible verification; no persistent test customer or calendar event.
if(process.env.RENDER==='true' && process.env.SOAC_LIVE_PROBE==='20261209') {
  void import('../lib/m02-live-probe.js').then(async m=>{
    for(const [name,fn] of [['save',()=>m.probeSave(database)],['calendar',()=>m.probeCalendar()],['official',()=>m.probeOfficialRead()]]){
      try{console.log('CLASA LIVE PROBE '+name+': '+JSON.stringify(await fn()));}catch{console.log('CLASA LIVE PROBE '+name+': failed');}
    }
  });
}

if(process.env.RENDER==='true')void readLiveCalendar().then(r=>console.log('CLASA LIVE CALENDAR VIEW: '+JSON.stringify({status:'verified',events:r.events.length,matched:r.events.filter(e=>e.link).length}))).catch(()=>console.log('CLASA LIVE CALENDAR VIEW: unavailable'));
