//! The truss layout (`trusses.rs`, `truss_layout`): a hip roof's commons, girders and hip sets, a gable roof's, the roofs it
//! refuses, and the layout drawn in the roof's plan.

use serde_json::{Value, json};

use crate::engine::Session;

fn run(s: &mut Session, id: &str, p: Value) -> Value {
    s.execute(id, &p).unwrap_or_else(|e| panic!("{id} {p}: {e}"))
}

/// A 12 m by 8 m box of walls with a roof over it, at 26.565° (6/12), 600 past the wall line, `more` its other keys.
fn boxed(more: Value) -> (Session, u64) {
    let mut s = Session::new();
    run(&mut s, "wall", json!({"points": [[0,0],[12000,0],[12000,8000],[0,8000]], "closed": true}));
    let mut p = json!({"boundary": [[0,0],[12000,0],[12000,8000],[0,8000]], "slope": 26.565, "overhang": 600});
    for (k, v) in more.as_object().cloned().unwrap_or_default() {
        p[k] = v;
    }
    let id = run(&mut s, "roof", p)["id"].as_u64().unwrap();
    (s, id)
}

fn mark<'a>(r: &'a Value, m: &str) -> &'a Value {
    r["marks"].as_array().unwrap().iter().find(|k| k["mark"] == m).unwrap_or_else(|| panic!("no {m} in {}", r["marks"]))
}

fn close(a: &Value, b: f64) {
    assert!((a.as_f64().unwrap() - b).abs() < 0.1, "{a} isn't {b}");
}

#[test]
fn a_hip_roof_has_commons_between_its_girders_and_a_hip_set_at_each_end() {
    let (mut s, roof) = boxed(json!({}));
    let r = run(&mut s, "truss_layout", json!({"roof": roof, "spacing": 610, "draw": false}));
    close(&r["span"], 8000.0);
    close(&r["length"], 12000.0);
    assert_eq!(r["pitch"], json!("6/12"));
    // The ridge runs the long way, half the span in from each hip end.
    let mut ridge: Vec<(i64, i64)> =
        r["ridge"].as_array().unwrap().iter().map(|q| (q[0].as_f64().unwrap() as i64, q[1].as_f64().unwrap() as i64)).collect();
    ridge.sort();
    assert_eq!(ridge, [(4000, 4000), (8000, 4000)]);
    // Girders where the ridge ends; commons 610 apart from the first, 4610 to 7660.
    let g = mark(&r, "G1");
    assert_eq!((g["kind"].clone(), g["count"].clone()), (json!("girder"), json!(2)));
    close(&g["length"], 8000.0);
    let t = mark(&r, "T1");
    assert_eq!((t["kind"].clone(), t["count"].clone()), (json!("common"), json!(6)));
    // Jacks: end jacks out from the ridge's line and side jacks back from the girder, 340 to 3390 by 610, plus the
    // middle end jack running to the girder (4000): seven lengths, the shortest J1.
    let jacks: Vec<f64> = (1..=7).map(|i| mark(&r, &format!("J{i}"))["length"].as_f64().unwrap()).collect();
    assert_eq!(jacks, [340.0, 950.0, 1560.0, 2170.0, 2780.0, 3390.0, 4000.0]);
    // Each length but the longest: 2 end jacks and 2 side jacks at each of the 2 ends.
    assert_eq!(mark(&r, "J1")["count"], json!(8));
    assert_eq!(mark(&r, "J7")["count"], json!(2));
    let hj = mark(&r, "HJ1");
    assert_eq!(hj["count"], json!(4));
    close(&hj["length"], 4000.0 * 2f64.sqrt());
    let n: u64 = r["marks"].as_array().unwrap().iter().map(|k| k["count"].as_u64().unwrap()).sum();
    assert_eq!(r["count"].as_u64(), Some(n));
    // The girders' and commons' plan lines run across the span over both overhangs, 610 apart from one girder, the gap at
    // the other what is left.
    let mut xs = Vec::new();
    for t in r["trusses"].as_array().unwrap().iter().filter(|t| t["mark"] == "T1" || t["mark"] == "G1") {
        let l = &t["line"];
        let (x0, x1) = (l[0][0].as_f64().unwrap(), l[1][0].as_f64().unwrap());
        let mut ys = [l[0][1].as_f64().unwrap(), l[1][1].as_f64().unwrap()];
        ys.sort_by(f64::total_cmp);
        assert!((x0 - x1).abs() < 1e-6 && (ys[0] + 600.0).abs() < 1e-6 && (ys[1] - 8600.0).abs() < 1e-6, "{l}");
        xs.push(x0);
    }
    xs.sort_by(f64::total_cmp);
    let gaps: Vec<i64> = xs.windows(2).map(|w| (w[1] - w[0]).round() as i64).collect();
    assert!((xs[0] - 4000.0).abs() < 1e-6 && (xs[7] - 8000.0).abs() < 1e-6, "{xs:?}");
    assert!(gaps == [610, 610, 610, 610, 610, 610, 340] || gaps == [340, 610, 610, 610, 610, 610, 610], "{gaps:?}");
    // Nothing was drawn.
    assert!(r.get("drawn").is_none());
}

