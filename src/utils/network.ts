import { isIP } from "node:net";

/**
 * Parses an IPv6 address (with optional embedded IPv4 and `::` compression)
 * into its 8 16-bit hextets. Returns null if malformed.
 */
function parseIPv6(ip: string): number[] | null {
  const clean = ip.split("%")[0]?.toLowerCase() ?? "";
  const halves = clean.split("::");
  if (halves.length > 2) return null;

  const parseSide = (side: string): number[] | null => {
    if (!side) return [];
    const parts = side.split(":");
    const hextets: number[] = [];

    for (let i = 0; i < parts.length; i++) {
      const part = parts[i] ?? "";
      if (part.includes(".")) {
        if (i !== parts.length - 1 || isIP(part) !== 4) return null;
        const octets = part.split(".").map(Number);
        const [a = 0, b = 0, c = 0, d = 0] = octets;
        hextets.push((a << 8) | b, (c << 8) | d);
      } else {
        if (!/^[0-9a-f]{1,4}$/.test(part)) return null;
        hextets.push(parseInt(part, 16));
      }
    }

    return hextets;
  };

  if (halves.length === 1) {
    const groups = parseSide(halves[0] ?? "");
    return groups && groups.length === 8 ? groups : null;
  }

  const left = parseSide(halves[0] ?? "");
  const right = parseSide(halves[1] ?? "");
  if (!left || !right) return null;

  const missing = 8 - (left.length + right.length);
  if (missing < 1) return null;

  return [...left, ...Array<number>(missing).fill(0), ...right];
}

/** Converts two 16-bit IPv6 hextets into a dotted IPv4 string. */
function hextetsToIPv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

/**
 * True when an IP points at the local machine, private network, or reserved range.
 * Used by `curl` to prevent SSRF attacks (including IPv4-mapped IPv6, CGNAT,
 * link-local metadata endpoints, and non-canonical IPv6 representations).
 */
export function isPrivateAddress(ip: string): boolean {
  const clean = ip.split("%")[0] ?? "";
  const version = isIP(clean);

  if (version === 4) {
    const octets = clean.split(".").map(Number);
    const a = octets[0] ?? -1;
    const b = octets[1] ?? -1;
    const c = octets[2] ?? -1;
    return (
      a === 0 // 0.0.0.0/8 ("this" network)
      || a === 10 // 10.0.0.0/8 (RFC1918)
      || (a === 100 && b >= 64 && b <= 127) // 100.64.0.0/10 (CGNAT)
      || a === 127 // 127.0.0.0/8 (loopback)
      || (a === 169 && b === 254) // 169.254.0.0/16 (link-local / cloud metadata)
      || (a === 172 && b >= 16 && b <= 31) // 172.16.0.0/12 (RFC1918)
      || (a === 192 && b === 0 && c === 0) // 192.0.0.0/24 (IETF protocol)
      || (a === 192 && b === 0 && c === 2) // 192.0.2.0/24 (TEST-NET-1)
      || (a === 192 && b === 168) // 192.168.0.0/16 (RFC1918)
      || (a === 198 && (b === 18 || b === 19)) // 198.18.0.0/15 (benchmarking)
      || (a === 198 && b === 51 && c === 100) // 198.51.100.0/24 (TEST-NET-2)
      || (a === 203 && b === 0 && c === 113) // 203.0.113.0/24 (TEST-NET-3)
      || a >= 224 // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved, 255.255.255.255 broadcast
    );
  }

  if (version === 6) {
    const h = parseIPv6(clean);
    if (!h) return true;

    const [h0 = 0, h1 = 0, h2 = 0, h3 = 0, h4 = 0, h5 = 0, h6 = 0, h7 = 0] = h;

    // :: (unspecified) and ::1 (loopback)
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0 && h6 === 0 && (h7 === 0 || h7 === 1)) {
      return true;
    }

    // ::ffff:0:0/96 (IPv4-mapped) and ::/96 (IPv4-compatible)
    if (h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0 && (h5 === 0xffff || h5 === 0)) {
      return isPrivateAddress(hextetsToIPv4(h6, h7));
    }

    // 64:ff9b::/96 and 64:ff9b:1::/48 (NAT64)
    if (h0 === 0x0064 && h1 === 0xff9b && (h2 === 0 || h2 === 1) && h3 === 0 && h4 === 0 && h5 === 0) {
      return isPrivateAddress(hextetsToIPv4(h6, h7));
    }

    // 2002::/16 (6to4 tunneling)
    if (h0 === 0x2002) {
      return isPrivateAddress(hextetsToIPv4(h1, h2));
    }

    // 100::/64 (discard-only)
    if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true;

    // 2001:db8::/32 (documentation)
    if (h0 === 0x2001 && h1 === 0x0db8) return true;

    // fc00::/7 (unique local), fe80::/10 (link-local), ff00::/8 (multicast)
    if ((h0 & 0xfe00) === 0xfc00) return true;
    if ((h0 & 0xffc0) === 0xfe80) return true;
    if ((h0 & 0xff00) === 0xff00) return true;

    return false;
  }

  return false;
}
