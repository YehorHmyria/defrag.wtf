/**
 * Request-side and fetch-side protection: the visitor's real IP, response headers, and a guard that
 * keeps the scraper away from private addresses.
 */
import { createHash } from "crypto";
import dns from "dns";
import http from "http";
import https from "https";
import net from "net";

// ---- the visitor's IP ----------------------------------------------------------------------

// https://www.cloudflare.com/ips/ (the ranges change very rarely)
const CLOUDFLARE = blockList([
  "173.245.48.0/20", "103.21.244.0/22", "103.22.200.0/22", "103.31.4.0/22", "141.101.64.0/18", "108.162.192.0/18",
  "190.93.240.0/20", "188.114.96.0/20", "197.234.240.0/22", "198.41.128.0/17", "162.158.0.0/15", "104.16.0.0/13",
  "104.24.0.0/14", "172.64.0.0/13", "131.0.72.0/22",
  "2400:cb00::/32", "2606:4700::/32", "2803:f800::/32", "2405:b500::/32", "2405:8100::/32", "2a06:98c0::/29", "2c0f:f248::/32",
]);

function blockList(ranges) {
  const list = new net.BlockList();
  for (const r of ranges) {
    const [addr, bits] = r.split("/");
    list.addSubnet(addr, Number(bits), net.isIPv6(addr) ? "ipv6" : "ipv4");
  }
  return list;
}

const plain = (ip) => String(ip || "").trim().replace(/^::ffff:(?=\d+\.\d+\.\d+\.\d+$)/i, "");
const inList = (list, ip) => (net.isIP(ip) ? list.check(ip, net.isIPv6(ip) ? "ipv6" : "ipv4") : false);

/**
 * The visitor's IP. The site is visitor -> Cloudflare -> Railway -> app, so req.ip is a Cloudflare
 * address shared by many visitors. CF-Connecting-IP is believed only when the request really came
 * from Cloudflare: on the direct *.up.railway.app address anyone could send that header.
 * Railway may add its own internal hops to X-Forwarded-For, so the peer is the last public address in it.
 * Everything left of that address is whatever the visitor sent, and is never used.
 */
export function clientIp(req) {
  const hops = String(req.headers?.["x-forwarded-for"] || "").split(",").map(plain).filter((ip) => net.isIP(ip));
  const peer = hops.reverse().find((ip) => !isPrivateAddress(ip)) || plain(req.ip);
  const cf = plain(req.headers?.["cf-connecting-ip"]);
  return net.isIP(cf) && inList(CLOUDFLARE, peer) ? cf : peer;
}

/** The kinds of addresses a request passed through, for the log (no addresses): "public > cloudflare > private | cf". */
export function hopShape(req) {
  const kind = (ip) => (!net.isIP(ip) ? "invalid" : inList(CLOUDFLARE, ip) ? "cloudflare" : isPrivateAddress(ip) ? "private" : "public");
  const hops = String(req.headers?.["x-forwarded-for"] || "").split(",").slice(-4).map((x) => kind(plain(x)));
  return `${hops.join(" > ")}${req.headers?.["cf-connecting-ip"] ? " | cf" : ""}`;
}

/** Key for rate limits: one IPv6 customer owns a whole /64, so it counts as one visitor. */
export function clientKey(req) {
  const ip = clientIp(req);
  if (!net.isIPv6(ip)) return ip;
  const [head, tail = ""] = ip.split("::");
  const a = head.split(":").filter(Boolean);
  const b = tail.split(":").filter(Boolean);
  const full = ip.includes("::") ? [...a, ...Array(Math.max(0, 8 - a.length - b.length)).fill("0"), ...b] : a;
  return `${full.slice(0, 4).map((x) => parseInt(x, 16).toString(16)).join(":")}::/64`;
}

/** At most `max` hits per key in `windowMs`; forgets idle keys. hit(key) returns false when over the limit. */
export function createRateLimit({ max, windowMs, now = Date.now, maxKeys = 5000 }) {
  const hits = new Map();
  return {
    hit(key) {
      const t = now();
      if (hits.size > maxKeys) for (const [k, list] of hits) if (t - list[list.length - 1] >= windowMs) hits.delete(k);
      const recent = (hits.get(key) || []).filter((x) => t - x < windowMs);
      if (recent.length >= max) return false;
      hits.set(key, [...recent, t]);
      return true;
    },
    size: () => hits.size,
  };
}

// ---- response headers ----------------------------------------------------------------------

/** CSP hashes of the inline scripts in index.html (JSON-LD is data, not a script, and needs none). */
export function inlineScriptHashes(html) {
  return [...String(html).matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(([, code]) => `'sha256-${createHash("sha256").update(code).digest("base64")}'`);
}

export function contentSecurityPolicy(scriptHashes = []) {
  return [
    "default-src 'self'",
    `script-src ${["'self'", ...scriptHashes].join(" ")}`,
    "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
    "font-src 'self' data: https://fonts.gstatic.com",
    "img-src 'self' data: blob:",
    "connect-src 'self'",
    "worker-src 'self' blob:",
    "object-src 'none'",
    "base-uri 'self'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join("; ");
}

export function securityHeaders(csp) {
  return (req, res, next) => {
    res.set({
      "Content-Security-Policy": csp,
      "Strict-Transport-Security": "max-age=31536000",
      "X-Content-Type-Options": "nosniff",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "strict-origin-when-cross-origin",
      "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
    });
    next();
  };
}

// ---- outgoing requests to URLs that other people submitted ---------------------------------

const PRIVATE = blockList([
  "0.0.0.0/8", "10.0.0.0/8", "100.64.0.0/10", "127.0.0.0/8", "169.254.0.0/16", "172.16.0.0/12", "192.0.0.0/24",
  "192.168.0.0/16", "198.18.0.0/15", "224.0.0.0/4", "240.0.0.0/4",
  "::/128", "::1/128", "64:ff9b::/96", "fc00::/7", "fe80::/10", "ff00::/8",
]);

export function isPrivateAddress(ip) {
  const addr = plain(ip);
  return !net.isIP(addr) || /^::ffff:/i.test(addr) || inList(PRIVATE, addr);
}

/** Throws unless the URL is http(s) and its host is not a literal private address. */
export function assertPublicUrl(url) {
  const u = new URL(url);
  if (!["http:", "https:"].includes(u.protocol)) throw new Error(`Blocked protocol ${u.protocol}`);
  const host = u.hostname.replace(/^\[|\]$/g, "");
  if (net.isIP(host) && isPrivateAddress(host)) throw new Error("Blocked private address");
}

/** dns.lookup that refuses names pointing at private addresses, checked at the moment of connecting. */
export function publicLookup(hostname, options, callback) {
  dns.lookup(hostname, { ...options, all: true }, (err, list) => {
    if (err) return callback(err);
    if (!list.length || list.some((a) => isPrivateAddress(a.address))) return callback(new Error(`Blocked private address for ${hostname}`));
    return options.all ? callback(null, list) : callback(null, list[0].address, list[0].family);
  });
}

/** axios options for fetching a submitted URL; redirects go through the same checks. */
export const publicOnly = {
  proxy: false,
  maxRedirects: 5,
  httpAgent: new http.Agent({ lookup: publicLookup }),
  httpsAgent: new https.Agent({ lookup: publicLookup }),
  beforeRedirect: (options) => assertPublicUrl(options.href),
};
