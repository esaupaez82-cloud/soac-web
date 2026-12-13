import test from 'node:test';
import assert from 'node:assert/strict';
import {createHmac} from 'node:crypto';
import {authorizedCase,mexicoPhone,signatureValid,extractInbound,prepareFinanceEvidence} from '../lib/bdc-case-integrations.js';
const assignments=[{uid:'test-a',folio:'TEST-A'},{uid:'test-b',folio:'TEST-B'}],supervisors=new Set(['test-admin']);
test('no cross-case access, explicit assignment or supervisor only',()=>{
 assert.equal(authorizedCase({uid:'test-a'},'TEST-A',assignments,supervisors),true);
 assert.equal(authorizedCase({uid:'test-a'},'TEST-B',assignments,supervisors),false);
 assert.equal(authorizedCase({uid:'test-b'},'TEST-A',assignments,supervisors),false);
 assert.equal(authorizedCase({uid:'test-admin'},'TEST-B',assignments,supervisors),true);
 assert.equal(authorizedCase({uid:'unassigned'},'TEST-A',assignments,supervisors),false);
 assert.equal(authorizedCase(null,'TEST-A',assignments,supervisors),false);
 assert.equal(authorizedCase({uid:'test-admin'},'',assignments,supervisors),false);
});
test('validates Mexico phones without accepting arbitrary text',()=>{
 assert.equal(mexicoPhone('+52 5512340000'),'5512340000');
 assert.equal(mexicoPhone('5215512340000'),'5512340000');
 assert.equal(mexicoPhone('other 5512340000'),null);
});
test('webhook rejects absent secret, invalid signature and modified payload',()=>{
 const raw=Buffer.from('{"object":"whatsapp_business_account"}'),secret='synthetic-test-secret-123';
 const sig='sha256='+createHmac('sha256',secret).update(raw).digest('hex');
 assert.equal(signatureValid(raw,sig,secret),true);
 assert.equal(signatureValid(raw,sig,''),false);
 assert.equal(signatureValid(raw,'',secret),false);
 assert.equal(signatureValid(Buffer.from('changed'),sig,secret),false);
});
test('only expected account and valid inbound message shape',()=>{
 const payload={object:'whatsapp_business_account',entry:[{changes:[{field:'messages',value:{metadata:{phone_number_id:'test-number'},messages:[{id:'wamid.test',from:'525512340000',timestamp:'1797100000',type:'text',text:{body:'Mensaje sintético'}}]}}]}]};
 assert.equal(extractInbound(payload,'wrong-number').length,0);
 assert.equal(extractInbound(payload,'test-number')[0].text,'Mensaje sintético');
 assert.equal(extractInbound({object:'other'},'test-number').length,0);
});
test('financial evidence is explicit, not an inferred provider response',()=>{
 const input={requestId:'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa',lender:'RapidAuto',externalFolio:'TEST-001',response:'Respuesta de ensayo',evidence:'Referencia de ensayo'};
 assert.equal(prepareFinanceEvidence(input).lender,'RapidAuto');
 assert.throws(()=>prepareFinanceEvidence({...input,evidence:''}));
 assert.throws(()=>prepareFinanceEvidence({...input,lender:'Otro'}));
 assert.throws(()=>prepareFinanceEvidence({...input,requestId:'invalid'}));
});
