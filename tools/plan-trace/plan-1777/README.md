# 1,777 sf plan, as a BIM Studio model

A trace of the measured floor plan Chris posted ("Gross internal area 1777 sq ft"), built as a Cw3Design BIM Studio
project. One story: living, dining and kitchen in the west block, the primary suite, laundry and two bedrooms in
the long east wing, a front porch to the south and a patio to the north.

| File | What it is |
| --- | --- |
| `trace.py` | The trace: walls, doors, windows, rooms, slabs and roofs as image pixels, converted to feet and inches |
| `house.txt` | The command script `trace.py` writes (`python3 trace.py > house.txt`) |
| `plan-1777.bimc`, `plan-1777.ifc` | The project, and the same model as IFC4 |
| `plan-view.png` | Level 1 plan at 1:50 on screen, feet and inches |
| `3d-exterior.png`, `3d-exterior-northeast.png` | 3D from the south-west (front porch) and from the north-east |

Rebuild: `python3 trace.py > house.txt && bimcraft-cli run --script house.txt --save plan-1777.bimc --save plan-1777.ifc`

## How it was read

- Scale: 1.47 in per pixel, from the Primary Bedroom 13'-2" x 29'-10", Living Room 14'-1" x 27'-5" and Kitchen
  11'-3" x 11'-8"; at that scale the house comes to about the printed 1,777 sf inside the walls.
- Overall 39'-9" x 71'-8".

## Assumed, because the plan doesn't say

- Walls 9'-0" tall, 2x4 throughout. Window and door sizes are the nearest common sizes.
- The roof: 6:12 hips with 2'-0" overhangs, one per block, meeting in valleys. The front porch gets a light 2:12 shed
  on three posts, starting 1'-0" below the wall tops; the north patio is an open slab.
- Fixtures, cabinets and the fireplace are not modelled.
