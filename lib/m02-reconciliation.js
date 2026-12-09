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


// Dry-run classification only. No customer data leaves this function; no writes.
export function reconciliationSafety(official, database) {
  const clean = v => String(v ?? '').normalize('NFD').replace(/\p{Diacritic}/gu,'').trim().replace(/\s+/g,' ').toUpperCase();
  const phone = v => {
    const raw = String(v ?? '').trim(), d = raw.replace(/\D/g,'');
    return /^\+?[0-9 ()-]{10,32}$/.test(raw) && /^(521?)?\d{10}$/.test(d) ? d.slice(-10) : '';
  };
  const entries = rows => rows.filter(r=>clean(r[0])||clean(r[1])).map(r=>({name:clean(r[0]),phone:phone(r[1]),folio:clean(r[10])}));
  const a=entries(official), b=entries(database);
  const index=(rows,key)=>{
    const m=new Map();
    for(const r of rows)if(r[key]){const list=m.get(r[key])??[];list.push(r);m.set(r[key],list)}
    return m;
  };
  const ai=Object.fromEntries(['phone','name','folio'].map(k=>[k,index(a,k)]));
  const bi=Object.fromEntries(['phone','name','folio'].map(k=>[k,index(b,k)]));
  const counts={missingCandidates:0,identityReview:0,matchedIdentity:0,invalidOrDuplicatePhone:0};
  for(const r of a){
    if(!r.phone||ai.phone.get(r.phone).length!==1){counts.invalidOrDuplicatePhone++;continue;}
    const matches=bi.phone.get(r.phone)??[];
    if(matches.length>1||!r.name||!r.folio){counts.identityReview++;continue;}
    const ambiguous=['name','folio'].some(k=>(ai[k].get(r[k])??[]).length>1);
    if(ambiguous){counts.identityReview++;continue;}
    const other=['name','folio'].some(k=>(bi[k].get(r[k])??[]).some(x=>x.phone!==r.phone));
    if(other){counts.identityReview++;continue;}
    if(matches.length===1){
      const m=matches[0];
      if(m.name!==r.name||m.folio!==r.folio)counts.identityReview++;else counts.matchedIdentity++;
    }else counts.missingCandidates++;
  }
  return counts;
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
  const official=rows.slice(1), current=stored.map(x=>x.values_json);
  return {...reconciliationCounts(official,current), safety:reconciliationSafety(official,current)};
}
