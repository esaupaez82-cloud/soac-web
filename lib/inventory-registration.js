const registration = [
  ['Folio Unidad',0],['Origen Unidad',2],['Serie / VIN',3],['Marca',5],['Modelo',6],
  ['Año',7],['Versión',8],['Kilometraje',10],['Estado Comercial',15],['Precio Venta',17],['Publicar IA',25]
];

export function planInventoryRegistration(headers, rows, input, year, reserved = [], rowLimit = 1497) {
  if (registration.some(([label,index])=>headers[index]!==label)) {
    throw Object.assign(Error('Los encabezados del inventario cambiaron.'),{status:503});
  }
  const clean=value=>typeof value==='string'?value.trim():'';
  const vin=clean(input?.vin).toUpperCase();
  const make=clean(input?.marca), model=clean(input?.modelo), version=clean(input?.version), origin=clean(input?.origen);
  const {anio,kilometraje,precio}=input??{};
  if(!/^[A-HJ-NPR-Z0-9]{17}$/.test(vin)||
     ![make,model,version,origin].every(value=>value&&value.length<=100)||
     !Number.isInteger(anio)||anio<1900||anio>year+1||
     !Number.isSafeInteger(kilometraje)||kilometraje<0||
     !Number.isSafeInteger(precio)||precio<=0){
    throw Object.assign(Error('Completa VIN válido, origen, marca, modelo, año, versión, kilometraje y precio.'),{status:400});
  }
  if(rows.some(row=>clean(row[3]).toUpperCase()===vin)){
    throw Object.assign(Error('Ese VIN ya está registrado. Busca la unidad existente.'),{status:409});
  }
  const imported=clean(input?.folioOrigen).toUpperCase();
  const prefix='VEH-'+year+'-';
  const knownFolios=[...rows.map(row=>row[0]),...reserved.map(record=>record.folio)];
  const upperBound=knownFolios.reduce((max,value)=>{
    const folio=clean(value).toUpperCase();
    return folio.startsWith(prefix)&&/^\d{6}$/.test(folio.slice(prefix.length))?Math.max(max,Number(folio.slice(prefix.length))):max;
  },0);
  if(imported && !/^VEH-\d{4}-\d{6}$/.test(imported)){
    throw Object.assign(Error('Usa el folio VEH emitido para la unidad.'),{status:400});
  }
  const matchingPurchase=reserved.filter(record=>clean(record.vin).toUpperCase()===vin&&clean(record.folio));
  if(matchingPurchase.length && !imported){
    throw Object.assign(Error('La unidad ya tiene folio en Compra Inteligente. Indícalo para conservarlo.'),{status:409});
  }
  if(imported && !matchingPurchase.some(record=>clean(record.folio).toUpperCase()===imported)){
    throw Object.assign(Error('El folio de origen no coincide con el VIN en Compra Inteligente.'),{status:409});
  }
  if((imported&&rows.some(row=>clean(row[0]).toUpperCase()===imported))||(!imported&&upperBound>=999999)){
    throw Object.assign(Error('El folio de unidad ya existe o la secuencia se agotó.'),{status:409});
  }
  const position=rows.findLastIndex(row=>row.some(value=>String(value??'').trim()&&!String(value).startsWith('=')))+1;
  const rowNumber=position+5;
  if(rowNumber>rowLimit||registration.some(([,index])=>String(rows[position]?.[index]??'').trim())){
    throw Object.assign(Error('No hay una fila de alta libre y verificada en la plantilla.'),{status:409});
  }
  const folio=imported||prefix+String(upperBound+1).padStart(6,'0');
  const values=[folio,origin,vin,make,model,anio,version,kilometraje,'NO PUBLICAR',precio,'NO'];
  return {folio,rowNumber,entries:registration.map(([field,column],index)=>({field,column,value:values[index]}))};
}
