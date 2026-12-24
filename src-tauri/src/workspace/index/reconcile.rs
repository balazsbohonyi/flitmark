//! ISC-284: a root answers from its cache at once and is corrected by the walk that follows; a
//! change made during the walk survives it.

use super::testkit::*;
use super::*;

#[test]
fn a_root_answers_from_its_cache_before_the_walk_and_is_corrected_after() {
    let dir = tree(&["a.md", "b.md"]);
    let root = root(&dir);
    let cache = tempfile::tempdir().expect("a temp dir");

    let first = index();
    first.set_cache_dir(cache.path().to_path_buf());
    first.add_root_now(&root);
    first.flush_cache();
    drop(first);

    // The disk moves on while the app is closed.
    remove(&root, "b.md");
    put(&root, "c.md", "x");

    let second = index();
    second.set_cache_dir(cache.path().to_path_buf());
    second.register_only(&root);
    assert!(second.load_cached_now(&root), "the cache is found");
    assert_eq!(
        second.rels(&root),
        ["a.md", "b.md"],
        "answers from the cache"
    );
    assert!(!second.is_ready(&root), "the disk has not been read yet");

    second.reconcile_now(&root);
    assert_eq!(
        second.rels(&root),
        ["a.md", "c.md"],
        "corrected by the walk"
    );
    assert!(second.is_ready(&root));
}

#[test]
fn a_root_with_no_cache_has_nothing_until_it_is_read() {
    let dir = tree(&["a.md"]);
    let root = root(&dir);
    let cache = tempfile::tempdir().expect("a temp dir");
    let index = index();
    index.set_cache_dir(cache.path().to_path_buf());
    index.register_only(&root);
    assert!(!index.load_cached_now(&root));
    assert!(index.rels(&root).is_empty());
    index.reconcile_now(&root);
    assert_eq!(index.rels(&root), ["a.md"]);
}

#[test]
fn a_root_that_becomes_unreadable_keeps_the_list_it_loaded() {
    let dir = tree(&["a.md", "b.md"]);
    let root = root(&dir);
    let cache = tempfile::tempdir().expect("a temp dir");
    let first = index();
    first.set_cache_dir(cache.path().to_path_buf());
    first.add_root_now(&root);
    first.flush_cache();
    drop(first);

    // The folder is gone, as when a drive is unplugged.
    let moved = root.with_file_name("moved-away");
    std::fs::rename(&root, &moved).expect("the folder moves away");

    let second = index();
    second.set_cache_dir(cache.path().to_path_buf());
    second.register_only(&root);
    assert!(second.load_cached_now(&root));
    second.reconcile_now(&root);
    assert_eq!(
        second.rels(&root),
        ["a.md", "b.md"],
        "a folder that cannot be read says nothing about its files"
    );
    assert!(!second.is_ready(&root), "so features keep walking it");

    std::fs::rename(&moved, &root).expect("the folder comes back");
}

#[test]
fn a_change_made_while_a_walk_runs_is_not_lost_to_it() {
    let dir = tree(&["a.md"]);
    let root = root(&dir);
    let index = index();
    let id = index.register_only(&root).expect("registered");
    let shared = index.shared();

    // The walk reads the disk as it is now: a.md only.
    let plan = shared.begin_scan(id).expect("a plan");
    let walked = shared.walk_root(&plan);
    assert_eq!(walked.entries.len(), 1);

    // Then the disk changes, and Flitmark hears about it before the walk's answer is put in place.
    put(&root, "b.md", "x");
    index.changed(&root.join("b.md"));
    remove(&root, "a.md");
    index.removed(&root.join("a.md"));

    shared.finish(id, walked);
    assert_eq!(
        index.rels(&root),
        ["b.md"],
        "the stale walk did not bring a.md back or drop b.md"
    );
}

#[test]
fn a_walk_asked_for_twice_runs_again_after_the_first() {
    let dir = tree(&["a.md"]);
    let root = root(&dir);
    let index = index();
    index.add_root_now(&root);
    put(&root, "late.md", "x");
    index.reconcile_now(&root);
    assert_eq!(index.rels(&root), ["a.md", "late.md"]);
}

#[test]
fn a_root_removed_during_a_walk_is_left_alone_by_it() {
    let dir = tree(&["a.md", "b/c.md"]);
    let root = root(&dir);
    let index = index();
    let id = index.register_only(&root).expect("registered");
    let shared = index.shared();
    let plan = shared.begin_scan(id).expect("a plan");
    index.remove_root(&root);
    assert!(
        plan.cancel.load(Atomic::Relaxed),
        "the walk is told to stop"
    );
    let walked = shared.walk_root(&plan);
    assert!(walked.stopped);
    assert!(index.rels(&root).is_empty());
}

#[test]
fn status_reports_a_walk_only_while_it_runs() {
    let dir = tree(&["a.md", "b/c.md", "b/d.md"]);
    let root = root(&dir);
    let index = index();
    let seen = Arc::new(Mutex::new(Vec::<Status>::new()));
    let sink = seen.clone();
    index.set_status_sink(Box::new(move |status| lock(&sink).push(status)));
    index.add_root_now(&root);

    let seen = lock(&seen).clone();
    assert_eq!(
        seen.first(),
        Some(&Status::default()),
        "idle when it starts"
    );
    assert!(
        seen.iter().any(|status| status.indexing),
        "indexing was reported while the walk ran: {seen:?}"
    );
    assert!(
        seen.iter().all(|status| status.percent <= 99),
        "never 100 while it runs: {seen:?}"
    );
    assert_eq!(seen.last(), Some(&Status::default()), "idle when it ends");
    assert_eq!(index.status(), Status::default());
}

