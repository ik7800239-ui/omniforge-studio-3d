// Vercel Serverless Function: SSRF-safe public webpage/media URL metadata & direct asset extractor
const dns = require("node:dns").promises;
const net = require("node:net");

function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip === "::1" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (net.isIPv4(ip)) {
    const parts = ip.split(".").map(Number);
    if (parts[0] === 10 || parts[0] === 127 || parts[0] === 0) return true;
    if (parts[0] === 169 && parts[1] === 254) return true;
    if (parts[0] === 172 && parts[1] >= 16 && parts[1] <= 31) return true;
    if (parts[0] === 192 && parts[1] === 168) return true;
    if (parts[0] === 100 && parts[1] >= 64 && parts[1] <= 127) return true;
  }
  return false;
}

async function assertSafePublicUrl(rawUrl) {
  const u = new URL(rawUrl);
  if (!["http:", "https:"].includes(u.protocol)) throw new Error("Only HTTP/HTTPS URLs are supported.");
  const host = u.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Private/local hostnames are blocked.");
  }
  if (net.isIP(host) && isPrivateIp(host)) throw new Error("Private IP targets are blocked.");
  const addrs = await dns.lookup(host, { all: true });
  if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) {
    throw new Error("Host resolves to restricted IP.");
  }
  return u;
}

function absUrl(rel, base) {
  try {
    return new URL(rel, base).href;
  } catch {
    return "";
  }
}

function guessKind(url, mime) {
  const m = String(mime || "").toLowerCase();
  const u = String(url || "").toLowerCase();
  if (m.startsWith("video/") || /\.(mp4|webm|mov|m4v|ogv)(\?|$)/.test(u)) return "video";
  if (m.startsWith("audio/") || /\.(mp3|wav|ogg|aac|flac|m4a|opus)(\?|$)/.test(u)) return "audio";
  if (m.startsWith("image/") || /\.(png|jpe?g|webp|gif|svg|bmp|ico)(\?|$)/.test(u)) return "image";
  if (/\.pdf|\.zip|\.csv|\.json|\.txt/.test(u) || m.includes("pdf") || m.includes("zip")) return "file";
  return "file";
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  res.setHeader("Cache-Control", "no-store");
  const raw = String(req.query?.url || "").trim();
  if (!raw) return res.status(400).json({ ok: false, error: "url parameter required" });

  try {
    const safeUrl = await assertSafePublicUrl(raw);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 12000);
    const upstream = await fetch(safeUrl.href, {
      method: "GET",
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent": "OmniForgeStudio/1.0 (+https://omniforge-studio.vercel.app)",
        "Accept": "text/html,application/xhtml+xml,application/json,video/*,audio/*,image/*,*/*;q=0.8"
      }
    });
    clearTimeout(timer);

    const ct = upstream.headers.get("content-type") || "application/octet-stream";
    const cl = Number(upstream.headers.get("content-length") || 0);
    const finalUrl = upstream.url || safeUrl.href;

    if (!ct.toLowerCase().includes("text/html") && !ct.toLowerCase().includes("application/xhtml")) {
      return res.status(200).json({
        ok: true,
        source_url: finalUrl,
        page_title: decodeURIComponent(finalUrl.split("/").pop()?.split("?")[0] || "Direct Media"),
        items: [{
          url: finalUrl,
          kind: guessKind(finalUrl, ct),
          mime: ct.split(";")[0].trim(),
          size: cl,
          label: decodeURIComponent(finalUrl.split("/").pop()?.split("?")[0] || "Direct Asset")
        }]
      });
    }

    const buf = await upstream.arrayBuffer();
    const html = new TextDecoder("utf-8").decode(buf.slice(0, 600000));
    const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const pageTitle = titleMatch ? titleMatch[1].replace(/\s+/g, " ").trim() : safeUrl.hostname;

    const found = new Map();
    const add = (candidateUrl, kindHint, label) => {
      const full = absUrl(candidateUrl, finalUrl);
      if (!full || !/^https?:\/\//i.test(full) || found.has(full)) return;
      const k = kindHint || guessKind(full, "");
      found.set(full, {
        url: full,
        kind: k,
        mime: "",
        size: 0,
        label: label || decodeURIComponent(full.split("/").pop()?.split("?")[0] || k)
      });
    };

    const metaRe = /<meta[^>]+(?:property|name)=["'](og:video(?::url)?|og:audio(?::url)?|og:image(?::url)?)["'][^>]+content=["']([^"']+)["']/gi;
    for (const m of html.matchAll(metaRe)) {
      const prop = m[1].toLowerCase();
      add(m[2], prop.includes("video") ? "video" : prop.includes("audio") ? "audio" : "image", prop);
    }

    for (const m of html.matchAll(/<(?:video|audio|source)[^>]+src=["']([^"']+)["']/gi)) {
      const tag = m[0].toLowerCase();
      add(m[1], tag.startsWith("<audio") ? "audio" : guessKind(m[1], ""), "Embedded Media");
    }

    for (const m of html.matchAll(/<img[^>]+src=["']([^"']+)["'][^>]*>/gi)) {
      if (!m[1].startsWith("data:")) add(m[1], "image", "Page Image");
    }

    for (const m of html.matchAll(/<a[^>]+href=["']([^"']+\.(?:mp4|webm|mov|mp3|wav|ogg|m4a|flac|png|jpe?g|webp|pdf|zip|json|csv)(?:\?[^"']*)?)["']/gi)) {
      add(m[1], guessKind(m[1], ""), "Linked File");
    }

    return res.status(200).json({
      ok: true,
      source_url: finalUrl,
      page_title: pageTitle,
      items: Array.from(found.values()).slice(0, 60)
    });
  } catch (err) {
    return res.status(200).json({ ok: false, error: String(err?.message || err), items: [] });
  }
};
