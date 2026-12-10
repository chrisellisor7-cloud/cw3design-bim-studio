# Human copy of a cw3-plan/2 plan: one floor plan sheet per level, drawn to standard
# architectural drafting conventions (Chris, 2026-12-02: "The human copy should follow standard
# drafting conventions"). The AI copy stays in render_png.py (flat colors, labeled zones).
#
#   python3 scripts/render_drafting.py plan.json out_prefix [--title "Two-story, option 1"]
#
# Writes out_prefix-A101.png, -A102.png ... and out_prefix.pdf (all sheets, one per page).
#
# What is drawn, and the convention each follows:
#   walls      cut walls get the heaviest line; exterior walls solid poche, interior walls gray
#   doors      leaf drawn open 90 degrees with a thin quarter-circle swing; numbered circle tags
#   windows    jambs, both wall faces and a glass line; lettered hexagon tags outside the wall
#   sliders    two offset panels; overhead garage door as a hidden (dashed) panel and tracks
#   stairs     treads, arrow with UP or DN and the riser count, break line at the cut plane,
#              treads above the cut dashed (main floor); guards on the upper floor
#   fixtures   plumbing, appliance and furniture symbols drawn by orientation (facing)
#   casework   counters with upper cabinets dashed at 12 in; closet shelf and rod center line
#   ceiling    smoke (SD), carbon monoxide (CO) and exhaust fan (EF) symbols
#   dims       three exterior strings per side: openings, walls, overall; slash ticks
#   annotation room tags (name and size), plan north, graphic scale, legend, door and window
#              schedules, title block with sheet number
# Sizes are in feet and inches. Model space, so the scale is set for reading on a screen; the
# graphic scale bar stays true at any zoom.
import json, math, sys
from PIL import Image, ImageDraw, ImageFont

SS = 2                  # supersample, then downsample for smooth lines
S = 30 * SS             # pixels per foot on the sheet
INK = (20, 20, 20)
GRAY = (120, 120, 120)
PAPER = (255, 255, 255)
POCHE_EXT = (45, 45, 45)
POCHE_INT = (150, 150, 150)

def font(px, bold=False, mono=False):
    name = 'DejaVuSansMono' if mono else 'DejaVuSans'
    try: return ImageFont.truetype(f"/usr/share/fonts/truetype/dejavu/{name}{'-Bold' if bold else ''}.ttf", px * SS)
    except OSError: return ImageFont.load_default()

F_SHEET, F_ROOM, F_SIZE, F_DIM, F_TAG, F_NOTE, F_SMALL = font(34, True), font(19, True), font(15), font(14), font(12, True), font(13), font(11)

def ftin(v):
    h = round(v * 24); ft, rem = divmod(h, 24); inch, half = divmod(rem, 2)
    return f"{ft}'-{inch}{' 1/2' if half else ''}\""

def W(px): return max(1, int(round(px * SS)))   # line weight in final pixels

# ---------- sheet frame ----------
plan = json.load(open(sys.argv[1])); prefix = sys.argv[2]
title = sys.argv[sys.argv.index('--title') + 1] if '--title' in sys.argv else plan.get('notes', ['Plan'])[0] if isinstance(plan.get('notes'), list) and plan.get('notes') else 'Floor plan'
LEVELS = plan['levels']
pts = []
for L in LEVELS:
    for r in L['rooms']: pts += r['boundary']
    for p in L.get('porches', []): pts += p['boundary']
gx0 = min(p[0] for p in pts); gx1 = max(p[0] for p in pts); gy0 = min(p[1] for p in pts); gy1 = max(p[1] for p in pts)
DIM0, DIMSTEP = 2.0, 2.0          # first dimension line 2 ft out, then every 2 ft
MARG = DIM0 + 3 * DIMSTEP + 2.5
X0, X1, Y0, Y1 = gx0 - MARG, gx1 + MARG, gy0 - MARG, gy1 + MARG
TOP_PX = 90 * SS
PANEL = 560 * SS                  # schedules and title block on the right
SHEET_W = int((X1 - X0) * S) + PANEL
SHEET_H = max(TOP_PX + int((Y1 - Y0) * S) + 150 * SS, 1500 * SS)
TOP = 90 * SS                     # room above the drawing for the sheet heading

def P(x, y): return ((x - X0) * S, TOP + (Y1 - y) * S)

def dashed(d, a, b, fill, width, dash=0.45, gap=0.3):
    (ax, ay), (bx, by) = a, b
    L = math.hypot(bx - ax, by - ay)
    if L < 1e-9: return
    ux, uy = (bx - ax) / L, (by - ay) / L
    t = 0.0
    while t < L:
        e = min(L, t + dash)
        d.line([P(ax + ux * t, ay + uy * t), P(ax + ux * e, ay + uy * e)], fill=fill, width=width)
        t = e + gap

def text_rot(img, xy, s, fnt, fill=INK, angle=90):
    w = int(fnt.getlength(s)) + 8; h = int(fnt.size * 1.4)
    t = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    ImageDraw.Draw(t).text((w / 2, h / 2), s, font=fnt, fill=fill, anchor='mm')
    t = t.rotate(angle, expand=True)
    img.paste(t, (int(xy[0] - t.width / 2), int(xy[1] - t.height / 2)), t)

def ellipse_pts(cx, cy, rx, ry, n=40):
    return [(cx + rx * math.cos(2 * math.pi * i / n), cy + ry * math.sin(2 * math.pi * i / n)) for i in range(n)]

# ---------- objects in their own frame: u across the width, v from the back (0) to the front (1) ----------
def frame(o):
    x0, y0, x1, y1 = o['body']; f = o.get('facing') or [0, 1]
    if f == [0, 1]:  return lambda u, v: (x0 + u * (x1 - x0), y0 + v * (y1 - y0)), x1 - x0, y1 - y0
    if f == [0, -1]: return lambda u, v: (x1 - u * (x1 - x0), y1 - v * (y1 - y0)), x1 - x0, y1 - y0
    if f == [1, 0]:  return lambda u, v: (x0 + v * (x1 - x0), y1 - u * (y1 - y0)), y1 - y0, x1 - x0
    return lambda u, v: (x1 - v * (x1 - x0), y0 + u * (y1 - y0)), y1 - y0, x1 - x0

