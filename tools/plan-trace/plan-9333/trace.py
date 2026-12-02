#!/usr/bin/env python3
"""Trace of thehousedesigners.com plan 9333, main floor, into a Cw3Design BIM Studio command script.

The plan image (1622 x 1660 px) was read at 970 x 992 px. Its scale was set from the room sizes printed on it:
Bedroom 2 14'-0" x 13'-5", Primary Bedroom 15'-2" x 13'-5", Den 15'-2" x 12'-8" and the Double Garage 25'-11" x 23'-10"
all measure 1.04 in per pixel inside their wall faces. Every point below is a wall centre line in image pixels
(x right, y down); it is converted to inches (rounded to the inch) and then to millimetres for the model
(x east, y north, origin at the outside of the west wall and the garage front).

Usage: python3 trace.py > house.txt
"""

IN_PER_PX = 1.04
X0, Y0 = 49, 866  # outer face of the west wall, outer face of the garage front
MM = 25.4


def pt(x, y):
    return [round(round((x - X0) * IN_PER_PX) * MM), round(round((Y0 - y) * IN_PER_PX) * MM)]


def ft(feet, inches=0):
    return round((feet * 12 + inches) * MM)


WALL_H = ft(11, 5)  # "11'-5" WALL HT." printed in the hall

import math

out = []


def cmd(_cmd, **p):
    import json

    out.append(f"{_cmd} {json.dumps(p)}")


def note(text):
    out.append(f"# {text}")


# --- Named centre lines (image px) -----------------------------------------------------------------------------
W, BR_E, WIC_X, MECH_X, DW_X, HALL_E, FP_E = 52.5, 221.5, 157.5, 111.5, 163, 273.5, 309.5
DIN_E, FOY_E, GAR_E1, GAR_E2, CL_X, KIT_T, PRI_W, ENS_W, E = 538, 464.5, 385, 359, 330, 688, 774.5, 824, 956.5
N_BR2, HALL_N, PRI_N, KIT_N = 12.5, 88.5, 128.5, 181
BR2_S, WIC_M, BR3_N, BR3_S, CLOS, GAR_N, CL_S = 174, 235, 295, 452, 486, 581, 610
LIV_S, DEN_S, GAR_S, GAR_J, PAN_S, WIC_S, ENS_N, ENS_S = 481.5, 633.5, 862.5, 771, 291.5, 406.5, 291, 405.5
FP1, FP2, FP3, FP4, BENCH_N = 214.5, 304, 379, 417.5, 473.5

note("Plan 9333 (thehousedesigners.com), main floor, traced from the plan image at 1.04 in per pixel.")
cmd("new", name="Plan 9333 - Main Floor")
cmd("units", length="ft-in")

note("Wall types: 2x6 exterior (7 1/4 in), 2x6 interior wet and bearing walls (6 1/2 in), 2x4 partitions (4 1/2 in).")
cmd("type", category="wall", name="Ext 2x6", thickness=round(7.25 * MM))
cmd("type", category="wall", name="Int 2x6", thickness=round(6.5 * MM))
cmd("type", category="wall", name="Int 2x4", thickness=round(4.5 * MM))

# --- Exterior walls, clockwise in plan (north up) so their outside faces out -----------------------------------
note("Exterior walls, drawn clockwise so they face out.")
outer_ccw_image = [
    (W, N_BR2), (W, GAR_S), (GAR_E2, GAR_S), (GAR_E2, GAR_J), (GAR_E1, GAR_J), (GAR_E1, GAR_N), (FOY_E, GAR_N),
    (FOY_E, LIV_S), (PRI_W, LIV_S), (PRI_W, DEN_S), (E, DEN_S), (E, PRI_N), (PRI_W, PRI_N), (PRI_W, KIT_N),
    (DIN_E, KIT_N), (DIN_E, HALL_N), (BR_E, HALL_N), (BR_E, N_BR2),
]
# Image y runs down, so this list is counter-clockwise on screen; reversed, it is clockwise in plan.
loop = [pt(x, y) for x, y in reversed(outer_ccw_image)]
cmd("wall", points=loop, closed=True, type="Ext 2x6", height=WALL_H)

