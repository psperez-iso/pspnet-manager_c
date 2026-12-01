import { cidrContains, parseCidr, parseIPv4 } from './ipv4';
import type { Id, Network } from './types';

/**
 * Redes candidatas para una IP: las que la contienen, con el prefijo más específico.
 * Es solo una SUGERENCIA: la persona usuaria debe confirmarla. Si hay empate, se devuelven todas
 * (ambigüedad) y la interfaz no debe elegir por su cuenta.
 */
export function suggestNetworks(address: string, networks: Network[], installationId: Id): Network[] {
  const ip = parseIPv4(address);
  if (!ip.ok) return [];
  const host = { address: ip.value, prefix: 32 };
  let best = -1;
  let found: Network[] = [];
  for (const n of networks) {
    if (n.hidden || (n.installationId !== undefined && n.installationId !== installationId)) continue;
    const c = parseCidr(n.cidr);
    if (!c.ok || !cidrContains(c.value, host)) continue;
    if (c.value.prefix > best) { best = c.value.prefix; found = [n]; } else if (c.value.prefix === best) found.push(n);
  }
  return found;
}
