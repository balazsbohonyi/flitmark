//! The ranking is what it was when every query read every file (ISC-1812). The search as it was then
//! is kept here and run beside the new one.

use super::testkit::*;

/// `score_text` as it was: the points of `query` in `text`, and the letters matched.
fn old_score(text: &str, query: &str) -> Option<(i32, Vec<usize>)> {
    let q_chars: Vec<char> = query
        .chars()
        .filter(|c| !c.is_whitespace())
        .flat_map(char::to_lowercase)
        .collect();
    if q_chars.is_empty() {
        return Some((0, Vec::new()));
    }
    let mut hay: Vec<(char, usize)> = Vec::with_capacity(text.len());
    let mut utf16 = 0usize;
    for ch in text.chars() {
        for lower in ch.to_lowercase() {
            hay.push((lower, utf16));
        }
        utf16 += ch.len_utf16();
    }
    if q_chars.len() <= hay.len() {
        for start in 0..=hay.len() - q_chars.len() {
            if (0..q_chars.len()).all(|k| hay[start + k].0 == q_chars[k]) {
                let mut score = 200 - i32::try_from(start).unwrap_or(100);
                if start == 0 {
                    score += 50;
                } else if matches!(hay[start - 1].0, ' ' | '-' | '_' | '/') {
                    score += 25;
                }
                let matches = (0..q_chars.len()).map(|k| hay[start + k].1).collect();
                return Some((score, matches));
            }
        }
    }
    let mut qi = 0usize;
    let mut matches = Vec::with_capacity(q_chars.len());
    let mut score = 50i32;
    let mut prev_pos: Option<usize> = None;
    for (idx, &(ch, offset)) in hay.iter().enumerate() {
        if ch == q_chars[qi] {
            if let Some(prev) = prev_pos {
                if idx == prev + 1 {
                    score += 12;
                } else {
                    score -= 1;
                }
            } else if idx == 0 {
                score += 20;
            }
            matches.push(offset);
            prev_pos = Some(idx);
            qi += 1;
            if qi == q_chars.len() {
                return Some((score, matches));
            }
        }
    }
    None
}

/// A row as it is compared: path, line, text and the letters marked.
type Row = (String, usize, String, Vec<usize>);

/// A file as shown, with the line, level and text of each heading.
type FileHeadings = (String, Vec<(usize, u8, String)>);

fn old_search(files: &[FileHeadings], query: &str, limit: usize) -> (Vec<Row>, usize) {
    let mut scored: Vec<(i32, Row)> = Vec::new();
    for (rel, headings) in files {
        for (line, level, text) in headings {
            if text.is_empty() {
                continue;
            }
            if let Some((score, matches)) = old_score(text, query) {
                let bonus = i32::from(7u8.saturating_sub(*level));
                scored.push((score + bonus, (rel.clone(), *line, text.clone(), matches)));
            } else if !query.trim().is_empty()
                && let Some((score, _)) = old_score(&format!("{rel} {text}"), query)
            {
                scored.push((score - 40, (rel.clone(), *line, text.clone(), Vec::new())));
            }
        }
    }
    let total = scored.len();
    if query.trim().is_empty() {
        scored.sort_by(|(_, a), (_, b)| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)));
    } else {
        scored.sort_by(|(sa, a), (sb, b)| {
            sb.cmp(sa)
                .then_with(|| a.0.cmp(&b.0))
                .then_with(|| a.1.cmp(&b.1))
        });
    }
    let rows = scored.into_iter().take(limit).map(|(_, row)| row).collect();
    (rows, total)
}

struct Rng(u64);

impl Rng {
    fn below(&mut self, n: usize) -> usize {
        self.0 ^= self.0 << 13;
        self.0 ^= self.0 >> 7;
        self.0 ^= self.0 << 17;
        usize::try_from(self.0 % n as u64).expect("small")
    }

    fn pick<'a>(&mut self, of: &[&'a str]) -> &'a str {
        of[self.below(of.len())]
    }
}

const WORDS: [&str; 16] = [
    "Install",
    "steps",
    "ab",
    "aab",
    "İstanbul",
    "ﬁn",
    "ΑΣ",
    "straße",
    "_x_y",
    "a-b",
    "Ünit",
    "b",
    "日本",
    "🦀 crab",
    "aAbB",
    "note",
];

#[test]
fn random_headings_come_back_in_the_order_they_did() {
    let _list = list_stays();
    let (_dir, root) = folder();
    let mut rng = Rng(0x94_94_94);
    let mut files = Vec::new();
    for file in 0..60 {
        let rel = format!("{}/{}-{file}.md", rng.pick(&["Docs", "a b", "notes_x"]), {
            rng.pick(&["guide", "ab", "Crab"])
        });
        let mut text = String::new();
        let mut headings = Vec::new();
        for at in 0..12 {
            let level = u8::try_from(1 + rng.below(6)).expect("small");
            let words: Vec<&str> = (0..rng.below(4)).map(|_| rng.pick(&WORDS)).collect();
            let heading = words.join(" ").replace("_x_y", "`_x_y`");
            text.push_str(&format!("{} {heading}\n\n", "#".repeat(level.into())));
            headings.push((at * 2 + 1, level, heading.replace('`', "")));
        }
        put(&root, &rel, &text);
        files.push((rel, headings));
    }
    let index = index();
    index.add_root_now(&root);
    index.headings().settle();

    let mut queries: Vec<String> = ["", " ", "a", "ab", "A B", "docs", "xy", "zq", "i̇", "ς", "ß"]
        .map(String::from)
        .to_vec();
    for _ in 0..400 {
        let mut query = String::new();
        for _ in 0..=rng.below(3) {
            let word: Vec<char> = rng.pick(&WORDS).chars().collect();
            let from = rng.below(word.len());
            query.extend(&word[from..=from + rng.below(word.len() - from)]);
            if rng.below(3) == 0 {
                query.push(' ');
            }
        }
        queries.push(query);
    }
    for query in queries {
        for limit in [1, 7, 200] {
            let search = index.headings().begin_search();
            let new = index
                .headings()
                .search(search, &query, limit)
                .expect("not stopped");
            let rows: Vec<Row> = new
                .items
                .into_iter()
                .map(|item| (item.rel, item.line, item.text, item.matches))
                .collect();
            assert_eq!(
                (rows, new.total),
                old_search(&files, &query, limit),
                "{query:?}, the first {limit}"
            );
        }
    }
}

#[test]
fn many_headings_are_ranked_alike_on_one_thread_and_on_many() {
    // Over the number that starts more threads, with nothing but ties in between.
    let heads = super::Heads::of(&"# Same words\n".repeat(500)).0;
    let rels: Vec<String> = (0..60).map(|n| format!("f{n:02}.md")).collect();
    let file = |at: usize| (rels[at].as_str(), &heads);
    let wanted = super::rank::letters("words");
    let ranked = |headings| {
        super::rank::rank(rels.len(), file, headings, &wanted, 700, &|| false).expect("not stopped")
    };
    let (one, many) = (ranked(0), ranked(30_000));
    assert_eq!(one.total, 30_000);
    assert_eq!((one.total, one.hits), (many.total, many.hits));
}
