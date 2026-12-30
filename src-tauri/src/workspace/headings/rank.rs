//! Finding the best headings for what was typed after `#`.
//!
//! A heading matches when the typed letters, spaces and case aside, stand in its text as one run, or
//! else in order. When its text does not hold them, the path as shown with the text behind it is
//! tried, for fewer points. Every heading of the workspace is scored for each key, so scoring reuses
//! its buffers and makes nothing for a heading that only matched; what a row shows is made for the
//! rows that are shown.

use super::heads::Heads;
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};

/// Files one worker scores in one go.
const CHUNK: usize = 64;

/// Below this many headings one thread does it all: starting threads costs more than it saves.
const PARALLEL_FROM: usize = 20_000;

/// The most workers a search uses.
const MAX_WORKERS: usize = 8;

/// A heading that matched: its points, and where it is among the files searched.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Hit {
    points: i32,
    pub(super) file: u32,
    pub(super) head: u32,
    /// The letters were found in the heading's own text, not only with its path.
    pub(super) in_text: bool,
}

/// What a search found.
#[derive(Debug, Default)]
pub(super) struct Ranked {
    /// The best ones, best first.
    pub(super) hits: Vec<Hit>,
    /// How many matched.
    pub(super) total: usize,
}

/// What was typed, as it is matched: in lower case, without spaces.
pub(super) fn letters(query: &str) -> Vec<char> {
    query
        .chars()
        .filter(|c| !c.is_whitespace())
        .flat_map(char::to_lowercase)
        .collect()
}

/// Calls `each` with every letter of `text` in lower case, until it returns false.
fn lowered(text: &str, mut each: impl FnMut(char) -> bool) {
    for c in text.chars() {
        if c.is_ascii() {
            if !each(c.to_ascii_lowercase()) {
                return;
            }
        } else {
            for lower in c.to_lowercase() {
                if !each(lower) {
                    return;
                }
            }
        }
    }
}

fn push_lowered(hay: &mut Vec<char>, text: &str) {
    lowered(text, |c| {
        hay.push(c);
        true
    });
}

/// How many letters of `wanted` are found in order once `text` is read, when `from` were before it.
/// The cheap test that most headings fail.
fn found_in_order(wanted: &[char], from: usize, text: &str) -> usize {
    let mut next = from;
    if next < wanted.len() {
        lowered(text, |c| {
            next += usize::from(c == wanted[next]);
            next < wanted.len()
        });
    }
    next
}

/// Where `wanted` stands in `hay` as one run, first place first.
fn run_start(hay: &[char], wanted: &[char]) -> Option<usize> {
    let first = *wanted.first()?;
    (0..(hay.len() + 1).saturating_sub(wanted.len()))
        .find(|&start| hay[start] == first && hay[start..start + wanted.len()] == *wanted)
}

/// The points of `wanted` in `hay`, both in lower case, and the places matched when `at` is given.
/// `None` when the letters are not there in order.
fn points(hay: &[char], wanted: &[char], mut at: Option<&mut Vec<usize>>) -> Option<i32> {
    if let Some(start) = run_start(hay, wanted) {
        if let Some(at) = at {
            at.extend(start..start + wanted.len());
        }
        let boundary = match start.checked_sub(1).map(|before| hay[before]) {
            None => 50,
            Some(' ' | '-' | '_' | '/') => 25,
            Some(_) => 0,
        };
        return Some(200 - i32::try_from(start).unwrap_or(100) + boundary);
    }
    let mut next = 0;
    let mut points = 50;
    let mut previous: Option<usize> = None;
    for (place, c) in hay.iter().enumerate() {
        if *c != *wanted.get(next)? {
            continue;
        }
        points += match previous {
            Some(before) if place == before + 1 => 12,
            Some(_) => -1,
            None if place == 0 => 20,
            None => 0,
        };
        if let Some(at) = at.as_deref_mut() {
            at.push(place);
        }
        previous = Some(place);
        next += 1;
        if next == wanted.len() {
            return Some(points);
        }
    }
    None
}

