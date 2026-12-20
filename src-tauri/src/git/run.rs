//! Running git for the status of a repository.
//!
//! Git is only asked to read: `--no-optional-locks` keeps `status` from refreshing the index file
//! while the owner works in another program, which could make their own git command fail on a lock.
//! A repository is untrusted content, and its own config can name programs for `status` to run. Each
//! way in is closed:
//! - `core.fsmonitor` is forced off on the command line.
//! - The filters its config defines (`filter.<name>.clean` and `process`) are asked for first and set
//!   back to what the owner's own config says, which is nothing unless they installed that filter
//!   (Git LFS does). When the question fails, no status runs.
//! - `--ignore-submodules=dirty` keeps `status` from starting git inside a submodule, whose config
//!   has filters of its own. A submodule is a repository to [`super::discover`], so it is asked itself.
//! - An object that is missing is never fetched: a fetch can run a program, and reaches the network.
//!
//! The program is started with no console window (the platform decides how), with no input and no
//! error output, and under a timeout: one that runs out is killed. A start that fails, an exit that
//! is not a success and a timeout all give None, and the repository simply has no colours.
//!
//! At most [`PARALLEL`] runs are alive at once in the whole app, however many repositories a root
//! holds and however many questions arrive together.

use crate::platform::{self, Platform as _};
use std::collections::{BTreeSet, HashMap};
use std::io::Read as _;
use std::path::{Path, PathBuf};
use std::process::{Command, ExitStatus, Stdio};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Condvar, Mutex, PoisonError};
use std::time::{Duration, Instant};

/// How long one status run may take before it is stopped.
pub(crate) const TIMEOUT: Duration = Duration::from_secs(20);

/// How many runs may be alive at once.
pub(crate) const PARALLEL: usize = 4;

/// A fixed number of places, taken for the length of one piece of work.
pub(crate) struct Gate {
    free: Mutex<usize>,
    changed: Condvar,
}

/// A place held in a gate, given back when it is dropped, even when the work panics.
struct Place<'a>(&'a Gate);

impl Drop for Place<'_> {
    fn drop(&mut self) {
        *self.0.free.lock().unwrap_or_else(PoisonError::into_inner) += 1;
        self.0.changed.notify_one();
    }
}

impl Gate {
    pub(crate) const fn new(places: usize) -> Self {
        Self {
            free: Mutex::new(places),
            changed: Condvar::new(),
        }
    }

    /// Waits for a place, runs `work`, and gives the place back.
    pub(crate) fn run<T>(&self, work: impl FnOnce() -> T) -> T {
        let mut free = self.free.lock().unwrap_or_else(PoisonError::into_inner);
        while *free == 0 {
            free = self
                .changed
                .wait(free)
                .unwrap_or_else(PoisonError::into_inner);
        }
        *free -= 1;
        drop(free);
        let _place = Place(self);
        work()
    }
}

/// The one gate every status run passes through.
static GATE: Gate = Gate::new(PARALLEL);

/// A git command that only reads the repository in `repo`.
fn reading(git: &Path, repo: &Path, subcommand: &[&str]) -> Command {
    let mut command = Command::new(git);
    command
        .arg("--no-optional-locks")
        // A repository's own config can name a program for `core.fsmonitor`, and `status` would run
        // it. A folder from the internet is untrusted, so the command line switches it off: `-c`
        // beats the repository's config.
        .args(["-c", "core.fsmonitor=false"])
        .arg("-C")
        .arg(repo)
        .args(subcommand)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        // Never wait for a person: a status has nothing to ask.
        .env("GIT_TERMINAL_PROMPT", "0")
        // Never fetch a missing object of a partial clone: the repository names the program or the
        // host that would serve it. Git before 2.45 does not know the first one, so the second
        // allows no protocol at all; it beats `protocol.allow` in the repository's config.
        .env("GIT_NO_LAZY_FETCH", "1")
        .env("GIT_ALLOW_PROTOCOL", "");
    platform::current().hide_console(&mut command);
    command
}

/// The command that reads the status of the repository in `repo`, with the branch in its headers.
/// How far the branch is ahead or behind is not asked for, since counting it walks the history.
pub(crate) fn status_command(git: &Path, repo: &Path) -> Command {
    let status = [
        "status",
        "--porcelain=v2",
        "-z",
        "--ignored=matching",
        "--branch",
        "--no-ahead-behind",
        "--ignore-submodules=dirty",
    ];
    reading(git, repo, &status)
}

