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

test('control de contacto distinto impide paridad',()=>{
  const a=row('5555555555'), b=[...a];
  a[9]='NO CONTACTAR';
  const result=reconcile([a],[b]);
  assert.equal(result.parity,false);
  assert.equal(result.differingOperationalFields,1);
});
test('control de contacto idéntico conserva paridad',()=>{
  const a=row('5555555555'); a[9]='NO CONTACTAR';
  assert.equal(reconcile([a],[[...a]]).parity,true);
});