// ---- the percent shown while a walk runs (ISC-289) ----------------------------------------------

#[test]
fn a_first_index_counts_top_level_entries_done() {
    // Nothing is known of the folders below, so the share is finished top-level entries of all.
    assert!((walk_share(0, 7, 0, 4) - 0.0).abs() < f32::EPSILON);
    assert!((walk_share(0, 50, 1, 4) - 0.25).abs() < f32::EPSILON);
    assert!((walk_share(0, 90, 3, 4) - 0.75).abs() < f32::EPSILON);
}

#[test]
fn a_reconcile_counts_folders_entered_out_of_the_cached_folders() {
    // The top level is irrelevant once the folder count is known.
    assert!((walk_share(200, 50, 0, 4) - 0.25).abs() < f32::EPSILON);
    assert!((walk_share(200, 100, 3, 4) - 0.5).abs() < f32::EPSILON);
}

#[test]
fn a_running_walk_never_shows_all_the_way_and_an_empty_one_shows_nothing() {
    // More folders than the cache knew of, or every top-level entry done: still under 100%.
    assert!(walk_share(100, 250, 0, 0) <= 0.99);
    assert!(walk_share(0, 5, 4, 4) <= 0.99);
    assert!(walk_share(0, 0, 0, 0).abs() < f32::EPSILON);
}

#[test]
fn the_status_percent_is_whole_and_under_100_while_indexing() {
    let index = index();
    let shared = index.shared();
    {
        let mut progress = lock(&shared.progress);
        progress.total = 1;
        progress.done = 0;
        progress.fraction = 0.999;
    }
    let status = shared.status();
    assert!(status.indexing);
    assert_eq!(status.percent, 99);
    {
        let mut progress = lock(&shared.progress);
        progress.fraction = 0.25;
        progress.total = 2;
    }
    assert_eq!(shared.status().percent, 12, "a quarter of one of two jobs");
}

#[test]
fn a_scan_ending_while_a_status_sink_is_set_still_reaches_it() {
    let index = index();
    let shared = index.shared().clone();
    shared.job_queued();
    shared.set_fraction(0.9);

    let (started_tx, started_rx) = mpsc::channel();
    let (ended_tx, ended_rx) = mpsc::channel();
    let ended_rx = Mutex::new(ended_rx);
    let finisher = {
        let shared = shared.clone();
        std::thread::spawn(move || {
            started_rx.recv().expect("sink ran");
            shared.job_ended();
            let _ = ended_tx.send(());
        })
    };

    let seen = Arc::new(Mutex::new(Vec::<Status>::new()));
    let sink = seen.clone();
    let triggered = AtomicBool::new(false);
    index.set_status_sink(Box::new(move |status| {
        lock(&sink).push(status.clone());
        if status.indexing && !triggered.swap(true, Atomic::Relaxed) {
            let _ = started_tx.send(());
            // Give a concurrent job_ended() a chance to run while set_status_sink is still in
            // progress. With proper locking it waits until the sink is stored, so this times out
            // cleanly instead of deadlocking.
            let _ = lock(&ended_rx).recv_timeout(Duration::from_millis(50));
        }
    }));

    finisher.join().expect("finisher finished");
    let seen = lock(&seen).clone();
    assert_eq!(
        seen.last(),
        Some(&Status::default()),
        "the idle status after job_ended must reach the sink: {seen:?}"
    );
}

#[test]
fn concurrent_emit_cannot_deliver_stale_indexing_after_idle() {
    let index = index();
    let shared = index.shared().clone();
    let seen = Arc::new(Mutex::new(Vec::<Status>::new()));
    let after_idle = Arc::new(AtomicUsize::new(usize::MAX));

    let (start_other_tx, start_other_rx) = mpsc::channel();
    let (start_end_tx, start_end_rx) = mpsc::channel();

    let other = {
        let shared = shared.clone();
        std::thread::spawn(move || {
            start_other_rx.recv().expect("triggered");
            shared.set_fraction(0.9);
            shared.emit(true);
        })
    };
    let finisher = {
        let shared = shared.clone();
        std::thread::spawn(move || {
            start_end_rx.recv().expect("triggered");
            shared.job_ended();
        })
    };

    let sink_seen = seen.clone();
    let sink_shared = shared.clone();
    let sink_after_idle = after_idle.clone();
    let triggered = AtomicBool::new(false);
    index.set_status_sink(Box::new(move |status| {
        lock(&sink_seen).push(status.clone());
        if status.indexing && !triggered.swap(true, Atomic::Relaxed) {
            let _ = start_other_tx.send(());
            // Wait for `other` to update the fraction and enter `emit`.
            while sink_shared.status().percent != 90 {
                std::thread::yield_now();
            }
            std::thread::sleep(Duration::from_millis(15));
            let _ = start_end_tx.send(());
            // Wait until `job_ended` has marked progress idle before releasing the sink.
            while sink_shared.status().indexing {
                std::thread::yield_now();
            }
            sink_after_idle.store(lock(&sink_seen).len(), Atomic::Relaxed);
        }
    }));

    shared.job_queued();
    other.join().expect("emitter finished");
    finisher.join().expect("finisher finished");

    let seen = lock(&seen).clone();
    let cut = after_idle.load(Atomic::Relaxed);
    assert!(cut < seen.len(), "idle must be delivered: {seen:?}");
    assert_eq!(seen.last(), Some(&Status::default()));
    assert!(
        seen[cut..].iter().all(|status| !status.indexing),
        "no stale indexing status after progress became idle: {seen:?}"
    );
}
