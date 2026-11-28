const columns = [
  ['Pagaré','note'], ['Vencimiento','due'], ['Pagaré total','scheduled'],
  ['Estado automático','state'], ['Cobrado verificado (MXN)','verified'],
  ['Fecha de pago','paidAt'], ['Revisión de evidencia','evidence']
];

export function paymentSchedule(headers, rows, folio) {
  if (typeof folio !== 'string' || !folio.trim()) throw Error('Indica el folio de la operación.');
  const key = headers.indexOf('Folio SOAC®');
  const indexes = columns.map(([label]) => headers.indexOf(label));
  if (key < 0 || indexes.some(index=>index < 0)) throw Error('Los encabezados de Pagos y Cobranza cambiaron.');
  return rows.filter(row => String(row[key] ?? '').trim() === folio.trim())
    .map(row => Object.fromEntries(columns.map(([,field],index)=>[field,String(row[indexes[index]] ?? '').trim()])));
}
