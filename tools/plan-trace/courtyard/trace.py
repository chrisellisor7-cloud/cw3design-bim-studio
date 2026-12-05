#!/usr/bin/env python3
"""Trace of the courtyard plan Chris posted (PFB Custom Homes Group, "Main Floor", 59' x 68', 2560 x 1810 px),
into a Cw3Design BIM Studio command script.

Points are read on the image shown at 2000 x 1414 px. The printed 59' and 68' overall dimensions both measure 0.69 in
per pixel, and the room sizes agree (Garage 22'-10" x 22'-10", Kitchen 19'-6" x 9'-6", Living Room 19'-6" x 18'-10").
Every point is a wall centre line in image pixels (x right, y down), converted to inches and then millimetres
(x east, y north, origin at the outside of the west wall and the south wall).

Usage: python3 trace.py > house.txt
"""
import math

IN_PER_PX = 0.69
X0, Y0 = 556, 1297
MM = 25.4


def pt(x, y):
    return [round(round((x - X0) * IN_PER_PX) * MM), round(round((Y0 - y) * IN_PER_PX) * MM)]


def ft(feet, inches=0):
    return round((feet * 12 + inches) * MM)


WALL_H = ft(9)  # the plan gives no heights
out = []


def cmd(_cmd, **p):
    import json

    out.append(f"{_cmd} {json.dumps(p)}")


def note(text):
    out.append(f"# {text}")


# --- Named centre lines (image px) ---
W, FOY_E, PRI_W, HALL_W, BATH_W, HALL_E, CL_E, WING_E, PRI_E, GAR_E, PDR_E, CLO_E, TOI_X, LIV_E = (
    560, 832, 943, 1170, 1250, 1255, 1298, 1492, 1508, 1583, 695, 760, 1435, 900)
N, WIC_N, BR1_N, WIC_S, CL1_S, PRI_S, JOG, BR1_S, BATH_S, CL2_N, CL2_S, BR2_S, MUD_N, PAN_S, LIV_N, GAR_N, DIN_S, S_K, PDR_N, CLO_N, S, GAR_S = (
    116, 183, 295, 343, 412, 418, 400, 485, 580, 648, 750, 775, 785, 818, 742, 882, 880, 1082, 1180, 1240, 1293, 1290)

note("Courtyard plan (PFB Custom Homes Group, main floor, 59' x 68'), one story, traced at 0.69 in per image pixel.")
cmd("new", name="Courtyard Plan - Main Floor")
cmd("units", length="ft-in")

note("Wall types: 2x6 exterior (7 1/4 in) and 2x4 partitions (4 1/2 in).")
cmd("type", category="wall", name="Ext 2x6", thickness=round(7.25 * MM))
cmd("type", category="wall", name="Int 2x4", thickness=round(4.5 * MM))

note("Exterior walls, drawn clockwise so they face out.")
outer = [(PRI_W, N), (PRI_W, PRI_S), (HALL_W, PRI_S), (HALL_W, LIV_N), (W, LIV_N), (W, S), (FOY_E, S), (FOY_E, S_K),
         (HALL_W, S_K), (HALL_W, GAR_S), (GAR_E, GAR_S), (GAR_E, GAR_N), (WING_E, GAR_N), (WING_E, JOG),
         (PRI_E, JOG), (PRI_E, N)]
cmd("wall", points=[pt(x, y) for x, y in reversed(outer)], closed=True, type="Ext 2x6", height=WALL_H)

note("Interior walls.")
for pts in [
    [(HALL_W, N + 67), (HALL_W, PRI_S)],  # primary bedroom east, WIC west
    [(HALL_W, WIC_N), (BATH_W, WIC_N)], [(BATH_W, WIC_N), (BATH_W, BR1_N)],  # WIC
    [(HALL_W, WIC_S), (HALL_E, WIC_S)],  # WIC south, top of the hall
    [(TOI_X, WIC_N), (TOI_X, BR1_N)], [(TOI_X, WIC_N), (PRI_E, WIC_N)],  # toilet room
    [(BATH_W, BR1_N), (PRI_E, BR1_N)],  # bath / bedroom 1
    [(HALL_E, BR1_N), (HALL_E, GAR_N)],  # hall east
    [(CL_E, BR1_N), (CL_E, CL1_S), (HALL_E, CL1_S)],  # bedroom 1 closet
    [(HALL_E, BR1_S), (WING_E, BR1_S)], [(HALL_E, BATH_S), (WING_E, BATH_S)],  # bath
    [(HALL_E, CL2_N), (CL_E, CL2_N), (CL_E, CL2_S), (HALL_E, CL2_S)],  # bedroom 2 closet
    [(HALL_E, BR2_S), (WING_E, BR2_S)],  # bedroom 2 south
    [(CL_E, BR2_S), (CL_E, PAN_S), (HALL_E, PAN_S)], [(CL_E, MUD_N), (WING_E, MUD_N)],  # pantry, mudroom
    [(HALL_W, GAR_N), (WING_E, GAR_N)], [(HALL_W, GAR_N), (HALL_W, S_K)],  # garage north and west
    [(W, PDR_N), (PDR_E, PDR_N), (PDR_E, S)], [(PDR_E, CLO_N), (CLO_E, CLO_N), (CLO_E, S)],  # powder, closet
]:
    cmd("wall", points=[pt(*p) for p in pts], type="Int 2x4", height=WALL_H)

