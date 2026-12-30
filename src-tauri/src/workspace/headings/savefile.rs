//! The headings and links of one root as a file in the app data folder, so the first search after a
//! launch has them.
//!
//! Like the cache of the file index, it is read whole and checked before anything in it is trusted:
//! a magic word, the format version, the root it was made for, and a checksum of all of it at the
//! end. Anything wrong gives nothing, and the folder is read again. It holds no list of excluded
//! folders, because a search leaves those out by itself: changing the list must not throw away
//! headings that were read.

use super::heads::{Heads, Row};
use super::{Content, Cut, Kept, Stamp};
use crate::fs::atomic;
use crate::links::packed::{self, Links};
use crate::links::walk::Class;
use crate::workspace::bytes::{Reader, put_str};
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use xxhash_rust::xxh3::xxh3_64;

/// Changes whenever the layout below does, and whenever the rules for what a heading or a link
/// is, or how their texts are made, do. `tests::the_rules_are_those_of_this_version` fails when the
/// rules change and this does not.
pub(super) const VERSION: u32 = 2;

const MAGIC: &[u8; 8] = b"FLITHDG\x01";

/// The least bytes a file, a heading and a link take. A count the bytes cannot hold is damage, and
/// checking it keeps a wrong one from asking for a huge allocation.
const FILE_BYTES: usize = 35;
const HEADING_BYTES: usize = 13;
const LINK_BYTES: usize = 21;

/// One file's headings and links, as saved.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(super) struct Saved {
    /// The path below the root, with `/` between the parts.
    pub(super) rel: String,
    pub(super) stamp: Stamp,
    pub(super) content: Content,
}

/// What a good file holds.
#[derive(Debug, PartialEq, Eq)]
pub(super) struct Loaded {
    pub(super) files: Vec<Saved>,
    /// Every Markdown file of the root was read when this was written.
    pub(super) complete: bool,
}

/// Where the headings of a root are saved: one file per root, named by a hash of its path.
pub(super) fn file_for(dir: &Path, root: &str) -> PathBuf {
    let hash = xxh3_64(root.to_lowercase().as_bytes());
    dir.join(format!("headings-{hash:016x}.bin"))
}

fn cut_byte(cut: Cut) -> u8 {
    match cut {
        Cut::No => 0,
        Cut::File => 1,
        Cut::Total => 2,
    }
}

fn class_byte(class: Class) -> u8 {
    match class {
        Class::Text => 0,
        Class::TextWithNul => 1,
        Class::Foreign => 2,
        Class::ForeignWithNul => 3,
        Class::Binary => 4,
    }
}

fn put_links(bytes: &mut Vec<u8>, links: &Kept) {
    let links = match links {
        Kept::Left(count) => {
            bytes.push(0);
            bytes.extend_from_slice(&count.to_le_bytes());
            return;
        }
        Kept::Held(links) => links,
    };
    let (text, rows, files) = links.parts();
    bytes.push(1);
    put_str(bytes, text);
    bytes.extend_from_slice(&(files as u32).to_le_bytes());
    bytes.extend_from_slice(&(rows.len() as u32).to_le_bytes());
    for row in rows {
        bytes.extend_from_slice(&row.line.to_le_bytes());
        bytes.extend_from_slice(&row.column.to_le_bytes());
        for end in row.ends {
            bytes.extend_from_slice(&end.to_le_bytes());
        }
        bytes.push(u8::from(row.same));
    }
}

fn read_links(reader: &mut Reader<'_>, most: usize) -> Option<Kept> {
    if reader.u8()? == 0 {
        return Some(Kept::Left(reader.u32()?));
    }
    let text = reader.str()?.to_owned();
    let files = reader.u32()? as usize;
    let rows = reader.u32()? as usize;
    if rows > most / LINK_BYTES {
        return None;
    }
    let rows = (0..rows)
        .map(|_| {
            Some(packed::Row {
                line: reader.u32()?,
                column: reader.u32()?,
                ends: [reader.u32()?, reader.u32()?, reader.u32()?],
                same: reader.u8()? == 1,
            })
        })
        .collect::<Option<Vec<packed::Row>>>()?;
    Some(Kept::Held(Arc::new(Links::from_parts(text, rows, files)?)))
}