note("Interior walls.")
interior = [
    ("Int 2x4", [(W, BR2_S), (BR_E, BR2_S)]),
    ("Int 2x4", [(W, WIC_M), (WIC_X, WIC_M)]),
    ("Int 2x6", [(WIC_X, BR2_S), (WIC_X, BR3_N)]),
    ("Int 2x4", [(W, BR3_N), (BR_E, BR3_N)]),
    ("Int 2x4", [(W, BR3_S), (BR_E, BR3_S)]),
    ("Int 2x6", [(BR_E, HALL_N), (BR_E, GAR_N)]),
    ("Int 2x4", [(MECH_X, BR3_S), (MECH_X, GAR_N)]),
    ("Int 2x4", [(DW_X, BR3_S), (DW_X, CLOS), (BR_E, CLOS)]),
    ("Int 2x6", [(W, GAR_N), (CL_X, GAR_N)]),
    ("Int 2x4", [(CL_X, GAR_N), (CL_X, CL_S), (GAR_E1, CL_S)]),
    ("Int 2x4", [(CL_X, GAR_N), (GAR_E1, GAR_N)]),
    ("Int 2x6", [(HALL_E, HALL_N), (HALL_E, FP4)]),
    ("Int 2x6", [(HALL_E, FP1), (FP_E, FP1), (FP_E, FP4), (HALL_E, FP4)]),
    ("Int 2x4", [(HALL_E, FP2), (FP_E, FP2)]),
    ("Int 2x4", [(HALL_E, FP3), (FP_E, FP3)]),
    ("Int 2x6", [(HALL_E, BENCH_N), (FP_E, BENCH_N), (FP_E, GAR_N)]),
    ("Int 2x6", [(KIT_T, KIT_N), (KIT_T, 430)]),
    ("Int 2x4", [(KIT_T, PAN_S), (PRI_W, PAN_S)]),
    ("Int 2x4", [(KIT_T, WIC_S), (PRI_W, WIC_S)]),
    ("Int 2x6", [(PRI_W, KIT_N), (PRI_W, 432)]),
    ("Int 2x6", [(ENS_W, ENS_N), (E, ENS_N)]),
    ("Int 2x4", [(ENS_W, ENS_N), (ENS_W, LIV_S)]),
    ("Int 2x6", [(ENS_W, ENS_S), (E, ENS_S)]),
    ("Int 2x6", [(PRI_W, LIV_S), (E, LIV_S)]),
]
for t, pts in interior:
    cmd("wall", points=[pt(*p) for p in pts], type=t, height=WALL_H)

# --- Door and window types ---------------------------------------------------------------------------------------
note("Door and window types, added to the project's door and window families and named by width and height in feet")
note("and inches (3068 = 3'-0\" x 6'-8\"). The garage door is a plain type with sectional operation.")
door_families = {
    "Single Door": {"2068": (2, 0, 6, 8), "2468": (2, 4, 6, 8), "2868": (2, 8, 6, 8), "3068": (3, 0, 6, 8),
                    "3680 Entry": (3, 6, 8, 0), "4080 Ext": (4, 0, 8, 0)},
    "Double Door": {"3668 Bifold": (3, 6, 6, 8), "5068 Bifold": (5, 0, 6, 8), "6068 Pair": (6, 0, 6, 8)},
    "Sliding Door": {"6080 Slider": (6, 0, 8, 0), "6680 Slider": (6, 6, 8, 0), "10080 Slider": (10, 0, 8, 0)},
}
for fam, types in door_families.items():
    cmd("family", name=fam, types={n: {"Width": ft(wf, wi), "Height": ft(hf, hi)} for n, (wf, wi, hf, hi) in types.items()})
cmd("type", category="door", name="18080 Overhead", width=ft(18), height=ft(8), operation="sectional")
window_families = {
    # family: {name: (width, height, sill)}
    "Casement Window": {"6040": (ft(6), ft(4), ft(3)), "3050": (ft(3), ft(5), ft(2, 6)), "6050": (ft(6), ft(5), ft(2, 6)),
                        "2640": (ft(2, 6), ft(4), ft(4)), "10050": (ft(10), ft(5), ft(2, 6))},
    "Fixed Window": {"3670 Glass": (ft(3, 6), ft(7), ft(1)), "7070 Glass": (ft(7), ft(7), ft(1)),
                     "4070 Glass": (ft(4), ft(7), ft(1)), "5620 Shower": (ft(5, 6), ft(2), ft(5))},
    "Sliding Window": {"9036 Sink": (ft(9), ft(3, 6), ft(3, 6))},
}
for fam, types in window_families.items():
    cmd("family", name=fam, types={n: {"Width": w, "Height": h, "Sill Height": s} for n, (w, h, s) in types.items()})