note("Door and window types, named by width and height in feet and inches (3068 = 3'-0\" x 6'-8\").")
doors = {"Single Door": {"2468": (2, 4, 6, 8), "2668": (2, 6, 6, 8), "2868": (2, 8, 6, 8), "3068": (3, 0, 6, 8),
                         "3680 Entry": (3, 6, 8, 0)},
         "Sliding Door": {"6080 Slider": (6, 0, 8, 0), "8080 Slider": (8, 0, 8, 0)}}
for fam, ts in doors.items():
    cmd("family", name=fam, types={n: {"Width": ft(a, b), "Height": ft(c, d)} for n, (a, b, c, d) in ts.items()})
cmd("type", category="door", name="16070 Overhead", width=ft(16), height=ft(7), operation="sectional")
wins = {"3040": (ft(3), ft(4), ft(3)), "3050": (ft(3), ft(5), ft(2)), "4050": (ft(4), ft(5), ft(2)),
        "6040 Sink": (ft(6), ft(4), ft(3, 6))}
cmd("family", name="Casement Window", types={n: {"Width": w, "Height": h, "Sill Height": s} for n, (w, h, s) in wins.items()})
fam_of = {n: f for f, ts in doors.items() for n in ts} | {n: "Casement Window" for n in wins}


def opening(kind, x, y, t, **ex):
    if t in fam_of:
        cmd(kind, at=pt(x, y), family=fam_of[t], type=t, **ex)
    else:
        cmd(kind, at=pt(x, y), type=t, **ex)


note("Exterior doors: the front door off the porch, sliders to the courtyard and the side patios, the garage door.")
for x, y, t in [(FOY_E, 1135, "3680 Entry"), (W, 912, "8080 Slider"), (700, LIV_N, "8080 Slider"),
                (890, LIV_N, "8080 Slider"), (1080, LIV_N, "6080 Slider"), (PRI_W, 255, "6080 Slider")]:
    opening("door", x, y, t)
opening("door", GAR_E, 1085, "16070 Overhead", flip_facing=True)

note("Interior doors.")
for x, y, t in [(HALL_W, 385, "3068"), (1215, WIC_N, "2468"), (1470, WIC_N, "2468"), (HALL_E, 450, "2868"),
                (HALL_E, 545, "2868"), (HALL_E, 615, "2868"), (HALL_E, 840, "2868"), (HALL_E, 790, "2468"),
                (1405, GAR_N, "3068"), (670, PDR_N, "2468"), (727, CLO_N, "2468")]:
    opening("door", x, y, t)

note("Windows, where the plan draws glass.")
for x, y, t in [(1210, N, "3040"), (1385, N, "3040"), (PRI_W, 170, "3050"), (PRI_W, 340, "3050"), (980, PRI_S, "3050"),
                (HALL_W, 495, "4050"), (HALL_W, 595, "4050"), (PRI_E, 345, "3050"), (WING_E, 690, "3050"),
                (1000, S_K, "6040 Sink"), (W, 1230, "3040"), (800, S, "3040")]:
    opening("window", x, y, t)

note("Slab under the house and garage.")
cmd("floor")

note("Room separation lines where the plan has no wall between spaces.")
for pts in [[(HALL_W, LIV_N), (HALL_W, DIN_S)], [(LIV_E, LIV_N), (LIV_E, S_K)], [(LIV_E, DIN_S), (HALL_W, DIN_S)],
            [(W, S_K), (FOY_E, S_K)], [(HALL_W, N), (HALL_W, N + 67)]]:
    cmd("room_separator", points=[pt(*p) for p in pts])