/// The bytes of a file, for a given format version.
fn encode_with(version: u32, root: &str, complete: bool, files: &[Saved]) -> Vec<u8> {
    let mut bytes = Vec::with_capacity(64 + files.len() * 256);
    bytes.extend_from_slice(MAGIC);
    bytes.extend_from_slice(&version.to_le_bytes());
    put_str(&mut bytes, root);
    bytes.push(u8::from(complete));
    bytes.extend_from_slice(&(files.len() as u64).to_le_bytes());
    for file in files {
        put_str(&mut bytes, &file.rel);
        bytes.extend_from_slice(&file.stamp.size.to_le_bytes());
        bytes.extend_from_slice(&file.stamp.modified.to_le_bytes());
        bytes.push(cut_byte(file.content.cut));
        bytes.push(class_byte(file.content.class));
        let (text, rows) = file.content.heads.parts();
        put_str(&mut bytes, text);
        bytes.extend_from_slice(&(rows.len() as u32).to_le_bytes());
        for row in rows {
            bytes.extend_from_slice(&row.line.to_le_bytes());
            bytes.extend_from_slice(&row.text_end.to_le_bytes());
            bytes.extend_from_slice(&row.slug_end.to_le_bytes());
            bytes.push(row.level);
        }
        put_links(&mut bytes, &file.content.links);
    }
    let checksum = xxh3_64(&bytes);
    bytes.extend_from_slice(&checksum.to_le_bytes());
    bytes
}

/// Reads the bytes of a file made for `root`. `None` for anything that is not a complete, current
/// file for exactly this root.
fn decode(bytes: &[u8], root: &str) -> Option<Loaded> {
    let (body, tail) = bytes.split_at(bytes.len().checked_sub(8)?);
    if xxh3_64(body).to_le_bytes() != tail {
        return None;
    }
    let mut reader = Reader::new(body);
    if reader.take(MAGIC.len())? != MAGIC || reader.u32()? != VERSION || reader.str()? != root {
        return None;
    }
    let complete = reader.u8()? == 1;
    let count = usize::try_from(reader.u64()?).ok()?;
    if count > body.len() / FILE_BYTES {
        return None;
    }
    let mut files = Vec::with_capacity(count);
    for _ in 0..count {
        let rel = reader.str()?.to_owned();
        let stamp = Stamp {
            size: reader.u64()?,
            modified: reader.i64()?,
        };
        let cut = match reader.u8()? {
            0 => Cut::No,
            1 => Cut::File,
            2 => Cut::Total,
            _ => return None,
        };
        let class = match reader.u8()? {
            0 => Class::Text,
            1 => Class::TextWithNul,
            2 => Class::Foreign,
            3 => Class::ForeignWithNul,
            4 => Class::Binary,
            _ => return None,
        };
        let text = reader.str()?.to_owned();
        let rows = reader.u32()? as usize;
        if rows > body.len() / HEADING_BYTES {
            return None;
        }
        let rows = (0..rows)
            .map(|_| {
                Some(Row {
                    line: reader.u32()?,
                    text_end: reader.u32()?,
                    slug_end: reader.u32()?,
                    level: reader.u8()?,
                })
            })
            .collect::<Option<Vec<Row>>>()?;
        files.push(Saved {
            rel,
            stamp,
            content: Content {
                heads: Arc::new(Heads::from_parts(text, rows)?),
                cut,
                links: read_links(&mut reader, body.len())?,
                class,
            },
        });
    }
    reader.is_done().then_some(Loaded { files, complete })
}

/// Reads and checks the saved headings of `root`, if there is a good file.
pub(super) fn load(dir: &Path, root: &str) -> Option<Loaded> {
    decode(&std::fs::read(file_for(dir, root)).ok()?, root)
}

/// Writes the headings of `root`, through a temp file and a rename.
pub(super) fn save(dir: &Path, root: &str, complete: bool, files: &[Saved]) -> std::io::Result<()> {
    std::fs::create_dir_all(dir)?;
    let bytes = encode_with(VERSION, root, complete, files);
    atomic::write_atomic_with(&file_for(dir, root), &bytes, |_| Ok(()))
        .map_err(|error| std::io::Error::other(error.to_string()))
}

/// Deletes the saved headings of `root`. A file that is not there is fine.
pub(super) fn delete(dir: &Path, root: &str) {
    let _ = std::fs::remove_file(file_for(dir, root));
}

