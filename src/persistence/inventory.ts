// Repositorio de inventario: dispositivos, interfaces, IP, redes y campos personalizados.
// Todas las escrituras validan, escriben y registran el historial en UNA transacción.
import type { PspDb } from './db';
import { DexieStore } from './dexieStore';
import { logChange } from './changeLog';
import { formatIPv4, parseIPv4, parseMask, parseNetworkCidr } from '../domain/ipv4';
import type {
  BackupData, CustomFields, Device, DeviceInterface, FieldDefinition, Id, InterfaceKind, IpAddress, IpRole, Network,
} from '../domain/types';

const nowIso = () => new Date().toISOString();
const uuid = () => globalThis.crypto.randomUUID();
const opt = (s: string | undefined) => { const t = s?.trim(); return t ? t : undefined; };

export class ValidationError extends Error {
  constructor(public field: string, message: string) { super(message); this.name = 'ValidationError'; }
}
/** La operación necesita una decisión explícita de la persona usuaria (la interfaz debe preguntar). */
export class NeedsDecisionError extends Error {
  constructor(public code: 'HAS_VMS' | 'HAS_IPS', message: string) { super(message); this.name = 'NeedsDecisionError'; }
}
export class InUseError extends Error {
  constructor(message: string) { super(message); this.name = 'InUseError'; }
}

export interface DeviceInput {
  installationId: Id; name: string; type: string; vendor?: string; serial?: string; location?: string; notes?: string;
  hostDeviceId?: Id; groupId?: Id; hidden?: boolean; custom?: CustomFields;
}
export interface InterfaceInput { deviceId: Id; name: string; kind: InterfaceKind; portLabel?: string; notes?: string; hidden?: boolean; custom?: CustomFields }
export interface IpInput {
  deviceId: Id; interfaceId?: Id; role: IpRole; address: string; /** `/24`, `24` o `255.255.255.0` */ mask?: string; gateway?: string;
  networkId?: Id; vlanId?: number; destiny?: string; notes?: string; hidden?: boolean; custom?: CustomFields;
}
export interface NetworkInput { installationId?: Id; name: string; cidr: string; vlanId?: number; color?: string; notes?: string; hidden?: boolean }

export interface DeviceImpact {
  directVms: Device[]; allVms: Device[];
  own: { interfaces: number; ipAddresses: number; connections: number; diagramNodes: number };
  cascade: { devices: number; interfaces: number; ipAddresses: number; connections: number; diagramNodes: number };
}

export class Inventory {
  constructor(private readonly db: PspDb) {}

  snapshot(): Promise<BackupData> { return new DexieStore(this.db).readAll(); }
  private log(op: Parameters<typeof logChange>[1], type: string, summary: string, id?: string) { return logChange(this.db, op, type, summary, id); }
  private tx<T>(fn: () => Promise<T>): Promise<T> { return this.db.transaction('rw', this.db.tables, fn); }

  // ───────── Dispositivos ─────────
  private async checkDevice(input: DeviceInput, selfId?: Id): Promise<void> {
    if (!input.name.trim()) throw new ValidationError('name', 'El nombre del dispositivo es obligatorio.');
    if (!input.type.trim()) throw new ValidationError('type', 'El tipo de dispositivo es obligatorio.');
    if (!(await this.db.installations.get(input.installationId))) throw new ValidationError('installationId', 'La instalación no existe.');
    if (input.hostDeviceId !== undefined) {
      const host = await this.db.devices.get(input.hostDeviceId);
      if (!host) throw new ValidationError('hostDeviceId', 'El dispositivo anfitrión no existe.');
      if (host.installationId !== input.installationId) throw new ValidationError('hostDeviceId', 'El anfitrión debe ser de la misma instalación.');
      for (let cur: Device | undefined = host; cur; cur = cur.hostDeviceId ? await this.db.devices.get(cur.hostDeviceId) : undefined) {
        if (cur.id === selfId) throw new ValidationError('hostDeviceId', 'Un dispositivo no puede alojarse a sí mismo ni a uno de sus propias VMs.');
      }
    }
  }
  private deviceFields(input: DeviceInput) {
    const f: Partial<Device> = {};
    const v = opt(input.vendor), s = opt(input.serial), l = opt(input.location), n = opt(input.notes);
    if (v) f.vendor = v; if (s) f.serial = s; if (l) f.location = l; if (n) f.notes = n;
    if (input.hostDeviceId) f.hostDeviceId = input.hostDeviceId;
    if (input.groupId) f.groupId = input.groupId;
    return f;
  }

