//! Whatever happens to the files, the index ends up equal to a fresh read of them (ISC-1803), and
//! Backlinks and the link check answer like a full read all the while (ISC-1824, ISC-1825).

use super::testkit::*;
use crate::links::health::check;
use crate::links::references::find;
use crate::workspace::index::WorkspaceIndex;
use std::fs;
use std::path::{Path, PathBuf};

struct Rng(u64);

impl Rng {
    fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        usize::try_from(self.0 % n as u64).expect("small")
    }
}

const FOLDERS: [&str; 6] = ["", "notes", "notes/deep", "skip", "notes/skip", "Inner"];

struct World {
    _files: tempfile::TempDir,
    data: tempfile::TempDir,
    outer: PathBuf,
    roots: Vec<PathBuf>,
    index: WorkspaceIndex,
    rng: Rng,
    written: usize,
}

impl World {
    fn text(&mut self) -> String {
        self.written += 1;
        let mut file = || self.rng.below(4);
        let links = format!(
            "[a](f{}.md#same) [b](../f{}.md) [c](deep/f{}.md) [d](F{}.md#gone) [e](#same)",
            file(),
            file(),
            file(),
            file()
        );
        // Some texts have the same length, so a rewrite can keep the size.
        format!("# Heading {:04}\n\n## Same\n\n{links}\n", self.written)
    }

    fn any_path(&mut self) -> PathBuf {
        let folder = FOLDERS[self.rng.below(FOLDERS.len())];
        let ending = ["md", "md", "md", "txt"][self.rng.below(4)];
        let file = format!("f{}.{ending}", self.rng.below(4));
        self.outer.join(folder).join(file)
    }

    /// Does one random thing to the files or the workspace, the way the app would hear of it.
    fn act(&mut self) -> String {
        let path = self.any_path();
        match self.rng.below(12) {
            0..=2 => {
                let text = self.text();
                fs::create_dir_all(path.parent().expect("a folder")).expect("made");
                fs::write(&path, text).expect("written");
                self.index.report(&[(&path, true)], 1);
                format!("write {path:?}")
            }
            3 if path.is_file() => {
                // The same size and time: only the event tells.
                let text = self.text();
                if fs::metadata(&path).expect("there").len() == text.len() as u64 {
                    put_unnoticed(&path, &text);
                    let events = if self.rng.below(2) == 0 { 1 } else { 500 };
                    self.index.report(&[(&path, false)], events);
                    for root in self.roots.clone() {
                        self.index.reconcile_now(&root);
                    }
                }
                format!("rewrite {path:?}")
            }
            4 if path.is_file() => {
                fs::remove_file(&path).expect("removed");
                self.index.removed(&path);
                format!("delete {path:?}")
            }
            5 | 6 if path.is_file() => {
                let to = self.any_path();
                if !to.exists() {
                    fs::create_dir_all(to.parent().expect("a folder")).expect("made");
                    fs::rename(&path, &to).expect("renamed");
                    if self.rng.below(2) == 0 {
                        self.index.moved(&path, &to);
                    } else {
                        self.index.report(&[(&path, true), (&to, true)], 2);
                    }
                }
                format!("move {path:?} to {to:?}")
            }
            7 => {
                let (from, to) = (self.outer.join("notes/deep"), self.outer.join("moved"));
                let (from, to) = if from.exists() {
                    (from, to)
                } else {
                    (to, from)
                };
                if from.exists() && !to.exists() {
                    fs::create_dir_all(to.parent().expect("a folder")).expect("made");
                    fs::rename(&from, &to).expect("renamed");
                    if self.rng.below(2) == 0 {
                        self.index.moved(&from, &to);
                    } else {
                        self.index.report(&[(&from, true), (&to, true)], 2);
                    }
                }
                format!("move {from:?} to {to:?}")
            }
            8 => {
                exclude_also(if self.rng.below(2) == 0 {
                    &["skip"]
                } else {
                    &[]
                });
                for root in self.roots.clone() {
                    self.index.reconcile_now(&root);
                }
                "exclusions".into()
            }
            9 => {
                let inner = self.outer.join("Inner");
                if let Some(at) = self.roots.iter().position(|root| *root == inner) {
                    self.roots.remove(at);
                    self.index.remove_root(&inner);
                    // The worker reads the folder again for the root around it.
                    self.index.changed(&inner);
                    "close inner".into()
                } else {
                    fs::create_dir_all(&inner).expect("made");
                    self.roots.push(inner.clone());
                    self.index.add_root_now(&inner);
                    "open inner".into()
                }
            }
            10 => self.restart(),
            _ => {
                let text = self.text();
                let hidden = path.to_string_lossy().contains("skip");
                if path.is_file() && !hidden {
                    fs::write(&path, text).expect("written");
                    self.index.headings().wrote(&path);
                }
                format!("save {path:?}")
            }
        }
    }

