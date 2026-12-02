//! A planning layout of pre-engineered roof trusses for a roof drawn by footprint, as a truss maker's layout sheet shows one:
//! where each truss stands in plan, what kind it is and how many of each there are. It is worked out from the roof whenever
//! it is asked for and never stored, and it is a layout to price and draw from, not a truss design: the truss maker's
//! engineer sizes the members, plies, plates and bearings.
//!
//! The roof is a rectangle in plan (its eaves, `overhang` past the wall line the trusses bear on), one pitch all round, each end square
//! to the ridge either a hip or, in `gables` (or `gable` on a rectangle), a gable. The ridge runs the long way, or between
//! the gable ends. Across the span `W` (wall line to wall line, square to the ridge) the trusses stand in rows `spacing`
//! apart along the ridge:
//! - A gable end has a gable end truss (`GE`) on its wall line.
//! - A hip end has a hip girder (`G`) square to the ridge where the ridge ends, `W / 2` in from the end wall, and in front of
//!   it the hip set: end jacks (mono trusses square to the end wall, from it to the hip line, in rows `spacing` apart from
//!   the ridge's line out), side jacks (square to each side wall, from it to the hip line, in rows `spacing` apart back
//!   from the girder) and a hip jack along each hip, from the corner to where the ridge ends.
//! - Common trusses (`T`) fill the rows between, `spacing` apart from the first girder or gable end; the last gap, at the far
//!   end, is what is left.
//!
//! Jacks of one length are one truss: end and side jacks share their marks, `J1` the shortest. Each truss's `length` is its
//! run in plan from the wall line it bears on to where it ends (a common's and a girder's, the span); each overhangs its
//! bearing wall by the roof's `overhang`, which its plan line includes.

use crate::geom::P2;
use crate::model::Roof;

/// The closest two trusses may be, and the most rows a layout lays.
pub const MIN_SPACING: f64 = 200.0;
pub const MAX_ROWS: usize = 2000;
/// A jack shorter than this, in plan, is left out: the hip's corner fills it.
pub const MIN_JACK: f64 = 150.0;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord)]
pub enum Kind {
    Common,
    Girder,
    GableEnd,
    Jack,
    HipJack,
}

impl Kind {
    pub fn name(self) -> &'static str {
        match self {
            Kind::Common => "common",
            Kind::Girder => "girder",
            Kind::GableEnd => "gable_end",
            Kind::Jack => "jack",
            Kind::HipJack => "hip_jack",
        }
    }

    fn prefix(self) -> &'static str {
        match self {
            Kind::Common => "T",
            Kind::Girder => "G",
            Kind::GableEnd => "GE",
            Kind::Jack => "J",
            Kind::HipJack => "HJ",
        }
    }
}

/// One truss where it stands: its mark, its kind, and its line in plan from its outer end (over the overhang) to its far end.
#[derive(Clone, Debug, PartialEq)]
pub struct Placed {
    pub mark: String,
    pub kind: Kind,
    pub line: [P2; 2],
}

/// One mark: its kind, how many there are, and its run in plan from its bearing wall (mm).
#[derive(Clone, Debug, PartialEq)]
pub struct Mark {
    pub mark: String,
    pub kind: Kind,
    pub count: usize,
    pub length: f64,
}

#[derive(Clone, Debug, PartialEq)]
pub struct Layout {
    /// Wall line to wall line, square to the ridge, and the roof's length along it (mm).
    pub span: f64,
    pub length: f64,
    /// Degrees, and the rise in inches for 12 of run.
    pub slope: f64,
    pub pitch: f64,
    pub overhang: f64,
    pub spacing: f64,
    /// The ridge's ends in plan (one point for a pyramid).
    pub ridge: [P2; 2],
    pub marks: Vec<Mark>,
    pub trusses: Vec<Placed>,
}

