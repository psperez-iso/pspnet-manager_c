// Repositorios: único punto por el que la UI toca IndexedDB. Cada escritura relevante deja
// una entrada en changeLog dentro de la MISMA transacción.
import type { PspDb } from './db';
import type {
  AppSettings, BackupData, ChangeLogEntry, ChangeOp, Device, Installation, InstallationKind,
} from '../domain/types';
import { TABLE_NAMES } from '../domain/types';
import { selectChangeLogToPrune } from './retention';
import { logChange } from './changeLog';
import { formatIPv4, parseNetworkCidr } from '../domain/ipv4';

const nowIso = () => new Date().toISOString();
const uuid = () => globalThis.crypto.randomUUID();

export const DEFAULT_SETTINGS = (): AppSettings => ({
  id: 'app', createdAt: nowIso(), updatedAt: nowIso(), theme: 'sistema',
  networkColorRules: [
    { cidr: '192.168.0.0/16', color: '#eab308' },
    { cidr: '10.205.0.0/16', color: '#22c55e' },
    { cidr: '10.61.0.0/16', color: '#3b82f6' },
  ],
  hoverDelayMs: 400, changeLogRetention: { maxEntries: 5000 }, storageThresholds: { warn: 0.7, critical: 0.9 }, dataSchemaVersion: 1,
});

export interface DeleteImpact { devices: number; interfaces: number; ipAddresses: number; networks: number; connections: number; groups: number; diagrams: number; validationVersions: number }

export class Repo {
  constructor(readonly db: PspDb) {}

  private log(op: ChangeOp, entityType: string, summary: string, entityId?: string): Promise<unknown> {
    return logChange(this.db, op, entityType, summary, entityId);
  }

  /** Crea los ajustes por defecto si no existen. Nunca sobrescribe. */
  async ensureSettings(): Promise<AppSettings> {
    return this.db.transaction('rw', this.db.settings, async () => {
      const cur = await this.db.settings.get('app');
      if (cur) return cur;
      const s = DEFAULT_SETTINGS();
      await this.db.settings.add(s);
      return s;
    });
  }
  async updateSettings(patch: Partial<Omit<AppSettings, 'id' | 'createdAt'>>): Promise<AppSettings> {
    return this.db.transaction('rw', this.db.settings, async () => {
      const cur = (await this.db.settings.get('app')) ?? DEFAULT_SETTINGS();
      const next = { ...cur, ...patch, id: 'app' as const, updatedAt: nowIso() };
      await this.db.settings.put(next);
      return next;
    });
  }

  listInstallations(): Promise<Installation[]> { return this.db.installations.orderBy('name').toArray(); }

  async createInstallation(input: { name: string; kind: InstallationKind; location?: string }): Promise<Installation> {
    const name = input.name.trim();
    if (!name) throw new Error('El nombre de la instalación es obligatorio.');
    const t = nowIso();
    const inst: Installation = {
      id: uuid(), createdAt: t, updatedAt: t, name, kind: input.kind,
      ...(input.location?.trim() ? { location: input.location.trim() } : {}), custom: {},
    };
    await this.db.transaction('rw', [this.db.installations, this.db.changeLog], async () => {
      await this.db.installations.add(inst);
      await this.log('crear', 'installation', `Alta de instalación «${name}»`, inst.id);
    });
    return inst;
  }

  async deleteImpact(installationId: string): Promise<DeleteImpact> {
    const devs = await this.db.devices.where('installationId').equals(installationId).primaryKeys();
    const count = (t: 'networks' | 'connections' | 'groups' | 'diagrams' | 'validationVersions') =>
      this.db[t].where('installationId').equals(installationId).count();
    return {
      devices: devs.length,
      interfaces: await this.db.interfaces.where('deviceId').anyOf(devs).count(),
      ipAddresses: await this.db.ipAddresses.where('deviceId').anyOf(devs).count(),
      networks: await count('networks'), connections: await count('connections'), groups: await count('groups'),
      diagrams: await count('diagrams'), validationVersions: await count('validationVersions'),
    };
  }

  /** Borrado en cascada, transaccional. La UI debe mostrar `deleteImpact` y pedir confirmación antes. */
  async deleteInstallation(installationId: string): Promise<void> {
    await this.db.transaction('rw', this.db.tables, async () => {
      const inst = await this.db.installations.get(installationId);
      if (!inst) return;
      const devs = await this.db.devices.where('installationId').equals(installationId).primaryKeys();
      const diagramIds = await this.db.diagrams.where('installationId').equals(installationId).primaryKeys();
      await this.db.interfaces.where('deviceId').anyOf(devs).delete();
      await this.db.ipAddresses.where('deviceId').anyOf(devs).delete();
      await this.db.diagramNodes.where('diagramId').anyOf(diagramIds).delete();
      for (const t of ['devices', 'networks', 'connections', 'groups', 'diagrams', 'validationVersions'] as const) {
        await this.db[t].where('installationId').equals(installationId).delete();
      }
      await this.db.installations.delete(installationId);
      await this.log('eliminar', 'installation', `Baja de instalación «${inst.name}» y sus ${devs.length} dispositivo(s)`, installationId);
    });
  }

  listDevices(): Promise<Device[]> { return this.db.devices.toArray(); }

  async counts(): Promise<Record<string, number>> {
    const out: Record<string, number> = {};
    for (const t of TABLE_NAMES) out[t] = await this.db.table(t).count();
    return out;
  }

  async listChangeLog(): Promise<ChangeLogEntry[]> { return this.db.changeLog.orderBy('createdAt').toArray(); }

  async previewPrune(): Promise<string[]> {
    const s = await this.ensureSettings();
    return selectChangeLogToPrune(await this.listChangeLog(), s.changeLogRetention, new Date());
  }
  /** Solo se llama tras exportar/confirmar en la UI: nunca poda silenciosa. */
  async pruneChangeLog(ids: string[]): Promise<void> {
    await this.db.changeLog.bulkDelete(ids);
  }

  /** Reglas globales de color. Se validan antes de guardar. */
  async setColorRules(rules: { cidr: string; color: string }[]): Promise<AppSettings> {
    const seen = new Set<string>();
    const clean = rules.map((r) => {
      const c = parseNetworkCidr(r.cidr);
      if (!c.ok) throw new Error(`Regla «${r.cidr}»: ${c.error}`);
      if (!/^#[0-9a-fA-F]{6}$/.test(r.color)) throw new Error(`Regla «${r.cidr}»: el color debe tener formato #RRGGBB.`);
      const cidr = `${formatIPv4(c.value.address)}/${c.value.prefix}`;
      if (seen.has(cidr)) throw new Error(`La regla ${cidr} está repetida.`);
      seen.add(cidr);
      return { cidr, color: r.color };
    });
    return this.updateSettings({ networkColorRules: clean });
  }

  async noteRestore(summary: string): Promise<void> { await this.log('restaurar', 'backup', summary); }
}

export type { BackupData };
