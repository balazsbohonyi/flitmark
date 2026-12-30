//! The links of one file, packed like its headings are (`workspace::headings`): one string holding
//! every target, and a row for each link saying where its own parts end. Hundreds of thousands of
//! links are held at once, so none of them has a string of its own.
//!
//! What is kept is what [`scan::scan_both`] makes of the text: targets as they are written and as
//! they are read, never where they lead. So a file that moves takes its links along unchanged.

use super::scan;

/// A link as it is stored. Its first string starts where the last one of the row before ends.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Row {
    pub(crate) line: u32,
    pub(crate) column: u32,
    /// Where each string ends. A link to a file has two (raw, path); a link to a heading has three
    /// (path, raw fragment, fragment).
    pub(crate) ends: [u32; 3],
    /// The last string is the one before it, and is not stored again.
    pub(crate) same: bool,
}

/// A link to a file, with or without a `#fragment` behind it.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct FileLink<'a> {
    /// The path as it is written.
    pub(crate) raw: &'a str,
    /// The path with its escapes read.
    pub(crate) path: &'a str,
    /// From 1.
    pub(crate) line: usize,
    /// UTF-16 units from the start of the line to the target.
    pub(crate) column: usize,
}

/// A link to a heading: `#slug` or `file.md#slug`.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct HeadingLink<'a> {
    /// The path with its escapes read; empty for a heading of the same file.
    pub(crate) path: &'a str,
    pub(crate) raw_fragment: &'a str,
    pub(crate) fragment: &'a str,
    /// From 1.
    pub(crate) line: usize,
    /// UTF-16 units from the start of the line to the fragment.
    pub(crate) column: usize,
}

/// Every link of one file: first those to files, then those to headings, each in order.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Links {
    text: Box<str>,
    rows: Box<[Row]>,
    /// How many of the rows are links to files.
    files: usize,
}

/// UTF-16 columns of places in a text that are asked for in order, so a long line with many links
/// is counted once and not once for each of them.
#[derive(Debug)]
struct Columns<'a> {
    text: &'a str,
    at: usize,
    units: usize,
}

impl<'a> Columns<'a> {
    fn new(text: &'a str) -> Self {
        Self {
            text,
            at: 0,
            units: 0,
        }
    }

    fn of(&mut self, place: usize) -> usize {
        let since = self.text.get(self.at..place).unwrap_or_default();
        let units = |text: &str| text.encode_utf16().count();
        self.units = match since.rsplit_once('\n') {
            Some((_, on_the_line)) => units(on_the_line),
            None => self.units + units(since),
        };
        self.at = place;
        self.units
    }
}

/// `None` when a number does not fit: such a file is read each time and not held.
fn row(text: &mut String, line: usize, column: usize, parts: [&str; 3]) -> Option<Row> {
    let mut ends = [0; 3];
    let same = parts[2] == parts[1];
    for (at, part) in parts.iter().enumerate() {
        if at < 2 || !same {
            text.push_str(part);
        }
        ends[at] = u32::try_from(text.len()).ok()?;
    }
    Some(Row {
        line: u32::try_from(line).ok()?,
        column: u32::try_from(column).ok()?,
        ends,
        same,
    })
}

impl Links {
    /// The links of a document. `None` when it is too large to be packed.
    pub(crate) fn of(document: &str) -> Option<Self> {
        let (files, headings) = scan::scan_both(document);
        let mut text = String::new();
        let mut rows = Vec::with_capacity(files.len() + headings.len());
        let mut columns = Columns::new(document);
        for link in &files {
            let column = columns.of(link.span.start);
            // The first string is left empty, so both kinds keep the one that may repeat last.
            let parts = ["", link.raw.as_str(), link.path.as_str()];
            rows.push(row(&mut text, link.line, column, parts)?);
        }
        let mut columns = Columns::new(document);
        for link in &headings {
            let column = columns.of(link.fragment_span.start);
            let parts = [&*link.path, &*link.raw_fragment, &*link.fragment];
            rows.push(row(&mut text, link.line, column, parts)?);
        }
        Self::from_parts(text, rows, files.len())
    }

    /// Puts stored parts together again. `None` when a row points outside the text or into the
    /// middle of a letter, so nothing read later can be out of range.
    pub(crate) fn from_parts(text: String, rows: Vec<Row>, files: usize) -> Option<Self> {
        let mut at = 0;
        for row in &rows {
            for end in row.ends {
                let end = end as usize;
                if end < at || !text.is_char_boundary(end) {
                    return None;
                }
                at = end;
            }
        }
        (files <= rows.len() && at == text.len()).then(|| Self {
            text: text.into_boxed_str(),
            rows: rows.into_boxed_slice(),
            files,
        })
    }

    /// The stored parts.
    pub(crate) fn parts(&self) -> (&str, &[Row], usize) {
        (&self.text, &self.rows, self.files)
    }

    pub(crate) fn len(&self) -> usize {
        self.rows.len()
    }

