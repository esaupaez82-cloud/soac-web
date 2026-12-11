import {GoogleAuth} from 'google-auth-library';
import {publicInventory} from '../lib/inventory-catalog.js';

const workbook = '1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI';
let auth;
let pending;
let cached;
let expires = 0;
let lastRead = 0;
let retryAfter = 0;
const freshFor = 15000;
const maxAge = 60000;
const retryDelay = 5000;
const transientCodes = new Set(['ETIMEDOUT', 'ECONNRESET', 'ECONNREFUSED', 'EAI_AGAIN']);

function transient(error) {
  const status = error.response?.status;
  return status === 429 || (status >= 500 && status < 600) ||
    transientCodes.has(error.code) || error.name === 'TimeoutError' ||
    error.name === 'AbortError';
}

async function readInventory() {
  auth ??= new GoogleAuth({
    credentials: JSON.parse(process.env.SOAC_M02_IMPORT_GOOGLE_JSON),
    scopes: ['https://www.googleapis.com/auth/spreadsheets.readonly']
  });
  const client = await auth.getClient();
  const range = encodeURIComponent('INVENTARIO!A4:BI');
  const {data} = await client.request({
    url: 'https://sheets.googleapis.com/v4/spreadsheets/' + workbook + '/values/' + range,
    timeout: 10000
  });
  if (!Array.isArray(data.values) || !data.values.length) throw Error('Missing inventory data');
  const [headers, ...rows] = data.values;
  cached = publicInventory(headers, rows);
  lastRead = Date.now();
  expires = lastRead + freshFor;
  retryAfter = 0;
  return cached;
}

export default async function catalogInventory(_req, res) {
  res.set('Access-Control-Allow-Origin', 'https://automotriz-clasa-sitio-publico.vercel.app');
  res.set('Cache-Control', 'no-store');
  const now = Date.now();

  if (now < retryAfter && cached && now - lastRead < maxAge) {
    res.set('X-SOAC-Inventory', 'last-verified');
    return res.json({vehicles: cached});
  }

  try {
    if (now >= expires) pending ??= readInventory().finally(() => { pending = undefined; });
    const vehicles = pending ? await pending : cached;
    return res.json({vehicles});
  } catch (error) {
    const failedAt = Date.now();
    if (transient(error) && cached && failedAt - lastRead < maxAge) {
      retryAfter = failedAt + retryDelay;
      res.set('X-SOAC-Inventory', 'last-verified');
      return res.json({vehicles: cached});
    }
    if (!transient(error)) cached = undefined;
    return res.status(503).json({error: 'El inventario no está disponible en este momento.'});
  }
}
