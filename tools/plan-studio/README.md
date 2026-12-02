# Cw3 Plan Studio (web)

`index.html` is the Cw3 Plan Studio web app exactly as it stood on 2026-12-02 (the Claude artifact "Cw3 Plan Studio",
version 1792338362-b6e0, 1,920 lines). It is committed unchanged as the starting point for the generator rework on
branch `generator-rework`.

Its generator (`genPlan`, `layoutPrivate`, `layoutPublic`, `generateOptions`) fills fixed-depth strips by area in a
shuffled order. It has no `designReview` gate. The rework replaces that generator with a design engine that works in
this order: program, adjacency graph, circulation, rooms, doors and windows, review and repair, then scoring of the
plans that pass.
