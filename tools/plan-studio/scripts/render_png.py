# AI copy: a cw3-plan/2 JSON file drawn as a flat, color-coded PNG for machine checks (vision
# model review, zone overlap): python3 scripts/render_png.py plan.json out.png
# The human copy, drawn to drafting conventions, is scripts/render_drafting.py.
# Options: --zones draws each object's use zones; --bagua draws the bagua grid on the main floor.
# A two-story plan draws its floors one above the other, main floor on top. Labels use DejaVu Sans,
# sized to read on a phone: room names bold, sizes in feet and inches.
import json, sys
from PIL import Image, ImageDraw, ImageFont
import re
def font(size, bold=False):
    try: return ImageFont.truetype(f"/usr/share/fonts/truetype/dejavu/DejaVuSans{'-Bold' if bold else ''}.ttf", size)
    except OSError: return ImageFont.load_default()
F_TITLE, F_ROOM, F_DIM, F_OBJ = font(30, True), font(19, True), font(16), font(12)
label = lambda k: re.sub(r'(?<=[a-z])(?=[A-Z0-9])', ' ', k).lower()
def ftin(v):
    """Decimal feet to feet and inches, to the nearest half inch: 15.875 -> 15'-10 1/2"."""
    h = round(v * 24)
    ft, rem = divmod(h, 24)
    inch, half = divmod(rem, 2)
    return f"{ft}'-{inch}{' 1/2' if half else ''}\""