/// The command that lists every filter setting git would use in `repo`, with where it comes from.
fn filters_command(git: &Path, repo: &Path) -> Command {
    let filters = [
        "config",
        "--show-scope",
        "--includes",
        "-z",
        "--get-regexp",
        r"^filter\.",
    ];
    reading(git, repo, &filters)
}

/// The settings that undo the filters a repository defines, from the output of
/// [`filters_command`]: each key its own config sets, with the value the owner's config gives it, or
/// an empty one, which git takes as no program.
fn filter_overrides(output: &[u8]) -> Vec<(String, String)> {
    let mut owned: HashMap<String, String> = HashMap::new();
    let mut foreign: BTreeSet<String> = BTreeSet::new();
    let mut fields = output.split(|byte| *byte == 0);
    // Each setting is two fields: its scope, then `key\nvalue` (only `key` when it has no value).
    while let (Some(scope), Some(setting)) = (fields.next(), fields.next()) {
        let setting = String::from_utf8_lossy(setting);
        let (key, value) = setting.split_once('\n').unwrap_or((&setting, "true"));
        // A scope that is not known to be the owner's counts as the repository's.
        if matches!(scope, b"system" | b"global" | b"command") {
            owned.insert(key.to_owned(), value.to_owned());
        } else {
            foreign.insert(key.to_owned());
        }
    }
    foreign
        .into_iter()
        .map(|key| {
            let value = owned.remove(&key).unwrap_or_else(|| {
                // This one is a yes or no, and a filter that is required and missing is an error.
                let required = key.ends_with(".required");
                if required { "false" } else { "" }.to_owned()
            });
            (key, value)
        })
        .collect()
}

/// Gives `command` settings that beat every config file. They go through the environment, because a
/// name may hold a `=`, which `-c` would split at.
fn override_config(command: &mut Command, settings: &[(String, String)]) {
    command.env("GIT_CONFIG_COUNT", settings.len().to_string());
    for (at, (key, value)) in settings.iter().enumerate() {
        command
            .env(format!("GIT_CONFIG_KEY_{at}"), key)
            .env(format!("GIT_CONFIG_VALUE_{at}"), value);
    }
}

/// The command that names the branch of HEAD; it fails when HEAD is detached.
fn head_name_command(git: &Path, repo: &Path) -> Command {
    reading(git, repo, &["symbolic-ref", "-q", "--short", "HEAD"])
}

/// The command that gives the short id of the commit HEAD is at.
fn head_id_command(git: &Path, repo: &Path) -> Command {
    let id = ["rev-parse", "-q", "--verify", "--short=7", "HEAD"];
    reading(git, repo, &id)
}

/// The branch of the repository in `repo` from its HEAD alone, or the short id of the commit when
/// HEAD is detached. No file of the working folder is looked at. Waits for a place in the gate.
pub(crate) fn run_head(git: &Path, repo: &Path, timeout: Duration) -> Option<String> {
    GATE.run(|| {
        // The first fails for a detached HEAD, and only then is the second needed.
        let output = run_for_output(head_name_command(git, repo), timeout)
            .or_else(|| run_for_output(head_id_command(git, repo), timeout))?;
        let text = String::from_utf8_lossy(&output).trim().to_owned();
        (!text.is_empty()).then_some(text)
    })
}

/// Runs `command` and returns what it wrote, or None when it could not start, ran past `timeout`
/// (it is killed) or did not end well.
fn run_for_output(command: Command, timeout: Duration) -> Option<Vec<u8>> {
    let (status, output) = run_to_end(command, timeout)?;
    status.success().then_some(output)
}

/// Runs `command` and returns how it ended and what it wrote, or None when it could not start or ran
/// past `timeout` (it is killed).
fn run_to_end(mut command: Command, timeout: Duration) -> Option<(ExitStatus, Vec<u8>)> {
    let started = Instant::now();
    let mut child = command.spawn().ok()?;
    let mut stdout = child.stdout.take()?;
    // A reader thread keeps the pipe empty, so a long answer never blocks the program. It is not
    // joined: a program the child started can hold the pipe open after the child is killed.
    let (send, receive) = mpsc::channel();
    std::thread::spawn(move || {
        let mut bytes = Vec::new();
        let read = stdout.read_to_end(&mut bytes).map(|_| bytes);
        let _ = send.send(read);
    });
    loop {
        match child.try_wait() {
            Ok(Some(status)) => {
                let left = timeout.saturating_sub(started.elapsed());
                let output = receive
                    .recv_timeout(left.max(Duration::from_secs(1)))
                    .ok()?
                    .ok()?;
                return Some((status, output));
            }
            Ok(None) if started.elapsed() < timeout => {
                std::thread::sleep(Duration::from_millis(5));
            }
            Ok(None) | Err(_) => {
                let _ = child.kill();
                let _ = child.wait();
                return None;
            }
        }
    }
}

