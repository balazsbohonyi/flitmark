//! The heading index: the headings of every Markdown file under the workspace roots, held in memory
//! so that `#` in Ctrl+P answers without reading a file. Beside its headings it holds each file's
//! links, for Backlinks, the link check and the link count of a heading rename.
//!
//! **One list, by full path.** A slot per file says what was read and which size and modified time
//! the file had then. What depends on the open folders (the path shown, which root a file belongs
//! to, whether an excluded folder hides it) is worked out when a search needs it and never stored,
//! so opening a folder inside another one, or removing it, reads nothing again.
//!
//! **Following the file index.** [`crate::workspace::index`] knows which files there are, and tells
//! this one: a root was added or removed, a scan ended with these files, a file changed, went or
//! moved. After a scan only files that are new, or whose size or time differ, are read. A change that
//! was reported is always read, because a file can change and keep both. The file index calls in with
//! its own lock held and nothing here calls back, so the order of the locks is always the same.
//!
//! **Tickets.** Each reason to read a file raises its slot's `wanted`. A read notes the ticket it
//! started with, and is only stored over an older one, so a slow read cannot undo a newer. A slot is
//! confirmed while the last ticket wanted is the last one done.
//!
//! **Links are held whole or not at all.** They are kept as they are written, not where they lead, so
//! a file that moves keeps them. A file there was no room for is read when its links are needed.
//!
//! **Saving.** Each root's headings and links go to a file (see [`savefile`]) a few seconds after a change and
//! when the app ends. At a launch they are loaded on a thread of this index, which does not wait for
//! the file index's scans, and the first search has them.

mod heads;
mod rank;
mod savefile;

#[cfg(test)]
mod backlinks;
#[cfg(test)]
mod cancel;
#[cfg(test)]
mod excluded;
#[cfg(test)]
mod leftover;
#[cfg(test)]
mod limits;
#[cfg(test)]
mod links;
#[cfg(test)]
mod nested;
#[cfg(test)]
mod newer;
#[cfg(test)]
mod outside;
#[cfg(test)]
mod own_writes;
#[cfg(test)]
mod random;
#[cfg(test)]
mod ranking;
#[cfg(test)]
mod reading;
#[cfg(test)]
mod rename;
#[cfg(test)]
mod testkit;
#[cfg(test)]
mod unsaved;

pub(crate) use heads::Heads;

use crate::access::display_path;
use crate::fs::encoding;
use crate::fs::exclude::{self, has_excluded_folder};
use crate::fs::kind::{FileKind, kind_of};
use crate::fs::{MAX_TEXT_BYTES, settled};
use crate::links::packed::Links;
use crate::links::walk::{Class, class_of, rest_unless_binary};
use crate::outline::workspace::{WorkspaceHeadingItem, WorkspaceHeadingsAnswer};
use crate::platform::{self, Platform as _};
use crate::workspace::index::{abs_of, millis};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::fs::{File, Metadata};
use std::ops::Bound;
use std::path::{MAIN_SEPARATOR, Path, PathBuf};
use std::sync::atomic::{AtomicU64, Ordering as Atomic};
use std::sync::{Arc, Condvar, Mutex, MutexGuard, PoisonError, RwLock, RwLockWriteGuard};
use std::time::{Duration, Instant};

/// Headings held across all files. The files past it are held short, and a search says so.
const MAX_TOTAL: usize = 500_000;

/// Links held across all files. The files past it are read when their links are needed.
const MAX_LINKS: usize = 500_000;

/// How long after a change the saved file is written, so a run of changes is one write.
const SAVE_DELAY: Duration = Duration::from_secs(5);

/// The same while files are being read, which changes the list all the time.
const SAVE_WHILE_READING: Duration = Duration::from_secs(30);

/// Threads that load, read and save. They run below normal priority.
const WORKERS: usize = 3;

/// How often a file that changes while it is read is read again at once.
const READ_TRIES: usize = 3;

/// How far the reading is.
#[cfg(feature = "perf")]
#[derive(Debug)]
pub(crate) struct Progress {
    /// Nothing is left to load or to read.
    pub(crate) quiet: bool,
    /// Files whose headings are held, of `files` there are.
    pub(crate) read: usize,
    pub(crate) files: usize,
}

/// The size and time a file had when it was read, or when the file index last looked.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub(crate) struct Stamp {
    pub(crate) size: u64,
    /// Milliseconds since the Unix epoch; zero when not known, which matches nothing.
    pub(crate) modified: i64,
}

impl Stamp {
    pub(crate) fn of(meta: &Metadata) -> Self {
        Self {
            size: meta.len(),
            modified: meta.modified().map_or(0, millis),
        }
    }

    fn matches(self, other: Self) -> bool {
        self.modified != 0 && self == other
    }
}

/// Whether all headings of a file are held.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Cut {
    No,
    /// The file has more headings than are listed for one file, or is too large to be read.
    File,
    /// There was no room left under the limit for all files.
    Total,
}

/// The links of a file.
#[derive(Clone, Debug, PartialEq, Eq)]
enum Kept {
    Held(Arc<Links>),
    /// They are not held. With how many there are, so the file is not read again before there is
    /// room for them; [`UNKNOWN`] when that was not counted.
    Left(u32),
}

/// More links than there can ever be room for.
const UNKNOWN: u32 = u32::MAX;

/// What is held of a file that was read.
#[derive(Clone, Debug, PartialEq, Eq)]
struct Content {
    heads: Arc<Heads>,
    cut: Cut,
    links: Kept,
    class: Class,
}

impl Content {
    /// Nothing, for a file that was not read to its end.
    fn unread() -> Self {
        Self {
            heads: Arc::default(),
            cut: Cut::File,
            links: Kept::Left(UNKNOWN),
            class: Class::Text,
        }
    }

