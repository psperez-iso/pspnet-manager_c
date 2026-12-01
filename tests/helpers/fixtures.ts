// Datos 100 % ficticios. Rangos y nombres inventados; no proceden de ninguna instalación real.
import type { BackupData } from '../../src/domain/types';
import { emptyData } from '../../src/domain/types';

const T = '2026-01-01T10:00:00.000Z';
const base = (id: string) => ({ id, createdAt: T, updatedAt: T });

export function sampleData(): BackupData {
  const d = emptyData();
  d.installations.push({ ...base('inst-1'), name: 'Parque Ficticio Alfa', kind: 'eolico', custom: {} });
  d.groups.push({ ...base('grp-1'), installationId: 'inst-1', name: 'SET', kind: 'set', collapsed: false, hidden: false });
  d.networks.push(
    { ...base('net-1'), installationId: 'inst-1', name: 'VLAN_A', cidr: '10.250.1.0/28', vlanId: 11, color: '#22c55e', hidden: false },
    { ...base('net-2'), installationId: 'inst-1', name: 'VLAN_B', cidr: '10.251.2.0/24', vlanId: 22, color: '#f59e0b', hidden: false },
  );
  // Dos dispositivos con el MISMO nombre (permitido).
  d.devices.push(
    { ...base('dev-sw1'), installationId: 'inst-1', groupId: 'grp-1', name: 'SWITCH', type: 'SW', hidden: false, custom: {} },
    { ...base('dev-sw2'), installationId: 'inst-1', name: 'SWITCH', type: 'SW', hidden: false, custom: {} },
    { ...base('dev-srv'), installationId: 'inst-1', name: 'Servidor V0', type: 'Server', serial: 'SN-0001', hidden: false, custom: { rack: 'R1' } },
    { ...base('dev-vm'), installationId: 'inst-1', hostDeviceId: 'dev-srv', name: 'Core VM', type: 'VM', hidden: false, custom: {} },
  );
  d.interfaces.push(
    { ...base('if-sw1-1'), deviceId: 'dev-sw1', name: 'Gi0/1', kind: 'fisica', portLabel: 'ETH1', hidden: false, custom: {} },
    { ...base('if-srv-1'), deviceId: 'dev-srv', name: 'eno1', kind: 'fisica', portLabel: 'ETH1', hidden: false, custom: {} },
    { ...base('if-srv-v'), deviceId: 'dev-srv', name: 'vSwitch0', kind: 'virtual', hidden: false, custom: {} },
    { ...base('if-vm-1'), deviceId: 'dev-vm', name: 'vNIC0', kind: 'virtual', hidden: false, custom: {} },
  );
  d.ipAddresses.push(
    { ...base('ip-1'), deviceId: 'dev-sw1', interfaceId: 'if-sw1-1', role: 'local', address: '10.250.1.8', prefix: 28, networkId: 'net-1', hidden: false, custom: {} },
    { ...base('ip-2'), deviceId: 'dev-sw1', role: 'nat_corporativa', address: '10.251.2.100', prefix: 24, destiny: 'EXP', imported: { address: '10.251.2.100', mask: '/24' }, hidden: false, custom: {} },
    { ...base('ip-3'), deviceId: 'dev-vm', interfaceId: 'if-vm-1', role: 'local', address: '10.250.1.3', prefix: 28, networkId: 'net-1', hidden: false, custom: {} },
  );
  d.connections.push(
    { ...base('con-1'), installationId: 'inst-1', a: { kind: 'device', deviceId: 'dev-sw1', interfaceId: 'if-sw1-1', portLabel: 'ETH1' }, b: { kind: 'device', deviceId: 'dev-srv', interfaceId: 'if-srv-1', portLabel: 'ETH1' }, kind: 'fisica', status: 'confirmado', hidden: false },
    { ...base('con-2'), installationId: 'inst-1', a: { kind: 'device', deviceId: 'dev-sw1' }, b: { kind: 'network', networkId: 'net-1' }, kind: 'logica', status: 'sugerido', hidden: false },
  );
  d.diagrams.push({ ...base('dg-1'), installationId: 'inst-1', name: 'Red de parque', isPrimary: true, status: 'en_preparacion', viewport: { x: -12.5, y: 40.25, zoom: 0.8 }, options: {} });
  d.diagramNodes.push(
    { ...base('dn-1'), diagramId: 'dg-1', ref: { kind: 'device', id: 'dev-sw1' }, x: 120.5, y: 80.25, hidden: false },
    { ...base('dn-2'), diagramId: 'dg-1', ref: { kind: 'network', id: 'net-1' }, x: 0, y: 200, width: 600, height: 40, hidden: false },
    { ...base('dn-3'), diagramId: 'dg-1', ref: { kind: 'group', id: 'grp-1' }, x: 10, y: 10, hidden: false },
  );
  d.validationVersions.push({ ...base('val-1'), installationId: 'inst-1', diagramId: 'dg-1', status: 'validado', label: 'v1 validada', snapshotEncoding: 'json', snapshot: '{}' });
  d.changeLog.push(
    { ...base('log-1'), op: 'crear', entityType: 'device', entityId: 'dev-sw1', summary: 'Alta de SWITCH' },
  );
  d.importTemplates.push({ ...base('tpl-1'), name: 'EcoNetFlow v1', version: 1, active: true, legacy: true, definition: { columns: 9 } });
  d.settings.push({ ...base('app'), id: 'app', theme: 'sistema', networkColorRules: [{ cidr: '192.168.0.0/16', color: '#eab308' }], hoverDelayMs: 400, changeLogRetention: { maxEntries: 5000 }, storageThresholds: { warn: 0.7, critical: 0.9 }, dataSchemaVersion: 1 });
  return d;
}
