function normalize(value) {
  return String(value ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toUpperCase();
}

const requiredColumns = [
  'Marca', 'Modelo', 'Año', 'Kilometraje', 'Transmisión', 'Combustible', 'Color',
  'Estado Comercial', 'Precio Venta', 'Publicar IA', 'Disponibilidad declarada SOAC'
];

export function publicInventory(headers, rows, { includeAuthorized = false } = {}) {
  const normalizedHeaders = headers.map(normalize);
  const columns = new Map(requiredColumns.map(name => {
    const normalized = normalize(name);
    const index = normalizedHeaders.indexOf(normalized);
    if (index < 0 || normalizedHeaders.lastIndexOf(normalized) !== index) {
      throw new Error('Encabezado de inventario ausente o duplicado: ' + name);
    }
    return [name, index];
  }));

  const vehicles = [];
  for (const row of rows) {
    const read = name => String(row[columns.get(name)] ?? '').trim();
    if (normalize(read('Publicar IA')) !== 'SI') continue;
    const commercial = normalize(read('Estado Comercial'));
    const declared = normalize(read('Disponibilidad declarada SOAC'));
    const available = commercial === 'DISPONIBLE' && declared === 'DISPONIBLE REGISTRADO';
    const pending = commercial === normalize('PUBLICACIÓN AUTORIZADA · DISPONIBILIDAD POR CONFIRMAR') && declared === 'SIN ESTADO CONFIRMADO';
    if (!available && !(includeAuthorized && pending)) continue;

    const marca = read('Marca');
    const modelo = read('Modelo');
    const anio = read('Año');
    if (!marca || !modelo || !/^\d{4}$/.test(anio)) continue;
    if (normalize(marca) === 'VOLKSWAGEN' && /^GOL(?:\s|$)/.test(normalize(modelo)) && anio === '2013') continue;
    const recordedPrice = Number(read('Precio Venta').replace(/[$,\s]/g, ''));
    const precio = Number.isFinite(recordedPrice) && recordedPrice > 0 ? recordedPrice : null;
    if (precio === null && !includeAuthorized) continue;

    vehicles.push({
      marca, modelo, anio: Number(anio), precio,
      kilometraje: read('Kilometraje'),
      transmision: read('Transmisión'),
      combustible: read('Combustible'),
      color: read('Color'),
      ...(includeAuthorized ? {
        disponibilidad: available ? 'disponible' : 'por_confirmar',
        enganchePorcentaje: precio === null ? null : Number(anio) >= 2012 ? 35 : 50
      } : {})
    });
  }
  return vehicles;
}
