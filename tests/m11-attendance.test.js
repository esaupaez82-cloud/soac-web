import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:net';
import { once } from 'node:events';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { attendanceActor, attendanceHistory, registerAttendance } from '../lib/hr-attendance.js';

test('M11 requires an authenticated employee assigned to attendance', async () => {
  const session = {requireSetup() {}, async get(req) {
    if(!req.uid) throw Object.assign(Error('session required'),{status:401});
    return {uid:req.uid};
  }};
  const env={SOAC_M11_ATTENDANCE_ENABLED:'true',SOAC_M11_ATTENDANCE_UIDS:'employee-a'};
  assert.equal((await attendanceActor(session, env, {uid:'employee-a'})).uid,'employee-a');
  await assert.rejects(attendanceActor(session, env, {}),{status:401});
  await assert.rejects(attendanceActor(session, env, {uid:'employee-b'}),{status:403});
  await assert.rejects(attendanceActor(session, {}, {uid:'employee-a'}),{status:503});
});

test('M11 isolates employees, serializes duplicate clock-ins and persists records', {
  skip: !process.env.SOAC_TEST_PG_BIN, timeout: 60000
}, async () => {
  const listener=createServer().listen(0,'127.0.0.1');
  await once(listener,'listening');
  const {port}=listener.address();
  await new Promise(resolve=>listener.close(resolve));
  const bin=process.env.SOAC_TEST_PG_BIN;
  const temp=mkdtempSync(join(tmpdir(),'soac-m11-'));
  const data=join(temp,'data');
  const log=join(temp,'pg.log');
  const config={host:'127.0.0.1',port,user:'m11_test',database:'postgres'};
  const run=(command,args)=>execFileSync(join(bin,command),args,{stdio:'pipe'});
  const start=()=>run('pg_ctl',['-D',data,'-w','-l',log,'-o','-h 127.0.0.1 -p '+port+' -k '+temp,'start']);
  const stop=()=>run('pg_ctl',['-D',data,'-w','-m','fast','stop']);
  let db;
  let started=false;
  try{
    run('initdb',['-D',data,'-U',config.user,'-A','trust','--no-locale']);
    start();
    started=true;
    db=new pg.Pool(config);
    await db.query('CREATE SCHEMA soac_m02');
    await db.query(readFileSync(new URL('../db/005_m11_attendance.sql', import.meta.url),'utf8'));
    await assert.rejects(registerAttendance(db,'employee-a','salida'),{status:409});
    const results=await Promise.allSettled([
      registerAttendance(db,'employee-a','entrada'),
      registerAttendance(db,'employee-a','entrada')
    ]);
    assert.equal(results.filter(result=>result.status==='fulfilled').length,1);
    assert.equal(results.find(result=>result.status==='rejected').reason.status,409);
    assert.deepEqual(await attendanceHistory(db,'employee-b'),[]);
    await registerAttendance(db,'employee-a','salida');
    await db.end();
    db=undefined;
    stop();
    started=false;
    start();
    started=true;
    db=new pg.Pool(config);
    assert.deepEqual((await attendanceHistory(db,'employee-a')).map(row=>row.event_type),['salida','entrada']);
  }finally{
    await db?.end();
    if(started)stop();
    rmSync(temp,{recursive:true,force:true});
  }
});
