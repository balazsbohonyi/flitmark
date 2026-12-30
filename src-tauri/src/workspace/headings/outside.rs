//! Changes other programs make, as the watcher reports them (ISC-1806).

use super::testkit::*;

#[test]
fn a_reported_file_is_read_again_even_with_the_same_size_and_time() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let a = put(&root, "a.md", "# One\n");
    let index = index();
    index.add_root_now(&root);
    index.headings().settle();

    // Nothing but the event can tell. A scan alone goes by size and time and reads nothing.
    put_unnoticed(&a, "# Two\n");
    index.reconcile_now(&root);
    assert_eq!(index.headings().waiting(), 0);
    index.report(&[(&a, false)], 1);
    index.headings().settle();
    assert_eq!(index.headings().all(), ["a.md:1:1:Two:two"]);
}

#[test]
fn a_burst_and_a_changed_folder_do_not_hide_a_reported_file() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let a = put(&root, "sub/a.md", "# One\n");
    let index = index();
    index.add_root_now(&root);
    index.headings().settle();

    // So many events that the index reads the folder again instead of each path.
    put_unnoticed(&a, "# Two\n");
    index.report(&[(&a, false)], 5000);
    index.headings().settle();
    assert_eq!(index.headings().all(), ["sub/a.md:1:1:Two:two"]);

    // A folder that was made or renamed is read whole, and the file in it is passed over.
    put_unnoticed(&a, "# Six\n");
    index.report(&[(&root.join("sub"), true), (&a, false)], 2);
    index.headings().settle();
    assert_eq!(index.headings().all(), ["sub/a.md:1:1:Six:six"]);
}

#[test]
fn the_search_shows_the_old_headings_until_the_new_ones_are_read() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let a = put(&root, "a.md", "# One\n");
    let index = index();
    index.add_root_now(&root);
    index.headings().settle();
    put(&root, "a.md", "# Changed\n");
    index.report(&[(&a, false)], 1);
    assert_eq!(index.headings().ask("one").total, 1);
    index.headings().settle();
    assert_eq!(index.headings().ask("one").total, 0);
    assert_eq!(index.headings().ask("changed").total, 1);
}

#[test]
fn a_renamed_file_keeps_its_headings_only_while_it_is_markdown() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let (md, txt) = (put(&root, "a.md", "# A\n"), root.join("a.txt"));
    let index = index();
    index.add_root_now(&root);
    index.headings().settle();

    std::fs::rename(&md, &txt).expect("renamed");
    index.moved(&md, &txt);
    assert!(index.headings().all().is_empty());
    std::fs::rename(&txt, &md).expect("renamed");
    index.moved(&txt, &md);
    index.headings().settle();
    assert_eq!(index.headings().all(), ["a.md:1:1:A:a"]);

    // A new spelling of the same name shows at once and reads nothing.
    let upper = root.join("A.md");
    std::fs::rename(&md, &upper).expect("renamed");
    index.moved(&md, &upper);
    assert_eq!(index.headings().all(), ["A.md:1:1:A:a"]);
    assert_eq!(index.headings().waiting(), 0);
}