def poly(d, F, uv, outline=INK, width=W(1.2), fill=None, close=True):
    q = [P(*F(u, v)) for u, v in uv]
    if fill is not None or close: d.polygon(q, outline=outline, fill=fill, width=width)
    else: d.line(q, fill=outline, width=width)

def rect_uv(u0, v0, u1, v1): return [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]

def label_at(d, F, u, v, s, fnt=F_SMALL, fill=INK):
    d.text(P(*F(u, v)), s, font=fnt, fill=fill, anchor='mm')

def draw_object(d, o):
    k = o['kind']; F, w, dp = frame(o)
    thin, med = W(1.0), W(1.4)
    if k == 'wcWall':
        x0, y0, x1, y1 = o['body']; d.rectangle([P(x0, y1), P(x1, y0)], fill=POCHE_INT, outline=INK, width=W(2)); return
    if k == 'toilet':
        poly(d, F, rect_uv(0.18, 0.0, 0.82, 0.28), width=med)
        bowl = [((u - 0.5) * 0.66 + 0.5, (v - 0.5) * 0.66 + 0.62) for u, v in ellipse_pts(0.5, 0.5, 0.5, 0.5)]
        poly(d, F, bowl, width=med)
        seat = [((u - 0.5) * 0.42 + 0.5, (v - 0.5) * 0.5 + 0.64) for u, v in ellipse_pts(0.5, 0.5, 0.5, 0.5)]
        poly(d, F, seat, width=thin); return
    if k in ('sink', 'vanity', 'vanity2'):
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        centers = [0.27, 0.73] if k == 'vanity2' else [0.5]
        for c in centers:
            rx = min(0.3, 0.75 / max(w, 0.1)) if k == 'vanity2' else 0.32
            poly(d, F, ellipse_pts(c, 0.55, rx, 0.3), width=thin)
            poly(d, F, [(c, 0.08), (c, 0.22)], width=thin, close=False)
        return
    if k == 'tub':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        poly(d, F, rect_uv(0.06, 0.12, 0.94, 0.88), width=thin)
        poly(d, F, ellipse_pts(0.12, 0.5, 0.025, 0.05), width=thin); return
    if k == 'shower':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        poly(d, F, [(0, 0), (1, 1)], width=thin, close=False); poly(d, F, [(1, 0), (0, 1)], width=thin, close=False)
        poly(d, F, ellipse_pts(0.5, 0.5, 0.04, 0.06), width=thin)
        poly(d, F, [(0, 1), (1, 1)], width=W(2.2), close=False); return   # curb
    if k == 'range':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        for cu, cv in ((0.28, 0.3), (0.72, 0.3), (0.28, 0.7), (0.72, 0.7)):
            poly(d, F, ellipse_pts(cu, cv, 0.15, 0.13), width=thin)
        return
    if k == 'fridge':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med); poly(d, F, [(0, 0.88), (1, 0.88)], width=thin, close=False)
        label_at(d, F, 0.5, 0.45, 'REF'); return
    if k == 'dishwasher':
        for a, b in ((0, 1), (1, 2), (2, 3), (3, 0)):
            c = rect_uv(0, 0, 1, 1); dashed(d, F(*c[a]), F(*c[b]), INK, thin, 0.3, 0.2)
        label_at(d, F, 0.5, 0.5, 'DW'); return
    if k in ('washer', 'dryer'):
        poly(d, F, rect_uv(0, 0, 1, 1), width=med); poly(d, F, ellipse_pts(0.5, 0.52, 0.32, 0.32), width=thin)
        label_at(d, F, 0.5, 0.52, 'W' if k == 'washer' else 'D'); return
    if k == 'stack':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med); poly(d, F, ellipse_pts(0.5, 0.52, 0.32, 0.32), width=thin)
        label_at(d, F, 0.5, 0.52, 'W/D'); return
    if k == 'counter':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        cut = min(1.0, 1.0 / max(dp, 0.1))   # upper cabinets 12 in deep, above the cut plane
        dashed(d, F(0, cut), F(1, cut), INK, thin, 0.3, 0.2); return
    if k in ('queenBed', 'kingBed', 'bed', 'twinBed'):
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        poly(d, F, rect_uv(0.08, 0.04, 0.46, 0.16), width=thin); poly(d, F, rect_uv(0.54, 0.04, 0.92, 0.16), width=thin)
        poly(d, F, [(0, 0.28), (1, 0.28)], width=thin, close=False)
        poly(d, F, [(0, 0.28), (0.18, 0.4), (1, 0.4)], width=thin, close=False); return
    if k == 'sofa':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        poly(d, F, rect_uv(0, 0, 1, 0.28), width=thin)
        poly(d, F, rect_uv(0, 0.28, 0.1, 1), width=thin); poly(d, F, rect_uv(0.9, 0.28, 1, 1), width=thin)
        for c in (0.367, 0.633): poly(d, F, [(c, 0.28), (c, 1)], width=thin, close=False)
        return
    if k.startswith('table'):
        x0, y0, x1, y1 = o['body']; d.rectangle([P(x0, y1), P(x1, y0)], outline=INK, width=med)
        long_x = (x1 - x0) >= (y1 - y0); n = 3 if k == 'table6' else 2; c = 1.5
        for i in range(n):
            if long_x:
                cx = x0 + (x1 - x0) * (i + 0.5) / n
                for yy in (y0 - 0.25 - c, y1 + 0.25):
                    d.rounded_rectangle([P(cx - c / 2, yy + c), P(cx + c / 2, yy)], radius=W(3), outline=INK, width=thin)
            else:
                cy = y0 + (y1 - y0) * (i + 0.5) / n
                for xx in (x0 - 0.25 - c, x1 + 0.25):
                    d.rounded_rectangle([P(xx, cy + c / 2), P(xx + c, cy - c / 2)], radius=W(3), outline=INK, width=thin)
        return
    if k == 'desk':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        cw = min(0.45, 1.6 / max(w, 0.1)); poly(d, F, [(0.5 - cw / 2, 1.08), (0.5 + cw / 2, 1.08), (0.5 + cw / 2, 1.08 + 1.6 / max(dp, .1)), (0.5 - cw / 2, 1.08 + 1.6 / max(dp, .1))], width=thin)
        return
    if k == 'fireplace':
        # Surround, firebox and the non-combustible hearth in front, dashed (IRC R1001.10). A direct-vent
        # gas unit vents through the wall behind it; the TV hangs above the mantel.
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        poly(d, F, [(0.28, 0.15), (0.72, 0.15), (0.8, 0.9), (0.2, 0.9)], width=thin)  # firebox, open to the room
        hv = 1 + (16 / 12) / max(dp, .1)
        for a, b in (((0, 1), (0, hv)), ((0, hv), (1, hv)), ((1, hv), (1, 1))):
            dashed(d, F(*a), F(*b), INK, thin, 0.6, 0.15)
        tv = o.get('fireplace', {}).get('tvAbove')
        label_at(d, F, 0.5, 0.55, 'FP', F_SMALL)
        # The note sits on the clear floor in front of the hearth, where the seating's view runs.
        if tv: label_at(d, F, 0.5, hv + 1.0 / max(dp, .1), 'TV ABOVE', F_SMALL)
        return
    if k == 'tv':
        poly(d, F, rect_uv(0.05, 0, 0.95, 0.2), width=med); label_at(d, F, 0.5, 0.6, 'TV'); return
    if k in ('rod', 'coat'):
        poly(d, F, rect_uv(0, 0, 1, 1), width=thin)
        dashed(d, F(0.5 / 2 if False else 0.0, 0.5), F(1, 0.5), INK, thin, 0.6, 0.15)
        label_at(d, F, 0.5, 0.5, 'SH & ROD' if k == 'rod' else 'HOOKS', F_SMALL); return
    if k == 'shelves':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        n = max(2, int(w / 0.6))
        for i in range(n): poly(d, F, [(i / n, 0), ((i + 1) / n, 1)], width=thin, close=False)
        return
    if k == 'airHandler':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med); poly(d, F, [(0, 0), (1, 1)], width=thin, close=False)
        label_at(d, F, 0.5, 0.3, 'AH'); return
    if k == 'getabako':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med); poly(d, F, [(0, 0), (1, 1)], width=thin, close=False)
        label_at(d, F, 0.5, 0.5, 'SHOE'); return
    if k.startswith('dresser') or k == 'bench':
        poly(d, F, rect_uv(0, 0, 1, 1), width=med)
        if k.startswith('dresser'): poly(d, F, [(0, 0.85), (1, 0.85)], width=thin, close=False)
        return
    poly(d, F, rect_uv(0, 0, 1, 1), width=thin)

