import {readFile} from 'node:fs/promises';
import {test} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {headers,registerWebIntake,prepareWebIntake} from '../lib/web-intake.js';
const url=process.env.SOAC_QA_DATABASE_URL;
// Fail closed: only the ephemeral, loopback QA database; never a production DSN.
if(url){
 const parsed=new URL(url);
 assert.equal(parsed.hostname,'127.0.0.1');
 assert.equal(parsed.pathname,'/soac_qa');
 assert.equal(process.env.CI,'true');
}
const t=1796853000000;
const input={requestId:'01234567-1234-4567-8abc-000000000001',operation:'financiamiento',consent:true,consentVersion:'QA-ONLY',contact:{name:'QA synthetic fixture',phone:'5500000099',email:'qa@example.invalid'},vehicle:'QA fixture vehicle',preference:'correo'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('real PostgreSQL: simultaneous same-request writes, durable readback and audit; retry after partial write',{skip:!url},async()=>{
 const pool=new pg.Pool({connectionString:url,max:3,connectionTimeoutMillis:5000});
 let official=[],appends=0,failNext=false;
 const source={read:async()=>({headers,rows:official.map(r=>[...r])}),append:async row=>{await sleep(35);appends++;official.push([...row]);if(failNext){failNext=false;throw Error('synthetic lost acknowledgement')}}};
 try{
  await pool.query(await readFile(new URL('../db/001_m02_private.sql',import.meta.url),'utf8'));
  await pool.query("INSERT INTO soac_m02.source_headers VALUES('main',$1::jsonb)",[JSON.stringify(headers)]);
  const results=await Promise.all(Array.from({length:8},()=>registerWebIntake(pool,'qa-only',input,source,t)));
  assert.ok(results.every(r=>r.ok));assert.equal(appends,1);
  const expected=prepareWebIntake(input,t);
  const fresh=new pg.Client({connectionString:url});await fresh.connect();
  try{const r=await fresh.query('SELECT values_json FROM soac_m02.fichas');assert.equal(r.rowCount,1);assert.deepEqual(r.rows[0].values_json,expected);assert.equal((await fresh.query('SELECT * FROM soac_m02.audit_events')).rowCount,1)}finally{await fresh.end()}
  assert.deepEqual(official,[expected]);
  // Same identity, different request id cannot append a second record.
  const conflicting={...input,requestId:'01234567-1234-4567-8abc-000000000002'};
  assert.equal((await registerWebIntake(pool,'qa-only',conflicting,source,t)).ok,false);
  assert.equal(appends,1);
  // Failure after official append, before PostgreSQL commit: retry must recover mirror only.
  const second={...input,requestId:'01234567-1234-4567-8abc-000000000003',contact:{name:'QA second fixture',phone:'5500000098',email:'qa2@example.invalid'}};
  failNext=true;
  await assert.rejects(registerWebIntake(pool,'qa-only',second,source,t));
  assert.equal(appends,2);assert.equal((await pool.query('SELECT * FROM soac_m02.fichas')).rowCount,1);
  assert.equal((await registerWebIntake(pool,'qa-only',second,source,t)).ok,true);
  assert.equal(appends,2);
  assert.equal((await pool.query('SELECT * FROM soac_m02.fichas')).rowCount,2);
  assert.equal((await pool.query('SELECT * FROM soac_m02.audit_events')).rowCount,2);
  assert.deepEqual((await pool.query('SELECT values_json FROM soac_m02.fichas ORDER BY id')).rows.map(x=>x.values_json),official);
  console.log('QA: 8 simultaneous requests, 1 append, 1 record, 1 audit; conflicting retry blocked; lost acknowledgement recovered; 2 final rows and audits match.');
  // Actual SQL operator writer, inside real PostgreSQL transaction.
  const {syncOperatorEdit}=await import('../lib/m02-operator-sync.js');
  let editWrites=0, lost=false;
  source.update=async(folio,previous,next,columns)=>{
   const i=official.findIndex(r=>r[10]===folio);
   assert.deepEqual(official[i],previous);assert.deepEqual(columns,[5]);
   official[i]=[...next];editWrites++;
   if(lost){lost=false;throw Error('QA lost acknowledgement')}
  };
  const body={folio:expected[10],changes:[{column:5,previous:expected[5],value:'QA updated next action'}]};
  const edited=await syncOperatorEdit(pool,'qa-only',body,source);
  assert.equal(edited.verifiedSources,true);assert.equal(editWrites,1);
  const nextBody={folio:expected[10],changes:[{column:5,previous:'QA updated next action',value:'QA recovery next action'}]};
  lost=true;await assert.rejects(syncOperatorEdit(pool,'qa-only',nextBody,source));
  assert.equal((await pool.query('SELECT values_json FROM soac_m02.fichas WHERE folio=$1',[expected[10]])).rows[0].values_json[5],'QA updated next action');
  const recovered=await syncOperatorEdit(pool,'qa-only',nextBody,source);
  assert.equal(recovered.verifiedSources,true);assert.equal(editWrites,2);
  assert.equal((await pool.query('SELECT * FROM soac_m02.audit_events')).rowCount,4);
  // Unauthorized/invalid field mutation must never reach official source.
  await assert.rejects(syncOperatorEdit(pool,'qa-only',{folio:expected[10],changes:[{column:10,previous:expected[10],value:'bad'}]},source),{status:400});
  assert.equal(editWrites,2);
  // Conflicting official change must not be overwritten.
  official[0][9]='QA external change';
  await assert.rejects(syncOperatorEdit(pool,'qa-only',{folio:expected[10],changes:[{column:5,previous:'QA recovery next action',value:'must not overwrite'}]},source),{status:409});
  assert.equal(editWrites,2);
  console.log('QA operator: actual SQL edit, lost acknowledgement recovery without second source write, protected field rejected, divergent source blocked, four audit events.');
  const {syncOperatorCreate}=await import('../lib/m02-operator-sync.js');
  const manual={requestId:'01234567-1234-4567-8abc-000000000004',name:'QA manual unique',phone:'5500000097',email:'manual@example.invalid',operation:'COMPRA CONTADO',vehicle:'QA manual',owner:'QA',nextAction:'QA verify'};
  const initialAppends=appends;
  const simultaneous=await Promise.all(Array.from({length:8},()=>syncOperatorCreate(pool,'qa-only',manual,source)));
  assert.equal(simultaneous.filter(r=>r.created).length,1);
  assert.ok(simultaneous.every(r=>r.verifiedSources));assert.equal(appends,initialAppends+1);
  const secondManual={...manual,requestId:'01234567-1234-4567-8abc-000000000005',name:'QA another manual',phone:'5500000096',email:'manual2@example.invalid'};
  failNext=true;await assert.rejects(syncOperatorCreate(pool,'qa-only',secondManual,source));
  assert.equal((await pool.query('SELECT * FROM soac_m02.fichas')).rowCount,3);
  assert.ok((await syncOperatorCreate(pool,'qa-only',secondManual,source)).verifiedSources);
  assert.equal(appends,initialAppends+2);
  await assert.rejects(syncOperatorCreate(pool,'qa-only',{...manual,requestId:'01234567-1234-4567-8abc-000000000006'},source),{status:409});
  await assert.rejects(syncOperatorCreate(pool,'qa-only',{...manual,requestId:undefined},source),{status:400});
  assert.equal((await pool.query('SELECT * FROM soac_m02.fichas')).rowCount,4);
  assert.equal((await pool.query('SELECT * FROM soac_m02.audit_events')).rowCount,6);
  console.log('QA operator create: eight concurrent requests produce one record and append; partial acknowledgement recovered, conflicting identity and missing request ID rejected.');
  await pool.query("UPDATE soac_m02.source_headers SET labels='[]' WHERE source='main'");
  await assert.rejects(syncOperatorEdit(pool,'qa-only',{folio:simultaneous[0].folio,
   changes:[{column:5,previous:manual.nextAction,value:'invalid schema'}]},source),{status:503});
  assert.equal(editWrites,2);
  await pool.query("UPDATE soac_m02.source_headers SET labels=$1 WHERE source='main'",[JSON.stringify(headers)]);
  // Cross-module retries against the same synthetic operator record.

  for(const name of ['002_m05_quotes','004_m06_documents']){
   await pool.query(await readFile(new URL('../db/'+name+'.sql',import.meta.url),'utf8'));
  }
  const {publicInventory}=await import('../lib/inventory-catalog.js');
  const {saveQuote}=await import('../api/financing-quotes.js');
  const {record}=await import('../api/case-documents.js');
  const labels=['Marca','Modelo','Año','Kilometraje','Transmisión','Combustible','Color','Estado Comercial','Precio Venta','Publicar IA','Disponibilidad declarada SOAC'];
  const unit=['QA','Auto','2023','','','','','DISPONIBLE','200000','SI','DISPONIBLE REGISTRADO'];
  const stock=publicInventory(labels,[unit,unit.with(9,'NO'),unit.with(7,'VENDIDO')]);
  assert.equal(stock.length,1);
  const vehicle=stock[0],folio=simultaneous[0].folio;
  const quote={price:vehicle.precio,down:vehicle.engancheReferencia,year:vehicle.anio,months:12,lender:'CLASA',insurance:null};
  const quotes=await Promise.all([1,2].map(()=>saveQuote(pool,folio,'qa-only',quote)));
  assert.equal(quotes[0].id,quotes[1].id);
  await assert.rejects(saveQuote(pool,folio,'qa-only',{...quote,down:1}),{status:400});
  const doc={requestId:manual.requestId,type:'Factura',status:'RECIBIDO',drive:'https://drive.google.com/file/d/QA_SYNTHETIC_ID/view'};
  const documents=await Promise.all([1,2].map(()=>record(pool,folio,'qa-only',doc)));
  assert.equal(documents[0].id,documents[1].id);
  await assert.rejects(record(pool,folio,'other',doc),{status:409});
  await assert.rejects(record(pool,folio,'qa-only',{...doc,drive:'https://example.invalid/file/d/QA_SYNTHETIC_ID/view'}),{status:400});
  for(const table of ['financing_quotes','document_events']){
   assert.equal((await pool.query('SELECT * FROM soac_m02.'+table+' WHERE ficha_folio=$1',[folio])).rowCount,1);
  }
  console.log('QA: eligible inventory only, quote and Drive reference deduplicated on same folio; invalid terms, host and actor rejected.');


 }finally{await pool.end()}
});