    fn of(bytes: &[u8]) -> Self {
        let decoded = encoding::decode(bytes);
        let class = class_of(bytes, &decoded);
        let text = decoded.into_text();
        let (heads, cut) = Heads::of(&text);
        Self {
            heads: Arc::new(heads),
            cut: if cut { Cut::File } else { Cut::No },
            links: Links::of(&text)
                .map_or(Kept::Left(UNKNOWN), |links| Kept::Held(Arc::new(links))),
            class,
        }
    }

    fn binary() -> Self {
        Self {
            heads: Arc::default(),
            cut: Cut::No,
            links: Kept::Held(Arc::default()),
            class: Class::Binary,
        }
    }

    fn links_held(&self) -> usize {
        match &self.links {
            Kept::Held(links) => links.len(),
            Kept::Left(_) => 0,
        }
    }
}

/// What is held of a file, for the searches that go through all of them.
#[derive(Clone, Debug)]
pub(crate) struct Stored {
    pub(crate) class: Class,
    /// `None` when not all of them are held.
    pub(crate) heads: Option<Arc<Heads>>,
    /// `None` when they are not held.
    pub(crate) links: Option<Arc<Links>>,
}

/// A file's path, as it is opened and as people read it.
#[derive(Debug)]
struct Name {
    path: PathBuf,
    shown: Box<str>,
}

/// One file.
#[derive(Debug)]
struct Slot {
    name: Arc<Name>,
    /// What the file index last said the file is like.
    listed: Stamp,
    /// What the file was like when `content` was read.
    stamp: Stamp,
    /// `None` until it is read for the first time.
    content: Option<Content>,
    wanted: u64,
    done: u64,
    /// In the queue.
    queued: bool,
}

impl Slot {
    fn new(name: Name) -> Self {
        Self {
            name: Arc::new(name),
            listed: Stamp::default(),
            stamp: Stamp::default(),
            content: None,
            wanted: 0,
            done: 0,
            queued: false,
        }
    }

    fn is_confirmed(&self) -> bool {
        self.content.is_some() && self.wanted == self.done
    }

    /// How many headings and links are held of it.
    fn held(&self) -> (usize, usize) {
        self.content.as_ref().map_or((0, 0), |content| {
            (content.heads.len(), content.links_held())
        })
    }
}

#[derive(Debug)]
struct Root {
    id: u64,
    path: PathBuf,
    shown: String,
    /// `shown` with a separator at the end, and the same as keys are compared.
    lead: String,
    key_lead: String,
    /// What leads the paths shown when several folders are open.
    label: Option<String>,
    /// The saved headings were loaded, or there were none.
    loaded: bool,
    /// The saved headings held every file there was, so a search need not wait for the scan.
    whole: bool,
    /// The file index has read this folder since the launch.
    listed: bool,
    /// The file index could not read this folder. That says nothing about its files, so what is held
    /// and saved for it stays.
    unreadable: bool,
    /// The saved file is behind.
    dirty: bool,
}

impl Root {
    /// Every file is at least known by now, or never will be, so no match may mean there is none.
    fn is_known(&self) -> bool {
        self.listed || self.whole || self.unreadable
    }
}

/// The unsaved text of open documents, for the palette that is open now.
#[derive(Debug)]
struct Held {
    session: u64,
    heads: HashMap<String, Arc<Heads>>,
}

/// One file as a search reads it.
#[derive(Debug)]
struct Seen {
    name: Arc<Name>,
    heads: Arc<Heads>,
    /// The path shown.
    rel: Box<str>,
}

/// What a search reads: every file that is not hidden and was read, in the order their paths are
/// shown. Made once and kept until something changes, so typing makes it once.
#[derive(Debug)]
struct View {
    files: Vec<Seen>,
    headings: usize,
    /// Files that are not hidden, read or not.
    known: usize,
    /// Some headings are still to be read.
    reading: bool,
    /// Some headings were left out.
    cut: bool,
    /// The exclusion list it was made with.
    excluded: u64,
}

#[derive(Debug)]
enum Job {
    Load(u64),
    Read {
        key: String,
        ticket: u64,
        name: Arc<Name>,
    },
    Save,
}

#[derive(Debug, Default)]
struct State {
    files: BTreeMap<String, Slot>,
    roots: Vec<Root>,
    /// Headings in all slots.
    total: usize,
    max_total: usize,
    /// Links in all slots.
    links: usize,
    max_links: usize,
    next_ticket: u64,
    next_root: u64,
    queue: VecDeque<String>,
    loads: VecDeque<u64>,
    /// Loads waiting or running. Nothing is read or saved meanwhile: what is loaded need not be.
    loading: usize,
    /// Reads running.
    active: usize,
    dirty_since: Option<Instant>,
    /// Saved files to delete after the next save, which holds their headings by then.
    outdated: Vec<String>,
    dir: Option<PathBuf>,
    /// Changes with everything a view is made of.
    version: u64,
    view: Option<Arc<View>>,
    held: Option<Held>,
    threads: usize,
    /// Tests run the jobs themselves.
    by_hand: bool,
    stopping: bool,
}

/// The part of a key range that lies below a folder.
fn lead_of(text: &str) -> String {
    if text.ends_with(MAIN_SEPARATOR) {
        text.to_owned()
    } else {
        format!("{text}{MAIN_SEPARATOR}")
    }
}

/// A path below a root as it is shown, with `/` between the parts.
fn with_slashes(rel: &str) -> String {
    if MAIN_SEPARATOR == '/' {
        rel.to_owned()
    } else {
        rel.replace(MAIN_SEPARATOR, "/")
    }
}

