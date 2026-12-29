//! Workspace-wide heading search (`#` in `Ctrl+P`, issue #75).
//!
//! Walks Markdown files across open workspace roots via the workspace index (skipping excluded
//! folders and applying unsaved buffer overlays), scans headings, and ranks matches by substring
//! then fuzzy subsequence against the rendered heading text and relative file path.

use super::slug::heading_anchors;
use crate::access::display_path;
use crate::documents::AppState;
use crate::fs::encoding::{self, Decoded};
use crate::links::flow::Buffer;
use crate::links::rewrite::place_key;
use crate::links::walk::{Scope, read_unless_binary, walk_indexed};
use crate::workspace::index::WorkspaceIndex;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

/// The most total headings collected before stopping a scan on huge workspaces.
const MAX_SCANNED_HEADINGS: usize = 50_000;

/// One heading match returned to the palette.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkspaceHeadingItem {
    pub(crate) path: String,
    pub(crate) rel: String,
    pub(crate) line: usize,
    pub(crate) level: u8,
    pub(crate) text: String,
    pub(crate) slug: String,
    /// Matched character positions in `text`, as UTF-16 offsets.
    pub(crate) matches: Vec<usize>,
}

/// What `workspace_headings_query` returns.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkspaceHeadingsAnswer {
    pub(crate) items: Vec<WorkspaceHeadingItem>,
    pub(crate) total: usize,
    pub(crate) truncated: bool,
}