/// The layout of roof `r`'s trusses `spacing` mm apart.
pub fn layout(r: &Roof, spacing: f64) -> Result<Layout, String> {
    if !spacing.is_finite() || spacing < MIN_SPACING {
        return Err(format!("`spacing` is at least {MIN_SPACING} mm, not {spacing}"));
    }
    if r.extrusion.is_some() {
        return Err("an extruded roof has no footprint to lay trusses in: lay them on a roof drawn by footprint".into());
    }
    if !r.courtyards.is_empty() {
        return Err("a roof with courtyards needs a truss maker's layout: these trusses fill a rectangle only".into());
    }
    let b = rectangle(&r.boundary).ok_or_else(|| {
        "the roof's footprint isn't a rectangle: lay each rectangular wing as a roof of its own, and its trusses with it".to_string()
    })?;
    let slope = pitch_of(r)?;
    // Each edge i runs from corner i to the next; ends are the pair square to the ridge.
    let edge = |i: usize| (b[i], b[(i + 1) % 4]);
    let len = |i: usize| (edge(i).1 - edge(i).0).length();
    let gables: Vec<usize> = if r.gables.is_empty() && r.gable {
        // A rectangle's short ends.
        if len(0) <= len(1) { vec![0, 2] } else { vec![1, 3] }
    } else {
        r.gables.iter().copied().filter(|&i| i < 4).collect()
    };
    if r.gables.iter().any(|&i| i >= 4) {
        return Err("a gable on a courtyard's edge isn't one this layout knows".into());
    }
    // The ends: the gabled pair, or the short pair.
    let ends = match gables.as_slice() {
        [] => {
            if len(0) <= len(1) {
                0
            } else {
                1
            }
        }
        g if g.iter().all(|&i| i % 2 == g[0] % 2) => g[0] % 2,
        _ => return Err("gables on two neighbouring edges aren't a roof this layout knows: gable two opposite ends".into()),
    };
    // Frame: `o` the corner end edge `ends` starts at, `v` along that end, `u` along the ridge to the other end, whose far
    // corner (where the edge after it ends) is `o`'s neighbour.
    // The footprint kept is the eaves', `overhang` past the wall line the trusses bear on: in from it that much each way.
    let oh = r.overhang.max(0.0);
    let (o, v_end) = edge(ends);
    let far = edge(ends + 2).1;
    let (u, v) = ((far - o).unit(), (v_end - o).unit());
    let (w, l) = ((v_end - o).length() - 2.0 * oh, (far - o).length() - 2.0 * oh);
    if w < 2.0 * MIN_JACK || l < 2.0 * MIN_JACK {
        return Err(format!("its overhang ({oh:.0} mm) leaves no room for trusses inside its eaves"));
    }
    let o = o + u * oh + v * oh;
    let (hip_a, hip_b) = (!gables.contains(&ends), !gables.contains(&(ends + 2)));
    let s = w / 2.0;
    let start = if hip_a { s } else { 0.0 };
    let end = if hip_b { l - s } else { l };
    if start > end + 1.0 {
        return Err(format!(
            "the roof is shorter along its ridge ({:.0} mm) than its hips need ({:.0} mm): make one end a gable",
            l,
            start + (l - end)
        ));
    }
    let at = |along: f64, across: f64| o + u * along + v * across;
    let mut trusses: Vec<(Kind, f64, [P2; 2])> = Vec::new();
    // Rows across the span.
    let mut rows = vec![start];
    let mut d = start + spacing;
    while d < end - 1.0 {
        rows.push(d);
        d += spacing;
        if rows.len() > MAX_ROWS {
            return Err(format!("that is more than {MAX_ROWS} rows of trusses: space them further apart"));
        }
    }
    if end - start > 1.0 {
        rows.push(end);
    }
    let last = rows.len().saturating_sub(1);
    for (i, &d) in rows.iter().enumerate() {
        let kind = match (i, i == last) {
            (0, _) if hip_a => Kind::Girder,
            (0, _) => Kind::GableEnd,
            (_, true) if hip_b => Kind::Girder,
            (_, true) => Kind::GableEnd,
            _ => Kind::Common,
        };
        trusses.push((kind, w, [at(d, -oh), at(d, w + oh)]));
    }
    // A hip end's set, from the end wall at `wall` inward along `dir` (+1 or -1 along u).
    let mut hip_set = |wall: f64, dir: f64| -> Result<(), String> {
        // End jacks, from the ridge's line out each way.
        let mut k = 0.0;
        loop {
            let mut any = false;
            for x in if k == 0.0 { vec![s] } else { vec![s - k * spacing, s + k * spacing] } {
                let run = x.min(w - x);
                if run >= MIN_JACK {
                    any = true;
                    trusses.push((Kind::Jack, run, [at(wall - dir * oh, x), at(wall + dir * run, x)]));
                }
            }
            if !any && k > 0.0 {
                break;
            }
            k += 1.0;
            if trusses.len() > MAX_ROWS * 4 {
                return Err(format!("that is more than {} trusses: space them further apart", MAX_ROWS * 4));
            }
        }
        // Side jacks, back from the girder.
        let mut back = s - spacing;
        while back >= MIN_JACK {
            let along = wall + dir * back;
            trusses.push((Kind::Jack, back, [at(along, -oh), at(along, back)]));
            trusses.push((Kind::Jack, back, [at(along, w + oh), at(along, w - back)]));
            back -= spacing;
        }
        // Hip jacks, from each corner (over the overhang, along the hip) to where the ridge ends.
        let top = at(wall + dir * s, s);
        for corner in [at(wall, 0.0), at(wall, w)] {
            let out = (corner - top).unit() * (oh * std::f64::consts::SQRT_2);
            trusses.push((Kind::HipJack, s * std::f64::consts::SQRT_2, [corner + out, top]));
        }
        Ok(())
    };
    if hip_a {
        hip_set(0.0, 1.0)?;
    }
    if hip_b {
        hip_set(l, -1.0)?;
    }
    let ridge = [at(start, s), at(end, s)];
    // Marks: by kind, then by length to the sixteenth of an inch, shortest first.
    let key = |run: f64| (run / 25.4 * 16.0).round() as i64;
    let mut groups: Vec<(Kind, i64, f64, usize)> = Vec::new();
    for (kind, run, _) in &trusses {
        match groups.iter_mut().find(|g| g.0 == *kind && g.1 == key(*run)) {
            Some(g) => g.3 += 1,
            None => groups.push((*kind, key(*run), *run, 1)),
        }
    }
    groups.sort_by(|a, b| a.0.cmp(&b.0).then(a.1.cmp(&b.1)));
    let mut marks: Vec<Mark> = Vec::new();
    for (kind, _, run, count) in &groups {
        let n = marks.iter().filter(|m| m.kind == *kind).count() + 1;
        marks.push(Mark { mark: format!("{}{n}", kind.prefix()), kind: *kind, count: *count, length: (*run * 10.0).round() / 10.0 });
    }
    let placed = trusses
        .into_iter()
        .map(|(kind, run, line)| {
            let mark = groups
                .iter()
                .position(|g| g.0 == kind && g.1 == key(run))
                .and_then(|i| marks.get(i))
                .map_or_else(String::new, |m| m.mark.clone());
            Placed { mark, kind, line }
        })
        .collect();
    let pitch = (slope.to_radians().tan() * 12.0 * 100.0).round() / 100.0;
    Ok(Layout { span: w, length: l, slope, pitch, overhang: oh, spacing, ridge, marks, trusses: placed })
}

