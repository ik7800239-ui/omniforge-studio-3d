/**
 * encoders.js — 100% Client-Side Binary Format Encoders (Zero Server Needed)
 * Supports: 24-bit BMP, Multi-Entry ICO, PDF 1.4 (Image & Text), CRC32 Store ZIP, WAV PCM, MP3 (LameJS), JSON/CSV/TSV/Markdown
 */
window.OmniEncoders = (function () {
  "use strict";

  // ── 1. CRC32 & Pure-JS ZIP Archive Builder ─────────────────────────────────
  const CRC_TABLE = (() => {
    const t = new Uint32Array(256);
    for (let i = 0; i < 256; i++) {
      let c = i;
      for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
      t[i] = c >>> 0;
    }
    return t;
  })();

  function crc32(bytes) {
    let c = 0xffffffff;
    for (let i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }

  function buildZipBlob(files) {
    // files: Array<{ name: string, data: Uint8Array }>
    const enc = new TextEncoder();
    const localParts = [];
    const centralParts = [];
    let offset = 0;

    for (const f of files) {
      const nameBytes = enc.encode(f.name);
      const data = f.data;
      const crc = crc32(data);

      const lh = new Uint8Array(30 + nameBytes.length);
      const lv = new DataView(lh.buffer);
      lv.setUint32(0, 0x04034b50, true);
      lv.setUint16(4, 20, true);
      lv.setUint16(8, 0, true); // STORE
      lv.setUint32(14, crc, true);
      lv.setUint32(18, data.length, true);
      lv.setUint32(22, data.length, true);
      lv.setUint16(26, nameBytes.length, true);
      lh.set(nameBytes, 30);

      localParts.push(lh, data);

      const cd = new Uint8Array(46 + nameBytes.length);
      const cv = new DataView(cd.buffer);
      cv.setUint32(0, 0x02014b50, true);
      cv.setUint16(4, 20, true);
      cv.setUint16(6, 20, true);
      cv.setUint16(10, 0, true);
      cv.setUint32(16, crc, true);
      cv.setUint32(20, data.length, true);
      cv.setUint32(24, data.length, true);
      cv.setUint16(28, nameBytes.length, true);
      cv.setUint32(42, offset, true);
      cd.set(nameBytes, 46);
      centralParts.push(cd);

      offset += lh.length + data.length;
    }

    const centralSize = centralParts.reduce((a, b) => a + b.length, 0);
    const eocd = new Uint8Array(22);
    const ev = new DataView(eocd.buffer);
    ev.setUint32(0, 0x06054b50, true);
    ev.setUint16(8, files.length, true);
    ev.setUint16(10, files.length, true);
    ev.setUint32(12, centralSize, true);
    ev.setUint32(16, offset, true);

    return new Blob([...localParts, ...centralParts, eocd], { type: "application/zip" });
  }

  // ── 2. Binary 24-bit BMP Encoder ───────────────────────────────────────────
  function canvasToBmpBlob(canvas) {
    const w = canvas.width, h = canvas.height;
    const ctx = canvas.getContext("2d");
    const rgba = ctx.getImageData(0, 0, w, h).data;
    const rowStride = Math.ceil((w * 3) / 4) * 4;
    const imgSize = rowStride * h;
    const buf = new ArrayBuffer(54 + imgSize);
    const dv = new DataView(buf);
    const out = new Uint8Array(buf);

    dv.setUint16(0, 0x424d, false); // "BM"
    dv.setUint32(2, 54 + imgSize, true);
    dv.setUint32(10, 54, true);
    dv.setUint32(14, 40, true);
    dv.setInt32(18, w, true);
    dv.setInt32(22, -h, true); // top-down
    dv.setUint16(26, 1, true);
    dv.setUint16(28, 24, true);
    dv.setUint32(34, imgSize, true);

    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const si = (y * w + x) * 4;
        const di = 54 + y * rowStride + x * 3;
        out[di] = rgba[si + 2];     // B
        out[di + 1] = rgba[si + 1]; // G
        out[di + 2] = rgba[si];     // R
      }
    }
    return new Blob([out], { type: "image/bmp" });
  }

  // ── 3. Binary PNG-Embedded ICO Encoder (64x64 / 128x128) ───────────────────
  async function canvasToIcoBlob(srcCanvas) {
    const size = Math.min(256, Math.max(srcCanvas.width, srcCanvas.height) >= 128 ? 128 : 64);
    const tmp = document.createElement("canvas");
    tmp.width = size;
    tmp.height = size;
    tmp.getContext("2d").drawImage(srcCanvas, 0, 0, size, size);
    const pngBlob = await new Promise((res) => tmp.toBlob(res, "image/png"));
    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());

    const header = new Uint8Array(22);
    const dv = new DataView(header.buffer);
    dv.setUint16(0, 0, true);
    dv.setUint16(2, 1, true); // ICO type
    dv.setUint16(4, 1, true); // 1 image
    header[6] = size >= 256 ? 0 : size;
    header[7] = size >= 256 ? 0 : size;
    header[8] = 0;
    header[9] = 0;
    dv.setUint16(10, 1, true);
    dv.setUint16(12, 32, true);
    dv.setUint32(14, pngBytes.length, true);
    dv.setUint32(18, 22, true);

    return new Blob([header, pngBytes], { type: "image/x-icon" });
  }

  // ── 4. Pure-JS PDF 1.4 Writer (Single/Multi-Image & Text→PDF) ──────────────
  async function canvasToPdfBlob(srcCanvas) {
    const jpgBlob = await new Promise((res) => srcCanvas.toBlob(res, "image/jpeg", 0.92));
    const jpgBytes = new Uint8Array(await jpgBlob.arrayBuffer());
    const w = srcCanvas.width, h = srcCanvas.height;
    const pageW = 595, pageH = Math.max(240, Math.round((595 * h) / Math.max(1, w)));

    const enc = new TextEncoder();
    const chunks = [];
    const offsets = [0];
    let pos = 0;
    const pushStr = (s) => { const b = enc.encode(s); chunks.push(b); pos += b.length; };
    const pushBin = (b) => { chunks.push(b); pos += b.length; };

    pushStr("%PDF-1.4\n%\xFF\xFF\xFF\xFF\n");
    const addObj = (id, bodyFn) => {
      offsets[id] = pos;
      pushStr(`${id} 0 obj\n`);
      bodyFn();
      pushStr("\nendobj\n");
    };

    addObj(1, () => pushStr("<< /Type /Catalog /Pages 2 0 R >>"));
    addObj(2, () => pushStr("<< /Type /Pages /Kids [3 0 R] /Count 1 >>"));
    addObj(3, () => pushStr(`<< /Type /Page /Parent 2 0 R /Resources << /XObject << /Im0 4 0 R >> >> /MediaBox [0 0 ${pageW} ${pageH}] /Contents 5 0 R >>`));
    addObj(4, () => {
      pushStr(`<< /Type /XObject /Subtype /Image /Width ${w} /Height ${h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpgBytes.length} >>\nstream\n`);
      pushBin(jpgBytes);
      pushStr("\nendstream");
    });
    const content = `q ${pageW} 0 0 ${pageH} 0 0 cm /Im0 Do Q`;
    addObj(5, () => pushStr(`<< /Length ${content.length} >>\nstream\n${content}\nendstream`));

    const xrefPos = pos;
    pushStr(`xref\n0 6\n0000000000 65535 f \n`);
    for (let i = 1; i <= 5; i++) pushStr(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
    pushStr(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`);

    return new Blob(chunks, { type: "application/pdf" });
  }

  function textToPdfBlob(text) {
    const cleanLines = String(text || "").replace(/\r/g, "").split("\n").slice(0, 48);
    const escPdf = (s) => s.replace(/[^\x20-\x7e]/g, " ").replace(/([\\()])/g, "\\$1");
    let stream = "BT /F1 11 Tf 42 800 Td 15 TL\n";
    for (const ln of cleanLines) {
      stream += `(${escPdf(ln.slice(0, 88))}) Tj T*\n`;
    }
    stream += "ET";

    const enc = new TextEncoder();
    const parts = [];
    const offs = [0];
    let pos = 0;
    const w = (s) => { const b = enc.encode(s); parts.push(b); pos += b.length; };
    w("%PDF-1.4\n");
    const obj = (id, body) => { offs[id] = pos; w(`${id} 0 obj\n${body}\nendobj\n`); };
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, "<< /Type /Pages /Kids [3 0 R] /Count 1 >>");
    obj(3, "<< /Type /Page /Parent 2 0 R /Resources << /Font << /F1 4 0 R >> >> /MediaBox [0 0 595 842] /Contents 5 0 R >>");
    obj(4, "<< /Type /Font /Subtype /Type1 /BaseFont /Courier >>");
    obj(5, `<< /Length ${stream.length} >>\nstream\n${stream}\nendstream`);
    const xref = pos;
    w("xref\n0 6\n0000000000 65535 f \n");
    for (let i = 1; i <= 5; i++) w(`${String(offs[i]).padStart(10, "0")} 00000 n \n`);
    w(`trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    return new Blob(parts, { type: "application/pdf" });
  }

  // ── 5. Audio WAV PCM-16 & MP3 (LameJS) Encoders ────────────────────────────
  function audioBufferToWavBlob(buf, gain = 1.0) {
    const numCh = Math.min(2, buf.numberOfChannels);
    const rate = buf.sampleRate;
    const len = buf.length;
    const dataBytes = len * numCh * 2;
    const ab = new ArrayBuffer(44 + dataBytes);
    const dv = new DataView(ab);

    const writeStr = (off, s) => { for (let i = 0; i < s.length; i++) dv.setUint8(off + i, s.charCodeAt(i)); };
    writeStr(0, "RIFF");
    dv.setUint32(4, 36 + dataBytes, true);
    writeStr(8, "WAVE");
    writeStr(12, "fmt ");
    dv.setUint32(16, 16, true);
    dv.setUint16(20, 1, true);
    dv.setUint16(22, numCh, true);
    dv.setUint32(24, rate, true);
    dv.setUint32(28, rate * numCh * 2, true);
    dv.setUint16(32, numCh * 2, true);
    dv.setUint16(34, 16, true);
    writeStr(36, "data");
    dv.setUint32(40, dataBytes, true);

    const chs = [];
    for (let c = 0; c < numCh; c++) chs.push(buf.getChannelData(c));
    let off = 44;
    for (let i = 0; i < len; i++) {
      for (let c = 0; c < numCh; c++) {
        const s = Math.max(-1, Math.min(1, chs[c][i] * gain));
        dv.setInt16(off, s < 0 ? s * 0x8000 : s * 0x7fff, true);
        off += 2;
      }
    }
    return new Blob([ab], { type: "audio/wav" });
  }

  function audioBufferToMp3Blob(buf, kbps = 192, gain = 1.0) {
    if (!window.lamejs || !window.lamejs.Mp3Encoder) {
      return null;
    }
    const ch = Math.min(2, buf.numberOfChannels);
    const enc = new window.lamejs.Mp3Encoder(ch, buf.sampleRate, kbps);
    const floatToInt = (arr) => {
      const out = new Int16Array(arr.length);
      for (let i = 0; i < arr.length; i++) {
        const v = Math.max(-1, Math.min(1, arr[i] * gain));
        out[i] = v < 0 ? v * 0x8000 : v * 0x7fff;
      }
      return out;
    };
    const left = floatToInt(buf.getChannelData(0));
    const right = ch > 1 ? floatToInt(buf.getChannelData(1)) : left;
    const chunks = [];
    const block = 1152;
    for (let i = 0; i < left.length; i += block) {
      const l = left.subarray(i, i + block);
      const r = right.subarray(i, i + block);
      const mp3buf = ch === 2 ? enc.encodeBuffer(l, r) : enc.encodeBuffer(l);
      if (mp3buf.length > 0) chunks.push(mp3buf);
    }
    const tail = enc.flush();
    if (tail.length > 0) chunks.push(tail);
    return new Blob(chunks, { type: "audio/mp3" });
  }

  // ── 6. Structured Data Conversions (JSON / CSV / TSV / Markdown / HTML) ────
  function parseCsv(text, delim = ",") {
    const rows = [];
    let cur = [], val = "", inQ = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (inQ) {
        if (ch === '"' && text[i + 1] === '"') { val += '"'; i++; }
        else if (ch === '"') inQ = false;
        else val += ch;
      } else if (ch === '"') inQ = true;
      else if (ch === delim) { cur.push(val); val = ""; }
      else if (ch === "\n") { cur.push(val); rows.push(cur); cur = []; val = ""; }
      else if (ch !== "\r") val += ch;
    }
    if (val.length || cur.length) { cur.push(val); rows.push(cur); }
    return rows;
  }

  function convertDataText(raw, targetFmt) {
    const src = String(raw || "").trim();
    if (!src) throw new Error("Input text is empty.");

    if (targetFmt === "base64") {
      const b = new TextEncoder().encode(src);
      let bin = "";
      for (const byte of b) bin += String.fromCharCode(byte);
      return { text: btoa(bin), mime: "text/plain", ext: "b64.txt" };
    }
    if (targetFmt === "decode64") {
      const bin = atob(src.replace(/\s+/g, ""));
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      return { text: new TextDecoder().decode(bytes), mime: "text/plain", ext: "decoded.txt" };
    }

    // Parse JSON or CSV/TSV rows cleanly
    let rowsObj = null;
    if (src.startsWith("[") || src.startsWith("{")) {
      const parsed = JSON.parse(src);
      rowsObj = Array.isArray(parsed) ? parsed : [parsed];
    } else if (src.includes("\t") || src.includes(",")) {
      const delim = src.includes("\t") && !src.includes(",") ? "\t" : ",";
      const grid = parseCsv(src, delim);
      if (grid.length >= 2) {
        const hdr = grid[0];
        rowsObj = grid.slice(1).map((r) => {
          const o = {};
          hdr.forEach((h, idx) => { o[h || `col_${idx + 1}`] = r[idx] ?? ""; });
          return o;
        });
      }
    }

    if (targetFmt === "json") {
      const out = rowsObj ? JSON.stringify(rowsObj, null, 2) : JSON.stringify({ content: src }, null, 2);
      return { text: out, mime: "application/json", ext: "json" };
    }
    if (targetFmt === "csv" || targetFmt === "tsv" || targetFmt === "md") {
      const data = rowsObj || [{ line: 1, text: src }];
      const cols = Array.from(new Set(data.flatMap((o) => Object.keys(o || {}))));
      if (targetFmt === "md") {
        const hdr = `| ${cols.join(" | ")} |`;
        const sep = `| ${cols.map(() => "---").join(" | ")} |`;
        const body = data.map((r) => `| ${cols.map((c) => String(r[c] ?? "").replace(/\|/g, "\\|")).join(" | ")} |`).join("\n");
        return { text: `${hdr}\n${sep}\n${body}`, mime: "text/markdown", ext: "md" };
      }
      const d = targetFmt === "tsv" ? "\t" : ",";
      const esc = (v) => {
        const s = String(v ?? "");
        return s.includes(d) || s.includes('"') || s.includes("\n") ? `"${s.replace(/"/g, '""')}"` : s;
      };
      const lines = [cols.map(esc).join(d), ...data.map((r) => cols.map((c) => esc(r[c])).join(d))];
      return { text: lines.join("\n"), mime: targetFmt === "tsv" ? "text/tab-separated-values" : "text/csv", ext: targetFmt };
    }
    if (targetFmt === "html") {
      const safe = src.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
      const html = `<!doctype html><html><head><meta charset="utf-8"><title>Converted Document</title><style>body{font-family:system-ui,sans-serif;max-width:780px;margin:40px auto;line-height:1.6;padding:0 16px;white-space:pre-wrap}</style></head><body>${safe}</body></html>`;
      return { text: html, mime: "text/html", ext: "html" };
    }
    return { text: src, mime: "text/plain", ext: "txt" };
  }

  return {
    buildZipBlob,
    canvasToBmpBlob,
    canvasToIcoBlob,
    canvasToPdfBlob,
    textToPdfBlob,
    audioBufferToWavBlob,
    audioBufferToMp3Blob,
    convertDataText
  };
})();
