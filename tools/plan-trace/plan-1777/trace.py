#!/usr/bin/env python3
"""Trace of the 1,777 sf floor plan Chris posted (a measured plan, 511 x 741 px), into a Cw3Design BIM Studio
command script.

The printed room sizes set the scale: the Primary Bedroom 13'-2" x 29'-10", Living Room 14'-1" x 27'-5" and Kitchen
11'-3" x 11'-8" measure 1.47 in per pixel between wall faces, and at that scale the rooms add up to about the
1,777 sf gross internal area printed. Every point is a wall centre line in image pixels (x right, y down), converted
to inches and then millimetres (x east, y north, origin at the outside of the west wall and the south wall).

Usage: python3 trace.py > house.txt
"""
import math

IN_PER_PX = 1.47
X0, Y0 = 99.5, 637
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
W, RM_E, LIV_W, LIV_E, HALL_E, SUITE_W, SHW_X, LAU_E, E, BATH_W, LIN_X = (
    101.7, 194, 196.7, 315, 346.7, 346, 400, 403.3, 426, 296.7, 311.7)
N, RM_N, PAT_S, PRI_S, BATH_N, KIT_N, CL_S, LAU_S, BR1_S, LIV_S, HB_N, BR2_S, S, LIN_S = (
    50, 188.3, 269.3, 297.3, 171.7, 398.3, 420, 396.7, 498.3, 497.3, 527.3, 600.7, 635, 558)

note("1,777 sf plan (measured plan), one story, traced at 1.47 in per image pixel.")
cmd("new", name="1777 SF Plan")
cmd("units", length="ft-in")

note("Wall types: 2x4 exterior (5 1/2 in) and 2x4 partitions (4 1/2 in).")
cmd("type", category="wall", name="Ext 2x4", thickness=round(5.5 * MM))
cmd("type", category="wall", name="Int 2x4", thickness=round(4.5 * MM))

note("Exterior walls, drawn clockwise so they face out.")
outer = [(W, RM_N), (W, LIV_S), (LIV_E, LIV_S), (LIV_E, HB_N), (BATH_W, HB_N), (BATH_W, S), (E, S), (E, N),
         (LIV_E, N), (LIV_E, PAT_S), (RM_E, PAT_S), (RM_E, RM_N)]
cmd("wall", points=[pt(x, y) for x, y in reversed(outer)], closed=True, type="Ext 2x4", height=WALL_H)

note("Interior walls.")
for pts in [
    [(W, PRI_S), (LIV_W, PRI_S)],  # room / dining
    [(LIV_W, PAT_S), (LIV_W, 313)],  # stub between dining and living
    [(W, KIT_N), (128, KIT_N)], [(175, KIT_N), (LIV_W, KIT_N), (LIV_W, LIV_S)],  # kitchen
    [(LIV_E, PAT_S), (LIV_E, LIV_S)],  # living east
    [(LIV_E, PRI_S), (E, PRI_S)],  # primary suite south
    [(SUITE_W, BATH_N), (E, BATH_N)], [(SUITE_W, BATH_N), (SUITE_W, 205)], [(SUITE_W, 235), (SUITE_W, PRI_S)],
    [(SHW_X, BATH_N), (SHW_X, 220)],  # shower
    [(LIV_E, LAU_S), (LAU_E, LAU_S)], [(LAU_E, PRI_S), (LAU_E, CL_S)],  # laundry
    [(HALL_E, LAU_S), (HALL_E, S)],  # hall east
    [(HALL_E, CL_S), (E, CL_S)], [(HALL_E, BR1_S), (E, BR1_S)], [(HALL_E, BR2_S), (E, BR2_S)],  # bedrooms
    [(LIV_E, HB_N), (HALL_E, HB_N)],  # bath north
    [(BATH_W, LIN_S), (LIN_X, LIN_S), (LIN_X, HB_N)],  # linen
]:
    cmd("wall", points=[pt(*p) for p in pts], type="Int 2x4", height=WALL_H)

note("Door and window types, named by width and height in feet and inches (3068 = 3'-0\" x 6'-8\").")
doors = {"Single Door": {"2468": (2, 4, 6, 8), "2868": (2, 8, 6, 8), "3068": (3, 0, 6, 8)},
         "Double Door": {"5068 Pair": (5, 0, 6, 8), "6068 Pair": (6, 0, 6, 8), "5068 Bifold": (5, 0, 6, 8)}}
for fam, ts in doors.items():
    cmd("family", name=fam, types={n: {"Width": ft(a, b), "Height": ft(c, d)} for n, (a, b, c, d) in ts.items()})
wins = {"2640": (ft(2, 6), ft(4), ft(3)), "3040": (ft(3), ft(4), ft(3)), "3050": (ft(3), ft(5), ft(2)),
        "5050": (ft(5), ft(5), ft(2)), "6050": (ft(6), ft(5), ft(2)), "8040": (ft(8), ft(4), ft(3)),
        "9050": (ft(9), ft(5), ft(2)), "3036 Sink": (ft(3), ft(3, 6), ft(3, 6))}
cmd("family", name="Casement Window", types={n: {"Width": w, "Height": h, "Sill Height": s} for n, (w, h, s) in wins.items()})
fam_of = {n: f for f, ts in doors.items() for n in ts} | {n: "Casement Window" for n in wins}


def opening(kind, x, y, t, **ex):
    cmd(kind, at=pt(x, y), family=fam_of[t], type=t, **ex)


