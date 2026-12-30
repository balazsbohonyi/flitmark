//! The limits, and what a search says past them (ISC-1811).

use super::testkit::*;
use super::{MAX_TOTAL, Stamp};
use crate::outline::MAX_HEADINGS;

#[test]
fn past_the_total_the_rest_is_left_out_until_there_is_room() {
    let _list = list_stays();
    assert_eq!(MAX_TOTAL, 500_000);
    let (_dir, base) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    let (one, two) = (base.join("one"), base.join("two"));
    put(&one, "a.md", "# A\n# A\n# A\n");
    put(&two, "b.md", "# B\n# B\n# B\n");
    let index = index_in(data.path());
    index.headings().limit_total(4);
    index.add_root_now(&one);
    index.headings().settle();
    assert!(!index.headings().ask("").truncated);
    index.add_root_now(&two);
    index.headings().settle();
    let answer = index.headings().ask("");
    assert_eq!(
        (answer.total, answer.truncated, answer.reading),
        (4, true, false)
    );

    // A file held short is not read again by every scan, and is saved as what it is.
    index.reconcile_now(&two);
    assert_eq!(index.headings().waiting(), 0);
    index.headings().flush();
    let next = index_in(data.path());
    next.register_only(&two);
    next.headings().load_saved();
    assert!(next.headings().ask("").truncated);

    index.remove_root(&one);
    index.headings().settle();
    let answer = index.headings().ask("");
    assert_eq!((answer.total, answer.truncated), (3, false));
}

#[test]
fn a_file_with_too_many_headings_or_too_large_is_cut_and_not_read_again() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let many = put(&root, "many.md", &"# H\n".repeat(MAX_HEADINGS + 1));
    let large = root.join("large.md");
    let file = std::fs::File::create(&large).expect("made");
    file.set_len(crate::fs::MAX_TEXT_BYTES + 1).expect("sized");
    drop(file);
    let index = index();
    index.add_root_now(&root);
    index.headings().settle();
    let answer = index.headings().ask("");
    assert_eq!((answer.total, answer.files_read), (MAX_HEADINGS, 2));
    assert!(answer.truncated && !answer.reading);
    index.reconcile_now(&root);
    assert_eq!(index.headings().waiting(), 0);
    // Neither is all there is, so the link check does not take it for that.
    for path in [many, large] {
        let stamp = Stamp::of(&std::fs::metadata(&path).expect("there"));
        assert!(index.headings().confirmed(&path, stamp).is_none());
    }
}

#[test]
fn a_file_in_an_encoding_flitmark_only_reads_is_searched_and_a_binary_one_is_not() {
    let _list = list_stays();
    let (_dir, root) = folder();
    std::fs::write(root.join("latin.md"), b"# Caf\xE9 list\n\n\x81\x8D\n").expect("written");
    std::fs::write(root.join("bin.md"), b"# Bin\n\0\x01").expect("written");
    let index = index();
    index.add_root_now(&root);
    index.headings().settle();
    let answer = index.headings().ask("list");
    assert_eq!((answer.total, answer.reading), (1, false));
    assert_eq!(index.headings().ask("bin").total, 0);
}
