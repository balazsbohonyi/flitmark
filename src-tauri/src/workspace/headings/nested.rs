//! One open folder inside another (ISC-1808).

use super::testkit::*;

#[test]
fn a_heading_shows_once_from_the_innermost_folder_and_nothing_is_read_again() {
    let _list = list_stays();
    let (_dir, base) = folder();
    let outer = base.join("Outer");
    put(&outer, "a.md", "# A\n");
    put(&outer, "sub/Inner/b.md", "# B\n");
    let inner = outer.join("sub").join("Inner");
    let index = index();
    index.add_root_now(&outer);
    let headings = index.headings();
    headings.settle();
    assert_eq!(headings.all(), ["a.md:1:1:A:a", "sub/Inner/b.md:1:1:B:b"]);

    // Right after the folder is opened, before it is walked on its own, and after.
    index.register_only(&inner);
    let both = ["Inner/b.md:1:1:B:b", "Outer/a.md:1:1:A:a"];
    assert_eq!(headings.all(), both);
    assert!(!headings.ask("").reading);
    index.reconcile_now(&inner);
    index.reconcile_now(&outer);
    assert_eq!(
        (headings.all(), headings.waiting()),
        (both.map(String::from).to_vec(), 0)
    );

    // The path a heading is found by follows the open folders too.
    assert_eq!(headings.ask("inner/b").total, 1);
    assert_eq!(headings.ask("sub/inner").total, 0);

    index.remove_root(&inner);
    assert_eq!(headings.all(), ["a.md:1:1:A:a", "sub/Inner/b.md:1:1:B:b"]);
    index.changed(&inner);
    index.reconcile_now(&outer);
    assert_eq!(headings.waiting(), 0);
}

#[test]
fn a_folder_opened_inside_an_excluded_one_is_still_to_be_read() {
    let _list = list_stays();
    let (_dir, outer) = folder();
    put(&outer, "a.md", "# A\n");
    put(&outer, "node_modules/pkg/b.md", "# B\n");
    let inner = outer.join("node_modules").join("pkg");
    let index = index();
    index.add_root_now(&outer);
    index.headings().settle();
    index.register_only(&inner);
    assert!(
        index.headings().ask("pkg/b").reading,
        "nobody looked in there yet"
    );
    index.reconcile_now(&inner);
    index.headings().settle();
    let answer = index.headings().ask("pkg/b");
    assert_eq!((answer.total, answer.reading), (1, false));
}

#[test]
fn removing_the_outer_folder_leaves_the_inner_one() {
    let _list = list_stays();
    let (_dir, outer) = folder();
    put(&outer, "a.md", "# A\n");
    put(&outer, "in/b.md", "# B\n");
    let inner = outer.join("in");
    let index = index();
    index.add_root_now(&outer);
    index.add_root_now(&inner);
    index.headings().settle();
    index.remove_root(&outer);
    assert_eq!(index.headings().all(), ["b.md:1:1:B:b"]);
    assert_eq!(index.headings().shared.lock().total, 1);
    index.remove_root(&inner);
    assert!(index.headings().all().is_empty());
    assert_eq!(index.headings().shared.lock().total, 0);
}

#[test]
fn each_folder_saves_its_own_files() {
    let _list = list_stays();
    let (_dir, outer) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    put(&outer, "a.md", "# A\n");
    put(&outer, "in/b.md", "# B\n");
    let inner = outer.join("in");
    let first = index_in(data.path());
    first.add_root_now(&outer);
    first.headings().settle();
    first.headings().flush();
    // Opened after the outer folder's file was written with everything in it.
    first.add_root_now(&inner);
    first.headings().settle();
    first.headings().flush();

    let second = index_in(data.path());
    second.register_only(&outer);
    second.headings().load_saved();
    assert_eq!(second.headings().all(), ["a.md:1:1:A:a"]);
    second.register_only(&inner);
    second.headings().load_saved();
    assert_eq!(second.headings().all().len(), 2);
}
