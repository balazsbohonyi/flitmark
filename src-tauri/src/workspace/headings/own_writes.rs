//! What Flitmark writes itself is found as soon as the write is done (ISC-1804). No watcher runs in
//! these tests and no heading thread, so only the write itself can have told the index.

use super::testkit::*;
use crate::documents::{self, AppState};
use crate::fs::eol::{Ending, Endings};
use crate::fs::frame;
use crate::links::flow::{self, Change};
use crate::links::heading_rename;
use crate::save_as;
use serde_json::{Map, Value};
use std::path::{Path, PathBuf};

fn state(root: &Path) -> AppState {
    let state = AppState::new(ignore_case());
    state.index().headings().by_hand();
    state.access().grant_root(root).expect("granted");
    state.index().add_root_now(root);
    state.index().headings().settle();
    state
}

fn open(state: &AppState, path: &Path) -> u32 {
    let frame = documents::open_document(state, path).expect("opens");
    let header = frame::decode(&frame).expect("a frame").header;
    u32::try_from(header["id"].as_u64().expect("an id")).expect("small")
}

fn body(text: &str, header: Map<String, Value>) -> Vec<u8> {
    frame::encode(header, &Endings::uniform(Ending::Lf), text)
}

fn found(state: &AppState, query: &str) -> Vec<String> {
    let answer = state.index().headings().ask(query);
    answer.items.into_iter().map(|item| item.text).collect()
}

#[test]
fn a_save_and_a_save_as_are_found_at_once() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let path = put(&root, "a.md", "# Before\n");
    let state = state(&root);
    let id = open(&state, &path);
    documents::save_document(&state, id, &body("# After\n", Map::new())).expect("saved");
    assert_eq!(found(&state, "after"), ["After"]);
    assert!(found(&state, "before").is_empty());

    let target = root.join("copy.md");
    let choose = |_: &save_as::SaveRequest| -> Option<PathBuf> { Some(target.clone()) };
    save_as::save_as(&state, id, &body("# Copied\n", Map::new()), &choose).expect("saved");
    assert_eq!(found(&state, "copied"), ["Copied"]);
    assert_eq!(
        found(&state, "after"),
        ["After"],
        "the original is as it was"
    );
}

#[test]
fn a_rename_and_the_links_it_rewrites_are_found_at_once() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let old = put(&root, "old.md", "# Target\n");
    // An address in angle brackets is part of the heading's text.
    put(
        &root,
        "from.md",
        "# See [`x`](old.md) here\n\n[a](old.md)\n",
    );
    let state = state(&root);
    let change = Change::Rename {
        name: "new.md".into(),
    };
    let planned = flow::plan(&state, &old, &change, &[], |_| {}).expect("planned");
    flow::finish(&state, planned.token, &[]).expect("done");
    let answer = state.index().headings().ask("target");
    assert_eq!(answer.items[0].rel, "new.md");
    assert_eq!(state.index().headings().all(), on_disk(&[root]));
    let from = state.index().headings().shared.lock();
    assert!(from.files.values().all(super::Slot::is_confirmed));
}

#[test]
fn a_heading_rename_is_read_again_in_the_files_it_changed() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let path = put(&root, "a.md", "# Old name\n");
    let other = put(&root, "b.md", "# B\n\n[a](a.md#old-name)\n");
    let state = state(&root);
    let id = open(&state, &path);
    heading_rename::apply_for(&state, id, 1, "New name", &[]).expect("renamed");
    let stamp = super::Stamp::of(&std::fs::metadata(&other).expect("there"));
    assert!(
        state.index().headings().confirmed(&other, stamp).is_some(),
        "the file whose link was changed is held as it is now"
    );
}

#[test]
fn a_file_outside_the_workspace_or_not_markdown_is_not_taken_in() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let (_other, elsewhere) = folder();
    put(&root, "a.md", "# A\n");
    let state = state(&root);
    let headings = state.index().headings();
    headings.wrote(&put(&elsewhere, "x.md", "# Outside\n"));
    headings.wrote(&put(&root, "x.txt", "# Text\n"));
    headings.wrote(&put(&root, "node_modules/x.md", "# Excluded\n"));
    assert_eq!(headings.all(), ["a.md:1:1:A:a"]);
}
