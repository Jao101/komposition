# Bahnhöfe der Schweiz mit Kürzel (DiDok) → data/halte.json (Bahnhofsuche: Kürzel wie «ZUE», sofort beim Tippen und ohne Netz).
# Quelle: SBB Open Data (data.sbb.ch), «Dienststellen» und «Passagierfrequenz» (nur für die Reihenfolge: grosse Bahnhöfe zuerst).
# Einmal im Jahr nach dem Fahrplanwechsel neu erzeugen:  python3 -I scripts/halte.py data/halte.json
# Format: [[Nummer ohne 85 vorne, Name, Kürzel, Breite, Länge], …]
import datetime, json, sys, urllib.parse, urllib.request

def get(ds, **p):
    u = f"https://data.sbb.ch/api/explore/v2.1/catalog/datasets/{ds}/exports/json?" + urllib.parse.urlencode(p)
    return json.load(urllib.request.urlopen(urllib.request.Request(u, headers={"User-Agent": "komposition (github.com/Jao101/komposition)"}), timeout=90))

freq = {}
for r in get("passagierfrequenz", select="uic,jahr_annee_anno,dtv_tjm_tgm"):
    if r["uic"] and r["dtv_tjm_tgm"]: freq.setdefault(int(r["uic"]), {})[str(r["jahr_annee_anno"])] = r["dtv_tjm_tgm"]
size = lambda no: (lambda y: y[max(y)] if y else 0)(freq.get(no, {}))
today = datetime.date.today().isoformat()
L = [d for d in get("dienststellen-gemass-opentransportdataswiss", select="number,designationofficial,abbreviation,geopos,meansoftransport,stoppoint,validfrom,validto", where="uiccountrycode=85 and stoppoint='true'")
     if d["geopos"] and "TRAIN" in str(d["meansoftransport"]) and d["validfrom"] <= today <= d["validto"]]
L.sort(key=lambda d: (-size(d["number"]), d["designationofficial"]))
assert len(L) > 1500, "Quelle unvollständig"
rows = [[d["number"] - 8500000, d["designationofficial"], d["abbreviation"] or "", round(d["geopos"]["lat"], 4), round(d["geopos"]["lon"], 4)] for d in L]
with open(sys.argv[1], "w", encoding="utf-8") as f: f.write("[" + ",\n".join(json.dumps(r, ensure_ascii=False, separators=(",", ":")) for r in rows) + "]\n")
print(len(rows), "Bahnhöfe")
