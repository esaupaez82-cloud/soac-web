import {test} from 'node:test';
import assert from 'node:assert/strict';
import pg from 'pg';
import {headers,registerWebIntake,prepareWebIntake} from '../lib/web-intake.js';
const url=process.env.SOAC_QA_DATABASE_URL;
// Fail closed: only the ephemeral, loopback QA database; never a production DSN.
const parsed=new URL(url??'postgres://invalid.invalid/invalid');
assert.equal(parsed.hostname,'127.0.0.1');
assert.equal(parsed.pathname,'/soac_qa');
assert.equal(process.env.CI,'true');
const pool=new pg.Pool({connectionString:url,max:12});
const t=1796853000000;
const input={requestId:'01234567-1234-4567-8abc-000000000001',operation:'financiamiento',consent:true,consentVersion:'QA-ONLY',contact:{name:'QA synthetic fixture',phone:'5500000099',email:'qa@example.invalid'},vehicle:'QA fixture vehicle',preference:'correo'};
const sleep=ms=>new Promise(r=>setTimeout(r,ms));
test('real PostgreSQL: simultaneous same-request writes, durable readback and audit; retry after partial write',async()=>{
 let official=[],appends=0,failNext=false;
 const source={read:async()=>({headers,rows:official.map(r=>[...r])}),append:async row=>{await sleep(35);appends++;official.push([...row]);if(failNext){failNext=false;throw Error('synthetic lost acknowledgement')}}};
 try{
  await pool.query(`CREATE SCHEMA soac_m02; CREATE TABLE soac_m02.source_headers(source text PRIMARY KEY,labels jsonb NOT NULL); CREATE TABLE soac_m02.fichas(id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,values_json jsonb NOT NULL,folio text GENERATED ALWAYS AS (values_json->>10) STORED UNIQUE NOT NULL); CREATE TABLE soac_m02.audit_events(ficha_id bigint REFERENCES soac_m02.fichas(id),actor_uid text,action text,changed_fields int[])`);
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
 }finally{await pool.end()}
});
