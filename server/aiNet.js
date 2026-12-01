import dns from 'dns/promises';
import net from 'net';

// Validación de URLs y direcciones IP para proveedores de IA (mitigación de SSRF y fuga de claves).
// Bloquea siempre metadatos cloud, link-local, multicast, direcciones no especificadas y credenciales
// embebidas en la URL. Las redes privadas/loopback (Ollama local) dependen de AI_ALLOW_PRIVATE_URLS.

const FORBIDDEN_HOSTS = new Set(['metadata.google.internal', 'metadata.goog', 'metadata', 'instance-data']);

const stripBrackets = (host) => (host.startsWith('[') && host.endsWith(']') ? host.slice(1, -1) : host);

// Extrae el origen normalizado (esquema + host + puerto) o null si la URL no es http(s) válida o lleva credenciales
export const urlOrigin = (raw) => {
  try {
    const url = new URL(String(raw ?? '').trim());
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return null;
    if (url.username || url.password) return null;
    return url.origin;
  } catch {
    return null;
  }
};

export const sameOrigin = (a, b) => {
  const oa = urlOrigin(a);
  const ob = urlOrigin(b);
  return Boolean(oa && ob && oa === ob);
};

const parseIpv4 = (ip) => {
  const parts = ip.split('.');
  if (parts.length !== 4) return null;
  let num = 0;
  for (const p of parts) {
    if (!/^\d{1,3}$/.test(p)) return null;
    const n = Number(p);
    if (n > 255) return null;
    num = (num << 8) | n;
  }
  return num >>> 0;
};

const inCidr4 = (ip4, base, maskBits) => {
  const mask = maskBits === 0 ? 0 : (~0 << (32 - maskBits)) >>> 0;
  return (ip4 & mask) === (base & mask);
};

// Convierte una IPv6 en 8 grupos de 16 bits (soporta :: e IPv4 embebida al final)
const parseIpv6Groups = (raw) => {
  const zoneIdx = raw.indexOf('%');
  const ip = (zoneIdx >= 0 ? raw.slice(0, zoneIdx) : raw).toLowerCase();
  const halves = ip.split('::');
  if (halves.length > 2) return null;

  const parseSide = (side) => {
    if (!side) return [];
    const tokens = side.split(':');
    const groups = [];
    for (let i = 0; i < tokens.length; i++) {
      const tok = tokens[i];
      if (tok.includes('.')) {
        if (i !== tokens.length - 1) return null;
        const v4 = parseIpv4(tok);
        if (v4 === null) return null;
        groups.push((v4 >>> 16) & 0xffff, v4 & 0xffff);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(tok)) return null;
        groups.push(parseInt(tok, 16));
      }
    }
    return groups;
  };

  const head = parseSide(halves[0]);
  const tail = halves.length === 2 ? parseSide(halves[1]) : [];
  if (!head || !tail) return null;
  if (halves.length === 1) return head.length === 8 ? head : null;
  const missing = 8 - head.length - tail.length;
  if (missing < 1) return null;
  return [...head, ...Array(missing).fill(0), ...tail];
};

// Extrae la IPv4 subyacente de ::ffff:a.b.c.d o ::ffff:xxxx:yyyy
const mappedIpv4 = (groups) => {
  if (
    groups[0] === 0 &&
    groups[1] === 0 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0xffff
  ) {
    return ((groups[6] << 16) | groups[7]) >>> 0;
  }
  return null;
};

const isForbiddenIpv4 = (ip4) =>
  inCidr4(ip4, 0x00000000, 8) || // 0.0.0.0/8 (red actual / no especificada)
  inCidr4(ip4, 0xa9fe0000, 16) || // 169.254.0.0/16 (link-local y metadatos cloud)
  ip4 === 0x646464c8 || // 100.100.100.200 (metadatos Alibaba Cloud)
  inCidr4(ip4, 0xe0000000, 4) || // 224.0.0.0/4 (multicast)
  inCidr4(ip4, 0xf0000000, 4); // 240.0.0.0/4 (reservado y broadcast)

const isPrivateIpv4 = (ip4) =>
  inCidr4(ip4, 0x7f000000, 8) || // 127.0.0.0/8 (loopback)
  inCidr4(ip4, 0x0a000000, 8) || // 10.0.0.0/8 (RFC 1918)
  inCidr4(ip4, 0xac100000, 12) || // 172.16.0.0/12 (RFC 1918)
  inCidr4(ip4, 0xc0a80000, 16) || // 192.168.0.0/16 (RFC 1918)
  inCidr4(ip4, 0x64400000, 10) || // 100.64.0.0/10 (CGNAT / Tailscale)
  inCidr4(ip4, 0xc0000000, 24) || // 192.0.0.0/24
  inCidr4(ip4, 0xc0000200, 24) || // 192.0.2.0/24
  inCidr4(ip4, 0xc6120000, 15) || // 198.18.0.0/15
  inCidr4(ip4, 0xc6336400, 24) || // 198.51.100.0/24
  inCidr4(ip4, 0xcb007100, 24); // 203.0.113.0/24