/// Deletes the saved headings of every folder that is not one of `roots`.
pub(super) fn sweep<'a>(dir: &Path, roots: impl Iterator<Item = &'a str>) {
    let keep: HashSet<PathBuf> = roots.map(|root| file_for(dir, root)).collect();
    let Ok(listing) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in listing.flatten() {
        let name = entry.file_name();
        let name = name.to_string_lossy();
        if name.starts_with("headings-") && name.ends_with(".bin") && !keep.contains(&entry.path())
        {
            let _ = std::fs::remove_file(entry.path());
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const ROOT: &str = r"D:\notes";

    fn files() -> Vec<Saved> {
        let saved = |rel: &str, text: &str, cut| Saved {
            content: Content {
                cut,
                ..Content::of(text.as_bytes())
            },
            rel: rel.into(),
            stamp: Stamp {
                size: text.len() as u64,
                modified: 1_700_000_000_123,
            },
        };
        let mut left = saved("sub/d.md", "[a](b.md)", Cut::No);
        left.content.links = Kept::Left(1);
        left.content.class = Class::TextWithNul;
        let mut binary = saved("sub/e.md", "", Cut::No);
        binary.content = Content::binary();
        vec![
            saved("a.md", "# One\n\n## Zwölf **über**\n", Cut::No),
            saved("sub/b.md", "no headings, [é](a%20b.md#c)", Cut::File),
            saved("sub/c.md", "Setext\n===\n[x](#y)", Cut::Total),
            left,
            binary,
        ]
    }

    #[test]
    fn a_saved_file_reads_back_the_same() {
        let bytes = encode_with(VERSION, ROOT, true, &files());
        let loaded = decode(&bytes, ROOT).expect("a good file");
        assert_eq!(loaded.files, files());
        assert!(loaded.complete);
        assert!(
            !decode(&encode_with(VERSION, ROOT, false, &[]), ROOT)
                .expect("a good file")
                .complete
        );
    }

    #[test]
    fn a_damaged_cut_foreign_or_older_file_gives_nothing() {
        let bytes = encode_with(VERSION, ROOT, true, &files());
        for at in 0..bytes.len() {
            let mut damaged = bytes.clone();
            damaged[at] ^= 0x41;
            assert!(decode(&damaged, ROOT).is_none(), "byte {at} flipped");
            assert!(decode(&bytes[..at], ROOT).is_none(), "cut at {at}");
        }
        assert!(decode(&bytes, r"D:\other").is_none());
        assert!(decode(&encode_with(VERSION + 1, ROOT, true, &files()), ROOT).is_none());
    }

    #[test]
    fn damage_under_a_good_checksum_gives_nothing_and_never_panics() {
        let good = encode_with(VERSION, ROOT, true, &files());
        let body = good.len() - 8;
        for at in 0..body {
            for value in [0x00, 0x01, 0x7f, 0xff] {
                let mut damaged = good[..body].to_vec();
                damaged[at] = value;
                let checksum = xxh3_64(&damaged);
                damaged.extend_from_slice(&checksum.to_le_bytes());
                // Whatever comes back can be read through without a panic.
                if let Some(loaded) = decode(&damaged, ROOT) {
                    for file in &loaded.files {
                        let Content { heads, links, .. } = &file.content;
                        assert_eq!(heads.iter().count(), heads.len());
                        if let Kept::Held(links) = links {
                            let read = links.to_files().count() + links.to_headings().count();
                            assert_eq!(read, links.len());
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn the_rules_are_those_of_this_version() {
        // What the scans make of these texts, as one number. When it changes, what was saved by the
        // version before is wrong: raise VERSION, then put the new number here.
        let table = include_str!("../../../../tests/fixtures/outline-parity.json");
        let tricky =
            "# A **b** _c_ `d` [e](f) ![g](h) <i>j</i> &amp; \\* é\n\nx\n===\n\n# A\n# A\n";
        let links = "é [a](b.md) [c](d%20e.md#f) ![p](q.png#r) [x](#own) [esc](a\\_b.md:12)\n\
                     <a href=\"y.md#t\">y</a> [w](<sp ace.md>) [web](https://a.b) [abs](/c.md)\n\
                     [ref]: ../up.md#L12 \"T\"\n\n```\n[no](code.md)\n```\n`[no](code.md)`\n";
        let mut all = String::new();
        for text in [table.replace("\\n", "\n").as_str(), tricky, links] {
            for head in Heads::of(text).0.iter() {
                all.push_str(&format!("{head:?}\n"));
            }
            let links = Links::of(text).expect("a small text");
            for link in links.to_files() {
                all.push_str(&format!("{link:?}\n"));
            }
            for link in links.to_headings() {
                all.push_str(&format!("{link:?}\n"));
            }
        }
        for bytes in [
            &b"a"[..],
            b"a\0",
            b"\xE9",
            b"\xE9\0",
            b"\xFF\xFEa\0",
            b"\xFF\xFE\0\xD8",
        ] {
            all.push_str(&format!("{:?}\n", Content::of(bytes).class));
        }
        assert_eq!(
            (VERSION, xxh3_64(all.as_bytes())),
            (2, 5_839_287_853_433_773_116)
        );
    }
}