plan = json.load(open(sys.argv[1])); LEVELS = plan["levels"]; S = 28; pad = 3; GAP = 4
xs = [p[0] for L in LEVELS for r in L["rooms"] for p in r["boundary"]]; ys = [p[1] for L in LEVELS for r in L["rooms"] for p in r["boundary"]]
X0, X1, Y0, Y1 = min(xs)-pad, max(xs)+pad, min(ys)-pad-6, max(ys)+pad+10
span = X1 - X0; tall = Y1 - Y0
im = Image.new("RGB", (int(span*S), int((tall*len(LEVELS) + GAP*(len(LEVELS)-1))*S)), "white"); d = ImageDraw.Draw(im)
col = {"garage":"#e6e6e6","hall":"#ffffff","entry":"#ffffff","stair":"#f7f2d9"}
ZC = {"appliance": "#d35400", "fixture": "#2471a3", "casework": "#7d6608", "furniture": "#566573"}
show_zones = "--zones" in sys.argv
for li, L in enumerate(LEVELS):
    oy = li * (tall + GAP)
    P = lambda x, y, oy=oy: ((x-X0)*S, (Y1-y+oy)*S)
    d.text(P(X0 + 1, Y1 - 1), L.get("name", f"Level {li+1}").upper(), fill="black", font=F_TITLE)
    for r in L["rooms"]:
        b = r["boundary"]; d.polygon([P(*p) for p in b], fill=col.get(r["type"], "#f3eee4" if r["type"] in ("kitchen","dining","living","office","bonus") else "#e8eef6"))
    for p in L.get("porches", []): d.polygon([P(*q) for q in p["boundary"]], outline="#aaa", fill="#efe6d2" if p.get("kind") == "engawa" else None)
    if L.get("genkan"): d.polygon([P(*q) for q in L["genkan"]["boundary"]], fill="#d9d2c3", outline="#7d6608")
    for st in plan.get("stairs", []):
        for f in st["flights"]:
            x0, y0, x1, y1 = f["body"]
            if li == 0 or f is st["flights"][1]:
                n = f["treads"]
                for i in range(n + 1):
                    y = y0 + (y1 - y0) * i / n
                    d.line([P(x0, y), P(x1, y)], fill="#b7a46a", width=1)
        if li == 1:
            for g in st.get("guards", []):
                d.line([P(g["from"], g["at"]), P(g["to"], g["at"])], fill="#2e86c1", width=3)
    walls = {w["id"]: w for w in L["walls"]}
    for w in L["walls"]:
        d.line([P(*w["start"]), P(*w["end"])], fill="black", width=max(2,int(w["thickness"]*S)))
    for o in L["openings"]:
        w = walls.get(o["wall"])
        if not w: continue
        horiz = abs(w["start"][1]-w["end"][1]) < 1e-6; cx, cy = o["center"]; hw = o["width"]/2
        a, b = ((cx-hw, cy), (cx+hw, cy)) if horiz else ((cx, cy-hw), (cx, cy+hw))
        d.line([P(*a), P(*b)], fill="white", width=int(0.6*S))
        if o["kind"] == "window": d.line([P(*a), P(*b)], fill="#1f77b4", width=3)
        elif o["kind"] == "door":
            hx, hy = o["hingePoint"]; sx, sy = o["swingDirection"]; tip = (hx+sx*o["width"], hy+sy*o["width"])
            d.line([P(hx,hy), P(*tip)], fill="#c0392b", width=2)
        else: d.line([P(*a), P(*b)], fill="#888", width=2)
    for o in L.get("objects", []):
        c = ZC.get(o["category"], "#555")
        if show_zones:
            for z in o["zones"]:
                x0, y0, x1, y1 = z["rect"]; d.rectangle([P(x0, y1), P(x1, y0)], outline=c if z["exclusive"] else "#bbbbbb")
        x0, y0, x1, y1 = o["body"]; d.rectangle([P(x0, y1), P(x1, y0)], fill="#ffffff", outline=c, width=2)
        bw = (x1 - x0) * S; t = label(o["kind"])
        if d.textlength(t, font=F_OBJ) > bw - 4: t = t.split()[-1]
        if d.textlength(t, font=F_OBJ) <= bw - 4: d.text(P((x0 + x1) / 2, (y0 + y1) / 2), t, fill=c, font=F_OBJ, anchor="mm")
    if show_zones:
        for z in L.get("landings", []):
            x0, y0, x1, y1 = z["rect"]; d.rectangle([P(x0, y1), P(x1, y0)], outline="#27ae60", width=2)
    for r in L["rooms"]:
        b = r["boundary"]; cx = sum(p[0] for p in b)/4; cy = sum(p[1] for p in b)/4
        w = max(p[0] for p in b)-min(p[0] for p in b); h = max(p[1] for p in b)-min(p[1] for p in b)
        if r["type"] != "hall":
            x, y = P(cx, cy)
            d.text((x, y - 11), r["name"], fill="black", font=F_ROOM, anchor="mm", stroke_width=3, stroke_fill="white")
            d.text((x, y + 11), f'{ftin(w)} x {ftin(h)}', fill="#333", font=F_DIM, anchor="mm", stroke_width=3, stroke_fill="white")
    # Optional bagua overlay (Chris, 2026-12-02): a 3 by 3 grid over the house, garage left out,
    # rows counted from the front door wall (the front is y = 0). Drawn on the main floor.
    if "--bagua" in sys.argv and li == 0:
        H = [r for r in L["rooms"] if r["type"] != "garage"]
        bx = [p[0] for r in H for p in r["boundary"]]; by = [p[1] for r in H for p in r["boundary"]]
        gx0, gx1, gy0, gy1 = min(bx), max(bx), min(by), max(by)
        names = [["knowledge", "career", "helpful people"], ["family", "center", "children"], ["wealth", "fame", "relationships"]]
        for row in range(3):
            for c in range(3):
                x0 = gx0 + c*(gx1-gx0)/3; x1 = gx0 + (c+1)*(gx1-gx0)/3; y0 = gy0 + row*(gy1-gy0)/3; y1 = gy0 + (row+1)*(gy1-gy0)/3
                d.rectangle([P(x0, y1), P(x1, y0)], outline="#8e44ad", width=2)
                d.text(P(x0 + 0.4, y1 - 0.4), names[row][c], fill="#8e44ad", font=F_DIM)
im.save(sys.argv[2]); print(im.size)
