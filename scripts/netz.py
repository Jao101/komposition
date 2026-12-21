#!/usr/bin/env python3
"""Baut data/netz.json für «Schweiz freifahren»: alle Bahnstrecken der Schweiz mit Personenverkehr, in Stücken zwischen zwei Betriebspunkten.

Aufruf:  python3 -I scripts/netz.py schienennetz_2056_de.gpkg gtfs.zip kantone/ data/netz.json STAND(JJJJ-MM-TT)

Quellen (alle offen, Quellenangabe Pflicht):
  Schienennetz  Bundesamt für Verkehr BAV, https://data.geo.admin.ch/ch.bav.schienennetz/schienennetz/schienennetz_2056_de.gpkg
  Fahrplan      opentransportdata.swiss, GTFS (nur um reine Güterstrecken zu erkennen)
  Kantone       swisstopo swissBOUNDARIES3D, je Kanton 1.json … 26.json von
                https://api3.geo.admin.ch/rest/services/api/MapServer/ch.swisstopo.swissboundaries3d-kanton-flaeche.fill/{1..26}?geometryFormat=geojson&sr=2056

Ablauf: Jedes Paar aufeinanderfolgender Zughalte sucht den kürzesten Weg im Netz. Stücke ohne Zug fallen weg.
Ausnahme KEEP: von Hand geprüfte Stücke mit Zügen, deren kürzester Weg anders wäre (z. B. Neubaustrecke Mattstetten–Rothrist).
"""
import collections, csv, heapq, io, json, math, re, sqlite3, struct, sys, zipfile

GPKG, GTFS, KANTONE, OUT_FILE, STAND = sys.argv[1:6]
# Trams, Museumsbahnen und reine Güterbahnen
SKIP = {"VBZ", "BVB", "BLT", "SVB", "TPG", "TL", "VBG", "DVZO", "DFB", "ST", "HBS", "SEHR", "VVT", "VAVT", "DBZ", "ETB"}
KEEP = {"ch14uvag00" + x for x in """
    067719
    067666 067718 067852 067855 067916 067923 068043 068130 068199 068225 068371 068387 068395 087086 087146 087190 087191 087192 087193 087194
    087205 087231 087290 087522 087523 087524 087555 087556 087557 087808 087946 087989 088150 088277 088278 088281 088282 088352 088642 088643
    088644 088645 088663 088664 139675 240307 240325 240350 240390 277843 277925
""".split()}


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