fn is_markdown(path: &Path) -> bool {
    kind_of(path) == FileKind::Markdown
}

impl State {
    /// The innermost root that holds the file with this key.
    fn owner(&self, key: &str) -> Option<&Root> {
        self.roots
            .iter()
            .filter(|root| key.starts_with(&root.key_lead))
            .max_by_key(|root| root.key_lead.len())
    }

    fn owner_id(&self, key: &str) -> Option<u64> {
        self.owner(key).map(|root| root.id)
    }

    fn root_mut(&mut self, id: u64) -> Option<&mut Root> {
        self.roots.iter_mut().find(|root| root.id == id)
    }

    /// Whether an excluded folder below its root hides this file.
    fn is_hidden(&self, key: &str) -> bool {
        self.owner(key)
            .is_some_and(|root| has_excluded_folder(&with_slashes(&key[root.key_lead.len()..])))
    }

    /// The keys below a folder that the root `owner` holds itself.
    fn keys_below(&self, key_lead: &str, owner: Option<u64>) -> Vec<String> {
        self.files
            .range::<str, _>((Bound::Included(key_lead), Bound::Unbounded))
            .take_while(|(key, _)| key.starts_with(key_lead))
            .filter(|(key, _)| self.owner_id(key) == owner)
            .map(|(key, _)| key.clone())
            .collect()
    }

    /// What a search reads is no longer what the last view holds.
    fn stale(&mut self) {
        self.version += 1;
        self.view = None;
    }

    fn mark_dirty(&mut self, key: &str) {
        if let Some(id) = self.owner_id(key)
            && let Some(root) = self.root_mut(id)
        {
            root.dirty = true;
            self.dirty_since.get_or_insert_with(Instant::now);
        }
    }

    /// What a slot held no longer counts.
    fn let_go(&mut self, slot: &Slot) {
        let (heads, links) = slot.held();
        self.total -= heads;
        self.links -= links;
    }

    fn drop_file(&mut self, key: &str) {
        if let Some(slot) = self.files.remove(key) {
            self.let_go(&slot);
            self.mark_dirty(key);
            self.stale();
        }
    }

    /// Asks for a file to be read, once more if it is being read now.
    fn want(&mut self, key: &str) {
        self.next_ticket += 1;
        let ticket = self.next_ticket;
        let Some(slot) = self.files.get_mut(key) else {
            return;
        };
        slot.wanted = ticket;
        if !slot.queued {
            slot.queued = true;
            self.queue.push_back(key.to_owned());
        }
    }

    /// Makes sure there is a slot for a file.
    fn slot(&mut self, key: &str, path: &Path) -> &mut Slot {
        if !self.files.contains_key(key) {
            self.stale();
        }
        self.files.entry(key.to_owned()).or_insert_with(|| {
            Slot::new(Name {
                path: path.to_path_buf(),
                shown: display_path(path).into_boxed_str(),
            })
        })
    }

    /// Takes in what the file index says about a file, and reads it when that is news.
    fn offer(&mut self, key: &str, path: &Path, stamp: Stamp) {
        let slot = self.slot(key, path);
        slot.listed = stamp;
        let known = slot.is_confirmed() && slot.stamp.matches(stamp);
        if !known && !slot.queued {
            self.want(key);
        }
    }

    /// Stores what a file holds: as many headings as there is room for, and its links if there is
    /// room for all of them.
    fn store(&mut self, key: &str, stamp: Stamp, mut content: Content, ticket: u64) {
        let Some(slot) = self.files.get_mut(key) else {
            return;
        };
        let (heads_before, links_before) = slot.held();
        let room = self.max_total.saturating_sub(self.total - heads_before);
        if content.heads.len() > room {
            content.heads = Arc::new(content.heads.first(room));
            content.cut = Cut::Total;
        }
        let room = self.max_links.saturating_sub(self.links - links_before);
        if content.links_held() > room {
            content.links = Kept::Left(u32::try_from(content.links_held()).unwrap_or(UNKNOWN));
        }
        let shows_same = slot
            .content
            .as_ref()
            .is_some_and(|before| before.cut == content.cut && before.heads == content.heads);
        let saves_same = slot.stamp == stamp && slot.content.as_ref() == Some(&content);
        self.total = self.total - heads_before + content.heads.len();
        self.links = self.links - links_before + content.links_held();
        slot.content = Some(content);
        slot.stamp = stamp;
        slot.done = ticket;
        if !shows_same {
            self.stale();
        }
        if !saves_same {
            self.mark_dirty(key);
        }
    }

    /// Reads the files that were held short again, once there is room.
    fn fill_room(&mut self) {
        let more_heads = self.total < self.max_total;
        let mut room = self.max_links.saturating_sub(self.links);
        if !more_heads && room == 0 {
            return;
        }
        let short: Vec<String> = self
            .files
            .iter()
            .filter(|(_, slot)| {
                let Some(content) = slot.content.as_ref().filter(|_| !slot.queued) else {
                    return false;
                };
                let fits = match content.links {
                    Kept::Left(links) if links as usize <= room => {
                        room -= links as usize;
                        true
                    }
                    _ => false,
                };
                fits || (more_heads && content.cut == Cut::Total)
            })
            .map(|(key, _)| key.clone())
            .collect();
        for key in short {
            self.want(&key);
        }
    }

    /// When the next save is due.
    fn save_due(&self) -> Option<Instant> {
        self.dir.as_ref()?;
        let delay = if self.queue.is_empty() && self.active == 0 {
            SAVE_DELAY
        } else {
            SAVE_WHILE_READING
        };
        self.dirty_since.map(|since| since + delay)
    }

