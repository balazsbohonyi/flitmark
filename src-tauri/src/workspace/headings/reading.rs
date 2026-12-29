//! What a search answers while headings are still being read (ISC-1801).

use super::testkit::*;

#[test]
fn a_search_has_what_was_read_so_far_and_says_there_is_more() {
    let _list = list_stays();
    let (_dir, root) = folder();
    for n in 0..5 {
        put(&root, &format!("f{n}.md"), "# Found\n");
    }
    let index = index();
    let headings = index.headings();
    // The folder was opened and not read yet: nothing found does not mean there is nothing.
    index.register_only(&root);
    let answer = headings.ask("found");
    assert!(answer.reading && answer.total == 0 && answer.files == 0);

    index.reconcile_now(&root);
    for read in 0..5 {
        let answer = headings.ask("found");
        assert_eq!(
            (answer.total, answer.files_read, answer.files),
            (read, read, 5)
        );
        assert!(answer.reading, "{read} of 5 were read");
        assert!(headings.step());
    }
    let answer = headings.ask("found");
    assert_eq!((answer.total, answer.reading), (5, false));
}

#[test]
fn a_launch_waits_for_the_saved_headings_and_not_for_the_scan() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    put(&root, "a.md", "# Saved\n");
    let first = index_in(data.path());
    first.add_root_now(&root);
    first.headings().settle();
    first.headings().flush();

    let second = index_in(data.path());
    second.register_only(&root);
    assert!(
        second.headings().ask("saved").reading,
        "nothing is loaded yet"
    );
    second.headings().load_saved();
    let answer = second.headings().ask("saved");
    assert_eq!((answer.total, answer.reading), (1, false));
    // The scan finds what was saved and has nothing to read.
    second.reconcile_now(&root);
    assert_eq!(second.headings().waiting(), 0);
}

#[test]
fn headings_saved_before_all_were_read_do_not_pass_for_all() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    for n in 0..3 {
        put(&root, &format!("f{n}.md"), "# Part\n");
    }
    let first = index_in(data.path());
    first.add_root_now(&root);
    // Its saved file is loaded (there is none), then one file is read, and the app ends.
    first.headings().load_saved();
    assert!(first.headings().step());
    first.headings().flush();

    let second = index_in(data.path());
    second.register_only(&root);
    second.headings().load_saved();
    let answer = second.headings().ask("part");
    assert_eq!((answer.total, answer.reading), (1, true));
    second.reconcile_now(&root);
    assert_eq!(second.headings().waiting(), 2, "only the others are read");
}

#[test]
fn an_unreadable_folder_ends_the_reading() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let gone = root.join("gone");
    let index = index();
    index.add_root_now(&gone);
    index.headings().settle();
    assert!(!index.headings().ask("x").reading);
}