def along(L, step):
    """Punkte alle etwa «step» Meter."""
    out = []
    for a, b in zip(L, L[1:]):
        m = int(math.dist(a, b) // step) + 1
        out += [(a[0] + (b[0] - a[0]) * q / m, a[1] + (b[1] - a[1]) * q / m) for q in range(m)]
    return out + [L[-1]]


def polyline(P):
    s = ""; q = [0, 0]
    for c in P:
        for k in (0, 1):
            v = round(c[k] * 1e5); d = v - q[k]; q[k] = v; d = ~(d << 1) if d < 0 else d << 1
            while d >= 32: s += chr((32 | (d & 31)) + 63); d >>= 5
            s += chr(d + 63)
    return s


# ---------- Netz ----------
db = sqlite3.connect(GPKG)
names = {o: (nr, nm) for o, nr, nm in db.execute("select interlis_oid,Betriebspunkt_Nummer,Betriebspunkt_Name from Netzknoten")}
segs = {}  # Kennung -> (Bahn, Anfang, Ende, Linie, km)
for oid, tu, a, b, g in db.execute("select interlis_oid,Infrastrukturbetr_TUAbkuerzung,rAnfangsknoten,rEndknoten,geom from Netzsegment order by id"):
    if tu in SKIP: continue
    L = read_line(g); segs[oid] = (tu, a, b, L, sum(math.dist(p, q) for p, q in zip(L, L[1:])) / 1000)
XY = {}
for o, g in db.execute("select interlis_oid,geom from Netzknoten"):
    XY[o] = struct.unpack_from(("<" if g[8 + HEAD[(g[3] >> 1) & 7]] == 1 else ">") + "dd", g, 13 + HEAD[(g[3] >> 1) & 7])
swiss = lambda p: 2.4e6 < p[0] < 2.9e6 and 1.0e6 < p[1] < 1.4e6
if not swiss(next(iter(XY.values()))): XY = {o: (0, 0) for o in XY}  # Kopf anders als erwartet: Ort aus den Linien
cand = collections.defaultdict(list)
for tu, a, b, L, l in segs.values(): cand[a].append((L[0], L[-1])); cand[b].append((L[-1], L[0]))
for o, C in cand.items():
    if not swiss(XY[o]): XY[o] = C[0][0]
E = collections.defaultdict(list)
for i, (tu, a, b, L, l) in segs.items(): E[a].append((b, l, i)); E[b].append((a, l, i))
base = lambda o: re.split(r" [\[(]| AB$| SBB| SOB| MG | BRB| RBS", names[o][1])[0]
cell = collections.defaultdict(list)
for o in list(E): cell[int(XY[o][0] // 600), int(XY[o][1] // 600)].append(o)
for (X, Y), A in list(cell.items()):  # Teile desselben Bahnhofs verbinden
    for o in A:
        for q in (q for i in (-1, 0, 1) for j in (-1, 0, 1) for q in cell.get((X + i, Y + j), ())):
            d = math.dist(XY[o], XY[q])
            if q != o and (d < 120 or (d < 600 and base(o) == base(q))): E[o].append((q, d / 500 + .3, None))


def path(A, B, w):
    D = {a: 0 for a in A}; prev = {}; H = [(0, a) for a in A]; B = set(B)
    while H:
        d, u = heapq.heappop(H)
        if d > D[u]: continue
        if u in B:
            r = []
            while u in prev: u, i = prev[u]; r.append(i)
            return d, [i for i in r if i]
        for v, l, i in E[u]:
            nd = d + l * (w.get(i, 1) if i else 1)
            if nd < D.get(v, 9e9): D[v] = nd; prev[v] = (u, i); heapq.heappush(H, (nd, v))
    return None, []


# ---------- Fahrplan: Paare aufeinanderfolgender Zughalte ----------
def pairs():
    z = zipfile.ZipFile(GTFS); rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig"))
    rail = {r["route_id"] for r in rd("routes.txt") if int(r["route_type"]) == 2 or 100 <= int(r["route_type"]) < 200}
    trips = {r["trip_id"].encode() for r in rd("trips.txt") if r["route_id"] in rail}
    f = z.open("stop_times.txt"); h = f.readline().decode("utf-8-sig").strip().replace('"', "").split(",")
    it, ist = h.index("trip_id"), h.index("stop_id"); num = re.compile(rb"(?:ch:1:sloid:|85)0*(\d{1,5})")
    C = collections.Counter(); last = prev = None; ok = False
    for l in f:
        a = l.split(b'","') if l[:1] == b'"' else l.split(b","); t = a[it].strip(b'"')
        if t != last: last = t; ok = t in trips; prev = None
        if not ok: continue
        m = num.match(a[ist].strip(b'"')); s = 8500000 + int(m.group(1)) if m else None
        if s != prev:
            if s and prev: C[prev, s] += 1
            prev = s
    return C


by_nr = collections.defaultdict(list)
for o in E: by_nr[names[o][0]].append(o)
todo = sorted((min(math.dist(XY[p], XY[q]) for p in by_nr[a] for q in by_nr[b]) / 1000, a, b) for (a, b), n in pairs().items() if n > 1 and by_nr.get(a) and by_nr.get(b))
used = set(); w = {}
for d, a, b in todo:  # kurze Paare zuerst: Fernzüge folgen dann eher den Strecken der Regionalzüge
    l, p = path(by_nr[a], by_nr[b], w)
    if l is None or l > d * 3 + 6: continue
    used.update(p)
    if d < 8: w.update((i, .85) for i in p)
missing = KEEP - set(segs)
if missing: print("KEEP nicht mehr im Netz, bitte prüfen:", *missing, file=sys.stderr)
near = collections.defaultdict(list)
for i in used:
    L = segs[i][3]
    for a, b in zip(L, L[1:]):
        for x in {(int(p[0] // 400), int(p[1] // 400)) for p in along([a, b], 200)}: near[x].append((a, b))


def double(L):
    """Zweites Gleis oder zweite Tunnelröhre neben einer befahrenen Strecke."""
    P = along(L, 50); n = 0
    for p in P:
        X, Y = int(p[0] // 400), int(p[1] // 400)
        n += any(seg_dist(p, a, b) < 130 for i in (-1, 0, 1) for j in (-1, 0, 1) for a, b in near.get((X + i, Y + j), ()))
    return n >= .8 * len(P)


final = [i for i in segs if i in used or (i in KEEP and not double(segs[i][3]))]
lost = sorted(((round(segs[i][4], 1), i, names[segs[i][1]][1], names[segs[i][2]][1]) for i in segs if i not in used and i not in KEEP and segs[i][4] >= 2 and not double(segs[i][3])), reverse=True)
print("Ohne Personenzug weggelassen (ab 2 km), bitte überfliegen:", *lost, sep="\n  ", file=sys.stderr)

# ---------- Kantone ----------
K = {}
for n in range(1, 27):
    f = json.load(open(f"{KANTONE}/{n}.json")); f = f.get("feature", f); g = f["geometry"]; p = f["properties"]
    P = g["coordinates"] if g["type"] == "MultiPolygon" else [g["coordinates"]]; X = [x for q in P for x in q[0]]
    K[p["ak"]] = (p.get("name") or p["label"], P, min(x[0] for x in X), min(x[1] for x in X), max(x[0] for x in X), max(x[1] for x in X))


def inside(p, r):
    o = False
    for (x1, y1, *_), (x2, y2, *_) in zip(r, r[1:]):
        if (y1 > p[1]) != (y2 > p[1]) and p[0] < (x2 - x1) * (p[1] - y1) / (y2 - y1) + x1: o = not o
    return o


def canton(p):
    for k, (_, P, x0, y0, x1, y1) in K.items():
        if x0 <= p[0] <= x1 and y0 <= p[1] <= y1 and any(inside(p, q[0]) and not any(inside(p, h) for h in q[1:]) for q in P): return k


clean = lambda o: re.sub(r"\s*[\[(].*?[\])]|,? gare$|\s+(AB|SMF|MG Bahn)$", "", names[o][1]).strip()
out = []; km = collections.Counter()
for i in final:
    tu, a, b, L, l = segs[i]; P = along(L, 100)
    c = collections.Counter(x for x in (canton(P[int(f * (len(P) - 1))]) for f in (.1, .3, .5, .7, .9)) if x).most_common(1)
    if not c or l < .02: continue  # im Ausland
    out.append([c[0][0], round(l, 2), clean(a), clean(b), polyline([wgs(*p) for p in simplify(L, 8)])]); km[c[0][0]] += l
json.dump({"quelle": "Bundesamt für Verkehr BAV, Schienennetz", "stand": STAND, "kantone": {k: v[0] for k, v in K.items()}, "s": out}, open(OUT_FILE, "w"), ensure_ascii=False, separators=(",", ":"))
print(len(out), "Stücke,", round(sum(km.values())), "km", {k: round(v) for k, v in km.most_common()})
