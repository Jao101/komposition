# Umsteigezeiten pro Bahnhof, Gleise am gleichen Perron und Fusswege von der Haltestelle zum Bahnhof → data/umsteig.json (für «Anschlüsse» auf der Live-Seite und live-push).
# Quelle: opentransportdata.swiss, Fahrplan HRDF (UMSTEIGB: Mindest-Umsteigezeit, METABHF: Fusswege) und GTFS (stops.txt: Haltekanten).
# Einmal im Jahr nach dem Fahrplanwechsel neu erzeugen:
#   python3 -I scripts/umsteig.py hrdf.zip gtfs.zip trains.json data/umsteig.json
# trains.json (Branch trains-data) sagt, an welchen Bahnhöfen Züge halten.
# Format: { quelle, min: { "7": "zurichhb|…", … }, perron: { "zurichhb": "4/5,6/7,…" }, fuss: { "8503121": ["Rüti ZH", "rutizhbahnhof:2|…"] } }, Namen klein, ohne Akzente und Leerzeichen.
import collections, csv, io, json, re, sys, unicodedata, zipfile

HRDF, GTFS, TRAINS, OUT = sys.argv[1:5]
nn = lambda s: re.sub(r"[^a-z0-9]", "", "".join(c for c in unicodedata.normalize("NFD", s.lower()) if not unicodedata.combining(c)))

need, h = {}, zipfile.ZipFile(HRDF)
for l in io.TextIOWrapper(h.open(next(n for n in h.namelist() if n.split("/")[-1] == "UMSTEIGB")), "utf-8"):
    no, m, name = l[:7], max(int(l[8:10]), int(l[11:13])), l[14:].strip()
    if no == "9999999" or m > 20: continue
    if m > 2 and (no.startswith("85") or "," not in name): need[nn(name)] = max(m, need.get(nn(name), 0))

groups = collections.defaultdict(lambda: collections.defaultdict(set))
for s in csv.DictReader(io.TextIOWrapper(zipfile.ZipFile(GTFS).open("stops.txt"), "utf-8-sig")):
    m = re.fullmatch(r"ch:1:sloid:(\d+):(\d+):\w+", s["stop_id"])
    if not m or not s["didok"].startswith("85") or "," in s["stop_name"]: continue
    need.setdefault(nn(s["stop_name"]), 2)  # Schweizer Bahnhof ohne eigenen Wert: Standard 2 Min.
    groups[nn(s["stop_name"])][m[1] + ":" + m[2]].update(int(x) for x in re.findall(r"\d+", s["platform_code"]))
perron = {}
for k, g in groups.items():
    # Nur glaubwürdige Perrons: genau zwei Gleise, höchstens zwei Nummern auseinander (in Lausanne steht z. B. alles in einer Gruppe)
    P = sorted(tuple(sorted(v)) for v in g.values() if len(v) == 2 and max(v) - min(v) <= 2)
    if P and need[k] > 2: perron[k] = ",".join("/".join(map(str, p)) for p in P)

# Fussweg Haltestelle → nächster Bahnhof mit Zügen (kürzester Weg, höchstens 20 Min.)
hf = lambda n: io.TextIOWrapper(h.open(next(x for x in h.namelist() if x.split("/")[-1] == n)), "utf-8")
names = {l[:7]: l[12:].split("$")[0].strip() for l in hf("BAHNHOF")}
rail = {nn(s[0]) for s in json.load(open(TRAINS))["stops"]}
way = {}
for l in hf("METABHF"):
    m = re.match(r"(\d{7}) (\d{7}) (\d{3})\s*$", l)
    if not m or not m[1].startswith("85") or not m[2].startswith("85") or int(m[3]) > 20: continue
    a, b = names.get(m[1], ""), names.get(m[2], "")
    if "," not in a or "," in b or nn(b) not in rail: continue
    v = (max(1, int(m[3])), m[2], b)
    if nn(a) not in way or v < way[nn(a)]: way[nn(a)] = v
fuss = {}
for a, (m, no, b) in sorted(way.items()): fuss.setdefault(no, [b, []])[1].append(f"{a}:{m}")

by = collections.defaultdict(list)
for k, m in need.items():
    if m != 5: by[m].append(k)  # 5 Min. nimmt die App ohnehin an, wenn ein Bahnhof fehlt
json.dump({"quelle": "opentransportdata.swiss, Fahrplan (HRDF UMSTEIGB und METABHF, GTFS stops)", "min": {str(m): "|".join(sorted(by[m])) for m in sorted(by)}, "perron": dict(sorted(perron.items())),
           "fuss": {k: [n, "|".join(L)] for k, (n, L) in sorted(fuss.items())}},
          open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
print({m: len(v) for m, v in sorted(by.items())}, len(perron), "Bahnhöfe mit Perrons,", len(way), "Haltestellen mit Fussweg")