    /// The three strings of a row.
    fn strings(&self, at: usize) -> [&str; 3] {
        let row = &self.rows[at];
        let start = at
            .checked_sub(1)
            .map_or(0, |before| self.rows[before].ends[2] as usize);
        let [first, second, third] = row.ends.map(|end| end as usize);
        let middle = &self.text[first..second];
        let last = if row.same {
            middle
        } else {
            &self.text[second..third]
        };
        [&self.text[start..first], middle, last]
    }

    /// The links to files, in the order they are written.
    pub(crate) fn to_files(&self) -> impl Iterator<Item = FileLink<'_>> {
        (0..self.files).map(|at| {
            let [_, raw, path] = self.strings(at);
            FileLink {
                raw,
                path,
                line: self.rows[at].line as usize,
                column: self.rows[at].column as usize,
            }
        })
    }

    /// The links to headings, in the order they are written.
    pub(crate) fn to_headings(&self) -> impl Iterator<Item = HeadingLink<'_>> {
        (self.files..self.rows.len()).map(|at| {
            let [path, raw_fragment, fragment] = self.strings(at);
            HeadingLink {
                path,
                raw_fragment,
                fragment,
                line: self.rows[at].line as usize,
                column: self.rows[at].column as usize,
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn column(text: &str, place: usize) -> usize {
        let start = text[..place].rfind('\n').map_or(0, |at| at + 1);
        text[start..place].encode_utf16().count()
    }

    /// Everything the scans say about a text is in the packed links, in the same order.
    fn check(text: &str) {
        let links = Links::of(text).expect("a small text");
        let files: Vec<_> = scan::scan(text)
            .into_iter()
            .map(|link| {
                let column = column(text, link.span.start);
                (link.raw, link.path, link.line, column)
            })
            .collect();
        let headings: Vec<_> = scan::scan_anchors(text)
            .into_iter()
            .map(|link| {
                let column = column(text, link.fragment_span.start);
                (
                    link.path,
                    link.raw_fragment,
                    link.fragment,
                    link.line,
                    column,
                )
            })
            .collect();
        assert_eq!(links.len(), files.len() + headings.len());
        let held: Vec<_> = links
            .to_files()
            .map(|l| (l.raw.to_owned(), l.path.to_owned(), l.line, l.column))
            .collect();
        assert_eq!(held, files, "{text:?}");
        let held: Vec<_> = links
            .to_headings()
            .map(|l| {
                (
                    l.path.to_owned(),
                    l.raw_fragment.to_owned(),
                    l.fragment.to_owned(),
                    l.line,
                    l.column,
                )
            })
            .collect();
        assert_eq!(held, headings, "{text:?}");
    }

    #[test]
    fn packed_links_read_back_as_the_scans_found_them() {
        check(
            "é😀 [a](b.md) [c](d%20e.md#f%C3%A9) ![p](q.png#r)\n\
             [x](#own) <a href=\"y&z.md#t\">y</a> [w](<sp ace.md>)\n\
             [ref]: ../up.md#L12 \"T\"\n\n```\n[no](code.md)\n```\n\
             [![in](pic.png)](out.md#deep) [esc](a\\_b.md:12) [web](https://a.b/c.md)\n",
        );
        check("");
        assert_eq!(Links::of("no links").expect("small"), Links::default());
    }

    #[test]
    fn a_long_line_with_many_links_is_packed_quickly() {
        let text = "é [a](b.md#c) ".repeat(40_000);
        let started = std::time::Instant::now();
        let links = Links::of(&text).expect("it fits");
        assert_eq!(links.len(), 80_000);
        let last = links.to_files().last().expect("there are links");
        assert_eq!(last.column, 39_999 * 14 + 6);
        assert!(started.elapsed().as_secs() < 10, "not a square of the line");
    }

    #[test]
    fn rows_that_point_nowhere_are_refused() {
        let row = |ends| Row {
            line: 1,
            column: 0,
            ends,
            same: false,
        };
        let parts = |ends, files| Links::from_parts("aéb".into(), vec![row(ends)], files);
        assert!(parts([1, 3, 4], 1).is_some());
        assert!(parts([2, 3, 4], 1).is_none(), "inside a letter");
        assert!(parts([3, 1, 4], 1).is_none(), "backwards");
        assert!(parts([1, 3, 9], 1).is_none(), "past the end");
        assert!(parts([1, 1, 1], 1).is_none(), "text left over");
        assert!(parts([1, 3, 4], 2).is_none(), "more links than rows");
    }

    #[test]
    fn any_text_packs_as_it_is_scanned() {
        let parts = [
            "[a](b.md)",
            "[a](",
            "](c d.md)",
            "<e%20f.md#g>",
            "![h](i.png)",
            "#j",
            "\n",
            "\n\n",
            "[k]: l.md#m\n",
            "é",
            "😀",
            " ",
            "`",
            "\\",
            "<a href=\"n.md#o\">",
            "```\n",
            ":12)",
            "(#p)",
        ];
        let mut seed = 0x9E37_79B9_7F4A_7C15_u64;
        let mut below = |n: usize| {
            seed ^= seed << 13;
            seed ^= seed >> 7;
            seed ^= seed << 17;
            usize::try_from(seed % n as u64).expect("small")
        };
        for _ in 0..3_000 {
            let text: String = (0..below(40)).map(|_| parts[below(parts.len())]).collect();
            check(&text);
        }
    }
}