    fn next_job(&mut self) -> Option<Job> {
        if let Some(id) = self.loads.pop_front() {
            return Some(Job::Load(id));
        }
        if self.loading > 0 {
            return None;
        }
        if self.save_due().is_some_and(|at| at <= Instant::now()) {
            // Taken here, so one worker saves and the others go on.
            self.dirty_since = None;
            return Some(Job::Save);
        }
        while let Some(key) = self.queue.pop_front() {
            let Some(slot) = self.files.get_mut(&key).filter(|slot| slot.queued) else {
                continue;
            };
            slot.queued = false;
            if slot.wanted == slot.done {
                continue;
            }
            self.active += 1;
            return Some(Job::Read {
                ticket: slot.wanted,
                name: Arc::clone(&slot.name),
                key,
            });
        }
        None
    }
}

/// What reading a file gave.
#[derive(Debug)]
struct Read {
    stamp: Stamp,
    content: Content,
}

/// Reads the headings and links of a file. One that cannot be read has none and a stamp that matches
/// nothing, so the next scan has it read again.
fn read_file(path: &Path) -> Read {
    let mut last = Read {
        stamp: Stamp::default(),
        content: Content::binary(),
    };
    for _ in 0..READ_TRIES {
        let Ok((before, after, bytes)) = settled(|| {
            let mut file = File::open(path)?;
            let before = Stamp::of(&file.metadata()?);
            if before.size > MAX_TEXT_BYTES {
                return Ok((before, before, None));
            }
            let bytes = rest_unless_binary(&mut file)?;
            Ok((before, Stamp::of(&file.metadata()?), Some(bytes)))
        }) else {
            return last;
        };
        last.content = match bytes {
            None => Content::unread(),
            Some(None) => Content::binary(),
            Some(Some(bytes)) => Content::of(&bytes),
        };
        if before == after {
            last.stamp = before;
            return last;
        }
    }
    last
}

#[derive(Debug)]
struct Shared {
    ignore_case: bool,
    state: Mutex<State>,
    /// Rings when there is a job, and when the app is done with the index.
    work: Condvar,
    /// Held while saved files are written or deleted, so a root removed during a write cannot leave
    /// its file behind. Always taken before `state`.
    io: Mutex<()>,
    /// Shared by the workers while each has a file open, and taken whole by [`HeadingIndex::pause`].
    /// A worker takes it before `state` and never while it holds another lock.
    reading: RwLock<()>,
    /// The search that may go on; any other stops.
    newest: AtomicU64,
}

