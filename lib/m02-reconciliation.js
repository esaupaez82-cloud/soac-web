import {GoogleAuth} from 'google-auth-library';
import {failure} from './m02-session.js';

const OFFICIAL_WORKBOOK = '1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
const fields = [0,2,3,4,5,6,7,10];
const norm = value => String(value ?? '').trim();

export function reconciliationCounts(official, database) {
  if (!Array.isArray(official) || !Array.isArray(database) ||
      [...official, ...database].some(row => !Array.isArray(row))) {
    throw Error('Invalid reconciliation input');
  }
  const index = rows => {
    const map = new Map();
    let invalid = 0, duplicates = 0, total = 0;
    for (const row of rows) {
      if (!norm(row[0]) && !norm(row[1])) continue;
      total++;
      const raw = norm(row[1]);
      const digits = raw.replace(/\D/g,'');
      if (!/^\+?[0-9 ()-]{10,32}$/.test(raw) || !/^(521?)?\d{10}$/.test(digits)) {
        invalid++;
        continue;
      }
      const phone = digits.slice(-10);
      if (map.has(phone)) duplicates++;
      else map.set(phone,row);
    }
    return {map,invalid,duplicates,total};
  };
  const a = index(official), b = index(database);
  let onlyOfficial=0, onlyDatabase=0, matched=0, differing=0;
  for (const [phone,row] of a.map) {
    const existing=b.map.get(phone);
    if (!existing) onlyOfficial++;
    else {
      matched++;
      if (fields.some(i=>norm(row[i])!==norm(existing[i]))) differing++;
    }
  }
  for (const phone of b.map.keys()) if (!a.map.has(phone)) onlyDatabase++;
  return {
    officialTotal:a.total, databaseTotal:b.total, matched, onlyOfficial, onlyDatabase,
    differingOperationalFields:differing,
    officialInvalidPhones:a.invalid, databaseInvalidPhones:b.invalid,
    officialDuplicatePhones:a.duplicates, databaseDuplicatePhones:b.duplicates,
    parity: a.total>0 && b.total>0 && !onlyOfficial && !onlyDatabase && !differing &&
      !a.invalid && !b.invalid && !a.duplicates && !b.duplicates
  };
}

// Read-only: never return contact data, credentials, or row content.
export async function readReconciliation(db, env=process.env) {
  if (env.SOAC_M02_IMPORT_WORKBOOK_ID !== OFFICIAL_WORKBOOK ||
      !env.SOAC_M02_IMPORT_GOOGLE_JSON) throw failure(503,'Fuente oficial no verificada.');
  const credentials=JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON);
  const auth=await new GoogleAuth({credentials,
    scopes:['https://www.googleapis.com/auth/spreadsheets.readonly']}).getClient();
  const range=encodeURIComponent("'CENTRO_DIGITAL_SOAC'!A6:AA");
  const {data}=await auth.request({
    url:'https://sheets.googleapis.com/v4/spreadsheets/'+OFFICIAL_WORKBOOK+'/values/'+range+'?valueRenderOption=FORMATTED_VALUE'
  });
  const rows=data?.values;
  if (!Array.isArray(rows) || !rows[0] ||
      !/tel[eé]fono/i.test(norm(rows[0][1])) || !/folio/i.test(norm(rows[0][10]))) {
    throw failure(503,'Encabezados oficiales no verificados.');
  }
  const {rows:stored}=await db.query('SELECT values_json FROM soac_m02.fichas ORDER BY id');
  return reconciliationCounts(rows.slice(1),stored.map(x=>x.values_json));
}
