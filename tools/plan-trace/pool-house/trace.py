#!/usr/bin/env python3
"""Trace of the pool house floor plan Chris posted (a measured as-built plan, 1208 x 2176 px), into a
Cw3Design BIM Studio command script.

Points are read on the image shown at 1110 x 2000 px. The printed sizes set the scale: the north patio
33'-3", the garage 24'-10 1/2" x 30'-6 1/4", the east patio's 40'-3 1/4" side and the kitchen's 15'-5" all measure
0.752 in per pixel. Every point is a wall centre line in image pixels (x right, y down), converted to inches and
then millimetres (x east, y north, origin at the outside of the west wall and the garage front).

Usage: python3 trace.py > house.txt
"""
import math

IN_PER_PX = 0.752
X0, Y0 = 125, 1933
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
W, CR_E, PB_E, LAU_W, LAU_E, HALL_E, BRW_E, GB_E, BATH_M, LIV_W, COAT_W, ENT_E, GAR_E, SB_E, TOI_W, PBATH_E = (
    128, 275, 515, 515, 667, 785, 1045, 908, 925, 570, 485, 706, 530, 345, 300, 378)
CR_N, N, WING_N, LAU_S, CL_S, BR_N, PBATH_N, TOI_S, KIT_N, BR_S, GB_S, KIT_S, CLO_S, BTH_M, ENT_N, ENT_S, GAR_S = (
    298, 433, 505, 585, 742, 645, 665, 770, 845, 878, 985, 1095, 1200, 1165, 1300, 1430, 1930)

note("Pool house plan (as-built measured plan), one story, traced at 0.752 in per image pixel.")
cmd("new", name="Pool House Plan")
cmd("units", length="ft-in")

note("Wall types: 2x4 exterior (5 1/2 in) and 2x4 partitions (4 1/2 in), as the measured plan's thin walls read.")
cmd("type", category="wall", name="Ext 2x4", thickness=round(5.5 * MM))
cmd("type", category="wall", name="Int 2x4", thickness=round(4.5 * MM))

note("Exterior walls, drawn clockwise so they face out.")
outer = [(W, CR_N), (W, GAR_S), (GAR_E, GAR_S), (GAR_E, ENT_S), (ENT_E, ENT_S), (ENT_E, ENT_N), (GB_E, ENT_N),
         (GB_E, BR_S), (BRW_E, BR_S), (BRW_E, WING_N), (HALL_E, WING_N), (HALL_E, N), (CR_E, N), (CR_E, CR_N)]
cmd("wall", points=[pt(x, y) for x, y in reversed(outer)], closed=True, type="Ext 2x4", height=WALL_H)

note("Interior walls.")
for pts in [
    [(W, N), (CR_E, N)],  # craft room / primary bedroom
    [(LAU_W, N), (LAU_W, KIT_N)], [(LAU_E, N), (LAU_E, KIT_N)],  # laundry, closet, pantry
    [(LAU_W, LAU_S), (LAU_E, LAU_S)], [(LAU_W, CL_S), (LAU_E, CL_S)],
    [(W, PBATH_N), (PBATH_E, PBATH_N), (PBATH_E, KIT_N)],  # primary bath
    [(TOI_W, PBATH_N), (TOI_W, TOI_S), (LAU_W, TOI_S)],  # toilet room and the passage's north wall
    [(W, KIT_N), (PBATH_E, KIT_N)], [(LAU_W, KIT_N), (LAU_E, KIT_N)],
    [(HALL_E, WING_N), (HALL_E, GB_S)],  # hallway east
    [(HALL_E, BR_N), (BRW_E, BR_N)], [(BATH_M, WING_N), (BATH_M, BR_N)],  # bedroom, bath, closet
    [(HALL_E, BR_S), (GB_E, BR_S)], [(HALL_E, GB_S), (GB_E, GB_S)],  # guest bath
    [(LIV_W, GB_S), (662, GB_S)],  # kitchen's stub wall
    [(W, KIT_S), (LIV_W, KIT_S)], [(LIV_W, GB_S), (LIV_W, ENT_N)],  # kitchen south, living west
    [(W, CLO_S), (SB_E, CLO_S)], [(SB_E, KIT_S), (SB_E, ENT_S)],  # south bedroom and its closet
    [(SB_E, BTH_M), (400, BTH_M)], [(COAT_W, KIT_S), (COAT_W, ENT_N)],  # baths, coat closet
    [(SB_E, ENT_N), (LIV_W, ENT_N)],  # entry north
    [(W, ENT_S), (GAR_E, ENT_S)],  # garage north
]:
    cmd("wall", points=[pt(*p) for p in pts], type="Int 2x4", height=WALL_H)