impl Shared {
    fn lock(&self) -> MutexGuard<'_, State> {
        self.state.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn lock_io(&self) -> MutexGuard<'_, ()> {
        self.io.lock().unwrap_or_else(PoisonError::into_inner)
    }

    fn key_of(&self, shown: &str) -> String {
        if self.ignore_case {
            shown.to_lowercase()
        } else {
            shown.to_owned()
        }
    }

    fn key(&self, path: &Path) -> String {
        self.key_of(&display_path(path))
    }

    /// Wakes the workers for what was just asked, starting them the first time.
    fn ring(self: &Arc<Self>, mut st: MutexGuard<'_, State>) {
        if st.by_hand {
            return;
        }
        let idle = st.queue.is_empty() && st.loads.is_empty() && st.dirty_since.is_none();
        while !idle && st.threads < WORKERS {
            let shared = Arc::clone(self);
            let started = std::thread::Builder::new()
                .name("flitmark-headings".into())
                .spawn(move || shared.work());
            if started.is_err() {
                break;
            }
            st.threads += 1;
        }
        drop(st);
        self.work.notify_all();
    }

    fn work(&self) {
        platform::current().lower_thread_priority();
        let mut st = self.lock();
        while !st.stopping {
            if let Some(job) = st.next_job() {
                drop(st);
                self.run(job);
                st = self.lock();
                continue;
            }
            let wait = st
                .save_due()
                .filter(|_| st.loading == 0)
                .map(|at| at.saturating_duration_since(Instant::now()));
            st = match wait {
                Some(wait) => {
                    self.work
                        .wait_timeout(st, wait)
                        .unwrap_or_else(PoisonError::into_inner)
                        .0
                }
                None => self.work.wait(st).unwrap_or_else(PoisonError::into_inner),
            };
        }
    }

    fn run(&self, job: Job) {
        match job {
            Job::Load(id) => {
                self.load(id);
                // The others wait for the last load.
                self.work.notify_all();
            }
            Job::Read { key, ticket, name } => {
                let open = self.reading.read().unwrap_or_else(PoisonError::into_inner);
                self.read(&key, ticket, &name.path);
                drop(open);
                let mut st = self.lock();
                st.active -= 1;
                let quiet = st.active == 0 && st.queue.is_empty();
                drop(st);
                if quiet {
                    // The save is due sooner now.
                    self.work.notify_all();
                }
            }
            Job::Save => self.save(),
        }
    }

    /// Reads a file and stores what it holds, unless a later read already did.
    fn read(&self, key: &str, ticket: u64, path: &Path) {
        // Any file on the disk comes through here. One that the scan trips over must not end the
        // thread, which would leave the index reading for ever.
        let read = std::panic::catch_unwind(|| read_file(path)).unwrap_or(Read {
            stamp: Stamp::default(),
            content: Content::unread(),
        });
        let mut st = self.lock();
        if st.files.get(key).is_some_and(|slot| ticket > slot.done) {
            st.store(key, read.stamp, read.content, ticket);
        }
    }

    /// Fills a root from its saved file. What was read since the launch is newer and stays.
    fn load(&self, id: u64) {
        let (dir, root) = {
            let mut st = self.lock();
            let dir = st.dir.clone();
            let root = st
                .root_mut(id)
                .map(|root| (root.shown.clone(), root.path.clone(), root.lead.clone()));
            (dir, root)
        };
        let loaded = dir
            .zip(root)
            .and_then(|(dir, (shown, path, lead))| {
                savefile::load(&dir, &shown).map(|loaded| (loaded, path, lead))
            })
            .map(|(loaded, path, lead)| {
                let files: Vec<(String, Name, savefile::Saved)> = loaded
                    .files
                    .into_iter()
                    .map(|saved| {
                        let below = if MAIN_SEPARATOR == '/' {
                            saved.rel.clone()
                        } else {
                            saved.rel.replace('/', "\\")
                        };
                        let shown = format!("{lead}{below}");
                        let name = Name {
                            path: abs_of(&path, &saved.rel),
                            shown: shown.as_str().into(),
                        };
                        (self.key_of(&shown), name, saved)
                    })
                    .collect();
                (files, loaded.complete)
            });
        let mut st = self.lock();
        st.loading -= 1;
        let (files, complete) = loaded.unwrap_or_default();
        let Some(root) = st.root_mut(id) else { return };
        root.loaded = true;
        root.whole |= complete;
        let (listed, was_dirty) = (root.listed, root.dirty);
        for (key, name, saved) in files {
            // A folder opened inside this one since has a list of its own.
            if st.owner_id(&key) != Some(id) {
                continue;
            }
            let fits = match st.files.get(&key) {
                Some(slot) => slot.content.is_none() && saved.stamp.matches(slot.listed),
                // Once the folder was read, a file that is not in the list is gone.
                None => !listed,
            };
            if !fits {
                continue;
            }
            let slot = st
                .files
                .entry(key.clone())
                .or_insert_with(|| Slot::new(name));
            let ticket = slot.wanted;
            st.store(&key, saved.stamp, saved.content, ticket);
        }
        // What was just loaded is what the file holds; nothing needs writing for it.
        if !listed && let Some(root) = st.root_mut(id) {
            root.dirty = was_dirty;
        }
        st.stale();
    }

    /// Writes the saved file of every root that is behind it, and deletes the outdated ones.
    fn save(&self) {
        let _io = self.lock_io();
        let (dir, due, outdated) = {
            let mut st = self.lock();
            let Some(dir) = st.dir.clone() else { return };
            st.dirty_since = None;
            let due: Vec<(u64, String, bool, Vec<savefile::Saved>)> = st
                .roots
                .iter()
                // Before its file was loaded, a root has less than the file does.
                .filter(|root| root.dirty && root.loaded)
                .map(|root| {
                    let (files, complete) = saved_files(&st, root);
                    (root.id, root.shown.clone(), complete, files)
                })
                .collect();
            for (id, ..) in &due {
                if let Some(root) = st.root_mut(*id) {
                    root.dirty = false;
                }
            }
            if st.roots.iter().any(|root| root.dirty) {
                st.dirty_since = Some(Instant::now());
            }
            (dir, due, std::mem::take(&mut st.outdated))
        };
        for (id, shown, complete, files) in due {
            if savefile::save(&dir, &shown, complete, &files).is_err() {
                let mut st = self.lock();
                if let Some(root) = st.root_mut(id) {
                    root.dirty = true;
                    st.dirty_since.get_or_insert_with(Instant::now);
                }
            }
        }
        for shown in outdated {
            if !self.lock().roots.iter().any(|root| root.shown == shown) {
                savefile::delete(&dir, &shown);
            }
        }
    }

    /// What a search reads now.
    fn view(&self) -> Arc<View> {
        struct Found {
            name: Arc<Name>,
            heads: Option<Arc<Heads>>,
            cut: bool,
            root: usize,
        }
        let excluded = exclude::signature();
        let (version, found, roots, waiting) = {
            let st = self.lock();
            if let Some(view) = st.view.as_ref().filter(|view| view.excluded == excluded) {
                return Arc::clone(view);
            }
            let mut order: Vec<(usize, &Root)> = st.roots.iter().enumerate().collect();
            order.sort_by_key(|(_, root)| std::cmp::Reverse(root.key_lead.len()));
            let held = st.held.as_ref();
            let found: Vec<Found> = st
                .files
                .iter()
                .filter_map(|(key, slot)| {
                    let (root, _) = order
                        .iter()
                        .find(|(_, root)| key.starts_with(&root.key_lead))?;
                    let unsaved = held.and_then(|held| held.heads.get(key));
                    let read = slot.content.as_ref();
                    Some(Found {
                        name: Arc::clone(&slot.name),
                        heads: unsaved.or(read.map(|content| &content.heads)).cloned(),
                        cut: unsaved.is_none() && read.is_some_and(|read| read.cut != Cut::No),
                        root: *root,
                    })
                })
                .collect();
            let several = st.roots.len() > 1;
            let roots: Vec<(usize, String)> = st
                .roots
                .iter()
                .map(|root| {
                    let label = root.label.as_ref().filter(|_| several);
                    (
                        root.lead.len(),
                        label.map_or_else(String::new, |label| format!("{label}/")),
                    )
                })
                .collect();
            let waiting = st.roots.iter().any(|root| !root.is_known());
            (st.version, found, roots, waiting)
        };
        let mut view = View {
            files: Vec::with_capacity(found.len()),
            headings: 0,
            known: 0,
            reading: waiting,
            cut: false,
            excluded,
        };
        for file in found {
            let (lead, label) = &roots[file.root];
            let below = with_slashes(file.name.shown.get(*lead..).unwrap_or(&file.name.shown));
            if has_excluded_folder(&below) {
                continue;
            }
            view.known += 1;
            view.cut |= file.cut;
            let Some(heads) = file.heads else {
                view.reading = true;
                continue;
            };
            view.headings += heads.len();
            view.files.push(Seen {
                name: file.name,
                heads,
                rel: format!("{label}{below}").into_boxed_str(),
            });
        }
        view.files.sort_by(|a, b| {
            a.rel
                .cmp(&b.rel)
                .then_with(|| a.name.shown.cmp(&b.name.shown))
        });
        let view = Arc::new(view);
        let mut st = self.lock();
        if st.version == version {
            st.view = Some(Arc::clone(&view));
        }
        view
    }
}

