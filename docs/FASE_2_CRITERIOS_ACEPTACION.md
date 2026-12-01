# Fase 2 — Inventario, interfaces, IP/CIDR, redes y VLAN

Estado: **completa, pendiente de aprobación.** Decisiones aprobadas: (1) al borrar un servidor con VMs se pregunta siempre (desvincular o cascada); (2) IP duplicadas permitidas con aviso; (3) la red de una IP solo se sugiere y la persona usuaria confirma.

| # | Criterio | Estado | Dónde se prueba |
|---|---|---|---|
| 1 | Validación IPv4/CIDR/máscara (formatos mezclados, NBSP, /31, /32, máscaras no contiguas, IPv6 rechazado con mensaje) | Hecho | `tests/ipv4.test.ts` |
| 2 | CRUD de dispositivos, interfaces, IP, redes en la UI, vía repositorio, con historial en la misma transacción | Hecho | `tests/inventory.test.ts`, `e2e/inventario.spec.ts` |
| 3 | Nombres repetidos conviven (ID interno) | Hecho | unitaria + E2E |
| 4 | VM vinculada a su servidor; ciclos rechazados; borrado de servidor pregunta siempre (desvincular / cascada) | Hecho | unitaria + E2E |
| 5 | IP NAT/corporativa sin interfaz; varias IP por interfaz | Hecho | unitaria + E2E |
| 6 | Avisos no bloqueantes: fuera de red, red/broadcast, prefijo y VLAN distintos, gateway incoherente, duplicadas (misma instalación y red), interfaz sin IP | Hecho | `tests/diagnostics.test.ts`, E2E |
| 7 | Ocultar no borra; filtro «Mostrar ocultos» | Hecho | E2E |
| 8 | Sugerencia de red (prefijo más específico; empate = ambigua; nunca se asocia sola) | Hecho | unitaria + E2E |
| 9 | Colores: reglas globales editables, coincidencia más específica, color propio prevalece | Hecho | `tests/ipv4.test.ts`, E2E |
| 10 | Campos personalizados (definiciones + valores en `custom`; borrar definición conserva valores) | Hecho | unitaria + E2E |
| 11 | Backup: todo lo creado supera Zod, se exporta y se restaura idéntico | Hecho | unitaria + E2E |
| 12 | Sin cambios de esquema Dexie (sigue v1), sin migración | Hecho | — |
| 13 | Rendimiento del análisis con 1000 dispositivos / 3000 IP | Hecho | `tests/diagnostics.test.ts` |

Fuera de alcance (fases posteriores): importación Excel (Fase 3), editor de esquemas y enlaces (Fase 4), asistente (Fase 6), grupos/armarios en UI.
