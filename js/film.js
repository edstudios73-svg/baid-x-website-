/* BAID X landing film: one continuous scene driven by scroll, the same as the app's
   lib/features/directory/presentation/landing_film.dart (keep the two in step).

   A building site at dusk (solid, shaded) turns into a white wireframe, then into points
   with a light sweep, then settles as the ground floor plan on white paper. Captions come
   in word by word over each part. Then one sentence darkens word by word, and four feature
   panels draw themselves as they come into view. The model and drawings come from
   js/film-data.js (scripts/build-film.py). Nothing moves on its own; reduced motion shows
   the opening frame and the finished text and drawings. */
(() => {
  const D = window.BX_FILM, film = document.getElementById("lpFilm");
  if (!D || !film) return;
  const canvas = film.querySelector("canvas"), ctx = canvas.getContext("2d");
  const caps = [...film.querySelectorAll("[data-cap]")], hint = film.querySelector(".hint");
  const say = document.getElementById("lpSay"), sayP = say && say.querySelector("p");
  if (sayP && !sayP.querySelector(".w")) sayP.innerHTML = sayP.textContent.trim().split(/\s+/).map((w) => `<span class="w">${w}</span>`).join(" ");
  const sayWords = say ? [...say.querySelectorAll(".w")] : [];
  const feats = [...document.querySelectorAll("[data-feat]")];
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const mix = (a, b, t) => a + (b - a) * t;
  const hash = (i) => { const s = Math.sin(i * 12.9898) * 43758.5453; return s - Math.floor(s); };

  /* ---------- timing (shared with the app) ---------- */
  // Camera keys: progress, yaw (deg), pitch (deg), distance (m), target height (m), target x (m)
  const KEYS = [[0, 38, 10, 36, 5.5, 7.5], [0.25, 24, 16, 28, 5, 7], [0.5, -6, 20, 22, 4.5, 6], [0.75, -30, 34, 26, 3, 5.5], [1, -40, 89, 24, 0, 5]];
  const mixes = (t) => ({
    solid: 1 - smooth(0.16, 0.32, t),
    wire: smooth(0.14, 0.28, t) * (1 - smooth(0.48, 0.6, t)),
    points: smooth(0.46, 0.58, t) * (1 - smooth(0.8, 0.9, t)),
    scatter: smooth(0.56, 0.7, t) * (1 - smooth(0.72, 0.84, t)),
    plan: smooth(0.8, 0.94, t),
    paper: smooth(0.86, 0.98, t),
  });
  // Captions: [in, out]; the first is the opening screen and is shown on load.
  const CAPS = [[-1, 0.1], [0.19, 0.42], [0.47, 0.7], [0.74, 0.88]];

  const camera = (t) => {
    let i = 0;
    while (i < KEYS.length - 2 && t > KEYS[i + 1][0]) i++;
    const a = KEYS[i], b = KEYS[i + 1], u = smooth(a[0], b[0], t);
    return { yaw: mix(a[1], b[1], u), pitch: mix(a[2], b[2], u), dist: mix(a[3], b[3], u), ty: mix(a[4], b[4], u), tx: mix(a[5], b[5], u) };
  };

  /* ---------- points sampled along the edges, once ---------- */
  const E = D.edges, F = D.faces, P = D.plan;
  let total = 0;
  for (const e of E) total += Math.hypot(e[3] - e[0], e[4] - e[1], e[5] - e[2]);
  const gap = total / 4500, pts = [];
  E.forEach((e) => {
    const L = Math.hypot(e[3] - e[0], e[4] - e[1], e[5] - e[2]), n = Math.max(1, Math.round(L / gap));
    for (let k = 0; k < n; k++) {
      const f = (k + 0.5) / n, i = pts.length;
      const th = hash(i) * Math.PI * 2, ph = hash(i + 7.3) * Math.PI - Math.PI / 2;
      pts.push([e[0] + (e[3] - e[0]) * f, e[1] + (e[4] - e[1]) * f, e[2] + (e[5] - e[2]) * f, Math.cos(th) * Math.cos(ph), Math.sin(ph), Math.sin(th) * Math.cos(ph), 0.35 + 0.65 * hash(i + 3.1)]);
    }
  });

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
    film.style.setProperty("--paper", m.paper.toFixed(3)); // the caption shade fades on the paper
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
    // background: dusk -> black -> paper
    ctx.globalAlpha = 1; ctx.fillStyle = "#060606"; ctx.fillRect(0, 0, W, H);
    if (m.solid > 0.01) {
      const hy = cy - focal * Math.tan(pitch);
      const g = ctx.createLinearGradient(0, 0, 0, H);
      const h = clamp(hy / H, 0.02, 0.98);
      g.addColorStop(0, "#1c1d20"); g.addColorStop(h * 0.7, "#2f3034"); g.addColorStop(h, "#5d5e63"); g.addColorStop(Math.min(1, h + 0.02), "#1a1a1c"); g.addColorStop(1, "#0b0b0c");
      ctx.globalAlpha = m.solid; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const pool = ctx.createRadialGradient(W * 0.3, hy, 0, W * 0.3, hy, Math.max(W, H) * 0.6);
      pool.addColorStop(0, "rgba(255,255,255,0.16)"); pool.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = pool; ctx.fillRect(0, 0, W, H);
    }
    if (m.paper > 0.001) { ctx.globalAlpha = m.paper; ctx.fillStyle = "#f4f4f2"; ctx.fillRect(0, 0, W, H); }
    const ink = Math.round(mix(255, 14, m.paper)), inkCol = `rgb(${ink},${ink},${ink})`;

    // ground grid
    const gridA = 0.06 * m.solid + 0.28 * m.wire + 0.14 * m.points + 0.1 * m.plan * (1 - m.paper * 0.4);
    if (gridA > 0.01) {
      ctx.globalAlpha = gridA; ctx.strokeStyle = inkCol; ctx.lineWidth = 1; ctx.beginPath();
      for (let x = -14; x <= 30; x += 2) { const s = seg([x, 0, -14], [x, 0, 22]); if (s) { ctx.moveTo(...s[0]); ctx.lineTo(...s[1]); } }
      for (let z = -14; z <= 22; z += 2) { const s = seg([-14, 0, z], [30, 0, z]); if (s) { ctx.moveTo(...s[0]); ctx.lineTo(...s[1]); } }
      ctx.stroke();
    }

    // solid faces, far to near, lit from the low sun on the left
    if (m.solid > 0.01) {
      const L = [-0.55, 0.62, 0.56], list = [];
      for (const q of F) {
        const vs = [view(q[0], q[1], q[2]), view(q[3], q[4], q[5]), view(q[6], q[7], q[8]), view(q[9], q[10], q[11])];
        if (vs.some((v) => v[2] < NEAR)) continue;
        const ax = q[3] - q[0], ay = q[4] - q[1], az = q[5] - q[2], bx = q[9] - q[0], by = q[10] - q[1], bz = q[11] - q[2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const nl = Math.hypot(nx, ny, nz) || 1; nx /= nl; ny /= nl; nz /= nl;
        // face the camera so either winding lights the same
        const mx = (q[0] + q[6]) / 2 - eye[0], my = (q[1] + q[7]) / 2 - eye[1], mz = (q[2] + q[8]) / 2 - eye[2];
        if (nx * mx + ny * my + nz * mz > 0) { nx = -nx; ny = -ny; nz = -nz; }
        const lit = Math.max(0, nx * L[0] + ny * L[1] + nz * L[2]);
        list.push([(vs[0][2] + vs[1][2] + vs[2][2] + vs[3][2]) / 4, vs.map(screen), Math.round(34 + lit * 150 + (ny > 0.9 ? 18 : 0))]);
      }
      list.sort((a, b) => b[0] - a[0]);
      ctx.globalAlpha = m.solid;
      for (const [, s, v] of list) {
        ctx.fillStyle = `rgb(${v},${v},${v + 3})`; ctx.beginPath();
        ctx.moveTo(...s[0]); ctx.lineTo(...s[1]); ctx.lineTo(...s[2]); ctx.lineTo(...s[3]); ctx.closePath(); ctx.fill();
      }
    }

    // wireframe
    const wireA = 0.14 * m.solid + 0.9 * m.wire;
    if (wireA > 0.01) {
      ctx.globalAlpha = wireA; ctx.strokeStyle = m.solid > 0.5 ? "#d9d9dc" : inkCol; ctx.lineWidth = 1; ctx.beginPath();
      for (const e of E) { const s = seg([e[0], e[1], e[2]], [e[3], e[4], e[5]]); if (s) { ctx.moveTo(...s[0]); ctx.lineTo(...s[1]); } }
      ctx.stroke();
    }

    // points with a light sweep
    if (m.points > 0.01) {
      const sweep = W * (-0.2 + 1.4 * clamp((t - 0.52) / 0.26)), band = W * 0.09, k = m.scatter * 2.4;
      const buckets = [[], [], [], []];
      for (const p of pts) {
        const v = view(p[0] + p[3] * k, p[1] + p[4] * k, p[2] + p[5] * k);
        if (v[2] < NEAR) continue;
        const s = screen(v);
        const a = p[6] * (0.4 + 0.6 * Math.exp(-(((s[0] - sweep) / band) ** 2)));
        buckets[Math.min(3, Math.floor(a * 4))].push(s);
      }
      ctx.fillStyle = inkCol;
      buckets.forEach((b, i) => { ctx.globalAlpha = m.points * (0.25 + i * 0.25); for (const s of b) ctx.fillRect(s[0] - 0.8, s[1] - 0.8, 1.6, 1.6); });
    }

    // the ground floor plan, settling onto the paper
    if (m.plan > 0.01) {
      ctx.globalAlpha = m.plan; ctx.strokeStyle = inkCol; ctx.lineWidth = 1.3; ctx.beginPath();
      for (const l of P) { const s = seg([l[0], 0.02, l[1]], [l[2], 0.02, l[3]]); if (s) { ctx.moveTo(...s[0]); ctx.lineTo(...s[1]); } }
      ctx.stroke();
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

  /* ---------- the sentence and the feature panels ---------- */
  function sentence(p) {
    const n = sayWords.length;
    sayWords.forEach((w, i) => { const o = calm ? 1 : clamp(p * (n + 4) - i - 1, 0, 1); const v = Math.round(mix(200, 12, o)); w.style.color = `rgb(${v},${v},${v - 2})`; });
  }
  feats.forEach((el) => {
    const d = D.drawings[+el.dataset.feat], svg = el.querySelector("svg");
    if (!d || !svg) return;
    const NS = "http://www.w3.org/2000/svg";
    d.lines.forEach((pl) => {
      const p = document.createElementNS(NS, "polyline");
      p.setAttribute("points", pl.map((q) => q.join(",")).join(" "));
      let len = 0; for (let i = 1; i < pl.length; i++) len += Math.hypot(pl[i][0] - pl[i - 1][0], pl[i][1] - pl[i - 1][1]);
      p.style.strokeDasharray = `${len.toFixed(1)} ${len.toFixed(1)}`; p.dataset.len = len.toFixed(1);
      svg.appendChild(p);
    });
    d.labels.forEach(([x, y, txt]) => { if (!txt) return; const t = document.createElementNS(NS, "text"); t.setAttribute("x", x); t.setAttribute("y", y); t.textContent = txt; svg.appendChild(t); });
  });
  function panels() {
    feats.forEach((el) => {
      const r = el.getBoundingClientRect(), p = calm ? 1 : clamp((innerHeight - r.top) / (innerHeight * 0.75));
      const lines = el.querySelectorAll("polyline"), n = lines.length;
      lines.forEach((l, i) => { const o = clamp(p * (n + 3) / n * 1.15 - i / n * 1.1 - 0.05, 0, 1); l.style.strokeDashoffset = (+l.dataset.len * (1 - o)).toFixed(1); });
      el.querySelectorAll("text").forEach((tx) => { tx.style.opacity = clamp((p - 0.82) / 0.15); });
    });
  }

  /* ---------- scroll ---------- */
  const through = (el) => { const r = el.getBoundingClientRect(), span = r.height - innerHeight; return span > 0 ? clamp(-r.top / span) : 0; };
  let shown = 0, goal = 0, gliding = false;
  const glide = () => {
    shown += (goal - shown) * 0.18;
    if (Math.abs(goal - shown) < 0.0005) shown = goal;
    frame(shown); captions(shown);
    gliding = shown !== goal;
    if (gliding) requestAnimationFrame(glide);
  };
  const live = () => film.closest(".screen")?.classList.contains("active") !== false;
  const paint = () => {
    if (!live()) return;
    goal = calm ? 0 : through(film);
    if (say) sentence(through(say));
    panels();
    if (calm) { shown = goal; frame(0); captions(0); return; }
    if (!gliding) { gliding = true; requestAnimationFrame(glide); }
  };
  addEventListener("scroll", paint, { passive: true });
  addEventListener("resize", () => { size(); frame(shown); paint(); });
  size(); frame(0); captions(0); paint();
  window.BX_FILM_FRAME = (t) => { goal = shown = t; frame(t); captions(t); }; // for screenshots and tests
})();