  createDevice(input: DeviceInput): Promise<Device> {
    return this.tx(async () => {
      await this.checkDevice(input);
      const t = nowIso();
      const d: Device = { id: uuid(), createdAt: t, updatedAt: t, installationId: input.installationId, name: input.name.trim(), type: input.type.trim(), hidden: input.hidden ?? false, custom: input.custom ?? {}, ...this.deviceFields(input) };
      await this.db.devices.add(d);
      await this.log('crear', 'device', `Alta de dispositivo «${d.name}»${d.hostDeviceId ? ' (VM)' : ''}`, d.id);
      return d;
    });
  }

  updateDevice(id: Id, input: Omit<DeviceInput, 'installationId'>): Promise<Device> {
    return this.tx(async () => {
      const cur = await this.db.devices.get(id);
      if (!cur) throw new ValidationError('id', 'El dispositivo no existe.');
      const full = { ...input, installationId: cur.installationId };
      await this.checkDevice(full, id);
      const next: Device = { id, createdAt: cur.createdAt, updatedAt: nowIso(), installationId: cur.installationId, name: input.name.trim(), type: input.type.trim(), hidden: input.hidden ?? cur.hidden, custom: input.custom ?? cur.custom, ...this.deviceFields(full) };
      await this.db.devices.put(next);
      await this.log('editar', 'device', `Edición de dispositivo «${next.name}»`, id);
      return next;
    });
  }

  setDeviceHidden(id: Id, hidden: boolean): Promise<void> {
    return this.tx(async () => {
      const d = await this.db.devices.get(id);
      if (!d) return;
      await this.db.devices.update(id, { hidden, updatedAt: nowIso() });
      await this.log('editar', 'device', `${hidden ? 'Ocultado' : 'Mostrado'} el dispositivo «${d.name}»`, id);
    });
  }

  private async descendants(id: Id): Promise<Device[]> {
    const out: Device[] = [];
    const queue = [id];
    while (queue.length > 0) {
      const cur = queue.shift()!;
      for (const vm of await this.db.devices.where('hostDeviceId').equals(cur).toArray()) { out.push(vm); queue.push(vm.id); }
    }
    return out;
  }
  private async countFor(ids: Id[]) {
    const connections = (await this.db.connections.toArray()).filter((c) => [c.a, c.b].some((e) => e.kind === 'device' && ids.includes(e.deviceId)));
    const nodes = (await this.db.diagramNodes.toArray()).filter((n) => n.ref.kind === 'device' && ids.includes(n.ref.id));
    return {
      interfaces: await this.db.interfaces.where('deviceId').anyOf(ids).count(),
      ipAddresses: await this.db.ipAddresses.where('deviceId').anyOf(ids).count(),
      connections: connections.length, diagramNodes: nodes.length, connectionIds: connections.map((c) => c.id), nodeIds: nodes.map((n) => n.id),
    };
  }

  async deviceDeleteImpact(id: Id): Promise<DeviceImpact> {
    const directVms = await this.db.devices.where('hostDeviceId').equals(id).toArray();
    const allVms = await this.descendants(id);
    const own = await this.countFor([id]);
    const all = await this.countFor([id, ...allVms.map((v) => v.id)]);
    return {
      directVms, allVms,
      own: { interfaces: own.interfaces, ipAddresses: own.ipAddresses, connections: own.connections, diagramNodes: own.diagramNodes },
      cascade: { devices: 1 + allVms.length, interfaces: all.interfaces, ipAddresses: all.ipAddresses, connections: all.connections, diagramNodes: all.diagramNodes },
    };
  }

