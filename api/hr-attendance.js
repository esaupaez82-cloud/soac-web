import { database, session } from '../lib/m02-providers.js';
import { failure, handleJson } from '../lib/m02-session.js';
import { attendanceActor, attendanceHistory, registerAttendance } from '../lib/hr-attendance.js';

export const authorizeAttendance = req => attendanceActor(session, process.env, req);

export default function hrAttendance(req, res) {
  return handleJson(res, async () => {
    const actor = await authorizeAttendance(req);
    if (req.method === 'GET') return { events: await attendanceHistory(database, actor.uid) };
    if (req.method !== 'POST') throw failure(405, 'Método no permitido.');
    session.requireOrigin(req);
    if (!req.is('application/json')) throw failure(415, 'Formato inválido.');
    return { event: await registerAttendance(database, actor.uid, req.body?.action) };
  });
}
