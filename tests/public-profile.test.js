import {test} from 'node:test';
import assert from 'node:assert/strict';
import {headers,decideWebIntake,registerWebIntake} from '../lib/web-intake.js';
import {approvedProfileConfig,verifiedInput,existingProfile,registerVerifiedProfile,stableProfileId,publicOrigin} from '../lib/public-profile.js';
const now=1796853000000,claims={uid:'fixture-test-only',email:'clasa.fixture@gmail.com',email_verified:true,auth_time:now/1000,firebase:{sign_in_provider:'google.com'}};
const config={version:'TEST-ONLY',url:publicOrigin+'/privacy-test'};
const input={operation:'financiamiento',consent:true,privacyVersion:config.version,contact:{name:'Fixture synthetic',phone:'5500000099',email:claims.email},vehicle:'Unidad sintética',preference:'correo'};
const {safe,wanted}=verifiedInput(claims,input,config,now);
test('verified email, deterministic identifier and privacy version',()=>{
 assert.equal(wanted[10],'M02-WEB-'+stableProfileId(claims.uid));assert.notEqual(stableProfileId('other'),stableProfileId(claims.uid));
 assert.match(wanted[20],/TEST-ONLY/);assert.match(wanted[9],/REVISIÓN DE TELÉFONO/);
});
test('fail closed unless enabled with exact official origin and approved notice version',()=>{
 assert.equal(approvedProfileConfig({}),null);
 const env={SOAC_PUBLIC_PROFILE_ENABLED:'true',SOAC_CUSTOMER_PORTAL_ENABLED:'true',SOAC_PUBLIC_PROFILE_ORIGIN:publicOrigin,SOAC_PUBLIC_PROFILE_PRIVACY_VERSION:config.version,SOAC_PUBLIC_PROFILE_PRIVACY_URL:config.url};
 assert.deepEqual(approvedProfileConfig(env),config);
 assert.equal(approvedProfileConfig({...env,SOAC_PUBLIC_PROFILE_PRIVACY_URL:'https://example.invalid/privacy'}),null);
 assert.equal(approvedProfileConfig({...env,SOAC_PUBLIC_PROFILE_PRIVACY_VERSION:''}),null);
});
test('invalid identity, consent and operation rejected',()=>{
 for(const [c,i] of [[{...claims,email_verified:false},input],[{...claims,auth_time:now/1000-301},input],[claims,{...input,contact:{...input.contact,email:'another@gmail.com'}}],[claims,{...input,consent:false}],[claims,{...input,privacyVersion:'old'}],[claims,{...input,operation:'contado'}]])assert.throws(()=>verifiedInput(c,i,config,now));
});
test('new, linked, duplicate, conflicting and partial profiles',()=>{
 const existing=[...wanted];existing[10]='EXISTING-FOLIO';
 const conflict=[...existing];conflict[18]='other@gmail.com';
 assert.equal(existingProfile(wanted,[],[]).mode,'create');
 assert.equal(existingProfile(wanted,[wanted],[wanted]).mode,'verified');
 assert.equal(existingProfile(wanted,[existing],[existing]).mode,'linked');
 assert.equal(existingProfile(wanted,[conflict],[conflict]).mode,'review');
 assert.equal(existingProfile(wanted,[wanted],[]).mode,'intake-review');
 assert.equal(existingProfile(wanted,[wanted,existing],[wanted]).mode,'intake-review');
});
function fixture(failInsert=false){
 let official=[],stored=[],tx=[],audits=0,txAudits=0,appends=0,fail=failInsert;
 const source={read:async()=>({headers,rows:official.map(x=>[...x])}),append:async r=>{appends++;official.push([...r])}};
 const db={query:async(sql,args)=>{
 if(sql==='BEGIN'){tx=stored.map(x=>[...x]);txAudits=audits;return {rows:[]}}
 if(sql.startsWith('LOCK'))return {rows:[]};
 if(sql.includes('source_headers'))return {rows:[{labels:headers}]};
 if(sql.startsWith('SELECT values_json FROM soac_m02.fichas ORDER'))return {rows:tx.map(values_json=>({values_json}))};
 if(sql.startsWith('INSERT INTO soac_m02.fichas')){if(fail){fail=false;throw Error('simulated mirror failure')}const r=JSON.parse(args[0]);tx.push(r);return {rows:[{id:1,folio:r[10],values_json:r}]}}
 if(sql.includes('audit_events')){txAudits++;return {rows:[]}}
 if(sql.includes('WHERE folio='))return {rows:tx.filter(x=>x[10]===args[0]).map(values_json=>({values_json}))};
 if(sql==='COMMIT'){stored=tx;audits=txAudits;return {rows:[]}}
 if(sql==='ROLLBACK')return {rows:[]};throw Error(sql);
 },release(){}};
 const pool={connect:async()=>db,query:async(sql,args)=>({rows:(sql.includes('WHERE folio=')?stored.filter(x=>x[10]===args[0]):stored).map(values_json=>({values_json}))})};
 return {source,pool,state:()=>({official:official.length,stored:stored.length,appends,audits}),seed:r=>{official=[[...r]];stored=[[...r]]}};
}
const run=f=>registerVerifiedProfile(f.pool,f.source,claims,input,config,now);
test('create and reread both, then retry without another write',async()=>{
 const f=fixture();assert.equal((await run(f)).status,'REGISTRADO Y VERIFICADO');
 assert.deepEqual(f.state(),{official:1,stored:1,appends:1,audits:1});
 assert.equal((await run(f)).created,false);assert.deepEqual(f.state(),{official:1,stored:1,appends:1,audits:1});
});
test('partial failure does not claim success; same account recovers only the mirror',async()=>{
 const f=fixture(true);await assert.rejects(run(f));
 assert.deepEqual(f.state(),{official:1,stored:0,appends:1,audits:0});
 assert.equal((await run(f)).status,'REGISTRADO Y VERIFICADO');
 assert.deepEqual(f.state(),{official:1,stored:1,appends:1,audits:1});
});
test('linked existing does not mutate operation or contact restrictions',async()=>{
 const f=fixture(),existing=[...wanted];existing[10]='EXISTING-FOLIO';existing[9]='NO CONTACTAR';f.seed(existing);
 assert.equal((await run(f)).state,'linked');assert.deepEqual(f.state(),{official:1,stored:1,appends:0,audits:0});
 assert.equal(decideWebIntake(wanted,[existing],[existing]).mode,'review');
});
test('identity conflict does not write',async()=>{
 const f=fixture(),existing=[...wanted];existing[0]='Other fixture';existing[18]='other@gmail.com';existing[10]='EXISTING-FOLIO';f.seed(existing);
 assert.equal((await run(f)).status,'NO REGISTRADO');assert.deepEqual(f.state(),{official:1,stored:1,appends:0,audits:0});
});

