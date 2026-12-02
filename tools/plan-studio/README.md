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

The inspector's room proportion check (D4) must also allow 1:1.62 for every room; that inspector ships with the
vault package. Two templates exist so far (the two-story default and the gallery ranch); the two-story
plans come out at about 2,300 to 2,450 sf, a little over the 2,150 sf median they aim for.
