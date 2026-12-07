// M09: propuesta diaria por folio y fecha local CDMX. No escribe, no confirma ejecución ni crea órdenes automáticamente.
export function dailyWashPlan(units,services,day,activeIds){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(day)||new Date(day+"T00:00:00Z").toISOString().slice(0,10)!==day)throw new Error("Fecha operativa inválida");
 const active=new Set(activeIds),seen=new Set(),rows=[];
 for(const u of units){
  if(typeof u.folio!=="string"||!u.folio.trim()||seen.has(u.folio))throw new Error("Folio inválido o duplicado");
  seen.add(u.folio);
  const key=JSON.stringify([u.folio,day,"LAVADO_DIARIO"]);
  const same=services.filter(s=>s.folio===u.folio&&s.day===day&&s.type==="LAVADO_DIARIO"&&s.status!=="CANCELADA");
  const owner=active.has(u.assigneeId)?u.assigneeId:null;
  const verified=same.find(s=>s.status==="TERMINADA"&&s.quality==="VERIFICADA"&&s.completedAt&&s.completedBy&&new Date(s.completedAt).toLocaleDateString("sv-SE",{timeZone:"America/Mexico_City"})===day);
  const outside=u.presence==="FUERA_AUTORIZADO";
  const state=outside?"FUERA_AUTORIZADO":u.presence!=="EN_LOTE"?"PRESENCIA_POR_CONFIRMAR":same.length>1?"REVISAR_DUPLICIDAD":verified?"LAVADO_VERIFICADO":!owner?"SIN_RESPONSABLE":same[0]?.status==="EN_PROCESO"?"EN_PROCESO":same[0]?.status==="TERMINADA"?"PENDIENTE_VERIFICACION":same[0]?.status==="DETENIDA"?"DETENIDA":"PENDIENTE";
  rows.push({folio:u.folio,day,key,assigneeId:owner,state,requiresWash:!outside&&u.presence==="EN_LOTE",proposeOrder:u.presence==="EN_LOTE"&&!!owner&&same.length===0,serviceId:same.length===1?same[0].id:null});
 }
 return rows;
}
