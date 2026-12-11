#!/usr/bin/env python3
"""Builds the landing film's 3D site and the feature drawings, once, for both clients.

Writes js/film-data.js (website) and, when the app repo sits next to this one,
../baid-x-mobile-/lib/features/directory/presentation/film_data.dart (app), so the
website and the app draw exactly the same building, camera path and drawings.

Run after editing:  python3 scripts/build-film.py

Units are metres, y is up. The model is a two-storey frame building under construction
on a plot in Accra: slabs, columns, beams, block walls with openings, scaffolding on the
front and a tower crane. Edges are flat [x1,y1,z1,x2,y2,z2] runs; faces are quads
[x,y,z * 4]. Drawings are polylines in a 400 x 300 box plus a few labels.
"""
import json
import math
import os

R = lambda v: round(v, 2)

edges = []   # each: (x1,y1,z1,x2,y2,z2)
faces = []   # each: ((x,y,z)*4)
plan = []    # ground floor plan, 2D lines on y=0: (x1,z1,x2,z2)


def line(a, b):
    edges.append(tuple(R(v) for v in (*a, *b)))


def quad(a, b, c, d):
    faces.append(tuple(R(v) for p in (a, b, c, d) for v in p))


def box(x0, y0, z0, x1, y1, z1, solid=True):
    p = [(x, y, z) for x in (x0, x1) for y in (y0, y1) for z in (z0, z1)]
    # p index: x*4 + y*2 + z
    for i, j in [(0, 1), (2, 3), (4, 5), (6, 7), (0, 2), (1, 3), (4, 6), (5, 7), (0, 4), (1, 5), (2, 6), (3, 7)]:
        line(p[i], p[j])
    if solid:
        quad(p[0], p[1], p[3], p[2])  # x0 side
        quad(p[4], p[6], p[7], p[5])  # x1 side
        quad(p[0], p[4], p[5], p[1])  # bottom
        quad(p[2], p[3], p[7], p[6])  # top
        quad(p[0], p[2], p[6], p[4])  # z0 side
        quad(p[1], p[5], p[7], p[3])  # z1 side


# ---- building frame -------------------------------------------------------
W, D, H = 10.0, 7.0, 3.2
XS = [0, W / 3, 2 * W / 3, W]
ZS = [0, D / 2, D]
S = 0.25  # slab thickness
C = 0.15  # half column

box(-0.3, 0, -0.3, W + 0.3, S, D + 0.3)            # ground slab
box(-0.2, H, -0.2, W + 0.2, H + S, D + 0.2)        # first floor slab
for x in XS:
    for z in ZS:
        box(x - C, S, z - C, x + C, H, z + C)      # ground floor columns
        if x <= XS[2] or z == ZS[0]:
            # upper floor: the back right bay is not built yet
            box(x - C, H + S, z - C, x + C, 2 * H, z + C)
# upper beams over the built part
top = 2 * H
for z in ZS:
    for i in range(3):
        if XS[i + 1] <= XS[2] or z == ZS[0]:
            box(XS[i], top - 0.35, z - 0.12, XS[i + 1], top, z + 0.12)
for x in XS[:3]:
    for j in range(2):
        box(x - 0.12, top - 0.35, ZS[j], x + 0.12, top, ZS[j + 1])
# starter bars sticking up from the unbuilt bay
for x in (XS[3] - 0.08, XS[3] + 0.08):
    for z in (ZS[1], ZS[2]):
        line((x, H + S, z), (x, H + S + 1.1, z))


