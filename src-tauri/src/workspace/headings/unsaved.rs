//! Unsaved text of open documents, held while the palette is open (ISC-1805).

use super::testkit::*;

#[test]
fn unsaved_text_stands_in_for_the_file_until_the_palette_closes() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let a = put(&root, "a.md", "# On disk\n");
    put(&root, "b.md", "# Other\n");
    let index = index();
    index.add_root_now(&root);
    let headings = index.headings();

    // Before the file itself was read, too.
    headings.begin(1, &[(a.clone(), "# In the tab\n".into())]);
    assert_eq!(headings.all(), ["a.md:1:1:In the tab:in-the-tab"]);
    headings.settle();
    let both = ["a.md:1:1:In the tab:in-the-tab", "b.md:1:1:Other:other"];
    assert_eq!(headings.all(), both);

    // A palette that closed late does not take the text of the one open now.
    headings.end(9);
    assert_eq!(headings.all(), both);
    headings.end(1);
    assert_eq!(headings.all(), on_disk(&[root]));
}

#[test]
fn unsaved_text_is_never_saved_or_used_as_the_file() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    let a = put(&root, "a.md", "# On disk\n");
    let first = index_in(data.path());
    first.add_root_now(&root);
    first.headings().settle();
    first
        .headings()
        .begin(1, &[(a.clone(), "# In the tab\n".into())]);
    let stamp = super::Stamp::of(&std::fs::metadata(&a).expect("there"));
    let confirmed = first.headings().confirmed(&a, stamp).expect("held");
    assert!(confirmed.has_anchor("on-disk"));
    first.headings().flush();

    let second = index_in(data.path());
    second.register_only(&root);
    second.headings().load_saved();
    assert_eq!(second.headings().all(), ["a.md:1:1:On disk:on-disk"]);
}
