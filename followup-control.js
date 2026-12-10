// Read-only quality control. Receives canonical BDC records; never contacts clients.
const normalize = value => String(value ?? '').trim().toUpperCase();
export function auditFollowups(records, now = new Date()) {
  if (!Array.isArray(records) || !Number.isFinite(now.getTime())) throw new TypeError('Invalid audit input');
  const findings = [];
  const phones = new Map();
  for (const record of records) {
    const folio = String(record.folio ?? '').trim();
    const status = normalize(record.status);
    const phone = String(record.whatsapp ?? '').replace(/\D/g, '').replace(/^52(?=\d{10}$)/, '');
    const add = code => findings.push({folio, code});
    if (!folio) add('MISSING_FOLIO');
    if (phone.length === 10) {
      if (phones.has(phone)) { add('DUPLICATE_PHONE'); findings.push({folio:phones.get(phone),code:'DUPLICATE_PHONE'}); }
      else phones.set(phone,folio);
    } else add('PHONE_UNVERIFIED');
    if (record.noContact === true || record.no_contact === true || ['NO CONTACTAR','PAUSADO','CANCELADO','CERRADO','VENDIDO','ENTREGADO'].includes(status)) continue;
    if (status !== 'ACTIVO') { add('STATUS_REVIEW'); continue; }
    if (!normalize(record.owner_role)) add('MISSING_OWNER');
    if (!normalize(record.next_action)) add('MISSING_NEXT_ACTION');
    const due = record.next_action_at;
    const timestamp = typeof due === 'string' && /(?:Z|[+-]\d{2}:\d{2})$/.test(due) ? Date.parse(due) : NaN;
    if (!Number.isFinite(timestamp)) add('MISSING_OR_INVALID_DUE_DATE');
    else if (timestamp < now.getTime()) add('OVERDUE');
  }
  return {recordsReviewed:records.length, findings:[...new Map(findings.map(f=>[JSON.stringify(f),f])).values()]};
}