def wall(x0, z0, x1, z1, y0, y1, openings=()):
    """A block wall from (x0,z0) to (x1,z1), 0.2 thick, with openings (start, end, bottom, top) along it."""
    L = math.hypot(x1 - x0, z1 - z0)
    ux, uz = (x1 - x0) / L, (z1 - z0) / L
    nx, nz = -uz * 0.1, ux * 0.1
    cuts = sorted(openings)
    spans, a = [], 0.0
    for s, e, b, t in cuts:
        spans.append((a, s, y0, y1))
        if b > y0:
            spans.append((s, e, y0, b))
        if t < y1:
            spans.append((s, e, t, y1))
        a = e
    spans.append((a, L, y0, y1))
    for s, e, b, t in spans:
        if e - s < 0.05 or t - b < 0.05:
            continue
        ax, az = x0 + ux * s, z0 + uz * s
        bx, bz = x0 + ux * e, z0 + uz * e
        # outer face, inner face and the edges of the panel
        quad((ax + nx, b, az + nz), (bx + nx, b, bz + nz), (bx + nx, t, bz + nz), (ax + nx, t, az + nz))
        quad((ax - nx, b, az - nz), (ax - nx, t, az - nz), (bx - nx, t, bz - nz), (bx - nx, b, bz - nz))
        for (px, pz) in ((nx, nz), (-nx, -nz)):
            line((ax + px, b, az + pz), (bx + px, b, bz + pz))
            line((ax + px, t, az + pz), (bx + px, t, bz + pz))
            line((ax + px, b, az + pz), (ax + px, t, az + pz))
            line((bx + px, b, bz + pz), (bx + px, t, bz + pz))
    # plan: wall faces with gaps for doors and windows
    a = 0.0
    for s, e, b, t in cuts + [(L, L, 0, 0)]:
        for (px, pz) in ((nx, nz), (-nx, -nz)):
            plan.append(tuple(R(v) for v in (x0 + ux * a + px, z0 + uz * a + pz, x0 + ux * s + px, z0 + uz * s + pz)))
        if e > s:
            # a thin line across window openings, a swing for doors
            if b <= y0 + 0.01:
                cx, cz = x0 + ux * s, z0 + uz * s
                w = e - s
                for k in range(12):
                    t0, t1 = k / 12 * math.pi / 2, (k + 1) / 12 * math.pi / 2
                    plan.append(tuple(R(v) for v in (cx + (ux * math.cos(t0) - uz * math.sin(t0)) * w, cz + (uz * math.cos(t0) + ux * math.sin(t0)) * w,
                                                     cx + (ux * math.cos(t1) - uz * math.sin(t1)) * w, cz + (uz * math.cos(t1) + ux * math.sin(t1)) * w)))
            else:
                plan.append(tuple(R(v) for v in (x0 + ux * s, z0 + uz * s, x0 + ux * e, z0 + uz * e)))
        a = e


g0, g1 = S, H
wall(0, 0, W, 0, g0, g1, [(1.1, 2.3, 1.0, 2.2), (4.4, 5.6, g0, 2.4), (7.6, 8.8, 1.0, 2.2)])  # front
wall(W, 0, W, D, g0, g1, [(2.6, 4.4, 1.0, 2.2)])                                              # right
wall(W, D, 0, D, g0, g1, [(2.0, 3.0, 1.2, 2.2), (6.8, 8.0, 1.0, 2.2)])                        # back
wall(0, D, 0, 0, g0, g1, [(2.6, 4.4, 1.0, 2.2)])                                              # left
wall(XS[1], 0, XS[1], D, g0, g1, [(4.2, 5.1, g0, 2.2)])                                       # inner wall
wall(0, ZS[1], XS[1], ZS[1], g0, g1, [(1.2, 2.1, g0, 2.2)])
u0 = H + S
wall(0, 0, XS[2], 0, u0, u0 + 1.6, [(1.1, 2.3, u0 + 0.9, u0 + 2.0)])                         # upper floor, half built
wall(0, 0, 0, D, u0, u0 + 2.0, [(2.6, 4.4, u0 + 0.9, u0 + 2.0)])

# columns on the plan
for x in XS:
    for z in ZS:
        for (a, b, c, d) in ((-C, -C, C, -C), (C, -C, C, C), (C, C, -C, C), (-C, C, -C, -C)):
            plan.append((R(x + a), R(z + b), R(x + c), R(z + d)))
