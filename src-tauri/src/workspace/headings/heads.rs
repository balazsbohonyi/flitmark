//! The headings of one file, packed: one string holding every text and slug, and a row for each
//! heading saying where its own end. Hundreds of thousands of headings are held at once, so none of
//! them has a string of its own.

use crate::outline;
use crate::outline::slug::{anchors_of, wanted_slug};

/// A heading as it is stored. Its text starts where the slug of the row before ends.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(super) struct Row {
    pub(super) line: u32,
    pub(super) text_end: u32,
    pub(super) slug_end: u32,
    pub(super) level: u8,
}

/// A heading as it is read.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) struct Head<'a> {
    pub(crate) level: u8,
    /// From 1.
    pub(crate) line: usize,
    /// As rendered; empty for a heading with nothing to show.
    pub(crate) text: &'a str,
    pub(crate) slug: &'a str,
}

/// Every heading of one file, in order.
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub(crate) struct Heads {
    text: Box<str>,
    rows: Box<[Row]>,
}

impl Heads {
    /// The headings of a document, and whether it had more than are listed.
    pub(crate) fn of(document: &str) -> (Self, bool) {
        let (found, cut) = outline::scan(document);
        let mut text = String::new();
        let mut rows = Vec::with_capacity(found.len());
        for anchor in anchors_of(&found) {
            text.push_str(&anchor.text);
            let text_end = text.len();
            text.push_str(&anchor.slug);
            // A document is at most 32 MiB, and a slug at most a few times its heading, so these
            // fit; one that did not would end the list rather than point at the wrong text.
            let (Ok(line), Ok(text_end), Ok(slug_end)) = (
                u32::try_from(anchor.line),
                u32::try_from(text_end),
                u32::try_from(text.len()),
            ) else {
                return (Self::from_parts(text, rows).unwrap_or_default(), true);
            };
            rows.push(Row {
                line,
                text_end,
                slug_end,
                level: anchor.level,
            });
        }
        (Self::from_parts(text, rows).unwrap_or_default(), cut)
    }

    /// Puts stored parts together again. `None` when a row points outside the text or into the
    /// middle of a letter, so nothing read later can be out of range.
    pub(super) fn from_parts(mut text: String, rows: Vec<Row>) -> Option<Self> {
        let mut at = 0;
        for row in &rows {
            let (text_end, slug_end) = (row.text_end as usize, row.slug_end as usize);
            let sound = at <= text_end
                && text_end <= slug_end
                && text.is_char_boundary(text_end)
                && text.is_char_boundary(slug_end)
                && (1..=6).contains(&row.level);
            if !sound {
                return None;
            }
            at = slug_end;
        }
        text.truncate(at);
        Some(Self {
            text: text.into_boxed_str(),
            rows: rows.into_boxed_slice(),
        })
    }

    /// The stored parts.
    pub(super) fn parts(&self) -> (&str, &[Row]) {
        (&self.text, &self.rows)
    }

    pub(crate) fn len(&self) -> usize {
        self.rows.len()
    }

    /// The first `count` headings.
    pub(super) fn first(&self, count: usize) -> Self {
        let rows = self.rows[..count.min(self.rows.len())].to_vec();
        Self::from_parts(self.text.to_string(), rows).unwrap_or_default()
    }

    pub(crate) fn get(&self, at: usize) -> Option<Head<'_>> {
        let row = self.rows.get(at)?;
        let start = at
            .checked_sub(1)
            .and_then(|before| self.rows.get(before))
            .map_or(0, |before| before.slug_end as usize);
        let (text_end, slug_end) = (row.text_end as usize, row.slug_end as usize);
        Some(Head {
            level: row.level,
            line: row.line as usize,
            text: &self.text[start..text_end],
            slug: &self.text[text_end..slug_end],
        })
    }

    pub(crate) fn iter(&self) -> impl Iterator<Item = Head<'_>> {
        (0..self.rows.len()).filter_map(|at| self.get(at))
    }

    /// True when `fragment` names one of these headings, by the rules of `slug::has_anchor`.
    pub(crate) fn has_anchor(&self, fragment: &str) -> bool {
        let (wanted, lower) = wanted_slug(fragment);
        self.iter()
            .any(|head| head.slug == wanted || head.slug == lower)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::outline::slug::{has_anchor, heading_anchors};

    const TEXT: &str = "# Café **menu**\n\n## \n\n### Twice\n\n### Twice\n\nSetext `x`\n---\n";

    #[test]
    fn packed_headings_read_back_as_the_scan_found_them() {
        let (heads, cut) = Heads::of(TEXT);
        assert!(!cut);
        let anchors = heading_anchors(TEXT);
        assert_eq!(heads.len(), anchors.len());
        for (head, anchor) in heads.iter().zip(&anchors) {
            assert_eq!(
                (head.level, head.line, head.text, head.slug),
                (
                    anchor.level,
                    anchor.line,
                    anchor.text.as_str(),
                    anchor.slug.as_str()
                )
            );
        }
        for fragment in [
            "twice",
            "twice-1",
            "twice-2",
            "Café-menu",
            "user-content-twice",
            "",
        ] {
            assert_eq!(
                heads.has_anchor(fragment),
                has_anchor(&anchors, fragment),
                "{fragment}"
            );
        }
        assert_eq!(heads.first(2).len(), 2);
        assert_eq!(heads.first(2).get(1), heads.get(1));
        assert!(heads.get(heads.len()).is_none());
    }

    #[test]
    fn rows_that_point_nowhere_are_refused() {
        let row = |text_end, slug_end, level| Row {
            line: 1,
            text_end,
            slug_end,
            level,
        };
        assert!(Heads::from_parts("aé".into(), vec![row(1, 3, 1)]).is_some());
        assert!(Heads::from_parts("aé".into(), vec![row(2, 3, 1)]).is_none());
        assert!(Heads::from_parts("aé".into(), vec![row(1, 9, 1)]).is_none());
        assert!(Heads::from_parts("aé".into(), vec![row(3, 1, 1)]).is_none());
        assert!(Heads::from_parts("aé".into(), vec![row(1, 3, 7)]).is_none());
    }
}
