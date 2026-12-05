import assert from 'node:assert/strict';
import { spawn, execFileSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import pg from 'pg';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer } from 'node:net';
import test from 'node:test';

async function freePort() {
  const server = createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const {port} = server.address();
  await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  return port;
}

test('Core readiness and persistence with PostgreSQL', { skip: !process.env.SOAC_TEST_PG_BIN, timeout: 90000 }, async () => {
  const bin = process.env.SOAC_TEST_PG_BIN;
  const directory = mkdtempSync(join(tmpdir(), 'soac-core-test-'));
  const data = join(directory, 'data');
  const logFile = join(directory, 'postgres.log');
  const [postgresPort, corePort] = await Promise.all([freePort(), freePort()]);
  const dbUrl = 'postgresql://core_test@127.0.0.1:' + postgresPort + '/postgres';
  const base = 'http://127.0.0.1:' + corePort;
  const admin = new pg.Pool({ connectionString: dbUrl });
  admin.on('error',()=>{});
  let processHandle;
  let logs = '';
  let pgStarted = false;
  function runPg(...args) {
    execFileSync(bin + '/pg_ctl', ['-D',data,'-w',...args],{stdio:'pipe'});
  }
  function startCore() {
    processHandle = spawn(process.execPath,['core.js'],{env:{...process.env,PORT:String(corePort),DATABASE_URL:dbUrl,SOAC_CORE_API_TOKEN:'only-local-test-token',SOAC_OPS_TOKEN:'only-local-backup-token',OPENAI_API_KEY:''},stdio:['ignore','pipe','pipe']});
    for (const stream of [processHandle.stdout,processHandle.stderr]) stream.on('data',x=>{logs+=x});
  }
  async function stopCore() {
    if (!processHandle || processHandle.exitCode!==null) return;
    const exited=once(processHandle,'exit');
    processHandle.kill('SIGTERM');
    await exited;
  }
  async function until(check) {
    for(let i=0;i<210;i++) {
      try{const value=await check();if(value)return value;}catch{}
      await delay(150);
    }
    throw Error('Timed out waiting for condition: '+logs);
  }
  const health=()=>fetch(base+'/health');
  const post=(path,body,token='only-local-test-token')=>fetch(base+path,{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:JSON.stringify(body)});
  try {
    execFileSync(join(bin, 'initdb'), ['-D',data,'-U','core_test','-A','trust','--no-locale'], {stdio:'pipe'});
    startCore();
    await until(async()=> (await health()).status===503);
    assert.equal(processHandle.exitCode,null);
    assert.equal((await post('/api/contacts',{folio:'ENSAYO-1'},'incorrecto')).status,401);
    runPg('-l',logFile,'-o','-h 127.0.0.1 -p '+postgresPort+' -k '+directory,'start');
    pgStarted=true;
    await until(()=>logs.includes('42P01'));
    assert.equal((await health()).status,503);
    assert.equal((await admin.query("SELECT count(*)::int AS n FROM pg_tables WHERE schemaname='public'")).rows[0].n,0);
    await admin.query("CREATE TABLE public.soac_contacts(id bigserial PRIMARY KEY, folio text UNIQUE NOT NULL, client_name text, whatsapp text, operation text, vehicle_interest text, stage text, status text, owner_role text, next_action text, metadata jsonb, created_at timestamptz DEFAULT now(), updated_at timestamptz DEFAULT now())");
    await admin.query("CREATE TABLE public.soac_agent_events(id bigserial PRIMARY KEY, folio text, channel text, direction text, event_type text, message text, classification jsonb, created_at timestamptz DEFAULT now())");
    await admin.query("CREATE TABLE public.soac_audit(id bigserial PRIMARY KEY, user_name text, folio text, action text, duration_ms integer, save_ms integer, metadata jsonb, created_at timestamptz DEFAULT now())");
    await until(async()=> (await health()).status===200);
    const created=await post('/api/contacts',{folio:'ENSAYO-1',clientName:'Cliente ficticio',stage:'CONTACTO'});
    assert.equal(created.status,200);
    assert.equal((await created.json()).client_name,'Cliente ficticio');
    assert.equal((await post('/api/contacts',{folio:'ENSAYO-1',clientName:'Cliente ficticio',stage:'SEGUIMIENTO'})).status,200);
    const agent=await post('/api/agent',{folio:'ENSAYO-1',message:'Quisiera cotizar'});
    assert.equal(agent.status,200);
    assert.equal((await agent.json()).intent,'COTIZACION');
    const dataCheck=async()=> {
      assert.deepEqual((await admin.query("SELECT stage FROM public.soac_contacts WHERE folio='ENSAYO-1'")).rows,[{stage:'SEGUIMIENTO'}]);
      assert.equal((await admin.query("SELECT count(*)::int AS n FROM public.soac_agent_events WHERE folio='ENSAYO-1'")).rows[0].n,1);
    };
    await dataCheck();
    const backup=await fetch(base+'/internal/backup',{headers:{'x-soac-token':'only-local-backup-token'}});
    assert.equal(backup.status,200);
    assert.equal((await backup.json()).tables.soac_contacts.rows.length,1);
    runPg('-m','fast','stop');
    pgStarted=false;
    assert.equal((await health()).status,503);
    runPg('-l',logFile,'-o','-h 127.0.0.1 -p '+postgresPort+' -k '+directory,'start');
    pgStarted=true;
    await until(async()=> (await health()).status===200);
    await stopCore();
    startCore();
    await until(async()=> (await health()).status===200);
    await dataCheck();
    assert(!logs.includes('only-local-test-token')&&!logs.includes(dbUrl));
    console.log('PostgreSQL 16: inicio degradado sin DB, rechazo autenticación, esquema faltante sin DDL automático, recuperación, alta, edición sin duplicado, clasificación, respaldo de ensayo y persistencia tras reiniciar PostgreSQL y Core: OK');
  } finally {
    await stopCore();
    await admin.end();
    if(pgStarted)runPg('-m','fast','stop');
    rmSync(directory,{recursive:true,force:true});
  }
});
