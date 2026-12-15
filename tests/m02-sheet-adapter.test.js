import test from 'node:test';
import assert from 'node:assert/strict';
import {sheetAdapter} from '../lib/m02-operator-source.js';
import {headers,workbook} from '../lib/web-intake.js';

const previous=Array(27).fill('').with(5,'Revisión').with(10,'M02-QA');
const expected=previous.with(5,'Nueva gestión');
function fixture(onFormula=()=>previous){
 const rows=[[],previous],writes=[];
 const source=sheetAdapter({async request(req){
  if(req.method==='POST'){
   writes.push(req);
   return {data:{spreadsheetId:workbook,totalUpdatedCells:1,updates:{updatedRows:1}}};
  }
  if(req.params.valueRenderOption==='FORMULA'){
   return {data:{values:[onFormula(rows)]}};
  }
  return {data:{values:structuredClone([headers,...rows])}};
 }});
 return {source,writes};
}
for(const [reason,mutate] of [
 ['cambio de restricción',rows=>{rows[1]=previous.with(9,'NO CONTACTAR');return previous}],
 ['desplazamiento de fila',rows=>{rows.unshift([]);return previous}],
 ['folio duplicado',rows=>{rows.push(previous);return previous}],
 ['fórmula en destino',()=>previous.with(5,'=A8')]
]){
 test('Sheets impide escribir ante '+reason,async()=>{
  const {source,writes}=fixture(mutate);
  await assert.rejects(source.update(previous[10],previous,expected,[5]),{status:409});
  assert.equal(writes.length,0);
 });
}
test('Sheets respeta filas vacías, escribe una sola celda RAW y no reintenta POST',async()=>{
 const {source,writes}=fixture();
 await assert.rejects(source.update(previous[10],previous,expected.with(9,'X'),[5]),{status:400});
 await source.update(previous[10],previous,expected,[5]);
 await source.append(previous);
 assert.equal(writes.length,2);
 assert.ok(writes.every(r=>r.retry===false));
 assert.equal(writes[0].data.valueInputOption,'RAW');
 assert.equal(writes[0].data.data.length,1);
 assert.match(writes[0].data.data[0].range,/!F8$/);
 assert.deepEqual(writes[0].data.data[0].values,[[expected[5]]]);
});
