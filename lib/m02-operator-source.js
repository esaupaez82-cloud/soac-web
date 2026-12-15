import {GoogleAuth} from 'google-auth-library';
import {failure} from './m02-session.js';
import {headers,workbook} from './web-intake.js';
const pad=r=>Array.from({length:27},(_,i)=>String(r?.[i]??''));
const eq=(a,b)=>JSON.stringify(pad(a))===JSON.stringify(pad(b));
const tab="'CENTRO_DIGITAL_SOAC'";
const col=i=>i<26?String.fromCharCode(65+i):'AA';
export async function operatorSource(env=process.env){
 if(env.SOAC_M02_IMPORT_WORKBOOK_ID!==workbook||!env.SOAC_M02_IMPORT_GOOGLE_JSON)throw failure(503,'Fuente oficial no verificada.');
 const client=await new GoogleAuth({credentials:JSON.parse(env.SOAC_M02_IMPORT_GOOGLE_JSON),scopes:['https://www.googleapis.com/auth/spreadsheets']}).getClient();
 return sheetAdapter(client);
}

export function sheetAdapter(client){
 const root='https://sheets.googleapis.com/v4/spreadsheets/'+workbook;
 async function read(){
  const {data}=await client.request({url:root+'/values/'+encodeURIComponent(tab+'!A6:AA'),params:{valueRenderOption:'FORMATTED_VALUE'},timeout:10000});
  const [h,...rows]=data?.values??[];
  if(JSON.stringify(h)!==JSON.stringify(headers))throw failure(503,'Encabezados oficiales no verificados.');
  return {headers:h,rows};
 }
 return {read,async append(row){
  if(!Array.isArray(row)||row.length!==27||!String(row[10]??'').startsWith('M02-'))throw failure(400,'Ficha inválida.');
  const {data}=await client.request({url:root+'/values/'+encodeURIComponent(tab+'!A6:AA')+':append',method:'POST',retry:false,params:{valueInputOption:'RAW',insertDataOption:'INSERT_ROWS'},data:{majorDimension:'ROWS',values:[row]},timeout:10000});
  if(data?.spreadsheetId!==workbook||data?.updates?.updatedRows!==1)throw failure(503,'Escritura oficial pendiente.');
 },async update(folio,previous,expected,columns){
  const baseline=pad(previous);
  if(!Array.isArray(columns)||!columns.length||new Set(columns).size!==columns.length||
    !Array.isArray(expected)||expected.length!==27||expected[10]!==folio||
    columns.some(i=>!Number.isInteger(i)||i<0||i>=27||i===10)||
    expected.some((v,i)=>!columns.includes(i)&&v!==baseline[i]))throw failure(400,'Cambio de ficha inválido.');
  const {rows}=await read(),matches=rows.flatMap((r,i)=>String(r[10]??'')===folio?[{r,i}]:[]);
  if(matches.length!==1||!eq(matches[0].r,previous))throw failure(409,'Ficha oficial modificada; revisa antes de guardar.');
  const n=matches[0].i+7,range=tab+'!A'+n+':AA'+n;
  const {data:raw}=await client.request({url:root+'/values/'+encodeURIComponent(range),params:{valueRenderOption:'FORMULA'},timeout:10000});
  const row=raw?.values?.[0];
  if(!Array.isArray(row)||String(row[10]??'')!==folio||columns.some(i=>!Number.isInteger(i)||i<0||i>=27||String(row[i]??'').startsWith('=')||String(row[i]??'')!==baseline[i]))throw failure(409,'La ficha o una fórmula requiere revisión.');
  // Check again after formula inspection. Sheets does not offer a row CAS.
  const latest=(await read()).rows;
  if(!eq(latest[n-7],previous)||latest.filter(r=>String(r[10]??'')===folio).length!==1)
   throw failure(409,'Ficha movida o modificada durante la verificación.');
  // Update only explicitly validated cells, not the full sheet row or formulas.
  const {data}=await client.request({url:root+'/values:batchUpdate',method:'POST',retry:false,data:{valueInputOption:'RAW',data:columns.map(i=>({range:tab+'!'+col(i)+n,values:[[expected[i]]]}))},timeout:10000});
  if(data?.spreadsheetId!==workbook||data?.totalUpdatedCells!==columns.length)throw failure(503,'Escritura oficial pendiente.');
 }};
}