#[test]
fn a_gable_roof_is_commons_end_to_end_with_a_gable_end_truss_on_each_end_wall() {
    let (mut s, roof) = boxed(json!({"gable": true}));
    let r = run(&mut s, "truss_layout", json!({"roof": roof, "spacing": 610, "draw": false}));
    let ge = mark(&r, "GE1");
    assert_eq!(ge["count"], json!(2));
    // 610 to 11590 between them.
    assert_eq!(mark(&r, "T1")["count"], json!(19));
    assert!(r["marks"].as_array().unwrap().iter().all(|k| k["kind"] != "jack" && k["kind"] != "girder"), "{}", r["marks"]);
    // One hip, one gable: the hip set at one end only.
    let (mut s, roof) = boxed(json!({"gables": [1]}));
    let r = run(&mut s, "truss_layout", json!({"roof": roof, "draw": false}));
    assert_eq!((mark(&r, "GE1")["count"].clone(), mark(&r, "G1")["count"].clone()), (json!(1), json!(1)));
    assert_eq!(mark(&r, "HJ1")["count"], json!(2));
    // 24" unless told.
    close(&r["spacing"], 609.6);
}

#[test]
fn a_roof_it_cannot_lay_out_says_what_to_do_instead() {
    let mut s = Session::new();
    let ell = json!([[0, 0], [9000, 0], [9000, 4000], [4000, 4000], [4000, 9000], [0, 9000]]);
    let roof = run(&mut s, "roof", json!({"boundary": ell, "slope": 30}))["id"].clone();
    let e = s.execute("truss_layout", &json!({"roof": roof})).unwrap_err();
    assert!(e.contains("rectangle") && e.contains("wing"), "{e}");
    let (mut s, roof) = boxed(json!({"slope": 0}));
    let e = s.execute("truss_layout", &json!({"roof": roof})).unwrap_err();
    assert!(e.contains("flat"), "{e}");
    let (mut s, roof) = boxed(json!({}));
    let e = s.execute("truss_layout", &json!({"roof": roof, "spacing": 50})).unwrap_err();
    assert!(e.contains("spacing"), "{e}");
    let wall = run(&mut s, "elements", json!({"category": "walls"}))["elements"][0]["id"].clone();
    let e = s.execute("truss_layout", &json!({"roof": wall})).unwrap_err();
    assert!(e.contains("isn't a roof"), "{e}");
    let e = s.execute("truss_layout", &json!({"roof": roof, "colour": "red"})).unwrap_err();
    assert!(e.contains("colour"), "{e}");
}

#[test]
fn the_layout_is_drawn_in_the_plan_of_the_roofs_level_with_each_trusss_mark_and_a_list_of_marks() {
    let (mut s, roof) = boxed(json!({}));
    let lines = |s: &mut Session| run(s, "elements", json!({"category": "lines"}))["count"].as_u64().unwrap();
    let before = lines(&mut s);
    let r = run(&mut s, "truss_layout", json!({"roof": roof}));
    let count = r["count"].as_u64().unwrap();
    assert_eq!(lines(&mut s) - before, count);
    assert_eq!(r["drawn"]["lines"].as_array().unwrap().len() as u64, count);
    // A mark on each, and the list.
    let notes = r["drawn"]["notes"].as_array().unwrap();
    assert_eq!(notes.len() as u64, count + 1);
    let list = run(&mut s, "elements", json!({"category": "text"}));
    let texts: Vec<String> = list["elements"].as_array().unwrap().iter().filter_map(|e| e["text"].as_str().map(String::from)).collect();
    let legend = texts.iter().find(|t| t.starts_with("TRUSS LAYOUT")).unwrap_or_else(|| panic!("{texts:?}"));
    assert!(legend.contains("6/12") && legend.contains("T1  common  x6") && legend.contains("G1  hip girder  x2"), "{legend}");
    // One undo takes the whole layout away.
    run(&mut s, "undo", json!({}));
    assert_eq!(lines(&mut s), before);
}

#[test]
fn overlapping_roofs_are_named_for_the_truss_makers_valley_framing() {
    let (mut s, roof) = boxed(json!({}));
    let wing = json!([[8000, 4000], [14000, 4000], [14000, 14000], [8000, 14000]]);
    let other = run(&mut s, "roof", json!({"boundary": wing, "slope": 26.565}))["id"].clone();
    let r = run(&mut s, "truss_layout", json!({"roof": roof, "draw": false}));
    let w = r["warnings"].as_array().unwrap();
    assert!(w.len() == 1 && w[0].as_str().unwrap().contains(&format!("roof {other}")), "{w:?}");
}