/// The letters of `text` that `wanted` matched, as UTF-16 offsets, for the row that shows it.
pub(super) fn matched_units(text: &str, wanted: &[char]) -> Vec<usize> {
    if wanted.is_empty() {
        return Vec::new();
    }
    let mut hay = Vec::new();
    let mut offsets = Vec::new();
    let mut units = 0;
    for c in text.chars() {
        for lower in c.to_lowercase() {
            hay.push(lower);
            offsets.push(units);
        }
        units += c.len_utf16();
    }
    let mut places = Vec::new();
    if points(&hay, wanted, Some(&mut places)).is_none() {
        return Vec::new();
    }
    places.into_iter().map(|place| offsets[place]).collect()
}

/// Buffers a worker keeps from one heading to the next.
#[derive(Default)]
struct Scratch {
    text: Vec<char>,
    path: Vec<char>,
}

/// Scores the headings of one file.
fn score_file(
    file: u32,
    rel: &str,
    heads: &Heads,
    wanted: &[char],
    scratch: &mut Scratch,
    out: &mut Vec<Hit>,
) {
    // The path is the same for every heading of the file, so it is read once.
    scratch.path.clear();
    let ahead = if wanted.is_empty() {
        0
    } else {
        push_lowered(&mut scratch.path, rel);
        scratch.path.push(' ');
        found_in_order(wanted, 0, rel)
    };
    let lead = scratch.path.len();
    for (at, head) in heads.iter().enumerate() {
        if head.text.is_empty() {
            continue;
        }
        let mut hit = |points: i32, in_text: bool| {
            out.push(Hit {
                points,
                file,
                head: u32::try_from(at).unwrap_or(u32::MAX),
                in_text,
            });
        };
        if wanted.is_empty() {
            hit(0, true);
        } else if found_in_order(wanted, 0, head.text) == wanted.len() {
            scratch.text.clear();
            push_lowered(&mut scratch.text, head.text);
            if let Some(points) = points(&scratch.text, wanted, None) {
                hit(points + 7 - i32::from(head.level), true);
            }
        } else if found_in_order(wanted, ahead, head.text) == wanted.len() {
            scratch.path.truncate(lead);
            push_lowered(&mut scratch.path, head.text);
            if let Some(points) = points(&scratch.path, wanted, None) {
                hit(points - 40, false);
            }
        }
    }
}

/// The best `limit` headings of `files`, which are in the order equal points are shown in: by path,
/// each with its headings in line order. `None` when `stop` said so before it was done.
pub(super) fn rank<'a, F>(
    count: usize,
    file: F,
    headings: usize,
    wanted: &[char],
    limit: usize,
    stop: &(dyn Fn() -> bool + Sync),
) -> Option<Ranked>
where
    F: Fn(usize) -> (&'a str, &'a Heads) + Sync,
{
    let workers = if headings < PARALLEL_FROM {
        1
    } else {
        std::thread::available_parallelism()
            .map_or(1, std::num::NonZero::get)
            .clamp(1, MAX_WORKERS)
    };
    let next = AtomicUsize::new(0);
    let stopped = AtomicBool::new(false);
    let work = || {
        let mut scratch = Scratch::default();
        let mut found = Vec::new();
        loop {
            let from = next.fetch_add(CHUNK, Ordering::Relaxed);
            if from >= count {
                return found;
            }
            if stop() {
                stopped.store(true, Ordering::Relaxed);
                return found;
            }
            for at in from..(from + CHUNK).min(count) {
                let (rel, heads) = file(at);
                let number = u32::try_from(at).unwrap_or(u32::MAX);
                score_file(number, rel, heads, wanted, &mut scratch, &mut found);
            }
        }
    };
    let mut hits: Vec<Hit> = if workers == 1 {
        work()
    } else {
        std::thread::scope(|scope| {
            let handles: Vec<_> = (0..workers).map(|_| scope.spawn(work)).collect();
            handles
                .into_iter()
                .flat_map(|handle| handle.join().unwrap_or_default())
                .collect()
        })
    };
    if stopped.load(Ordering::Relaxed) {
        return None;
    }
    let total = hits.len();
    let order = |hit: &Hit| (std::cmp::Reverse(hit.points), hit.file, hit.head);
    if hits.len() > limit {
        hits.select_nth_unstable_by_key(limit, order);
        hits.truncate(limit);
    }
    hits.sort_unstable_by_key(order);
    Some(Ranked { hits, total })
}
