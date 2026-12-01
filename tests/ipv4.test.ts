import { describe, test, expect } from 'vitest';
import {
  broadcastAddress, cidrContains, cleanInput, formatIPv4, hostRange, inSubnet, isNetworkOrBroadcast,
  networkAddress, parseCidr, parseIPv4, parseMask, parseNetworkCidr, prefixToDotted, prefixToMask,
} from '../src/domain/ipv4';
import { resolveNetworkColor } from '../src/domain/colors';

const ip = (s: string) => { const r = parseIPv4(s); if (!r.ok) throw new Error(r.error); return r.value; };

describe('parseIPv4', () => {
  test('válidas y ida y vuelta', () => {
    for (const s of ['0.0.0.0', '10.205.1.8', '192.168.0.1', '255.255.255.255']) expect(formatIPv4(ip(s))).toBe(s);
    expect(ip('10.0.0.1')).toBe(167772161);
  });
  test('espacios normales y no separables alrededor se toleran', () => {
    expect(formatIPv4(ip('\u00a010.61.0.5 '))).toBe('10.61.0.5');
    expect(cleanInput('\u202f /24\u00a0')).toBe('/24');
  });
  test.each(['', '1.2.3', '1.2.3.4.5', '256.1.1.1', '1.2.3.-4', 'a.b.c.d', '1.2.3.04', '01.2.3.4', '1..2.3', '10.0. 0.1'])('rechaza %j', (s) => {
    expect(parseIPv4(s).ok).toBe(false);
  });
  test('IPv6 se rechaza con mensaje explícito', () => {
    const r = parseIPv4('fe80::1');
    expect(!r.ok && r.error).toMatch(/IPv6/);
  });
});

describe('máscaras y prefijos', () => {
  test('formatos mezclados: /24, 24 y 255.255.255.0 son lo mismo', () => {
    for (const s of ['/24', '24', '255.255.255.0', ' \u00a0255.255.255.0']) expect(parseMask(s)).toEqual({ ok: true, value: 24 });
  });
  test('extremos', () => {
    expect(parseMask('0.0.0.0')).toEqual({ ok: true, value: 0 });
    expect(parseMask('255.255.255.255')).toEqual({ ok: true, value: 32 });
    expect(parseMask('/0')).toEqual({ ok: true, value: 0 });
    expect(parseMask('255.255.255.252')).toEqual({ ok: true, value: 30 });
  });
  test.each(['255.0.255.0', '255.255.255.1', '/33', '33', '-1', 'abc', '0.0.0.255'])('rechaza %j', (s) => expect(parseMask(s).ok).toBe(false));
  test('prefijo ↔ máscara decimal para los 33 prefijos', () => {
    for (let p = 0; p <= 32; p++) expect(parseMask(prefixToDotted(p))).toEqual({ ok: true, value: p });
    expect(prefixToDotted(28)).toBe('255.255.255.240');
    expect(prefixToMask(0)).toBe(0);
  });
});

describe('CIDR, red y broadcast', () => {
  test('parseCidr', () => {
    expect(parseCidr('10.250.1.8/28')).toEqual({ ok: true, value: { address: ip('10.250.1.8'), prefix: 28 } });
    for (const s of ['10.0.0.0', '10.0.0.0/', '/24', '10.0.0.0/33', '10.0.0.0/24/1', '10.0.0.0/x']) expect(parseCidr(s).ok).toBe(false);
  });
  test('red y broadcast', () => {
    expect(formatIPv4(networkAddress(ip('10.250.1.8'), 28))).toBe('10.250.1.0');
    expect(formatIPv4(broadcastAddress(ip('10.250.1.8'), 28))).toBe('10.250.1.15');
    expect(formatIPv4(broadcastAddress(ip('192.168.5.5'), 16))).toBe('192.168.255.255');
    expect(formatIPv4(broadcastAddress(ip('1.2.3.4'), 0))).toBe('255.255.255.255');
    expect(broadcastAddress(ip('1.2.3.4'), 32)).toBe(ip('1.2.3.4'));
  });
  test('una red debe empezar en su dirección de red', () => {
    expect(parseNetworkCidr('10.250.1.0/28').ok).toBe(true);
    const bad = parseNetworkCidr('10.250.1.8/28');
    expect(!bad.ok && bad.error).toContain('10.250.1.0/28');
  });
  test('hosts utilizables, /31 y /32', () => {
    const r = hostRange(ip('10.0.0.0'), 24);
    expect([formatIPv4(r.first), formatIPv4(r.last)]).toEqual(['10.0.0.1', '10.0.0.254']);
    const p2p = hostRange(ip('10.0.0.4'), 31);
    expect([formatIPv4(p2p.first), formatIPv4(p2p.last)]).toEqual(['10.0.0.4', '10.0.0.5']);
    const one = hostRange(ip('10.0.0.9'), 32);
    expect(one.first).toBe(one.last);
    expect(isNetworkOrBroadcast(ip('10.0.0.0'), 24)).toBe(true);
    expect(isNetworkOrBroadcast(ip('10.0.0.255'), 24)).toBe(true);
    expect(isNetworkOrBroadcast(ip('10.0.0.4'), 31)).toBe(false);
    expect(isNetworkOrBroadcast(ip('10.0.0.9'), 32)).toBe(false);
  });
  test('pertenencia a subred y contención de CIDR', () => {
    const s = { address: ip('10.250.1.0'), prefix: 28 };
    expect(inSubnet(ip('10.250.1.15'), s)).toBe(true);
    expect(inSubnet(ip('10.250.1.16'), s)).toBe(false);
    expect(inSubnet(ip('8.8.8.8'), { address: 0, prefix: 0 })).toBe(true);
    const outer = { address: ip('10.205.0.0'), prefix: 16 };
    expect(cidrContains(outer, { address: ip('10.205.7.0'), prefix: 24 })).toBe(true);
    expect(cidrContains(outer, { address: ip('10.0.0.0'), prefix: 8 })).toBe(false);
  });
});

describe('color de red', () => {
  const rules = [
    { cidr: '192.168.0.0/16', color: 'amarillo' }, { cidr: '10.205.0.0/16', color: 'verde' },
    { cidr: '10.61.0.0/16', color: 'azul' }, { cidr: '10.205.9.0/24', color: 'rojo' },
  ];
  test('reglas iniciales y coincidencia más específica', () => {
    expect(resolveNetworkColor({ cidr: '192.168.10.0/24' }, rules)).toBe('amarillo');
    expect(resolveNetworkColor({ cidr: '10.205.1.0/24' }, rules)).toBe('verde');
    expect(resolveNetworkColor({ cidr: '10.61.4.0/28' }, rules)).toBe('azul');
    expect(resolveNetworkColor({ cidr: '10.205.9.0/24' }, rules)).toBe('rojo');
    expect(resolveNetworkColor({ cidr: '172.16.0.0/12' }, rules)).toBeUndefined();
  });
  test('el color propio de la red prevalece y un CIDR más amplio que la regla no hereda', () => {
    expect(resolveNetworkColor({ cidr: '10.205.1.0/24', color: '#000' }, rules)).toBe('#000');
    expect(resolveNetworkColor({ cidr: '10.0.0.0/8' }, rules)).toBeUndefined();
  });
});