# grid lines and dimension lines on the plan
for x in XS:
    plan.append((R(x), -1.6, R(x), R(D + 1.6)))
for z in ZS:
    plan.append((-1.6, R(z), R(W + 1.6), R(z)))
plan.append((0, -2.4, W, -2.4))
for x in XS:
    plan.append((R(x), -2.6, R(x), -2.2))

# ---- scaffolding on the front ---------------------------------------------
sz0, sz1 = -0.9, -1.9
px = [-0.6 + i * 1.8 for i in range(7)]
for x in px:
    for z in (sz0, sz1):
        line((x, 0, z), (x, 7.6, z))
for y in (0.2, 2.0, 3.8, 5.6, 7.4):
    for z in (sz0, sz1):
        line((px[0], y, z), (px[-1], y, z))
    for x in px:
        line((x, y, sz0), (x, y, sz1))
for i in range(len(px) - 1):
    line((px[i], 0.2, sz1), (px[i + 1], 3.8, sz1) if i % 2 == 0 else (px[i + 1], 0.2, sz1))
    if i % 2 == 0:
        line((px[i + 1], 3.8, sz1), (px[i], 7.4, sz1))
for y in (2.0, 3.8, 5.6):  # boards
    box(px[0], y, sz1, px[-1], y + 0.06, sz0, solid=True)

# ---- tower crane ------------------------------------------------------------
cx, cz, m, Hm = 14.5, 3.5, 0.6, 16.0
corners = [(cx - m, cz - m), (cx + m, cz - m), (cx + m, cz + m), (cx - m, cz + m)]
for (x, z) in corners:
    line((x, 0, z), (x, Hm, z))
step = 1.6
y = 0.0
k = 0
while y < Hm - 0.01:
    y1 = min(Hm, y + step)
    for i in range(4):
        a, b = corners[i], corners[(i + 1) % 4]
        line((a[0], y1, a[1]), (b[0], y1, b[1]))
        if k % 2 == 0:
            line((a[0], y, a[1]), (b[0], y1, b[1]))
        else:
            line((b[0], y, b[1]), (a[0], y1, a[1]))
    y, k = y1, k + 1
box(cx - 1.2, -0.0, cz - 1.2, cx + 1.2, 0.8, cz + 1.2)       # base
box(cx - 0.8, Hm, cz + m, cx + 0.8, Hm + 1.4, cz + m + 1.4)  # cab
# jib toward the building (-x) and counter jib (+x)
jy = Hm + 0.2
L1, L2 = 17.0, 6.0
apex = (cx, Hm + 4.2, cz)
line((cx, Hm, cz), apex)
for (x, z) in corners:
    line((x, Hm, z), apex)
b0, b1 = (cz - 0.55, cz + 0.55)
n = 14
for i in range(n + 1):
    x = cx - L1 * i / n
    line((x, jy, b0), (x, jy, b1))
    line((x, jy, b0), (x, jy + 1.1 * (1 - i / n) + 0.2, cz))
    line((x, jy, b1), (x, jy + 1.1 * (1 - i / n) + 0.2, cz))
    if i < n:
        x2 = cx - L1 * (i + 1) / n
        line((x, jy, b0), (x2, jy, b0))
        line((x, jy, b1), (x2, jy, b1))
        line((x, jy + 1.1 * (1 - i / n) + 0.2, cz), (x2, jy + 1.1 * (1 - (i + 1) / n) + 0.2, cz))
line(apex, (cx - L1, jy + 0.2, cz))
for i in range(5):
    x = cx + L2 * i / 4
    line((x, jy, b0), (x, jy, b1))
    if i < 4:
        x2 = cx + L2 * (i + 1) / 4
        line((x, jy, b0), (x2, jy, b0))
        line((x, jy, b1), (x2, jy, b1))
