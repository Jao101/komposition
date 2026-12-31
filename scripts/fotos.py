# Fotos fürs Sammelalbum: python3 scripts/fotos.py <wahl.json> <Ordner mit den geladenen Fotos>
# wahl.json: { Schlüssel der Karte: { t: Dateiname auf Wikimedia Commons oder ganze Adresse (Flickr), by, lic, schnitt?: [Mitte x, Mitte y, Zoom] } }. Schreibt img/fz/*.webp und js/lib/fotodata.js.
import hashlib, json, os, sys
from PIL import Image, ImageOps

W, H = 640, 360
wahl = json.load(open(sys.argv[1])); os.makedirs("img/fz", exist_ok=True)
for f in os.listdir("img/fz"):
    if f[:-5] not in wahl: os.remove("img/fz/" + f)
for k, x in wahl.items():
    im = ImageOps.exif_transpose(Image.open(f"{sys.argv[2]}/{k}.jpg")).convert("RGB"); cx, cy, z = x.get("schnitt", [.5, .5, 1])
    w = min(im.width, im.height * W / H) / z; h = w * H / W
    l = min(max(cx * im.width - w / 2, 0), im.width - w); t = min(max(cy * im.height - h / 2, 0), im.height - h)
    im.resize((W, H), Image.LANCZOS, box=(l, t, l + w, t + h)).save(f"img/fz/{k}.webp", quality=64, method=6)
with open("js/lib/fotodata.js", "w") as f:
    f.write("// Erzeugt mit scripts/fotos.py: Karte -> [Fotograf, Lizenz, Datei auf Wikimedia Commons oder Adresse, Prüfsumme]\nexport const FOTOS = {\n")
    for k in sorted(wahl): f.write(f"  {json.dumps(k)}: {json.dumps([wahl[k]['by'], wahl[k]['lic'], wahl[k]['t'], hashlib.sha256(open(f'img/fz/{k}.webp', 'rb').read()).hexdigest()[:6]], ensure_ascii=False)},\n")
    f.write("};\n")
print(len(wahl), "Fotos,", sum(os.path.getsize("img/fz/" + f) for f in os.listdir("img/fz")) // 1024, "KB")