    /// Ends the app, changes a file, starts it again.
    fn restart(&mut self) -> String {
        if self.rng.below(2) == 0 {
            self.index.headings().settle();
        }
        self.index.flush_cache();
        self.index.headings().flush();
        let path = self.any_path();
        let text = format!("{}more\n", self.text());
        fs::create_dir_all(path.parent().expect("a folder")).expect("made");
        fs::write(&path, text).expect("written");

        self.index = index_in(self.data.path());
        let load_first = self.rng.below(2) == 0;
        for root in self.roots.clone() {
            if load_first {
                self.index.register_only(&root);
            } else {
                self.index.add_root_now(&root);
            }
        }
        if load_first {
            self.index.headings().load_saved();
            for root in self.roots.clone() {
                self.index.reconcile_now(&root);
            }
        }
        format!("restart, {path:?} changed")
    }

    /// Searches and a check with what is held now, against ones that read every file.
    fn compare(&mut self, history: &[String], when: &str) {
        let open = match self.rng.below(3) {
            0 => vec![(self.any_path(), self.text())],
            _ => Vec::new(),
        };
        for _ in 0..2 {
            let target = self.any_path();
            let search = |index| find(&self.roots, index, &target, ignore_case(), &open);
            assert_eq!(
                search(Some(&self.index)).expect("searched"),
                search(None).expect("searched"),
                "links to {target:?} {when} {history:#?}"
            );
        }
        let checked = |index| check(&self.roots, index, ignore_case(), &open, &|| false, |_| {});
        assert_eq!(
            checked(Some(&self.index)),
            checked(None),
            "the link check {when} {history:#?}"
        );
    }

    fn check(&mut self, history: &[String]) {
        self.compare(history, "before the reads, after");
        self.index.headings().settle();
        self.compare(history, "after the reads, after");
        assert_eq!(
            self.index.headings().all(),
            on_disk(&self.roots),
            "after {history:#?}"
        );
        assert!(!self.index.headings().ask("").reading, "all was read");
    }
}

fn run(seed: u64) {
    let _list = list_changes();
    let (files, outer) = folder();
    let data = tempfile::tempdir().expect("a temp dir");
    let index = index_in(data.path());
    let mut world = World {
        _files: files,
        outer: outer.clone(),
        roots: vec![outer.clone()],
        index,
        data,
        rng: Rng(seed),
        written: 0,
    };
    put(&outer, "a.md", "# Start\n");
    world.index.add_root_now(&outer);
    let mut history = Vec::new();
    for _ in 0..70 {
        // Several things may happen before anything is read.
        for _ in 0..=world.rng.below(3) {
            history.push(world.act());
            if world.rng.below(3) == 0 {
                world.index.headings().step();
            }
        }
        world.check(&history);
    }
}

#[test]
fn the_index_equals_a_fresh_read_after_anything() {
    for seed in [0x51, 0xBEEF, 0x1234_5678, 0x9E37_79B9, 0xFEED_F00D] {
        run(seed);
    }
}

#[test]
fn a_read_that_ends_late_does_not_undo_a_newer_one() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let path = put(&root, "a.md", "# New\n");
    let old: &Path = &put(&root, "old.txt", "# Old\n");
    let index = index();
    index.add_root_now(&root);
    index.headings().settle();
    // A read asked for before the save, which ends after it with what the file held then.
    index.changed(&path);
    let shared = &index.headings().shared;
    let Some(super::Job::Read { key, ticket, .. }) = shared.lock().next_job() else {
        panic!("a read was asked for");
    };
    index.headings().wrote(&path);
    shared.read(&key, ticket, old);
    assert_eq!(index.headings().all(), ["a.md:1:1:New:new"]);
}
