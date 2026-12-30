//! Helpers the heading tests share: a workspace index whose heading jobs run when a test says so,
//! and the answer a fresh read of the disk gives.

use super::*;
use crate::workspace::index::WorkspaceIndex;
use std::fs;
use tempfile::TempDir;

impl HeadingIndex {
    /// Starts no thread: jobs wait until a test runs them.
    pub(crate) fn by_hand(&self) {
        self.shared.lock().by_hand = true;
    }

    /// Runs one job, saves aside. False when there was none.
    pub(super) fn step(&self) -> bool {
        let job = self.shared.lock().next_job();
        job.map(|job| self.shared.run(job)).is_some()
    }

    /// Runs every job there is, on this thread.
    pub(crate) fn settle(&self) {
        while self.step() {}
    }

    /// Runs the loads only.
    pub(super) fn load_saved(&self) {
        while self.shared.lock().loading > 0 {
            assert!(self.step(), "a load is waiting");
        }
    }

    /// Files that wait to be read.
    pub(super) fn waiting(&self) -> usize {
        let st = self.shared.lock();
        st.files
            .values()
            .filter(|slot| slot.wanted != slot.done || slot.content.is_none())
            .count()
    }

    pub(super) fn limit_total(&self, max: usize) {
        self.shared.lock().max_total = max;
    }

    pub(super) fn limit_links(&self, max: usize) {
        self.shared.lock().max_links = max;
    }

    /// What a search through all files gets of this one.
    pub(super) fn held(&self, path: &Path) -> Option<Stored> {
        let stamp = fs::metadata(path).ok().map(|meta| Stamp::of(&meta));
        self.stored(&[path], &[stamp]).pop().flatten()
    }

    pub(super) fn ask(&self, query: &str) -> WorkspaceHeadingsAnswer {
        self.search(self.begin_search(), query, 200)
            .expect("nothing else searches")
    }

    /// Every heading a search would go through, as `path as shown:line:level:text:slug`.
    pub(super) fn all(&self) -> Vec<String> {
        let view = self.shared.view();
        view.files
            .iter()
            .flat_map(|file| lines_of(&file.rel, &file.heads))
            .collect()
    }
}

fn lines_of(rel: &str, heads: &Heads) -> Vec<String> {
    heads
        .iter()
        .map(|head| {
            let (line, level) = (head.line, head.level);
            format!("{rel}:{line}:{level}:{}:{}", head.text, head.slug)
        })
        .collect()
}

/// A workspace index with no watcher and no heading thread.
pub(super) fn index() -> WorkspaceIndex {
    let index = WorkspaceIndex::new(ignore_case()).without_watcher();
    index.headings().by_hand();
    index
}

/// The same, saving its headings under `dir`.
pub(super) fn index_in(dir: &Path) -> WorkspaceIndex {
    let index = index();
    index.set_cache_dir(dir.join("index"));
    index.headings().set_dir(dir.join("headings"));
    index
}

/// An empty temp folder, and its path as the app names a root.
pub(super) fn folder() -> (TempDir, PathBuf) {
    let dir = tempfile::tempdir().expect("a temp dir can be created");
    let path = fs::canonicalize(dir.path()).expect("the temp dir resolves");
    (dir, path)
}

pub(super) fn put(root: &Path, rel: &str, text: &str) -> PathBuf {
    let path = abs_of(root, rel);
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent).expect("the folders are made");
    }
    fs::write(&path, text).expect("the file is written");
    path
}

/// Writes a file so that its size and modified time stay what they were.
pub(super) fn put_unnoticed(path: &Path, text: &str) {
    let before = fs::metadata(path).expect("the file is there");
    assert_eq!(before.len(), text.len() as u64, "the test keeps the size");
    fs::write(path, text).expect("the file is written");
    let file = fs::File::options()
        .write(true)
        .open(path)
        .expect("the file opens");
    file.set_modified(before.modified().expect("it has a time"))
        .expect("the time is set");
}

/// What a fresh read of the disk gives for these roots: the answer the index is held against. It
/// shares only the scan of one text with it.
pub(super) fn on_disk(roots: &[PathBuf]) -> Vec<String> {
    let mut files: Vec<(String, PathBuf)> = Vec::new();
    for root in roots {
        let mut folders = vec![root.clone()];
        while let Some(folder) = folders.pop() {
            for entry in fs::read_dir(&folder).into_iter().flatten().flatten() {
                let path = entry.path();
                if path.is_dir() {
                    let skipped = exclude::is_excluded_dir(&entry.file_name());
                    if !skipped && !roots.contains(&path) {
                        folders.push(path);
                    }
                } else if is_markdown(&path) {
                    let below = path.strip_prefix(root).expect("inside the root");
                    let below = with_slashes(&below.to_string_lossy());
                    let name = root.file_name().expect("a name").to_string_lossy();
                    let rel = if roots.len() > 1 {
                        format!("{name}/{below}")
                    } else {
                        below
                    };
                    files.push((rel, path));
                }
            }
        }
    }
    files.sort();
    files
        .iter()
        .flat_map(|(rel, path)| {
            let bytes = fs::read(path).expect("readable");
            lines_of(rel, &Heads::of(&String::from_utf8_lossy(&bytes)).0)
        })
        .collect()
}

pub(super) fn ignore_case() -> bool {
    platform::current().paths_ignore_case()
}

/// Held by a test that needs the exclusion list to stay as it is.
pub(super) fn list_stays() -> std::sync::RwLockReadGuard<'static, ()> {
    exclude::LIST_GUARD
        .read()
        .unwrap_or_else(PoisonError::into_inner)
}

/// Held by a test that changes the exclusion list. Puts the built-in one back when it is dropped.
pub(super) struct ListChanges {
    _alone: std::sync::RwLockWriteGuard<'static, ()>,
}

pub(super) fn list_changes() -> ListChanges {
    ListChanges {
        _alone: exclude::LIST_GUARD
            .write()
            .unwrap_or_else(PoisonError::into_inner),
    }
}

impl Drop for ListChanges {
    fn drop(&mut self) {
        exclude::set(&exclude::builtin());
    }
}

/// The built-in list and these names.
pub(super) fn exclude_also(names: &[&str]) {
    let mut list = exclude::builtin();
    list.extend(names.iter().map(|name| (*name).to_owned()));
    exclude::set(&list);
}
