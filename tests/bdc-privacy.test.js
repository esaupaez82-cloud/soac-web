import {test} from 'node:test';
import assert from 'node:assert/strict';
import {resolveCustomer} from '../api/customer-portal.js';
import {prepareDraft} from '../lib/m02-drafts.js';

const claims={email:'fixture@gmail.com',email_verified:true,firebase:{sign_in_provider:'google.com'}};
const row=Array(27).fill('');
Object.assign(row,{0:'QA Persona',1:'5500000001',3:'COMPRA CONTADO',10:'QA-ONLY',18:claims.email,20:'privado'});

test('Mi espacio muestra solo la operación coincidente',()=>{
 assert.deepEqual(resolveCustomer(claims,[row],[row]),{state:'linked',operation:'Compra de contado'});
 for(const mirror of [[],[row,row],[row.with(3,'GPS')],[row.with(1,'5500000002')]]){
  assert.deepEqual(resolveCustomer(claims,[row],mirror),{state:'review'});
 }
 assert.deepEqual(resolveCustomer({...claims,email_verified:false},[row],[row]),{state:'review'});
});

test('Borrador de WhatsApp aislado sin identificación, almacenamiento ni envío',async()=>{
 const calls=[];
 const client={responses:{create:async request=>{calls.push(request);return {output_text:'Hola, ¿qué horario te conviene?'}}}};
 const body={folio:row[10],stage:'Cita'};
 const run=rows=>prepareDraft({query:async()=>({rows:rows.map(values_json=>({values_json}))})},body,client);
 for(const rows of [[row,row],[row.with(9,'REVISIÓN DE TELÉFONO Y CONSENTIMIENTO ANTES DE CONTACTAR')],[row.with(20,'No enviar mensajes')]]){
  await assert.rejects(run(rows));
 }
 assert.equal(calls.length,0);
 assert.match((await run([row])).draft,/horario/);
 assert.equal(calls.length,1);
 assert.equal(calls[0].store,false);
 for(const i of [0,1,10,18,20])assert.ok(!JSON.stringify(calls).includes(row[i]));
});

test('Revalidar número, responsable y restricciones antes del contacto manual',async()=>{
 const {verifyManualContact}=await import('../lib/m02-drafts.js');
 const current=row.with(6,'QA');
 const check=values_json=>verifyManualContact({query:async()=>({rows:[{values_json}]})},
  {folio:row[10],phone:row[1],owner:'QA'});
 assert.deepEqual(await check(current),{allowed:true});
 for(const changed of [current.with(1,'5500000002'),current.with(6,'Otro'),current.with(9,'NO CONTACTAR')]){
  await assert.rejects(check(changed),{status:409});
 }
});

test('Calendar exige reserva válida y coincidencia única sin restricciones',async()=>{
 const {matchCalendarEvent}=await import('../api/calendar-live.js');
 const event={id:'qa',attendees:[{email:row[18]}],status:'confirmed',
  start:{dateTime:'2026-12-14T10:00:00-06:00'},end:{dateTime:'2026-12-14T11:00:00-06:00'}};
 const link=(rows,overrides={})=>matchCalendarEvent({...event,...overrides},rows).link;
 assert.deepEqual(link([row]),{folio:row[10],restricted:false});
 assert.equal(link([row.with(9,'CANCELAR TODA GESTIÓN')]).restricted,true);
 assert.equal(link([row,row.with(18,'other@example.invalid')]),null);
 assert.equal(link([row],{status:'tentative'}),null);
 assert.equal(link([row],{end:event.start}),null);
 assert.equal(link([row],{attendees:[{email:row[18],responseStatus:'declined'}]}),null);
});
