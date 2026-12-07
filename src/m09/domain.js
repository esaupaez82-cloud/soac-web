// M09 domain rules — synthetic validation only; not a persistence or authorization layer.
// Server must validate authenticated identity, role, canonical folio, current data and approved release.
export function assessUnit(unit){
 if(!unit||typeof unit.folio!=="string"||!unit.folio.trim()) throw new Error("Folio requerido");
 const alerts=[];
 const add=(type,position,severity)=>alerts.push({folio:unit.folio,type,position,severity,key:JSON.stringify([unit.folio,type,position])});
 const fuel=unit.fuel;
 if(fuel==="URGENTE")add("GASOLINA",null,"CRITICA");
 else if(fuel==="BAJA")add("GASOLINA",null,"ATENCION");
 else if(fuel!=="SUFICIENTE")add("GASOLINA_SIN_VERIFICAR",null,"PENDIENTE");
 for(const p of ["DI","DD","TI","TD"]){
  const s=unit.tires?.[p];
  if(s==="PONCHADA"||s==="DANO_GRAVE"||s==="FALTANTE")add("LLANTA_INSEGURA",p,"CRITICA");
  else if(s==="BAJA"||s==="DESGASTADA"||s==="DANADA")add("REVISION_LLANTA",p,"ATENCION");
  else if(s!=="CORRECTA")add("LLANTA_SIN_VERIFICAR",p,"PENDIENTE");
 }
 for(const k of ["refaccion_o_kit","gato","llave_ruedas","llave_principal"]){
  const s=unit.equipment?.[k];
  if(s==="FALTANTE"||s==="DANADO")add("EQUIPAMIENTO",k,k==="llave_principal"?"CRITICA":"ATENCION");
  else if(s!=="CORRECTO"&&(s!=="NO_APLICA"||k==="llave_principal"))add("EQUIPAMIENTO_SIN_VERIFICAR",k,"PENDIENTE");
 }
 if(unit.start!=="CORRECTO")add("ARRANQUE",null,unit.start==="FALLA"?"CRITICA":"PENDIENTE");
 if(unit.dashboard!=="SIN_ALERTAS")add("TABLERO",null,unit.dashboard==="ALERTA"?"CRITICA":"PENDIENTE");
 if(unit.wash!=="TERMINADO")add("LAVADO_PENDIENTE",null,"PENDIENTE");
 if(unit.detail==="PENDIENTE"||unit.detail==="EN_PROCESO"||unit.detail==="PENDIENTE_CALIDAD")add("ESTETICA_PENDIENTE",null,"PENDIENTE");
 else if(!["NO_REQUIERE","VERIFICADA"].includes(unit.detail))add("ESTETICA_SIN_VERIFICAR",null,"PENDIENTE");
 if(unit.quality!=="VERIFICADA")add("CALIDAD_PENDIENTE",null,"PENDIENTE");
 const blocking=alerts.filter(a=>a.severity==="CRITICA"||a.type==="REVISION_LLANTA"||a.type==="LLANTA_SIN_VERIFICAR"||a.type==="GASOLINA"||a.type==="GASOLINA_SIN_VERIFICAR"||a.type==="ARRANQUE"||a.type==="TABLERO"||a.type==="LAVADO_PENDIENTE"||a.type==="CALIDAD_PENDIENTE"||a.type==="ESTETICA_SIN_VERIFICAR"||a.type==="ESTETICA_PENDIENTE"||a.position==="llave_principal");
 return {alerts,blocking,eligibleForSupervisorReview:blocking.length===0,publication:unit.publicationVerified===true?"PUBLICADO_VERIFICADO":unit.publicationAuthorized===true?"PENDIENTE_VERIFICACION":"SIN_PUBLICACION_VERIFICADA"};
}

export function buildNotice(event,users){
 if(!event||!event.id||!event.folio||!Number.isInteger(event.version)||event.version<1)throw new Error("Evento incompleto");
 if(!["VENTA_PREVISTA","VENTA_CONFIRMADA","ENTREGA","GPS","VERIFICACION","ESTETICA","TALLER","GASOLINA","TRASLADO","CITA"].includes(event.type))throw new Error("Tipo no admitido");
 if(!["PROGRAMADO","CONFIRMADO","REPROGRAMADO","CANCELADO","CERRADO"].includes(event.status))throw new Error("Estado no admitido");
 const recipients=[...new Set(users.filter(u=>u.active===true&&u.operationalNotice===true&&typeof u.id==="string"&&u.id).map(u=>u.id))];
 if(event.status!=="CANCELADO"&&event.status!=="CERRADO"&&!recipients.includes(event.assignee))throw new Error("Responsable no autorizado");
 return recipients.map(id=>({key:JSON.stringify([event.id,event.version,id]),recipient:id,eventId:event.id,version:event.version,folio:event.folio,type:event.type,status:event.status,actionRequired:id===event.assignee&&!["CANCELADO","CERRADO"].includes(event.status)}));
}

export function operatorView(row,user){
 if(user?.active!==true||!(user.supervise===true||(user.operate===true&&row.assigneeId===user.id)))return null;
 return {folio:row.folio,vehicle:row.vehicle,publicPrice:row.publicPrice,publication:row.publication,publicUrl:row.publicUrl,location:row.location,assigneeId:row.assigneeId,wash:row.wash,detail:row.detail,fuel:row.fuel,tires:row.tires};
}
