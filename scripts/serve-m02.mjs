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
app.get('/modulo-02.html', (_req, res) => res.set('Cache-Control', 'no-store').type('html').send("<!doctype html><html lang=\"es\"><meta charset=\"utf-8\"><meta name=\"viewport\" content=\"width=device-width,initial-scale=1\"><meta name=\"robots\" content=\"noindex\"><title>BDC CLASA® · Gestión comercial</title><style>:root{color-scheme:light;--red:#b40920;--ink:#19191c;--muted:#555961;--line:#e7e7ea}*{box-sizing:border-box}body{margin:0;background:#f3f3f2;color:var(--ink);font:1rem system-ui,sans-serif}main{max-width:76rem;margin:auto;padding:clamp(.75rem,3vw,2rem)}header,.tools{display:flex;gap:.75rem;flex-wrap:wrap;align-items:center;justify-content:space-between}header{padding:1.3rem clamp(1rem,3vw,2rem);margin-bottom:1rem;background:#fff;border:1px solid var(--line);border-top:4px solid var(--red);border-radius:1rem}header h1{margin:.25rem 0;font-size:clamp(1.55rem,5vw,2.4rem);letter-spacing:-.04em}header .brand{margin:0;color:var(--red);font-size:.75rem;font-weight:750;letter-spacing:.07em}header .description{margin:.4rem 0 0;color:var(--muted)}section,dialog{background:#fff;border:1px solid var(--line);border-radius:1rem;padding:clamp(.8rem,2vw,1.4rem)}button,input,textarea,select{font:inherit;min-height:2.6rem;padding:.55rem .75rem;border:1px solid #c9c9ce;border-radius:.55rem;color:inherit}button{cursor:pointer;background:#fff;font-weight:650}button:focus-visible,input:focus-visible,textarea:focus-visible{outline:2px solid var(--red);outline-offset:2px}.primary{background:var(--red);color:#fff;border-color:var(--red)}.tools input{flex:1 1 16rem;min-width:0}.tools button{flex:0 0 auto}#status{color:var(--muted);font-size:.9rem}#list{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,23rem),1fr));gap:.75rem}article{display:flex;flex-direction:column;align-items:flex-start;justify-content:space-between;gap:.75rem;padding:1rem;border:1px solid var(--line);border-radius:.8rem;overflow-wrap:anywhere}article p{margin:.35rem 0;color:var(--muted);font-size:.9rem}article h2{margin:0 0 .5rem;font-size:1.1rem}dialog{width:min(90vw,48rem);color:var(--ink)}dialog::backdrop{background:#19191c80}label{display:grid;gap:.25rem;margin:.8rem 0}textarea{min-height:5rem}[hidden]{display:none!important}#save-result{background:#e9f8ed;color:#16572b;padding:.7rem;border-radius:.4rem}#error{color:#9a1025}@media(max-width:480px){.tools input{flex-basis:100%}header{gap:1rem}}nav{margin-bottom:1rem}nav [aria-pressed=true]{border-color:var(--red);color:var(--red)}fieldset{margin:.8rem 0;border:1px solid var(--line);border-radius:.55rem}#appointments-list{overflow:auto}table{width:100%;border-collapse:collapse}th,td{text-align:left;padding:.65rem;border-bottom:1px solid var(--line)}.bdc-metrics{display:grid;grid-template-columns:repeat(auto-fit,minmax(135px,1fr));gap:.65rem;margin:1rem 0}.bdc-metrics>div{border:1px solid var(--line);border-radius:.75rem;padding:.8rem;background:#fff}.bdc-metrics strong{display:block;font-size:1.55rem;color:var(--red)}.bdc-metrics span{font-size:.82rem;color:var(--muted)}.workspace-links{display:flex;flex-wrap:wrap;gap:.6rem;margin:1rem 0}.workspace-links a{display:inline-block;border:1px solid var(--line);border-radius:.5rem;padding:.6rem;text-decoration:none;font-weight:650;color:var(--ink)}.workspace-links a[hidden]{display:none}.section-label{font-size:.75rem;color:var(--muted);text-transform:uppercase;letter-spacing:.07em;font-weight:700}.restriction{color:#9a1025!important;font-weight:700}.bdc-notice{padding:.7rem;background:#f7f5f0;border-radius:.6rem;font-size:.88rem}/* BDC responsive workspace */\n.header-links{display:flex;align-items:center;flex-wrap:wrap;gap:.65rem 1rem}\n.bdc-metrics{grid-template-columns:repeat(auto-fit,minmax(min(100%,145px),1fr))}\n.bdc-notice{margin:1rem 0}.bdc-notice summary{cursor:pointer;font-weight:650}\n.source-tag{color:var(--red);font-weight:700;font-size:.8rem}\n#list article>div{min-width:0;width:100%}\n#list article>button{min-height:44px;width:100%}\n#dialog{max-height:calc(100dvh - 24px);overflow:auto;max-width:calc(100vw - 24px);margin:auto}\n#fields{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 .85rem}\n#fields label,#fields input,#fields textarea,#fields select,fieldset{min-width:0;max-width:100%}\n#fields input,#fields textarea,#fields select{width:100%}\n#fields label:has(textarea),#fields>.restriction{grid-column:1/-1}\n.record-actions{position:sticky;bottom:0;display:flex;gap:.65rem;flex-wrap:wrap;background:white;padding:.8rem 0;border-top:1px solid var(--line);margin-top:1rem}\n.record-actions button{flex:1 1 130px;min-height:44px}\n#whatsapp-link{display:block;min-height:44px;padding:.6rem;border:1px solid var(--line);border-radius:.55rem;font-weight:700;overflow-wrap:anywhere}\n@media(max-width:600px){body main{width:100%;padding:12px}main>header{padding:1rem}.header-links{gap:.65rem}header h1{font-size:1.8rem}\n.tools{display:grid;grid-template-columns:minmax(0,1fr);gap:.65rem}.tools>*{width:100%;min-width:0}\n.tools a{text-align:center;padding:.5rem}\n.bdc-metrics{grid-template-columns:repeat(2,minmax(0,1fr));gap:.5rem}.bdc-metrics>div{padding:.65rem}\n#list{grid-template-columns:minmax(0,1fr)}#dialog{width:calc(100vw - 20px);padding:1rem}\n#fields{grid-template-columns:minmax(0,1fr)}.workspace-links{display:grid;grid-template-columns:minmax(0,1fr)}\n.workspace-links a{text-align:center;min-height:44px}button,input,select,textarea{font-size:16px;min-height:44px}}\n/* daily queue */\n.signal,.priority-summary{border-left:5px solid;padding:.75rem;border-radius:.5rem;font-weight:750;line-height:1.4;margin:.75rem 0}\n.red{color:#a20d20;background:#fff0f1;border-color:#c81530}.amber{color:#805000;background:#fff6df;border-color:#d99b00}.green{color:#145b36;background:#eaf8ef;border-color:#259451}.gray{color:#4b4d55;background:#f2f2f3;border-color:#85858a}\n.conversation-status{padding:.75rem;background:#f4f5f5;border-radius:.5rem;margin-bottom:1rem}.conversation-status p{margin:.4rem 0 0;font-size:.88rem;color:#555}\n.queue-tools{margin:1rem 0}#list{grid-template-columns:minmax(0,1fr)}\n#daily-result p{font-size:.85rem;color:var(--muted)}#daily-result select,#daily-result textarea{width:100%;max-width:100%}\n</style><link rel=\"stylesheet\" href=\"/soac-premium.css\"><main><header><div class=\"soac-brand\"><img src=\"/soac-clasa.webp\" alt=\"Automotriz CLASA Seminuevos\" width=\"440\" height=\"118\"><a href=\"/portal-soac.html\">Módulos SOAC</a></div><div><p class=\"brand\">AUTOMOTRIZ CLASA® · SOAC® V4 MAESTRO PREMIUM</p><h1>BDC CLASA®</h1><p class=\"description\">Una ficha a la vez · prioridad y seguimiento diario</p></div><div class=\"header-links\"><a href=\"/modulo-01.html\">Dirección</a><a href=\"/modulo-03.html\">Inventario</a><a href=\"/modulo-10.html\">Reportes</a><button id=\"logout\">Cerrar sesión</button></div></header><section><nav class=\"tools\" aria-label=\"Vistas del BDC CLASA®\"><button id=\"main-view\" aria-pressed=\"true\">Fichas · gestión diaria</button><button id=\"appointments-view\" aria-pressed=\"false\">Citas registradas</button><a href=\"https://calendar.app.google/S1JFiGX2v1BHbWHY8\" target=\"_blank\" rel=\"noopener noreferrer\">Agenda oficial de citas</a></nav><div id=\"fichas\"><div id=\"metrics\" class=\"bdc-metrics\" aria-label=\"Indicadores operativos\"></div><div class=\"workspace-links\"><a href=\"https://automotriz-clasa-sitio-publico.vercel.app/asesor/index.html\" target=\"_blank\" rel=\"noopener noreferrer\">Atención web al cliente</a></div><details id=\"lookup\" class=\"bdc-notice\"><summary>Localizar ficha específica (consulta)</summary><div class=\"tools\"><input id=\"search\" placeholder=\"Nombre, teléfono, correo, vehículo o folio\" aria-label=\"Buscar ficha\"><select id=\"filter\" aria-label=\"Filtrar clientes\"><option value=\"all\">Todas las fichas</option><option value=\"work\">Disponibles para seguimiento</option><option value=\"restricted\">Con restricciones de seguimiento</option><option value=\"unclassified\">Por clasificar</option><option value=\"COMPRA CONTADO\">Compra de contado</option><option value=\"COMPRA FINANCIAMIENTO\">Compra con financiamiento</option><option value=\"SOLO VENTA\">Solo venta</option><option value=\"TOMA A CUENTA\">Toma a cuenta</option><option value=\"CONSIGNACIÓN\">Consignación (histórico)</option><option value=\"web\">Solicitudes web registradas</option><option value=\"reactivation\">Reactivaciones web pendientes</option><option value=\"reviewweb\">Web · revisión de identidad</option><option value=\"noemail\">Sin correo</option><option value=\"nonext\">Sin próximo contacto</option></select><button id=\"new\" class=\"primary\" hidden>Nueva ficha</button></div><div id=\"lookup-result\"></div></details><div class=\"tools queue-tools\"><button id=\"queue\" class=\"primary\" hidden>Trabajar ficha prioritaria</button><button id=\"refresh\">Actualizar cola</button></div><p id=\"save-result\" role=\"status\" hidden></p><p id=\"status\" role=\"status\">Cargando fichas…</p><details class=\"bdc-notice\"><summary>Control de sincronización</summary><p>La vista operativa consulta PostgreSQL. No dupliques clientes ni confirmes cambios en Sheets sin cotejo. La recepción automática de solicitudes web nuevas no está certificada.</p><button type=\"button\" id=\"audit\" hidden>Comprobar conciliación</button><p id=\"audit-result\" role=\"status\" hidden></p></details><div id=\"list\" aria-live=\"polite\"></div></div><div id=\"appointments\" hidden><p>Contado y financiamiento: ofrecer cita desde el inicio. Solo venta y toma a cuenta: primero propuesta comercial autorizada y aceptada. Consignación: únicamente historial. Una cita se confirma únicamente con reserva real y Event ID.</p><p><a href=\"https://calendar.app.google/S1JFiGX2v1BHbWHY8\" target=\"_blank\" rel=\"noopener noreferrer\">Abrir agenda pública de Automotriz CLASA®</a></p><p id=\"appointments-status\" role=\"status\"></p><div id=\"appointments-list\"></div></div></section></main><dialog id=\"dialog\"><form id=\"record\"><h2 id=\"title\"></h2><div id=\"priority-summary\" class=\"priority-summary\" hidden></div><div id=\"fields\"></div><fieldset id=\"daily-result\" hidden><legend>Calificar y concluir esta gestión</legend><label>Resultado real<select id=\"outcome\" name=\"outcome\"><option value=\"\">Selecciona resultado</option><option>Contacto realizado</option><option>Sin respuesta</option><option>Mensaje enviado manualmente</option><option>Cita confirmada con reserva real</option><option>Documentación pendiente</option><option>Propuesta en seguimiento</option><option>Revisión interna sin contacto</option><option>No interesado / cierre con motivo</option></select></label><label>Notas de esta gestión<textarea id=\"outcome-notes\" name=\"outcomeNotes\" maxlength=\"1500\"></textarea></label><p>Registra el resultado que realmente ocurrió. Una cita solo se confirma con reserva real.</p></fieldset><fieldset id=\"whatsapp\" hidden><legend>WhatsApp · contacto individual</legend><div class=\"conversation-status\"><strong>Conversación del cliente</strong><p>Historial no conectado. No se muestran mensajes ficticios. Usa el acceso individual para continuar manualmente.</p></div><button type=\"button\" id=\"prepare\">Preparar borrador con IA</button><p id=\"draft-status\" role=\"status\"></p><label>Borrador editable<textarea id=\"whatsapp-message\" maxlength=\"1500\"></textarea></label><a id=\"whatsapp-link\" target=\"_blank\" rel=\"noopener noreferrer\">Abrir WhatsApp</a><p id=\"whatsapp-help\">Borrador manual. No hay lectura de conversaciones ni envío automático integrado; el botón abre WhatsApp.</p></fieldset><p id=\"error\" role=\"alert\"></p><p class=\"section-label\">Funciones de la ficha</p><div class=\"workspace-links\"><a id=\"case-tracking\" hidden>Seguimiento de la operación</a> <a id=\"payments-case\" hidden>Pagos y Cobranza</a> <a id=\"financing-case\" hidden>Gestión de Financiamiento</a> <a id=\"case-documents\" hidden>Expediente Maestro</a> <a id=\"purchase-quote\" hidden>Compra Inteligente</a> <a id=\"financing-quote\" hidden>Cotizar financiamiento</a></div><div class=\"record-actions\"><button class=\"primary\" id=\"save\" type=\"submit\">Guardar</button><button id=\"close\" type=\"button\">Cerrar</button></div></form></dialog><script type=\"module\">\nconst el=id=>document.getElementById(id);\nconst status=el('status');\nlet rows=[], canWrite=false, selected, queueMode=false, draftVersion=0, saving=false;\nconst reviewed=new Set();\nconst isWeb=row=>/^M02-WEB-/i.test(String(row?.[10]??\"\"))||String(row?.[21]??\"\").toUpperCase().includes(\"WEB CLASA\")||/SOLICITUD WEB DE REACTIVACI[ÓO]N/i.test(String(row?.[5]??\"\"));\nconst needsWebReview=row=>isWeb(row)&&/REVISI[ÓO]N ANTES DE CONTACTAR|REVISAR IDENTIDAD/i.test(String(row?.[9]??\"\")+\" \"+String(row?.[26]??\"\"));\nconst stages=['Cita','Financiamiento','Documentos pendientes','Seguimiento','Propuesta pendiente','Cerrado','No interesado'];\nfunction blocked(row) {\n  // Fail closed when a ficha cannot be interpreted. A draft is not permission to contact.\n  if (!Array.isArray(row) || row.length < 8) return true;\n  const normalize = value => String(value ?? '').normalize('NFD')\n    .replace(/\\p{Diacritic}/gu, '').toUpperCase();\n  const stage = normalize(row[4]);\n  const action = normalize(row[5]);\n  const nextContact = normalize(row[7]);\n  const restriction = /\\b(?:NO\\s+(?:VOLVER\\s+A\\s+)?CONTACTAR|NO\\s+RECONTACTAR|NO\\s+ENVIAR\\s+MENSAJES\\s+DE\\s+SEGUIMIENTO|CANCELAR\\s+TODA\\s+GESTION)\\b/;\n  const terminal = /\\b(?:CERRAD[OA]S?|CANCELAD[OA]S?|FINIQUITAD[OA]S?|HISTORIC[OA]S?|NO\\s+INTERESAD[OA]|NO\\s+CONTINUARA|EN\\s+PAUSA|SUSPENDID[OA]S?)\\b/;\n  return needsWebReview(row) || row.some(value => restriction.test(normalize(value))) ||\n    terminal.test(stage) ||\n    /\\b(?:ESPERAR\\s+(?:LA\\s+)?RESPUESTA|SIN\\s+PROXIMO\\s+CONTACTO|NO\\s+DUPLICAR\\s+SEGUIMIENTO|NO\\s+REENVIAR)\\b/.test(action + ' ' + nextContact);\n}\nconst mxDay=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/Mexico_City',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date()).reduce((a,p)=>({...a,[p.type]:p.value}),{});\nfunction todayKey(){const p=mxDay();return p.year+'-'+p.month+'-'+p.day}\nfunction dayKey(raw){\n const t=String(raw??'').trim();let m=t.match(/^(\\d{4})-(\\d{2})-(\\d{2})(?:$|[T\\s])/);\n let y,mo,d;if(m){[,y,mo,d]=m}else{m=t.match(/^(\\d{1,2})[\\/\\-](\\d{1,2})[\\/\\-](\\d{4})(?:$|\\s)/);if(!m)return '';[,d,mo,y]=m}\n const iso=y+'-'+mo.padStart(2,'0')+'-'+d.padStart(2,'0');const n=new Date(iso+'T00:00:00Z');return Number.isFinite(n.getTime())&&n.toISOString().slice(0,10)===iso?iso:'';\n}\nconst daysBetween=(a,b)=>Math.round((Date.parse(a+'T00:00:00Z')-Date.parse(b+'T00:00:00Z'))/86400000);\nfunction followup(row){\n const today=todayKey(),due=dayKey(row[7]),last=dayKey(row[25])||dayKey(row[19]),p=String(row[26]??'').normalize('NFD').replace(/\\p{Diacritic}/gu,'').toUpperCase();\n const critical=/\\b(URGENTE|CRITICA|CRITICO|ALTA|INMEDIATA|INMEDIATO|ROJO)\\b/.test(p);\n const period=due?daysBetween(due,today):null;\n const rank=blocked(row)?9:period!==null&&period<0?0:critical&&!(period>0)?1:period===0?2:period===null?3:4;\n const label=rank===9?'Restringido':rank===0?'Vencido':rank===1?'Prioridad alta':rank===2?'Vence hoy':rank===3?'Sin fecha verificable':'Programado';\n return {rank,due,last,period,label,color:rank<2?'red':rank<4?'amber':rank===4?'green':'gray',elapsed:last?daysBetween(today,last):null};\n}\nfunction dailyQueue(){const today=todayKey();return rows.filter(row=>row[10]&&!blocked(row)&&!reviewed.has(row[10])&&dayKey(row[25])!==today&&followup(row).rank<4).sort((a,b)=>{const x=followup(a),y=followup(b);return x.rank-y.rank||(x.period??0)-(y.period??0)||(x.last||'0000').localeCompare(y.last||'0000')||String(a[10]).localeCompare(String(b[10]))})}\nconst nextRecord=()=>dailyQueue()[0];\nfunction priorityText(row){const f=followup(row);return f.label+' · '+(f.period===null?'Próximo contacto por revisar':f.period<0?Math.abs(f.period)+' día(s) de atraso':f.period===0?'Periodo de hoy':'En '+f.period+' día(s)')+' · '+(f.elapsed===null?'Última gestión sin fecha verificable':'Última gestión: hace '+Math.max(0,f.elapsed)+' día(s)');}\n\n\nfunction whatsappNumber(value){\n const digits=String(value??'').trim().replace(/[\\s()+.-]/g,'');\n if(/^\\d{10}$/.test(digits))return '52'+digits;\n if(/^521\\d{10}$/.test(digits))return '52'+digits.slice(3);\n return /^52\\d{10}$/.test(digits)?digits:null;\n}\nconst columns=[0,1,18,2,3,4,5,6,7,10];\nconst labels=['Nombre','Teléfono','Correo','Vehículo','Operación','Etapa','Siguiente acción','Responsable','Próximo contacto','Folio'];\nasync function request(path,body){\n const response=await fetch(path,body===undefined?{cache:'no-store'}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});\n const data=await response.json();\n if(response.status===401){location.replace('/firebase-login.html?next='+encodeURIComponent(location.pathname+location.search));throw Error('Inicia sesión.');}\n if(!response.ok)throw Error(data.error||'No se pudo completar la operación.');\n return data;\n}\nfunction render(){\n const queue=dailyQueue(),today=todayKey(),next=queue[0],metrics=el('metrics');metrics.replaceChildren();\n for(const [label,count] of [['Pendientes de hoy',queue.length],['Gestionadas hoy',rows.filter(r=>dayKey(r[25])===today).length],['Programadas a futuro',rows.filter(r=>!blocked(r)&&followup(r).rank===4).length],['Restringidas / revisión',rows.filter(blocked).length]]){\n  const b=document.createElement('div'),n=document.createElement('strong'),t=document.createElement('span');n.textContent=String(count);t.textContent=label;b.append(n,t);metrics.append(b);\n }\n el('queue').hidden=!canWrite;el('queue').disabled=!next;\n status.textContent=queue.length?'Cola diaria · '+queue.length+' pendientes · una ficha a la vez':'No hay fichas elegibles pendientes hoy. Las citas futuras y las restricciones se conservan.';\n const list=el('list');list.replaceChildren();\n if(next){const a=document.createElement('article'),d=document.createElement('div'),p=document.createElement('p'),t=document.createElement('h2');\n  p.className='signal '+followup(next).color;p.textContent=priorityText(next);t.textContent=next[0]||'Ficha sin nombre';d.append(p,t);\n  for(const [name,col] of [['Vehículo',2],['Etapa comercial',4],['Responsable',6],['Siguiente acción',5],['Próximo contacto',7]]){const x=document.createElement('p');x.textContent=name+': '+(next[col]||'—');d.append(x);}\n  const b=document.createElement('button');b.className='primary';b.textContent='Abrir ficha prioritaria';b.onclick=()=>open(next,canWrite);a.append(d,b);list.append(a);\n }\n const term=el('search').value.trim().toLowerCase(),category=el('filter').value,lookup=el('lookup-result');lookup.replaceChildren();\n if(!term)return;\n const matches=rows.filter(row=>[0,1,10,18].some(i=>String(row[i]??'').trim().toLowerCase()===term));\n const msg=document.createElement('p');msg.textContent=matches.length===1?'Coincidencia única. Consulta específica; no altera la cola.':matches.length>1?'Hay varias coincidencias. Usa el folio exacto.':'Introduce nombre completo, teléfono, correo o folio exacto.';lookup.append(msg);\n if(matches.length===1){const row=matches[0],b=document.createElement('button');b.textContent='Consultar '+(row[0]||'ficha');b.onclick=()=>open(row,false);lookup.append(b);}\n}\nasync function load(){\n try{\n  const result=await request('/api/m02?source=main');\n  rows=result.values.slice(1);\n  canWrite=result.write===true;\n  el('new').hidden=!canWrite;\n  el('audit').hidden=!canWrite;\n  render();\n  return true;\n }catch(error){status.textContent=error.message;return false;}\n}\nfunction field(label,key,value,readOnly=false){\n const wrapper=document.createElement('label');\n wrapper.textContent=label;\n const input=document.createElement(['nextAction','lastOutcome'].includes(key)?'textarea':'input');\n input.name=key;\n input.value=value||'';\n input.readOnly=readOnly;\n if(!readOnly&&['name','phone','owner','nextAction'].includes(key))input.required=true;\n if(key==='phone')input.inputMode='tel';\n wrapper.append(input);\n return wrapper;\n}\nfunction open(row,queue=false){\n selected=row;\n const trackingLink=el('case-tracking');\n trackingLink.hidden=!canWrite||!row?.[10];\n if(row?.[10])trackingLink.href='/seguimiento-soac.html?folio='+encodeURIComponent(row[10]);\n const paymentsLink=el('payments-case');\n paymentsLink.hidden=!row?.[10];\n if(row?.[10])paymentsLink.href='/modulo-08.html?folio='+encodeURIComponent(row[10]);\n const financingCaseLink=el('financing-case');\n financingCaseLink.hidden=!row?.[10];\n if(row?.[10])financingCaseLink.href='/modulo-07.html?folio='+encodeURIComponent(row[10]);\n const documentsLink=el('case-documents');\n documentsLink.hidden=!row?.[10];\n if(row?.[10])documentsLink.href='/modulo-06.html?folio='+encodeURIComponent(row[10]);\n const purchaseLink=el('purchase-quote');\n purchaseLink.hidden=!row?.[10];\n if(row?.[10])purchaseLink.href='/modulo-04.html?folio='+encodeURIComponent(row[10]);\n const quoteLink=el('financing-quote');\n quoteLink.hidden=!row?.[10];\n if(row?.[10])quoteLink.href='/modulo-05.html?folio='+encodeURIComponent(row[10]);\n queueMode=queue;\n el('daily-result').hidden=!queue;\n el('outcome').required=queue;\n el('outcome').value='';el('outcome-notes').value='';\n const summary=el('priority-summary');summary.hidden=!row;summary.className='priority-summary '+(row?followup(row).color:'gray');summary.textContent=row?priorityText(row):'';\n draftVersion++;\n el('draft-status').textContent='';\n el('save').textContent=queue?'Guardar y siguiente':'Guardar';\n\n el('title').textContent=row?(row[0]||'Ficha sin nombre')+' · '+row[10]:'Nueva ficha';\n el('error').textContent='';\n el('save').hidden=!canWrite;\n const fields=el('fields');\n fields.replaceChildren(field('Nombre','name',row?.[0],!!row),field('Teléfono','phone',row?.[1],!!row),\n  field('Correo electrónico','email',row?.[18],true),\n  field('Responsable','owner',row?.[6],!canWrite),field('Siguiente acción','nextAction',row?.[5],!canWrite));\n if(row){\n  fields.append(field('Vehículo de interés','vehicle',row[2],true),\n   field('Operación comercial','operation',row[3],!canWrite),\n   field('Próximo contacto','nextContact',row[7],!canWrite),\n   field('Financiera','lender',row[11],true),\n   field('Folio financiera','lenderFolio',row[12],true),\n   field('Expediente completo','documentsComplete',row[13],true),\n   field('Faltantes / cotejo','missingDocuments',row[14],true),\n   field('Cita registrada','appointment',row[15],true),field('Carpeta expediente','folder',row[16],true),field('INE registrada','ine',row[17],true),field('Control de contacto','contactControl',row[9],true),field('Último contacto','lastContact',row[19],true),\n   field('Resultado anterior','lastOutcome',row[24],queue||!canWrite),\n   field('Fecha de gestión anterior','lastOutcomeDate',row[25],queue||!canWrite),\n   field('Prioridad de revisión','priority',row[26],!canWrite));\n  const picker=document.createElement('select');\n  picker.name='stage';\n  picker.disabled=!canWrite;\n  for(const stage of new Set([String(row[4]??''),...stages])){\n   const option=document.createElement('option');\n   option.value=stage;\n   option.textContent=stage||'Sin etapa';\n   picker.append(option);\n  }\n  const label=document.createElement('label');\n  label.textContent='Etapa';\n  label.append(picker);\n  fields.prepend(label);\n  picker.onchange=()=>{el('whatsapp-message').value='';el('whatsapp-message').oninput?.();};\n }\n const contactBlocked=row&&blocked(row);if(contactBlocked){const note=document.createElement('p');note.className='restriction';note.textContent='Ficha con restricción o gestión detenida. No iniciar contacto sin revisión.';fields.prepend(note);}\n const number=contactBlocked?null:whatsappNumber(row?.[1]);\n el('whatsapp').hidden=!number||!canWrite;\n if(number){\n  const draft=el('whatsapp-message');\n  const link=el('whatsapp-link');\n  draft.value='Hola, '+(row[0]||'')+'. Te saludo de Automotriz CLASA. ¿Podemos dar seguimiento a tu consulta?';\n  const updateLink=()=>{\n   if(draft.value.trim())link.href='https://wa.me/'+number+'?text='+encodeURIComponent(draft.value);\n   else link.removeAttribute('href');\n  };\n  draft.oninput=updateLink;\n  updateLink();\n }\n el('prepare').hidden=!canWrite;\n el('dialog').showModal();\n // Preparación de borrador solo por solicitud expresa del operador.\n}\nasync function prepare(){\n const version=++draftVersion;\n const stage=el('record').elements.stage?.value;\n const feedback=el('draft-status');\n if(!canWrite||!selected||el('whatsapp').hidden||!stages.includes(stage)){\n  feedback.textContent='';\n  return;\n }\n const message=el('whatsapp-message');\n const initial=message.value;\n feedback.textContent='Preparando borrador…';\n if(!initial)el('whatsapp-link').removeAttribute('href');\n try{\n  const {draft}=await request('/api/m02?action=draft',{folio:selected[10],stage});\n  if(version!==draftVersion||!el('dialog').open)return;\n  if(message.value===initial){message.value=draft;message.oninput();}\n  feedback.textContent='Revisa el texto antes de enviarlo.';\n }catch(error){\n  if(version===draftVersion&&el('dialog').open)feedback.textContent=error.message;\n }\n}\nel('filter').onchange=render;\nel('audit').onclick=async()=>{\n const notice=el('audit-result'),button=el('audit');\n notice.hidden=false;button.disabled=true;notice.textContent='Consultando fuentes oficiales…';\n try{\n  const c=await request('/api/m02?action=reconcile');\n  notice.textContent='Sheets: '+c.officialTotal+' · PostgreSQL: '+c.databaseTotal+' · Coincidentes: '+c.matched+\n   ' · Solo Sheets: '+c.onlyOfficial+' · Solo PostgreSQL: '+c.onlyDatabase+' · Diferencias: '+c.differingOperationalFields+\n   ' · Teléfonos inválidos: '+(c.officialInvalidPhones+c.databaseInvalidPhones)+' · '+(c.parity?'Conciliado':'Pendiente de conciliación');\n }catch(e){notice.textContent='No se pudo comprobar la conciliación: '+e.message;}\n finally{button.disabled=false;}\n};\nel('prepare').onclick=prepare;\nel('queue').onclick=()=>{const next=nextRecord();if(next)open(next,true);};\n\nel('record').onsubmit=async event=>{\n event.preventDefault();\n if(!canWrite||saving)return;\n saving=true;\n const button=el('save');\n const notice=el('save-result');\n notice.hidden=true;\n button.disabled=true;\n el('close').disabled=true;\n button.textContent='Guardando…';\n el('error').textContent='';\n try{\n  const data=Object.fromEntries(new FormData(event.currentTarget));\n  if(queueMode){if(!data.outcome||!String(data.outcomeNotes??'').trim())throw Error('Califica el resultado real y escribe las notas antes de avanzar.');const terminal=/CERRAD|CANCELAD|FINIQUITAD|NO INTERESAD/i.test(data.stage||'');const due=dayKey(data.nextContact);if(!terminal&&(!due||due<=todayKey()))throw Error('Programa el próximo contacto para una fecha posterior a hoy (AAAA-MM-DD). Para cerrar, registra una etapa de cierre y su motivo.');if(data.outcome==='Cita confirmada con reserva real'&&!String(selected?.[15]??'').trim())throw Error('No hay cita registrada en esta ficha. Verifica la reserva y su Event ID antes de confirmar.');data.lastOutcome=data.outcome+' · '+data.outcomeNotes.trim();data.lastOutcomeDate=todayKey();}\n  let saved;\n  if(selected){\n   const changes=[[3,data.operation],[4,data.stage],[5,data.nextAction],[6,data.owner],[7,data.nextContact],[24,data.lastOutcome],[25,data.lastOutcomeDate],[26,data.priority]]\n    .filter(([column,value])=>value!==String(selected[column]??''))\n    .map(([column,value])=>({column,previous:String(selected[column]??''),value}));\n   if(!changes.length){el('error').textContent='No hay cambios para guardar.';return;}\n   saved=await request('/api/m02?action=edit',{folio:selected[10],changes});\n  }else saved=await request('/api/m02?action=create',data);\n  if(!saved?.ok||!saved.folio)throw Error('No se pudo confirmar el guardado. Verifica la ficha antes de reintentar.');\n  notice.textContent='Guardado reportado; comprobando relectura…';\n  notice.hidden=false;\n  const loaded=await load();\n  const actual=loaded?rows.find(row=>String(row[10])===String(saved.folio)):null;\n  const verified=Array.isArray(saved.values)&&Array.isArray(actual)&&saved.values.length===actual.length&&saved.values.every((value,i)=>String(value??'')===String(actual[i]??''));\n  if(!verified){\n   notice.textContent='Guardado reportado, SIN VERIFICAR. No repitas la captura; revisa el folio '+saved.folio+'.';\n   el('error').textContent=notice.textContent;return;\n  }\n  notice.textContent='Guardado y relectura en PostgreSQL comprobados · Folio '+saved.folio+' · Registro en fuente oficial Sheets pendiente de verificar.';\n  const wasQueue=queueMode;\n  if(wasQueue)reviewed.add(saved.folio);\n  el('dialog').close();el('record').reset();render();\n  const next=wasQueue?nextRecord():null;\n  if(next)open(next,true);\n  else if(queueMode)notice.textContent+=' · Cola completada';\n }catch(error){el('error').textContent=error.message;}\n finally{saving=false;el('close').disabled=false;button.disabled=false;button.textContent=queueMode?'Guardar y siguiente':'Guardar';}\n};\nasync function showAppointments(){\n el('main-view').setAttribute('aria-pressed','false');\n el('appointments-view').setAttribute('aria-pressed','true');\n el('fichas').hidden=true; el('appointments').hidden=false;\n const feedback=el('appointments-status'),list=el('appointments-list');\n feedback.textContent='Consultando agenda oficial de Google Calendar…';list.replaceChildren();\n try{\n  const result=await request('/api/calendar-live');\n  feedback.textContent=result.events.length+' eventos de los próximos 14 días · Google Calendar en vivo.';\n  const table=document.createElement('table'),head=table.createTHead().insertRow();\n  for(const title of ['Fecha y hora','Evento','Estado','Ficha BDC','Revisión']){const cell=document.createElement('th');cell.scope='col';cell.textContent=title;head.append(cell);}\n  const body=table.createTBody();\n  for(const event of result.events){\n   const row=body.insertRow();\n   for(const value of [new Date(event.start).toLocaleString('es-MX',{timeZone:'America/Mexico_City'}),event.title,event.status])row.insertCell().textContent=value;\n   const cell=row.insertCell();\n   if(event.link?.folio){const a=document.createElement('a');a.href='/modulo-02.html?folio='+encodeURIComponent(event.link.folio);a.textContent='Abrir ficha';cell.append(a);}else cell.textContent='Sin vínculo verificado';\n   row.insertCell().textContent=event.review+(event.link?.restricted?' · NO CONTACTAR':'');\n  }\n  if(result.events.length)list.append(table);\n }catch(error){feedback.textContent='No se pudo consultar la agenda en vivo: '+error.message;}\n}\nel('main-view').onclick=()=>{\n el('main-view').setAttribute('aria-pressed','true');\n el('appointments-view').setAttribute('aria-pressed','false');\n el('appointments').hidden=true;\n el('fichas').hidden=false;\n const next=nextRecord();if(next&&!el('dialog').open)open(next,canWrite);\n};\nel('appointments-view').onclick=showAppointments;\nel('dialog').addEventListener('cancel',event=>{if(saving)event.preventDefault();});\nel('close').onclick=()=>{if(!saving)el('dialog').close();};\nel('new').onclick=()=>open(null);\nel('search').oninput=render;\nel('refresh').onclick=load;\nel('logout').onclick=async()=>{try{await request('/api/auth?action=logout',{});location.replace('/firebase-login.html?next='+encodeURIComponent(location.pathname+location.search));}catch(error){status.textContent=error.message;}};\nvoid load().then(()=>{\n const folio=new URLSearchParams(location.search).get('folio');\n if(!folio){const next=nextRecord();if(next&&canWrite)open(next,true);return;}\n const selected=rows.find(row=>row[10]===folio);\n if(selected)open(selected);\n else if(rows.length)status.textContent='No se encontró la ficha para ese folio.';\n});\n</script></html>"));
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
