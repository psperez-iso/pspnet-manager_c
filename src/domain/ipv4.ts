// Utilidades IPv4/CIDR puras. IPv6 queda fuera del MVP pero se rechaza con mensaje explícito,
// y las direcciones se guardan como cadena para no cerrar el diseño.

export type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };
const ok = <T>(value: T): Parsed<T> => ({ ok: true, value });
const err = (error: string): Parsed<never> => ({ ok: false, error });

/** Sustituye espacios no separables y similares (frecuentes en Excel) y recorta. */
export function cleanInput(s: string): string {
  return s.replace(/[\u00a0\u2007\u202f\u200b\ufeff]/g, ' ').trim();
}

export function parseIPv4(input: string): Parsed<number> {
  const s = cleanInput(input);
  if (s.includes(':')) return err('IPv6 todavía no está soportado.');
  const m = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s);
  if (!m) return err('Formato IPv4 no válido: se esperan 4 números separados por puntos.');
  const parts = m.slice(1, 5);
  let value = 0;
  for (const p of parts) {
    if (p.length > 1 && p.startsWith('0')) return err('No se admiten ceros a la izquierda en una IP (ambiguo).');
    const n = Number(p);
    if (n > 255) return err(`El octeto ${n} supera 255.`);
    value = value * 256 + n;
  }
  return ok(value);
}

export function formatIPv4(n: number): string {
  return [n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.');
}

export function prefixToMask(prefix: number): number {
  return prefix === 0 ? 0 : (0xffffffff << (32 - prefix)) >>> 0;
}
export const prefixToDotted = (prefix: number) => formatIPv4(prefixToMask(prefix));

/** Acepta `/24`, `24` o `255.255.255.0`. Rechaza máscaras no contiguas. */
export function parseMask(input: string): Parsed<number> {
  const s = cleanInput(input);
  if (/^\/?\d{1,2}$/.test(s)) {
    const p = Number(s.replace('/', ''));
    return p <= 32 ? ok(p) : err('El prefijo debe estar entre 0 y 32.');
  }
  const ip = parseIPv4(s);
  if (!ip.ok) return err('Máscara no válida: use /24 o 255.255.255.0.');
  const inv = (~ip.value) >>> 0;
  if ((inv & ((inv + 1) >>> 0)) !== 0) return err('Máscara no contigua.');
  let ones = 0;
  for (let v = ip.value; v !== 0; v = (v << 1) >>> 0) ones++;
  return ok(ones);
}

export interface Cidr { address: number; prefix: number }

export function parseCidr(input: string): Parsed<Cidr> {
  const s = cleanInput(input);
  const [a, p, ...rest] = s.split('/');
  if (a === undefined || p === undefined || rest.length > 0 || !/^\d{1,2}$/.test(p.trim())) return err('CIDR no válido: use dirección/prefijo, p. ej. 10.0.0.0/24.');
  const addr = parseIPv4(a);
  if (!addr.ok) return addr;
  const prefix = Number(p.trim());
  if (prefix > 32) return err('El prefijo debe estar entre 0 y 32.');
  return ok({ address: addr.value, prefix });
}

export const networkAddress = (address: number, prefix: number) => (address & prefixToMask(prefix)) >>> 0;
export const broadcastAddress = (address: number, prefix: number) => (networkAddress(address, prefix) | (~prefixToMask(prefix) >>> 0)) >>> 0;

/** CIDR de una red: debe empezar en la dirección de red (sin bits de host). */
export function parseNetworkCidr(input: string): Parsed<Cidr> {
  const c = parseCidr(input);
  if (!c.ok) return c;
  const net = networkAddress(c.value.address, c.value.prefix);
  if (net !== c.value.address) return err(`El CIDR de una red debe empezar en su dirección de red: ${formatIPv4(net)}/${c.value.prefix}.`);
  return c;
}

/** Rango de hosts utilizables. /31 y /32 usan todas sus direcciones. */
export function hostRange(address: number, prefix: number): { first: number; last: number } {
  const net = networkAddress(address, prefix);
  const bc = broadcastAddress(address, prefix);
  return prefix >= 31 ? { first: net, last: bc } : { first: net + 1, last: bc - 1 };
}

export function inSubnet(ip: number, subnet: Cidr): boolean {
  return networkAddress(ip, subnet.prefix) === networkAddress(subnet.address, subnet.prefix);
}
export const isNetworkOrBroadcast = (ip: number, prefix: number) =>
  prefix <= 30 && (ip === networkAddress(ip, prefix) || ip === broadcastAddress(ip, prefix));

/** ¿`inner` está completamente dentro de `outer`? */
export const cidrContains = (outer: Cidr, inner: Cidr) => outer.prefix <= inner.prefix && inSubnet(inner.address, outer);