  /**
   * Borra un dispositivo con sus interfaces, IP, enlaces y nodos de esquema. Si tiene VMs alojadas
   * exige `vmMode` (la interfaz debe preguntar): `desvincular` las deja como dispositivos
   * independientes; `cascada` las borra también (con todo lo suyo).
   */
  deleteDevice(id: Id, vmMode?: 'desvincular' | 'cascada'): Promise<void> {
    return this.tx(async () => {
      const dev = await this.db.devices.get(id);
      if (!dev) return;
      const direct = await this.db.devices.where('hostDeviceId').equals(id).toArray();
      if (direct.length > 0 && vmMode === undefined) throw new NeedsDecisionError('HAS_VMS', `«${dev.name}» aloja ${direct.length} VM(s): indique si desvincularlas o borrarlas en cascada.`);
      let ids = [id];
      if (direct.length > 0 && vmMode === 'desvincular') {
        for (const vm of direct) {
          const { hostDeviceId: _h, ...rest } = vm; void _h;
          await this.db.devices.put({ ...rest, updatedAt: nowIso() });
        }
      } else if (direct.length > 0) {
        ids = [id, ...(await this.descendants(id)).map((v) => v.id)];
      }
      const c = await this.countFor(ids);
      await this.db.connections.bulkDelete(c.connectionIds);
      await this.db.diagramNodes.bulkDelete(c.nodeIds);
      await this.db.interfaces.where('deviceId').anyOf(ids).delete();
      await this.db.ipAddresses.where('deviceId').anyOf(ids).delete();
      await this.db.devices.bulkDelete(ids);
      const extra = direct.length > 0 ? (vmMode === 'cascada' ? ` y ${ids.length - 1} VM(s) en cascada` : `; ${direct.length} VM(s) desvinculada(s)`) : '';
      await this.log('eliminar', 'device', `Baja de dispositivo «${dev.name}»${extra}`, id);
    });
  }