note("Door and window types, named by width and height in feet and inches (3068 = 3'-0\" x 6'-8\").")
doors = {"Single Door": {"2468": (2, 4, 6, 8), "2668": (2, 6, 6, 8), "2868": (2, 8, 6, 8), "3068": (3, 0, 6, 8)},
         "Double Door": {"6068 Pair": (6, 0, 6, 8)}}
for fam, ts in doors.items():
    cmd("family", name=fam, types={n: {"Width": ft(a, b), "Height": ft(c, d)} for n, (a, b, c, d) in ts.items()})
cmd("type", category="door", name="9070 Overhead", width=ft(9), height=ft(7), operation="sectional")
wins = {"2640": (ft(2, 6), ft(4), ft(3)), "3050": (ft(3), ft(5), ft(2)), "5050": (ft(5), ft(5), ft(2)),
        "6050": (ft(6), ft(5), ft(2)), "4036 Sink": (ft(4), ft(3, 6), ft(3, 6))}
cmd("family", name="Casement Window", types={n: {"Width": w, "Height": h, "Sill Height": s} for n, (w, h, s) in wins.items()})
fam_of = {n: f for f, ts in doors.items() for n in ts} | {n: "Casement Window" for n in wins}


def opening(kind, x, y, t, **ex):
    if t in fam_of:
        cmd(kind, at=pt(x, y), family=fam_of[t], type=t, **ex)
    else:
        cmd(kind, at=pt(x, y), type=t, **ex)


note("Exterior doors.")
for x, y, t in [(470, N, "3068"), (725, N, "3068"), (980, BR_S, "3068"), (622, ENT_S, "6068 Pair"),
                (W, 1550, "3068"), (GAR_E, 1470, "3068")]:
    opening("door", x, y, t)
for x in (237, 387):
    opening("door", x, GAR_S, "9070 Overhead", flip_facing=True)

note("Interior doors.")
for x, y, t in [(160, N, "2868"), (LAU_W, 625, "2668"), (LAU_E, 525, "2868"), (195, PBATH_N, "2868"),
                (450, TOI_S, "2868"), (340, TOI_S, "2468"), (590, KIT_N, "2468"), (HALL_E, 705, "3068"),
                (845, BR_N, "2868"), (980, BR_N, "2668"), (HALL_E, 935, "2468"), (175, CLO_S, "2668"),
                (SB_E, 1250, "2668"), (415, KIT_S, "2468"), (527, ENT_N, "2468"), (SB_E, 1390, "2868"),
                (450, ENT_S, "2868")]:
    opening("door", x, y, t)

note("Windows, where the plan draws glass.")
for x, y, t in [(W, 360, "2640"), (W, 560, "5050"), (W, 980, "4036 Sink"), (W, 1310, "5050"),
                (350, N, "6050"), (590, N, "2640"), (835, WING_N, "2640"), (BRW_E, 760, "5050"),
                (GB_E, 1080, "6050"), (GB_E, 1220, "6050")]:
    opening("window", x, y, t)

note("Slab under the house and garage.")
cmd("floor")

