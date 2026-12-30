//! Workspace link health check: scans every Markdown file in open workspace roots (respecting
//! unsaved open buffers and workspace-index exclusions) and reports broken file links, broken
//! `#anchor` links (same-file and cross-file, preserving `#L12` line suffixes), and orphan `.md`
//! files with zero incoming links from other workspace files.

use super::flow::Buffer;
use super::guard::{self, FileKind};
use super::rewrite::place_key;
use super::scan;
use super::walk::{Scope, rest_unless_binary, walk_indexed};
use crate::access::display_path;
use crate::documents::AppState;
use crate::error::AppError;
use crate::fs::encoding::{self, Decoded};
use crate::workspace::headings::{Heads, Stamp};
use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::path::{Path, PathBuf};
use std::sync::Arc;

/// Cap on reported broken links so huge repositories remain responsive.
pub(crate) const MAX_BROKEN_LINKS: usize = 2000;

#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub(crate) enum BrokenLinkKind {
    MissingFile,
    MissingHeading,
}

/// One broken file or `#anchor` link in a workspace Markdown file.
#[derive(Clone, Debug, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct BrokenWorkspaceLink {
    pub(crate) path: String,
    pub(crate) line: usize,
    pub(crate) column: usize,
    pub(crate) target: String,
    pub(crate) kind: BrokenLinkKind,
    pub(crate) reason: String,
}

/// Result of scanning open workspace roots for link health.
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkspaceLinkHealth {
    pub(crate) broken: Vec<BrokenWorkspaceLink>,
    pub(crate) orphans: Vec<String>,
    pub(crate) scanned_files: usize,
    pub(crate) truncated: bool,
}

/// The bytes of a file that is not binary, and the size and time it had after they were read.
fn read_stamped(path: &Path) -> std::io::Result<Option<(Vec<u8>, Stamp)>> {
    let mut file = File::open(path)?;
    let Some(bytes) = rest_unless_binary(&mut file)? else {
        return Ok(None);
    };
    let stamp = Stamp::of(&file.metadata()?);
    Ok(Some((bytes, stamp)))
}

fn column_utf16(text: &str, byte_offset: usize) -> usize {
    let line_start = text[..byte_offset]
        .rfind('\n')
        .map_or(0, |newline| newline + 1);
    text[line_start..byte_offset].encode_utf16().count()
}

/// Resolves a relative link path written inside `source_file` without touching disk when possible.
fn resolve_relative_path(source_file: &Path, rel_path: &str) -> Option<PathBuf> {
    let mut path = source_file.parent()?.to_path_buf();
    for segment in rel_path.split(['/', '\\']) {
        match segment {
            "" | "." => {}
            ".." => {
                if !path.pop() {
                    return None;
                }
            }
            name => path.push(name),
        }
    }
    Some(path)
}

