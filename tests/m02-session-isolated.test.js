import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createSession,handleJson} from '../lib/m02-session.js';
const origin='https://fixture.invalid';
const env={SOAC_M02_RENDER_PRODUCTION:'true',SOAC_M02_PRODUCTION_ENABLED:'true',SOAC_M02_PRODUCTION_WRITES_ENABLED:'true',SOAC_M02_DATABASE_URL:'fixture-only',SOAC_FIREBASE_ADMIN_JSON:'fixture-only',SOAC_M02_ORIGIN:origin,SOAC_M02_READER_UIDS:'reader',SOAC_M02_EDITOR_UIDS:'editor'};
function fixture(uid='editor',overrides={},config={},error=null){
 const claims={uid,email_verified:true,firebase:{sign_in_provider:'google.com'},auth_time:Date.now()/1000,exp:Date.now()/1000+3600,...overrides};
 const calls=[];const auth={verifyIdToken:async(t,revoke)=>{calls.push(['token',revoke]);if(error)throw error;return claims},verifySessionCookie:async(t,revoke)=>{calls.push(['session',revoke]);if(error)throw error;return claims},createSessionCookie:async(t,opts)=>{calls.push(['create',opts.expiresIn]);return 'synthetic-cookie'}};
 const session=createSession({env:{...env,...config},firebase:async()=>auth});
 return {session,calls};
}
const request={headers:{cookie:'__Host-soac_session=fixture',origin}};
test('reader cannot write; editor can write only with enabled flag',async()=>{
 assert.equal((await fixture('reader').session.get(request)).write,false);
 assert.equal((await fixture().session.get(request)).write,true);
 assert.equal((await fixture('editor',{}, {SOAC_M02_PRODUCTION_WRITES_ENABLED:'false'}).session.get(request)).write,false);
});
test('reject unauthorized UID, unverified email and different provider',async()=>{
 for(const [uid,claims] of [['outsider',{}],['editor',{email_verified:false}],['editor',{firebase:{sign_in_provider:'password'}}]]){
  const f=fixture(uid,claims);await assert.rejects(f.session.get(request),{status:403});await assert.rejects(f.session.login('fixture'),{status:403});assert.ok(!f.calls.some(c=>c[0]==='create'));
 }
});
test('session cookie is secure, scoped and revocation checked',async()=>{
 const f=fixture();const cookie=await f.session.login('fixture');assert.match(cookie,/^__Host-soac_session=synthetic-cookie;/);
 for(const flag of ['Path=/','Secure','HttpOnly','SameSite=Lax','Max-Age=3600'])assert.ok(cookie.includes(flag));
 await f.session.get(request);assert.deepEqual(f.calls,[['token',true],['create',3600000],['session',true]]);
 assert.match(f.session.clearCookie(),/Max-Age=0$/);
});
test('expired, revoked and disabled sessions are rejected',async()=>{
 for(const code of ['auth/session-cookie-expired','auth/session-cookie-revoked','auth/user-disabled']){
  const f=fixture('editor',{},{},Object.assign(Error('private fixture'),{code}));
  await assert.rejects(f.session.get(request),{status:401});
 }
});
test('stale and future sign-in cannot mint session',async()=>{
 for(const offset of [-301,31]){
  const f=fixture('editor',{auth_time:Date.now()/1000+offset});await assert.rejects(f.session.login('fixture'),{status:401});assert.ok(!f.calls.some(c=>c[0]==='create'));
 }
});
test('origin and setup gates reject invalid configuration',()=>{
 assert.throws(()=>fixture().session.requireOrigin({headers:{origin:'https://other.invalid'}}),{status:403});
 for(const config of [{SOAC_M02_PRODUCTION_ENABLED:'false'},{SOAC_M02_DATABASE_URL:''},{SOAC_M02_ORIGIN:'http://fixture.invalid'}])assert.throws(()=>fixture('editor',{},config).session.requireSetup(),{status:503});
 fixture().session.requireSetup();fixture().session.requireOrigin(request);
});
test('JSON error handling does not expose internal failure details',async()=>{
 const headers={};let body;const res={setHeader:(k,v)=>headers[k]=v,end:v=>body=JSON.parse(v)};
 await handleJson(res,async()=>{throw Error('private fixture failure')});
 assert.equal(res.statusCode,503);assert.equal(body.ok,false);assert.ok(!body.error.includes('private fixture'));assert.equal(headers['Cache-Control'],'private, no-store');
});
