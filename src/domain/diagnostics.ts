// Comprobaciones de coherencia. SOLO avisos calculados sobre datos registrados: no bloquean el
// guardado y no infieren conectividad física.
import { formatIPv4, inSubnet, isNetworkOrBroadcast, parseCidr, parseIPv4 } from './ipv4';
import type { BackupData, Id, IpAddress, Network } from './types';

export type FindingCode =
  | 'IP_FUERA_DE_RED' | 'IP_ES_RED_O_BROADCAST' | 'PREFIJO_DISTINTO_DE_RED' | 'VLAN_DISTINTA_DE_RED'
  | 'GATEWAY_FUERA_DE_SUBRED' | 'GATEWAY_INVALIDO' | 'GATEWAY_ES_LA_PROPIA_IP' | 'IP_DUPLICADA' | 'INTERFAZ_SIN_IP' | 'IP_SIN_RED_CON_PREFIJO';

export interface Finding {
  code: FindingCode;
  severity: 'aviso';
  deviceId: Id;
  recordType: 'ipAddress' | 'interface';
  recordId: Id;
  message: string;
}

export function checkIp(ip: IpAddress, network: Network | undefined): Omit<Finding, 'recordType' | 'recordId' | 'deviceId' | 'severity'>[] {
  const out: { code: FindingCode; message: string }[] = [];
  const addr = parseIPv4(ip.address);
  if (!addr.ok) return out; // el formato inválido se rechaza al guardar; aquí no hay nada que calcular
  if (network) {
    const net = parseCidr(network.cidr);
    if (net.ok) {
      if (!inSubnet(addr.value, net.value)) out.push({ code: 'IP_FUERA_DE_RED', message: `${ip.address} no pertenece a la red ${network.name} (${network.cidr}).` });
      else if (isNetworkOrBroadcast(addr.value, net.value.prefix)) out.push({ code: 'IP_ES_RED_O_BROADCAST', message: `${ip.address} es la dirección de red o de broadcast de ${network.cidr}.` });
      if (ip.prefix !== undefined && ip.prefix !== net.value.prefix) out.push({ code: 'PREFIJO_DISTINTO_DE_RED', message: `El prefijo /${ip.prefix} difiere del de la red (${network.cidr}).` });
    }
    if (ip.vlanId !== undefined && network.vlanId !== undefined && ip.vlanId !== network.vlanId) {
      out.push({ code: 'VLAN_DISTINTA_DE_RED', message: `La VLAN ${ip.vlanId} difiere de la VLAN ${network.vlanId} de la red ${network.name}.` });
    }
  } else if (ip.prefix === undefined && ip.role !== 'nat_corporativa') {
    out.push({ code: 'IP_SIN_RED_CON_PREFIJO', message: `${ip.address} no tiene red asociada ni prefijo: no se puede comprobar su coherencia.` });
  }
  if (ip.gateway !== undefined && ip.gateway !== '') {
    const gw = parseIPv4(ip.gateway);
    if (!gw.ok) out.push({ code: 'GATEWAY_INVALIDO', message: `Gateway «${ip.gateway}»: ${gw.error}` });
    else {
      if (gw.value === addr.value) out.push({ code: 'GATEWAY_ES_LA_PROPIA_IP', message: 'El gateway coincide con la propia IP.' });
      if (ip.prefix !== undefined) {
        const subnet = { address: addr.value, prefix: ip.prefix };
        if (!inSubnet(gw.value, subnet)) out.push({ code: 'GATEWAY_FUERA_DE_SUBRED', message: `El gateway ${formatIPv4(gw.value)} no está en la subred de ${ip.address}/${ip.prefix}.` });
        else if (isNetworkOrBroadcast(gw.value, ip.prefix)) out.push({ code: 'GATEWAY_FUERA_DE_SUBRED', message: `El gateway ${formatIPv4(gw.value)} es la dirección de red o de broadcast.` });
      }
    }
  }
  return out;
}

/** Analiza todo el inventario. `installationId` limita el análisis a una instalación. */
export function analyze(data: BackupData, installationId?: Id): Finding[] {
  const devices = new Map(data.devices.map((d) => [d.id, d] as const));
  const networks = new Map(data.networks.map((n) => [n.id, n] as const));
  const findings: Finding[] = [];
  const inScope = (deviceId: Id) => { const d = devices.get(deviceId); return d !== undefined && (installationId === undefined || d.installationId === installationId); };

  for (const ip of data.ipAddresses) {
    if (!inScope(ip.deviceId)) continue;
    for (const f of checkIp(ip, ip.networkId ? networks.get(ip.networkId) : undefined)) {
      findings.push({ ...f, severity: 'aviso', deviceId: ip.deviceId, recordType: 'ipAddress', recordId: ip.id });
    }
  }

  // Duplicados: misma dirección, misma instalación y misma red (o ambas sin red). Entre instalaciones distintas es legítimo.
  const groups = new Map<string, IpAddress[]>();
  for (const ip of data.ipAddresses) {
    const dev = devices.get(ip.deviceId);
    if (!dev || !inScope(ip.deviceId)) continue;
    const key = `${dev.installationId}|${ip.networkId ?? '-'}|${ip.address.trim()}`;
    groups.set(key, [...(groups.get(key) ?? []), ip]);
  }
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    for (const ip of list) {
      const others = list.filter((o) => o.id !== ip.id).map((o) => devices.get(o.deviceId)?.name ?? '?');
      findings.push({ code: 'IP_DUPLICADA', severity: 'aviso', deviceId: ip.deviceId, recordType: 'ipAddress', recordId: ip.id, message: `${ip.address} también está registrada en: ${others.join(', ')}.` });
    }
  }

  const ipsByInterface = new Set(data.ipAddresses.map((i) => i.interfaceId).filter((x): x is Id => x !== undefined));
  for (const itf of data.interfaces) {
    if (!inScope(itf.deviceId) || itf.hidden || ipsByInterface.has(itf.id)) continue;
    findings.push({ code: 'INTERFAZ_SIN_IP', severity: 'aviso', deviceId: itf.deviceId, recordType: 'interface', recordId: itf.id, message: `La interfaz ${itf.name}${itf.portLabel ? ` (${itf.portLabel})` : ''} no tiene ninguna IP asociada (puede ser correcto si es solo de capa 2).` });
  }
  return findings;
}
