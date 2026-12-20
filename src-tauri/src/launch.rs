//! Files and folders given at launch: on the command line, or by Explorer.
//!
//! A launch is the user's own choice, like a pick in the open dialog, so Rust grants what it names.
//! The page never names a launch path: it is told that something waits, asks for it with no
//! arguments, and gets what Rust granted.

use crate::access::display_path;
use crate::documents::AppState;
use crate::error::AppError;
use serde::Serialize;
use std::ffi::OsString;
use std::path::{Component, Path, PathBuf, Prefix};
use std::sync::{Mutex, MutexGuard, PoisonError};

/// The paths in a command line, whose first item is the exe itself. Relative ones are resolved
/// against the working directory of this process, so the launch that was given them must call this.
/// Nothing here reads the disk.
pub(crate) fn paths_from(args: impl IntoIterator<Item = OsString>) -> Vec<PathBuf> {
    args.into_iter()
        .skip(1)
        .filter(|arg| !arg.is_empty())
        .map(|arg| std::path::absolute(&arg).unwrap_or_else(|_| PathBuf::from(arg)))
        .collect()
}

/// Whether the text of an absolute path names a drive of this computer. A share and a device do
/// not. Decided on the text alone, because asking the file system about a share already contacts
/// its host.
fn names_a_drive(path: &Path) -> bool {
    match path.components().next() {
        Some(Component::Prefix(prefix)) => {
            matches!(prefix.kind(), Prefix::Disk(_) | Prefix::VerbatimDisk(_))
        }
        // Where the OS has no prefixes, an absolute path is always of this computer.
        Some(Component::RootDir) => true,
        _ => false,
    }
}

/// What a launch path turned out to be.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum LaunchKind {
    /// A file the page may now open.
    File,
    /// A folder that is now a workspace root.
    Folder,
    /// Not opened; `message` says why.
    Refused,
}

/// One path of a launch, as the page gets it.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
pub(crate) struct Launched {
    pub(crate) path: String,
    pub(crate) kind: LaunchKind,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub(crate) message: Option<String>,
}

/// Runs `open`, which may touch the disk, only for a path that names a drive of this computer.
fn admit(
    path: &Path,
    open: impl FnOnce(&Path) -> Result<(String, LaunchKind), AppError>,
) -> Launched {
    let opened = if names_a_drive(path) {
        open(path)
    } else {
        Err(AppError::NotAllowed("network paths".into()))
    };
    match opened {
        Ok((path, kind)) => Launched {
            path,
            kind,
            message: None,
        },
        Err(error) => Launched {
            path: display_path(path),
            kind: LaunchKind::Refused,
            message: Some(error.to_string()),
        },
    }
}

/// Grants one launch path: a file for itself, a folder through `add_root`. A drive letter that
/// leads to a share is refused by the grant, once it is resolved.
fn grant(
    state: &AppState,
    path: &Path,
    add_root: impl FnOnce(&Path) -> Result<String, AppError>,
) -> Launched {
    admit(path, |path| {
        if std::fs::metadata(path)?.is_dir() {
            return Ok((add_root(path)?, LaunchKind::Folder));
        }
        let resolved = state.access().grant_file(path)?;
        Ok((display_path(&resolved.path), LaunchKind::File))
    })
}

/// Tells the page that something waits.
type Notify = Box<dyn Fn() + Send>;

#[derive(Default)]
struct Waiting {
    paths: Vec<PathBuf>,
    notify: Option<Notify>,
    closing: bool,
}

impl Waiting {
    fn tell(&self) {
        if !self.paths.is_empty()
            && let Some(notify) = &self.notify
        {
            notify();
        }
    }
}

/// The launch paths the page has not taken yet. They can arrive before the page is ready.
#[derive(Default)]
pub(crate) struct Launches(Mutex<Waiting>);

impl std::fmt::Debug for Launches {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.debug_tuple("Launches").field(&self.lock().paths).finish()
    }
}

impl Launches {
    /// Starts with the paths this process was itself launched with.
    pub(crate) fn new(paths: Vec<PathBuf>) -> Self {
        Self(Mutex::new(Waiting {
            paths,
            ..Waiting::default()
        }))
    }