  // ───────── Interfaces ─────────
  createInterface(input: InterfaceInput): Promise<DeviceInterface> {
    return this.tx(async () => {
      if (!input.name.trim()) throw new ValidationError('name', 'El nombre de la interfaz es obligatorio.');
      if (!(await this.db.devices.get(input.deviceId))) throw new ValidationError('deviceId', 'El dispositivo no existe.');
      const t = nowIso();
      const i: DeviceInterface = { id: uuid(), createdAt: t, updatedAt: t, deviceId: input.deviceId, name: input.name.trim(), kind: input.kind, hidden: input.hidden ?? false, custom: input.custom ?? {}, ...(opt(input.portLabel) ? { portLabel: opt(input.portLabel)! } : {}), ...(opt(input.notes) ? { notes: opt(input.notes)! } : {}) };
      await this.db.interfaces.add(i);
      await this.log('crear', 'interface', `Alta de interfaz «${i.name}»`, i.id);
      return i;
    });
  }
  updateInterface(id: Id, input: Omit<InterfaceInput, 'deviceId'>): Promise<DeviceInterface> {
    return this.tx(async () => {
      const cur = await this.db.interfaces.get(id);
      if (!cur) throw new ValidationError('id', 'La interfaz no existe.');
      if (!input.name.trim()) throw new ValidationError('name', 'El nombre de la interfaz es obligatorio.');
      const next: DeviceInterface = { id, createdAt: cur.createdAt, updatedAt: nowIso(), deviceId: cur.deviceId, name: input.name.trim(), kind: input.kind, hidden: input.hidden ?? cur.hidden, custom: input.custom ?? cur.custom, ...(opt(input.portLabel) ? { portLabel: opt(input.portLabel)! } : {}), ...(opt(input.notes) ? { notes: opt(input.notes)! } : {}) };
      await this.db.interfaces.put(next);
      await this.log('editar', 'interface', `Edición de interfaz «${next.name}»`, id);
      return next;
    });
  }
  async interfaceDeleteImpact(id: Id) {
    const ips = await this.db.ipAddresses.where('interfaceId').equals(id).toArray();
    const conns = (await this.db.connections.toArray()).filter((c) => [c.a, c.b].some((e) => e.kind === 'device' && e.interfaceId === id));
    return { ips, connections: conns.length };
  }
  /** Con IP asociadas exige `ipMode`: `desvincular` las conserva en el dispositivo; `borrar` las elimina. */
  deleteInterface(id: Id, ipMode?: 'desvincular' | 'borrar'): Promise<void> {
    return this.tx(async () => {
      const itf = await this.db.interfaces.get(id);
      if (!itf) return;
      const { ips, connections } = await this.interfaceDeleteImpact(id);
      if (connections > 0) throw new InUseError(`La interfaz «${itf.name}» se usa en ${connections} enlace(s); elimine antes esos enlaces.`);
      if (ips.length > 0 && ipMode === undefined) throw new NeedsDecisionError('HAS_IPS', `La interfaz «${itf.name}» tiene ${ips.length} IP asociada(s): indique si desvincularlas o borrarlas.`);
      if (ips.length > 0 && ipMode === 'borrar') await this.db.ipAddresses.bulkDelete(ips.map((i) => i.id));
      if (ips.length > 0 && ipMode === 'desvincular') for (const ip of ips) { const { interfaceId: _i, ...rest } = ip; void _i; await this.db.ipAddresses.put({ ...rest, updatedAt: nowIso() }); }
      await this.db.interfaces.delete(id);
      await this.log('eliminar', 'interface', `Baja de interfaz «${itf.name}»${ips.length ? (ipMode === 'borrar' ? ` y ${ips.length} IP` : `; ${ips.length} IP desvinculada(s)`) : ''}`, id);
    });
  }

