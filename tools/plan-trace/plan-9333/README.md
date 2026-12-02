# Plan 9333, main floor, as a BIM Studio model

A trace of the main floor plan of plan 9333 from thehousedesigners.com (the image `1st-floor.webp`), built as a
Cw3Design BIM Studio project. The plan shows one floor only ("Main Floor Plan"), so this is a one-story model.

| File | What it is |
| --- | --- |
| `trace.py` | The trace: every wall, door, window, room and post as image pixels, converted to feet and inches |
| `house.txt` | The BIM Studio command script `trace.py` writes (`python3 trace.py > house.txt`) |
| `plan-9333.bimc` | The project, built from `house.txt` |
| `plan-9333.ifc` | The same model as IFC4 |
| `plan-view.png` | Level 1 plan at 1:50 on screen, feet and inches |
| `3d-exterior.png`, `3d-exterior-ne.png`, `3d-cutaway.png` | 3D from the south-west and north-east with the roof, and from the south-east without it |

Rebuild:

```
python3 trace.py > house.txt
bimcraft-cli run --script house.txt --save plan-9333.bimc --save plan-9333.ifc
```

## How it was read

- Scale: the room sizes printed on the plan (Bedroom 2 14'-0" x 13'-5", Primary Bedroom 15'-2" x 13'-5",
  Den 15'-2" x 12'-8", Double Garage 25'-11" x 23'-10") all measure 1.04 in per image pixel between wall faces.
- Overall: 78'-11" east to west, 74'-3" north to south. The model's rooms add up to 3,053 sf inside the walls,
  against 3,098 sf printed for the main floor.
- Walls: 2x6 exterior (7 1/4"), 2x6 wet and bearing partitions (6 1/2"), 2x4 partitions (4 1/2"), all 11'-5" tall
  (the "11'-5" wall ht." note in the hall).
- Doors and windows are placed at the openings the plan draws, sized to the nearest common size. The plan's
  "4080" door and "5040" and "6036" showers are taken as printed.

## Assumed, because the plan doesn't say

- Wall heights everywhere (only the hall's 11'-5" and the kitchen's 11'-2" are printed).
- The roof: one hip roof at 6:12 with 2'-0" overhangs, bearing on the wall tops, over the house, the patio and the
  covered area. The plan gives no pitch or elevations. Two small jogs (the garage's front corner and the step by the
  entry) are squared off in the roof outline so its planes meet cleanly. The plan's vaulted ceilings are not modelled.
- Window heights and sills, and door heights (6'-8" inside, 8'-0" for the entry, sliders and the 4080).
- Bifold closet doors are drawn as double doors. Skylights, the outdoor kitchen, the planter, cabinets and
  fixtures are not modelled.
