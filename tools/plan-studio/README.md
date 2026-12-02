# Cw3 Plan Studio (web)

`index.html` is the Cw3 Plan Studio web app exactly as it stood on 2026-12-02 (the Claude artifact "Cw3 Plan Studio",
version 1792338362-b6e0, 1,920 lines). It is committed unchanged as the starting point for the generator rework on
branch `generator-rework`.

Its generator (`genPlan`, `layoutPrivate`, `layoutPublic`, `generateOptions`) fills fixed-depth strips by area in a
shuffled order. It has no `designReview` gate. The rework replaces that generator with a design engine that works in
this order: program, adjacency graph, circulation, rooms, doors and windows, review and repair, then scoring of the
plans that pass.

## The design engine (`engine/`)

The engine is plain JavaScript modules with no dependencies, run with Node 22 or loaded by the app later. The app
itself is not rebuilt yet; `index.html` above is untouched.

One house model per project (`model.mjs`, schema `cw3-house/1`) is the single source of truth. It starts blank, with
no site baked in. Generation runs in this order:

1. `program.mjs` lists the rooms, their target and limit areas, minimum sizes and a reason for each.
2. `adjacency.mjs` is the graph of required links (doors and open connections), preferred links and keep-aparts.
3. A template lays out circulation first, then fits the rooms around it. The default is `templates/two-story.mjs`,
   the most common new house in the Pacific division: two stories, three bedrooms upstairs, an attached two-car
   garage, the family entry through the mudroom and the guest entry at the foyer with a powder room. Its switchback
   stair (`stair.mjs`) is checked against IRC R311.7: risers, treads, width, headroom, landings, handrails and
   guards. Upstairs windows keep 24 in sills (R312.2), and smoke and CO alarms follow R314 and R315. Each floor gets
   its doors, windows and furniture separately, and the floors join at the stair for the walks. The one-story
   `templates/gallery-ranch.mjs` is the second option (`--template gallery-ranch`); its hall is 48 in because the
   door at the hall's end needs 4 in of wall on each side of a 36 in door.
4. `openings.mjs` places doors from the graph (swing zones may not clash), the front door into the entry, the
   garage door into the mudroom, and windows for light, egress and tempered glass. `fixtures.mjs` places the
   tub, toilet, vanities, washer and dryer, air handler and the kitchen counters and work triangle.
5. `review.mjs` (`designReview`) is a hard gate. A plan that fails any check is not scored, priced or drawn.
   Every habitable room may be up to 1:1.62 (golden ratio), at least 7 ft wide and 70 sf.
6. Only passing plans are scored (`score.mjs`), in a fixed order of trust: spatial walks 55% (`walks.mjs`, the
   meal test and morning rush on the room graph in `graph.mjs`), sightline isovists 22% (`sightlines.mjs`),
   daylight factor 13% (`daylight.mjs`), and room proportion 10%, which favors rooms near 1:1.3 and never rejects.

`export.mjs` writes `cw3-plan/2` JSON for the inspector and the app; `svg.mjs` draws a passing plan.

```
node engine/cli.mjs out/ --count 3 --tries 800 --seed 1                      # two-story (default)
node engine/cli.mjs out/ --template gallery-ranch --count 3 --tries 800  # one-story ranch
node --test test/*.test.mjs
CW3_INSPECTOR=/path/to/layout_checks.py node --test test/*.test.mjs   # also runs the Python inspector
python3 scripts/render_png.py out/option-1.cw3-plan2.json out/option-1.png
```

### Building the plan in BIM Studio

`bim.mjs` turns a cw3-plan/2 export into a BIM Studio (BIMCraft) command script and, given the `bimcraft-cli`
binary, builds the model. Units go from feet to millimetres; the plan's x and y are BIM Studio's x and y.

- Levels: the main floor, the upper floor at its elevation, the main roof and the roof.
- Walls: exterior (wood siding, studs, gypsum), the garage separation wall and interior partitions, each in its own
  wall type by thickness. Exterior walls under an upper floor run the full storey height.
- Doors (swing, sliding and the sectional garage door) and casement windows, each sized as a type, with the hinge
  side and swing from the plan, and tempered windows marked.
- Rooms with their names, numbers and ceilings; room separators where an open connection has no wall.
- Floors per level with the stair opening cut, the porch slab and the engawa deck.
- The switchback stair with its landing, railings and guards, checked by BIM Studio's stair check with the IRC
  R311.7 limits (7 3/4 in risers, 10 in treads, 36 in width, 6 ft 8 in headroom, 36 in guards).
- Hip roofs at 5:12 over the top floor and over the lower parts and covered porches, with gables where a lower roof
  meets the taller wall.
- Furniture and fixtures from the plan's objects: BIM Studio's library families where one fits (beds, sofas,
  desks, wardrobes, cabinets, toilets, basins, tubs, showers, sinks, tables and chairs), and sized boxes for the rest.

```
node engine/cli.mjs out/ --count 1 --bim                                   # also writes option-1.bimcraft.txt
node engine/cli.mjs out/ --count 1 --bimcraft /path/to/bimcraft-cli        # builds option-1.bimc, .ifc and PNGs
BIMCRAFT_CLI=/path/to/bimcraft-cli node --test test/*.test.mjs            # also builds the test plan
```

A build writes `option-N.bimc` (open it in BIM Studio), `option-N.ifc`, `option-N-plan-1.png` and up (each floor),
`option-N-3d-front.png`, `option-N-3d-back.png`, and `option-N.bim.json` with BIM Studio's element counts,
warnings and stair check. Not modelled yet: the garage slab drop, vanity basins as separate fixtures, and pocket doors.

The inspector's room proportion check (D4) must also allow 1:1.62 for every room; that inspector ships with the
vault package. Two templates exist so far (the two-story default and the gallery ranch); the two-story
plans come out at about 2,300 to 2,450 sf, a little over the 2,150 sf median they aim for.

## The new app (`app/studio.html`, built to `dist/cw3-plan-studio.html`)

`dist/cw3-plan-studio.html` is one file that runs the design engine in the browser. Double-click it, or open it in
Chrome, Edge or Firefox; it needs no server, no install and no internet. Pick the house (two-story or ranch), the
options (fireplace, genkan, engawa, tatami sizing) and site north, then press **Generate plans**. It shows the best
passing plans with their scores, the plan drawing, every design preference and code gate, and buttons to save the
drawing (SVG), the cw3-plan/2 data and the BIM Studio script.

Rebuild it after any engine change with `node scripts/build_app.mjs`. The old app, `index.html`, is untouched.
