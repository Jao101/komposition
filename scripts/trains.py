#!/usr/bin/env python3
"""Baut trains.json für die Karte «Züge»: alle Personenzüge der Schweiz von gestern bis übermorgen, mit Halten, Zeiten und Linie auf dem Gleis.

Aufruf:  python3 -I scripts/trains.py gtfs.zip data/netz.json AUSGABEORDNER [JJJJ-MM-TT]

Quellen: Fahrplan opentransportdata.swiss (GTFS), Schienennetz Bundesamt für Verkehr BAV (data/netz.json, siehe scripts/netz.py).
trains.json:  { v: Fahrplan-Version, days: [vier Tage], ops: [Bahnen], cats: [Gattungen], stops: [[Name, Breite, Länge]],
                trips: [[Kennung, Zugnummer, Linie, Gattung, Bahn, Ziel, Tage als Bits, Abfahrt in Minuten, [Halt, Fahrzeit, Aufenthalt, …], trip_id, Halt-Nummern falls nicht 1, 2, 3 …]],
                geo: { "a,b": Linie zwischen zwei Halten (a < b), nur wo sie vom geraden Strich abweicht } }
routes.json:  Linien-Kennungen der Züge (für die Edge Function «trains»).
"""
import collections, csv, datetime, heapq, io, json, math, os, re, sys, zipfile

GTFS, NETZ, OUT = sys.argv[1:4]
day0 = datetime.date.fromisoformat(sys.argv[4]) if len(sys.argv) > 4 else datetime.datetime.now(datetime.timezone.utc).date()
DAYS = [day0 + datetime.timedelta(d) for d in (-1, 0, 1, 2)]
z = zipfile.ZipFile(GTFS)
rd = lambda n: csv.DictReader(io.TextIOWrapper(z.open(n), "utf-8-sig"))

# ---------- Züge dieser Tage ----------
agency = {r["agency_id"]: r["agency_name"] for r in rd("agency.txt")}
rail = {r["route_id"]: r for r in rd("routes.txt") if 100 <= int(r["route_type"]) < 200}
WD = ["monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday"]
S = [d.strftime("%Y%m%d") for d in DAYS]; runs = collections.defaultdict(int)
for r in rd("calendar.txt"):
    for i, d in enumerate(DAYS):
        if r["start_date"] <= S[i] <= r["end_date"] and r[WD[d.weekday()]] == "1": runs[r["service_id"]] |= 1 << i
for l in z.open("calendar_dates.txt"):  # gross: nur die vier Tage auswerten
    a = l.decode().strip().strip('"').split('","')
    if len(a) == 3 and a[1] in S:
        b = 1 << S.index(a[1]); runs[a[0]] = runs[a[0]] | b if a[2] == "1" else runs[a[0]] & ~b
trips = {r["trip_id"]: r for r in rd("trips.txt") if r["route_id"] in rail and runs.get(r["service_id"])}
stopinfo = {r["stop_id"]: r for r in rd("stops.txt")}

f = z.open("stop_times.txt"); h = f.readline().decode("utf-8-sig").strip().replace('"', "").split(",")
it, ia, id_, ist, isq = (h.index(x) for x in ("trip_id", "arrival_time", "departure_time", "stop_id", "stop_sequence"))
want = {t.encode() for t in trips}; times = collections.defaultdict(list)
mins = lambda b: int(b[:-6]) * 60 + int(b[-5:-3])
for l in f:
    t = l[1:l.index(b'"', 1)]
    if t in want:
        a = l.strip().strip(b'"').split(b'","'); times[t.decode()].append((int(a[isq]), a[ist].decode(), mins(a[ia]), mins(a[id_])))

# ---------- Halte: alle Gleise eines Bahnhofs sind einer ----------
stops, sidx = [], {}
def stop_of(sid):
    r = stopinfo[sid]; k = r["didok"] or r["parent_station"] or sid
    if k not in sidx: sidx[k] = len(stops); stops.append([r["stop_name"], round(float(r["stop_lat"]), 5), round(float(r["stop_lon"]), 5), k])
    return sidx[k]

ops, cats = [], []
def nr(L, x):
    if x not in L: L.append(x)
    return L.index(x)
out, pairs, odd = [], collections.Counter(), 0
for tid, T in times.items():
    T.sort(); r = trips[tid]; ro = rail[r["route_id"]]; I = [stop_of(x[1]) for x in T]
    if len(T) < 2 or not any(stops[i][3].startswith("85") for i in I): continue
    odd += T[0][0] != 1 or T[-1][0] != len(T)
    L = [I[0]]; last = T[0][3]
    for (q, s, a, d), i in zip(T[1:], I[1:]): L += [i, a - last, max(0, d - a)]; last = max(a, d)
    for a, b in zip(I, I[1:]):
        if a != b: pairs[min(a, b), max(a, b)] += 1
    name = ro["route_short_name"]; cat = ro["route_desc"]
    row = [r["original_trip_id"] or tid, r["trip_short_name"], name[len(cat):].strip() if name.startswith(cat) else name, nr(cats, cat), nr(ops, agency[ro["agency_id"]]), r["trip_headsign"], runs[r["service_id"]], T[0][3], L, tid if r["original_trip_id"] else ""]
    if [x[0] for x in T] != list(range(1, len(T) + 1)): row.append([x[0] for x in T])
    out.append(row)