test('rejects identical identity with divergent official and mirror fields',()=>{
 const official=[...wanted], mirror=[...wanted];
 mirror[5]='FOLLOW-UP UPDATED IN MIRROR';
 assert.equal(decideWebIntake(wanted,[official],[mirror]).mode,'review');
});

test('same request folio with divergent mirror cannot be reported as linked',async()=>{
 const f=fixture();const mirror=[...wanted];mirror[5]='FOLLOW-UP CHANGED';
 assert.equal(existingProfile(wanted,[wanted],[mirror]).mode,'review');
 const source={read:async()=>({headers,rows:[wanted]})};
 const pool={query:async()=>({rows:[{values_json:mirror}]})};
 let writes=0;
 const result=await registerVerifiedProfile(pool,source,claims,input,config,now,async()=>{writes++;throw Error('Unexpected write')});
 assert.equal(result.ok,false);assert.equal(writes,0);
});

test('perfil existente de otro folio requiere conciliación si cambia una restricción',()=>{
 const existing=wanted.with(10,'QA-EXISTING');
 assert.equal(existingProfile(wanted,[existing],[existing.with(9,'NO CONTACTAR')]).mode,'review');
});

test('una identidad duplicada en Sheets después de COMMIT impide confirmar y reintentar el alta',async()=>{
 const f=fixture(),read=f.source.read;
 let reads=0;
 f.source.read=async()=>{
  const result=await read();
  if(++reads>=4)result.rows.push(wanted.with(10,'QA-EXTERNAL'));
  return result;
 };
 assert.equal((await run(f)).ok,false);
 assert.equal((await run(f)).ok,false);
 assert.deepEqual(f.state(),{official:1,stored:1,appends:1,audits:1});
});