note("Room separation lines where the plan has no wall between spaces.")
for pts in [[(PBATH_E, KIT_N), (LAU_W, KIT_N)], [(LAU_E, GB_S), (HALL_E, GB_S)], [(HALL_E, BR_S), (HALL_E, GB_S)],
            [(LIV_W, ENT_N), (ENT_E, ENT_N)], [(662, GB_S), (LAU_E, GB_S)],
            [(LAU_E, KIT_N), (LAU_E, GB_S)], [(400, BTH_M), (COAT_W, BTH_M)]]:
    cmd("room_separator", points=[pt(*p) for p in pts])

note("Rooms, named as the plan names them.")
for x, y, name in [
    (200, 380, "Craft Room"), (320, 550, "Primary Bedroom"), (590, 520, "Laundry Room"), (590, 680, "Closet"),
    (590, 790, "Pantry"), (720, 640, "Hallway"), (200, 740, "Primary Bathroom"), (340, 720, "Bathroom"),
    (445, 810, "Hallway"), (860, 580, "Bathroom"), (985, 580, "Closet"), (915, 760, "Bedroom"),
    (845, 935, "Guest Bath"), (350, 960, "Kitchen/Dining"), (740, 1150, "Living Room"), (235, 1150, "Closet"),
    (235, 1300, "Bedroom"), (415, 1130, "Bathroom"), (415, 1230, "Bathroom"), (527, 1200, "Coat Closet"),
    (525, 1360, "Entry"), (330, 1680, "Garage"),
]:
    cmd("room", point=pt(x, y), name=name)

note("Patios: concrete slabs at grade, open to the sky (the plan shows no roof or posts over them).")
cmd("type", category="floor", name="Patio Slab 4in", thickness=ft(0, 4))
north = [(CR_E, 293), (CR_E, N), (806, N), (806, 293)]
east = [(GB_E, BR_S), (GB_E, ENT_N), (ENT_E, ENT_N), (ENT_E, ENT_S), (GAR_E, ENT_S), (GAR_E, 1515), (BRW_E, 1515),
        (BRW_E, BR_S)]
for box in (north, east):
    cmd("floor", boundary=[pt(x, y) for x, y in reversed(box)], type="Patio Slab 4in", offset=-ft(0, 4))

note("Roofs go on a level of their own at the wall tops.")
cmd("level", elevation=WALL_H, name="Roof Plate")
note("Roof: 6:12 hips with 2 ft overhangs (the plan gives no roof), one over each block of the house, meeting in")
note("valleys where they overlap: the main body, the garage and south bedroom, the living room and entry, the east")
note("bedroom wing and the craft room. The living room's hip carries on over the patio corner by the front doors as a")
note("covered entry, on one post.")
PITCH = round(math.degrees(math.atan(6 / 12)), 3)
for x0, y0, x1, y1 in [
    (W, N, HALL_E, KIT_S),  # primary suite, laundry, kitchen
    (W, KIT_S - 40, LIV_W, GAR_S),  # south bedroom, baths and garage
    (GAR_E, GB_S - 40, GB_E, ENT_S),  # living room and entry
    (HALL_E - 60, WING_N, BRW_E, BR_S),  # east bedroom wing
    (W, CR_N, CR_E, N + 60),  # craft room
]:
    rect = [(x0, y0), (x0, y1), (x1, y1), (x1, y0)]
    cmd("roof", boundary=[pt(x, y) for x, y in reversed(rect)], slope=PITCH, overhang=ft(2), level="Roof Plate", offset=0)
cmd("type", category="column", name="Post 6x6", width=ft(0, 6), depth=ft(0, 6))
cmd("column", at=pt(GB_E, ENT_S), type="Post 6x6", height=WALL_H)

note("Overall dimensions.")
cmd("dimension", refs=[pt(W, 700), pt(BRW_E, 700)], at=[ft(30), pt(0, 200)[1]])
cmd("dimension", refs=[pt(200, CR_N), pt(200, GAR_S)], at=[-ft(8), ft(50)])

cmd("graphics", view="{3D}", hide=["levels"])
note("Plan at 1:50 on screen so the room names stay clear of the walls.")
cmd("scale", view="Level 1", scale=50)
print("\n".join(out))