family_of = {n: f for f, ts in {**door_families, **window_families}.items() for n in ts}


def opening(kind, x, y, t, **extra):
    if t in family_of:
        cmd(kind, at=pt(x, y), family=family_of[t], type=t, **extra)
    else:
        cmd(kind, at=pt(x, y), type=t, **extra)


note("Exterior doors.")
for x, y, t, ex in [
    (BR_E, 54.5, "3068", {}),  # Bedroom 2 to the patio
    (W, 516, "6068 Pair", {}),  # side entry into the mechanical room
    (W, 632.5, "3068", {}),  # garage side door
    (204, GAR_S, "18080 Overhead", {"flip_facing": True}),  # garage door
    (438, GAR_N, "3680 Entry", {"flip_facing": True}),  # front door into the foyer
    (697.5, LIV_S, "4080 Ext", {}),  # "4080" to the covered area
    (352, HALL_N, "6080 Slider", {}), (424.5, HALL_N, "6680 Slider", {}), (499.5, HALL_N, "6680 Slider", {}),
    (866, PRI_N, "10080 Slider", {}),  # primary bedroom to the patio
]:
    opening("door", x, y, t, **ex)

note("Interior doors.")
FLIP = {"flip_facing": True}  # swing into the room, as the plan draws it
for x, y, t, ex in [
    (BR_E, 148, "3068", FLIP), (102, BR2_S, "2868", {}), (BR_E, 234, "2868", FLIP), (102, BR3_N, "2868", {}),
    (BR_E, 322.5, "3068", FLIP), (BR_E, 518.5, "3068", FLIP), (192, CLOS, "3668 Bifold", {}), (247.5, GAR_N, "3068", {}),
    (HALL_E, 265, "5068 Bifold", {}), (HALL_E, 400, "2068", {}), (357, GAR_N, "2868", {}), (KIT_T, 228, "3068", {}),
    (PRI_W, 358, "2868", {}), (ENS_W, 320, "2868", {}), (ENS_W, 429, "3068", {}), (799.5, LIV_S, "3068", FLIP),
]:
    opening("door", x, y, t, **ex)

note("Windows.")
for x, y, t in [
    (W, 94.5, "6040"), (198, N_BR2, "3050"), (245, HALL_N, "3670 Glass"), (DIN_E, 134.5, "7070 Glass"),
    (603, KIT_N, "9036 Sink"), (E, 210, "6050"), (E, 356.5, "2640"), (E, 443, "5620 Shower"), (851.5, DEN_S, "10050"),
    (W, 373.5, "6040"), (FOY_E, 530, "7070 Glass"),
    (506, LIV_S, "4070 Glass"), (553.5, LIV_S, "4070 Glass"), (599.5, LIV_S, "4070 Glass"), (646, LIV_S, "4070 Glass"),
]:
    opening("window", x, y, t)

note("Slab on grade under the whole house and garage.")
cmd("floor")

note("Room separation lines where the plan has no wall between spaces.")
for pts in [
    [(PRI_W, ENS_N), (ENS_W, ENS_N)],  # primary bedroom / passage
    [(PRI_W, 432), (PRI_W, LIV_S)],  # passage / kitchen
    [(HALL_E, FP4), (HALL_E, BENCH_N)],  # hall / living
    [(FP_E, LIV_S), (FOY_E, LIV_S)],  # foyer / living
]:
    cmd("room_separator", points=[pt(*p) for p in pts])

note("Rooms, named as the plan names them.")
for x, y, name in [
    (135, 90, "Bedroom 2"), (100, 205, "W.I.C."), (100, 265, "W.I.C."), (190, 235, "Bath"), (135, 375, "Bedroom 3"),
    (245, 300, "Hall"), (80, 520, "Mech"), (165, 540, "Laundry"), (192, 470, "Closet"), (200, 720, "Double Garage"),
    (357, 596, "Coat"), (292, 260, "Linen"), (292, 398, "Storage"), (390, 530, "Foyer"),
    (480, 300, "Living / Dining / Kitchen"), (730, 240, "Pantry"), (730, 350, "W.I.C."), (865, 210, "Primary Bedroom"),
    (800, 380, "Hall"), (890, 350, "Ensuite"), (890, 445, "Bath"), (865, 560, "Den"),
]:
    cmd("room", point=pt(x, y), name=name)

