import type { LookupAddress } from "node:dns";
import dns from "node:dns/promises";
import http from "node:http";
import type { IncomingMessage } from "node:http";
import https from "node:https";
import { isIP } from "node:net";

/** Default maximum HTTP response size for `safeFetch` (1 MB). */
export const DEFAULT_MAX_RESPONSE_BYTES = 1_000_000;
export const DEFAULT_REQUEST_TIMEOUT_MS = 15_000;
export const DEFAULT_MAX_REDIRECTS = 5;

export type DnsResolver = (hostname: string) => Promise<LookupAddress[]>;

export interface SafeFetchOptions {
  readonly maxBytes?: number;
  readonly timeoutMs?: number;
  readonly maxRedirects?: number;
  readonly resolver?: DnsResolver;
}

export type SafeFetchResult =
  | { readonly ok: true; readonly status: number; readonly statusText: string; readonly text: string }
  | { readonly ok: false; readonly message: string };

/**
 * Parses an IPv6 address (with optional embedded IPv4 and `::` compression)
 * into 8 16-bit hextets. Returns `null` if malformed.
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

function hextetsToIPv4(hi: number, lo: number): string {
  return `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
}

/**
 * Returns `true` when an IP points at loopback, private, link-local, metadata,
 * tunneling, multicast, or reserved ranges (IPv4 & IPv6).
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
      a === 0 || // 0.0.0.0/8 ("this" network)
      a === 10 || // 10.0.0.0/8 (RFC1918)
      (a === 100 && b >= 64 && b <= 127) || // 100.64.0.0/10 (CGNAT)
      a === 127 || // 127.0.0.0/8 (loopback)
      (a === 169 && b === 254) || // 169.254.0.0/16 (link-local / cloud metadata)
      (a === 172 && b >= 16 && b <= 31) || // 172.16.0.0/12 (RFC1918)
      (a === 192 && b === 0 && c === 0) || // 192.0.0.0/24 (IETF protocol)
      (a === 192 && b === 0 && c === 2) || // 192.0.2.0/24 (TEST-NET-1)
      (a === 192 && b === 168) || // 192.168.0.0/16 (RFC1918)
      (a === 198 && (b === 18 || b === 19)) || // 198.18.0.0/15 (benchmarking)
      (a === 198 && b === 51 && c === 100) || // 198.51.100.0/24 (TEST-NET-2)
      (a === 203 && b === 0 && c === 113) || // 203.0.113.0/24 (TEST-NET-3)
      a >= 224 // 224.0.0.0/4 multicast, 240.0.0.0/4 reserved, broadcast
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

    // 64:ff9b::/96 (well-known NAT64)
    if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
      return isPrivateAddress(hextetsToIPv4(h6, h7));
    }

    // 64:ff9b:1::/48 (RFC 8215 local-use NAT64)
    if (h0 === 0x0064 && h1 === 0xff9b && h2 === 0x0001) return true;

    // 2001::/32 (Teredo tunneling — can embed private IPv4 endpoints)
    if (h0 === 0x2001 && h1 === 0x0000) return true;

    // 2002::/16 (6to4 tunneling)
    if (h0 === 0x2002) {
      return isPrivateAddress(hextetsToIPv4(h1, h2));
    }

    // 100::/64 (discard-only)
    if (h0 === 0x0100 && h1 === 0 && h2 === 0 && h3 === 0) return true;

    // 2001:db8::/32 (documentation)
    if (h0 === 0x2001 && h1 === 0x0db8) return true;

    // fc00::/7 (unique local), fe80::/10 (link-local), fec0::/10 (deprecated site-local), ff00::/8 (multicast)
    if ((h0 & 0xfe00) === 0xfc00) return true;
    if ((h0 & 0xffc0) === 0xfe80) return true;
    if ((h0 & 0xffc0) === 0xfec0) return true;
    if ((h0 & 0xff00) === 0xff00) return true;

    return false;
  }

  return false;
}

const defaultResolver: DnsResolver = (hostname: string): Promise<LookupAddress[]> =>
  dns.lookup(hostname, { all: true });

export type UrlValidationResult =
  | { readonly ok: true; readonly addresses: readonly LookupAddress[] }
  | { readonly ok: false; readonly message: string };

/**
 * Validates protocol and resolves all DNS addresses once, rejecting private/reserved targets.
 * Return the validated `addresses` to pin the socket connection and prevent DNS rebinding.
 */
