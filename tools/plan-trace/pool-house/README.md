# Pool house plan, as a BIM Studio model

A trace of the measured floor plan Chris posted (house with a pool to the north, two-car garage to the south),
built as a Cw3Design BIM Studio project. One story.

| File | What it is |
| --- | --- |
| `trace.py` | The trace: every wall, door, window, room and slab as image pixels, converted to feet and inches |
| `house.txt` | The command script `trace.py` writes (`python3 trace.py > house.txt`) |
| `pool-house.bimc`, `pool-house.ifc` | The project, and the same model as IFC4 |
| `plan-view.png` | Level 1 plan at 1:50 on screen, feet and inches |
| `3d-exterior.png`, `3d-exterior-east.png` | 3D from the south-west (garage) and from the east (entry and bedroom wing) |

Rebuild: `python3 trace.py > house.txt && bimcraft-cli run --script house.txt --save pool-house.bimc --save pool-house.ifc`

## How it was read

- Scale: 0.752 in per pixel of the image shown at 1110 x 2000 px, from the printed 33'-3" north patio, the garage's
  24'-10 1/2" x 30'-6 1/4", the east patio's 40'-3 1/4" side and the kitchen's 15'-5".
- Overall 57'-6" x 102'-4". Room areas land within about 5% of the printed ones (the model measures to wall
  centre lines).

## Assumed, because the plan doesn't say

- Walls 9'-0" tall, 2x4 throughout. Window sizes and sills, and door sizes, are the nearest common sizes.
- The roof: 6:12 hips with 2'-0" overhangs, one per block of the house, meeting in valleys. The living room's hip
  carries over the patio corner by the front doors as a covered entry on one post.
- Both patios are open slabs at grade. The pool, fixtures and cabinets are not modelled.