# ---------- Linie auf dem Gleis: kürzester Weg im Netz ----------
def decode(s):
    P, i, q = [], 0, [0, 0]
    while i < len(s):
        for k in (0, 1):
            v = sh = 0
            while True:
                b = ord(s[i]) - 63; i += 1; v |= (b & 31) << sh; sh += 5
                if b < 32: break
            q[k] += ~(v >> 1) if v & 1 else v >> 1
        P.append((q[0] / 1e5, q[1] / 1e5))
    return P
def encode(P):
    s = ""; q = [0, 0]
    for c in P:
        for k in (0, 1):
            v = round(c[k] * 1e5); d = v - q[k]; q[k] = v; d = ~(d << 1) if d < 0 else d << 1
            while d >= 32: s += chr((32 | (d & 31)) + 63); d >>= 5
            s += chr(d + 63)
    return s
KX = math.cos(math.radians(46.8)) * 111.32
dist = lambda a, b: math.hypot((a[0] - b[0]) * 111.2, (a[1] - b[1]) * KX)  # km, für die Schweiz genau genug
def simplify(P, tol):
    if len(P) < 3: return P
    a, b = P[0], P[-1]; bx, by = (b[1] - a[1]) * KX, (b[0] - a[0]) * 111.2; n = bx * bx + by * by; best, k = 0, 0
    for i, p in enumerate(P[1:-1], 1):
        px, py = (p[1] - a[1]) * KX, (p[0] - a[0]) * 111.2; t = max(0, min(1, (px * bx + py * by) / n)) if n else 0; d = math.hypot(px - t * bx, py - t * by)
        if d > best: best, k = d, i
    return [a, b] if best <= tol else simplify(P[:k + 1], tol)[:-1] + simplify(P[k:], tol)

nodes, nidx, E = [], {}, collections.defaultdict(list)
def node(p, name):
    k = (round(p[0], 4), round(p[1], 4))
    if k not in nidx: nidx[k] = len(nodes); nodes.append((p, name.split(" ")[0]))
    return nidx[k]
lines = []
for _, km, a, b, s in json.load(open(NETZ))["s"]:
    L = decode(s); x, y = node(L[0], a), node(L[-1], b); lines.append(L); E[x].append((y, km, len(lines))); E[y].append((x, km, -len(lines)))
grid = collections.defaultdict(list); cell = lambda p: (int(p[0] / .008), int(p[1] / .012))
for i, (p, _) in enumerate(nodes): grid[cell(p)].append(i)
def near(p, r):
    X, Y = cell(p); return sorted((dist(p, nodes[i][0]), i) for a in (-1, 0, 1) for b in (-1, 0, 1) for i in grid.get((X + a, Y + b), ()) if dist(p, nodes[i][0]) <= r)
for i, (p, n) in enumerate(nodes):  # Teile desselben Bahnhofs verbinden
    for d, j in near(p, .6):
        if j != i and (d < .12 or n == nodes[j][1]): E[i].append((j, d * 2 + .3, 0))
def path(A, B, top):
    D = {a: d for d, a in A}; prev = {}; H = [(d, a) for d, a in A]; heapq.heapify(H); G = dict((b, d) for d, b in B)
    while H:
        d, u = heapq.heappop(H)
        if d > D[u]: continue
        if d > top: return None
        if u in G:
            r = []
            while u in prev: u, i = prev[u]; r.append(i)
            return r[::-1]
        for v, l, i in E[u]:
            if d + l < D.get(v, 9e9): D[v] = d + l; prev[v] = (u, i); heapq.heappush(H, (d + l, v))
geo, miss = {}, collections.Counter(); at = {}
for i, s in enumerate(stops): at[i] = near((s[1], s[2]), .5)[:4]
for (a, b), n in pairs.items():
    A, B = (stops[a][1], stops[a][2]), (stops[b][1], stops[b][2]); d = dist(A, B)
    r = path(at[a], at[b], d * 2.5 + 5) if at[a] and at[b] else None
    if r is None: miss[stops[a][0] + " – " + stops[b][0]] += n; continue
    P = [A]
    for i in r:
        if i: L = lines[abs(i) - 1]; P += L if i > 0 else L[::-1]
    P = simplify(P + [B], .03)
    if len(P) > 2: geo[f"{a},{b}"] = encode(P)

os.makedirs(OUT, exist_ok=True)
v = next(rd("feed_info.txt"))["feed_version"]
json.dump({"quelle": "opentransportdata.swiss (Fahrplan), Bundesamt für Verkehr BAV (Schienennetz)", "v": v, "days": [d.isoformat() for d in DAYS], "ops": ops, "cats": cats, "stops": [s[:3] for s in stops], "trips": out, "geo": geo}, open(f"{OUT}/trains.json", "w"), ensure_ascii=False, separators=(",", ":"))
json.dump(sorted(rail), open(f"{OUT}/routes.json", "w"), separators=(",", ":"))
print(f"{v}: {len(out)} Züge an {len(DAYS)} Tagen, {len(stops)} Halte, {len(pairs)} Paare, {len(geo)} Linien, ohne Weg {len(miss)}, Halt-Nummern ungewöhnlich {odd}")
print("Ohne Weg im Netz (häufigste):", *miss.most_common(12), sep="\n  ", file=sys.stderr)
if len(out) < 5000: sys.exit("Zu wenige Züge, etwas stimmt nicht.")  # nichts Halbes veröffentlichen
