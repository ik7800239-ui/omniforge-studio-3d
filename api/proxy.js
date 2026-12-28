// Vercel Serverless Function: SSRF-safe public media proxy for CORS-clean preview/download
const dns = require("node:dns").promises;
const net = require("node:net");

function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip === "::1" || ip.startsWith("fe80:") || ip.startsWith("fc") || ip.startsWith("fd")) return true;
  if (ip.startsWith("::ffff:")) ip = ip.slice(7);
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    if (p[0] === 10 || p[0] === 127 || p[0] === 0) return true;
    if (p[0] === 169 && p[1] === 254) return true;
    if (p[0] === 172 && p[1] >= 16 && p[1] <= 31) return true;
    if (p[0] === 192 && p[1] === 168) return true;
  }
  return false;
}

module.exports = async function handler(req, res) {
  res.setHeader("Access-Control-Allow-Origin", "*");
  const raw = String(req.query?.url || "").trim();
  const dl = req.query?.dl === "1";
  if (!raw) return res.status(400).send("url required");

  try {
    const u = new URL(raw);
    if (!["http:", "https:"].includes(u.protocol)) return res.status(400).send("invalid protocol");
    const addrs = await dns.lookup(u.hostname, { all: true });
    if (!addrs.length || addrs.some((a) => isPrivateIp(a.address))) return res.status(403).send("blocked host");

    const up = await fetch(u.href, {
      redirect: "follow",
      headers: { "User-Agent": "OmniForgeStudio/1.0" }
    });
    if (!up.ok) return res.status(up.status).send(`Upstream HTTP ${up.status}`);
    const len = Number(up.headers.get("content-length") || 0);
    if (len > 42 * 1024 * 1024) return res.status(413).send("File exceeds 42MB proxy cap; download directly.");

    const buf = Buffer.from(await up.arrayBuffer());
    if (buf.length > 42 * 1024 * 1024) return res.status(413).send("File exceeds 42MB cap");

    const ct = up.headers.get("content-type") || "application/octet-stream";
    res.setHeader("Content-Type", ct);
    if (dl) {
      const fn = (u.pathname.split("/").pop() || "omniforge-media").replace(/[^a-zA-Z0-9._-]/g, "_");
      res.setHeader("Content-Disposition", `attachment; filename="${fn}"`);
    }
    return res.status(200).send(buf);
  } catch (err) {
    return res.status(500).send(String(err?.message || err));
  }
};