PX_MM = 1.04 * MM  # one image pixel
PORCH_PITCH = 2 / 12  # porch roofs: 2:12, low and light under the main eaves
MAIN_OVERHANG = ft(2)


def shed(img, eave_y):
    """A shed roof over image polygon `img`, sloping up from its edge along image y = eave_y toward the house.
    Its high side sits 1 ft below the wall tops, under the main roof's eaves. Returns its eave height."""
    run = (max(y for _, y in img) - min(y for _, y in img)) * PX_MM
    eave_h = round(WALL_H - ft(1) - run * PORCH_PITCH)
    pts = [pt(x, y) for x, y in reversed(img)]
    raw = list(reversed(img))
    n = len(raw)
    eave = [i for i in range(n) if raw[i][1] == eave_y and raw[(i + 1) % n][1] == eave_y]
    cmd("roof", boundary=pts, slope=round(math.degrees(math.atan(PORCH_PITCH)), 3), overhang=ft(1),
        gables=[i for i in range(n) if i not in eave], level="Roof Plate", offset=eave_h - WALL_H)
    return eave_h


note("Roofs go on a level of their own at the wall tops, so the next level up doesn't cut them off.")
cmd("level", elevation=WALL_H, name="Roof Plate")

note("Main roof: hip roofs at 6:12 (the plan gives no pitch) with 2 ft overhangs over the house walls only, one over")
note("each block of the house (west wing, Bedroom 2, the living core and its north end, the primary wing, the foyer),")
note("all at the same pitch and eave height, so where they overlap they meet in valleys. The garage's 2 ft front jog")
note("is squared off.")
PITCH_DEG = round(math.degrees(math.atan(6 / 12)), 3)  # 6:12
for x0, y0, x1, y1 in [
    (W, HALL_N, GAR_E1, GAR_S),  # west wing: bedrooms, laundry and the garage
    (W, N_BR2, BR_E, BR2_S),  # Bedroom 2's bump to the north
    (BR_E, KIT_N, PRI_W, LIV_S),  # living, dining and kitchen
    (BR_E, HALL_N, DIN_E, KIT_N + 40),  # the core's north end
    (PRI_W, PRI_N, E, DEN_S),  # primary wing and den
    (GAR_E1 - 40, LIV_S - 40, FOY_E, GAR_N),  # foyer
]:
    rect = [(x0, y0), (x0, y1), (x1, y1), (x1, y0)]  # image order; reversed, clockwise in plan
    cmd("roof", boundary=[pt(x, y) for x, y in reversed(rect)], slope=PITCH_DEG, overhang=MAIN_OVERHANG + ft(0, 4),
        level="Roof Plate", offset=0)

note("Porch roofs: 2:12 sheds over the north patio and the south-east covered area, each sloping down and out")
note("from just under the main eaves to its posts.")
north_eave = shed([(BR_E, 40), (E, 40), (E, PRI_N), (PRI_W, PRI_N), (PRI_W, KIT_N), (DIN_E, KIT_N),
                   (DIN_E, HALL_N), (BR_E, HALL_N)], 40)
south_eave = shed([(FOY_E, LIV_S), (PRI_W, LIV_S), (PRI_W, DEN_S), (E, DEN_S), (E, 677), (FOY_E, 677)], 677)

note("Porch posts (6 in square), up to the porch eaves.")
cmd("type", category="column", name="Post 6x6", width=ft(0, 6), depth=ft(0, 6))
for x, y in [(271, 44), (463, 44), (775, 44), (956, 44)]:
    cmd("column", at=pt(x, y), type="Post 6x6", height=north_eave)
cmd("column", at=pt(463, 658), type="Post 6x6", height=south_eave)

note("Overall dimensions.")
cmd("dimension", refs=[pt(49, 450), pt(960, 450)], at=[pt(0, 0)[0] + ft(39, 5), -ft(8)])
cmd("dimension", refs=[pt(100, 9), pt(100, 866)], at=[-ft(8), ft(38)])

note("Hide the level lines in the 3D view so the model reads clearly.")
cmd("graphics", view="{3D}", hide=["levels"])

note("Plan at 1:50 on screen so the room names stay clear of the walls (1/4 in = 1 ft only matters for print).")
cmd("scale", view="Level 1", scale=50)

print("\n".join(out))