note("Rooms, named as the plan names them.")
for x, y, name in [
    (1050, 260, "Primary Bedroom"), (1210, 265, "WIC"), (1370, 150, "Primary Bathroom"), (1470, 250, "Toilet"),
    (1380, 400, "Bedroom 1"), (1277, 360, "Closet"), (1370, 540, "Bath"),
    (1380, 690, "Bedroom 2"), (1277, 700, "Closet"), (1277, 800, "Pantry"), (1370, 840, "Mudroom"),
    (1212, 600, "Hall"), (730, 900, "Living Room"), (1030, 810, "Dining"), (1030, 1000, "Kitchen"),
    (760, 1130, "Foyer"), (620, 1240, "PDR"), (727, 1270, "Closet"), (1375, 1085, "Garage"),
]:
    cmd("room", point=pt(x, y), name=name)

note("Courtyard and patios: slabs at grade.")
cmd("type", category="floor", name="Patio Slab 4in", thickness=ft(0, 4))
for box in [
    [(W, 120), (W, LIV_N), (HALL_W, LIV_N), (HALL_W, PRI_S), (PRI_W, PRI_S), (PRI_W, 120)],  # courtyard
    [(393, 808), (393, 1018), (W, 1018), (W, 808)],  # west patio
    [(FOY_E, S_K), (FOY_E, 1215), (HALL_W, 1215), (HALL_W, S_K)],  # porch
]:
    cmd("floor", boundary=[pt(x, y) for x, y in reversed(box)], type="Patio Slab 4in", offset=-ft(0, 4))

note("Roofs go on a level of their own at the wall tops.")
cmd("level", elevation=WALL_H, name="Roof Plate")
note("Main roof: 6:12 hips with 2 ft overhangs (the plan gives no roof), one per block (the bedroom wing, the primary")
note("bedroom, the great room, the foyer and the garage), meeting in valleys where they overlap.")
PITCH = round(math.degrees(math.atan(6 / 12)), 3)
for x0, y0, x1, y1 in [(HALL_W, N, WING_E, GAR_N + 20), (PRI_W, N, BATH_W, PRI_S), (W, LIV_N, HALL_W + 40, S_K),
                       (W, S_K - 30, FOY_E, S), (HALL_W, GAR_N - 20, GAR_E, GAR_S)]:
    rect = [(x0, y0), (x0, y1), (x1, y1), (x1, y0)]
    cmd("roof", boundary=[pt(x, y) for x, y in reversed(rect)], slope=PITCH, overhang=ft(2), level="Roof Plate", offset=0)

note("Covered patios and the porch: 2:12 sheds from just under the main eaves down to the posts the plan draws.")
PX_MM = IN_PER_PX * MM
cmd("type", category="column", name="Post 6x6", width=ft(0, 6), depth=ft(0, 6))


def shed(box, eave, posts):
    """Shed over image rectangle box = (x0, y0, x1, y1), its low eave on side `eave` (N, S, E or W)."""
    x0, y0, x1, y1 = box
    run = (abs(x1 - x0) if eave in "EW" else abs(y1 - y0)) * PX_MM
    eave_h = round(WALL_H - ft(1) - run * 2 / 12)
    raw = list(reversed([(x0, y0), (x0, y1), (x1, y1), (x1, y0)]))
    on = {"N": lambda p: p[1] == y0, "S": lambda p: p[1] == y1, "W": lambda p: p[0] == x0, "E": lambda p: p[0] == x1}[eave]
    gables = [i for i in range(4) if not (on(raw[i]) and on(raw[(i + 1) % 4]))]
    cmd("roof", boundary=[pt(x, y) for x, y in raw], slope=round(math.degrees(math.atan(2 / 12)), 3), overhang=ft(1),
        gables=gables, level="Roof Plate", offset=eave_h - WALL_H)
    for x, y in posts:
        cmd("column", at=pt(x, y), type="Post 6x6", height=eave_h)


shed((888, N, PRI_W, PRI_S), "W", [(888, 152), (888, 385)])  # primary bedroom's side patio
shed((445, 808, W, 1018), "W", [(445, 825), (445, 998)])  # living room's west patio
shed((FOY_E, S_K, HALL_W, 1195), "S", [(870, 1195), (1000, 1195), (1130, 1195)])  # front porch

note("Overall dimensions.")
cmd("dimension", refs=[pt(W, 1000), pt(GAR_E, 1000)], at=[ft(30), pt(0, 1340)[1]])
cmd("dimension", refs=[pt(1400, N), pt(1400, GAR_S)], at=[pt(1640, 0)[0], ft(34)])

cmd("graphics", view="{3D}", hide=["levels"])
note("Plan at 1:50 on screen so the room names stay clear of the walls.")
cmd("scale", view="Level 1", scale=50)
print("\n".join(out))
