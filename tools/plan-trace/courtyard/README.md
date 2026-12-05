# Courtyard plan (PFB Custom Homes Group, main floor), as a BIM Studio model

A trace of the courtyard plan Chris posted (59' x 68', three bedrooms, two-car garage), built as a Cw3Design BIM
Studio project. One story, wrapped around a courtyard patio.

| File | What it is |
| --- | --- |
| `trace.py` | The trace: walls, doors, windows, rooms, slabs, roofs and posts as image pixels, converted to feet and inches |
| `house.txt` | The command script `trace.py` writes (`python3 trace.py > house.txt`) |
| `courtyard.bimc`, `courtyard.ifc` | The project, and the same model as IFC4 |
| `plan-view.png` | Level 1 plan at 1:50 on screen, feet and inches |
| `3d-exterior.png`, `3d-exterior-garage.png` | 3D over the courtyard and the front porch, and from the garage side |

Rebuild: `python3 trace.py > house.txt && bimcraft-cli run --script house.txt --save courtyard.bimc --save courtyard.ifc`

## How it was read

- Scale: 0.69 in per pixel of the image shown at 2000 x 1414 px, from the printed 59' and 68'; the Garage
  22'-10" x 22'-10", Kitchen 19'-6" x 9'-6" and Living Room 19'-6" x 18'-10" agree. The model measures 58'-10" x
  67'-6" between wall centre lines.

## Assumed, because the plan doesn't say

- Walls 9'-0" tall; 2x6 exterior, 2x4 partitions. Window and door sizes are the nearest common sizes; the glass the
  plan draws along the courtyard side of the great room is taken as sliding doors.
- The roof: 6:12 hips with 2'-0" overhangs, one per block, meeting in valleys. The front porch and the two side
  patios with posts (off the primary bedroom and the living room) get light 2:12 sheds down to those posts; the
  courtyard is an open slab. The garage door is taken as one 16'-0" x 7'-0" door on the east wall.
- Furniture, cars and fixtures are not modelled.