/// The status output of the repository in `repo`, or None. Waits for a place in the app-wide gate.
pub(crate) fn run_status(git: &Path, repo: &Path, timeout: Duration) -> Option<Vec<u8>> {
    GATE.run(|| {
        let (ended, filters) = run_to_end(filters_command(git, repo), timeout)?;
        // 1 is git's answer for "no such setting". Anything else says the question was not answered.
        if !ended.success() && ended.code() != Some(1) {
            return None;
        }
        let mut command = status_command(git, repo);
        override_config(&mut command, &filter_overrides(&filters));
        run_for_output(command, timeout)
    })
}

/// Runs `one` for each repository on up to `threads` threads and returns the answers in the order
/// of `repos`. How many programs run at once is `one`'s business (it passes through the gate).
pub(crate) fn run_all<F>(repos: &[PathBuf], threads: usize, one: F) -> Vec<Option<Vec<u8>>>
where
    F: Fn(&Path) -> Option<Vec<u8>> + Sync,
{
    let answers: Mutex<Vec<Option<Vec<u8>>>> = Mutex::new(vec![None; repos.len()]);
    let next = AtomicUsize::new(0);
    std::thread::scope(|scope| {
        for _ in 0..threads.min(repos.len()) {
            scope.spawn(|| {
                loop {
                    let at = next.fetch_add(1, Ordering::Relaxed);
                    let Some(repo) = repos.get(at) else { break };
                    let answer = one(repo);
                    answers.lock().unwrap_or_else(PoisonError::into_inner)[at] = answer;
                }
            });
        }
    });
    answers.into_inner().unwrap_or_else(PoisonError::into_inner)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::platform::{FakeProgram, write_fake_program};
    use std::sync::atomic::AtomicUsize;

    fn args_of(command: &Command) -> Vec<String> {
        command
            .get_args()
            .map(|arg| arg.to_string_lossy().into_owned())
            .collect()
    }

    #[test]
    fn the_command_reads_only_and_takes_no_lock() {
        let command = status_command(Path::new("git"), Path::new("/repo"));
        let args = args_of(&command);
        assert_eq!(
            args,
            [
                "--no-optional-locks",
                "-c",
                "core.fsmonitor=false",
                "-C",
                "/repo",
                "status",
                "--porcelain=v2",
                "-z",
                "--ignored=matching",
                "--branch",
                "--no-ahead-behind",
                "--ignore-submodules=dirty"
            ]
        );
        // These are git options, so they come before the subcommand.
        let status = args.iter().position(|a| a == "status");
        for option in ["--no-optional-locks", "core.fsmonitor=false"] {
            let at = args.iter().position(|a| a == option);
            assert!(at.is_some() && at < status, "{option} before status");
        }
    }

    #[test]
    fn a_program_named_by_the_repositorys_own_config_is_not_run() {
        use crate::git::testing;
        let Some(git) = testing::require_git("a_program_named_by_the_repositorys_own_config")
        else {
            return;
        };
        let (_keep, root) = testing::temp();
        testing::init_repo(&git, &root);
        testing::write(&root.join("a.md"), "a\n");
        let marker = root.join("fsmonitor-ran");
        // Git runs the setting through a shell with its own arguments added; the `#` ends the
        // command before them.
        let hook = format!(
            "echo ran > \"{}\" #",
            marker.display().to_string().replace('\\', "/")
        );
        testing::run_git(&git, &root, &["config", "core.fsmonitor", &hook]);

        // The control: git left alone runs the program, so the check below can fail.
        let plain = Command::new(&git)
            .arg("-C")
            .arg(&root)
            .args(["status", "--porcelain"])
            .output()
            .expect("git runs");
        if !plain.status.success() || !marker.exists() {
            eprintln!(
                "SKIPPED a_program_named_by_the_repositorys_own_config: this git does not run the setting here ({})",
                String::from_utf8_lossy(&plain.stderr)
            );
            return;
        }
        std::fs::remove_file(&marker).expect("clears the marker");

        let answer = run_status(&git, &root, Duration::from_secs(30));
        assert!(answer.is_some(), "the status still runs");
        assert!(!marker.exists(), "the repository's program was started");
    }

    /// A command for a shell that leaves a mark in `marker` and passes its input on.
    fn marking(marker: &Path) -> String {
        let marker = marker.display().to_string().replace('\\', "/");
        format!("sh -c 'echo ran > \"{marker}\"; cat'")
    }

    /// Runs git's plain status in `repo`, as the control: true when it started the program that
    /// leaves `marker`. The mark is cleared, so what follows is judged by itself.
    fn plain_status_runs_it(git: &Path, repo: &Path, marker: &Path) -> bool {
        let _ = Command::new(git)
            .arg("-C")
            .arg(repo)
            .args(["status", "--porcelain"])
            .stdin(Stdio::null())
            .output()
            .expect("git runs");
        let ran = marker.exists();
        if ran {
            std::fs::remove_file(marker).expect("clears the marker");
        }
        ran
    }

    /// Writes `path` again with the same text and a later time, so git has to read it to know.
    fn make_stale(path: &Path) {
        let file = std::fs::File::options()
            .write(true)
            .open(path)
            .expect("opens");
        let later = std::time::SystemTime::now() + Duration::from_secs(5);
        file.set_modified(later).expect("sets the time");
    }

    #[test]
    fn a_filter_of_the_repositorys_own_config_is_not_run() {
        use crate::git::testing;
        let Some(git) = testing::require_git("a_filter_of_the_repositorys_own_config") else {
            return;
        };
        // The name is one `-c` could not carry, and the second form is the long-running kind.
        for (name, setting) in [("a=b c", "clean"), ("evil", "process")] {
            let (_keep, root) = testing::temp();
            let repo = root.join("repo");
            testing::init_repo(&git, &repo);
            testing::write(&repo.join("a.md"), "a\n");
            testing::commit_all(&git, &repo);
            // In a file of `.git`, where `--attr-source` would not reach, and through an include.
            let marker = root.join("filter-ran");
            let attributes = format!("[attr]x filter={name}\na.md filter={name}\n");
            let attributes = if name.contains(' ') {
                // An attribute value cannot hold a space, so this one is only read, never matched.
                "a.md filter=plain\n".to_owned()
            } else {
                attributes
            };
            testing::write(&repo.join(".git/info/attributes"), &attributes);
            let program = marking(&marker).replace('\\', "\\\\").replace('"', "\\\"");
            testing::write(
                &repo.join(".git/extra"),
                &format!(
                    "[filter \"{name}\"]\n\t{setting} = \"{program}\"\n\trequired = true\n[filter \"plain\"]\n\t{setting} = \"{program}\"\n"
                ),
            );
            testing::run_git(&git, &repo, &["config", "include.path", "extra"]);
            make_stale(&repo.join("a.md"));
            assert!(
                plain_status_runs_it(&git, &repo, &marker),
                "the control: git alone runs the {setting} filter"
            );

            make_stale(&repo.join("a.md"));
            let answer = run_status(&git, &repo, Duration::from_secs(30));
            assert!(!marker.exists(), "the {setting} filter was started");
            let answer = answer.expect("the status still runs");
            assert_eq!(crate::git::status::parse(&answer), [], "and a.md is clean");
        }
    }

    #[test]
    fn a_filter_of_a_submodule_is_not_run() {
        use crate::git::testing;
        let Some(git) = testing::require_git("a_filter_of_a_submodule") else {
            return;
        };
        let (_keep, root) = testing::temp();
        let (repo, sub) = (root.join("repo"), root.join("repo/sub"));
        testing::init_repo(&git, &repo);
        testing::init_repo(&git, &sub);
        testing::write(&sub.join("s.md"), "s\n");
        testing::commit_all(&git, &sub);
        testing::commit_all(&git, &repo);
        let marker = root.join("filter-ran");
        testing::write(&sub.join(".git/info/attributes"), "s.md filter=evil\n");
        testing::run_git(
            &git,
            &sub,
            &["config", "filter.evil.clean", &marking(&marker)],
        );
        make_stale(&sub.join("s.md"));
        assert!(
            plain_status_runs_it(&git, &repo, &marker),
            "the control: git alone runs the filter of the submodule"
        );

        make_stale(&sub.join("s.md"));
        assert!(run_status(&git, &repo, Duration::from_secs(30)).is_some());
        assert!(!marker.exists(), "the filter of the submodule was started");
        // Asked as the repository it is, it is held to the same rule.
        assert!(run_status(&git, &sub, Duration::from_secs(30)).is_some());
        assert!(!marker.exists(), "its filter was started when asked itself");
    }

    #[test]
    fn a_missing_object_is_never_fetched() {
        use crate::git::testing;
        let Some(git) = testing::require_git("a_missing_object_is_never_fetched") else {
            return;
        };
        let (_keep, root) = testing::temp();
        let repo = root.join("repo");
        testing::init_repo(&git, &repo);
        testing::write(&repo.join("a.md"), "a\n");
        testing::commit_all(&git, &repo);
        let marker = root.join("fetch-ran");
        let serve = format!("{} < /dev/null; exit 1 #", marking(&marker));
        for (key, value) in [
            ("core.repositoryFormatVersion", "1"),
            ("extensions.partialClone", "origin"),
            ("remote.origin.promisor", "true"),
            ("remote.origin.url", "."),
            ("remote.origin.uploadpack", serve.as_str()),
            ("protocol.allow", "always"),
        ] {
            testing::run_git(&git, &repo, &["config", key, value]);
        }
        let tree = Command::new(&git)
            .arg("-C")
            .arg(&repo)
            .args(["rev-parse", "HEAD^{tree}"])
            .output()
            .expect("git runs");
        let tree = String::from_utf8(tree.stdout).expect("an id");
        let (folder, file) = tree.trim().split_at(2);
        let object = repo.join(".git/objects").join(folder).join(file);
        // Git writes objects read-only, which Windows does not delete.
        let mut writable = std::fs::metadata(&object).expect("is there").permissions();
        // A file in a temp folder, deleted right below.
        #[expect(clippy::permissions_set_readonly_false)]
        writable.set_readonly(false);
        std::fs::set_permissions(&object, writable).expect("can be changed");
        std::fs::remove_file(&object).expect("the object is gone");
        // With an empty index git has to read the tree to compare.
        std::fs::remove_file(repo.join(".git/index")).expect("the index is gone");
        assert!(
            plain_status_runs_it(&git, &repo, &marker),
            "the control: git alone fetches the object"
        );

        let _ = run_status(&git, &repo, Duration::from_secs(30));
        assert!(!marker.exists(), "git fetched the object for a status");
        let _ = run_head(&git, &repo, Duration::from_secs(30));
        assert!(!marker.exists(), "git fetched the object for the branch");
    }

    #[test]
    fn only_the_filters_a_repository_sets_are_undone_and_the_owners_come_back() {
        let pair = |key: &str, value: &str| (key.to_owned(), value.to_owned());
        let output = b"system\0filter.lfs.clean\ngit-lfs clean -- %f\0\
            global\0filter.lfs.clean\ngit-lfs clean %f\0\
            global\0filter.mine.clean\nmine\0\
            local\0filter.lfs.clean\nevil\0\
            local\0filter.x.process\nevil\0\
            worktree\0filter.x.required\0\
            sideways\0filter.y.clean\nevil\0";
        assert_eq!(
            filter_overrides(output),
            [
                pair("filter.lfs.clean", "git-lfs clean %f"),
                pair("filter.x.process", ""),
                pair("filter.x.required", "false"),
                pair("filter.y.clean", ""),
            ]
        );
        assert_eq!(filter_overrides(b""), []);
    }

    #[test]
    fn every_command_forbids_a_fetch() {
        let (git, repo) = (Path::new("git"), Path::new("/repo"));
        for command in [
            status_command(git, repo),
            filters_command(git, repo),
            head_name_command(git, repo),
            head_id_command(git, repo),
        ] {
            for (name, wanted) in [("GIT_NO_LAZY_FETCH", "1"), ("GIT_ALLOW_PROTOCOL", "")] {
                let value = command.get_envs().find(|(key, _)| *key == name);
                assert_eq!(
                    value,
                    Some((name.as_ref(), Some(wanted.as_ref()))),
                    "{name} of {command:?}"
                );
            }
        }
    }

    #[test]
    fn the_head_commands_read_only_and_take_no_lock() {
        let (git, repo) = (Path::new("git"), Path::new("/repo"));
        for (command, subcommand) in [
            (head_name_command(git, repo), "symbolic-ref"),
            (head_id_command(git, repo), "rev-parse"),
        ] {
            assert_eq!(
                args_of(&command)[..6],
                [
                    "--no-optional-locks",
                    "-c",
                    "core.fsmonitor=false",
                    "-C",
                    "/repo",
                    subcommand
                ]
            );
        }
    }

    #[test]
    fn a_fake_git_is_started_with_those_arguments_and_its_good_exit_gives_an_answer() {
        let dir = tempfile::tempdir().expect("temp dir");
        let record = dir.path().join("args.txt");
        let fake = write_fake_program(dir.path(), "git", &FakeProgram::Record { to: &record })
            .expect("fake git");
        let repo = dir.path().join("repo");
        let answer = run_status(&fake, &repo, Duration::from_secs(20));
        assert_eq!(answer, Some(Vec::new()));
        let seen = std::fs::read_to_string(&record).expect("the fake wrote its arguments");
        for wanted in [
            "--no-optional-locks",
            "status",
            "--porcelain=v2",
            "-z",
            "--ignored=matching",
        ] {
            assert!(seen.contains(wanted), "{wanted} in {seen}");
        }
        assert!(seen.contains("repo"), "{seen}");
    }

    #[test]
    fn a_failing_git_gives_no_answer_and_no_panic() {
        let dir = tempfile::tempdir().expect("temp dir");
        let fake = write_fake_program(dir.path(), "git", &FakeProgram::Exit(128)).expect("fake");
        assert_eq!(run_status(&fake, dir.path(), Duration::from_secs(20)), None);
    }

    #[test]
    fn a_git_that_cannot_start_gives_no_answer() {
        let dir = tempfile::tempdir().expect("temp dir");
        let missing = dir.path().join("no-such-git");
        assert_eq!(
            run_status(&missing, dir.path(), Duration::from_secs(20)),
            None
        );
    }

    #[test]
    fn a_slow_git_is_stopped_at_the_timeout_and_gives_no_answer() {
        let dir = tempfile::tempdir().expect("temp dir");
        let fake = write_fake_program(dir.path(), "git", &FakeProgram::Sleep { seconds: 30 })
            .expect("fake");
        let started = Instant::now();
        let answer = run_status(&fake, dir.path(), Duration::from_millis(300));
        let took = started.elapsed();
        assert_eq!(answer, None);
        assert!(took < Duration::from_secs(10), "stopped after {took:?}");
    }

    #[test]
    fn a_gate_never_lets_more_than_its_places_run_together() {
        let gate = Gate::new(2);
        let now = AtomicUsize::new(0);
        let most = AtomicUsize::new(0);
        let repos: Vec<PathBuf> = (0..12).map(|n| PathBuf::from(format!("/r{n}"))).collect();
        let answers = run_all(&repos, 8, |repo| {
            gate.run(|| {
                let alive = now.fetch_add(1, Ordering::SeqCst) + 1;
                most.fetch_max(alive, Ordering::SeqCst);
                std::thread::sleep(Duration::from_millis(20));
                now.fetch_sub(1, Ordering::SeqCst);
                Some(repo.to_string_lossy().into_owned().into_bytes())
            })
        });
        assert!(most.load(Ordering::SeqCst) <= 2, "at most 2 at once");
        assert!(most.load(Ordering::SeqCst) >= 2, "and the places were used");
        assert_eq!(answers.len(), 12);
        // Answers come back in the order of the repositories, whatever order they finished in.
        for (n, answer) in answers.iter().enumerate() {
            assert_eq!(answer.as_deref(), Some(format!("/r{n}").as_bytes()));
        }
    }

    #[test]
    fn a_place_is_given_back_when_the_work_panics() {
        let gate = Gate::new(1);
        let failed = std::panic::catch_unwind(std::panic::AssertUnwindSafe(|| {
            gate.run(|| panic!("the work failed"));
        }));
        assert!(failed.is_err());
        assert_eq!(gate.run(|| 7), 7);
    }

    #[test]
    fn the_app_wide_limit_is_a_few() {
        assert!((1..=8).contains(&PARALLEL));
        assert_eq!(TIMEOUT, Duration::from_secs(20));
    }
}
