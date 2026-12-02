# Draw a cw3-plan/2 JSON file as a PNG with Pillow: python3 scripts/render_png.py plan.json out.png
import json, sys
from PIL import Image, ImageDraw
plan = json.load(open(sys.argv[1])); L = plan["levels"][0]; S = 14; pad = 3
xs = [p[0] for r in L["rooms"] for p in r["boundary"]]; ys = [p[1] for r in L["rooms"] for p in r["boundary"]]
X0, X1, Y0, Y1 = min(xs)-pad, max(xs)+pad, min(ys)-pad-6, max(ys)+pad+10
im = Image.new("RGB", (int((X1-X0)*S), int((Y1-Y0)*S)), "white"); d = ImageDraw.Draw(im)
P = lambda x, y: ((x-X0)*S, (Y1-y)*S)
col = {"garage":"#e6e6e6","hall":"#ffffff","entry":"#ffffff"}
for r in L["rooms"]:
    b = r["boundary"]; d.polygon([P(*p) for p in b], fill=col.get(r["type"], "#f3eee4" if r["type"] in ("kitchen","dining","living","office") else "#e8eef6"))
for p in L.get("porches", []): d.polygon([P(*q) for q in p["boundary"]], outline="#aaa")
for w in L["walls"]:
    d.line([P(*w["start"]), P(*w["end"])], fill="black", width=max(2,int(w["thickness"]*S)))
for o in L["openings"]:
    walls = {w["id"]: w for w in L["walls"]}; w = walls.get(o["wall"])
    if not w: continue
    horiz = abs(w["start"][1]-w["end"][1]) < 1e-6; cx, cy = o["center"]; hw = o["width"]/2
    a, b = ((cx-hw, cy), (cx+hw, cy)) if horiz else ((cx, cy-hw), (cx, cy+hw))
    d.line([P(*a), P(*b)], fill="white", width=int(0.6*S))
    if o["kind"] == "window": d.line([P(*a), P(*b)], fill="#1f77b4", width=3)
    elif o["kind"] == "door":
        hx, hy = o["hingePoint"]; sx, sy = o["swingDirection"]; tip = (hx+sx*o["width"], hy+sy*o["width"])
        d.line([P(hx,hy), P(*tip)], fill="#c0392b", width=2)
    else: d.line([P(*a), P(*b)], fill="#888", width=2)
ZC = {"appliance": "#d35400", "fixture": "#2471a3", "casework": "#7d6608", "furniture": "#566573"}
show_zones = "--zones" in sys.argv
for o in L.get("objects", []):
    c = ZC.get(o["category"], "#555")
    if show_zones:
        for z in o["zones"]:
            x0, y0, x1, y1 = z["rect"]; d.rectangle([P(x0, y1), P(x1, y0)], outline=c if z["exclusive"] else "#bbbbbb")
    x0, y0, x1, y1 = o["body"]; d.rectangle([P(x0, y1), P(x1, y0)], fill="#ffffff", outline=c, width=2)
    d.text(P(x0 + 0.1, y1 - 0.15), o["kind"][:6], fill=c)
for r in L["rooms"]:
    b = r["boundary"]; cx = sum(p[0] for p in b)/4; cy = sum(p[1] for p in b)/4
    w = max(p[0] for p in b)-min(p[0] for p in b); h = max(p[1] for p in b)-min(p[1] for p in b)
    if r["type"] != "hall": d.text(P(cx-2.5, cy+0.3), f'{r["name"]}\n{w:g} x {h:g}', fill="black")
im.save(sys.argv[2]); print(im.size)