export async function validateSafeUrl(url: URL, resolver: DnsResolver = defaultResolver): Promise<UrlValidationResult> {
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { ok: false, message: "[ Enjin ] Only http/https URLs are allowed." };
  }

  // URL.hostname keeps brackets around IPv6 literals (e.g. "[::1]").
  const host = url.hostname.replace(/^\[|\]$/g, "");
  if (!host) return { ok: false, message: "[ Enjin ] Invalid URL host." };

  const ipVersion = isIP(host);
  if (ipVersion !== 0) {
    if (isPrivateAddress(host)) {
      return { ok: false, message: "[ Enjin ] Access to private networks is blocked." };
    }
    return { ok: true, addresses: [{ address: host, family: ipVersion }] };
  }

  let records: LookupAddress[];
  try {
    records = await resolver(host);
  } catch {
    return { ok: false, message: "[ Enjin ] Failed to resolve host." };
  }

  if (records.length === 0) {
    return { ok: false, message: "[ Enjin ] Failed to resolve host." };
  }

  if (records.some((record) => isPrivateAddress(record.address))) {
    return { ok: false, message: "[ Enjin ] Access to private networks is blocked." };
  }

  return { ok: true, addresses: records };
}

function createPinnedLookup(addresses: readonly LookupAddress[]): http.RequestOptions["lookup"] {
  const first = addresses[0];
  return (_hostname, options, callback) => {
    if (!first) {
      callback(new Error("No validated addresses available."), "", 4);
      return;
    }

    if (typeof options === "object" && options.all) {
      callback(null, [...addresses]);
      return;
    }

    callback(null, first.address, first.family);
  };
}

function requestWithPinnedAddresses(
  url: URL,
  addresses: readonly LookupAddress[],
  timeoutMs: number
): Promise<IncomingMessage> {
  const transport = url.protocol === "https:" ? https : http;

  return new Promise<IncomingMessage>((resolve, reject) => {
    const req = transport.request(
      url,
      {
        method: "GET",
        lookup: createPinnedLookup(addresses),
        timeout: Math.max(1, timeoutMs),
      },
      resolve
    );

    req.once("timeout", () => {
      req.destroy(new Error("Request timed out."));
    });
    req.once("error", reject);
    req.end();
  });
}

function readIncomingMessageLimited(res: IncomingMessage, maxBytes: number): Promise<string | null> {
  const headerLength = res.headers["content-length"];
  if (typeof headerLength === "string") {
    const parsedLength = Number(headerLength);
    if (Number.isFinite(parsedLength) && parsedLength > maxBytes) {
      res.destroy();
      return Promise.resolve(null);
    }
  }

  return new Promise<string | null>((resolve, reject) => {
    const chunks: Buffer[] = [];
    let totalBytes = 0;
    let settled = false;

    const finish = (fn: () => void): void => {
      if (settled) return;
      settled = true;
      fn();
    };

    res.on("data", (chunk: Buffer) => {
      totalBytes += chunk.byteLength;
      if (totalBytes > maxBytes) {
        res.destroy();
        finish(() => resolve(null));
        return;
      }
      chunks.push(chunk);
    });

    res.once("end", () => {
      finish(() => resolve(Buffer.concat(chunks).toString("utf8")));
    });

    res.once("error", (err) => {
      finish(() => reject(err));
    });
  });
}

/**
 * Performs an SSRF-hardened HTTP(S) GET request:
 * - Resolves and validates DNS once per hop, pinning sockets to the validated IP (blocks DNS rebinding).
 * - Manually follows redirects up to `maxRedirects`, validating every hop.
 * - Enforces a single overall timeout deadline across all hops and strict byte streaming limit.
 */
export async function safeFetch(rawUrl: URL, options: SafeFetchOptions = {}): Promise<SafeFetchResult> {
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_RESPONSE_BYTES;
  const timeoutMs = options.timeoutMs ?? DEFAULT_REQUEST_TIMEOUT_MS;
  const maxRedirects = options.maxRedirects ?? DEFAULT_MAX_REDIRECTS;
  const resolver = options.resolver ?? defaultResolver;
  const deadlineAt = Date.now() + timeoutMs;

  let currentUrl = rawUrl;
  let response: IncomingMessage | null = null;

  for (let hop = 0; hop <= maxRedirects; hop++) {
    const validation = await validateSafeUrl(currentUrl, resolver);
    if (!validation.ok) {
      return { ok: false, message: validation.message };
    }

    const remainingMs = deadlineAt - Date.now();
    if (remainingMs <= 0) {
      return { ok: false, message: "[ Enjin ] Request timed out." };
    }

    response = await requestWithPinnedAddresses(currentUrl, validation.addresses, remainingMs);
    const status = response.statusCode ?? 0;

    if (status >= 300 && status < 400) {
      const location = response.headers.location;
      response.resume();

      if (!location) break;
      if (hop === maxRedirects) {
        return { ok: false, message: "[ Enjin ] Too many redirects." };
      }

      currentUrl = new URL(location, currentUrl);
      continue;
    }

    break;
  }

  if (!response) {
    return { ok: false, message: "[ Enjin ] Request failed." };
  }

  const status = response.statusCode ?? 0;
  const statusText = response.statusMessage ?? "";

  if (status < 200 || status >= 300) {
    response.resume();
    return { ok: false, message: `[ Enjin ] HTTP ${status}: ${statusText}` };
  }

  const text = await readIncomingMessageLimited(response, maxBytes);
  if (text === null) {
    return { ok: false, message: "[ Enjin ] Response too large." };
  }

  return { ok: true, status, statusText, text };
}
