import test from 'node:test';
import assert from 'node:assert/strict';
import { publicInventory } from '../lib/inventory-catalog.js';

const headers = [
  'Marca', 'Modelo', 'Año', 'Kilometraje', 'Transmisión', 'Combustible', 'Color',
  'Estado Comercial', 'Precio Venta', 'Publicar IA', 'Disponibilidad declarada SOAC',
  'Serie / VIN', 'Placa / Baja', 'Precio de compra', 'Fotos / Carpeta'
];
function row(make, model, year, price, {
  auth = 'SI', commercial = 'DISPONIBLE', status = 'DISPONIBLE REGISTRADO', km = ''
} = {}) {
  return [make, model, year, km, 'MANUAL', '', 'ROJO', commercial, price, auth, status,
    'SERIE-FICTICIA', 'PLACA-FICTICIA', '10000', 'https://drive.google.com/private'];
}
const unconfirmed = { commercial: 'PUBLICACIÓN AUTORIZADA · DISPONIBILIDAD POR CONFIRMAR', status: 'SIN ESTADO CONFIRMADO' };

test('retains the legacy response and includes the three approved cases in the new view', () => {
  const regular = Array.from({length:46}, (_, index) => row('ENSAYO', 'UNIDAD ' + index, index === 0 ? '2011' : '2012', '100000', {km:'12000'}));
  const excluded = [
    row('VOLKSWAGEN', 'GOL', '2013', '90000'),
    row('ENSAYO', 'NO AUTORIZADO', '2021', '200000', {auth:'NO'}),
    row('ENSAYO', 'VENDIDO', '2022', '200000', {commercial:'VENDIDO'}),
    row('ENSAYO', 'APARTADO', '2022', '200000', {commercial:'APARTADO'})
  ];
  const authorized = [
    row('LINCOLN','TOWN CAR','1997','',unconfirmed),
    row('CHEVROLET','TRACKER','2007','',unconfirmed),
    row('CHEVROLET','BEAT','2018','')
  ];
  const rows = [...regular, ...excluded, ...authorized];
  const legacy = publicInventory(headers, rows);
  const result = publicInventory(headers, rows, {includeAuthorized:true});
  assert.equal(legacy.length, 46);
  assert.equal(result.length, 49);
  assert.deepEqual(Object.keys(legacy[0]), ['marca','modelo','anio','precio','kilometraje','transmision','combustible','color']);
  assert.deepEqual(result.slice(0,2).map(vehicle => vehicle.enganchePorcentaje), [50,35]);
  assert.deepEqual(result.slice(-3).map(({precio,disponibilidad,enganchePorcentaje}) =>
    [precio,disponibilidad,enganchePorcentaje]), [[null,'por_confirmar',null],[null,'por_confirmar',null],[null,'disponible',null]]);
  assert.equal(result[0].kilometraje, '12000');
  assert(!/SERIE-FICTICIA|PLACA-FICTICIA|drive\.google\.com/.test(JSON.stringify(result)));
});

test('fails closed with malformed headers and rejects invalid years', () => {
  assert.throws(() => publicInventory(headers.slice(1), [], {includeAuthorized:true}), /Encabezado/);
  assert.deepEqual(publicInventory(headers, [row('ENSAYO','SIN AÑO','',null)], {includeAuthorized:true}), []);
});
