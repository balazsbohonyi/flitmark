//! The Markdown files of the open folders, each with what the index holds of it, for the searches
//! that go through all of them: Backlinks, the link check and the link count of a heading rename.
//!
//! What is held is given only when it is what a read would give now: every file's size and time are
//! asked for, and an entry that does not match them, or that waits to be read again, is left out.
//! The caller reads such a file itself. So the answers do not depend on how far the index is.

use super::rewrite::place_key;
use super::walk::{Scope, walk_indexed};
use crate::workspace::headings::{Stamp, Stored};
use crate::workspace::index::WorkspaceIndex;
use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering};

/// Threads that ask for sizes and times. More make it slower: they wait for the same folder tables.
const ASKERS: usize = 4;

/// The most files one thread asks for alone.
const FEW: usize = 256;

/// A Markdown file of the workspace.
#[derive(Debug)]
pub(crate) struct Listed {
    /// [`place_key`] of the path.
    pub(crate) key: String,
    pub(crate) path: PathBuf,
    /// What is held for the file as it is on the disk now.
    pub(crate) stored: Option<Stored>,
}

/// How far a search is: it has gone through `read` of `files`.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Reading {
    pub(crate) read: usize,
    pub(crate) files: usize,
}

/// The newest search of one kind. The page numbers its searches, and a search goes on only while no
/// higher number came: two that are asked for right after each other can arrive in either order.
#[derive(Debug, Default)]
pub(crate) struct Newest(AtomicU64);

impl Newest {
    /// A search with this number was asked for.
    pub(crate) fn ask(&self, number: u64) {
        self.0.fetch_max(number, Ordering::Relaxed);
    }

    /// True once a newer one than `number` was asked for.
    pub(crate) fn is_past(&self, number: u64) -> bool {
        self.0.load(Ordering::Relaxed) > number
    }
}

/// A file's [`place_key`], and its size and time where they were asked for.
type Told = Option<(String, Option<Stamp>)>;

/// Fills in `told` for each path, until `stop` says so.
fn tell(
    paths: &[PathBuf],
    told: &mut [Told],
    ignore_case: bool,
    with_stamps: bool,
    stop: &impl Fn() -> bool,
) {
    for (path, told) in paths.iter().zip(told) {
        if stop() {
            return;
        }
        *told = place_key(path, ignore_case).map(|key| {
            let meta = with_stamps.then(|| std::fs::metadata(path).ok()).flatten();
            (key, meta.map(|meta| Stamp::of(&meta)))
        });
    }
}

/// Every Markdown file under `roots`, in the order the walks give them, each once: roots can lie
/// inside one another. Reads no file. Files that changed since the index read them are read again
/// in the background. `None` when `stop` said so.
pub(crate) fn list(
    roots: &[PathBuf],
    index: Option<&WorkspaceIndex>,
    ignore_case: bool,
    stop: impl Fn() -> bool + Sync,
) -> Option<Vec<Listed>> {
    let mut paths: Vec<PathBuf> = Vec::new();
    for root in roots {
        walk_indexed(
            index,
            root,
            Scope::Markdown,
            &stop,
            |_| false,
            |path| {
                paths.push(path.to_path_buf());
                true
            },
        );
    }
    let mut told: Vec<Told> = vec![None; paths.len()];
    let share = paths.len().div_ceil(ASKERS).max(FEW);
    std::thread::scope(|scope| {
        let mut shares = paths.chunks(share).zip(told.chunks_mut(share));
        let own = shares.next();
        for (paths, told) in shares {
            let stop = &stop;
            let work = move || tell(paths, told, ignore_case, index.is_some(), stop);
            // A thread that does not start leaves its files untold; see below.
            let _ = std::thread::Builder::new()
                .name("flitmark-stamps".into())
                .spawn_scoped(scope, work);
        }
        if let Some((paths, told)) = own {
            tell(paths, told, ignore_case, index.is_some(), &stop);
        }
    });
    if stop() {
        return None;
    }

    let mut seen: HashSet<String> = HashSet::with_capacity(paths.len());
    let mut stamps: Vec<Option<Stamp>> = Vec::with_capacity(paths.len());
    let mut files: Vec<Listed> = Vec::with_capacity(paths.len());
    for (path, told) in paths.into_iter().zip(told) {
        // Without a stamp the file is read, which is always right.
        let Some((key, stamp)) =
            told.or_else(|| place_key(&path, ignore_case).map(|key| (key, None)))
        else {
            continue;
        };
        if seen.insert(key.clone()) {
            stamps.push(stamp);
            files.push(Listed {
                key,
                path,
                stored: None,
            });
        }
    }
    if let Some(index) = index {
        let paths: Vec<&Path> = files.iter().map(|file| file.path.as_path()).collect();
        let stored = index.headings().stored(&paths, &stamps);
        for (file, stored) in files.iter_mut().zip(stored) {
            file.stored = stored;
        }
    }
    (!stop()).then_some(files)
}
