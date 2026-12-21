# SOAC WhatsApp Gateway — criterios de aceptación P0
- Verificar firma HMAC con secreto obligatorio; rechazar firma ausente o inválida.
- Persistir evento e identificador único antes de HTTP 200; reintentos idempotentes.
- Resolver identidad existente antes de crear folio; guardar antes de invocar IA.
- Consultar disponibilidad real y reservar de forma idempotente; exigir ID y relectura de Calendar.
- Mantener envíos desactivados hasta prueba autorizada con número de control.
- Probar reinicio, evento duplicado, caída de Core, conflicto de agenda y firma inválida.
- No desplegar desde esta rama hasta comprobar almacenamiento durable y contratos de Core y Calendar.
