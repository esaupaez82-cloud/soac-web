import test from 'node:test';
import assert from 'node:assert/strict';
import {writeFicha} from '../lib/m02-writes.js';
const labels=['Cliente / solicitante','Teléfono','Vehículo / interés','Operación','Etapa','Siguiente acción','Responsable','','','','Folios SOAC'];
const body={name:'Cliente ficticio',phone:'5500000001',owner:'Operador de prueba',nextAction:'Consultar interés',vehicle:'Por definir',operation:'COMPRA CONTADO',stage:'NUEVO · SEGUIMIENTO PENDIENTE'};
function fixture({mismatch=false,duplicate=false}={}){let stored;const calls=[];return {calls,db:{async query(sql,params){calls.push(sql);if(sql.includes('SELECT labels'))return {rows:[{labels}]};if(sql.includes('INSERT INTO soac_m02.fichas')){if(duplicate)return {rows:[]};const values_json=JSON.parse(params[0]);stored={folio:values_json[10],values_json};return {rows:[stored]};}if(sql.startsWith('SELECT folio, values_json'))return {rows:mismatch?[]:[stored]};throw Error('Consulta no esperada');}}};}
test('alta incluye campos y exige relectura',async()=>{const {db,calls}=fixture();const result=await writeFicha(db,'test','create',body);assert.equal(result.verified,true);assert.equal(result.values[2],body.vehicle);assert.equal(result.values[3],body.operation);assert.equal(result.values[4],body.stage);assert.equal(calls.length,3);});
test('alta incompleta no escribe',async()=>{const {db,calls}=fixture();await assert.rejects(writeFicha(db,'test','create',{...body,vehicle:''}));assert.equal(calls.length,1);});
test('operación inválida no escribe',async()=>{const {db,calls}=fixture();await assert.rejects(writeFicha(db,'test','create',{...body,operation:'OTRA'}));assert.equal(calls.length,1);});
test('no se acredita aprobación al alta',async()=>{const {db}=fixture();await assert.rejects(writeFicha(db,'test','create',{...body,stage:'APROBADO'}));});
test('relectura fallida no confirma guardado',async()=>{const {db}=fixture({mismatch:true});await assert.rejects(writeFicha(db,'test','create',body),/Escritura no verificada/);});
test('conflicto de teléfono no duplica',async()=>{const {db}=fixture({duplicate:true});await assert.rejects(writeFicha(db,'test','create',body),/Ya existe/);});