/// What is saved for a root, and whether that is every file it has. A file whose newest content is
/// not read yet is left out, so the next launch reads it.
fn saved_files(st: &State, root: &Root) -> (Vec<savefile::Saved>, bool) {
    let mut complete = root.listed;
    let mut files = Vec::new();
    for (key, slot) in st
        .files
        .range::<str, _>((Bound::Included(root.key_lead.as_str()), Bound::Unbounded))
        .take_while(|(key, _)| key.starts_with(&root.key_lead))
    {
        if st.owner_id(key) != Some(root.id) {
            continue;
        }
        let rel = slot.name.shown.get(root.lead.len()..);
        match (&slot.content, rel) {
            (Some(content), Some(rel)) if slot.is_confirmed() && slot.stamp.modified != 0 => {
                files.push(savefile::Saved {
                    rel: with_slashes(rel),
                    stamp: slot.stamp,
                    content: content.clone(),
                });
            }
            _ => complete = false,
        }
    }
    (files, complete)
}

/// The heading index the app keeps.
#[derive(Debug)]
pub(crate) struct HeadingIndex {
    shared: Arc<Shared>,
}

impl Drop for HeadingIndex {
    fn drop(&mut self) {
        self.shared.lock().stopping = true;
        self.shared.work.notify_all();
    }
}

impl HeadingIndex {
    pub(crate) fn new(ignore_case: bool) -> Self {
        Self {
            shared: Arc::new(Shared {
                ignore_case,
                state: Mutex::new(State {
                    max_total: MAX_TOTAL,
                    max_links: MAX_LINKS,
                    ..State::default()
                }),
                work: Condvar::new(),
                io: Mutex::new(()),
                reading: RwLock::new(()),
                newest: AtomicU64::new(0),
            }),
        }
    }

    /// Where the headings are saved. Without it they live in memory only.
    pub(crate) fn set_dir(&self, dir: PathBuf) {
        self.shared.lock().dir = Some(dir);
    }

    // ---- what the file index says ------------------------------------------------------

    /// A folder was opened: loads what was saved for it.
    pub(super) fn add_root(&self, path: &Path) {
        let shown = display_path(path);
        let key = self.shared.key_of(&shown);
        let mut st = self.shared.lock();
        if st.roots.iter().any(|root| root.key_lead == lead_of(&key)) {
            return;
        }
        // A folder inside an open one has been read with it, unless it was excluded there.
        let read_with_it = !st.is_hidden(&format!("{}file", lead_of(&key)));
        let outer = st.owner(&key).map(|root| {
            let (listed, whole) = (root.listed, root.whole);
            (root.id, read_with_it && listed, read_with_it && whole)
        });
        let (id, saves) = (st.next_root, st.dir.is_some());
        st.next_root += 1;
        st.roots.push(Root {
            id,
            path: path.to_path_buf(),
            lead: lead_of(&shown),
            key_lead: lead_of(&key),
            label: path
                .file_name()
                .map(|name| name.to_string_lossy().into_owned()),
            shown,
            loaded: !saves,
            whole: outer.is_some_and(|(_, _, whole)| whole),
            listed: outer.is_some_and(|(_, listed, _)| listed),
            unreadable: false,
            dirty: false,
        });
        if let Some((outer, ..)) = outer {
            // Its files are saved with the new root from now on.
            for id in [id, outer] {
                if let Some(root) = st.root_mut(id) {
                    root.dirty = true;
                }
            }
            st.dirty_since.get_or_insert_with(Instant::now);
        }
        if saves {
            st.loads.push_back(id);
            st.loading += 1;
        }
        st.stale();
        self.shared.ring(st);
    }

    /// A folder was closed. Its files stay with the open folder around it, if there is one.
    pub(super) fn remove_root(&self, path: &Path) {
        let key_lead = lead_of(&self.shared.key(path));
        let mut st = self.shared.lock();
        let Some(at) = st.roots.iter().position(|root| root.key_lead == key_lead) else {
            return;
        };
        let root = st.roots.remove(at);
        let outer = st.owner_id(&key_lead);
        for key in st.keys_below(&key_lead, None) {
            st.drop_file(&key);
        }
        if let Some(outer) = outer.and_then(|id| st.root_mut(id)) {
            outer.dirty = true;
            st.dirty_since.get_or_insert_with(Instant::now);
            st.outdated.push(root.shown.clone());
        }
        st.fill_room();
        st.stale();
        let dir = st.dir.clone();
        self.shared.ring(st);
        if outer.is_none()
            && let Some(dir) = dir
        {
            let _io = self.shared.lock_io();
            savefile::delete(&dir, &root.shown);
        }
    }

