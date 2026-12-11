/* BAID X landing film: one continuous scene driven by scroll, the same as the app's
   lib/features/directory/presentation/landing_film.dart (keep the two in step).

   A building site at dusk (solid, shaded), opening in ash and turning black and white
   within a second of loading. A line of light scans down it and leaves a
   white wireframe; the floors lift apart into an exploded view with glass panels, come
   back together, and the camera settles over the ground floor plan in glowing white
   lines on black. Captions come in word by word over each part. The model comes from
   js/film-data.js (scripts/build-film.py). Nothing moves on its own; reduced motion shows
   the opening frame and every caption. */
(() => {
  const D = window.BX_FILM, film = document.getElementById("lpFilm");
  if (!D || !film) return;
  const canvas = film.querySelector("canvas"), ctx = canvas.getContext("2d");
  const caps = [...film.querySelectorAll("[data-cap]")], hint = film.querySelector(".hint");
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;

  /* ---------- timing (shared with the app) ---------- */
  // Camera keys: progress, yaw (deg), pitch (deg), distance (m), target height (m), target x (m)
  const KEYS = [[0, 38, 10, 36, 5.5, 7.5], [0.25, 24, 16, 28, 5, 7], [0.5, -6, 22, 31, 7.5, 6], [0.75, -30, 34, 26, 3, 5.5], [1, -40, 89, 24, 0, 5]];
  const mixes = (t) => ({
    solid: 1 - smooth(0.16, 0.32, t),
    wire: smooth(0.14, 0.28, t) * (1 - smooth(0.8, 0.9, t)),
    glow: smooth(0.12, 0.15, t) * (1 - smooth(0.33, 0.37, t)),
    glass: smooth(0.36, 0.48, t) * (1 - smooth(0.66, 0.78, t)),
    explode: smooth(0.38, 0.54, t) * (1 - smooth(0.62, 0.78, t)),
    plan: smooth(0.78, 0.92, t),
  });
  // Captions: [in, out]; the first is the opening screen and is shown on load, the last
  // stays on over the finished plan.
  const CAPS = [[-1, 0.1], [0.19, 0.42], [0.47, 0.7], [0.74, 0.88], [0.9, 1.08]];

  const camera = (t) => {
    let i = 0;
    while (i < KEYS.length - 2 && t > KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1], u = smooth(a[0], b[0], t);
    return { yaw: mix(a[1], b[1], u), pitch: mix(a[2], b[2], u), dist: mix(a[3], b[3], u), ty: mix(a[4], b[4], u), tx: mix(a[5], b[5], u) };
  };

  /* ---------- which floor each piece belongs to, for the exploded view ---------- */
  // 0 = ground slab and everything off the building (scaffold, crane), 1 = ground floor,
  // 2 = first floor slab and upper floor, 3 = roof beams. Each level lifts 2.6 m more.
  const E = D.edges, F = D.faces, P = D.plan;
  const level = (x, y, z) => (x < -0.45 || x > 10.45 || z < -0.45 || z > 7.45 || y < 0.25 ? 0 : y < 3.2 ? 1 : y < 6 ? 2 : 3);
  const eLv = E.map((e) => level((e[0] + e[3]) / 2, (e[1] + e[4]) / 2, (e[2] + e[5]) / 2));
  const fLv = F.map((q) => level((q[0] + q[3] + q[6] + q[9]) / 4, (q[1] + q[4] + q[7] + q[10]) / 4, (q[2] + q[5] + q[8] + q[11]) / 4));
  const LIFT = 2.6;

  /* ---------- the opening: ash to black and white ----------
     The first screen opens in ash (a grey dusk sky over a grey shaded building) and, within
     a second of loading, moves by itself to the landing's black and white: the sky goes
     black, the building darkens and its edges turn to white lines. bw runs 0 -> 1. */
  const BW_DELAY = 250, BW_TIME = 900;
  let bw = calm ? 1 : 0;

  /* ---------- drawing ---------- */
  let W = 0, H = 0, dpr = 1;
  const size = () => {
    dpr = Math.min(2, devicePixelRatio || 1);
    const r = canvas.getBoundingClientRect();
    W = r.width; H = r.height;
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  };

  function frame(t) {
    if (!W) return;
    const m = mixes(t), cam = camera(t), wide = W > H * 1.1;
    const yaw = (cam.yaw * Math.PI) / 180, pitch = (cam.pitch * Math.PI) / 180;
    const tgt = [cam.tx, cam.ty, 3.5];
    const eye = [tgt[0] + cam.dist * Math.cos(pitch) * Math.sin(yaw), tgt[1] + cam.dist * Math.sin(pitch), tgt[2] + cam.dist * Math.cos(pitch) * Math.cos(yaw)];
    let f = [tgt[0] - eye[0], tgt[1] - eye[1], tgt[2] - eye[2]];
    const fl = Math.hypot(...f); f = f.map((v) => v / fl);
    // straight down: keep "up" pointing into the plot so the plan reads the right way round
    const up = Math.abs(f[1]) > 0.98 ? [0, 0, -1] : [0, 1, 0];
    let r = [f[1] * up[2] - f[2] * up[1], f[2] * up[0] - f[0] * up[2], f[0] * up[1] - f[1] * up[0]];
    const rl = Math.hypot(...r); r = r.map((v) => v / rl);
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const focal = Math.min(W * 1.15, H * 1.1);
    const cx = wide ? W * 0.68 : W * 0.5, cy = wide ? H * 0.5 : H * 0.38;
    const view = (x, y, z) => { const dx = x - eye[0], dy = y - eye[1], dz = z - eye[2]; return [dx * r[0] + dy * r[1] + dz * r[2], dx * u[0] + dy * u[1] + dz * u[2], dx * f[0] + dy * f[1] + dz * f[2]]; };
    const screen = (v) => [cx + (v[0] / v[2]) * focal, cy - (v[1] / v[2]) * focal];
    const NEAR = 0.5;
    const seg = (a, b) => { // a line clipped to the near plane, in screen space, or null
      let p = view(a[0], a[1], a[2]), q = view(b[0], b[1], b[2]);
      if (p[2] < NEAR && q[2] < NEAR) return null;
      if (p[2] < NEAR || q[2] < NEAR) {
        const s = (NEAR - p[2]) / (q[2] - p[2]), c = [p[0] + (q[0] - p[0]) * s, p[1] + (q[1] - p[1]) * s, NEAR];
        if (p[2] < NEAR) p = c; else q = c;
      }
      return [screen(p), screen(q)];
    };

    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // background: ash dusk -> black (on load, then as the film moves on)
    const ash = m.solid * (1 - bw);
    ctx.globalAlpha = 1; ctx.fillStyle = "#060606"; ctx.fillRect(0, 0, W, H);
    if (ash > 0.01) {
      const hy = cy - focal * Math.tan(pitch);
      const g = ctx.createLinearGradient(0, 0, 0, H);
      const h = clamp(hy / H, 0.02, 0.98);
      g.addColorStop(0, "#1c1d20"); g.addColorStop(h * 0.7, "#2f3034"); g.addColorStop(h, "#5d5e63"); g.addColorStop(Math.min(1, h + 0.02), "#1a1a1c"); g.addColorStop(1, "#0b0b0c");
      ctx.globalAlpha = ash; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const pool = ctx.createRadialGradient(W * 0.3, hy, 0, W * 0.3, hy, Math.max(W, H) * 0.6);
      pool.addColorStop(0, "rgba(255,255,255,0.16)"); pool.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = pool; ctx.fillRect(0, 0, W, H);
    }
    const inkCol = "#ffffff";

    // ground grid
    const gridA = (0.06 + 0.14 * bw) * m.solid + 0.24 * m.wire + 0.12 * m.plan;
    if (gridA > 0.01) {
      ctx.globalAlpha = gridA; ctx.strokeStyle = inkCol; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = -14; x <= 30; x += 2) { const s = seg([x, 0, -14], [x, 0, 22]); if (s) { ctx.moveTo(...s[0]); ctx.lineTo(...s[1]); } }
      for (let z = -14; z <= 22; z += 2) { const s = seg([-14, 0, z], [30, 0, z]); if (s) { ctx.moveTo(...s[0]); ctx.lineTo(...s[1]); } }
      ctx.stroke();
    }

    // solid faces, far to near, lit from the low sun on the left; in the exploded view the
    // same faces come back as faint glass panels
    if (m.solid > 0.01 || m.glass > 0.01) {
      const L = [-0.55, 0.62, 0.56], list = [];
      F.forEach((q, fi) => {
        const o = fLv[fi] * LIFT * m.explode;
        const vs = [view(q[0], q[1] + o, q[2]), view(q[3], q[4] + o, q[5]), view(q[6], q[7] + o, q[8]), view(q[9], q[10] + o, q[11])];
        if (vs.some((v) => v[2] < NEAR)) return;
        const ax = q[3] - q[0], ay = q[4] - q[1], az = q[5] - q[2], bx = q[9] - q[0], by = q[10] - q[1], bz = q[11] - q[2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        // face the camera so either winding lights the same
        const mx = (q[0] + q[6]) / 2 - eye[0], my = (q[1] + q[7]) / 2 - eye[1], mz = (q[2] + q[8]) / 2 - eye[2];
        if (nx * mx + ny * my + nz * mz > 0) { nx = -nx; ny = -ny; nz = -nz; }
        const lit = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        list.push([(vs[0][2] + vs[1][2] + vs[2][2] + vs[3][2]) / 4, vs.map(screen), Math.round(mix(34 + lit * 150 + (ny > 0.9 ? 18 : 0), 10 + lit * 46 + (ny > 0.9 ? 6 : 0), bw)), lit]);
      });
      list.sort((a, b) => b[0] - a[0]);
      const quadPath = (s) => { ctx.beginPath(); ctx.moveTo(...s[0]); ctx.lineTo(...s[1]); ctx.lineTo(...s[2]); ctx.lineTo(...s[3]); ctx.closePath(); };
      if (m.solid > 0.01) {
        ctx.globalAlpha = m.solid;
        for (const [, s, v] of list) { ctx.fillStyle = `rgb(${v},${v},${v + 3})`; quadPath(s); ctx.fill(); }
      }
      if (m.glass > 0.01) {
        ctx.fillStyle = "#ffffff";
        for (const [, s, , lit] of list) { ctx.globalAlpha = m.glass * (0.05 + 0.13 * lit); quadPath(s); ctx.fill(); }
      }
    }

    // wireframe, lifted floor by floor in the exploded view
    const wireA = (0.14 + 0.62 * bw) * m.solid + 0.85 * m.wire;
    const scanY = mix(8.5, -0.5, clamp((t - 0.14) / 0.2)); // the line of light, top to bottom
    if (wireA > 0.01 || m.glow > 0.01) {
      const glow = [[], [], []];
      ctx.globalAlpha = wireA; ctx.strokeStyle = m.solid > 0.5 && bw < 0.5 ? "#d9d9dc" : inkCol; ctx.lineWidth = 1; ctx.beginPath();
      E.forEach((e, i) => {
        const o = eLv[i] * LIFT * m.explode;
        const sg = seg([e[0], e[1] + o, e[2]], [e[3], e[4] + o, e[5]]);
        if (!sg) return;
        ctx.moveTo(...sg[0]); ctx.lineTo(...sg[1]);
        if (m.glow > 0.01) { const d = Math.abs((e[1] + e[4]) / 2 - scanY); if (d < 1) glow[Math.min(2, Math.floor((1 - d) * 3))].push(sg); }
      });
      if (wireA > 0.01) ctx.stroke();
      glow.forEach((b, k) => {
        if (!b.length) return;
        ctx.globalAlpha = m.glow * (0.35 + k * 0.32); ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 2; ctx.beginPath();
        for (const sg of b) { ctx.moveTo(...sg[0]); ctx.lineTo(...sg[1]); }
        ctx.stroke();
      });
    }

    // the ground floor plan, settling in glowing white lines on the black
    if (m.plan > 0.01) {
      const lines = [];
      for (const l of P) { const s = seg([l[0], 0.02, l[1]], [l[2], 0.02, l[3]]); if (s) lines.push(s); }
      ctx.strokeStyle = inkCol;
      [[5, 0.12], [1.4, 1]].forEach(([w, a]) => {
        ctx.globalAlpha = m.plan * a; ctx.lineWidth = w; ctx.beginPath();
        for (const s of lines) { ctx.moveTo(...s[0]); ctx.lineTo(...s[1]); }
        ctx.stroke();
      });
    }
    ctx.globalAlpha = 1;
  }

  /* ---------- captions ---------- */
  caps.forEach((c) => {
    c.querySelectorAll("[data-words]").forEach((el) => {
      el.innerHTML = el.textContent.trim().split(/\s+/).map((w) => `<span class="w">${w}</span>`).join(" ");
    });
  });
  function captions(t) {
    caps.forEach((c, i) => {
      const [a, b] = CAPS[i];
      const out = 1 - clamp((t - (b - 0.04)) / 0.04);
      if (i === 0) {
        c.style.opacity = out; c.style.transform = `translateY(${(-24 * (1 - out)).toFixed(1)}px)`;
        c.style.pointerEvents = out > 0.5 ? "" : "none";
        if (hint) hint.style.opacity = out;
        return;
      }
      const local = calm ? 1 : clamp((t - a) / ((b - a) * 0.45));
      const ws = c.querySelectorAll(".w"), n = ws.length;
      ws.forEach((w, j) => { const o = clamp((local * (n + 2) - j) / 2); w.style.opacity = o; w.style.transform = `translateY(${(10 * (1 - o)).toFixed(1)}px)`; });
      const sub = c.querySelector("p"); if (sub) sub.style.opacity = clamp((local - 0.6) / 0.4);
      c.style.opacity = calm ? 1 : (t < a ? 0 : out);
      c.style.visibility = !calm && (t < a - 0.01 || out <= 0) ? "hidden" : "";
    });
  }

  /* ---------- scroll ---------- */
  const through = (el) => { const r = el.getBoundingClientRect(), span = r.height - innerHeight; return span > 0 ? clamp(-r.top / span) : 0; };
  let shown = 0, goal = 0, gliding = false;
  const glide = () => {
    shown += (goal - shown) * 0.45; // a short catch-up, quick enough that the scroll never feels slow
    if (Math.abs(goal - shown) < 0.0005) shown = goal;
    frame(shown); captions(shown);
    gliding = shown !== goal;
    if (gliding) requestAnimationFrame(glide);
  };
  const live = () => film.closest(".screen")?.classList.contains("active") !== false;
  const paint = () => {
    if (!live()) return;
    goal = calm ? 0 : through(film);
    if (calm) { shown = goal; frame(0); captions(0); return; }
    if (!gliding) { gliding = true; requestAnimationFrame(glide); }
  };
  addEventListener("scroll", paint, { passive: true });
  addEventListener("resize", () => { size(); frame(shown); paint(); });
  size(); frame(0); captions(0); paint();
  if (!calm) {
    const start = performance.now() + BW_DELAY;
    const turn = (now) => {
      bw = smooth(0, 1, (now - start) / BW_TIME);
      if (live()) frame(shown);
      if (bw < 1) requestAnimationFrame(turn);
    };
    requestAnimationFrame(turn);
  }
  window.BX_FILM_FRAME = (t, b = bw) => { bw = b; goal = shown = t; frame(t); captions(t); }; // for screenshots and tests
})();
