// Server-only canonical source adapter. Requires verified existing auth, approved roster and server-side Google token; no browser credentials.
export function projectOfficialRows(inventory,services,principal,staff){
 if(principal?.active!==true||!(principal.supervise===true||principal.operate===true))throw Error("ACCESO_DENEGADO");
 const index=(headers,names)=>Object.fromEntries(names.map(n=>{const i=headers.indexOf(n);if(i<0||headers.lastIndexOf(n)!==i)throw Error("ESQUEMA_NO_VERIFICADO: "+n);return [n,i]}));
 const i=index(inventory[0]||[],["Folio Unidad","Vehículo","Precio Venta","Estado Comercial","Estado Operativo","Ubicación","Lavador Responsable","Publicar IA"]);
 const s=index(services[0]||[],["Folio Servicio","Folio Unidad","Tipo Servicio","Responsable","Estado","Prioridad","Fecha Compromiso","Control Calidad"]);
 const byName=new Map();for(const p of staff.filter(p=>p.active===true&&p.id&&p.officialName)){if(byName.has(p.officialName))throw Error("PADRON_AMBIGUO");byName.set(p.officialName,p.id);}
 const orders=new Map(),seenOrders=new Set();
 for(const row of services.slice(1)){const id=String(row[s["Folio Servicio"]]||"").trim(),folio=String(row[s["Folio Unidad"]]||"").trim();if(!id&&!folio)continue;if(!id||!folio||seenOrders.has(id))throw Error("ORDEN_INVALIDA_O_DUPLICADA");seenOrders.add(id);if(!orders.has(folio))orders.set(folio,[]);orders.get(folio).push({id,folio,type:row[s["Tipo Servicio"]]||"",assigneeId:byName.get(row[s.Responsable])||null,status:row[s.Estado]||"",priority:row[s.Prioridad]||"",due:row[s["Fecha Compromiso"]]||"",quality:row[s["Control Calidad"]]||""});}
 const units=[],seen=new Set();
 for(const row of inventory.slice(1)){const folio=String(row[i["Folio Unidad"]]||"").trim();if(!folio)continue;if(seen.has(folio))throw Error("FOLIO_DUPLICADO");seen.add(folio);
 const work=orders.get(folio)||[],owner=byName.get(row[i["Lavador Responsable"]])||null;
 const assigned=work.some(w=>!["CANCELADA","TERMINADA","CERRADA"].includes(w.status)&&w.assigneeId===principal.id)||owner===principal.id;
 if(!principal.supervise&&!assigned)continue;
 units.push({folio,vehicle:row[i.Vehículo]||"Sin descripción",publicPrice:row[i["Precio Venta"]]||null,commercialStatus:row[i["Estado Comercial"]]||"SIN_VERIFICAR",operationalStatus:row[i["Estado Operativo"]]||"SIN_VERIFICAR",location:row[i.Ubicación]||null,assigneeId:owner,publication:row[i["Publicar IA"]]==="SI"?"AUTORIZADO_NO_VERIFICADO":row[i["Publicar IA"]]==="NO"?"NO_PUBLICAR":"SIN_VERIFICAR",orders:work.filter(w=>principal.supervise||w.assigneeId===principal.id)});
 }
 return {units,orphanCount:principal.supervise?[...orders.keys()].filter(f=>!seen.has(f)).length:null};
}

export async function readOfficialM09({request,authenticate,getRoster,getGoogleAccessToken,fetchImpl}){
 const principal=await authenticate(request);
 if(principal?.active!==true||!(principal.supervise===true||principal.operate===true))throw Error("ACCESO_DENEGADO");
 const roster=await getRoster();
 if(!Array.isArray(roster)||!roster.some(p=>p.id===principal.id&&p.active===true))throw Error("PADRON_NO_VERIFICADO");
 const token=await getGoogleAccessToken();if(typeof token!=="string"||!token)throw Error("CONEXION_GOOGLE_NO_DISPONIBLE");
 const url="https://sheets.googleapis.com/v4/spreadsheets/1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI/values:batchGet?"+["INVENTARIO!A4:AO1497","LAVADO_ESTETICA!A4:V1500"].map(r=>"ranges="+encodeURIComponent(r)).join("&")+"&valueRenderOption=FORMATTED_VALUE";
 const response=await (fetchImpl||fetch)(url,{headers:{Authorization:"Bearer "+token},cache:"no-store"});
 if(!response.ok)throw Error("FUENTE_OFICIAL_NO_DISPONIBLE");const data=await response.json();
 if(data.valueRanges?.length!==2)throw Error("RESPUESTA_INCOMPLETA");
 return {...projectOfficialRows(data.valueRanges[0].values||[],data.valueRanges[1].values||[],principal,roster),date:new Date().toLocaleDateString("sv-SE",{timeZone:"America/Mexico_City"}),source:"SOAC_OFICIAL",writeEnabled:false};
}
