//! A newer search of Backlinks or a newer link check stops the one before (ISC-1828).

use super::testkit::*;
use crate::documents::AppState;
use crate::links::health::check_workspace;
use crate::links::listed::Reading;
use crate::links::references::{find_for, find_until};
use std::sync::atomic::{AtomicUsize, Ordering};

#[test]
fn a_newer_one_stops_the_older_one_of_its_kind() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let note = put(&root, "a.md", "[a](a.md)\n");
    let state = AppState::new(ignore_case());
    state.index().headings().by_hand();
    state.access().grant_root(&root).expect("granted");
    let links = |search| find_for(&state, &note, &[], search, |_| {}).expect("searched");
    let check = |number| {
        let stop = || state.link_checks().is_past(number);
        check_workspace(&state, &[], stop, |_| {}).expect("checked")
    };

    state.backlinks().ask(7);
    assert!(links(7).is_some());
    assert!(check(1).is_some(), "the link checks count for themselves");
    // The older one arrives after the newer one.
    state.backlinks().ask(6);
    assert!(links(6).is_none());
    assert!(links(7).is_some());

    state.link_checks().ask(9);
    assert!(check(8).is_none());
    assert!(check(9).is_some());
    assert!(links(7).is_some());
}

#[test]
fn a_search_stops_wherever_it_is() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let note = put(&root, "a.md", "# A\n");
    for at in 0..20 {
        put(&root, &format!("n{at}.md"), "[a](a.md)\n");
    }
    let roots = [root.clone()];
    let run = |after: usize| {
        let asked = AtomicUsize::new(0);
        let stop = || asked.fetch_add(1, Ordering::Relaxed) >= after;
        let found =
            find_until(&roots, None, &note, ignore_case(), &[], stop, |_| {}).expect("searched");
        (found.is_some(), asked.load(Ordering::Relaxed))
    };
    let (ended, asks) = run(usize::MAX);
    assert!(ended && asks > 40, "asked {asks} times");
    for after in 0..asks {
        let (ended, asked) = run(after);
        assert!(!ended, "stopped at {after}");
        assert!(asked <= after + 3, "went on for {asked} after {after}");
    }
}

#[test]
fn both_say_how_far_they_are_before_each_file() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let note = put(&root, "a.md", "[a](a.md)\n");
    put(&root, "b.md", "[a](a.md)\n");
    put(&root, "c.md", "# C\n");
    let state = AppState::new(ignore_case());
    state.index().headings().by_hand();
    state.access().grant_root(&root).expect("granted");
    let each: Vec<Reading> = (0..3).map(|read| Reading { read, files: 3 }).collect();

    let mut told = Vec::new();
    find_for(&state, &note, &[], 0, |reading| told.push(reading)).expect("searched");
    assert_eq!(told, each);
    told.clear();
    check_workspace(&state, &[], || false, |reading| told.push(reading)).expect("checked");
    assert_eq!(told, each);
}
