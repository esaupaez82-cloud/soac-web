import OpenAI from 'openai';
import {failure} from './m02-session.js';

const guidance = new Map([
  ['Cita', 'Pregunta qué día y horario le conviene. Sujeto a disponibilidad.'],
  ['Financiamiento', 'Ofrece revisar opciones o preparar una simulación. Evita afirmar aprobaciones, tasas o plazos.'],
  ['Documentos pendientes', 'Pide que contacte al equipo para coordinar la entrega segura de los documentos pendientes. Evita nombrar documentos o pedir que envíe datos personales por WhatsApp.']
]);

export async function prepareDraft(db, body, client) {
  const {folio, stage} = body ?? {};
  if (typeof folio !== 'string' || !folio.trim() || folio.length > 200 || !guidance.has(stage)) {
    throw failure(400, 'Selecciona una ficha y una etapa de seguimiento.');
  }

  const {rows} = await db.query(
    'SELECT values_json FROM soac_m02.fichas WHERE folio = $1', [folio]);
  if (rows.length!==1) throw failure(404, 'Ficha no disponible.');
  if (blocksContact(rows[0].values_json) || rows[0].values_json[10] !== folio) {
    throw failure(409, 'Contacto restringido o identidad de ficha no verificada.');
  }

  // Validate the stored operation, not an operator-selected draft type.
  // Seller/trade-in appointments require human review until structured
  // proposal authorization can be verified. Never infer it from free text.
  const operation = String(rows[0].values_json[3] ?? '').normalize('NFD')
    .replace(/\p{Diacritic}/gu, '').trim().replace(/\s+/g, ' ').toUpperCase();
  if (stage === 'Cita' && !['COMPRA CONTADO', 'COMPRA FINANCIAMIENTO'].includes(operation)) {
    throw failure(409, 'La cita requiere revisión del ejecutivo y autorización de la operación.');
  }
  if (stage === 'Financiamiento' && operation !== 'COMPRA FINANCIAMIENTO') {
    throw failure(409, 'El borrador de financiamiento no corresponde a la operación registrada.');
  }
  return {draft: await generateDraft(stage, client, operation)};
}

export async function generateDraft(stage, client, operation) {
  if (!client && !process.env.OPENAI_API_KEY) {
    throw failure(503, 'La generación de borradores aún no está configurada.');
  }
  const openai = client ?? new OpenAI({timeout: 12000, maxRetries: 0});
  try {
    const allowedOperations = ['COMPRA CONTADO', 'COMPRA FINANCIAMIENTO', 'SOLO VENTA', 'TOMA A CUENTA'];
    const safeOperation = allowedOperations.includes(operation) ? operation : 'SIN CLASIFICAR';
    const response = await openai.responses.create({
      model: process.env.SOAC_M02_OPENAI_MODEL || 'gpt-4.1-mini',
      store: false,
      max_output_tokens: 250,
      instructions: 'Redacta únicamente un mensaje breve y cordial de WhatsApp en español de México. Saluda de parte de AUTOMOTRIZ CLASA®. No uses Don ni ofrezcas consignación. Distingue cotización, viabilidad, validación y aprobación. Para compradores prioriza la cita; no inventes horarios, nombres, fechas, precios, condiciones ni disponibilidad. Devuelve solo el texto del mensaje.',
      input: `Operación registrada: ${safeOperation}\nEtapa solicitada: ${stage}\n${guidance.get(stage)}`
    });
    const draft = response.output_text?.trim();
    if (!draft || draft.length > 1500) throw Error('Invalid draft');
    return draft;
  } catch {
    throw failure(502, 'No se pudo preparar el borrador. Puedes redactarlo manualmente.');
  }
}

export function blocksContact(row) {
  // Fail closed when a ficha cannot be interpreted. A draft is not permission to contact.
  if (!Array.isArray(row) || row.length < 8) return true;
  const normalize = value => String(value ?? '').normalize('NFD')
    .replace(/\p{Diacritic}/gu, '').toUpperCase();
  const stage = normalize(row[4]);
  const action = normalize(row[5]);
  const nextContact = normalize(row[7]);
  const restriction = /\b(?:NO\s+(?:VOLVER\s+A\s+)?CONTACTAR|NO\s+RECONTACTAR|NO\s+ENVIAR\s+MENSAJES|CANCELAR\s+TODA\s+GESTION)\b/;
  const terminal = /\b(?:CERRAD[OA]S?|CANCELAD[OA]S?|FINIQUITAD[OA]S?|HISTORIC[OA]S?|NO\s+INTERESAD[OA]|NO\s+CONTINUARA|EN\s+PAUSA|SUSPENDID[OA]S?)\b/;
  if (/REVISAR IDENTIDAD|REVISION (?:DE TELEFONO Y CONSENTIMIENTO )?ANTES DE CONTACTAR/.test(normalize(row[9])+' '+normalize(row[26]))) return true;
  return row.some(value => restriction.test(normalize(value))) ||
    terminal.test(stage) ||
    /\b(?:ESPERAR\s+(?:LA\s+)?RESPUESTA|SIN\s+PROXIMO\s+CONTACTO|NO\s+DUPLICAR\s+SEGUIMIENTO|NO\s+REENVIAR)\b/.test(action + ' ' + nextContact);
}
// Recheck the stored destination at click time. Never accept a draft as contact consent.
export async function verifyManualContact(db, body) {
  const {folio, phone, owner}=body??{};
  if(typeof folio!=='string'||!folio.trim()||folio.length>200||
     typeof phone!=='string'||!phone.trim()||typeof owner!=='string'||!owner.trim())
    throw failure(400,'Falta identificar la ficha, el teléfono o el responsable.');
  const {rows}=await db.query('SELECT values_json FROM soac_m02.fichas WHERE folio = $1',[folio]);
  const row=rows[0]?.values_json;
  if(rows.length!==1||blocksContact(row)||row[10]!==folio||
     String(row[1])!==phone||row[6]!==owner)
    throw failure(409,'Contacto restringido o ficha modificada. Actualiza antes de continuar.');
  return {allowed:true};
}
