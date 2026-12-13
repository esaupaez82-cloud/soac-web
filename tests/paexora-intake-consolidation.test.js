import {test} from 'node:test';
import assert from 'node:assert/strict';
import {prepareWebIntake,decideWebIntake} from '../lib/web-intake.js';
const input={requestId:'12345678-1234-4234-8234-123456789012',operation:'financiamiento',consent:true,contact:{name:'Fixture synthetic',phone:'5500000099',email:'fixture@example.invalid'},vehicle:'Unidad sintética',preference:'correo',consentVersion:'TEST-V1'};
const now=1796853000000;
test('P0: canonical intake accepts email and records notice version',()=>{
 const row=prepareWebIntake(input,now);
 assert.match(row[20],/canal correo/);
 assert.match(row[20],/aviso TEST-V1/);
 assert.throws(()=>prepareWebIntake({...input,consentVersion:'bad version'},now));
});
test('P0: legacy intake remains accepted without consent version',()=>{
 const row=prepareWebIntake({...input,preference:'llamada',consentVersion:undefined},now);
 assert.doesNotMatch(row[20],/aviso/);
});
test('P0: cancellation and diverged mirror fail closed',()=>{
 const row=prepareWebIntake(input,now);
 const cancel=[...row];cancel[9]='CANCELAR TODA GESTION';
 assert.equal(decideWebIntake(row,[cancel],[cancel]).mode,'review');
 const conflict=[...row];conflict[5]='ACCION DIFERENTE';
 assert.equal(decideWebIntake(row,[row],[conflict]).mode,'review');
 assert.equal(decideWebIntake(row,[row],[]).mode,'mirror');
 assert.equal(decideWebIntake(row,[row],[row]).mode,'verified');
});
