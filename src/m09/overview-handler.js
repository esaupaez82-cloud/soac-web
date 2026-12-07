import { readOfficialM09 } from './official-source.js';
// Mount on the existing authenticated SOAC server at GET /api/m09/overview.
// No default credentials or insecure fallback. Dependencies must come from the
// existing server session, authorized active staff roster and Google token broker.
export function createM09OverviewHandler(deps){
 return async function overview(req,res){
  res.setHeader('Cache-Control','private, no-store');
  res.setHeader('X-Content-Type-Options','nosniff');
  if(req.method!=='GET'){res.setHeader('Allow','GET');return res.status(405).json({error:'METODO_NO_PERMITIDO'});}
  if(!deps||['authenticate','getRoster','getGoogleAccessToken'].some(k=>typeof deps[k]!=='function'))return res.status(503).json({error:'M09_CONEXION_PENDIENTE'});
  try{const data=await readOfficialM09({...deps,request:req});return res.status(200).json(data);}
  catch(e){const denied=['ACCESO_DENEGADO','PADRON_NO_VERIFICADO'].includes(e?.message);return res.status(denied?403:503).json({error:denied?'ACCESO_DENEGADO':'M09_FUENTE_NO_DISPONIBLE'});}
 };
}
