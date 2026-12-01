import type {
  BackupData, Connection, Device, DeviceInterface, Endpoint, Group, Id, Network, TableName,
} from './types';
import { TABLE_NAMES } from './types';

export interface Issue {
  severity: 'error' | 'warning';
  code: string;
  table: TableName;
  id: Id;
  message: string;
}

function cyclicIds(parentOf: Map<Id, Id | undefined>): Id[] {
  const bad: Id[] = [];
  for (const start of parentOf.keys()) {
    const seen = new Set<Id>();
    let cur: Id | undefined = start;
    while (cur !== undefined) {
      if (seen.has(cur)) { bad.push(start); break; }
      seen.add(cur);
      cur = parentOf.get(cur);
    }
  }
  return bad;
}

/** Comprueba integridad referencial e invariantes del modelo. No modifica nada. */
export function checkReferences(data: BackupData): Issue[] {
  const issues: Issue[] = [];
  const err = (table: TableName, id: Id, code: string, message: string) =>
    issues.push({ severity: 'error', code, table, id, message });
  const warn = (table: TableName, id: Id, code: string, message: string) =>
    issues.push({ severity: 'warning', code, table, id, message });

  const ids = {} as Record<TableName, Set<Id>>;
  for (const t of TABLE_NAMES) {
    const set = new Set<Id>();
    for (const e of data[t]) {
      if (set.has(e.id)) err(t, e.id, 'DUPLICATE_ID', `ID duplicado en ${t}`);
      set.add(e.id);
    }
    ids[t] = set;
  }
  const byId = <T extends { id: Id }>(rows: T[]) => new Map(rows.map((r) => [r.id, r] as const));
  const devices: Map<Id, Device> = byId(data.devices);
  const interfaces: Map<Id, DeviceInterface> = byId(data.interfaces);
  const networks: Map<Id, Network> = byId(data.networks);
  const groups: Map<Id, Group> = byId(data.groups);

  for (const g of data.groups) {
    if (!ids.installations.has(g.installationId)) err('groups', g.id, 'GROUP_INSTALLATION_MISSING', 'Instalación inexistente');
    if (g.parentId !== undefined) {
      const p = groups.get(g.parentId);
      if (!p) err('groups', g.id, 'GROUP_PARENT_MISSING', 'Grupo padre inexistente');
      else if (p.installationId !== g.installationId) err('groups', g.id, 'GROUP_PARENT_CROSS_INSTALLATION', 'Padre de otra instalación');
    }
  }
  for (const id of cyclicIds(new Map(data.groups.map((g) => [g.id, g.parentId])))) {
    err('groups', id, 'GROUP_CYCLE', 'Ciclo en la jerarquía de grupos');
  }

  for (const d of data.devices) {
    if (!ids.installations.has(d.installationId)) err('devices', d.id, 'DEVICE_INSTALLATION_MISSING', 'Instalación inexistente');
    if (d.groupId !== undefined) {
      const g = groups.get(d.groupId);
      if (!g) err('devices', d.id, 'DEVICE_GROUP_MISSING', 'Grupo inexistente');
      else if (g.installationId !== d.installationId) err('devices', d.id, 'DEVICE_GROUP_CROSS_INSTALLATION', 'Grupo de otra instalación');
    }
    if (d.hostDeviceId !== undefined && !devices.has(d.hostDeviceId)) {
      err('devices', d.id, 'DEVICE_HOST_MISSING', 'Dispositivo anfitrión inexistente');
    }
  }
  for (const id of cyclicIds(new Map(data.devices.map((d) => [d.id, d.hostDeviceId])))) {
    err('devices', id, 'DEVICE_HOST_CYCLE', 'Ciclo en la relación anfitrión/VM');
  }

  for (const i of data.interfaces) {
    const dev = devices.get(i.deviceId);
    if (!dev) err('interfaces', i.id, 'INTERFACE_DEVICE_MISSING', 'Dispositivo inexistente');
    else if (dev.hostDeviceId !== undefined && i.kind === 'fisica') {
      warn('interfaces', i.id, 'VM_PHYSICAL_INTERFACE', 'Interfaz física en un dispositivo lógico (VM)');
    }
  }

  for (const ip of data.ipAddresses) {
    if (!devices.has(ip.deviceId)) err('ipAddresses', ip.id, 'IP_DEVICE_MISSING', 'Dispositivo inexistente');
    if (ip.interfaceId !== undefined) {
      const itf = interfaces.get(ip.interfaceId);
      if (!itf) err('ipAddresses', ip.id, 'IP_INTERFACE_MISSING', 'Interfaz inexistente');
      else if (itf.deviceId !== ip.deviceId) err('ipAddresses', ip.id, 'IP_INTERFACE_DEVICE_MISMATCH', 'La interfaz pertenece a otro dispositivo');
    }
    if (ip.networkId !== undefined && !networks.has(ip.networkId)) err('ipAddresses', ip.id, 'IP_NETWORK_MISSING', 'Red inexistente');
  }

  for (const n of data.networks) {
    if (n.installationId !== undefined && !ids.installations.has(n.installationId)) {
      err('networks', n.id, 'NETWORK_INSTALLATION_MISSING', 'Instalación inexistente');
    }
  }

  const checkEndpoint = (c: Connection, ep: Endpoint) => {
    if (ep.kind === 'network') {
      const n = networks.get(ep.networkId);
      if (!n) err('connections', c.id, 'CONNECTION_NETWORK_MISSING', 'Segmento de red inexistente');
      else if (n.installationId !== undefined && n.installationId !== c.installationId) {
        err('connections', c.id, 'CONNECTION_CROSS_INSTALLATION', 'Segmento de otra instalación');
      }
      return;
    }
    const dev = devices.get(ep.deviceId);
    if (!dev) { err('connections', c.id, 'CONNECTION_DEVICE_MISSING', 'Dispositivo inexistente'); return; }
    if (dev.installationId !== c.installationId) err('connections', c.id, 'CONNECTION_CROSS_INSTALLATION', 'Dispositivo de otra instalación');
    if (ep.interfaceId !== undefined) {
      const itf = interfaces.get(ep.interfaceId);
      if (!itf) err('connections', c.id, 'CONNECTION_INTERFACE_MISSING', 'Interfaz inexistente');
      else if (itf.deviceId !== ep.deviceId) err('connections', c.id, 'CONNECTION_INTERFACE_DEVICE_MISMATCH', 'La interfaz pertenece a otro dispositivo');
    }
  };
  for (const c of data.connections) {
    if (!ids.installations.has(c.installationId)) err('connections', c.id, 'CONNECTION_INSTALLATION_MISSING', 'Instalación inexistente');
    checkEndpoint(c, c.a);
    checkEndpoint(c, c.b);
    if (JSON.stringify(c.a) === JSON.stringify(c.b)) err('connections', c.id, 'CONNECTION_SELF', 'Los dos extremos son el mismo');
    if (c.kind === 'fisica' && (c.a.kind === 'network' || c.b.kind === 'network')) {
      err('connections', c.id, 'PHYSICAL_LINK_TO_NETWORK', 'Un segmento de red solo admite enlaces lógicos');
    }
  }

  for (const dg of data.diagrams) {
    if (!ids.installations.has(dg.installationId)) err('diagrams', dg.id, 'DIAGRAM_INSTALLATION_MISSING', 'Instalación inexistente');
  }
  for (const n of data.diagramNodes) {
    if (!ids.diagrams.has(n.diagramId)) err('diagramNodes', n.id, 'NODE_DIAGRAM_MISSING', 'Esquema inexistente');
    const table: TableName = n.ref.kind === 'device' ? 'devices' : n.ref.kind === 'network' ? 'networks' : 'groups';
    if (!ids[table].has(n.ref.id)) err('diagramNodes', n.id, 'NODE_REF_MISSING', `Elemento referenciado inexistente (${n.ref.kind})`);
  }
  for (const v of data.validationVersions) {
    if (!ids.installations.has(v.installationId)) err('validationVersions', v.id, 'VALIDATION_INSTALLATION_MISSING', 'Instalación inexistente');
    if (v.diagramId !== undefined && !ids.diagrams.has(v.diagramId)) err('validationVersions', v.id, 'VALIDATION_DIAGRAM_MISSING', 'Esquema inexistente');
  }
  return issues;
}
