#!/usr/bin/env python3
"""Baut js/lib/seildata.js: Verlauf aller Standseilbahnen der Schweiz mit Bundeskonzession (Luftseilbahnen fahren gerade und brauchen das nicht).

Aufruf:  python3 -I scripts/seilbahn.py seilbahnen-bundeskonzession_2056_de.gpkg js/lib/seildata.js

Quelle (offen, Quellenangabe Pflicht): Bundesamt für Verkehr BAV,
https://data.geo.admin.ch/ch.bav.seilbahnen-bundeskonzession/seilbahnen-bundeskonzession/seilbahnen-bundeskonzession_2056_de.gpkg
Geometrie lesen und umrechnen wie in scripts/netz.py.
"""
import json, math, sqlite3, struct, sys

GPKG, OUT = sys.argv[1:3]


# ---------- Geometrie ----------
def arc(a, m, b):
    """Kreisbogen durch drei Punkte als Linie (ohne den ersten Punkt)."""
    d = 2 * (a[0] * (m[1] - b[1]) + m[0] * (b[1] - a[1]) + b[0] * (a[1] - m[1]))
    if abs(d) < 1e-6: return [m, b]
    s = lambda p: p[0] ** 2 + p[1] ** 2
    ux = (s(a) * (m[1] - b[1]) + s(m) * (b[1] - a[1]) + s(b) * (a[1] - m[1])) / d
    uy = (s(a) * (b[0] - m[0]) + s(m) * (a[0] - b[0]) + s(b) * (m[0] - a[0])) / d
    r = math.dist(a, (ux, uy)); A, M, B = (math.atan2(p[1] - uy, p[0] - ux) for p in (a, m, b))
    t = 2 * math.pi; sw = (B - A) % t
    if (M - A) % t > sw: sw -= t
    n = max(2, int(abs(sw) * r / 40) + 1)
    return [(ux + r * math.cos(A + sw * i / n), uy + r * math.sin(A + sw * i / n)) for i in range(1, n)] + [b]


HEAD = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}


def read_line(b):
    """GeoPackage-Geometrie (auch mit Bögen) als Punktliste in LV95."""
    out = []

    def rd(p):
        e = "<" if b[p] == 1 else ">"; t = struct.unpack_from(e + "I", b, p + 1)[0]; p += 5
        dim = 2 + {0: 0, 1: 1, 2: 1, 3: 2}[(t // 1000) % 10]; k = t % 1000
        n = struct.unpack_from(e + "I", b, p)[0]; p += 4
        if k in (2, 8):
            L = [struct.unpack_from(e + "dd", b, p + i * 8 * dim) for i in range(n)]
            if k == 8:
                q = [L[0]]
                for i in range(0, n - 2, 2): q += arc(L[i], L[i + 1], L[i + 2])
                L = q
            out.extend(L if not out else [x for j, x in enumerate(L) if j or math.dist(x, out[-1]) > .01])
            return p + n * 8 * dim
        assert k in (5, 9, 11), k
        for _ in range(n): p = rd(p)
        return p

    rd(8 + HEAD[(b[3] >> 1) & 7]); return out


def wgs(E, N):
    """LV95 -> WGS84 (Näherungsformel swisstopo, etwa 1 m genau)."""
    y = (E - 2600000) / 1e6; x = (N - 1200000) / 1e6
    return ((16.9023892 + 3.238272 * x - 0.270978 * y * y - 0.002528 * x * x - 0.0447 * y * y * x - 0.0140 * x ** 3) * 100 / 36,
            (2.6779094 + 4.728982 * y + 0.791484 * y * x + 0.1306 * y * x * x - 0.0436 * y ** 3) * 100 / 36)


def seg_dist(p, a, b):
    dx, dy = b[0] - a[0], b[1] - a[1]; q = dx * dx + dy * dy
    s = max(0, min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / q)) if q else 0
    return math.hypot(p[0] - a[0] - s * dx, p[1] - a[1] - s * dy)


def simplify(L, tol):
    keep = [0, len(L) - 1]; st = [(0, len(L) - 1)]
    while st:
        i, j = st.pop(); m, k = tol, -1
        for x in range(i + 1, j):
            d = seg_dist(L[x], L[i], L[j])
            if d > m: m, k = d, x
        if k > 0: keep.append(k); st += [(i, k), (k, j)]
    return [L[x] for x in sorted(keep)]


def polyline(P):
    s = ""; q = [0, 0]
    for c in P:
        for k in (0, 1):
            v = round(c[k] * 1e5); d = v - q[k]; q[k] = v; d = ~(d << 1) if d < 0 else d << 1
            while d >= 32: s += chr((32 | (d & 31)) + 63); d >>= 5
            s += chr(d + 63)
    return s


db = sqlite3.connect(GPKG)
R = db.execute("select a.AnlageName, s.geom from Anlage a join Seilbahnstrecke s on s.rAnlage = a.xtf_id where a.Bahntyp = 'Standseilbahn' order by a.AnlageName").fetchall()
stand = db.execute("select max(Stand) from Anlage").fetchone()[0]
rows = [f"  [{json.dumps(n, ensure_ascii=False)}, {json.dumps(polyline([wgs(*p) for p in simplify(read_line(g), 2)]))}]," for n, g in R]
open(OUT, "w").write(f"// Standseilbahnen der Schweiz: Name, Verlauf (Polyline, 5 Stellen). Quelle: Bundesamt für Verkehr BAV, Seilbahnen mit Bundeskonzession, Stand {stand}. Gebaut mit scripts/seilbahn.py.\nexport const FUNI = [\n" + "\n".join(rows) + "\n];\n")
print(len(rows), "Standseilbahnen, Stand", stand)