    /// The Markdown files below `folder` are these, and no others. `whole_root` when that is
    /// everything the root holds, after a scan.
    pub(super) fn listed(&self, folder: &Path, files: Vec<(PathBuf, Stamp)>, whole_root: bool) {
        let files: Vec<(String, PathBuf, Stamp)> = files
            .into_iter()
            .map(|(path, stamp)| (self.shared.key(&path), path, stamp))
            .collect();
        let seen: HashSet<&str> = files.iter().map(|(key, ..)| key.as_str()).collect();
        let key_lead = lead_of(&self.shared.key(folder));
        let mut st = self.shared.lock();
        // The folder itself for a root, which its own lead does not hold.
        let owner = st
            .roots
            .iter()
            .find(|root| root.key_lead == key_lead)
            .map(|root| root.id)
            .or_else(|| st.owner_id(&key_lead));
        if owner.is_none() {
            return;
        }
        // Files an excluded folder hides are in no list, but they were read: they stay, so taking
        // the folder off the list again reads nothing. Not when they would fill the index.
        let keeps_hidden = st.total <= st.max_total / 2 && st.links <= st.max_links / 2;
        for key in st.keys_below(&key_lead, owner) {
            let kept = keeps_hidden && st.is_hidden(&key);
            if !kept && !seen.contains(key.as_str()) {
                st.drop_file(&key);
            }
        }
        for (key, path, stamp) in &files {
            st.offer(key, path, *stamp);
        }
        if whole_root {
            self.scanned(&mut st, owner);
        }
        self.shared.ring(st);
    }

    /// A folder could not be read: what is held for it stays, and nothing more is to be waited for.
    pub(super) fn unreadable(&self, folder: &Path) {
        let key_lead = lead_of(&self.shared.key(folder));
        let mut st = self.shared.lock();
        if let Some(root) = st.roots.iter_mut().find(|root| root.key_lead == key_lead) {
            root.unreadable = true;
            st.stale();
        }
    }

    fn scanned(&self, st: &mut State, id: Option<u64>) {
        if let Some(root) = id.and_then(|id| st.root_mut(id))
            && !root.listed
        {
            root.listed = true;
            root.dirty |= !root.whole;
            if root.dirty {
                st.dirty_since.get_or_insert_with(Instant::now);
            }
            st.stale();
        }
        st.fill_room();
    }

    /// A Markdown file has a place in the list it did not have, with nothing said about a change.
    pub(super) fn offered(&self, path: &Path, stamp: Stamp) {
        let key = self.shared.key(path);
        let mut st = self.shared.lock();
        if st.owner(&key).is_some() {
            st.offer(&key, path, stamp);
        }
        self.shared.ring(st);
    }

    /// A Markdown file was made or changed: reads it, whatever its size and time say.
    pub(super) fn touched(&self, path: &Path, stamp: Stamp) {
        let key = self.shared.key(path);
        let mut st = self.shared.lock();
        if st.owner(&key).is_none() {
            return;
        }
        st.slot(&key, path).listed = stamp;
        st.want(&key);
        self.shared.ring(st);
    }

    /// A file or a folder is gone, or is no Markdown file any more.
    pub(super) fn removed(&self, path: &Path) {
        let key = self.shared.key(path);
        let mut st = self.shared.lock();
        let owner = st.owner_id(&key);
        for below in st.keys_below(&lead_of(&key), owner) {
            st.drop_file(&below);
        }
        st.drop_file(&key);
        st.fill_room();
        self.shared.ring(st);
    }

    /// A file or a folder has a new place. Its headings go along.
    pub(super) fn moved(&self, from: &Path, to: &Path) {
        let (from_shown, to_shown) = (display_path(from), display_path(to));
        let from_key = self.shared.key_of(&from_shown);
        let mut st = self.shared.lock();
        let owner = st.owner_id(&from_key);
        let mut keys = st.keys_below(&lead_of(&from_key), owner);
        if st.files.contains_key(&from_key) {
            keys.push(from_key);
        }
        let taken: Vec<Slot> = keys
            .iter()
            .filter_map(|key| {
                st.mark_dirty(key);
                st.files.remove(key)
            })
            .collect();
        for mut slot in taken {
            st.let_go(&slot);
            let Some(rest) = slot.name.shown.get(from_shown.len()..) else {
                continue;
            };
            let shown = format!("{to_shown}{rest}");
            let mut path = to.to_path_buf();
            path.extend(rest.split(MAIN_SEPARATOR).filter(|part| !part.is_empty()));
            let key = self.shared.key_of(&shown);
            if st.owner(&key).is_none() || !is_markdown(&path) {
                continue;
            }
            st.drop_file(&key);
            let waits = slot.wanted != slot.done;
            slot.queued = false;
            slot.name = Arc::new(Name {
                path,
                shown: shown.into_boxed_str(),
            });
            let (heads, links) = slot.held();
            st.total += heads;
            st.links += links;
            st.files.insert(key.clone(), slot);
            st.mark_dirty(&key);
            if waits {
                st.want(&key);
            }
        }
        st.stale();
        self.shared.ring(st);
    }