  // ───────── Direcciones IP ─────────
  private async buildIp(input: IpInput, base: { id: Id; createdAt: string; hidden: boolean; custom: CustomFields }): Promise<IpAddress> {
    const dev = await this.db.devices.get(input.deviceId);
    if (!dev) throw new ValidationError('deviceId', 'El dispositivo no existe.');
    const a = parseIPv4(input.address);
    if (!a.ok) throw new ValidationError('address', a.error);
    let prefix: number | undefined;
    if (opt(input.mask) !== undefined) {
      const m = parseMask(input.mask!);
      if (!m.ok) throw new ValidationError('mask', m.error);
      prefix = m.value;
    }
    let gateway: string | undefined;
    if (opt(input.gateway) !== undefined) {
      const g = parseIPv4(input.gateway!);
      if (!g.ok) throw new ValidationError('gateway', `Gateway: ${g.error}`);
      gateway = formatIPv4(g.value);
    }
    if (input.interfaceId !== undefined) {
      const itf = await this.db.interfaces.get(input.interfaceId);
      if (!itf) throw new ValidationError('interfaceId', 'La interfaz no existe.');
      if (itf.deviceId !== input.deviceId) throw new ValidationError('interfaceId', 'La interfaz pertenece a otro dispositivo.');
    }
    if (input.networkId !== undefined) {
      const n = await this.db.networks.get(input.networkId);
      if (!n) throw new ValidationError('networkId', 'La red no existe.');
      if (n.installationId !== undefined && n.installationId !== dev.installationId) throw new ValidationError('networkId', 'La red es de otra instalación.');
    }
    if (input.vlanId !== undefined && (!Number.isInteger(input.vlanId) || input.vlanId < 0 || input.vlanId > 4095)) throw new ValidationError('vlanId', 'La VLAN debe estar entre 0 y 4095.');
    const t = nowIso();
    return {
      ...base, updatedAt: t, deviceId: input.deviceId, role: input.role, address: formatIPv4(a.value),
      ...(input.interfaceId ? { interfaceId: input.interfaceId } : {}), ...(prefix !== undefined ? { prefix } : {}), ...(gateway ? { gateway } : {}),
      ...(input.networkId ? { networkId: input.networkId } : {}), ...(input.vlanId !== undefined ? { vlanId: input.vlanId } : {}),
      ...(opt(input.destiny) ? { destiny: opt(input.destiny)! } : {}), ...(opt(input.notes) ? { notes: opt(input.notes)! } : {}),
    };
  }
  createIp(input: IpInput): Promise<IpAddress> {
    return this.tx(async () => {
      const t = nowIso();
      const ip = await this.buildIp(input, { id: uuid(), createdAt: t, hidden: input.hidden ?? false, custom: input.custom ?? {} });
      await this.db.ipAddresses.add(ip);
      await this.log('crear', 'ipAddress', `Alta de IP ${ip.address}${ip.prefix !== undefined ? `/${ip.prefix}` : ''}`, ip.id);
      return ip;
    });
  }
  updateIp(id: Id, input: Omit<IpInput, 'deviceId'>): Promise<IpAddress> {
    return this.tx(async () => {
      const cur = await this.db.ipAddresses.get(id);
      if (!cur) throw new ValidationError('id', 'La IP no existe.');
      const ip = await this.buildIp({ ...input, deviceId: cur.deviceId }, { id, createdAt: cur.createdAt, hidden: input.hidden ?? cur.hidden, custom: input.custom ?? cur.custom });
      await this.db.ipAddresses.put(ip);
      await this.log('editar', 'ipAddress', `Edición de IP ${ip.address}`, id);
      return ip;
    });
  }
  deleteIp(id: Id): Promise<void> {
    return this.tx(async () => {
      const ip = await this.db.ipAddresses.get(id);
      if (!ip) return;
      await this.db.ipAddresses.delete(id);
      await this.log('eliminar', 'ipAddress', `Baja de IP ${ip.address}`, id);
    });
  }

