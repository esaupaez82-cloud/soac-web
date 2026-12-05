import { failure } from './m02-session.js';

export async function attendanceActor(session, env, req) {
  session.requireSetup();
  const actor = await session.get(req);
  if (env.SOAC_M11_ATTENDANCE_ENABLED !== 'true') {
    throw failure(503, 'Asistencia aún no está habilitada.');
  }
  const allowlist = (env.SOAC_M11_ATTENDANCE_UIDS || '').split(',').map(uid => uid.trim());
  if (!allowlist.includes(actor.uid)) throw failure(403, 'Cuenta sin acceso a asistencia.');
  return actor;
}

export async function attendanceHistory(db, uid) {
  const { rows } = await db.query(
    'SELECT event_type, occurred_at FROM soac_m02.hr_attendance_events WHERE employee_uid=$1 ORDER BY id DESC LIMIT 30',
    [uid]
  );
  return rows;
}

export async function registerAttendance(db, uid, action) {
  if (!['entrada','salida'].includes(action)) throw failure(400, 'Indica entrada o salida.');
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtextextended('soac_m11:' || $1::text,0))", [uid]);
    const [previous] = await attendanceHistory(client, uid);
    const next = previous?.event_type === 'entrada' ? 'salida' : 'entrada';
    if (action !== next) throw failure(409, 'El registro ya cambió. Consulta el historial antes de continuar.');
    const { rows: [event] } = await client.query(
      'INSERT INTO soac_m02.hr_attendance_events (employee_uid,event_type) VALUES ($1,$2) RETURNING event_type,occurred_at',
      [uid,action]
    );
    await client.query('COMMIT');
    return event;
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    client.release();
  }
}
