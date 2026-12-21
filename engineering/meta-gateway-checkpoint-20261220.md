# Punto de recuperación SOAC / Meta — 20 diciembre 2026
## Evidencia disponible
- Repositorio esaupaez82-cloud/soac-web; rama fix/meta-gateway-20261220.
- Render: 23 servicios registrados; Gateway srv-dau8ginavr4c7384scm0, BDC srv-dauvc40jo6nc73epkus0, agentes srv-dauu8sojo6nc73el1ong. Despliegues reportados live, no equivalen a prueba funcional.
- Gateway: logs del 19 diciembre muestran PASSIVE; variables directas CALENDAR_BRIDGE_URL, SOAC_CORE_URL, WHATSAPP_SEND_ENABLED, WHATSAPP_VERIFY_TOKEN. No se acreditaron credenciales API ni firma obligatoria.
- Hoja oficial: https://docs.google.com/spreadsheets/d/1X-qOPULagTNcsT0rdA8Lp6Whm0qfcnvZ6sfmIv-zwLI/edit ; estructura BDC/WhatsApp/citas localizada. No se acreditó persistencia extremo a extremo.
- Criterios P0: engineering/meta-gateway-acceptance.md, commit 1eb41860ddee396ed520da5a5d10126c687dbc29.
## Pendientes exclusivos de cierre
1. Implementar autenticación obligatoria y almacenamiento durable idempotente antes de confirmar recepción.
2. Resolver identidad y folio existente; guardar prospecto antes de IA; verificar aparición en BDC.
3. Consultar disponibilidad real, reservar sin duplicar y verificar ID de Calendar.
4. Recuperar conexión Meta One existente; comprobar permisos y recepción con número de control.
5. Ejecutar pruebas aisladas de reinicio, duplicados, fallos, recuperación y citas; desplegar únicamente tras aceptación y verificar producción.
6. Documentar evidencia final y certificar únicamente si todas las pruebas pasan.
## Restricciones
Sin gastos nuevos, sin mezclar proyectos, sin envíos automáticos no autorizados. No repetir auditorías ya realizadas salvo revalidación necesaria. No hay parches funcionales ni certificación acreditados. Producción permanece sin cambios por esta intervención.
