//! Backlinks on the stored links (ISC-1822, ISC-1824, ISC-1827): the answer of a full read, from the
//! files that link to the note and no others.

use super::testkit::*;
use crate::fs::kind::SNIFF;
use crate::links::references::{Found, MAX_REFERENCES, find};
use crate::links::walk::counting_reads;
use crate::workspace::index::WorkspaceIndex;
use std::fs;
use std::path::{Path, PathBuf};

fn search(index: Option<&WorkspaceIndex>, root: &Path, target: &Path) -> (usize, Found) {
    let roots = [root.to_path_buf()];
    counting_reads(|| find(&roots, index, target, ignore_case(), &[]).expect("searched"))
}

/// Every kind of file a search treats in a way of its own. Returns the note that is linked to.
fn workspace(root: &Path) -> PathBuf {
    let target = put(root, "docs/t.md", "# T\n");
    put(root, "a.md", "é [t](docs/t.md) and [t](docs/T.md#x)\n");
    put(root, "docs/b.md", "[up](../docs/./t.md)\n[no](u.md)\n");
    put(root, "docs/odd.md", "[t](t.md/x/..) [t](t.md/)\n");
    put(root, "none.md", "[no](docs/u.md) [no](t.md)\n");
    let write = |rel: &str, bytes: &[u8]| fs::write(root.join(rel), bytes).expect("written");
    let utf16: Vec<u8> = "\u{FEFF}[t](docs/t.md)\n"
        .encode_utf16()
        .flat_map(u16::to_le_bytes)
        .collect();
    write("utf16.md", &utf16);
    write("latin.md", b"caf\xE9 [t](docs/t.md)\n");
    write(
        "latin-nul.md",
        &[
            b"caf\xE9 [t](docs/t.md)\n".to_vec(),
            vec![b'x'; SNIFF],
            vec![0],
        ]
        .concat(),
    );
    write(
        "nul.md",
        &[b"[t](docs/t.md)\n".to_vec(), vec![b'x'; SNIFF], vec![0]].concat(),
    );
    write("bin.md", b"\0[t](docs/t.md)\n");
    target
}

#[test]
fn only_the_files_that_link_to_the_note_are_read() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let target = workspace(&root);
    let index = index();
    index.add_root_now(&root);
    let (all, full) = search(None, &root, &target);
    assert_eq!(all, 10);
    assert_eq!((full.files, full.skipped.len()), (4, 1), "{full:?}");
    // Nothing is held yet, so everything is read.
    assert_eq!(search(Some(&index), &root, &target), (all, full));

    index.headings().settle();
    let (reads, found) = search(Some(&index), &root, &target);
    assert_eq!(found, search(None, &root, &target).1);
    assert_eq!(reads, 4, "a, docs/b, docs/odd and utf16");

    // A change nobody told of: that file is read, now and once more by the index.
    put(&root, "none.md", "[yes](docs/t.md)\n");
    for _ in 0..3 {
        let (reads, found) = search(Some(&index), &root, &target);
        assert_eq!((reads, found.files), (5, 5));
        assert_eq!(index.headings().waiting(), 1);
    }
    put(&root, "none.md", "[no](docs/u.md) not any more\n");
    index.headings().settle();
    let (reads, found) = search(Some(&index), &root, &target);
    assert_eq!((reads, found.files), (4, 4));
    assert_eq!(index.headings().waiting(), 0);
}

#[test]
fn a_change_that_was_reported_is_seen_before_it_is_read() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let target = put(&root, "t.md", "# T\n");
    let other = put(&root, "a.md", "[t](u.md)\n");
    let data = tempfile::tempdir().expect("a temp dir");
    let first = index_in(data.path());
    first.add_root_now(&root);
    first.headings().settle();
    assert_eq!(search(Some(&first), &root, &target).1.files, 0);
    first.headings().flush();
    // The same size, time and headings: only the event tells, and only the links differ.
    put_unnoticed(&other, "[t](t.md)\n");
    first.report(&[(&other, false)], 1);
    assert_eq!(search(Some(&first), &root, &target).1.files, 1);
    first.headings().settle();
    assert_eq!(search(Some(&first), &root, &target).1.files, 1);
    first.headings().flush();

    let second = index_in(data.path());
    second.register_only(&root);
    second.headings().load_saved();
    assert_eq!(search(Some(&second), &root, &target).1.files, 1, "saved");
}

#[test]
fn after_a_launch_the_saved_links_are_used() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let target = workspace(&root);
    let data = tempfile::tempdir().expect("a temp dir");
    let first = index_in(data.path());
    first.add_root_now(&root);
    first.headings().settle();
    first.headings().flush();

    let second = index_in(data.path());
    second.register_only(&root);
    second.headings().load_saved();
    let (reads, found) = search(Some(&second), &root, &target);
    assert_eq!((reads, found), (4, search(None, &root, &target).1));
}

#[test]
fn a_long_list_is_cut_at_the_same_place() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let target = put(&root, "t.md", "# T\n");
    for name in ["a.md", "b.md", "c.md"] {
        put(&root, name, &"[t](t.md)\n".repeat(MAX_REFERENCES / 2 + 1));
    }
    let index = index();
    index.add_root_now(&root);
    let before = search(Some(&index), &root, &target).1;
    index.headings().settle();
    let after = search(Some(&index), &root, &target).1;
    assert!(before.truncated);
    assert_eq!(after, before);
}
