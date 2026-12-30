//! Check Workspace Links on the stored headings and links (ISC-1815, ISC-1823, ISC-1827).

use super::testkit::*;
use crate::documents::AppState;
use crate::links::flow::Buffer;
use crate::links::health::{WorkspaceLinkHealth, check_workspace};
use crate::links::walk::counting_reads;
use std::path::Path;

fn check(state: &AppState, buffers: &[Buffer]) -> WorkspaceLinkHealth {
    let checked = check_workspace(state, buffers, || false, |_| {}).expect("checked");
    checked.expect("nothing stops it")
}

/// The report with an index that holds nothing, so every heading comes from the text read.
fn without_index(root: &Path) -> WorkspaceLinkHealth {
    let state = AppState::new(ignore_case());
    state.index().headings().by_hand();
    state.access().grant_root(root).expect("granted");
    check(&state, &[])
}

#[test]
fn the_report_is_the_same_whatever_the_index_holds() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let links = "[1](b.md#one) [2](b.md#two) [3](b.md) [4](gone.md) [5](#a) [6](#x) [7](b.md#L3)";
    put(&root, "a.md", &format!("# A\n\n{links}\n"));
    let b = put(&root, "b.md", "# One\n");
    let state = AppState::new(ignore_case());
    state.index().headings().by_hand();
    state.access().grant_root(&root).expect("granted");
    state.index().add_root_now(&root);
    let headings = state.index().headings();

    // Nothing was read yet: that is not knowing, and no heading is reported missing for it.
    let expected = without_index(&root);
    assert_eq!(expected.broken.len(), 3);
    assert_eq!(check(&state, &[]), expected);
    headings.settle();
    assert_eq!(check(&state, &[]), expected);
    assert_eq!(headings.waiting(), 0, "confirmed files are not asked for");

    // The file changed and nobody said so. What is held does not match it any more.
    std::fs::write(&b, "# Two and more\n\n# Two\n").expect("written");
    let expected = without_index(&root);
    assert_eq!(check(&state, &[]), expected);
    assert_eq!(headings.waiting(), 1, "the file is read again");
    headings.settle();
    assert_eq!(headings.all(), on_disk(std::slice::from_ref(&root)));
    assert_eq!(check(&state, &[]), expected);

    // It was reported as changed with the same size and time, and is not read again yet.
    put_unnoticed(&b, "# One and more\n\n# One\n");
    state.index().report(&[(&b, false)], 1);
    assert_eq!(check(&state, &[]), without_index(&root));
    headings.settle();

    // Held short.
    headings.limit_total(2);
    put(&root, "b.md", "# X\n\n# Y\n\n# One\n\n# Two\n");
    state.index().changed(&b);
    headings.settle();
    assert!(headings.ask("").truncated);
    assert_eq!(check(&state, &[]), without_index(&root));

    // Unsaved text of an open document stands in for the file.
    let id = {
        let resolved = state.access().grant_file(&b).expect("granted");
        state.documents().register(&resolved, None, 0)
    };
    let text = "# Three\n".to_owned();
    let report = check(&state, &[Buffer { id, text }]);
    assert_eq!(report.broken.len(), 4, "neither heading is there");
}

/// The report, and how many files were read for it.
fn counted(state: &AppState) -> (usize, WorkspaceLinkHealth) {
    counting_reads(|| check(state, &[]))
}

#[test]
fn a_repeated_check_reads_only_what_changed() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let a = put(
        &root,
        "a.md",
        "# A\n\n[b](sub/b.md#b) [gone](gone.md) [no](#no)\n",
    );
    put(&root, "sub/b.md", "# B\n\n![p](p.png) [a](../a.md#none)\n");
    std::fs::write(root.join("bin.md"), b"\0[x](gone.md)\n").expect("written");
    std::fs::write(root.join("latin.md"), b"\xE9 [x](gone.md)\n").expect("written");
    let long = "x".repeat(crate::fs::kind::SNIFF);
    put(&root, "nul.md", &format!("[x](gone.md)\n{long}\0"));
    let state = AppState::new(ignore_case());
    state.index().headings().by_hand();
    state.access().grant_root(&root).expect("granted");
    state.index().add_root_now(&root);
    let expected = without_index(&root);
    assert_eq!((expected.scanned_files, expected.broken.len()), (4, 6));
    assert_eq!(counted(&state), (5, expected.clone()));
    state.index().headings().settle();
    assert_eq!(counted(&state), (0, expected));

    std::fs::write(&a, "# A\n\n## None\n").expect("written");
    let expected = without_index(&root);
    assert_eq!(counted(&state), (1, expected.clone()));
    assert_eq!(counted(&state), (1, expected.clone()));
    state.index().headings().settle();
    assert_eq!(counted(&state), (0, expected));
}

#[test]
fn after_a_launch_the_check_reads_nothing() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    put(&root, "a.md", "# A\n\n[b](b.md#b) [gone](gone.md)\n");
    put(&root, "b.md", "# B\n\n[a](a.md#none)\n");
    let first = index_in(data.path());
    first.add_root_now(&root);
    first.headings().settle();
    first.headings().flush();

    let state = AppState::new(ignore_case());
    state.index().headings().by_hand();
    state
        .index()
        .headings()
        .set_dir(data.path().join("headings"));
    state.access().grant_root(&root).expect("granted");
    state.index().register_only(&root);
    state.index().headings().load_saved();
    assert_eq!(counted(&state), (0, without_index(&root)));
}