/// Scores `query` against `text` (case-insensitive): literal substring first, then ordered fuzzy
/// subsequence. Returns `(score, utf16_match_offsets)` or `None`.
fn score_text(text: &str, query: &str) -> Option<(i32, Vec<usize>)> {
    let q_chars: Vec<char> = query
        .chars()
        .filter(|c| !c.is_whitespace())
        .flat_map(char::to_lowercase)
        .collect();
    if q_chars.is_empty() {
        return Some((0, Vec::new()));
    }

    // Build folded characters together with their UTF-16 offset in `text`.
    let mut hay: Vec<(char, usize)> = Vec::with_capacity(text.len());
    let mut utf16 = 0usize;
    for ch in text.chars() {
        for lower in ch.to_lowercase() {
            hay.push((lower, utf16));
        }
        utf16 += ch.len_utf16();
    }

    // Substring match (on non-space query characters in contiguous order).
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

    // Fuzzy subsequence fallback.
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

fn rel_for(path: &Path, roots: &[PathBuf]) -> String {
    let multi = roots.len() > 1;
    let mut best: Option<&PathBuf> = None;
    for root in roots {
        if path.strip_prefix(root).is_ok()
            && best.is_none_or(|b| root.as_os_str().len() > b.as_os_str().len())
        {
            best = Some(root);
        }
    }
    if let Some(root) = best
        && let Ok(stripped) = path.strip_prefix(root)
    {
        let rel = stripped.to_string_lossy().replace('\\', "/");
        if multi && let Some(name) = root.file_name() {
            return format!("{}/{rel}", name.to_string_lossy());
        }
        return rel;
    }
    path.file_name()
        .map(|n| n.to_string_lossy().into_owned())
        .unwrap_or_else(|| display_path(path))
}

/// Scans headings across `roots` (using `index` when available) and returns ranked matches.
pub(crate) fn query_roots(
    roots: &[PathBuf],
    index: Option<&WorkspaceIndex>,
    open: &[(PathBuf, String)],
    ignore_case: bool,
    query: &str,
    limit: usize,
) -> WorkspaceHeadingsAnswer {
    let limit = limit.clamp(1, 200);
    let overlays: HashMap<String, &str> = open
        .iter()
        .filter_map(|(path, text)| place_key(path, ignore_case).map(|key| (key, text.as_str())))
        .collect();

    let mut seen_files: HashSet<String> = HashSet::new();
    let mut scored: Vec<(i32, WorkspaceHeadingItem)> = Vec::new();
    let mut scanned_headings = 0usize;
    let mut truncated = false;

    for root in roots {
        if truncated {
            break;
        }
        walk_indexed(
            index,
            root,
            Scope::Markdown,
            || false,
            |_| false,
            |path| {
                let Some(key) = place_key(path, ignore_case) else {
                    return true;
                };
                if !seen_files.insert(key.clone()) {
                    return true;
                }
                let owned;
                let content: &str = if let Some(&dirty) = overlays.get(&key) {
                    dirty
                } else {
                    let Some(bytes) = read_unless_binary(path).ok().flatten() else {
                        return true;
                    };
                    match encoding::decode(&bytes) {
                        Decoded::Text { text, .. } => {
                            owned = text;
                            &owned
                        }
                        Decoded::Unsupported { .. } => return true,
                    }
                };

                let rel = rel_for(path, roots);
                let shown_path = display_path(path);
                for anchor in heading_anchors(content) {
                    scanned_headings += 1;
                    if scanned_headings > MAX_SCANNED_HEADINGS {
                        truncated = true;
                        return false;
                    }
                    if anchor.text.is_empty() {
                        continue;
                    }
                    if let Some((score, matches)) = score_text(&anchor.text, query) {
                        let level_bonus = i32::from(7u8.saturating_sub(anchor.level));
                        scored.push((
                            score + level_bonus,
                            WorkspaceHeadingItem {
                                path: shown_path.clone(),
                                rel: rel.clone(),
                                line: anchor.line,
                                level: anchor.level,
                                text: anchor.text,
                                slug: anchor.slug,
                                matches,
                            },
                        ));
                    } else if !query.trim().is_empty()
                        && let Some((path_score, _)) =
                            score_text(&format!("{rel} {}", anchor.text), query)
                    {
                        scored.push((
                            path_score - 40,
                            WorkspaceHeadingItem {
                                path: shown_path.clone(),
                                rel: rel.clone(),
                                line: anchor.line,
                                level: anchor.level,
                                text: anchor.text,
                                slug: anchor.slug,
                                matches: Vec::new(),
                            },
                        ));
                    }
                }
                true
            },
        );
    }

    let total = scored.len();
    if !query.trim().is_empty() {
        scored.sort_by(|(sa, a), (sb, b)| {
            sb.cmp(sa)
                .then_with(|| a.rel.cmp(&b.rel))
                .then_with(|| a.line.cmp(&b.line))
        });
    } else {
        scored.sort_by(|(_, a), (_, b)| a.rel.cmp(&b.rel).then_with(|| a.line.cmp(&b.line)));
    }
    let items = scored
        .into_iter()
        .take(limit)
        .map(|(_, item)| item)
        .collect();
    WorkspaceHeadingsAnswer {
        items,
        total,
        truncated,
    }
}

/// Queries workspace headings across all open roots held in `state`.
pub(crate) fn query(
    state: &AppState,
    query: &str,
    buffers: &[Buffer],
    limit: usize,
) -> WorkspaceHeadingsAnswer {
    let roots: Vec<PathBuf> = state
        .access()
        .roots()
        .iter()
        .map(|root| root.path.clone())
        .collect();
    let open: Vec<(PathBuf, String)> = buffers
        .iter()
        .filter_map(|buffer| {
            let path = state.documents().get(buffer.id)?.path.clone();
            Some((path, buffer.text.clone()))
        })
        .collect();
    query_roots(
        &roots,
        Some(state.index()),
        &open,
        state.ignore_case(),
        query,
        limit,
    )
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use tempfile::tempdir;

    #[test]
    fn finds_headings_across_roots_skips_excluded_and_uses_dirty_buffers() {
        let dir = tempdir().unwrap();
        let root = dir.path();
        fs::create_dir_all(root.join("docs")).unwrap();
        fs::create_dir_all(root.join("node_modules/pkg")).unwrap();
        fs::write(
            root.join("docs/guide.md"),
            "# Getting Started\n\n## Install Steps\n",
        )
        .unwrap();
        fs::write(root.join("docs/api.md"), "# API Reference\n## Auth Flow\n").unwrap();
        fs::write(
            root.join("node_modules/pkg/README.md"),
            "# Excluded Install\n",
        )
        .unwrap();

        let roots = vec![root.to_path_buf()];
        let ignore_case = crate::platform::Platform::paths_ignore_case(&crate::platform::current());
        let ans = query_roots(&roots, None, &[], ignore_case, "install", 50);
        assert_eq!(ans.items.len(), 1);
        assert_eq!(ans.items[0].text, "Install Steps");
        assert_eq!(ans.items[0].slug, "install-steps");
        assert_eq!(ans.items[0].line, 3);
        assert_eq!(ans.items[0].rel, "docs/guide.md");

        // Dirty open buffer overrides disk content.
        let open = vec![(
            root.join("docs/api.md"),
            "# API Reference\n## Unsaved Magic Heading\n".to_owned(),
        )];
        let dirty = query_roots(&roots, None, &open, ignore_case, "magic", 50);
        assert_eq!(dirty.items.len(), 1);
        assert_eq!(dirty.items[0].text, "Unsaved Magic Heading");
        assert_eq!(dirty.items[0].slug, "unsaved-magic-heading");
    }
}
