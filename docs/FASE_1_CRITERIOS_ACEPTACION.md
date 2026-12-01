# Fase 1 — Base de aplicación: criterios de aceptación

Estado: **Fase 1 completa, pendiente de su aprobación.** 28 pruebas unitarias/integración + 8 E2E en verde (ver resumen de cierre).

| # | Criterio | Estado |
|---|---|---|
| 1 | Vite + React + TS estricto, build estático con base relativa y `HashRouter` | Hecho |
| 2 | Layout con las 7 secciones, dashboard con cifras reales, tema claro/oscuro, español, sin controles sin acción | Hecho |
| 3 | Dexie v1 con 14 tablas e índices; la UI solo usa repositorios | Hecho |
| 4 | Persistencia: crear → recargar → cerrar/abrir navegador (Playwright, contexto persistente) | Hecho |
| 5 | `replaceAll` en UNA transacción; rollback probado con fake-indexeddb | Hecho (rollback solo en fake-indexeddb) |
| 6 | Backup v1 con manifiesto, checksum, nombre `PSPnet_Backup_YYYY-MM-DD_HH-mm.json`, aviso de sensibilidad | Hecho |
| 7 | Restauración por reemplazo: validar → confirmar → copia previa descargada → transacción → verificación | Hecho |
| 8 | JSON manipulado, versión futura, referencias rotas rechazados sin tocar datos | Hecho (unitaria + Dexie + E2E) |
| 9 | Migraciones: cadena de backup explícita; migración Dexie aditiva probada | Parcial: la copia automática previa a una migración Dexie se implementará con la primera migración real (v2) |
| 10 | Aviso de espacio y `storage.persist()` con explicación | Hecho |
| 11 | Retención configurable, exportación del historial, nunca poda silenciosa | Hecho |
| 12 | CSP en `<meta>` y ninguna petición externa | Hecho (build de producción; el servidor de desarrollo no lleva CSP) |
| 13 | Zod por entidad, validación campo a campo del backup | Hecho |
| 14 | Resumen de cierre | Entregado en el chat |