line(apex, (cx + L2, jy, cz))
box(cx + L2 - 2.2, jy - 1.6, cz - 0.7, cx + L2 - 0.4, jy, cz + 0.7)  # counterweight
hx = cx - 9.0
line((hx, jy, cz), (hx, 9.0, cz))
box(hx - 0.3, 8.4, cz - 0.3, hx + 0.3, 9.0, cz + 0.3)                # hook block
box(hx - 1.0, 7.4, cz - 0.6, hx + 1.0, 8.0, cz + 0.6)                # a pallet of blocks on the hook
line((hx, 8.4, cz), (hx - 1.0, 8.0, cz - 0.6))
line((hx, 8.4, cz), (hx + 1.0, 8.0, cz + 0.6))

# ---- a stack of blocks and a mixer on the ground ----------------------------
for i in range(3):
    for j in range(2):
        box(-4.5 + i * 0.5, 0, 1.0 + j * 0.3, -4.1 + i * 0.5, 0.25 + 0.25 * (i % 2), 1.25 + j * 0.3)
box(-4.6, 0, 4.0, -3.0, 0.9, 5.0)

# ---- feature drawings (400 x 300) -----------------------------------------
def circle(cx, cy, r, a0=0.0, a1=2 * math.pi, n=40):
    return [[R(cx + r * math.cos(a0 + (a1 - a0) * i / n)), R(cy + r * math.sin(a0 + (a1 - a0) * i / n))] for i in range(n + 1)]


def rect(x, y, w, h, r=0):
    if not r:
        return [[x, y], [x + w, y], [x + w, y + h], [x, y + h], [x, y]]
    pts = []
    for (ccx, ccy, a0) in ((x + w - r, y + r, -math.pi / 2), (x + w - r, y + h - r, 0), (x + r, y + h - r, math.pi / 2), (x + r, y + r, math.pi)):
        pts += circle(ccx, ccy, r, a0, a0 + math.pi / 2, 6)
    pts.append(pts[0])
    return pts


drawings = [
    {   # verified professionals: a member card being checked
        "lines": [rect(70, 40, 260, 220, 18), circle(130, 100, 30), [[180, 88], [290, 88]], [[180, 112], [256, 112]],
                  [[94, 160], [306, 160]], rect(94, 180, 18, 18, 4), [[98, 189], [102, 194], [109, 184]], [[124, 189], [250, 189]],
                  rect(94, 210, 18, 18, 4), [[98, 219], [102, 224], [109, 214]], [[124, 219], [230, 219]],
                  circle(300, 48, 26), [[288, 48], [297, 57], [313, 40]]],
        "labels": [[180, 80, "Kwame A. · Electrician"], [124, 182, "Ghana Card"], [124, 212, "Trade certificate"]],
    },
    {   # escrow: client -> held -> pro
        "lines": [rect(20, 110, 100, 80, 14), rect(150, 95, 100, 110, 14), rect(280, 110, 100, 80, 14),
                  [[120, 150], [150, 150]], [[142, 143], [150, 150], [142, 157]], [[250, 150], [280, 150]], [[272, 143], [280, 150], [272, 157]],
                  rect(180, 140, 40, 34, 6), circle(200, 140, 12, math.pi, 2 * math.pi, 16), circle(200, 157, 4),
                  [[20, 240], [380, 240]], [[20, 234], [20, 246]], [[200, 234], [200, 246]], [[380, 234], [380, 246]]],
        "labels": [[34, 104, "Client"], [164, 89, "Escrow"], [294, 104, "Pro"], [160, 225, "GH₵900 held"], [20, 262, "Paid in"], [282, 262, "Approved, paid"]],
    },
    {   # projects: a task board and a timeline
        "lines": [rect(20, 30, 110, 150, 10), rect(145, 30, 110, 150, 10), rect(270, 30, 110, 150, 10),
                  rect(32, 52, 86, 34, 6), rect(32, 96, 86, 34, 6), rect(157, 52, 86, 34, 6), rect(282, 52, 86, 34, 6), rect(282, 96, 86, 34, 6), rect(282, 140, 86, 30, 6),
                  [[20, 220], [380, 220]], rect(40, 232, 120, 12, 6), rect(130, 252, 140, 12, 6), rect(250, 272, 110, 12, 6),
                  circle(160, 238, 5), circle(270, 258, 5)],
        "labels": [[32, 46, "To do"], [157, 46, "In progress"], [282, 46, "Done"], [20, 214, "Foundation · Blockwork · Roofing"]],
    },
    {   # materials and equipment: an excavator, a cement bag and blocks
        "lines": [rect(30, 220, 170, 40, 20), circle(52, 240, 12), circle(178, 240, 12), circle(115, 240, 12),
                  [[50, 220], [50, 170], [160, 170], [170, 220]], rect(110, 120, 50, 50, 6), [[118, 128], [152, 128], [152, 150], [118, 150], [118, 128]],
                  [[150, 175], [235, 90], [300, 120], [292, 165]], [[292, 165], [322, 176], [306, 196], [272, 192], [292, 165]],
                  [[330, 260], [326, 200], [334, 186], [374, 186], [382, 200], [378, 260], [330, 260]], [[338, 214], [370, 214]],
                  rect(232, 236, 38, 24), rect(272, 236, 38, 24), rect(252, 212, 38, 24)],
        "labels": [[30, 284, "Excavator · per day"], [326, 180, "Cement"], [232, 284, "Blocks"]],
    },
]

