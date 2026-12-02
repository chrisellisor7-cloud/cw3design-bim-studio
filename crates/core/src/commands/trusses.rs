//! `truss_layout`: a planning layout of pre-engineered trusses for a roof ([`crate::trusses`]), drawn in a plan as a truss
//! maker's layout sheet shows one: a line for each truss, its mark on it, and a list of the marks beside the roof.

use serde_json::{Value, json};

use super::{R, absent, bad, detail_line, element_id, flag_or, num, only, text_note};
use crate::engine::Session;
use crate::geom::P2;
use crate::model::Element;
use crate::trusses::{self, Kind};

/// 24 inches, the spacing trusses are made for unless told.
pub const SPACING: f64 = 609.6;

pub(super) fn truss_layout(s: &mut Session, p: &Value) -> R {
    let c = "truss_layout";
    only(c, p, &["roof", "spacing", "view", "draw"])?;
    let m = &s.model;
    let id = element_id(c, m, p.get("roof").unwrap_or(&Value::Null))?;
    let Some(Element::Roof(r)) = m.elements.get(id) else {
        return Err(bad(c, format!("element {id} isn't a roof")));
    };
    let spacing = num(c, p, "spacing")?.unwrap_or(SPACING);
    let l = trusses::layout(r, spacing).map_err(|e| bad(c, format!("roof {id}: {e}")))?;
    let level = r.level;
    let units = m.units;
    // Roofs whose footprints run into this one's: valley framing there is the truss maker's.
    let mut warnings = Vec::new();
    for (&other, e) in &m.elements {
        if let Element::Roof(o) = e
            && other != id
            && o.level == r.level
            && overlaps(&r.boundary, &o.boundary)
        {
            warnings.push(format!(
                "roof {other} overlaps this one: where they meet, valley trusses or overframing are the truss maker's, \
                 and this layout still fills the whole of this roof there"
            ));
        }
    }
    let marks: Vec<Value> = l
        .marks
        .iter()
        .map(|k| json!({"mark": k.mark, "kind": k.kind.name(), "count": k.count, "length": k.length, "shown": units.length(k.length)}))
        .collect();
    let placed: Vec<Value> = l.trusses.iter().map(|t| json!({"mark": t.mark, "kind": t.kind.name(), "line": t.line})).collect();
    let pitch = format!("{}/12", (l.pitch * 4.0).round() / 4.0);
    let mut out = json!({
        "roof": id,
        "span": l.span,
        "length": l.length,
        "slope": l.slope,
        "pitch": pitch,
        "overhang": l.overhang,
        "spacing": l.spacing,
        "ridge": l.ridge,
        "count": l.trusses.len(),
        "marks": marks,
        "trusses": placed,
        "planning_only": "a layout to price and draw from: the truss maker's engineer designs the trusses",
    });
    if !warnings.is_empty() {
        out["warnings"] = json!(warnings);
    }
    if !flag_or(c, p, "draw", true)? {
        return Ok(out);
    }
    // In the view asked for, else the plan of the roof's level.
    let place = |q: &mut serde_json::Map<String, Value>| match p.get("view") {
        v if absent(v) => {
            q.insert("view".into(), json!(level));
        }
        Some(v) => {
            q.insert("view".into(), v.clone());
        }
        None => {}
    };
    let mut lines = Vec::new();
    let mut notes = Vec::new();
    for t in &l.trusses {
        let mut q = serde_json::Map::new();
        place(&mut q);
        q.insert("start".into(), json!(t.line[0]));
        q.insert("end".into(), json!(t.line[1]));
        lines.push(detail_line(s, &Value::Object(q))?["id"].clone());
        // Its mark at its middle, turned along it, reading from below or the right.
        let (a, b) = (t.line[0], t.line[1]);
        let mut angle = (b.1 - a.1).atan2(b.0 - a.0).to_degrees();
        if angle > 90.0 {
            angle -= 180.0;
        } else if angle <= -90.0 {
            angle += 180.0;
        }
        let mid = P2((a.0 + b.0) / 2.0, (a.1 + b.1) / 2.0);
        let mut q = serde_json::Map::new();
        place(&mut q);
        q.insert("text".into(), json!(t.mark));
        q.insert("at".into(), json!(mid));
        q.insert("angle".into(), json!((angle * 100.0).round() / 100.0));
        notes.push(text_note(s, &Value::Object(q))?["id"].clone());
    }
    // The list of marks, under the roof's lowest corner.
    let corner = r_corner(&l);
    let mut list = vec![format!("TRUSS LAYOUT (planning only)  {pitch}  @ {} o.c.", units.length(l.spacing))];
    for k in &l.marks {
        let what = match k.kind {
            Kind::Common => "common",
            Kind::Girder => "hip girder",
            Kind::GableEnd => "gable end",
            Kind::Jack => "jack",
            Kind::HipJack => "hip jack",
        };
        list.push(format!("{}  {what}  x{}  {}", k.mark, k.count, units.length(k.length)));
    }
    let mut q = serde_json::Map::new();
    place(&mut q);
    q.insert("text".into(), json!(list.join("\n")));
    q.insert("at".into(), json!(corner));
    notes.push(text_note(s, &Value::Object(q))?["id"].clone());
    out["drawn"] = json!({"lines": lines, "notes": notes});
    Ok(out)
}

/// Where the list of marks goes: a little below and left of the layout's lowest, leftmost point.
fn r_corner(l: &trusses::Layout) -> P2 {
    let pts = l.trusses.iter().flat_map(|t| t.line);
    let (x, y) = pts.fold((f64::INFINITY, f64::INFINITY), |(x, y), q| (x.min(q.0), y.min(q.1)));
    if x.is_finite() && y.is_finite() { P2(x, y - 600.0) } else { P2(0.0, 0.0) }
}

/// Whether two footprints' boxes overlap by more than a millimetre each way.
fn overlaps(a: &[P2], b: &[P2]) -> bool {
    let bx = |q: &[P2]| {
        q.iter().fold((f64::INFINITY, f64::INFINITY, f64::NEG_INFINITY, f64::NEG_INFINITY), |(x0, y0, x1, y1), p| {
            (x0.min(p.0), y0.min(p.1), x1.max(p.0), y1.max(p.1))
        })
    };
    let (a, b) = (bx(a), bx(b));
    a.0 < b.2 - 1.0 && b.0 < a.2 - 1.0 && a.1 < b.3 - 1.0 && b.1 < a.3 - 1.0
}
