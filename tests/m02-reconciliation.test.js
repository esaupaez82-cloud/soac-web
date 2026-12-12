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

{
 const {operationalDifferences}=await import('../lib/m02-reconciliation.js');
 const original=['Prueba','5555555555','','','Cita','Pendiente','','','','','TEST'];
 const changed=original.slice();
 changed[5]='Revisar';
 const review=[];
 operationalDifferences([original],[changed],review);
 if(JSON.stringify(review)!=='[{"folio":"TEST","fields":["nextAction"]}]')throw Error('Unexpected review');
 if('review' in operationalDifferences([original],[changed]))throw Error('Private review in metrics');
 changed[0]='Distinto';
 operationalDifferences([original],[changed],review);
 if(review.length!==1)throw Error('Identity conflict');
}
