// Modelo de dominio de PSPnet Manager (formato de datos v1).
// Dominio puro: no importa React, Dexie ni APIs de navegador.

export type Id = string;
export type IsoDateTime = string;
export type JsonValue =
  | string
  | number
  | boolean
  | null
  | JsonValue[]
  | { [key: string]: JsonValue };
export type CustomFields = Record<string, JsonValue>;

export interface BaseEntity {
  id: Id; // UUID estable. Nunca se usa el nombre como clave.
  createdAt: IsoDateTime;
  updatedAt: IsoDateTime;
}

export type InstallationKind =
  | 'eolico' | 'fotovoltaica' | 'termosolar' | 'subestacion'
  | 'centro_control' | 'bess' | 'hidroelectrica' | 'otro';

export interface Installation extends BaseEntity {
  name: string;
  kind: InstallationKind;
  location?: string;
  notes?: string;
  custom: CustomFields;
}

export interface Device extends BaseEntity {
  installationId: Id;
  groupId?: Id;
  /** Si existe, el dispositivo es lógico (p. ej. una VM) alojado en otro dispositivo físico. */
  hostDeviceId?: Id;
  vendor?: string;
  name: string; // NO único
  type: string;
  serial?: string;
  location?: string;
  notes?: string;
  hidden: boolean;
  custom: CustomFields;
}

export type InterfaceKind = 'fisica' | 'virtual';

export interface DeviceInterface extends BaseEntity {
  deviceId: Id;
  name: string;
  kind: InterfaceKind;
  portLabel?: string; // ETH1…ETH12, etc.
  notes?: string;
  hidden: boolean;
  custom: CustomFields;
}

export type IpRole = 'local' | 'adicional' | 'nat_corporativa' | 'gestion';

export interface IpAddress extends BaseEntity {
  deviceId: Id; // obligatorio: una IP NAT/corporativa no exige interfaz física
  interfaceId?: Id;
  role: IpRole;
  address: string; // IPv4 en MVP; cadena para no cerrar el diseño a IPv6
  prefix?: number;
  gateway?: string;
  networkId?: Id;
  vlanId?: number;
  destiny?: string; // p. ej. destino de una IP corporativa (EXP, TSO…)
  /** Valores tal como venían del origen importado, sin normalizar. */
  imported?: { address?: string; mask?: string; sourceRef?: string };
  notes?: string;
  hidden: boolean;
  custom: CustomFields;
}

export interface Network extends BaseEntity {
  installationId?: Id; // ausente = red global
  name: string;
  cidr: string;
  vlanId?: number;
  color?: string;
  notes?: string;
  hidden: boolean;
}

export type Endpoint =
  | { kind: 'device'; deviceId: Id; interfaceId?: Id; portLabel?: string }
  | { kind: 'network'; networkId: Id }; // segmento de red: enlace siempre lógico

export type ConnectionKind = 'fisica' | 'logica';
export type ConnectionStatus = 'confirmado' | 'sugerido' | 'pendiente';

export interface Connection extends BaseEntity {
  installationId: Id;
  a: Endpoint;
  b: Endpoint;
  kind: ConnectionKind;
  status: ConnectionStatus;
  label?: string;
  notes?: string;
  hidden: boolean;
}

export type GroupKind = 'armario' | 'set' | 'campo' | 'aerogenerador' | 'placa' | 'otro';

export interface Group extends BaseEntity {
  installationId: Id;
  name: string;
  kind: GroupKind;
  parentId?: Id;
  collapsed: boolean;
  hidden: boolean;
}

export type ValidationStatus =
  | 'en_preparacion' | 'pendiente_revision' | 'en_revision'
  | 'pendiente_validacion' | 'validado' | 'obsoleto';

export interface Diagram extends BaseEntity {
  installationId: Id;
  name: string;
  isPrimary: boolean;
  status: ValidationStatus;
  viewport: { x: number; y: number; zoom: number };
  options: CustomFields;
}

export interface DiagramNodeRef {
  kind: 'device' | 'network' | 'group';
  id: Id;
}

export interface DiagramNode extends BaseEntity {
  diagramId: Id;
  ref: DiagramNodeRef;
  x: number;
  y: number;
  width?: number;
  height?: number;
  hidden: boolean;
}

export interface ValidationVersion extends BaseEntity {
  installationId: Id;
  diagramId?: Id;
  status: ValidationStatus;
  label: string;
  note?: string;
  snapshotEncoding: 'json' | 'gzip-base64';
  snapshot: string;
}

export type ChangeOp = 'crear' | 'editar' | 'eliminar' | 'importar' | 'restaurar' | 'validar';

export interface ChangeLogEntry extends BaseEntity {
  op: ChangeOp;
  entityType: string;
  entityId?: Id;
  summary: string;
}

export interface ImportTemplate extends BaseEntity {
  name: string;
  version: number;
  active: boolean;
  legacy: boolean;
  definition: JsonValue;
}

export interface FieldDefinition extends BaseEntity {
  entityType: 'installation' | 'device' | 'interface' | 'ipAddress';
  key: string;
  label: string;
  valueType: 'texto' | 'numero' | 'booleano' | 'lista';
  options?: string[];
}

export interface ChangeLogRetention {
  maxEntries?: number;
  maxAgeDays?: number;
}

export interface AppSettings extends BaseEntity {
  id: 'app';
  theme: 'claro' | 'oscuro' | 'sistema';
  networkColorRules: { cidr: string; color: string }[];
  hoverDelayMs: number;
  changeLogRetention: ChangeLogRetention;
  storageThresholds: { warn: number; critical: number };
  dataSchemaVersion: number;
}

export interface TableEntityMap {
  installations: Installation;
  devices: Device;
  interfaces: DeviceInterface;
  ipAddresses: IpAddress;
  networks: Network;
  connections: Connection;
  groups: Group;
  diagrams: Diagram;
  diagramNodes: DiagramNode;
  validationVersions: ValidationVersion;
  changeLog: ChangeLogEntry;
  importTemplates: ImportTemplate;
  fieldDefinitions: FieldDefinition;
  settings: AppSettings;
}

export const TABLE_NAMES = [
  'installations', 'devices', 'interfaces', 'ipAddresses', 'networks',
  'connections', 'groups', 'diagrams', 'diagramNodes', 'validationVersions',
  'changeLog', 'importTemplates', 'fieldDefinitions', 'settings',
] as const satisfies readonly (keyof TableEntityMap)[];

export type TableName = (typeof TABLE_NAMES)[number];

export type BackupData = { [T in TableName]: TableEntityMap[T][] };

export function emptyData(): BackupData {
  return {
    installations: [], devices: [], interfaces: [], ipAddresses: [], networks: [],
    connections: [], groups: [], diagrams: [], diagramNodes: [], validationVersions: [],
    changeLog: [], importTemplates: [], fieldDefinitions: [], settings: [],
  };
}