    fn lock(&self) -> MutexGuard<'_, Waiting> {
        self.0.lock().unwrap_or_else(PoisonError::into_inner)
    }

    /// Takes the paths of a later launch. False when the app is closing: that launch must then
    /// wait and start by itself, or its files would be lost with this process.
    pub(crate) fn arrive(&self, paths: Vec<PathBuf>) -> bool {
        let mut waiting = self.lock();
        if waiting.closing {
            return false;
        }
        if !paths.is_empty() {
            waiting.paths.extend(paths);
            waiting.tell();
        }
        true
    }

    /// Who to tell about paths from now on. Told at once when some already wait.
    pub(crate) fn watch(&self, notify: Notify) {
        let mut waiting = self.lock();
        waiting.notify = Some(notify);
        waiting.tell();
    }

    /// Refuses every later launch, because the app is ending.
    pub(crate) fn close(&self) {
        self.lock().closing = true;
    }

    /// Hands over what waits, granted. Each path is handed over once.
    pub(crate) fn take(
        &self,
        state: &AppState,
        add_root: impl Fn(&Path) -> Result<String, AppError>,
    ) -> Vec<Launched> {
        let paths = std::mem::take(&mut self.lock().paths);
        paths
            .iter()
            .map(|path| grant(state, path, &add_root))
            .collect()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::workspace::roots::{self, RootStore};
    use std::cell::Cell;
    use std::sync::Arc;
    use std::sync::atomic::{AtomicUsize, Ordering};

    fn temp() -> tempfile::TempDir {
        tempfile::tempdir().expect("a temp dir can be created")
    }

    fn file(dir: &Path, name: &str) -> PathBuf {
        let path = dir.join(name);
        std::fs::write(&path, b"# x").expect("writes");
        path
    }

    fn no_folder(_: &Path) -> Result<String, AppError> {
        panic!("no folder was launched")
    }

    #[test]
    fn launch_paths_skip_the_exe_and_resolve_against_the_working_directory() {
        let args = ["flitmark.exe", "", "a b.md", "./sub/c.md"].map(OsString::from);
        let cwd = std::env::current_dir().expect("a working directory");
        assert_eq!(
            paths_from(args),
            [cwd.join("a b.md"), cwd.join("sub").join("c.md")]
        );
        assert!(paths_from([OsString::from("flitmark.exe")]).is_empty());
    }

    #[test]
    fn launch_grants_only_what_a_launch_named_and_hands_it_over_once() {
        let dir = temp();
        let (named, other) = (file(dir.path(), "a.md"), file(dir.path(), "b.md"));
        let state = AppState::new(false);
        let launches = Launches::new(vec![named.clone()]);
        assert!(state.access().check(&named).is_err(), "granted too early");

        let taken = launches.take(&state, no_folder);
        assert_eq!(taken.len(), 1);
        assert_eq!(taken[0].kind, LaunchKind::File);
        assert!(state.access().check(&named).is_ok());
        let refused = state.access().check(&other).expect_err("never launched");
        assert_eq!(refused.kind(), "not-allowed");
        assert!(launches.take(&state, no_folder).is_empty());
    }

    #[test]
    fn launch_grants_a_folder_as_a_workspace_root() {
        let dir = temp();
        let folder = dir.path().join("notes");
        std::fs::create_dir(&folder).expect("creates");
        let inside = file(&folder, "a.md");
        let state = AppState::new(false);
        let store = RootStore::new(dir.path().join("data"));
        let taken =
            Launches::new(vec![folder]).take(&state, |path| roots::add(&state, &store, path));
        assert_eq!(taken[0].kind, LaunchKind::Folder);
        assert!(state.access().check(&inside).is_ok());
    }

    #[test]
    fn launch_grants_nothing_for_a_missing_path_and_still_opens_the_rest() {
        let dir = temp();
        let good = file(dir.path(), "a.md");
        let state = AppState::new(false);
        let taken = Launches::new(vec![dir.path().join("gone.md"), good]).take(&state, no_folder);
        assert_eq!(taken[0].kind, LaunchKind::Refused);
        let why = taken[0].message.as_deref().unwrap_or_default();
        assert!(why.contains("not found"), "{why}");
        assert_eq!(taken[1].kind, LaunchKind::File);
    }

    #[test]
    fn launch_unc_is_refused_before_any_file_system_call() {
        for spelling in [
            r"\\host\share",
            r"\\host\share\a.md",
            "//host/share/a.md",
            r"\/host/share/a.md",
            r"/\host\share\a.md",
            r"\\?\UNC\host\share\a.md",
            "//?/UNC/host/share/a.md",
            r"\\.\UNC\host\share\a.md",
            r"\\.\C:\a.md",
            r"\\.\pipe\a",
            r"\\host.invalid\share\a.md",
            r"\\host@SSL\DavWWWRoot\a.md",
        ] {
            let touched = Cell::new(0);
            let paths = paths_from(["flitmark.exe", spelling].map(OsString::from));
            assert_eq!(paths.len(), 1);
            let launched = admit(&paths[0], |_| {
                touched.set(touched.get() + 1);
                Ok((String::new(), LaunchKind::File))
            });
            assert_eq!(launched.kind, LaunchKind::Refused, "{spelling}");
            assert_eq!(touched.get(), 0, "{spelling} reached the disk");
        }
    }

    #[test]
    fn launch_paths_that_arrive_early_are_told_to_the_page_when_it_listens() {
        let launches = Launches::new(Vec::new());
        let told = Arc::new(AtomicUsize::new(0));
        assert!(launches.arrive(vec![PathBuf::from("a.md")]));
        let count = Arc::clone(&told);
        launches.watch(Box::new(move || {
            count.fetch_add(1, Ordering::SeqCst);
        }));
        assert_eq!(told.load(Ordering::SeqCst), 1);
        assert!(launches.arrive(vec![PathBuf::from("b.md")]));
        assert_eq!(told.load(Ordering::SeqCst), 2);
        assert!(launches.arrive(Vec::new()), "a launch with no path");
        assert_eq!(told.load(Ordering::SeqCst), 2, "there is nothing to open");
    }

    #[test]
    fn launch_paths_are_not_taken_by_an_app_that_is_closing() {
        let launches = Launches::new(Vec::new());
        launches.close();
        assert!(!launches.arrive(vec![PathBuf::from("a.md")]));
    }
}
