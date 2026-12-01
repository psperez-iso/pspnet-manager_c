// Esquemas Zod por entidad (formato de datos v1). Estrictos: un campo desconocido se rechaza,
// porque aceptarlo y descartarlo cambiaría los datos respecto al checksum del backup.
import { z } from 'zod';
import type { TableName } from './types';

const id = z.string().min(1);
const iso = z.string().min(1).refine((s) => !Number.isNaN(Date.parse(s)), 'Fecha ISO no válida');
const custom = z.record(z.string(), z.json());
const base = { id, createdAt: iso, updatedAt: iso };
const obj = <T extends z.ZodRawShape>(shape: T) => z.object({ ...base, ...shape }).strict();

const ipPrefix = z.number().int().min(0).max(128);
const vlan = z.number().int().min(0).max(4095);

const endpoint = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('device'), deviceId: id, interfaceId: id.optional(), portLabel: z.string().optional() }).strict(),
  z.object({ kind: z.literal('network'), networkId: id }).strict(),
]);

const validationStatus = z.enum(['en_preparacion', 'pendiente_revision', 'en_revision', 'pendiente_validacion', 'validado', 'obsoleto']);

export const schemas = {
  installations: obj({
    name: z.string().min(1),
    kind: z.enum(['eolico', 'fotovoltaica', 'termosolar', 'subestacion', 'centro_control', 'bess', 'hidroelectrica', 'otro']),
    location: z.string().optional(), notes: z.string().optional(), custom,
  }),
  devices: obj({
    installationId: id, groupId: id.optional(), hostDeviceId: id.optional(), vendor: z.string().optional(),
    name: z.string().min(1), type: z.string(), serial: z.string().optional(), location: z.string().optional(),
    notes: z.string().optional(), hidden: z.boolean(), custom,
  }),
  interfaces: obj({
    deviceId: id, name: z.string(), kind: z.enum(['fisica', 'virtual']), portLabel: z.string().optional(),
    notes: z.string().optional(), hidden: z.boolean(), custom,
  }),
  ipAddresses: obj({
    deviceId: id, interfaceId: id.optional(), role: z.enum(['local', 'adicional', 'nat_corporativa', 'gestion']),
    address: z.string().min(1), prefix: ipPrefix.optional(), gateway: z.string().optional(), networkId: id.optional(),
    vlanId: vlan.optional(), destiny: z.string().optional(),
    imported: z.object({ address: z.string().optional(), mask: z.string().optional(), sourceRef: z.string().optional() }).strict().optional(),
    notes: z.string().optional(), hidden: z.boolean(), custom,
  }),
  networks: obj({
    installationId: id.optional(), name: z.string().min(1), cidr: z.string().min(1), vlanId: vlan.optional(),
    color: z.string().optional(), notes: z.string().optional(), hidden: z.boolean(),
  }),
  connections: obj({
    installationId: id, a: endpoint, b: endpoint, kind: z.enum(['fisica', 'logica']),
    status: z.enum(['confirmado', 'sugerido', 'pendiente']), label: z.string().optional(), notes: z.string().optional(), hidden: z.boolean(),
  }),
  groups: obj({
    installationId: id, name: z.string().min(1), kind: z.enum(['armario', 'set', 'campo', 'aerogenerador', 'placa', 'otro']),
    parentId: id.optional(), collapsed: z.boolean(), hidden: z.boolean(),
  }),
  diagrams: obj({
    installationId: id, name: z.string().min(1), isPrimary: z.boolean(), status: validationStatus,
    viewport: z.object({ x: z.number().finite(), y: z.number().finite(), zoom: z.number().finite().positive() }).strict(), options: custom,
  }),
  diagramNodes: obj({
    diagramId: id, ref: z.object({ kind: z.enum(['device', 'network', 'group']), id }).strict(),
    x: z.number().finite(), y: z.number().finite(), width: z.number().finite().optional(), height: z.number().finite().optional(), hidden: z.boolean(),
  }),
  validationVersions: obj({
    installationId: id, diagramId: id.optional(), status: validationStatus, label: z.string(), note: z.string().optional(),
    snapshotEncoding: z.enum(['json', 'gzip-base64']), snapshot: z.string(),
  }),
  changeLog: obj({
    op: z.enum(['crear', 'editar', 'eliminar', 'importar', 'restaurar', 'validar']),
    entityType: z.string(), entityId: id.optional(), summary: z.string(),
  }),
  importTemplates: obj({ name: z.string().min(1), version: z.number().int().min(1), active: z.boolean(), legacy: z.boolean(), definition: z.json() }),
  fieldDefinitions: obj({
    entityType: z.enum(['installation', 'device', 'interface', 'ipAddress']), key: z.string().min(1), label: z.string(),
    valueType: z.enum(['texto', 'numero', 'booleano', 'lista']), options: z.array(z.string()).optional(),
  }),
  settings: obj({
    theme: z.enum(['claro', 'oscuro', 'sistema']),
    networkColorRules: z.array(z.object({ cidr: z.string(), color: z.string() }).strict()),
    hoverDelayMs: z.number().int().min(0),
    changeLogRetention: z.object({ maxEntries: z.number().int().min(1).optional(), maxAgeDays: z.number().int().min(1).optional() }).strict(),
    storageThresholds: z.object({ warn: z.number().min(0).max(1), critical: z.number().min(0).max(1) }).strict(),
    dataSchemaVersion: z.number().int().min(1),
  }),
} satisfies Record<TableName, z.ZodType>;

export interface SchemaProblem { table: TableName; id: string; path: string; message: string }

/** Valida todas las filas de todas las tablas. Devuelve hasta `limit` problemas. */
export function validateRows(data: Record<string, unknown[]>, limit = 50): SchemaProblem[] {
  const out: SchemaProblem[] = [];
  for (const table of Object.keys(schemas) as TableName[]) {
    for (const row of data[table] ?? []) {
      const r = schemas[table].safeParse(row);
      if (!r.success) {
        for (const iss of r.error.issues) {
          out.push({ table, id: String((row as { id?: unknown }).id ?? '?'), path: iss.path.join('.'), message: iss.message });
          if (out.length >= limit) return out;
        }
      }
    }
  }
  return out;
}

// Comprobación en compilación: lo que valida Zod debe ser asignable al tipo de dominio.
import type { TableEntityMap } from './types';
type _Check = { [T in TableName]: z.infer<(typeof schemas)[T]> extends TableEntityMap[T] ? true : never };
export const _typeCheck: _Check | undefined = undefined;