/// The roof's one pitch, degrees: its `slope`, every edge's in `slopes` the same.
fn pitch_of(r: &Roof) -> Result<f64, String> {
    let mut slope = r.slope;
    for (i, &x) in r.slopes.iter().enumerate() {
        if x != 0.0 && (x - slope).abs() > 0.01 {
            if r.slopes.iter().take(i).all(|&y| y == 0.0) && r.slope == 0.0 {
                slope = x;
            } else {
                return Err("its edges slope differently: these trusses take one pitch all round".into());
            }
        }
    }
    if !(slope.is_finite() && slope > 1.0 && slope < 75.0) {
        return Err(format!("a flat roof (slope {slope}°) takes flat trusses, which this layout doesn't lay: slope it"));
    }
    Ok(slope)
}

/// The footprint's four corners as it gives them, if it is a rectangle (its corners square within a tenth of a degree).
fn rectangle(points: &[P2]) -> Option<[P2; 4]> {
    let [a, b, c, d] = points else { return None };
    let q = [*a, *b, *c, *d];
    for i in 0..4 {
        let (p, n, nn) = (q[i], q[(i + 1) % 4], q[(i + 2) % 4]);
        let (e1, e2) = (n - p, nn - n);
        if e1.length() < 1.0 || e2.length() < 1.0 || e1.unit().dot(e2.unit()).abs() > 0.002 {
            return None;
        }
    }
    Some(q)
}
