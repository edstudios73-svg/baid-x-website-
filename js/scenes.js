/* How it works and Who it's for, told the same way as the film above them (js/film.js):
   a sticky screen-high stage that holds while you scroll. Each step or role is one scene:
   its icon draws itself in glowing white lines on the black grid (like the floor plan),
   the heading comes in word by word, the line under it fades up, then it clears for the
   next. The app's landing_scenes.dart draws the same icons with the same timing; keep the
   two in step. Reduced motion shows every scene in order, finished. */
(() => {
  // Icons on a 24 box: ["p", x1, y1, x2, y2, ...] polyline, ["c", cx, cy, r] circle,
  // ["a", cx, cy, r, from, to] arc in degrees (y down), ["r", x, y, w, h, radius] rectangle.
  const ICONS = {
    search: [["c", 10.5, 10.5, 6.5], ["p", 15.2, 15.2, 20.5, 20.5]],
    escrow: [["r", 5, 10.5, 14, 10, 2], ["p", 8, 10.5, 8, 8], ["a", 12, 8, 4, 180, 360], ["p", 16, 8, 16, 10.5], ["p", 12, 14.5, 12, 16.5]],
    paid: [["r", 3.5, 6, 17, 13, 2.5], ["p", 3.5, 10, 20.5, 10], ["p", 8.5, 14.5, 10.5, 16.5, 14.5, 12.5]],
    worker: [["p", 5, 20, 5, 18.5], ["a", 9.5, 18.5, 4.5, 180, 270], ["p", 9.5, 14, 14.5, 14], ["a", 14.5, 18.5, 4.5, 270, 360], ["p", 19, 18.5, 19, 20], ["c", 12, 8, 3.5], ["p", 8, 6, 16, 6]],
    company: [["p", 4, 20, 4, 6, 11, 3, 11, 20], ["p", 11, 20, 20, 20, 20, 10, 11, 7], ["p", 7, 9, 8, 9], ["p", 7, 13, 8, 13], ["p", 7, 17, 8, 17], ["p", 15, 13, 16, 13], ["p", 15, 17, 16, 17]],
    manager: [["r", 5, 4, 14, 17, 2], ["p", 9, 4, 9, 3, 15, 3, 15, 4], ["p", 9, 11, 15, 11], ["p", 9, 15, 13, 15]],
    supplier: [["p", 3, 7, 14, 7, 14, 16, 3, 16, 3, 7], ["p", 14, 10, 18, 10, 21, 13, 21, 16, 14, 16], ["c", 7, 18, 1.7], ["c", 17, 18, 1.7]],
    client: [["p", 4, 11, 12, 4.5, 20, 11], ["p", 6, 9.5, 6, 20, 18, 20, 18, 9.5], ["p", 10, 20, 10, 15, 14, 15, 14, 20]],
  };
  const PER = 0.35; // each scene holds the screen for about a third of a viewport height of scrolling

  const clamp = (v, a = 0, b = 1) => Math.max(a, Math.min(b, v));
  const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
  const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const NS = "http://www.w3.org/2000/svg";

  const shape = (s) => {
    const el = (tag, at) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); return e; };
    if (s[0] === "c") return el("circle", { cx: s[1], cy: s[2], r: s[3] });
    if (s[0] === "r") return el("rect", { x: s[1], y: s[2], width: s[3], height: s[4], rx: s[5] });
    if (s[0] === "a") {
      const [, cx, cy, r, a0, a1] = s, p = (a) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
      const [x0, y0] = p(a0), [x1, y1] = p(a1);
      return el("path", { d: `M${x0} ${y0}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1} ${y1}` });
    }
    const pts = s.slice(1); let d = `M${pts[0]} ${pts[1]}`;
    for (let i = 2; i < pts.length; i += 2) d += `L${pts[i]} ${pts[i + 1]}`;
    return el("path", { d });
  };
  const drawing = (name) => {
    const svg = document.createElementNS(NS, "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true");
    // a soft wide pass under a crisp line, the same glow as the plan at the end of the film
    for (const cls of ["glow", "line"]) {
      const g = document.createElementNS(NS, "g"); g.setAttribute("class", cls);
      ICONS[name].forEach((s) => { const e = shape(s); e.setAttribute("pathLength", "1"); g.appendChild(e); });
      svg.appendChild(g);
    }
    return svg;
  };

  document.querySelectorAll("[data-scenes]").forEach((sec) => {
    const caps = [...sec.querySelectorAll("[data-scene]")], n = caps.length;
    const art = sec.querySelector(".art"), dots = sec.querySelector(".dots");
    const arts = caps.map((c) => { const s = drawing(c.dataset.scene); art.appendChild(s); return s; });
    caps.forEach((c) => c.querySelectorAll("[data-words]").forEach((el) => {
      el.innerHTML = el.textContent.trim().split(/\s+/).map((w) => `<span class="w">${w}</span>`).join(" ");
    }));
    const marks = caps.map(() => { const i = document.createElement("i"); dots.appendChild(i); return i; });
    if (calm) { sec.classList.add("calm"); return; }
    sec.style.setProperty("--scenes", n);

    // scene i owns [i / n, (i + 1) / n] of the section's travel; the first starts as the stage arrives
    function frame(t) {
      caps.forEach((c, i) => {
        const a = i === 0 ? -0.2 : i / n, b = (i + 1) / n;
        const out = i === n - 1 ? 1 : 1 - clamp((t - (b - 0.04)) / 0.04);
        const local = clamp((t - a) / ((b - a) * 0.45));
        const ws = c.querySelectorAll(".w"), k = ws.length;
        ws.forEach((w, j) => { const o = clamp((local * (k + 2) - j) / 2); w.style.opacity = o; w.style.transform = `translateY(${(10 * (1 - o)).toFixed(1)}px)`; });
        c.querySelectorAll(":scope > :not(h2)").forEach((el) => { el.style.opacity = clamp((local - 0.6) / 0.4); });
        const on = t >= a - 0.01 && out > 0;
        c.style.opacity = t < a ? 0 : out; c.style.visibility = on ? "" : "hidden";
        c.style.pointerEvents = on && local > 0.6 ? "auto" : "none";
        const draw = smooth(a, a + (b - a) * 0.5, t);
        arts[i].style.setProperty("--draw", (1 - draw).toFixed(4));
        arts[i].style.opacity = t < a ? 0 : out;
        arts[i].style.transform = `scale(${(0.92 + 0.08 * draw).toFixed(4)})`;
        marks[i].classList.toggle("on", on);
      });
    }
    const through = () => { const r = sec.getBoundingClientRect(), span = r.height - innerHeight; return span > 0 ? clamp(-r.top / span, -0.2, 1) : 0; };
    let shown = -0.2, goal = -0.2, gliding = false;
    const glide = () => {
      shown += (goal - shown) * 0.45; // the film's quick catch-up
      if (Math.abs(goal - shown) < 0.0005) shown = goal;
      frame(shown);
      gliding = shown !== goal;
      if (gliding) requestAnimationFrame(glide);
    };
    const paint = () => { goal = through(); if (!gliding) { gliding = true; requestAnimationFrame(glide); } };
    addEventListener("scroll", paint, { passive: true });
    addEventListener("resize", paint);
    frame(shown); paint();
    sec.bxFrame = (t) => { goal = shown = t; frame(t); }; // for screenshots and tests
  });
})();
