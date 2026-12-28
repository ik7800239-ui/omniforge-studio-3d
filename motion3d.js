/**
 * motion3d.js — God-Level Real-Time Three.js 3D Interactive Motion Engine
 * + 3D Magnetic Card Tilt + 60FPS Click Shockwave Particles (Zero API Key)
 */
(function () {
  "use strict";

  const bgCanvas = document.getElementById("bg-3d-canvas");
  const fxCanvas = document.getElementById("fx-canvas");
  const fxCtx = fxCanvas ? fxCanvas.getContext("2d") : null;

  let mouseX = 0, mouseY = 0, scrollRatio = 0;
  let boostSpin = 0;

  window.addEventListener("pointermove", (e) => {
    mouseX = (e.clientX / Math.max(1, window.innerWidth) - 0.5) * 2;
    mouseY = (e.clientY / Math.max(1, window.innerHeight) - 0.5) * 2;
  }, { passive: true });

  window.addEventListener("scroll", () => {
    scrollRatio = window.scrollY / Math.max(1, document.body.scrollHeight - window.innerHeight);
    boostSpin = Math.min(0.08, boostSpin + 0.015);
  }, { passive: true });

  // ── 1. Three.js Real-Time WebGL 3D Holographic Core + Orbital Rings ────────
  function boot3dScene() {
    let threeReady = false;
    try {
      if (window.THREE && bgCanvas) {
        const renderer = new THREE.WebGLRenderer({ canvas: bgCanvas, alpha: true, antialias: true, powerPreference: "high-performance" });
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        renderer.setSize(window.innerWidth, window.innerHeight, false);

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(50, window.innerWidth / Math.max(1, window.innerHeight), 0.1, 100);
        camera.position.z = 8.0;

        scene.add(new THREE.AmbientLight(0x93c5fd, 0.95));
        const lCyan = new THREE.PointLight(0x22d3ee, 5.0, 26);
        lCyan.position.set(4.5, 3.2, 4.5);
        scene.add(lCyan);
        const lPink = new THREE.PointLight(0xec4899, 4.2, 26);
        lPink.position.set(-4.5, -3.5, 3.8);
        scene.add(lPink);
        const lViolet = new THREE.PointLight(0x818cf8, 3.4, 24);
        lViolet.position.set(0, 4.5, -2.5);
        scene.add(lViolet);

        const rig = new THREE.Group();
        rig.position.set(2.35, 0.1, 0);
        scene.add(rig);

        const knot = new THREE.Mesh(
          new THREE.TorusKnotGeometry(1.42, 0.40, 180, 32),
          new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0a1e3c, metalness: 0.85, roughness: 0.16 })
        );
        rig.add(knot);

        const halo1 = new THREE.Mesh(
          new THREE.TorusGeometry(2.35, 0.032, 16, 120),
          new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.55 })
        );
        halo1.rotation.x = Math.PI * 0.35;
        rig.add(halo1);

        const halo2 = new THREE.Mesh(
          new THREE.TorusGeometry(2.75, 0.025, 16, 120),
          new THREE.MeshBasicMaterial({ color: 0xec4899, transparent: true, opacity: 0.45 })
        );
        halo2.rotation.y = Math.PI * 0.4;
        rig.add(halo2);

        // Orbiting floating poly-crystals
        const shards = [];
        const shardGeo = new THREE.OctahedronGeometry(0.18, 0);
        for (let i = 0; i < 9; i++) {
          const mat = new THREE.MeshStandardMaterial({
            color: i % 2 === 0 ? 0x22d3ee : 0xf472b6,
            emissive: i % 2 === 0 ? 0x083344 : 0x500724,
            metalness: 0.7, roughness: 0.25
          });
          const m = new THREE.Mesh(shardGeo, mat);
          const ang = (Math.PI * 2 * i) / 9;
          m.userData = { ang, rad: 2.9 + (i % 3) * 0.55, spd: 0.008 + (i % 4) * 0.003, yOff: (i - 4) * 0.32 };
          scene.add(m);
          shards.push(m);
        }

        // Dynamic 3D particle nebula
        const starCnt = 560;
        const pArr = new Float32Array(starCnt * 3);
        for (let i = 0; i < starCnt * 3; i += 3) {
          pArr[i] = (Math.random() - 0.5) * 26;
          pArr[i + 1] = (Math.random() - 0.5) * 16;
          pArr[i + 2] = (Math.random() - 0.5) * 16 - 2;
        }
        const starGeo = new THREE.BufferGeometry();
        starGeo.setAttribute("position", new THREE.BufferAttribute(pArr, 3));
        const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({ color: 0x7dd3fc, size: 0.058, transparent: true, opacity: 0.8 }));
        scene.add(stars);

        window.addEventListener("resize", () => {
          camera.aspect = window.innerWidth / Math.max(1, window.innerHeight);
          camera.updateProjectionMatrix();
          renderer.setSize(window.innerWidth, window.innerHeight, false);
        });

        const tick3d = () => {
          const t = performance.now() * 0.001;
          boostSpin *= 0.94;
          knot.rotation.x += 0.005 + boostSpin;
          knot.rotation.y += 0.008 + boostSpin * 0.6;
          rig.position.y = 0.1 + Math.sin(t * 1.2) * 0.22 - scrollRatio * 1.2;
          halo1.rotation.z += 0.011;
          halo2.rotation.z -= 0.008;
          halo2.rotation.x = Math.sin(t * 0.7) * 0.6;

          for (const sh of shards) {
            sh.userData.ang += sh.userData.spd + boostSpin * 0.4;
            sh.position.set(
              rig.position.x + Math.cos(sh.userData.ang) * sh.userData.rad,
              rig.position.y + sh.userData.yOff + Math.sin(t * 1.5 + sh.userData.ang) * 0.25,
              Math.sin(sh.userData.ang) * sh.userData.rad * 0.7
            );
            sh.rotation.x += 0.02;
            sh.rotation.y += 0.03;
          }

          camera.position.x += (mouseX * 0.85 - camera.position.x) * 0.055;
          camera.position.y += (-mouseY * 0.6 - camera.position.y) * 0.055;
          camera.lookAt(0, 0, 0);
          stars.rotation.y += 0.0008;
          renderer.render(scene, camera);
          requestAnimationFrame(tick3d);
        };
        tick3d();
        threeReady = true;
      }
    } catch (_) {
      threeReady = false;
    }

    // Automatic 3D perspective wireframe fallback if WebGL is unavailable (e.g. WebKit2 software mode)
    if (!threeReady && bgCanvas) {
      const ctx3 = bgCanvas.getContext("2d");
      const rs = () => { bgCanvas.width = window.innerWidth; bgCanvas.height = window.innerHeight; };
      window.addEventListener("resize", rs);
      rs();
      const pts = [];
      for (let u = 0; u < Math.PI * 2; u += 0.28) {
        for (let v = 0; v < Math.PI * 2; v += 0.45) {
          const R = 1.75, r = 0.62;
          pts.push([(R + r * Math.cos(v)) * Math.cos(u), (R + r * Math.cos(v)) * Math.sin(u), r * Math.sin(v)]);
        }
      }
      let ang = 0;
      const drawSoft3d = () => {
        const w = bgCanvas.width, h = bgCanvas.height;
        ctx3.clearRect(0, 0, w, h);
        boostSpin *= 0.94;
        ang += 0.013 + boostSpin;
        const ca = Math.cos(ang + mouseX * 0.6), sa = Math.sin(ang + mouseX * 0.6);
        const cb = Math.cos(ang * 0.7 + mouseY * 0.6), sb = Math.sin(ang * 0.7 + mouseY * 0.6);
        const cx = w * 0.74, cy = h * 0.42 - scrollRatio * 90;
        for (let i = 0; i < pts.length; i++) {
          const [x0, y0, z0] = pts[i];
          const x1 = x0 * ca - z0 * sa, z1 = x0 * sa + z0 * ca;
          const y2 = y0 * cb - z1 * sb, z2 = y0 * sb + z1 * cb;
          const depth = 4.6 / Math.max(1.2, 4.6 - z2);
          ctx3.fillStyle = i % 3 === 0 ? "rgba(236,72,153,0.48)" : "rgba(34,211,238,0.52)";
          ctx3.beginPath();
          ctx3.arc(cx + x1 * 112 * depth, cy + y2 * 112 * depth, Math.max(1.3, 2.4 * depth), 0, Math.PI * 2);
          ctx3.fill();
        }
        requestAnimationFrame(drawSoft3d);
      };
      drawSoft3d();
    }
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot3dScene);
  else boot3dScene();

  // ── 2. Magnetic 3D Card Parallax Tilt ──────────────────────────────────────
  function bindCardTilt() {
    document.querySelectorAll(".card, .hero").forEach((card) => {
      if (card.dataset.tiltBound) return;
      card.dataset.tiltBound = "1";
      card.addEventListener("pointermove", (e) => {
        if (window.innerWidth < 760) return;
        const r = card.getBoundingClientRect();
        const px = (e.clientX - r.left) / Math.max(1, r.width) - 0.5;
        const py = (e.clientY - r.top) / Math.max(1, r.height) - 0.5;
        card.style.transform = `perspective(1200px) rotateX(${(-py * 3.2).toFixed(2)}deg) rotateY(${(px * 3.8).toFixed(2)}deg)`;
      }, { passive: true });
      card.addEventListener("pointerleave", () => {
        card.style.transform = "";
      }, { passive: true });
    });
  }
  window.bindOmniTilt = bindCardTilt;
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", bindCardTilt);
  else bindCardTilt();

  // ── 3. 60FPS Neon Shockwave & Particle Bursts on Every Tap ─────────────────
  if (fxCtx) {
    const ripples = [], sparks = [];
    const rFx = () => { fxCanvas.width = window.innerWidth; fxCanvas.height = window.innerHeight; };
    window.addEventListener("resize", rFx);
    rFx();

    const burst = (x, y, color = "#22d3ee", count = 18) => {
      ripples.push({ x, y, r: 6, alpha: 0.96, color });
      ripples.push({ x, y, r: 2, alpha: 0.65, color: "#ec4899" });
      for (let i = 0; i < count; i++) {
        const a = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.3;
        const sp = 2.6 + Math.random() * 5.6;
        sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, sz: 1.8 + Math.random() * 2.6, color });
      }
      boostSpin = Math.min(0.1, boostSpin + 0.03);
    };
    window.spawnOmniFx = burst;

    const tickFx = () => {
      fxCtx.clearRect(0, 0, fxCanvas.width, fxCanvas.height);
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += 3.8; rp.alpha -= 0.044;
        if (rp.alpha <= 0) { ripples.splice(i, 1); continue; }
        fxCtx.beginPath();
        fxCtx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        fxCtx.strokeStyle = rp.color;
        fxCtx.globalAlpha = rp.alpha;
        fxCtx.lineWidth = 2.4;
        fxCtx.stroke();
      }
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i];
        s.x += s.vx; s.y += s.vy; s.vx *= 0.92; s.vy *= 0.92; s.life -= 0.04;
        if (s.life <= 0) { sparks.splice(i, 1); continue; }
        fxCtx.globalAlpha = s.life;
        fxCtx.fillStyle = s.color;
        fxCtx.beginPath();
        fxCtx.arc(s.x, s.y, s.sz, 0, Math.PI * 2);
        fxCtx.fill();
      }
      fxCtx.globalAlpha = 1;
      requestAnimationFrame(tickFx);
    };
    tickFx();

    document.addEventListener("pointerdown", (e) => {
      burst(e.clientX, e.clientY, e.target?.closest(".btn.pink") ? "#ec4899" : "#22d3ee", 16);
    }, { passive: true });
  }
})();
