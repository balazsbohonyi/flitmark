//! When a saved file goes (ISC-1810).

use super::savefile::file_for;
use super::testkit::*;
use crate::access::display_path;
use crate::documents::AppState;
use crate::workspace::roots::{self, RootStore};
use std::path::Path;

fn saved(data: &Path, root: &Path) -> bool {
    file_for(&data.join("headings"), &display_path(root)).exists()
}

#[test]
fn the_saved_file_goes_with_its_folder() {
    let _list = list_stays();
    let (_dir, outer) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    put(&outer, "a.md", "# A\n");
    put(&outer, "in/b.md", "# B\n");
    let inner = outer.join("in");
    let index = index_in(data.path());
    index.add_root_now(&outer);
    index.add_root_now(&inner);
    index.headings().settle();
    index.headings().flush();
    assert!(saved(data.path(), &outer) && saved(data.path(), &inner));

    // Not before the folder around it has saved what was in it.
    index.remove_root(&inner);
    assert!(saved(data.path(), &inner));
    index.headings().flush();
    assert!(!saved(data.path(), &inner));
    let next = index_in(data.path());
    next.register_only(&outer);
    next.headings().load_saved();
    assert_eq!(next.headings().all().len(), 2);

    index.remove_root(&outer);
    assert!(!saved(data.path(), &outer));
}

#[test]
fn a_launch_deletes_what_no_folder_of_the_workspace_left() {
    let _list = list_stays();
    let (_dir, base) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    let (kept, dropped, unplugged) = (base.join("kept"), base.join("dropped"), base.join("gone"));
    let first = index_in(data.path());
    for root in [&kept, &dropped, &unplugged] {
        put(root, "a.md", "# A\n");
        first.add_root_now(root);
    }
    first.headings().settle();
    first.headings().flush();
    let other = data.path().join("headings").join("notes.txt");
    std::fs::write(&other, "not ours").expect("written");
    // Its drive is not there at this launch, but the workspace still lists it.
    std::fs::rename(&unplugged, base.join("away")).expect("renamed");

    let store = RootStore::new(data.path().to_path_buf());
    store
        .save(&[display_path(&kept), display_path(&unplugged)])
        .expect("saved");
    let state = AppState::new(ignore_case());
    state.index().headings().by_hand();
    state
        .index()
        .headings()
        .set_dir(data.path().join("headings"));
    roots::restore(&state, &store);
    assert!(saved(data.path(), &kept));
    assert!(!saved(data.path(), &dropped));
    assert!(saved(data.path(), &unplugged));
    assert!(other.exists(), "only files of this kind are deleted");
}

#[test]
fn a_folder_that_cannot_be_read_keeps_its_saved_file() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    put(&root, "a.md", "# A\n");
    let first = index_in(data.path());
    first.add_root_now(&root);
    first.headings().settle();
    first.headings().flush();

    // The scan fails before the saved headings are loaded, and again after.
    let second = index_in(data.path());
    second.register_only(&root);
    second.headings().unreadable(&root);
    second.headings().load_saved();
    assert_eq!(
        second.headings().all(),
        on_disk(std::slice::from_ref(&root))
    );
    second.headings().unreadable(&root);
    second.headings().flush();

    let third = index_in(data.path());
    third.register_only(&root);
    third.headings().load_saved();
    assert_eq!(third.headings().all(), on_disk(&[root]));
}

#[test]
fn a_save_before_the_load_does_not_replace_the_saved_file() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    let a = put(&root, "a.md", "# A\n");
    put(&root, "b.md", "# B\n");
    let first = index_in(data.path());
    first.add_root_now(&root);
    first.headings().settle();
    first.headings().flush();

    let second = index_in(data.path());
    second.register_only(&root);
    second.headings().wrote(&a);
    second.headings().flush();
    second.headings().load_saved();
    assert_eq!(second.headings().all(), on_disk(&[root]));
}