const isForbiddenIpv6 = (groups) => {
  const mapped = mappedIpv4(groups);
  if (mapped !== null) return isForbiddenIpv4(mapped);
  const allZero = groups.every((g) => g === 0);
  if (allZero) return true; // ::
  if ((groups[0] & 0xffc0) === 0xfe80) return true; // fe80::/10 (link-local)
  if ((groups[0] & 0xff00) === 0xff00) return true; // ff00::/8 (multicast)
  // fd00:ec2::254 (metadatos IPv6 AWS)
  if (
    groups[0] === 0xfd00 &&
    groups[1] === 0x0ec2 &&
    groups[2] === 0 &&
    groups[3] === 0 &&
    groups[4] === 0 &&
    groups[5] === 0 &&
    groups[6] === 0 &&
    groups[7] === 0x0254
  ) {
    return true;
  }
  return false;
};

const isPrivateIpv6 = (groups) => {
  const mapped = mappedIpv4(groups);
  if (mapped !== null) return isPrivateIpv4(mapped);
  // ::1
  if (groups.slice(0, 7).every((g) => g === 0) && groups[7] === 1) return true;
  // fc00::/7 (ULA)
  if ((groups[0] & 0xfe00) === 0xfc00) return true;
  return false;
};

export const isForbiddenIp = (ip) => {
  const clean = stripBrackets(String(ip ?? '').trim());
  const v4 = parseIpv4(clean);
  if (v4 !== null) return isForbiddenIpv4(v4);
  const v6 = parseIpv6Groups(clean);
  if (v6 !== null) return isForbiddenIpv6(v6);
  return true;
};

export const isPrivateIp = (ip) => {
  const clean = stripBrackets(String(ip ?? '').trim());
  const v4 = parseIpv4(clean);
  if (v4 !== null) return isPrivateIpv4(v4);
  const v6 = parseIpv6Groups(clean);
  if (v6 !== null) return isPrivateIpv6(v6);
  return false;
};

export const isForbiddenHostname = (hostname) => {
  const host = stripBrackets(String(hostname ?? '').trim().toLowerCase()).replace(/\.+$/, '');
  if (!host) return true;
  if (FORBIDDEN_HOSTS.has(host)) return true;
  if (net.isIP(host)) return isForbiddenIp(host);
  return false;
};

// Indica si la URL apunta a red local/privada o usa HTTP sin cifrar (para exigir confirmación)
export const isSensitiveAiUrl = (raw) => {
  try {
    const url = new URL(String(raw ?? '').trim());
    if (url.protocol !== 'https:') return true;
    const host = stripBrackets(url.hostname.toLowerCase()).replace(/\.+$/, '');
    if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
      return true;
    }
    if (net.isIP(host)) return isPrivateIp(host) || isForbiddenIp(host);
    return false;
  } catch {
    return true;
  }
};

// Valida la URL de un proveedor y, opcionalmente, resuelve el DNS comprobando todas las IPs devueltas.
// Devuelve { url, address, family } para fijar la IP en la conexión y evitar DNS rebinding.
export async function validateAiUrl(raw, { allowPrivate = true, resolveDns = false } = {}) {
  const text = String(raw ?? '').trim();
  let url;
  try {
    url = new URL(text);
  } catch {
    throw new Error('URL no válida');
  }
  if ((url.protocol !== 'http:' && url.protocol !== 'https:') || text.length > 500) {
    throw new Error('URL no válida');
  }
  if (url.username || url.password) {
    throw new Error('La URL no puede incluir credenciales');
  }

  const host = stripBrackets(url.hostname.toLowerCase()).replace(/\.+$/, '');
  if (FORBIDDEN_HOSTS.has(host)) {
    throw new Error('Dirección de red no permitida');
  }

  const ipType = net.isIP(host);
  if (ipType) {
    if (isForbiddenIp(host) || (!allowPrivate && isPrivateIp(host))) {
      throw new Error('Dirección de red no permitida');
    }
    return { url, address: host, family: ipType, isPrivate: isPrivateIp(host) };
  }

  if (!resolveDns) {
    if (!allowPrivate && (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local'))) {
      throw new Error('Dirección de red no permitida');
    }
    return { url, address: null, family: 0, isPrivate: false };
  }

  const records = await dns.lookup(host, { all: true, verbatim: true });
  if (!records.length) throw new Error('No se pudo resolver el dominio');

  let anyPrivate = false;
  for (const rec of records) {
    if (isForbiddenIp(rec.address)) {
      throw new Error('Dirección de red no permitida');
    }
    if (isPrivateIp(rec.address)) {
      anyPrivate = true;
      if (!allowPrivate) throw new Error('Dirección de red no permitida');
    }
  }
  return { url, address: records[0].address, family: records[0].family, isPrivate: anyPrivate };
}