  // ───────── Redes y VLAN ─────────
  private async buildNetwork(input: NetworkInput, base: { id: Id; createdAt: string }): Promise<Network> {
    if (!input.name.trim()) throw new ValidationError('name', 'El nombre de la red es obligatorio.');
    const c = parseNetworkCidr(input.cidr);
    if (!c.ok) throw new ValidationError('cidr', c.error);
    if (input.installationId !== undefined && !(await this.db.installations.get(input.installationId))) throw new ValidationError('installationId', 'La instalación no existe.');
    if (input.vlanId !== undefined && (!Number.isInteger(input.vlanId) || input.vlanId < 0 || input.vlanId > 4095)) throw new ValidationError('vlanId', 'La VLAN debe estar entre 0 y 4095.');
    if (opt(input.color) !== undefined && !/^#[0-9a-fA-F]{6}$/.test(input.color!.trim())) throw new ValidationError('color', 'El color debe tener formato #RRGGBB.');
    return {
      ...base, updatedAt: nowIso(), name: input.name.trim(), cidr: `${formatIPv4(c.value.address)}/${c.value.prefix}`, hidden: input.hidden ?? false,
      ...(input.installationId ? { installationId: input.installationId } : {}), ...(input.vlanId !== undefined ? { vlanId: input.vlanId } : {}),
      ...(opt(input.color) ? { color: input.color!.trim() } : {}), ...(opt(input.notes) ? { notes: opt(input.notes)! } : {}),
    };
  }
  createNetwork(input: NetworkInput): Promise<Network> {
    return this.tx(async () => {
      const n = await this.buildNetwork(input, { id: uuid(), createdAt: nowIso() });
      await this.db.networks.add(n);
      await this.log('crear', 'network', `Alta de red «${n.name}» ${n.cidr}`, n.id);
      return n;
    });
  }
  updateNetwork(id: Id, input: NetworkInput): Promise<Network> {
    return this.tx(async () => {
      const cur = await this.db.networks.get(id);
      if (!cur) throw new ValidationError('id', 'La red no existe.');
      const n = await this.buildNetwork(input, { id, createdAt: cur.createdAt });
      await this.db.networks.put(n);
      await this.log('editar', 'network', `Edición de red «${n.name}»`, id);
      return n;
    });
  }
  async networkDeleteImpact(id: Id) {
    const ips = await this.db.ipAddresses.where('networkId').equals(id).count();
    const connections = (await this.db.connections.toArray()).filter((c) => [c.a, c.b].some((e) => e.kind === 'network' && e.networkId === id)).length;
    const diagramNodes = (await this.db.diagramNodes.toArray()).filter((n) => n.ref.kind === 'network' && n.ref.id === id).length;
    return { ips, connections, diagramNodes };
  }
  /** Con IP asociadas exige `unlinkIps: true` (las IP se conservan sin red). Bloquea si hay enlaces o nodos de esquema. */
  deleteNetwork(id: Id, unlinkIps?: boolean): Promise<void> {
    return this.tx(async () => {
      const n = await this.db.networks.get(id);
      if (!n) return;
      const imp = await this.networkDeleteImpact(id);
      if (imp.connections > 0 || imp.diagramNodes > 0) throw new InUseError(`La red «${n.name}» se usa en ${imp.connections} enlace(s) y ${imp.diagramNodes} nodo(s) de esquema; elimínelos antes.`);
      if (imp.ips > 0 && !unlinkIps) throw new NeedsDecisionError('HAS_IPS', `La red «${n.name}» tiene ${imp.ips} IP asociada(s): confirme desvincularlas.`);
      for (const ip of await this.db.ipAddresses.where('networkId').equals(id).toArray()) { const { networkId: _n, ...rest } = ip; void _n; await this.db.ipAddresses.put({ ...rest, updatedAt: nowIso() }); }
      await this.db.networks.delete(id);
      await this.log('eliminar', 'network', `Baja de red «${n.name}»${imp.ips ? `; ${imp.ips} IP desvinculada(s)` : ''}`, id);
    });
  }

  // ───────── Campos personalizados ─────────
  listFieldDefinitions(): Promise<FieldDefinition[]> { return this.db.fieldDefinitions.toArray(); }
  createFieldDefinition(input: { entityType: FieldDefinition['entityType']; key: string; label: string; valueType: FieldDefinition['valueType']; options?: string[] }): Promise<FieldDefinition> {
    return this.tx(async () => {
      const key = input.key.trim();
      if (!/^[a-z][a-z0-9_]{0,39}$/.test(key)) throw new ValidationError('key', 'La clave debe empezar por letra minúscula y usar solo minúsculas, números y _.');
      if (!input.label.trim()) throw new ValidationError('label', 'La etiqueta es obligatoria.');
      if ((await this.db.fieldDefinitions.toArray()).some((f) => f.entityType === input.entityType && f.key === key)) throw new ValidationError('key', 'Ya existe un campo con esa clave para esa entidad.');
      const t = nowIso();
      const f: FieldDefinition = { id: uuid(), createdAt: t, updatedAt: t, entityType: input.entityType, key, label: input.label.trim(), valueType: input.valueType, ...(input.options?.length ? { options: input.options } : {}) };
      await this.db.fieldDefinitions.add(f);
      await this.log('crear', 'fieldDefinition', `Alta de campo «${f.label}»`, f.id);
      return f;
    });
  }
  /** Borra la definición, NO los valores ya guardados en los registros (siguen en `custom`). */
  deleteFieldDefinition(id: Id): Promise<void> {
    return this.tx(async () => {
      const f = await this.db.fieldDefinitions.get(id);
      if (!f) return;
      await this.db.fieldDefinitions.delete(id);
      await this.log('eliminar', 'fieldDefinition', `Baja de la definición del campo «${f.label}» (los valores guardados se conservan)`, id);
    });
  }
}
