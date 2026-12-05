import {database,session} from '../lib/m02-providers.js';
import {handleJson,failure,requireDirection} from '../lib/m02-session.js';

export async function readDirection(){
  const {rows}=await database.query(`
    SELECT
      (SELECT count(*)::int FROM soac_m02.fichas) AS cases,
      (SELECT count(*)::int FROM soac_m02.fichas WHERE nullif(btrim(values_json ->> 6),'') IS NULL) AS unassigned,
      (SELECT count(*)::int FROM soac_m02.fichas WHERE nullif(btrim(values_json ->> 5),'') IS NULL) AS without_next_action,
      (SELECT count(DISTINCT ficha_folio)::int FROM soac_m02.financing_quotes) AS quoted_cases,
      (SELECT count(DISTINCT ficha_folio)::int FROM soac_m02.purchase_estimates) AS purchase_cases
  `);
  return rows[0];
}

export default function directionOverview(req,res){
  return handleJson(res,async()=>{
    await authorizeDirection(req);
    if(req.method!=='GET')throw failure(405,'Método no permitido.');
    const metrics=await readDirection();
    return {metrics, archiveUrl: directionArchiveUrl()};
  });
}

export function authorizeDirection(req) {
  return requireDirection(session, process.env.SOAC_DIRECTION_UID, req);
}

function directionArchiveUrl() {
  const url = process.env.SOAC_DIRECTION_IP_ARCHIVE_URL?.trim();
  return /^https:\/\/drive\.google\.com\/drive\/folders\/[a-zA-Z0-9_-]+$/.test(url || '') ? url : null;
}
