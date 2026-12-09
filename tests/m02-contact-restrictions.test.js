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