/// Scans all open workspace roots for broken file links, broken `#anchor` links, and orphan `.md`
/// files. Open unsaved `buffers` override disk text.
pub(crate) fn check_workspace(
    state: &AppState,
    buffers: &[Buffer],
) -> Result<WorkspaceLinkHealth, AppError> {
    let ignore_case = state.access().ignore_case();
    let roots: Vec<PathBuf> = state
        .access()
        .roots()
        .iter()
        .map(|root| root.path.clone())
        .collect();
    if roots.is_empty() {
        return Ok(WorkspaceLinkHealth::default());
    }

    // Build map of open buffer text keyed by normalized path.
    let mut open_text: HashMap<String, String> = HashMap::new();
    for buf in buffers {
        if let Some(entry) = state.documents().get(buf.id)
            && !entry.path.as_os_str().is_empty()
            && let Some(key) = place_key(&entry.path, ignore_case)
        {
            open_text.insert(key, buf.text.clone());
        }
    }

    // Collect every Markdown file across open roots (deduplicated across nested roots).
    //
    // The headings of a file are the ones the heading index holds, when it holds them for this very
    // file. Otherwise they are found in the text that was read, and the index is asked to read the
    // file again. What the index does not know says nothing about the file.
    let index = state.index();
    let mut seen: HashSet<String> = HashSet::new();
    let mut md_files: Vec<(String, PathBuf, String)> = Vec::new();
    let mut workspace_anchors: HashMap<String, Arc<Heads>> = HashMap::new();
    let mut unconfirmed: Vec<PathBuf> = Vec::new();
    for root in &roots {
        walk_indexed(
            Some(index),
            root,
            Scope::Markdown,
            || false,
            |_| false,
            |path| {
                let Some(key) = place_key(path, ignore_case) else {
                    return true;
                };
                if !seen.insert(key.clone()) {
                    return true;
                }
                let (text, stored) = if let Some(buf) = open_text.get(&key) {
                    (buf.clone(), None)
                } else {
                    let Ok(Some((bytes, stamp))) = read_stamped(path) else {
                        return true;
                    };
                    let stored = index.headings().confirmed(path, stamp);
                    if stored.is_none() {
                        unconfirmed.push(path.to_path_buf());
                    }
                    let text = match encoding::decode(&bytes) {
                        Decoded::Text { text, .. } => text,
                        Decoded::Unsupported { display } => display,
                    };
                    (text, stored)
                };
                let heads = stored.unwrap_or_else(|| Arc::new(Heads::of(&text).0));
                workspace_anchors.insert(key.clone(), heads);
                md_files.push((key, path.to_path_buf(), text));
                true
            },
        );
    }

    index
        .headings()
        .reread(unconfirmed.iter().map(PathBuf::as_path));

    // Markdown files outside the workspace are read as links lead to them.
    let mut external_anchors: HashMap<String, Option<Arc<Heads>>> = HashMap::new();
    let mut exists_cache: HashMap<String, bool> = HashMap::new();

    let mut linked_targets: HashSet<String> = HashSet::new();
    let mut broken: Vec<BrokenWorkspaceLink> = Vec::new();
    let mut truncated = false;

    for (source_key, source_path, text) in &md_files {
        let shown_source = display_path(source_path);

        // 1. Check all local file links (and record incoming links for orphan detection).
        for link in scan::scan(text) {
            let Some(resolved) = resolve_relative_path(source_path, &link.path) else {
                continue;
            };
            let target_key = place_key(&resolved, ignore_case)
                .unwrap_or_else(|| resolved.to_string_lossy().into_owned());
            let exists = if workspace_anchors.contains_key(&target_key) {
                true
            } else {
                *exists_cache
                    .entry(target_key.clone())
                    .or_insert_with(|| resolved.exists())
            };
            if !exists {
                if broken.len() < MAX_BROKEN_LINKS {
                    broken.push(BrokenWorkspaceLink {
                        path: shown_source.clone(),
                        line: link.line,
                        column: column_utf16(text, link.span.start),
                        target: link.raw,
                        kind: BrokenLinkKind::MissingFile,
                        reason: "Missing file".into(),
                    });
                } else {
                    truncated = true;
                }
            } else if target_key != *source_key && workspace_anchors.contains_key(&target_key) {
                linked_targets.insert(target_key);
            }
        }

        // 2. Check all same-file and cross-file `#anchor` links.
        for anchor in scan::scan_anchors(text) {
            if anchor.path.is_empty() {
                let known = workspace_anchors
                    .get(source_key)
                    .is_some_and(|heads| heads.has_anchor(&anchor.fragment));
                if !known {
                    if broken.len() < MAX_BROKEN_LINKS {
                        broken.push(BrokenWorkspaceLink {
                            path: shown_source.clone(),
                            line: anchor.line,
                            column: column_utf16(text, anchor.fragment_span.start),
                            target: format!("#{}", anchor.raw_fragment),
                            kind: BrokenLinkKind::MissingHeading,
                            reason: format!("Missing heading #{}", anchor.fragment),
                        });
                    } else {
                        truncated = true;
                    }
                }
                continue;
            }

            let Some(resolved) = resolve_relative_path(source_path, &anchor.path) else {
                continue;
            };
            if guard::kind_of(&resolved) != Some(FileKind::Markdown) {
                continue;
            }
            let target_key = place_key(&resolved, ignore_case)
                .unwrap_or_else(|| resolved.to_string_lossy().into_owned());
            let exists = if workspace_anchors.contains_key(&target_key) {
                true
            } else {
                *exists_cache
                    .entry(target_key.clone())
                    .or_insert_with(|| resolved.exists())
            };
            // Missing target file is already reported as `MissingFile` in pass 1.
            if !exists {
                continue;
            }
            let target_anchors: Option<&Heads> =
                if let Some(ws) = workspace_anchors.get(&target_key) {
                    Some(ws)
                } else {
                    external_anchors
                        .entry(target_key)
                        .or_insert_with(|| {
                            let bytes = std::fs::read(&resolved).ok()?;
                            let text = match encoding::decode(&bytes) {
                                Decoded::Text { text, .. } => text,
                                Decoded::Unsupported { display } => display,
                            };
                            Some(Arc::new(Heads::of(&text).0))
                        })
                        .as_deref()
                };
            let Some(anchors) = target_anchors else {
                continue;
            };
            if anchors.has_anchor(&anchor.fragment)
                || guard::fragment_line(&anchor.fragment).is_some()
            {
                continue;
            }
            if broken.len() < MAX_BROKEN_LINKS {
                broken.push(BrokenWorkspaceLink {
                    path: shown_source.clone(),
                    line: anchor.line,
                    column: column_utf16(text, anchor.fragment_span.start),
                    target: format!("{}#{}", anchor.path, anchor.raw_fragment),
                    kind: BrokenLinkKind::MissingHeading,
                    reason: format!("Missing heading #{}", anchor.fragment),
                });
            } else {
                truncated = true;
            }
        }
    }

    broken.sort_by(|a, b| {
        a.path
            .to_lowercase()
            .cmp(&b.path.to_lowercase())
            .then_with(|| a.line.cmp(&b.line))
            .then_with(|| a.column.cmp(&b.column))
    });

    let mut orphans: Vec<String> = md_files
        .iter()
        .filter(|(key, _, _)| !linked_targets.contains(key))
        .map(|(_, path, _)| display_path(path))
        .collect();
    orphans.sort_by_cached_key(|p| p.to_lowercase());

    Ok(WorkspaceLinkHealth {
        broken,
        orphans,
        scanned_files: md_files.len(),
        truncated,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn link_health_detects_broken_files_anchors_orphans_line_suffixes_and_dirty_buffers() {
        let dir = tempfile::tempdir().expect("tempdir");
        let root = std::fs::canonicalize(dir.path()).expect("canon");
        let index_md = root.join("index.md");
        let api_md = root.join("api.md");
        let orphan_md = root.join("orphan.md");

        std::fs::write(
            &index_md,
            [
                "# Home",
                "",
                "Valid [API](api.md#endpoints) and [Line](api.md#L2).",
                "Broken file [Missing](missing.md).",
                "Broken local [Nope](#no-such-local).",
                "Broken remote [Bad](api.md#no-such-remote).",
            ]
            .join("\n"),
        )
        .expect("write index");
        std::fs::write(
            &api_md,
            "# API\n\n## Endpoints\n\nBack to [Home](index.md).\n",
        )
        .expect("write api");
        std::fs::write(&orphan_md, "# Orphan Note\n\nNobody links here.\n").expect("write orphan");

        let ignore_case = crate::platform::Platform::paths_ignore_case(&crate::platform::current());
        let state = AppState::new(ignore_case);
        state.access().grant_root(&root).expect("grant root");

        let health = check_workspace(&state, &[]).expect("health");
        assert_eq!(health.scanned_files, 3);
        assert!(!health.truncated);
        assert_eq!(health.orphans, vec![display_path(&orphan_md)]);

        let reasons: Vec<(&str, &str)> = health
            .broken
            .iter()
            .map(|b| (b.target.as_str(), b.reason.as_str()))
            .collect();
        assert_eq!(
            reasons,
            vec![
                ("missing.md", "Missing file"),
                ("#no-such-local", "Missing heading #no-such-local"),
                ("api.md#no-such-remote", "Missing heading #no-such-remote"),
            ]
        );

        // Dirty open buffer adding the missing heading clears that broken anchor immediately.
        let resolved_api = state.access().grant_file(&api_md).expect("grant api");
        let api_id = state.documents().register(&resolved_api, None, 0);
        let buffers = vec![Buffer {
            id: api_id,
            text: "# API\n\n## Endpoints\n\n## No Such Remote\n\nBack to [Home](index.md).\n"
                .into(),
        }];
        let after_dirty = check_workspace(&state, &buffers).expect("dirty health");
        assert_eq!(after_dirty.broken.len(), 2);
    }
}
