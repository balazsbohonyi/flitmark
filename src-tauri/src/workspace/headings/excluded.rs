//! The excluded folders (ISC-1807).

use super::testkit::*;

#[test]
fn an_excluded_folder_is_left_out_and_comes_back_without_a_read() {
    let _list = list_changes();
    let (_dir, root) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    put(&root, "a.md", "# A\n");
    put(&root, "archive/deep/b.md", "# B\n");
    put(&root, "node_modules/c.md", "# C\n");
    let index = index_in(data.path());
    index.add_root_now(&root);
    let headings = index.headings();
    headings.settle();
    let (a, b) = ("a.md:1:1:A:a", "archive/deep/b.md:1:1:B:b");
    assert_eq!(headings.all(), [a, b]);

    // At once, before the folder is walked with the new list, and after it.
    exclude_also(&["archive"]);
    assert_eq!(headings.all(), [a]);
    index.reconcile_now(&root);
    assert_eq!(headings.all(), [a]);
    assert_eq!(headings.ask("").files, 1);

    exclude_also(&[]);
    index.reconcile_now(&root);
    assert_eq!(headings.waiting(), 0, "nothing is read again");
    assert_eq!(headings.all(), [a, b]);

    // The saved headings do not depend on the list either.
    exclude_also(&["archive"]);
    headings.flush();
    let next = index_in(data.path());
    next.register_only(&root);
    next.headings().load_saved();
    assert_eq!(next.headings().all(), [a]);
    exclude_also(&[]);
    assert_eq!(next.headings().all(), [a, b]);
}

#[test]
fn a_file_that_went_while_its_folder_was_excluded_is_gone_when_it_is_back() {
    let _list = list_changes();
    let (_dir, root) = folder();
    let b = put(&root, "archive/b.md", "# B\n");
    let index = index();
    index.add_root_now(&root);
    index.headings().settle();
    exclude_also(&["archive"]);
    index.reconcile_now(&root);
    std::fs::remove_file(b).expect("removed");
    exclude_also(&[]);
    index.reconcile_now(&root);
    assert!(index.headings().all().is_empty());
}
