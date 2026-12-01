# Modelo de datos v1 (formatVersion 1)

Fuente de verdad: IndexedDB. Código: `src/domain/types.ts`. Todas las entidades llevan `id` (UUID estable), `createdAt`, `updatedAt`. Ningún nombre es clave ni único.

| Tabla | Campos clave | Invariantes (comprobadas en `src/domain/references.ts`) |
|---|---|---|
| installations | name, kind, location, custom | — |
| devices | installationId, groupId?, **hostDeviceId?**, vendor, name, type, serial, hidden, custom | grupo de la misma instalación; sin ciclos anfitrión→VM |
| interfaces | deviceId, name, kind (`fisica`/`virtual`), portLabel, hidden | aviso si un dispositivo lógico (VM) tiene interfaz `fisica` |
| ipAddresses | deviceId, interfaceId?, role (`local`/`adicional`/`nat_corporativa`/`gestion`), address, prefix, gateway, networkId?, vlanId?, destiny?, imported{address,mask,sourceRef} | la interfaz pertenece al mismo dispositivo; una IP NAT no exige interfaz |
| networks | installationId? (global si falta), name, cidr, vlanId?, color | — (nodo «segmento de red» del esquema) |
| connections | installationId, a, b (Endpoint), kind, status (`confirmado`/`sugerido`/`pendiente`), label | extremos existentes y de la misma instalación; interfaz del dispositivo indicado; **un extremo de tipo red ⇒ kind lógico**; extremos distintos |
| groups | installationId, name, kind, parentId?, collapsed, hidden | padre de la misma instalación; sin ciclos |
| diagrams | installationId, name, isPrimary, status, viewport{x,y,zoom}, options | instalación existente |
| diagramNodes | diagramId, ref{kind,id}, x, y, width?, height?, hidden | esquema y elemento referenciado existen |
| validationVersions | installationId, diagramId?, status, label, snapshotEncoding, snapshot | instalación/esquema existen |
| changeLog | op, entityType, entityId?, summary | retención configurable; exportable |
| importTemplates | name, version, active, legacy, definition | — |
| fieldDefinitions | entityType, key, label, valueType, options | — |
| settings | id=`app`, theme, networkColorRules, hoverDelayMs, changeLogRetention, storageThresholds, dataSchemaVersion | singleton |

**Endpoint** = `{kind:'device', deviceId, interfaceId?, portLabel?}` | `{kind:'network', networkId}`.

**Índices Dexie previstos (v1):** devices `[installationId]`, `[hostDeviceId]`, `[groupId]`; interfaces `[deviceId]`; ipAddresses `[deviceId]`, `[interfaceId]`, `[address]`, `[networkId]`; connections `[installationId]`; diagramNodes `[diagramId]`, `[diagramId+ref.kind+ref.id]` único; changeLog `[createdAt]`. Ninguno único sobre nombre.

**Borrado:** cascada transaccional con confirmación que muestra el impacto. «Ocultar» (`hidden`) es independiente del borrado.

**Backup JSON:** `{format:'pspnet-manager-backup', formatVersion, appVersion, exportedAt, manifest{counts, checksum SHA-256 de los datos en forma canónica: cada tabla ordenada por `id`, claves ordenadas; no depende del orden de filas}, data{14 tablas}}`. El checksum detecta corrupción, no manipulación deliberada; por eso se validan también estructura y referencias.
