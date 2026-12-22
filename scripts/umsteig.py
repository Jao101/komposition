# Umsteigezeiten pro Bahnhof und Gleise am gleichen Perron → data/umsteig.json (für «Anschlüsse» auf der Live-Seite und live-push).
# Quelle: opentransportdata.swiss, Fahrplan HRDF (Datei UMSTEIGB: Mindest-Umsteigezeit) und GTFS (stops.txt: Haltekanten).
# Einmal im Jahr nach dem Fahrplanwechsel neu erzeugen:
#   python3 -I scripts/umsteig.py hrdf.zip gtfs.zip data/umsteig.json
# Format: { quelle, min: { "7": "zurichhb|…", … }, perron: { "zurichhb": "4/5,6/7,…" } }, Namen klein, ohne Akzente und Leerzeichen.
import collections, csv, io, json, re, sys, unicodedata, zipfile

HRDF, GTFS, OUT = sys.argv[1:4]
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

by = collections.defaultdict(list)
for k, m in need.items():
    if m != 5: by[m].append(k)  # 5 Min. nimmt die App ohnehin an, wenn ein Bahnhof fehlt
json.dump({"quelle": "opentransportdata.swiss, Fahrplan (HRDF UMSTEIGB, GTFS stops)", "min": {str(m): "|".join(sorted(by[m])) for m in sorted(by)}, "perron": dict(sorted(perron.items()))},
          open(OUT, "w"), ensure_ascii=False, separators=(",", ":"))
print({m: len(v) for m, v in sorted(by.items())}, len(perron), "Bahnhöfe mit Perrons")
