import {test} from 'node:test';
import assert from 'node:assert/strict';
import {headers,prepareWebIntake,registerWebIntake} from '../lib/web-intake.js';

const req={requestId:'12345678-1234-4234-8234-123456789012',operation:'financiamiento',consent:true,contact:{name:'Prueba sintetica',phone:'5500000099',email:'fixture@example.invalid'},vehicle:'Unidad ficticia',preference:'correo'};
const stamp=1796853000000;
const fixture=()=>{
 let sheet=[],db=[],audit=0,appends=0,pending=null,failInsert=false;
 const clone=x=>JSON.parse(JSON.stringify(x));
 const query=async(sql,args=[])=>{
  if(sql==='BEGIN'){pending={db:clone(db),audit};return {rows:[]}}
  if(sql==='ROLLBACK'){pending=null;return {rows:[]}}
  if(sql==='COMMIT'){db=pending.db;audit=pending.audit;pending=null;return {rows:[]}}
  if(sql.startsWith('LOCK'))return {rows:[]};
  if(sql.includes('source_headers'))return {rows:[{labels:headers}]};
  const active=pending?.db??db;
  if(sql.startsWith('SELECT values_json'))return {rows:active.filter(r=>!args.length||r[10]===args[0]).map(r=>({values_json:clone(r)}))};
  if(sql.startsWith('INSERT INTO soac_m02.fichas')){
   if(failInsert){failInsert=false;throw Error('synthetic DB failure')}
   const r=JSON.parse(args[0]);active.push(r);return {rows:[{id:active.length,folio:r[10],values_json:clone(r)}]};
  }
  if(sql.includes('audit_events')){pending.audit++;return {rows:[]}}
  throw Error('unexpected SQL');
 };
 return {pool:{connect:async()=>({query,release(){}}),query},source:{read:async()=>({headers,rows:clone(sheet)}),append:async r=>{sheet.push(clone(r));appends++}},fail(){failInsert=true},state:()=>({sheet:clone(sheet),db:clone(db),audit,appends}),seed:r=>sheet.push(clone(r))};
};
test('create and readback',async()=>{
 const f=fixture(),r=await registerWebIntake(f.pool,'fixture',req,f.source,stamp),s=f.state();
 assert.ok(r.ok);assert.equal(s.appends,1);assert.equal(s.audit,1);assert.deepEqual(s.db,s.sheet);
});
test('idempotent repeat',async()=>{
 const f=fixture();await registerWebIntake(f.pool,'fixture',req,f.source,stamp);
 const r=await registerWebIntake(f.pool,'fixture',req,f.source,stamp+1000),s=f.state();
 assert.ok(r.ok);assert.equal(s.appends,1);assert.equal(s.audit,1);assert.equal(s.db.length,1);
});
test('partial write retry',async()=>{
 const f=fixture();f.fail();
 await assert.rejects(()=>registerWebIntake(f.pool,'fixture',req,f.source,stamp));
 assert.equal(f.state().sheet.length,1);assert.equal(f.state().db.length,0);
 const r=await registerWebIntake(f.pool,'fixture',req,f.source,stamp+1000);
 assert.ok(r.ok);assert.equal(f.state().appends,1);assert.equal(f.state().db.length,1);
});
test('existing identity blocked',async()=>{
 const f=fixture(),row=prepareWebIntake(req,stamp);row[10]='OTHER';f.seed(row);
 const r=await registerWebIntake(f.pool,'fixture',req,f.source,stamp);
 assert.equal(r.ok,false);assert.equal(f.state().appends,0);assert.equal(f.state().db.length,0);
});
test('no contact blocked',async()=>{
 const f=fixture(),row=prepareWebIntake(req,stamp);row[9]='NO CONTACTAR';f.seed(row);
 const r=await registerWebIntake(f.pool,'fixture',req,f.source,stamp);
 assert.equal(r.ok,false);assert.equal(f.state().appends,0);
});
