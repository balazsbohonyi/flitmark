//! A newer search stops the one before (ISC-1813).

use super::testkit::*;
use std::sync::atomic::{AtomicUsize, Ordering};

#[test]
fn a_search_ends_when_another_begins() {
    let _list = list_stays();
    let (_dir, root) = folder();
    put(&root, "a.md", "# A\n");
    let index = index();
    index.add_root_now(&root);
    index.headings().settle();
    let older = index.headings().begin_search();
    let newer = index.headings().begin_search();
    assert!(index.headings().search(older, "a", 50).is_none());
    assert_eq!(
        index.headings().search(newer, "a", 50).map(|a| a.total),
        Some(1)
    );
}

#[test]
fn a_search_that_is_running_stops_between_files() {
    let heads = super::Heads::of("# A\n").0;
    let asked = AtomicUsize::new(0);
    let read = AtomicUsize::new(0);
    let ranked = super::rank::rank(
        10_000,
        |_| {
            read.fetch_add(1, Ordering::Relaxed);
            ("a.md", &heads)
        },
        10_000,
        &['a'],
        50,
        &|| asked.fetch_add(1, Ordering::Relaxed) >= 3,
    );
    assert!(ranked.is_none());
    assert!(read.load(Ordering::Relaxed) < 1_000);
}