note("Exterior doors.")
for x, y, t in [(RM_E, 226, "5068 Pair"), (LIV_E, 223, "5068 Pair"), (216, LIV_S, "3068"), (LIV_E, 512, "2868")]:
    opening("door", x, y, t)
note("Interior doors.")
for x, y, t in [(152, PRI_S, "6068 Pair"), (LIV_E, 281, "2868"), (390, PRI_S, "2468"), (331, LAU_S, "2868"),
                (LIV_E, 427, "2868"), (333, HB_N, "2468"), (HALL_E, 485, "2868"), (HALL_E, 512, "2868"),
                (385, BR2_S, "5068 Bifold"), (361, CL_S, "2468")]:
    opening("door", x, y, t)

note("Windows, where the plan draws glass.")
for x, y, t in [(370, N, "8040"), (LIV_E, 89, "5050"), (147, RM_N, "9050"), (W, 346, "3050"),
                (W, 450, "3036 Sink"), (147, LIV_S, "3040"), (258, LIV_S, "6050"), (232, PAT_S, "5050"),
                (284, PAT_S, "5050"), (E, 256, "2640"), (E, 349, "2640"), (E, 460, "3050"), (E, 545, "3050"),
                (BATH_W, 579, "2640")]:
    opening("window", x, y, t)

note("Slab under the house.")
cmd("floor")

note("Room separation lines where the plan has no wall between spaces.")
for pts in [[(LIV_W, 313), (LIV_W, KIT_N)], [(128, KIT_N), (175, KIT_N)], [(SUITE_W, 205), (SUITE_W, 235)],
            [(SHW_X, 220), (E, 220)]]:
    cmd("room_separator", points=[pt(*p) for p in pts])

note("Rooms, named as the plan names them.")
for x, y, name in [
    (148, 240, "Room"), (148, 345, "Dining Room"), (150, 450, "Kitchen"), (256, 380, "Living Room"),
    (370, 120, "Primary Bedroom"), (380, 250, "Primary Bath"), (413, 195, "Shower"), (360, 345, "Laundry Room"),
    (414, 360, "Closet"), (330, 460, "Hallway"), (375, 408, "Closet"), (385, 460, "Bedroom 1"),
    (385, 550, "Bedroom 2"), (385, 618, "Closet"), (322, 590, "Bathroom"), (304, 540, "Linen"),
]:
    cmd("room", point=pt(x, y), name=name)

note("Patio: an open slab at grade off the Room and the Primary Bedroom.")
cmd("type", category="floor", name="Patio Slab 4in", thickness=ft(0, 4))
patio = [(RM_E, N), (RM_E, PAT_S), (LIV_E, PAT_S), (LIV_E, N)]
cmd("floor", boundary=[pt(x, y) for x, y in reversed(patio)], type="Patio Slab 4in", offset=-ft(0, 4))
porch = [(W, LIV_S), (W, 567), (BATH_W, 567), (BATH_W, HB_N), (LIV_E, HB_N), (LIV_E, LIV_S)]
cmd("floor", boundary=[pt(x, y) for x, y in reversed(porch)], type="Patio Slab 4in", offset=-ft(0, 4))

note("Roofs go on a level of their own at the wall tops.")
cmd("level", elevation=WALL_H, name="Roof Plate")
note("Main roof: 6:12 hips with 2 ft overhangs (the plan gives no roof), one per block (the long east wing, the")
note("living block, the Room and the bath at the south-west), meeting in valleys where they overlap.")
PITCH = round(math.degrees(math.atan(6 / 12)), 3)
for x0, y0, x1, y1 in [(LIV_E, N, E, S), (W, PAT_S, LIV_E + 15, LIV_S), (W, RM_N, RM_E, PRI_S + 15),
                       (BATH_W, LIV_S, E, S)]:
    rect = [(x0, y0), (x0, y1), (x1, y1), (x1, y0)]
    cmd("roof", boundary=[pt(x, y) for x, y in reversed(rect)], slope=PITCH, overhang=ft(2), level="Roof Plate", offset=0)

note("Porch roof: a 2:12 shed over the front porch, from just under the main eaves down to three posts.")
PX_MM = IN_PER_PX * MM
run = (567 - LIV_S) * PX_MM
eave_h = round(WALL_H - ft(1) - run * 2 / 12)
shed = [(W, LIV_S), (W, 567), (BATH_W, 567), (BATH_W, LIV_S)]
raw = list(reversed(shed))
eave = [i for i in range(4) if raw[i][1] == 567 and raw[(i + 1) % 4][1] == 567]
cmd("roof", boundary=[pt(x, y) for x, y in raw], slope=round(math.degrees(math.atan(2 / 12)), 3), overhang=ft(1),
    gables=[i for i in range(4) if i not in eave], level="Roof Plate", offset=eave_h - WALL_H)
cmd("type", category="column", name="Post 6x6", width=ft(0, 6), depth=ft(0, 6))
for x in (104, 200, 293):
    cmd("column", at=pt(x, 565), type="Post 6x6", height=eave_h)

note("Overall dimensions.")
cmd("dimension", refs=[pt(W, 450), pt(E, 450)], at=[ft(15), pt(0, 670)[1]])
cmd("dimension", refs=[pt(400, N), pt(400, S)], at=[pt(460, 0)[0], ft(20)])

cmd("graphics", view="{3D}", hide=["levels"])
note("Plan at 1:50 on screen so the room names stay clear of the walls.")
cmd("scale", view="Level 1", scale=50)
print("\n".join(out))
