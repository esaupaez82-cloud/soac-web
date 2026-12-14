import {test} from 'node:test';
import assert from 'node:assert/strict';
import {reconciliationCounts as reconcile} from '../lib/m02-reconciliation.js';
const row=(p,stage='NUEVO',name='Prueba')=>[name,p,'Auto','COMPRA FINANCIAMIENTO',stage,'Acción','ESAU','','','','folio'];
const scenarios=[
  ['paridad normalizada',[row('+52 55 5555 5555')],[row('5555555555')],v=>v.parity&&v.matched===1],
  ['faltante',[row('5555555555'),row('5555555556')],[row('5555555555')],v=>!v.parity&&v.onlyOfficial===1],
  ['exclusivo BD',[row('5555555555')],[row('5555555555'),row('5555555556')],v=>!v.parity&&v.onlyDatabase===1],
  ['conflicto etapa',[row('5555555555')],[row('5555555555','CERRADO')],v=>!v.parity&&v.differingOperationalFields===1],
  ['duplicado',[row('5555555555'),row('5555555555')],[row('5555555555')],v=>!v.parity&&v.officialDuplicatePhones===1],
  ['inválido',[row('abc')],[row('abc')],v=>!v.parity&&v.officialInvalidPhones===1],
  ['vacío',[],[],v=>!v.parity],
  ['sin PII',[row('5555555555')],[row('5555555555')],v=>!JSON.stringify(v).includes('5555555555')&&!JSON.stringify(v).includes('Prueba')]
];
for (const [name,a,b,check] of scenarios) test(name,()=>assert.ok(check(reconcile(a,b))));

test('identical rows without folio cannot certify parity',()=>{
 const a=row('5555555555');a[10]='';const v=reconcile([a],[a]);assert.equal(v.parity,false);assert.equal(v.officialMissingFolios,1);assert.equal(v.databaseMissingFolios,1);
});
test('duplicate folios across distinct phones cannot certify parity',()=>{
 const a=row('5555555555'),b=row('5555555556');const v=reconcile([a,b],[a,b]);assert.equal(v.parity,false);assert.equal(v.officialDuplicateFolios,1);
});
test('an individual repeated folio within a multiline field is detected',()=>{
 const a=row('5555555555');a[10]='folio-a\nfolio-b';const b=row('5555555556');b[10]='folio-b';const v=reconcile([a,b],[a,b]);assert.equal(v.parity,false);assert.equal(v.officialDuplicateFolios,1);
});
test('contact consent divergence blocks parity even if core operational fields match',()=>{
 const a=row('5555555555'),b=[...a];a[9]='NO CONTACTAR';b[9]='CONTACTAR';const v=reconcile([a],[b]);assert.equal(v.parity,false);assert.equal(v.differingFullRows,1);
});
test('email divergence blocks parity and never returns identifying values',()=>{
 const a=row('5555555555'),b=[...a];a[18]='qa@example.invalid';b[18]='other@example.invalid';const v=reconcile([a],[b]);assert.equal(v.parity,false);assert.ok(!JSON.stringify(v).includes('@'));
});
test('rows with information but no name or phone are counted and block parity',()=>{
 const a=row('5555555555'),b=[];b[2]='Unidentified fixture';const v=reconcile([a,b],[a]);assert.equal(v.officialPopulatedRows,2);assert.equal(v.officialMissingFolios,1);assert.equal(v.parity,false);
});
