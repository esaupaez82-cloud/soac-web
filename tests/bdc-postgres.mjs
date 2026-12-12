// Standalone integration test: npm install --no-save @electric-sql/pglite
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {writeFicha} from '../lib/m02-writes.js';
const db=new PGlite();
try {
 for(const f of ['001_m02_private','005_m02_action_history'])
  await db.exec(await readFile('db/'+f+'.sql','utf8'));
 const row=Array(27).fill('');
 row[10]='TEST';row[4]='Cita';row[5]='Revisar';
 await db.query('INSERT INTO soac_m02.fichas(values_json) VALUES ($1)',[JSON.stringify(row)]);
 const edit=(...changes)=>writeFicha(db,'test-user','edit',{folio:'TEST',changes:changes.map(([column,previous,value])=>({column,previous,value}))});
 const conflict=e=>e.status===409;
 await assert.rejects(edit([5,'Revisar','   ']),conflict);
 await assert.rejects(edit([4,'Cita','Cerrado'],[5,'Revisar','']),conflict);
 const saved=await edit([5,'Revisar','Llamar'],[24,'','En gestión']);
 assert.equal(saved.values[5],'Llamar');
 await assert.rejects(edit([5,'Revisar','Repetir']),conflict);
 const audit=await db.query('SELECT actor_uid,previous_next_action,new_next_action FROM soac_m02.audit_events');
 assert.deepEqual(audit.rows,[{actor_uid:'test-user',previous_next_action:'Revisar',new_next_action:'Llamar'}]);
 const closed=await edit([4,'Cita','Cerrado'],[24,'En gestión','Entregado'],[5,'Llamar','']);
 assert.equal(closed.values[5],'');
 console.log('PostgreSQL aislado OK');
} finally {await db.close()}
