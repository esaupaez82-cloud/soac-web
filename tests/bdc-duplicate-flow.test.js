import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import test from 'node:test';

const server = readFileSync(new URL('../scripts/serve-m02.mjs', import.meta.url), 'utf8');
const source = JSON.parse(server.match(/app\.get\('\/modulo-02\.html'.*?\.send\(("[^\n]*")\)\);/)[1]);
const number = source.slice(source.indexOf('function whatsappNumber'), source.indexOf('const columns='));
const flow = source.slice(source.indexOf('function offerExistingFicha'), source.indexOf('async function showAppointments'));
const existing = ['Cliente ficticio', '55 0000 0001', '', '', '', '', '', '', '', '', 'M02-ENSAYO'];

function fixture(initialRows, createFails) {
  const events = [];
  const elements = {};
  const context = {
    rows: initialRows,
    selected: undefined,
    canWrite: true,
    saving: false,
    queueMode: false,
    el: id => elements[id] ??= {},
    open: row => events.push(['open', row[10]]),
    load() { events.push(['reload']); context.rows = [existing]; },
    request(path) {
      events.push(['request', path]);
      if (createFails) throw Object.assign(new Error('Conflicto'), {status:409});
    },
    FormData: class {
      *[Symbol.iterator]() { yield ['phone', '+52 (55) 0000-0001']; }
    }
  };
  runInNewContext(number+flow, context);
  return {events, elements, submit: () => elements.record.onsubmit({preventDefault(){}})};
}

test('BDC opens the existing folio without attempting a duplicate write', async () => {
  const testCase = fixture([existing], false);
  await testCase.submit();
  assert.deepEqual(testCase.events, [['open','M02-ENSAYO']]);
  assert.match(testCase.elements.error.textContent, /M02-ENSAYO/);
});
test('BDC rereads and opens the newly concurrent folio after database conflict', async () => {
  const testCase = fixture([], true);
  await testCase.submit();
  assert.deepEqual(testCase.events, [['request','/api/m02?action=create'],['reload'],['open','M02-ENSAYO']]);
  assert.match(testCase.elements.error.textContent, /M02-ENSAYO/);
});
