# ADR-0002 — Despliegue y origen exclusivo

## Hechos comprobados (docs.github.com, nov-2026)
- GitHub Pages: repos **públicos** con GitHub Free; repos **privados** requieren Pro, Team o Enterprise (de pago).
- Publicar un sitio Pages **de forma privada** (acceso restringido) exige organización con **Enterprise Cloud**.
- `usuario.github.io` está en la Public Suffix List: cada usuario/organización es un origen y un «site» distinto. Pero **todos los repos de una misma cuenta comparten origen** (`usuario.github.io/repoA` y `/repoB`), y por tanto IndexedDB, caché y service workers (el alcance del SW sí se limita por ruta, el almacenamiento no).

## Alternativas
| Opción | Origen exclusivo | Coste / limitación |
|---|---|---|
| A. Cuenta u organización de GitHub **dedicada** solo a esta app (`<cuenta>.github.io/pspnet-manager/`) | Sí, mientras la cuenta no publique otro Pages | Gratis; repo público (solo código); requiere disciplina |
| B. Dominio/subdominio propio apuntado a Pages | Sí | Coste anual del dominio; **no se asume ni se compra**. Verificar el dominio en GitHub contra takeover |
| C. Otro hosting estático con subdominio por proyecto (p. ej. Cloudflare Pages, Netlify) | Sí | Términos y límites a verificar en su momento; es un tercero que sirve el código |
| D. `file://` o servidor local | Inestable / requiere software | Descartado (el requisito es no instalar nada) |

**Recomendación:** A como punto de partida (coste cero, origen exclusivo respecto a otros usuarios y a tus otros proyectos), con B como mejora si más adelante se decide un dominio. Decisión final: tuya.

## Riesgo que ningún origen elimina
Quien controle el repositorio publicado puede subir código que lea IndexedDB. Mitigaciones: 2FA y protección de rama, versiones etiquetadas, service worker que **no se activa solo** (aviso «hay versión nueva», se muestra versión/hash, se recomienda backup antes), CSP restrictiva, revisión de cambios antes de publicar. Una contraseña local no cifra los datos ni protege frente a código malicioso.

## CSP propuesta (meta; verificar en Fase 8)
`default-src 'none'; script-src 'self'; style-src 'self'; style-src-attr 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'none'; worker-src 'self' blob:; manifest-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'`
Límites: una CSP por `<meta>` no admite `frame-ancestors` ni informes, y no impide cambiar `location` hacia otro sitio; es defensa en profundidad, no sustituye a controlar las publicaciones. Si `connect-src 'none'` rompe algo legítimo, se relaja a `'self'` justificándolo.
