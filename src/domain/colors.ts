import { cidrContains, parseCidr } from './ipv4';
import type { Network } from './types';

/**
 * Color de una red: el color propio (si lo tiene) prevalece; si no, la regla global cuyo CIDR
 * contiene la red con prefijo MÁS ESPECÍFICO (el más largo).
 */
export function resolveNetworkColor(network: Pick<Network, 'cidr' | 'color'>, rules: { cidr: string; color: string }[]): string | undefined {
  if (network.color) return network.color;
  const inner = parseCidr(network.cidr);
  if (!inner.ok) return undefined;
  let best: { prefix: number; color: string } | undefined;
  for (const r of rules) {
    const outer = parseCidr(r.cidr);
    if (outer.ok && cidrContains(outer.value, inner.value) && (!best || outer.value.prefix > best.prefix)) best = { prefix: outer.value.prefix, color: r.color };
  }
  return best?.color;
}