data = {
    "edges": [list(e) for e in edges],
    "faces": [list(f) for f in faces],
    "plan": [list(p) for p in plan],
    "drawings": drawings,
}

here = os.path.dirname(os.path.abspath(__file__))
site = os.path.dirname(here)
js = os.path.join(site, "js", "film-data.js")
with open(js, "w") as f:
    f.write("/* Generated by scripts/build-film.py: the landing film's building and the feature drawings. Do not edit. */\n")
    f.write("window.BX_FILM = " + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n")

app = os.path.join(os.path.dirname(site), "baid-x-mobile-", "lib", "features", "directory", "presentation", "film_data.dart")
if os.path.isdir(os.path.dirname(app)):
    def flat(rows):
        return ",".join(str(v) for r in rows for v in r)
    with open(app, "w") as f:
        f.write("// Generated by the website repo's scripts/build-film.py: the landing film's building\n")
        f.write("// and the feature drawings, the same data as the website's js/film-data.js. Do not edit.\n\n")
        f.write("/// Edges as flat runs of x1, y1, z1, x2, y2, z2 (metres, y up).\n")
        f.write("const List<double> filmEdges = [" + flat(edges) + "];\n\n")
        f.write("/// Faces as flat runs of four corners (x, y, z each).\n")
        f.write("const List<double> filmFaces = [" + flat(faces) + "];\n\n")
        f.write("/// Ground floor plan lines on y = 0 as x1, z1, x2, z2.\n")
        f.write("const List<double> filmPlan = [" + flat(plan) + "];\n\n")
        f.write("/// Feature drawings in a 400 x 300 box: polylines and labels (x, y, text).\n")
        f.write("const List<({List<List<List<double>>> lines, List<(double, double, String)> labels})> filmDrawings = [\n")
        for d in drawings:
            ls = ", ".join("[" + ", ".join(f"[{float(p[0])}, {float(p[1])}]" for p in pl) + "]" for pl in d["lines"])
            lb = ", ".join(f"({float(x)}, {float(y)}, {json.dumps(t, ensure_ascii=False)})" for x, y, t in d["labels"] if t)
            f.write(f"  (lines: [{ls}], labels: [{lb}]),\n")
        f.write("];\n")
    print("wrote", app)

print("wrote", js, "edges", len(edges), "faces", len(faces), "plan", len(plan), "bytes", os.path.getsize(js))
