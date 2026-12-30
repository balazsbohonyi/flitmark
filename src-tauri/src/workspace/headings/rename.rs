//! The link count of a heading rename on the stored links (ISC-1826).

use super::testkit::*;
use crate::documents::AppState;
use crate::links::heading_rename::{apply_for, plan_for};
use crate::links::walk::counting_reads;
use std::fs;

#[test]
fn the_count_reads_no_file_and_the_rename_reads_them_all() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let doc = put(
        &root,
        "docs/a.md",
        "# A\n\n## Old name\n\n[here](#old-name)\n",
    );
    let far = put(
        &root,
        "b.md",
        "[x](docs/a.md#old-name) [y](docs/a.md#a) [z](docs/a.md)\n",
    );
    put(
        &root,
        "docs/c.md",
        "[x](a.md#Old-Name) [y](c.md#old-name)\n[z](a.md#old-name)\n",
    );
    fs::write(root.join("latin.md"), b"\xE9 [x](docs/a.md#old-name)\n").expect("written");
    let state = AppState::new(ignore_case());
    state.index().headings().by_hand();
    state.access().grant_root(&root).expect("granted");
    let resolved = state.access().grant_file(&doc).expect("granted");
    let id = state.documents().register(&resolved, None, 0);
    state.index().add_root_now(&root);

    let (_, before) = counting_reads(|| plan_for(&state, id, 3, &[]).expect("planned"));
    assert_eq!(
        (
            before.same_file_links,
            before.other_file_links,
            before.other_files
        ),
        (1, 3, 2)
    );
    state.index().headings().settle();
    let (reads, plan) = counting_reads(|| plan_for(&state, id, 3, &[]).expect("planned"));
    assert_eq!((reads, plan), (0, before));

    // What the index holds of this file is wrong by now, and nothing says so.
    put_unnoticed(
        &far,
        "[x](docs/a.md#a) [y](docs/a.md#old-name) [z](docs/a.md)\n",
    );
    let after = "# A\n\n## New name\n\n[here](#old-name)\n";
    apply_for(&state, id, 3, after, &[]).expect("renamed");
    assert_eq!(
        fs::read_to_string(&far).expect("readable"),
        "[x](docs/a.md#a) [y](docs/a.md#new-name) [z](docs/a.md)\n"
    );
}