# ---------- walls and openings ----------
def wall_rect(w, grow=0.0):
    (ax, ay), (bx, by) = w['start'], w['end']; t = w['thickness'] / 2 + grow
    if abs(ay - by) < 1e-6: return (min(ax, bx) - t, ay - t, max(ax, bx) + t, ay + t)
    return (ax - t, min(ay, by) - t, ax + t, max(ay, by) + t)

def in_rooms(L, x, y):
    for r in L['rooms']:
        b = r['boundary']; xs = [p[0] for p in b]; ys = [p[1] for p in b]
        if min(xs) < x < max(xs) and min(ys) < y < max(ys): return r
    return None

def draw_level(li, L, sheet_no, total_area):
    img = Image.new('RGB', (SHEET_W, SHEET_H), PAPER); d = ImageDraw.Draw(img)
    walls = {w['id']: w for w in L['walls']}
    # porches: thin outline, slab label; an engawa is a covered wood veranda
    for p in L.get('porches', []):
        b = p['boundary']; d.polygon([P(*q) for q in b], outline=INK, width=W(1.2))
        xs_ = [q[0] for q in b]; ys_ = [q[1] for q in b]
        cx = sum(xs_) / len(b); cy = sum(ys_) / len(b)
        if p.get('kind') == 'engawa':
            for k in range(1, int((max(xs_) - min(xs_)) / 0.5)):   # deck boards across the veranda
                x = min(xs_) + k * 0.5; d.line([P(x, min(ys_)), P(x, max(ys_))], fill=(170, 170, 170), width=W(0.6))
            d.text(P(cx, cy), 'ENGAWA (COVERED VERANDA)', font=F_SIZE, fill=INK, anchor='mm', stroke_width=3 * SS, stroke_fill=PAPER)
        else:
            d.text(P(cx, cy), 'PORCH', font=F_SIZE, fill=INK, anchor='mm')
    # genkan: tile hatch on a 1 ft grid, flush with the threshold
    g = L.get('genkan')
    if g:
        b = g['boundary']; gx0_ = min(q[0] for q in b); gx1_ = max(q[0] for q in b); gy0_ = min(q[1] for q in b); gy1_ = max(q[1] for q in b)
        x = gx0_
        while x <= gx1_ + 1e-6: d.line([P(x, gy0_), P(x, gy1_)], fill=(165, 165, 165), width=W(0.6)); x += 1
        y = gy0_
        while y <= gy1_ + 1e-6: d.line([P(gx0_, y), P(gx1_, y)], fill=(165, 165, 165), width=W(0.6)); y += 1
        d.rectangle([P(gx0_, gy1_), P(gx1_, gy0_)], outline=INK, width=W(1.2))   # edge of the tile, no step
        d.text(P((gx0_ + gx1_) / 2, (gy0_ + gy1_) / 2), 'GENKAN, TILE, FLUSH', font=F_SMALL, fill=INK, anchor='mm', stroke_width=2 * SS, stroke_fill=PAPER)
    # stairs first, walls on top
    for st in plan.get('stairs', []):
        draw_stair(d, img, st, li, L)
    # objects
    for o in L.get('objects', []):
        draw_object(d, o)
    # walls: union outline, then poche
    for w in L['walls']:
        x0, y0, x1, y1 = wall_rect(w, grow=1.6 / S * SS)
        d.rectangle([P(x0, y1), P(x1, y0)], fill=INK)
    for w in L['walls']:
        x0, y0, x1, y1 = wall_rect(w)
        d.rectangle([P(x0, y1), P(x1, y0)], fill=POCHE_EXT if (w.get('exterior') or w.get('garage')) else POCHE_INT)
    # openings
    door_tags, win_tags = [], []
    for o in L['openings']:
        w = walls.get(o['wall'])
        if not w: continue
        draw_opening(d, img, L, w, o, door_tags, win_tags)
    # ceiling symbols are placed first; room tags keep clear of them
    CEIL.clear()
    for a in plan.get('alarms', []):
        if a.get('level', 0) != li: continue
        r = next((q for q in L['rooms'] if q['name'] == a['room']), None)
        if r: ceiling_symbol(d, r, 'SD' if a['kind'] == 'smoke' else 'CO', slot=0 if a['kind'] == 'smoke' else 1)
    for f in L.get('fans', []):
        r = next((q for q in L['rooms'] if q['name'] == f['room']), None)
        if r: ceiling_symbol(d, r, 'EF', slot=2, square=True)
    # room tags
    for r in L['rooms']:
        b = r['boundary']; xs = [p[0] for p in b]; ys = [p[1] for p in b]
        cx, cy = (min(xs) + max(xs)) / 2, (min(ys) + max(ys)) / 2; rw, rh = max(xs) - min(xs), max(ys) - min(ys)
        cx, cy = tag_spot(L, r, cx, cy, rw, rh)
        x, y = P(cx, cy)
        if r['type'] == 'hall':
            if rw * rh >= 20: d.text((x, y), 'HALL', font=F_SIZE, fill=INK, anchor='mm', stroke_width=3 * SS, stroke_fill=PAPER)
            continue
        if F_ROOM.getlength(r['name'].upper()) > (rw - 0.4) * S and rh > rw:
            text_rot(img, (x - 10 * SS, y), r['name'].upper(), F_ROOM)
            text_rot(img, (x + 10 * SS, y), f"{ftin(rw)} x {ftin(rh)}", F_SIZE)
            continue
        d.text((x, y - 11 * SS), r['name'].upper(), font=F_ROOM, fill=INK, anchor='mm', stroke_width=3 * SS, stroke_fill=PAPER)
        d.text((x, y + 10 * SS), f"{ftin(rw)} x {ftin(rh)}", font=F_SIZE, fill=INK, anchor='mm', stroke_width=3 * SS, stroke_fill=PAPER)
        if r['type'] == 'garage':
            d.text((x, y + 28 * SS), 'CONC. SLAB', font=F_SMALL, fill=INK, anchor='mm', stroke_width=3 * SS, stroke_fill=PAPER)
    dimensions(d, img, L)
    sheet_furniture(d, img, li, L, sheet_no, total_area, door_tags, win_tags)
    return img.resize((SHEET_W // SS, SHEET_H // SS), Image.LANCZOS)

def tag_spot(L, r, cx, cy, rw, rh):
    # Room tag: the spot nearest the room's center whose label box (about 5 by 1.6 ft) is clear of
    # every object, so the name never sits on a table or a bed.
    name_w = max(F_ROOM.getlength(r['name'].upper()), F_SIZE.getlength(ftin(rw) + ' x ' + ftin(rh))) / S + 0.4
    hw, hh = name_w / 2, 0.85
    if F_ROOM.getlength(r['name'].upper()) > (rw - 0.4) * S and rh > rw: hw, hh = 0.75, name_w / 2   # rotated tag
    b = r['boundary']; xs = [p[0] for p in b]; ys = [p[1] for p in b]
    bodies = [o['body'] for o in L.get('objects', [])] + [z['rect'] for o in L.get('objects', []) if o['kind'].startswith('table') for z in o['zones'] if z.get('kind') == 'seats']
    for st in plan.get('stairs', []):
        for f in st['flights']: bodies.append(f['body'])
    bodies += CEIL
    best = None
    for dy in [i * 0.5 for i in range(-12, 13)]:
        for dx in [i * 0.5 for i in range(-16, 17)]:
            x, y = cx + dx, cy + dy
            if x - hw < min(xs) + 0.3 or x + hw > max(xs) - 0.3 or y - hh < min(ys) + 0.3 or y + hh > max(ys) - 0.3: continue
            if any(x - hw < q[2] and q[0] < x + hw and y - hh < q[3] and q[1] < y + hh for q in bodies): continue
            dist = dx * dx + dy * dy
            if best is None or dist < best[0]: best = (dist, x, y)
    return (best[1], best[2]) if best else (cx, cy)

CEIL = []

def ceiling_symbol(d, r, s, slot=0, square=False):
    b = r['boundary']; xs = [p[0] for p in b]; ys = [p[1] for p in b]
    cx = min(xs) + 1.2 + slot * 1.4; cy = max(ys) - 1.2
    if cx > max(xs) - 0.8: cx = max(xs) - 0.8
    CEIL.append((cx - 0.6, cy - 0.6, cx + 0.6, cy + 0.6))
    x, y = P(cx, cy); rr = 0.55 * S
    if square: d.rectangle([x - rr, y - rr, x + rr, y + rr], outline=INK, fill=PAPER, width=W(1.2)); d.ellipse([x - rr * .7, y - rr * .7, x + rr * .7, y + rr * .7], outline=INK, width=W(1))
    else: d.ellipse([x - rr, y - rr, x + rr, y + rr], outline=INK, fill=PAPER, width=W(1.2))
    d.text((x, y), s, font=F_SMALL, fill=INK, anchor='mm')

def draw_opening(d, img, L, w, o, door_tags, win_tags):
    horiz = abs(w['start'][1] - w['end'][1]) < 1e-6; t = w['thickness'] / 2
    cx, cy = o['center']; hw = o['width'] / 2
    if horiz: a0, a1, c = cx - hw, cx + hw, cy
    else: a0, a1, c = cy - hw, cy + hw, cx
    pt = (lambda s, n: (s, c + n)) if horiz else (lambda s, n: (c + n, s))
    # cut the wall
    q0, q1 = P(*pt(a0, -t - 0.06)), P(*pt(a1, t + 0.06))
    d.rectangle([min(q0[0], q1[0]), min(q0[1], q1[1]), max(q0[0], q1[0]), max(q0[1], q1[1])], fill=PAPER)
    for s in (a0, a1): d.line([P(*pt(s, -t)), P(*pt(s, t))], fill=INK, width=W(2.2))   # jambs
    # which side is outside (exterior walls) and which side the tag goes
    inside_sign = 1 if in_rooms(L, *pt((a0 + a1) / 2, t + 0.4)) else -1
    k = o['kind']
    if k == 'window':
        for n in (-t, t): d.line([P(*pt(a0, n)), P(*pt(a1, n))], fill=INK, width=W(1))
        d.line([P(*pt(a0, -0.03)), P(*pt(a1, -0.03))], fill=INK, width=W(1)); d.line([P(*pt(a0, 0.03)), P(*pt(a1, 0.03))], fill=INK, width=W(1))
        tag = chr(ord('A') + len(win_tags)) if len(win_tags) < 26 else f"A{len(win_tags) - 25}"
        win_tags.append((tag, o))
        tx, ty = P(*pt((a0 + a1) / 2, -inside_sign * (t + 1.1)))
        hexagon(d, tx, ty, 0.48 * S, tag)
        return
    if k == 'slider':
        for n, (s0, s1) in ((-0.07, (a0, (a0 + a1) / 2 + 0.15)), (0.07, ((a0 + a1) / 2 - 0.15, a1))):
            d.line([P(*pt(s0, n)), P(*pt(s1, n))], fill=INK, width=W(2))
        for n in (-t, t): d.line([P(*pt(a0, n)), P(*pt(a1, n))], fill=INK, width=W(0.8))
    elif k == 'pocket':
        # Pocket door: the leaf drawn half open, its hidden part dashed inside the wall cavity.
        p0, p1 = (o['pocket'][0][0], o['pocket'][1][0]) if horiz else (o['pocket'][0][1], o['pocket'][1][1])
        c0, c1 = min(p0, p1), max(p0, p1)
        jamb = a0 if (c0 + c1) / 2 < (a0 + a1) / 2 else a1   # the jamb on the cavity side
        mid = (a0 + a1) / 2
        d.line([P(*pt(jamb, 0)), P(*pt(mid, 0))], fill=INK, width=W(2))   # leaf, half open
        dashed(d, pt(c0, 0), pt(c1, 0), INK, W(1.2), 0.35, 0.2)          # leaf's cavity in the wall
    elif k == 'garage':
        d.line([P(*pt(a0, 0)), P(*pt(a1, 0))], fill=INK, width=W(1.4))
        depth = o.get('height', 7.0) + 0.5
        for s in (a0, a1): dashed(d, pt(s, inside_sign * t), pt(s, inside_sign * (t + depth)), INK, W(1))
        dashed(d, pt(a0, inside_sign * (t + depth)), pt(a1, inside_sign * (t + depth)), INK, W(1))
        dashed(d, pt(a0, inside_sign * (t + 0.6)), pt(a1, inside_sign * (t + 0.6)), INK, W(1))
    elif k == 'door':
        hx, hy = o['hingePoint']; sx, sy = o['swingDirection']; wd = o['width']
        hx, hy = hx + sx * t, hy + sy * t           # hinge at the wall face on the swing side
        tip = (hx + sx * wd, hy + sy * wd)
        # closed position: from the hinge toward the far jamb, along the wall
        if horiz: far = (a1 if abs(o['hingePoint'][0] - a0) < abs(o['hingePoint'][0] - a1) else a0, hy)
        else: far = (hx, a1 if abs(o['hingePoint'][1] - a0) < abs(o['hingePoint'][1] - a1) else a0)
        d.line([P(hx, hy), P(*tip)], fill=INK, width=W(2))
        hc = P(hx, hy); r = wd * S
        ang = lambda p: math.degrees(math.atan2(P(*p)[1] - hc[1], P(*p)[0] - hc[0])) % 360
        e1, e2 = ang(tip), ang(far)
        start = e1 if (e2 - e1) % 360 <= 180 else e2
        d.arc([hc[0] - r, hc[1] - r, hc[0] + r, hc[1] + r], start=start, end=start + 90, fill=INK, width=W(1))
    else:
        return
    num = len(door_tags) + 1; door_tags.append((num, o))
    side = -1 if k == 'door' and ((o['swingDirection'][1] if horiz else o['swingDirection'][0]) > 0) else 1
    if k != 'door': side = -inside_sign if (w.get('exterior') or w.get('garage')) else 1
    tx, ty = P(*pt((a0 + a1) / 2, side * (t + 0.9)))
    rr = 0.42 * S; d.ellipse([tx - rr, ty - rr, tx + rr, ty + rr], outline=INK, fill=PAPER, width=W(1.2))
    d.text((tx, ty), str(num), font=F_TAG, fill=INK, anchor='mm')

def hexagon(d, x, y, r, s):
    q = [(x + r * math.cos(math.radians(60 * i)), y + r * math.sin(math.radians(60 * i))) for i in range(6)]
    d.polygon(q, outline=INK, fill=PAPER, width=W(1.2)); d.text((x, y), s, font=F_TAG, fill=INK, anchor='mm')

# ---------- stairs ----------
def draw_stair(d, img, st, li, L):
    if li not in (st.get('fromLevel', 0), st.get('toLevel', 1)): return
    b = st['boundary']; by0 = min(p[1] for p in b); by1 = max(p[1] for p in b); bx0 = min(p[0] for p in b); bx1 = max(p[0] for p in b)
    up = li == st.get('fromLevel', 0)
    fl = st['flights']
    d.rectangle([P(bx0, by1), P(bx1, by0)], outline=INK, width=W(1))
    if len(fl) == 2:
        land_low = fl[0]['body'][1] - by0 > 0.1
        # landing outline
        if land_low: dashed_or = (by0, fl[0]['body'][1])
        else: dashed_or = (fl[0]['body'][3], by1)
    cut_frac = 0.72
    if len(fl) == 2:
        f0 = fl[0]['body']; lo_ = (f0[1] - by0) > 0.1
        ly0, ly1 = (by0, f0[1]) if lo_ else (f0[3], by1)
        corners = [(bx0, ly0), (bx1, ly0), (bx1, ly1), (bx0, ly1), (bx0, ly0)]
        for a, b in zip(corners, corners[1:]):
            if up: dashed(d, a, b, INK, W(1), 0.3, 0.2)
            else: d.line([P(*a), P(*b)], fill=INK, width=W(1))
    for i, f in enumerate(fl):
        x0, y0, x1, y1 = f['body']; n = f['treads'] + 1
        land_low = (y0 - by0) > 0.1
        # flight 1 runs toward the landing, flight 2 away from it
        towards_low = land_low if i == 0 else not land_low
        for j in range(n + 1):
            y = y0 + (y1 - y0) * j / n
            frac = (y1 - y) / (y1 - y0) if towards_low else (y - y0) / (y1 - y0)   # 0 at the flight's start
            above_cut = up and (i > 0 or frac > cut_frac)
            if above_cut: dashed(d, (x0, y), (x1, y), INK, W(1), 0.3, 0.2)
            else: d.line([P(x0, y), P(x1, y)], fill=INK, width=W(1))
        for x in (x0, x1):
            if up and i > 0: dashed(d, (x, y0), (x, y1), INK, W(1), 0.3, 0.2)
            else: d.line([P(x, y0), P(x, y1)], fill=INK, width=W(1.2))
        if up and i == 0:
            yc = (y1 - (y1 - y0) * cut_frac) if towards_low else (y0 + (y1 - y0) * cut_frac)
            # break line: two parallel diagonals with a zigzag
            mx = (x0 + x1) / 2
            zig = [(x0, yc - 0.35), (mx - 0.25, yc - 0.1), (mx, yc + 0.35), (mx + 0.05, yc - 0.35), (mx + 0.3, yc + 0.1), (x1, yc + 0.35)]
            d.line([P(*p) for p in zig], fill=INK, width=W(1.4))
    # arrow on the walking line
    f0 = fl[0]['body']; land_low = (f0[1] - by0) > 0.1
    mx = (f0[0] + f0[2]) / 2
    ys, ye = (f0[3] - 0.4, f0[1] + 0.4) if land_low else (f0[1] + 0.4, f0[3] - 0.4)
    pts = [(mx, ys), (mx, ye)]
    if len(fl) == 2:
        f1 = fl[1]['body']; mx2 = (f1[0] + f1[2]) / 2
        ly = (by0 + f0[1]) / 2 if land_low else (f0[3] + by1) / 2
        pts = [(mx, ys), (mx, ly), (mx2, ly), (mx2, f1[3] - 0.4 if land_low else f1[1] + 0.4)]
    if up:
        cut_y = (f0[3] - (f0[3] - f0[1]) * cut_frac) if land_low else (f0[1] + (f0[3] - f0[1]) * cut_frac)
        pts = [(mx, ys), (mx, cut_y + (0.45 if land_low else -0.45))]
    if not up:
        pts = list(reversed(pts))
    d.line([P(*p) for p in pts], fill=INK, width=W(1.2))
    (ax, ay), (bx, by) = pts[-2], pts[-1]
    ang = math.atan2(by - ay, bx - ax); hl = 0.6
    for s in (-1, 1):
        a2 = ang + math.pi + s * math.radians(25)
        d.line([P(bx, by), P(bx + hl * math.cos(a2), by + hl * math.sin(a2))], fill=INK, width=W(1.2))
    lab = f"{'UP' if up else 'DN'} {st.get('risers', '')}R"
    sx, sy = pts[0]
    d.ellipse([P(sx, sy)[0] - W(3), P(sx, sy)[1] - W(3), P(sx, sy)[0] + W(3), P(sx, sy)[1] + W(3)], fill=INK)
    d.text(P(sx, sy + (-0.55 if land_low and up else 0.55) * (1 if not up else 1)), lab, font=F_TAG, fill=INK, anchor='mm', stroke_width=2 * SS, stroke_fill=PAPER)
    if not up:
        for g in st.get('guards', []):
            for off in (-0.08, 0.08):
                d.line([P(g['from'], g['at'] + off), P(g['to'], g['at'] + off)], fill=INK, width=W(1))

# ---------- dimensions ----------
def dimensions(d, img, L):
    ext = [w for w in L['walls'] if w.get('exterior') or w.get('garage')]
    if not ext: return
    rects = [wall_rect(w) for w in ext]
    fx0 = min(r[0] for r in rects); fx1 = max(r[2] for r in rects); fy0 = min(r[1] for r in rects); fy1 = max(r[3] for r in rects)
    pts_all = [q for r in L['rooms'] for q in r['boundary']] + [q for p in L.get('porches', []) for q in p['boundary']]
    ex0 = min(min(q[0] for q in pts_all), fx0); ex1 = max(max(q[0] for q in pts_all), fx1)
    ey0 = min(min(q[1] for q in pts_all), fy0); ey1 = max(max(q[1] for q in pts_all), fy1)
    H = [w for w in ext if abs(w['start'][1] - w['end'][1]) < 1e-6]
    V = [w for w in ext if abs(w['start'][0] - w['end'][0]) < 1e-6]
    def lo(w, i): return min(w['start'][i], w['end'][i])
    def hi(w, i): return max(w['start'][i], w['end'][i])
    # side: axis along which we measure (0 = x for front/back), the facing wall picker
    for side in ('front', 'back', 'left', 'right'):
        along = 0 if side in ('front', 'back') else 1
        across = 1 - along
        walls = H if along == 0 else V
        pick = min if side in ('front', 'left') else max
        def facing(s):
            c = [w['start'][across] for w in walls if lo(w, along) - 1e-6 <= s <= hi(w, along) + 1e-6]
            return pick(c) if c else None
        face_lo = fx0 if along == 0 else fy0; face_hi = fx1 if along == 0 else fy1
        wall_pts = {face_lo, face_hi}
        for w in walls:
            for s in (lo(w, along), hi(w, along)):
                if facing(s) is not None and abs(facing(s) - w['start'][across]) < 1e-6 and face_lo + 0.6 < s < face_hi - 0.6: wall_pts.add(s)
        for w in L['walls']:
            if w in ext: continue
            perp = abs(w['start'][along] - w['end'][along]) < 1e-6
            if not perp: continue
            s = w['start'][along]
            f = facing(s)
            if f is None: continue
            for e in (w['start'][across], w['end'][across]):
                if abs(e - f) < 0.6: wall_pts.add(s)
        open_pts = {face_lo, face_hi}
        wid = {w['id']: w for w in walls}
        for o in L['openings']:
            w = wid.get(o['wall'])
            if not w: continue
            s = o['center'][along]
            if facing(s) is not None and abs(facing(s) - w['start'][across]) < 1e-6: open_pts.add(s)
        tiers = [sorted(open_pts), sorted(wall_pts), [face_lo, face_hi]]
        if len(tiers[0]) <= 2: tiers = tiers[1:]
        edge = {'front': ey0, 'back': ey1, 'left': ex0, 'right': ex1}[side]
        sgn = -1 if side in ('front', 'left') else 1
        for ti, tp in enumerate(tiers):
            off = edge + sgn * (DIM0 + ti * DIMSTEP)
            dim_string(d, img, tp, off, along, sgn, edge)

def dim_string(d, img, tp, off, along, sgn, edge):
    def q(s, n): return P(s, n) if along == 0 else P(n, s)
    a, b = tp[0], tp[-1]
    d.line([q(a - 0.25, off), q(b + 0.25, off)], fill=INK, width=W(0.9))
    for s in tp:
        d.line([q(s, edge + sgn * 0.6), q(s, off + sgn * 0.3)], fill=INK, width=W(0.7))   # extension line
        # 45 degree tick
        t = 0.22
        if along == 0: d.line([P(s - t, off - t), P(s + t, off + t)], fill=INK, width=W(2.2))
        else: d.line([P(off - t, s - t), P(off + t, s + t)], fill=INK, width=W(2.2))
    for s0, s1 in zip(tp, tp[1:]):
        L = s1 - s0
        if L < 0.05: continue
        txt = ftin(L); mid = (s0 + s1) / 2
        fits = F_DIM.getlength(txt) + 6 * SS < L * S
        lift = 0.38 if fits else 0.38 + 0.55
        if along == 0:
            x, y = P(mid, off + lift * (1 if sgn > 0 else 1) * (1))
            y = P(mid, off)[1] - (0.38 * S if fits else 0.95 * S)
            if not fits: d.line([P(mid, off), (P(mid, off)[0], y + 0.25 * S)], fill=INK, width=W(0.6))
            d.text((x, y), txt, font=F_DIM, fill=INK, anchor='mm', stroke_width=2 * SS, stroke_fill=PAPER)
        else:
            x = P(off, mid)[0] - (0.38 * S if fits else 0.95 * S); y = P(off, mid)[1]
            text_rot(img, (x, y), txt, F_DIM)

# ---------- legend, schedules, title block ----------
def sheet_furniture(d, img, li, L, sheet_no, total_area, door_tags, win_tags):
    W_, H_ = SHEET_W, SHEET_H; m = 14 * SS
    d.rectangle([m, m, W_ - m, H_ - m], outline=INK, width=W(3))
    px = W_ - PANEL
    d.line([px, m, px, H_ - m], fill=INK, width=W(2))
    name = L.get('name', f'Level {li + 1}').upper()
    d.text((m + 30 * SS, m + 20 * SS), f"{name} PLAN", font=F_SHEET, fill=INK)
    # graphic scale and plan north under the drawing
    gy = TOP + (Y1 - Y0) * S + 30 * SS; gx = m + 40 * SS
    seg = [0, 2, 4, 8, 16]
    for i, (s0, s1) in enumerate(zip(seg, seg[1:])):
        d.rectangle([gx + s0 * S, gy, gx + s1 * S, gy + 0.35 * S], fill=INK if i % 2 == 0 else PAPER, outline=INK, width=W(1))
    for s in seg: d.text((gx + s * S, gy + 0.9 * S), str(s), font=F_SMALL, fill=INK, anchor='mm')
    d.text((gx + 18 * S, gy + 0.2 * S), "GRAPHIC SCALE IN FEET", font=F_NOTE, fill=INK, anchor='lm')
    nx, ny = gx + 32 * S, gy + 0.2 * S; R = 0.9 * S
    north = (plan.get('site') or {}).get('northDeg')
    a = math.radians(north or 0)                     # north arrow turned to true north when known
    rot = lambda px_, py_: (nx + px_ * math.cos(a) - py_ * math.sin(a), ny + px_ * math.sin(a) + py_ * math.cos(a))
    d.ellipse([nx - R, ny - R, nx + R, ny + R], outline=INK, width=W(1.4))
    d.polygon([rot(0, -R * 1.3), rot(-R * 0.45, R * 0.55), rot(0, R * 0.2)], fill=INK)
    d.polygon([rot(0, -R * 1.3), rot(R * 0.45, R * 0.55), rot(0, R * 0.2)], outline=INK, fill=PAPER, width=W(1))
    d.text(rot(0, -R * 1.75), 'N', font=F_TAG, fill=INK, anchor='mm')
    d.text((nx + R * 2, ny), "TRUE NORTH" if north is not None else "PLAN NORTH (set true north from the site)", font=F_NOTE, fill=INK, anchor='lm')
    # right panel
    x = px + 24 * SS; y = m + 24 * SS; rowh = 19 * SS
    def heading(s):
        nonlocal y
        d.text((x, y), s, font=F_ROOM, fill=INK); y += 30 * SS
    def row(cells, widths, bold=False):
        nonlocal y
        cx = x
        for c, w in zip(cells, widths):
            d.text((cx, y), str(c), font=F_TAG if bold else F_SMALL, fill=INK); cx += w * SS
        y += rowh
    heading('DOOR SCHEDULE')
    dw = [44, 120, 110, 200]
    row(['NO.', 'SIZE (W x H)', 'TYPE', 'ROOM'], dw, True)
    d.line([x, y - 4 * SS, W_ - m - 20 * SS, y - 4 * SS], fill=INK, width=W(1))
    walls = {w['id']: w for w in L['walls']}
    for num, o in door_tags:
        w = walls.get(o['wall'], {}); ext = w.get('exterior') or w.get('garage')
        typ = {'garage': 'OVERHEAD', 'slider': 'SLIDING GLASS', 'pocket': 'POCKET'}.get(o['kind'], 'EXT. SWING' if ext else 'SWING')
        if o['kind'] == 'door' and o.get('room') == 'Entry' and ext: typ = 'EXT. ENTRY'
        if o.get('rating'): typ = 'S.C. SELF-CLOSE'
        row([num, f"{ftin(o['width'])} x {ftin(o.get('height', 6.667))}", typ, o.get('room', '')], dw)
    y += 16 * SS
    heading('WINDOW SCHEDULE')
    ww = [44, 120, 70, 70, 200]
    row(['TAG', 'SIZE (W x H)', 'SILL', 'HEAD', 'ROOM / NOTE'], ww, True)
    d.line([x, y - 4 * SS, W_ - m - 20 * SS, y - 4 * SS], fill=INK, width=W(1))
    for tag, o in win_tags:
        note = o.get('room', '') + (', TEMPERED' if o.get('tempered') else '') + (', EGRESS' if o.get('egress') else '')
        row([tag, f"{ftin(o['width'])} x {ftin(o.get('height', 4))}", ftin(o.get('sill', 3)), ftin(o.get('head', 8)), note], ww)
    y += 16 * SS
    heading('LEGEND')
    def leg(draw, s):
        nonlocal y
        draw(x + 16 * SS, y + 9 * SS); d.text((x + 44 * SS, y + 9 * SS), s, font=F_SMALL, fill=INK, anchor='lm'); y += 26 * SS
    leg(lambda a, b: d.rectangle([a - 12 * SS, b - 6 * SS, a + 12 * SS, b + 6 * SS], fill=POCHE_EXT, outline=INK), 'EXTERIOR / GARAGE WALL')
    leg(lambda a, b: d.rectangle([a - 12 * SS, b - 4 * SS, a + 12 * SS, b + 4 * SS], fill=POCHE_INT, outline=INK), 'INTERIOR WALL')
    leg(lambda a, b: (d.ellipse([a - 10 * SS, b - 10 * SS, a + 10 * SS, b + 10 * SS], outline=INK, width=W(1.2)), d.text((a, b), '1', font=F_TAG, fill=INK, anchor='mm')), 'DOOR TAG, SEE DOOR SCHEDULE')
    leg(lambda a, b: hexagon(d, a, b, 11 * SS, 'A'), 'WINDOW TAG, SEE WINDOW SCHEDULE')
    leg(lambda a, b: (d.ellipse([a - 11 * SS, b - 11 * SS, a + 11 * SS, b + 11 * SS], outline=INK, width=W(1.2)), d.text((a, b), 'SD', font=F_SMALL, fill=INK, anchor='mm')), 'SMOKE ALARM, HARDWIRED, INTERCONNECTED')
    leg(lambda a, b: (d.ellipse([a - 11 * SS, b - 11 * SS, a + 11 * SS, b + 11 * SS], outline=INK, width=W(1.2)), d.text((a, b), 'CO', font=F_SMALL, fill=INK, anchor='mm')), 'CARBON MONOXIDE ALARM')
    leg(lambda a, b: (d.rectangle([a - 11 * SS, b - 11 * SS, a + 11 * SS, b + 11 * SS], outline=INK, width=W(1.2)), d.text((a, b), 'EF', font=F_SMALL, fill=INK, anchor='mm')), 'EXHAUST FAN, DUCTED TO OUTSIDE')
    leg(lambda a, b: [d.line([a - 12 * SS + i * 7 * SS, b, a - 8 * SS + i * 7 * SS, b], fill=INK, width=W(1)) for i in range(4)], 'ABOVE THE CUT PLANE (UPPER CABINETS, STAIR)')
    y += 8 * SS
    heading('NOTES')
    for n in ['1. EXTERIOR DIMENSIONS RUN TO THE OUTSIDE FACE OF', '   WALL AT THE ENDS, AND TO WALL AND OPENING', '   CENTERLINES BETWEEN.',
              '2. ROOM SIZES ARE INSIDE CLEAR DIMENSIONS.', '3. CODE BASIS: 2023 ORSC. VERIFY ALL DIMENSIONS', '   IN THE FIELD.', '4. GENERATED DESIGN. NOT FOR CONSTRUCTION UNTIL', '   REVIEWED BY A LICENSED DESIGNER.',
              ] + (['5. GARAGE TO HOUSE DOOR: 1 3/8 IN SOLID CORE,', '   SELF-CLOSING, SELF-LATCHING. 5/8 IN GYPSUM ON', '   THE GARAGE SIDE OF WALLS TO THE HOUSE.',
              '6. GARAGE SLAB 4 IN BELOW THE FLOOR, SLOPED 1/8 IN', '   PER FT TO THE OVERHEAD DOOR.'] if any(r.get('type') == 'garage' for lv in plan.get('levels', []) for r in lv.get('rooms', [])) else []):
        d.text((x, y), n, font=F_SMALL, fill=INK); y += 17 * SS
    # title block
    tb = H_ - m - 190 * SS
    d.line([px, tb, W_ - m, tb], fill=INK, width=W(2))
    ty = tb + 14 * SS
    for s, f in [('CW3DESIGN PLAN STUDIO', F_ROOM), (title, F_NOTE), (f"{name} PLAN", F_NOTE),
                 (f"LEVEL AREA (HEATED): {round(total_area):,} SF", F_NOTE), (f"DATE: {plan.get('generator', {}).get('date', '2026-12-02') if isinstance(plan.get('generator'), dict) else '2026-12-02'}", F_NOTE)]:
        d.text((x, ty), s, font=f, fill=INK); ty += 25 * SS
    d.rectangle([W_ - m - 130 * SS, tb + 14 * SS, W_ - m - 16 * SS, tb + 120 * SS], outline=INK, width=W(1.5))
    d.text((W_ - m - 73 * SS, tb + 40 * SS), 'SHEET', font=F_SMALL, fill=INK, anchor='mm')
    d.text((W_ - m - 73 * SS, tb + 80 * SS), sheet_no, font=F_SHEET, fill=INK, anchor='mm')

sheets = []
for li, L in enumerate(LEVELS):
    area = sum(r.get('area', 0) for r in L['rooms'] if r['type'] != 'garage')
    sheet_no = f"A-{101 + li}"
    im = draw_level(li, L, sheet_no, area)
    path = f"{prefix}-{sheet_no.replace('-', '')}.png"; im.save(path); sheets.append(im)
    print(path, im.size)
sheets[0].save(f"{prefix}.pdf", save_all=True, append_images=sheets[1:], resolution=150)
print(f"{prefix}.pdf")
