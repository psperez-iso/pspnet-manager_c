# PSPnet Manager (Fase 1)

App web estática y local-first en español. Los datos viven **solo en IndexedDB del navegador**; no hay backend, APIs ni telemetría. GitHub aloja únicamente el código.

## Qué hay en la Fase 2
Inventario completo: dispositivos (con VMs), interfaces físicas/virtuales, IP (local, adicional, NAT/corporativa, gestión) con validación IPv4/CIDR, redes y VLAN con colores por regla global, campos personalizados, búsqueda y filtros, y avisos de coherencia no bloqueantes. Ver `docs/FASE_2_CRITERIOS_ACEPTACION.md`.

## Qué hay en la Fase 1
Shell de la app (sidebar, dashboard con cifras reales, tema claro/oscuro), base Dexie v1 con 14 tablas, alta/baja de instalaciones con borrado en cascada confirmado, **Administración**: copias de seguridad JSON (exportar / restaurar por reemplazo con copia previa descargada obligatoria), aviso de espacio y persistencia, retención del historial. El resto de secciones indican en qué fase llegarán (sin controles ficticios).

## Pruebas
| Comando | Qué hace |
|---|---|
| `npm run typecheck` | TypeScript estricto |
| `npm test` | Vitest: dominio, Zod, backup/restore, Dexie e inventario sobre fake-indexeddb |
| `npm run test:e2e` | Playwright contra el build de producción |

## Publicar sin instalar nada (solo con el navegador)
1. Cree una cuenta u organización de GitHub **dedicada** a esta app (origen exclusivo, ver `docs/ADR-0002-despliegue-y-origen.md`) y un repositorio público.
2. Suba el contenido de este proyecto desde la web («Add file → Upload files»). Si el arrastre omite la carpeta oculta `.github`, cree el archivo con «Add file → Create new file» escribiendo la ruta `.github/workflows/ci.yml` y pegando su contenido.
3. En *Settings → Pages → Build and deployment → Source*, elija **GitHub Actions**.
4. Cada *push* a `main` ejecuta tipos, pruebas, build y E2E; si todo pasa, publica en `https://<cuenta>.github.io/<repo>/`.
5. Los Excel reales y las copias `PSPnet_Backup_*.json` están en `.gitignore`: **nunca los suba**.

## Recuperación de datos
IndexedDB pertenece al perfil de navegador **y al origen web**. Borrar datos del sitio, cambiar de perfil o de dirección los hace inaccesibles. Descargue copias desde Administración con regularidad y guárdelas en un lugar protegido (contienen información crítica de red y no están cifradas). Para recuperar: Administración → «Restaurar copia».

## Versiones
Dependencias con versión exacta (`.npmrc`: `save-exact`) y `package-lock.json`. Requiere Node ≥ 20 solo para desarrollo/CI; la persona usuaria final solo necesita un navegador.