    /// Something was reported about these files: reads again the ones that are held.
    pub(super) fn reread<'a>(&self, paths: impl Iterator<Item = &'a Path>) {
        let keys: Vec<String> = paths.map(|path| self.shared.key(path)).collect();
        let mut st = self.shared.lock();
        for key in keys {
            st.want(&key);
        }
        self.shared.ring(st);
    }

    /// Waits for the files the workers are reading right now, and keeps them from opening another
    /// while the answer is held. Windows moves and deletes no folder that has an open file in it.
    pub(crate) fn pause(&self) -> RwLockWriteGuard<'_, ()> {
        self.shared
            .reading
            .write()
            .unwrap_or_else(PoisonError::into_inner)
    }

    // ---- what Flitmark wrote -----------------------------------------------------------

    /// Flitmark wrote this file: reads it now, on this thread, so the next search has it. The file
    /// index and the watcher are not asked, since neither needs to have seen the write yet.
    pub(crate) fn wrote(&self, path: &Path) {
        if !is_markdown(path) {
            return;
        }
        let key = self.shared.key(path);
        let ticket = {
            let mut st = self.shared.lock();
            if st.owner(&key).is_none() || (st.is_hidden(&key) && !st.files.contains_key(&key)) {
                return;
            }
            st.next_ticket += 1;
            let ticket = st.next_ticket;
            st.slot(&key, path).wanted = ticket;
            ticket
        };
        self.shared.read(&key, ticket, path);
        self.shared.ring(self.shared.lock());
    }

    // ---- searching ---------------------------------------------------------------------

    /// Holds the unsaved text of open documents until [`Self::end`]. The palette calls it once, as
    /// it opens.
    pub(crate) fn begin(&self, session: u64, unsaved: &[(PathBuf, String)]) {
        let heads = unsaved
            .iter()
            .map(|(path, text)| (self.shared.key(path), Arc::new(Heads::of(text).0)))
            .collect();
        let mut st = self.shared.lock();
        // Two openings can arrive out of order; the numbers grow, and the newest one counts.
        if st.held.as_ref().is_none_or(|held| held.session <= session) {
            st.held = Some(Held { session, heads });
            st.stale();
        }
    }

    /// The palette that called [`Self::begin`] with this number closed.
    pub(crate) fn end(&self, session: u64) {
        let mut st = self.shared.lock();
        if st.held.as_ref().is_some_and(|held| held.session == session) {
            st.held = None;
            st.stale();
        }
    }

    /// Makes room for a new search: any search before it stops. Returns its number.
    pub(crate) fn begin_search(&self) -> u64 {
        self.shared.newest.fetch_add(1, Atomic::Relaxed) + 1
    }

    /// The best `limit` headings for what was typed, from what is held. Reads no file. `None` when
    /// another search began since `search` did.
    pub(crate) fn search(
        &self,
        search: u64,
        query: &str,
        limit: usize,
    ) -> Option<WorkspaceHeadingsAnswer> {
        let stop = || self.shared.newest.load(Atomic::Relaxed) != search;
        if stop() {
            return None;
        }
        let view = self.shared.view();
        let wanted = rank::letters(query);
        let ranked = rank::rank(
            view.files.len(),
            |at| (&*view.files[at].rel, &*view.files[at].heads),
            view.headings,
            &wanted,
            limit.clamp(1, 200),
            &stop,
        )?;
        let items = ranked
            .hits
            .iter()
            .filter_map(|hit| {
                let file = view.files.get(hit.file as usize)?;
                let head = file.heads.get(hit.head as usize)?;
                Some(WorkspaceHeadingItem {
                    path: file.name.shown.to_string(),
                    rel: file.rel.to_string(),
                    line: head.line,
                    level: head.level,
                    text: head.text.to_owned(),
                    slug: head.slug.to_owned(),
                    matches: if hit.in_text {
                        rank::matched_units(head.text, &wanted)
                    } else {
                        Vec::new()
                    },
                })
            })
            .collect();
        Some(WorkspaceHeadingsAnswer {
            items,
            total: ranked.total,
            truncated: view.cut,
            reading: view.reading,
            files_read: view.files.len(),
            files: view.known,
        })
    }

    /// What is held of these files, whose sizes and times are `stamps` now: only of a file that was
    /// read as it is and does not wait to be read again. `None` says nothing about the file. One
    /// that turns out to have changed is read again in the background.
    pub(crate) fn stored(&self, paths: &[&Path], stamps: &[Option<Stamp>]) -> Vec<Option<Stored>> {
        let keys: Vec<String> = paths.iter().map(|path| self.shared.key(path)).collect();
        let mut stale: Vec<&str> = Vec::new();
        let mut st = self.shared.lock();
        let found = keys
            .iter()
            .zip(stamps)
            .map(|(key, stamp)| {
                let stamp = (*stamp)?;
                let slot = st.files.get(key).filter(|slot| slot.is_confirmed())?;
                if !slot.stamp.matches(stamp) {
                    stale.push(key);
                    return None;
                }
                let content = slot.content.as_ref()?;
                Some(Stored {
                    class: content.class,
                    heads: (content.cut == Cut::No).then(|| Arc::clone(&content.heads)),
                    links: match &content.links {
                        Kept::Held(links) => Some(Arc::clone(links)),
                        Kept::Left(_) => None,
                    },
                })
            })
            .collect();
        if !stale.is_empty() {
            for key in stale {
                st.want(key);
            }
            self.shared.ring(st);
        }
        found
    }

    // ---- saving ------------------------------------------------------------------------

    /// Writes what is not saved yet, now.
    pub(crate) fn flush(&self) {
        self.shared.save();
    }

    /// Deletes the saved headings of folders that are not in the workspace: `listed` are the ones
    /// the last run had, whether they could be opened or not.
    pub(crate) fn sweep(&self, listed: &[String]) {
        let _io = self.shared.lock_io();
        let (dir, open) = {
            let st = self.shared.lock();
            let open: Vec<String> = st.roots.iter().map(|root| root.shown.clone()).collect();
            (st.dir.clone(), open)
        };
        if let Some(dir) = dir {
            savefile::sweep(&dir, listed.iter().chain(&open).map(String::as_str));
        }
    }

    /// How far the reading is.
    #[cfg(feature = "perf")]
    pub(crate) fn progress(&self) -> Progress {
        let st = self.shared.lock();
        Progress {
            quiet: st.loading == 0
                && st.active == 0
                && st.queue.is_empty()
                && st.roots.iter().all(|root| root.listed || root.unreadable),
            read: st
                .files
                .values()
                .filter(|slot| slot.content.is_some())
                .count(),
            files: st.files.len(),
        }
    }
}
