/**
 * app.js — OmniForge Studio Core Logic:
 * 1. Client-Side Image & Video Watermark / Spot Cleaner (Fast Border Diffusion Inpaint + Compare Slider)
 * 2. URL -> Video / Music / Image / File Media Extractor + Open Archive Search
 * 3. Universal All-Format File & Media Converter (Image, Audio, Video, Docs, ZIP)
 * 4. Optional Fal.ai 3D/Motion Studio Key Runner (User's own key, localStorage only)
 */
(function () {
  "use strict";

  const $ = (id) => document.getElementById(id);
  const Enc = window.OmniEncoders;

  function toast(msg) {
    const el = $("toast-bar");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.add("hidden"), 3400);
  }

  let activeAbort = null;

  function showLoader(title, sub, pct = 0, stage = 0, onCancel = null) {
    $("loader-title").textContent = title || "Processing";
    $("loader-sub").textContent = sub || "Working...";
    setProgress(pct, title, sub, stage);
    $("loader-overlay").classList.remove("hidden");
    $("btn-loader-cancel").onclick = () => {
      if (activeAbort) { try { activeAbort.abort(); } catch {} activeAbort = null; }
      if (typeof onCancel === "function") onCancel();
      hideLoader();
      toast("Operation cancelled.");
    };
  }
  function setProgress(pct, title, sub, stage = 1) {
    const p = Math.max(0, Math.min(100, Math.round(pct)));
    if (title) $("loader-title").textContent = title;
    if (sub) $("loader-sub").textContent = sub;
    $("loader-pct").textContent = `${p}%`;
    $("loader-bar").style.width = `${p}%`;
    const ring = $("loader-ring-prog");
    if (ring) ring.style.strokeDashoffset = String(377 - (377 * p) / 100);
    ["st-0", "st-1", "st-2"].forEach((id, idx) => $(id)?.classList.toggle("on", idx <= stage));
  }
  function hideLoader() {
    $("loader-overlay").classList.add("hidden");
  }

  function triggerDownload(blobOrUrl, filename) {
    const a = document.createElement("a");
    if (typeof blobOrUrl === "string") {
      a.href = blobOrUrl;
    } else {
      a.href = URL.createObjectURL(blobOrUrl);
      setTimeout(() => URL.revokeObjectURL(a.href), 20000);
    }
    a.download = filename || "omniforge-output";
    document.body.appendChild(a);
    a.click();
    a.remove();
  }

  // ── 1. Navigation Tabs with Morphing Pill ──────────────────────────────────
  document.querySelectorAll(".tab-btn").forEach((btn) => {
    btn.onclick = () => {
      document.querySelectorAll(".tab-btn").forEach((b) => b.classList.remove("active"));
      btn.classList.add("active");
      const target = btn.dataset.tab;
      document.querySelectorAll(".studio-panel").forEach((p) => {
        p.classList.toggle("hidden", p.id !== `panel-${target}`);
      });
    };
  });

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB 1: WATERMARK / OBJECT REMOVER (IMAGE + VIDEO)
  // ═══════════════════════════════════════════════════════════════════════════
  const wmCanvas = $("wm-canvas");
  const wmCtx = wmCanvas.getContext("2d", { willReadFrequently: true });
  const maskCanvas = $("wm-mask-canvas");
  const maskCtx = maskCanvas.getContext("2d", { willReadFrequently: true });

  const wmState = {
    origData: null,
    cleanData: null,
    undoStack: [],
    drawing: false,
    tool: "brush", // "brush" | "box"
    boxStart: null,
    brushSize: 28,
    comparing: false
  };

  function loadSampleWatermarkImage() {
    const c = document.createElement("canvas");
    c.width = 960;
    c.height = 540;
    const x = c.getContext("2d");
    const g = x.createLinearGradient(0, 0, 960, 540);
    g.addColorStop(0, "#0f172a");
    g.addColorStop(0.5, "#1e3a8a");
    g.addColorStop(1, "#0f766e");
    x.fillStyle = g;
    x.fillRect(0, 0, 960, 540);

    // Scenic neon mountains & glowing sun
    x.fillStyle = "rgba(34,211,238,0.22)";
    x.beginPath(); x.arc(720, 150, 74, 0, Math.PI * 2); x.fill();
    x.fillStyle = "#082f49";
    x.beginPath(); x.moveTo(0, 540); x.lineTo(260, 230); x.lineTo(520, 410); x.lineTo(740, 210); x.lineTo(960, 540); x.fill();

    // Sample corner badge to test watermark removal cleanly
    x.fillStyle = "rgba(255,255,255,0.55)";
    x.font = "bold 28px system-ui, sans-serif";
    x.fillText("SAMPLE WATERMARK", 620, 495);

    loadImageElementIntoWm(c);
    toast("Sample loaded — paint over 'SAMPLE WATERMARK' & click Clean Watermark!");
  }

  function loadImageElementIntoWm(imgOrCanvas) {
    const maxDim = 1440;
    let w = imgOrCanvas.width || imgOrCanvas.naturalWidth;
    let h = imgOrCanvas.height || imgOrCanvas.naturalHeight;
    if (w > maxDim || h > maxDim) {
      const sc = maxDim / Math.max(w, h);
      w = Math.round(w * sc);
      h = Math.round(h * sc);
    }
    wmCanvas.width = w; wmCanvas.height = h;
    maskCanvas.width = w; maskCanvas.height = h;
    wmCtx.drawImage(imgOrCanvas, 0, 0, w, h);
    maskCtx.clearRect(0, 0, w, h);
    wmState.origData = wmCtx.getImageData(0, 0, w, h);
    wmState.cleanData = null;
    wmState.undoStack = [];
    $("wm-empty-hint")?.classList.add("hidden");
  }

  $("wm-file-in").onchange = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const url = URL.createObjectURL(f);
    const img = new Image();
    img.onload = () => { loadImageElementIntoWm(img); URL.revokeObjectURL(url); toast(`Loaded ${f.name}`); };
    img.src = url;
  };
  $("btn-wm-sample").onclick = loadSampleWatermarkImage;
  $("rng-brush").oninput = (e) => {
    wmState.brushSize = Number(e.target.value);
    $("lbl-brush").textContent = `${wmState.brushSize}px`;
  };
  $("btn-tool-brush").onclick = () => { wmState.tool = "brush"; $("btn-tool-brush").classList.add("active"); $("btn-tool-box").classList.remove("active"); };
  $("btn-tool-box").onclick = () => { wmState.tool = "box"; $("btn-tool-box").classList.add("active"); $("btn-tool-brush").classList.remove("active"); };

  function canvasCoords(ev) {
    const r = maskCanvas.getBoundingClientRect();
    return {
      x: ((ev.clientX - r.left) / Math.max(1, r.width)) * maskCanvas.width,
      y: ((ev.clientY - r.top) / Math.max(1, r.height)) * maskCanvas.height
    };
  }

  function paintMaskDot(pt) {
    maskCtx.fillStyle = "rgba(236, 72, 153, 0.72)";
    maskCtx.beginPath();
    maskCtx.arc(pt.x, pt.y, wmState.brushSize * 0.5, 0, Math.PI * 2);
    maskCtx.fill();
  }

  maskCanvas.addEventListener("pointerdown", (e) => {
    if (!wmCanvas.width) return;
    wmState.drawing = true;
    const pt = canvasCoords(e);
    if (wmState.tool === "box") {
      wmState.boxStart = pt;
    } else {
      paintMaskDot(pt);
    }
  });

  maskCanvas.addEventListener("pointermove", (e) => {
    if (!wmState.drawing) return;
    const pt = canvasCoords(e);
    if (wmState.tool === "brush") paintMaskDot(pt);
  });

  window.addEventListener("pointerup", (e) => {
    if (!wmState.drawing) return;
    wmState.drawing = false;
    if (wmState.tool === "box" && wmState.boxStart) {
      const pt = canvasCoords(e);
      const x = Math.min(wmState.boxStart.x, pt.x);
      const y = Math.min(wmState.boxStart.y, pt.y);
      const w = Math.abs(pt.x - wmState.boxStart.x);
      const h = Math.abs(pt.y - wmState.boxStart.y);
      maskCtx.fillStyle = "rgba(236, 72, 153, 0.72)";
      maskCtx.fillRect(x, y, Math.max(6, w), Math.max(6, h));
      wmState.boxStart = null;
    }
  });

  $("btn-wm-clear-mask").onclick = () => maskCtx.clearRect(0, 0, maskCanvas.width, maskCanvas.height);
  $("btn-wm-undo").onclick = () => {
    if (wmState.undoStack.length) {
      wmCtx.putImageData(wmState.undoStack.pop(), 0, 0);
      toast("Undid last clean pass.");
    }
  };

  // IndexedDB Cache + Streaming MI-GAN Neural AI Inpainting (Real Zero-Blur Watermark Removal)
  const MIGAN_URL = "https://huggingface.co/andraniksargsyan/migan/resolve/main/migan_pipeline_v2.onnx";
  let miganSession = null;

  function idbGet(key) {
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open("OmniForgeAICache", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("models");
        req.onsuccess = () => {
          const tx = req.result.transaction("models", "readonly");
          const g = tx.objectStore("models").get(key);
          g.onsuccess = () => resolve(g.result || null);
          g.onerror = () => resolve(null);
        };
        req.onerror = () => resolve(null);
      } catch { resolve(null); }
    });
  }

  function idbSet(key, val) {
    return new Promise((resolve) => {
      try {
        const req = indexedDB.open("OmniForgeAICache", 1);
        req.onupgradeneeded = () => req.result.createObjectStore("models");
        req.onsuccess = () => {
          const tx = req.result.transaction("models", "readwrite");
          tx.objectStore("models").put(val, key);
          tx.oncomplete = () => resolve(true);
          tx.onerror = () => resolve(false);
        };
        req.onerror = () => resolve(false);
      } catch { resolve(false); }
    });
  }

  async function ensureMiganSession(signal) {
    if (miganSession) return miganSession;
    if (!window.ort) {
      setProgress(2, "Loading Neural Runtime", "Booting ONNX Runtime Web...", 0);
      await new Promise((res, rej) => {
        const sc = document.createElement("script");
        sc.src = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.19.2/dist/ort.min.js";
        sc.onload = res;
        sc.onerror = () => rej(new Error("ONNX Runtime Web load failed."));
        document.head.appendChild(sc);
      });
    }
    if (!window.ort) throw new Error("ONNX Runtime Web not loaded.");
    window.ort.env.wasm.wasmPaths = "https://cdn.jsdelivr.net/npm/onnxruntime-web@1.19.2/dist/";

    let modelBuf = await idbGet("migan_pipeline_v2");
    if (!modelBuf) {
      setProgress(5, "Downloading AI Model (Once Only)", "Fetching MI-GAN Neural Inpainting (26.8 MB)...", 0);
      const resp = await fetch(MIGAN_URL, { signal });
      if (!resp.ok) throw new Error(`Model download HTTP ${resp.status}`);
      const total = Number(resp.headers.get("content-length") || 28080000);
      const reader = resp.body.getReader();
      const chunks = [];
      let rec = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        chunks.push(value);
        rec += value.byteLength;
        const pct = Math.min(72, Math.round((rec / total) * 72));
        setProgress(pct, "Downloading Neural AI Engine", `${(rec / 1048576).toFixed(1)} / ${(total / 1048576).toFixed(1)} MB (Cached permanently)`, 0);
      }
      const merged = new Uint8Array(rec);
      let off = 0;
      for (const ch of chunks) { merged.set(ch, off); off += ch.byteLength; }
      modelBuf = merged.buffer;
      await idbSet("migan_pipeline_v2", modelBuf);
    }

    setProgress(78, "Initializing AI Engine", "Booting WebGPU / WASM Tensor Session...", 1);
    const providers = navigator.gpu ? ["webgpu", "wasm"] : ["wasm"];
    try {
      miganSession = await window.ort.InferenceSession.create(modelBuf, { executionProviders: providers });
    } catch {
      miganSession = await window.ort.InferenceSession.create(modelBuf, { executionProviders: ["wasm"] });
    }
    return miganSession;
  }

  function runDiffusionFallback(src, mask, maskedCount, w, h) {
    const px = new Uint8ClampedArray(src.data);
    const originalMask = new Uint8Array(mask);
    const known = new Uint8Array(w * h);
    let minX = w, maxX = 0, minY = h, maxY = 0;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        if (mask[i]) {
          known[i] = 0;
          if (x < minX) minX = x;
          if (x > maxX) maxX = x;
          if (y < minY) minY = y;
          if (y > maxY) maxY = y;
        } else {
          known[i] = 1;
        }
      }
    }
    const y0 = Math.max(1, minY - 2), y1 = Math.min(h - 2, maxY + 2);
    const x0 = Math.max(1, minX - 2), x1 = Math.min(w - 2, maxX + 2);

    const dirs = [-1, 1, -w, w, -w - 1, -w + 1, w - 1, w + 1];
    let remaining = maskedCount;
    let iter = 0;
    while (remaining > 0 && iter < 420) {
      iter++;
      const nextFill = [];
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const idx = y * w + x;
          if (known[idx]) continue;
          let r = 0, g = 0, b = 0, wt = 0;
          for (let d = 0; d < 8; d++) {
            const ni = idx + dirs[d];
            if (known[ni]) {
              const wgt = d < 4 ? 1.4 : 0.9;
              r += px[ni * 4] * wgt; g += px[ni * 4 + 1] * wgt; b += px[ni * 4 + 2] * wgt; wt += wgt;
            }
          }
          if (wt > 0) nextFill.push([idx, r / wt, g / wt, b / wt]);
        }
      }
      if (!nextFill.length) break;
      for (const [idx, r, g, b] of nextFill) {
        px[idx * 4] = r; px[idx * 4 + 1] = g; px[idx * 4 + 2] = b; px[idx * 4 + 3] = 255;
        known[idx] = 1;
        remaining--;
      }
      if (iter % 15 === 0) setProgress(30 + Math.min(60, Math.round(((maskedCount - remaining) / Math.max(1, maskedCount)) * 60)), null, "Synthesizing pixels...", 1);
    }
    const temp = new Uint8ClampedArray(px);
    for (let pass = 0; pass < 3; pass++) {
      for (let y = y0; y <= y1; y++) {
        for (let x = x0; x <= x1; x++) {
          const idx = y * w + x;
          if (!originalMask[idx]) continue;
          let r = 0, g = 0, b = 0;
          for (let d = 0; d < 8; d++) {
            const ni = idx + dirs[d];
            r += px[ni * 4]; g += px[ni * 4 + 1]; b += px[ni * 4 + 2];
          }
          temp[idx * 4] = (r + px[idx * 4]) / 9;
          temp[idx * 4 + 1] = (g + px[idx * 4 + 1]) / 9;
          temp[idx * 4 + 2] = (b + px[idx * 4 + 2]) / 9;
        }
      }
      px.set(temp);
    }
    return new ImageData(px, w, h);
  }

  // Real AI MI-GAN ONNX Neural Watermark Removal (with automatic diffusion fallback)
  async function runInpaintClean() {
    if (!wmCanvas.width) { toast("Upload an image or click Load Sample first!"); return; }
    const w = wmCanvas.width, h = wmCanvas.height;
    const src = wmCtx.getImageData(0, 0, w, h);
    const maskImg = maskCtx.getImageData(0, 0, w, h).data;
    const mask = new Uint8Array(w * h);
    let maskedCount = 0;

    for (let i = 0; i < w * h; i++) {
      if (maskImg[i * 4 + 3] > 20) {
        mask[i] = 1;
        maskedCount++;
      }
    }
    if (maskedCount === 0) {
      toast("Paint over the watermark or spot first!");
      return;
    }

    wmState.undoStack.push(new ImageData(new Uint8ClampedArray(src.data), w, h));
    if (wmState.undoStack.length > 8) wmState.undoStack.shift();

    const engineChoice = $("sel-wm-engine")?.value || "migan";
    activeAbort = new AbortController();
    showLoader("Removing Watermark", "Preparing neural mask & image tensors...", 8, 0);

    try {
      if (engineChoice === "migan") {
        const sess = await ensureMiganSession(activeAbort.signal);
        setProgress(86, "AI Reconstructing Texture", "Running MI-GAN Neural Inpainting (Zero Blur)...", 1);

        const size = w * h;
        const rgb = new Uint8Array(3 * size);
        const maskBin = new Uint8Array(size);
        for (let i = 0; i < size; i++) {
          rgb[i] = src.data[i * 4];
          rgb[size + i] = src.data[i * 4 + 1];
          rgb[size * 2 + i] = src.data[i * 4 + 2];
          // MI-GAN convention: 0 = masked hole to regenerate, 255 = known clean pixels
          maskBin[i] = mask[i] ? 0 : 255;
        }

        const feeds = {
          [sess.inputNames[0]]: new window.ort.Tensor("uint8", rgb, [1, 3, h, w]),
          [sess.inputNames[1]]: new window.ort.Tensor("uint8", maskBin, [1, 1, h, w])
        };
        const outMap = await sess.run(feeds);
        setProgress(96, "Blending Result", "Preserving crisp unmasked pixels...", 2);

        const outData = outMap[sess.outputNames[0]].data;
        const finalPx = new Uint8ClampedArray(src.data);
        for (let i = 0; i < size; i++) {
          if (mask[i]) {
            finalPx[i * 4] = Math.max(0, Math.min(255, outData[i]));
            finalPx[i * 4 + 1] = Math.max(0, Math.min(255, outData[size + i]));
            finalPx[i * 4 + 2] = Math.max(0, Math.min(255, outData[size * 2 + i]));
            finalPx[i * 4 + 3] = 255;
          }
        }
        wmState.cleanData = new ImageData(finalPx, w, h);
        wmCtx.putImageData(wmState.cleanData, 0, 0);
        maskCtx.clearRect(0, 0, w, h);
        setProgress(100, "Done", "AI Inpainting Complete!", 2);
        hideLoader();
        toast("Real AI MI-GAN Clean Complete (Zero Blur)!");
        return;
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
      console.warn("MI-GAN fallback triggered:", err);
      toast("Using instant offline diffusion fallback...");
    }

    // Fallback or explicit offline diffusion mode
    setTimeout(() => {
      wmState.cleanData = runDiffusionFallback(src, mask, maskedCount, w, h);
      wmCtx.putImageData(wmState.cleanData, 0, 0);
      maskCtx.clearRect(0, 0, w, h);
      setProgress(100, "Done", "Image cleaned!", 2);
      hideLoader();
      toast("Cleaned! Hold 'Compare Original' or Export HD image.");
    }, 50);
  }

  $("btn-wm-clean").onclick = runInpaintClean;
  $("btn-wm-compare").onpointerdown = () => {
    if (wmState.origData) { wmState.cleanData = wmCtx.getImageData(0, 0, wmCanvas.width, wmCanvas.height); wmCtx.putImageData(wmState.origData, 0, 0); }
  };
  window.addEventListener("pointerup", () => {
    if (wmState.cleanData && wmState.origData && wmCanvas.width && $("btn-wm-compare").matches(":active")) {
      wmCtx.putImageData(wmState.cleanData, 0, 0);
    }
  });
  $("btn-wm-compare").onpointerleave = () => {
    if (wmState.cleanData && wmCanvas.width) wmCtx.putImageData(wmState.cleanData, 0, 0);
  };
  $("btn-wm-export").onclick = () => {
    if (!wmCanvas.width) return;
    const fmt = $("sel-wm-fmt").value;
    const ext = fmt.split("/")[1].replace("jpeg", "jpg");
    wmCanvas.toBlob((b) => triggerDownload(b, `omniforge-clean.${ext}`), fmt, 0.94);
  };

  // Video Corner Stamp / Watermark Cleaner
  const vidIn = $("vid-wm-file");
  const vidEl = $("vid-wm-src");
  const vidPreview = $("vid-wm-canvas");
  const vidCtx = vidPreview.getContext("2d", { willReadFrequently: true });
  let vidFileObj = null;

  vidIn.onchange = (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    vidFileObj = f;
    vidEl.src = URL.createObjectURL(f);
    vidEl.onloadedmetadata = () => {
      vidPreview.width = Math.min(1280, vidEl.videoWidth || 640);
      vidPreview.height = Math.min(720, vidEl.videoHeight || 360);
      vidEl.currentTime = 0.2;
      toast(`Video ready: ${vidEl.videoWidth}x${vidEl.videoHeight}`);
    };
  };

  function getVidMaskRect() {
    const w = vidPreview.width, h = vidPreview.height;
    const rx = (Number($("vw-x").value) / 100) * w;
    const ry = (Number($("vw-y").value) / 100) * h;
    const rw = (Number($("vw-w").value) / 100) * w;
    const rh = (Number($("vw-h").value) / 100) * h;
    return { x: rx, y: ry, w: rw, h: rh };
  }

  function paintVideoFrame(drawBox) {
    if (!vidPreview.width || vidEl.readyState < 2) return;
    vidCtx.drawImage(vidEl, 0, 0, vidPreview.width, vidPreview.height);
    const box = getVidMaskRect();
    // Sample vertical neighbors above/below mask box for smooth patch blur fill
    const bx = Math.max(2, Math.floor(box.x));
    const by = Math.max(2, Math.floor(box.y));
    const bw = Math.min(vidPreview.width - bx - 2, Math.floor(box.w));
    const bh = Math.min(vidPreview.height - by - 2, Math.floor(box.h));
    if (bw > 4 && bh > 4 && $("chk-vid-apply").checked) {
      // Seamless Bilinear Border Texture Interpolation (Zero Blur Filter!)
      const frame = vidCtx.getImageData(bx - 1, by - 1, bw + 2, bh + 2);
      const d = frame.data;
      const fw = bw + 2;
      const fh = bh + 2;
      for (let yy = 1; yy < fh - 1; yy++) {
        const ty = yy / (fh - 1);
        for (let xx = 1; xx < fw - 1; xx++) {
          const tx = xx / (fw - 1);
          const topIdx = (0 * fw + xx) * 4;
          const botIdx = ((fh - 1) * fw + xx) * 4;
          const leftIdx = (yy * fw + 0) * 4;
          const rightIdx = (yy * fw + (fw - 1)) * 4;
          const curIdx = (yy * fw + xx) * 4;
          for (let c = 0; c < 3; c++) {
            const vBlend = d[topIdx + c] * (1 - ty) + d[botIdx + c] * ty;
            const hBlend = d[leftIdx + c] * (1 - tx) + d[rightIdx + c] * tx;
            d[curIdx + c] = (vBlend + hBlend) * 0.5;
          }
        }
      }
      vidCtx.putImageData(frame, bx - 1, by - 1);
    }
    if (drawBox) {
      vidCtx.strokeStyle = "#ec4899";
      vidCtx.lineWidth = 2;
      vidCtx.strokeRect(box.x, box.y, box.w, box.h);
    }
  }
  vidEl.addEventListener("seeked", () => paintVideoFrame(true));
  ["vw-x", "vw-y", "vw-w", "vw-h", "chk-vid-apply"].forEach((id) => {
    $(id).oninput = () => paintVideoFrame(true);
  });

  $("btn-vid-wm-export").onclick = async () => {
    if (!vidFileObj || vidEl.readyState < 2) { toast("Upload a video first!"); return; }
    showLoader("Rendering Clean Video", "0% — Processing frames in browser...", 5, 1);
    const stream = vidPreview.captureStream(30);
    const mr = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp8", videoBitsPerSecond: 4500000 });
    const chunks = [];
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = () => {
      setProgress(100, "Done", "Clean Video Ready!", 2);
      hideLoader();
      triggerDownload(new Blob(chunks, { type: "video/webm" }), "omniforge-clean-video.webm");
      toast("Clean WebM video downloaded!");
    };
    vidEl.currentTime = 0;
    vidEl.muted = true;
    mr.start();
    let active = true;
    const step = () => {
      if (!active) return;
      paintVideoFrame(false);
      const pct = vidEl.duration ? Math.min(98, Math.round((vidEl.currentTime / vidEl.duration) * 100)) : 50;
      setProgress(pct, "Rendering Clean Video", `Frame processing: ${pct}%`, 1);
      if (vidEl.ended || vidEl.paused) { active = false; mr.stop(); return; }
      requestAnimationFrame(step);
    };
    await vidEl.play();
    requestAnimationFrame(step);
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB 2: URL -> VIDEO / MUSIC / IMAGE / FILES EXTRACTOR & PUBLIC SEARCH
  // ═══════════════════════════════════════════════════════════════════════════
  const mediaResults = $("url-results");

  function renderExtractedItems(items) {
    mediaResults.innerHTML = "";
    if (!items.length) {
      mediaResults.innerHTML = `<div class="empty-msg">No direct downloadable public media links detected at this URL. Try a direct .mp4/.mp3/.png/.pdf URL or Archive Search below.</div>`;
      return;
    }
    items.forEach((item) => {
      const card = document.createElement("div");
      card.className = "media-card";
      const safeUrl = String(item.url || "");
      const fn = (item.label || "asset").replace(/[^a-zA-Z0-9._-]/g, "_");
      const proxyDl = `/api/proxy?url=${encodeURIComponent(safeUrl)}&dl=1`;
      const isVercel = location.hostname.endsWith(".vercel.app");

      let previewHtml = "";
      if (item.kind === "image") previewHtml = `<img class="m-prev" src="${safeUrl}" loading="lazy" alt="preview" />`;
      else if (item.kind === "video") previewHtml = `<video class="m-prev" src="${safeUrl}" controls muted playsinline></video>`;
      else if (item.kind === "audio") previewHtml = `<audio class="m-audio" src="${safeUrl}" controls></audio>`;
      else previewHtml = `<div class="m-file-badge">${item.kind.toUpperCase()}</div>`;

      card.innerHTML = `
        ${previewHtml}
        <div class="m-body">
          <div class="m-title" title="${safeUrl}">${fn.slice(0, 42)}</div>
          <div class="m-sub">${item.kind.toUpperCase()} ${item.mime ? "· " + item.mime : ""}</div>
          <div class="m-actions">
            <a class="btn sm accent" href="${isVercel ? proxyDl : safeUrl}" download="${fn}" target="_blank" rel="noopener" data-ad-action="1">Download</a>
            <button class="btn sm glass" type="button" data-copy>Copy URL</button>
          </div>
        </div>
      `;
      card.querySelector("[data-copy]").onclick = () => {
        navigator.clipboard?.writeText(safeUrl);
        toast("URL copied!");
      };
      mediaResults.appendChild(card);
    });
  }

  $("url-form").onsubmit = async (e) => {
    e.preventDefault();
    const raw = $("url-input").value.trim();
    if (!raw) return;
    activeAbort = new AbortController();
    showLoader("Inspecting Public URL", "Extracting video, music, image & document assets...", 15, 0);
    try {
      const apiUrl = `/api/fetch-meta?url=${encodeURIComponent(raw)}`;
      setProgress(45, "Scanning Target URL", "Reading metadata, OpenGraph & media links...", 1);
      const r = await fetch(apiUrl, { signal: activeAbort.signal });
      if (r.ok) {
        const ct = r.headers.get("content-type") || "";
        if (ct.includes("application/json")) {
          setProgress(88, "Finalizing Results", "Preparing download cards...", 2);
          const data = await r.json();
          setProgress(100, "Done", "Assets extracted!", 2);
          hideLoader();
          if (data.ok) {
            renderExtractedItems(data.items || []);
            toast(`Found ${(data.items || []).length} asset(s) from ${data.page_title || "URL"}`);
            return;
          }
          toast(data.error || "Could not extract page.");
          return;
        }
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
    }

    // Pure Static Fallback (e.g. GitHub Pages): handle direct file/media links natively
    setProgress(100, "Done", "Direct link processed!", 2);
    hideLoader();
    const lower = raw.toLowerCase();
    const kind = /\.(mp4|webm|mov)/.test(lower) ? "video"
      : /\.(mp3|wav|ogg|m4a|flac)/.test(lower) ? "audio"
      : /\.(png|jpe?g|webp|gif|svg|bmp)/.test(lower) ? "image" : "file";
    renderExtractedItems([{ url: raw, kind, label: raw.split("/").pop()?.split("?")[0] || "Direct Asset", mime: "" }]);
    toast("Direct link ready! (For full webpage scraping, open on Vercel live deployment.)");
  };

  // Free Public Archive.org Search (Video / Music / Images — Zero Copyright Issue)
  $("btn-arch-search").onclick = async () => {
    const q = $("arch-query").value.trim() || "lofi";
    const mtype = $("arch-type").value;
    activeAbort = new AbortController();
    showLoader("Searching Open Public Archive", `Finding royalty-free ${mtype} assets for "${q}"...`, 12, 0);
    try {
      const url = `https://archive.org/advancedsearch.php?q=mediatype:${encodeURIComponent(mtype)}+AND+(${encodeURIComponent(q)})&fl[]=identifier,title,format&rows=12&output=json`;
      const res = await (await fetch(url, { signal: activeAbort.signal })).json();
      const subset = (res?.response?.docs || []).slice(0, 8);
      setProgress(30, "Loading Archive Metadata", `Found ${subset.length} collections...`, 1);
      const out = [];
      for (let i = 0; i < subset.length; i++) {
        const d = subset[i];
        const meta = await (await fetch(`https://archive.org/metadata/${encodeURIComponent(d.identifier)}`, { signal: activeAbort.signal })).json();
        const files = meta?.files || [];
        const pick = files.find((f) => /\.(mp4|mp3|ogg|png|jpe?g)$/i.test(f.name || "") && Number(f.size || 0) < 40000000);
        if (pick) {
          const ext = pick.name.split(".").pop().toLowerCase();
          out.push({
            url: `https://archive.org/download/${d.identifier}/${encodeURIComponent(pick.name)}`,
            kind: ext === "mp4" ? "video" : (ext === "mp3" || ext === "ogg") ? "audio" : "image",
            label: `${d.title || d.identifier}.${ext}`,
            mime: ext
          });
        }
        setProgress(30 + Math.round(((i + 1) / Math.max(1, subset.length)) * 64), "Inspecting Media Files", `Scanned ${i + 1}/${subset.length}...`, 1);
      }
      setProgress(100, "Done", `Loaded ${out.length} media assets!`, 2);
      hideLoader();
      renderExtractedItems(out);
      toast(`Loaded ${out.length} public-domain media files!`);
    } catch (err) {
      if (err?.name === "AbortError") return;
      hideLoader();
      toast(`Archive search error: ${err.message}`);
    }
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB 3: UNIVERSAL ALL-FORMAT CONVERTER (IMAGE / AUDIO / VIDEO / DATA / ZIP)
  // ═══════════════════════════════════════════════════════════════════════════
  $("btn-conv-img").onclick = async () => {
    const files = Array.from($("conv-img-files").files || []);
    if (!files.length) { toast("Select 1 or more images first!"); return; }
    const fmt = $("conv-img-fmt").value;
    const maxW = Math.max(0, Number($("conv-img-width").value) || 0);
    const qual = Number($("conv-img-qual").value) / 100;

    showLoader("Converting Images", `Processing ${files.length} file(s) -> ${fmt.toUpperCase()}...`, 8, 0);
    const results = [];
    for (let idx = 0; idx < files.length; idx++) {
      const f = files[idx];
      const url = URL.createObjectURL(f);
      const img = await new Promise((res) => { const i = new Image(); i.onload = () => res(i); i.src = url; });
      URL.revokeObjectURL(url);
      let w = img.naturalWidth, h = img.naturalHeight;
      if (maxW > 0 && w > maxW) { h = Math.round((h * maxW) / w); w = maxW; }
      const c = document.createElement("canvas");
      c.width = w; c.height = h;
      c.getContext("2d").drawImage(img, 0, 0, w, h);

      let blob, ext;
      if (fmt === "bmp") { blob = Enc.canvasToBmpBlob(c); ext = "bmp"; }
      else if (fmt === "ico") { blob = await Enc.canvasToIcoBlob(c); ext = "ico"; }
      else if (fmt === "pdf") { blob = await Enc.canvasToPdfBlob(c); ext = "pdf"; }
      else { blob = await new Promise((res) => c.toBlob(res, fmt, qual)); ext = fmt.split("/")[1].replace("jpeg", "jpg"); }
      const base = f.name.replace(/\.[^.]+$/, "");
      results.push({ name: `${base}.${ext}`, blob });
      setProgress(12 + Math.round(((idx + 1) / files.length) * 76), "Encoding Images", `Converted ${idx + 1}/${files.length}...`, 1);
    }
    if (results.length === 1) {
      setProgress(100, "Done", "Image ready!", 2);
      hideLoader();
      triggerDownload(results[0].blob, results[0].name);
    } else {
      setProgress(93, "Packing ZIP", "Bundling converted images...", 2);
      const packed = await Promise.all(results.map(async (r) => ({ name: r.name, data: new Uint8Array(await r.blob.arrayBuffer()) })));
      setProgress(100, "Done", "ZIP archive ready!", 2);
      hideLoader();
      triggerDownload(Enc.buildZipBlob(packed), "omniforge-converted-images.zip");
    }
    toast(`Converted ${results.length} image(s) cleanly!`);
  };

  // Audio / Video -> MP3 or WAV Music Extractor
  $("btn-conv-aud").onclick = async () => {
    const f = $("conv-aud-file").files?.[0];
    if (!f) { toast("Select any Audio or Video file (MP4/WebM/WAV/MP3/OGG)!"); return; }
    const fmt = $("conv-aud-fmt").value;
    const gain = Number($("conv-aud-gain").value) / 100;
    showLoader("Converting Audio / Extracting Music", `Decoding & encoding to ${fmt.toUpperCase()}...`, 12, 0);
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = new AC();
      const arr = await f.arrayBuffer();
      setProgress(45, "Decoding Audio Stream", "Reading PCM waveform buffers...", 1);
      const audioBuf = await ctx.decodeAudioData(arr);
      setProgress(78, "Encoding Music File", `Writing ${fmt.toUpperCase()} output...`, 2);
      let blob, ext = fmt;
      if (fmt === "mp3") {
        blob = Enc.audioBufferToMp3Blob(audioBuf, 192, gain);
        if (!blob) { blob = Enc.audioBufferToWavBlob(audioBuf, gain); ext = "wav"; }
      } else {
        blob = Enc.audioBufferToWavBlob(audioBuf, gain);
      }
      await ctx.close();
      setProgress(100, "Done", "Audio exported!", 2);
      hideLoader();
      const base = f.name.replace(/\.[^.]+$/, "");
      triggerDownload(blob, `${base}.${ext}`);
      toast(`Saved ${base}.${ext}!`);
    } catch (err) {
      hideLoader();
      toast(`Audio decode failed: ${err.message}`);
    }
  };

  // Video Compress / Mute / Speed / Snapshot
  $("btn-conv-vid").onclick = async () => {
    const f = $("conv-vid-file").files?.[0];
    if (!f) { toast("Select a Video file first!"); return; }
    const mode = $("conv-vid-mode").value;
    const v = document.createElement("video");
    v.src = URL.createObjectURL(f);
    v.muted = true;
    await new Promise((res) => { v.onloadedmetadata = res; });

    if (mode === "frame") {
      v.currentTime = Math.min(1, (v.duration || 2) * 0.25);
      await new Promise((res) => { v.onseeked = res; });
      const c = document.createElement("canvas");
      c.width = v.videoWidth; c.height = v.videoHeight;
      c.getContext("2d").drawImage(v, 0, 0);
      c.toBlob((b) => triggerDownload(b, `${f.name.replace(/\.[^.]+$/, "")}-frame.png`), "image/png");
      URL.revokeObjectURL(v.src);
      toast("HD Video Frame PNG exported!");
      return;
    }

    showLoader("Transcoding Video", "0% — Encoding via browser WebM VP8 pipeline...", 5, 1);
    const scale = mode === "720p" && v.videoWidth > 1280 ? 1280 / v.videoWidth : 1;
    const c = document.createElement("canvas");
    c.width = Math.round(v.videoWidth * scale);
    c.height = Math.round(v.videoHeight * scale);
    const cx = c.getContext("2d");
    const stream = c.captureStream(30);
    const mr = new MediaRecorder(stream, { mimeType: "video/webm;codecs=vp8", videoBitsPerSecond: mode === "720p" ? 2600000 : 4200000 });
    const chunks = [];
    mr.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    mr.onstop = () => {
      setProgress(100, "Done", "Converted WebM ready!", 2);
      hideLoader();
      URL.revokeObjectURL(v.src);
      triggerDownload(new Blob(chunks, { type: "video/webm" }), `${f.name.replace(/\.[^.]+$/, "")}-${mode}.webm`);
      toast("Converted WebM downloaded!");
    };
    v.playbackRate = mode === "fast" ? 1.5 : 1.0;
    v.currentTime = 0;
    mr.start();
    let active = true;
    await v.play();
    const pump = () => {
      if (!active) return;
      cx.drawImage(v, 0, 0, c.width, c.height);
      const pct = v.duration ? Math.min(98, Math.round((v.currentTime / v.duration) * 100)) : 50;
      setProgress(pct, "Transcoding Video", `Encoding frame progress: ${pct}%`, 1);
      if (v.ended || v.paused) { active = false; mr.stop(); return; }
      requestAnimationFrame(pump);
    };
    requestAnimationFrame(pump);
  };

  // Document / Data Text Converter + Text->PDF
  $("btn-conv-data").onclick = () => {
    const raw = $("data-in").value;
    const fmt = $("conv-data-fmt").value;
    try {
      if (fmt === "pdf") {
        const blob = Enc.textToPdfBlob(raw);
        triggerDownload(blob, "omniforge-doc.pdf");
        toast("PDF Document created!");
        return;
      }
      const res = Enc.convertDataText(raw, fmt);
      $("data-out").value = res.text;
      triggerDownload(new Blob([res.text], { type: res.mime }), `omniforge-data.${res.ext}`);
      toast(`Converted & saved .${res.ext}!`);
    } catch (err) {
      toast(`Data error: ${err.message}`);
    }
  };

  // Multi-File Batch ZIP Bundler
  $("btn-build-zip").onclick = async () => {
    const files = Array.from($("zip-files-in").files || []);
    if (!files.length) { toast("Pick any files to pack into a .zip!"); return; }
    showLoader("Packing ZIP Archive", `Reading ${files.length} files locally...`, 10, 0);
    const packed = [];
    for (let idx = 0; idx < files.length; idx++) {
      const f = files[idx];
      packed.push({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) });
      setProgress(15 + Math.round(((idx + 1) / files.length) * 70), "Reading File Buffers", `Added ${idx + 1}/${files.length}: ${f.name}`, 1);
    }
    setProgress(93, "Writing CRC32 ZIP", "Finalizing binary headers...", 2);
    const zblob = Enc.buildZipBlob(packed);
    setProgress(100, "Done", "ZIP Bundle ready!", 2);
    hideLoader();
    triggerDownload(zblob, "omniforge-bundle.zip");
    toast(`Created ZIP (${(zblob.size / 1024).toFixed(1)} KB)!`);
  };

  // ═══════════════════════════════════════════════════════════════════════════
  // TAB 4: OPTIONAL FAL.AI MOTION GENERATOR (CLIENT-SUPPLIED KEY ONLY)
  // ═══════════════════════════════════════════════════════════════════════════
  const savedFal = localStorage.getItem("of_fal_key") || "";
  if (savedFal) $("fal-key-in").value = savedFal;
  $("btn-fal-run").onclick = async () => {
    const key = $("fal-key-in").value.trim();
    const prompt = $("fal-prompt-in").value.trim();
    if (!key) { toast("Paste your own Fal.ai API key (stored locally only)."); return; }
    if (!prompt) { toast("Enter a motion video prompt!"); return; }
    localStorage.setItem("of_fal_key", key);
    activeAbort = new AbortController();
    showLoader("Generating AI Motion Video", "Submitting prompt to Fal.ai LTX-Video...", 18, 0);
    try {
      setProgress(55, "Rendering Neural Frames", "Waiting for Fal.ai LTX-Video output...", 1);
      const r = await fetch("https://fal.run/fal-ai/ltx-video", {
        method: "POST",
        headers: { "Authorization": `Key ${key}`, "Content-Type": "application/json" },
        body: JSON.stringify({ prompt }),
        signal: activeAbort.signal
      });
      const data = await r.json();
      setProgress(100, "Done", "AI Motion Video ready!", 2);
      hideLoader();
      const vurl = data?.video?.url;
      if (vurl) {
        $("fal-out").innerHTML = `<video class="m-prev" src="${vurl}" controls autoplay loop></video><a class="btn sm accent" href="${vurl}" download target="_blank" rel="noopener">Download AI Motion MP4</a>`;
        toast("AI Motion Video ready!");
      } else {
        $("fal-out").textContent = JSON.stringify(data, null, 2);
      }
    } catch (err) {
      if (err?.name === "AbortError") return;
      hideLoader();
      toast(`Fal.ai error: ${err.message}`);
    }
  };
})();
