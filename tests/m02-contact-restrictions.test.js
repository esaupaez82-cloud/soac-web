import {test} from 'node:test';
import assert from 'node:assert/strict';
import {blocksContact} from '../lib/m02-drafts.js';

const row=(stage='',action='',next='',history='') =>
  ['Prueba sintética','5555555555','Auto','COMPRA FINANCIAMIENTO',stage,action,'ESAU',next,history];

const scenarios=[
  ['nuevo',row('NUEVO','Proponer cita'),false],
  ['cerrado',row('CERRADO'),true],
  ['cancelado',row('CANCELADO'),true],
  ['histórico',row('HISTÓRICO'),true],
  ['pausa',row('EN PAUSA COMERCIAL'),true],
  ['no contactar',row('ACTIVO','NO CONTACTAR POR AHORA'),true],
  ['no recontactar',row('ACTIVO','No recontactar por silencio'),true],
  ['espera',row('ACTIVO','Esperar respuesta'),true],
  ['sin contacto',row('ACTIVO','','SIN PRÓXIMO CONTACTO'),true],
  ['restricción histórica',row('ACTIVO','','','No volver a contactar'),true],
  ['ficha inválida',null,true],
  ['viable no aprobado',row('VIABLE NO APROBADO','Revisar expediente'),false]
];
for (const [name,record,expected] of scenarios) {
  test(name,()=>assert.equal(blocksContact(record),expected));
}

test('revalidar teléfono, responsable y restricción antes de abrir el canal manual',async()=>{
 const {verifyManualContact}=await import('../lib/m02-drafts.js');
 const ficha=[...row('Cita','Revisar'),'', 'TEST'];
 const db={query:async()=>({rows:[{values_json:ficha}]})};
 const req={folio:'TEST',phone:ficha[1],owner:ficha[6]};
 assert.deepEqual(await verifyManualContact(db,req),{allowed:true});
 for(const patch of [{phone:'5555555554'},{owner:'Cambio'}])
  await assert.rejects(verifyManualContact(db,{...req,...patch}),e=>e.status===409);
 ficha[9]='NO CONTACTAR';
 await assert.rejects(verifyManualContact(db,req),e=>e.status===409);
});
