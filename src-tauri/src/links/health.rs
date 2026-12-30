//! Workspace link health check: scans every Markdown file in open workspace roots (respecting
//! unsaved open buffers and workspace-index exclusions) and reports broken file links, broken
//! `#anchor` links (same-file and cross-file, preserving `#L12` line suffixes), and orphan `.md`
//! files with zero incoming links from other workspace files.
//!
//! The headings and links come from the index for every file that is on the disk as it was when the
//! index read it ([`listed`]). Only the others are read.

use super::flow::Buffer;
use super::guard::{self, FileKind};
use super::listed::{self, Listed, Reading};
use super::packed::Links;
use super::rewrite::{LinkBase, place_key};
use super::walk::{Class, read_unless_binary};
use crate::access::display_path;
use crate::documents::AppState;
use crate::error::AppError;
use crate::fs::encoding;
use crate::workspace::headings::Heads;
use crate::workspace::index::WorkspaceIndex;
use serde::Serialize;
use std::collections::{HashMap, HashSet};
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

/// One file as the check goes through it.
#[derive(Debug)]
struct Source {
    key: String,
    path: PathBuf,
    base: LinkBase,
    links: Arc<Links>,
}

/// The headings and links of a text.
fn parts_of(text: &str) -> (Arc<Heads>, Arc<Links>) {
    // Links that cannot be packed are those of a text of 4 GiB, which nothing here can hold.
    let links = Links::of(text).unwrap_or_default();
    (Arc::new(Heads::of(text).0), Arc::new(links))
}

/// The headings and links of a file, held or read. `None` for one that is binary or cannot be read.
fn parts_in(file: &Listed) -> Option<(Arc<Heads>, Arc<Links>)> {
    if let Some(stored) = &file.stored {
        if stored.class == Class::Binary {
            return None;
        }
        if let (Some(heads), Some(links)) = (&stored.heads, &stored.links) {
            return Some((Arc::clone(heads), Arc::clone(links)));
        }
    }
    let bytes = read_unless_binary(&file.path).ok()??;
    Some(parts_of(&encoding::decode(&bytes).into_text()))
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
/// files. Open unsaved `buffers` override disk text. `None` when `stop` said so. `on_file` hears how
/// far it is before each file.
pub(crate) fn check_workspace(
    state: &AppState,
    buffers: &[Buffer],
    stop: impl Fn() -> bool + Sync,
    on_file: impl FnMut(Reading),
) -> Result<Option<WorkspaceLinkHealth>, AppError> {
    let ignore_case = state.access().ignore_case();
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
    Ok(check(
        &roots,
        Some(state.index()),
        ignore_case,
        &open,
        &stop,
        on_file,
    ))
}

/// [`check_workspace`] on these roots. `open` is the unsaved text of open documents, by their files.
pub(crate) fn check(
    roots: &[PathBuf],
    index: Option<&WorkspaceIndex>,
    ignore_case: bool,
    open: &[(PathBuf, String)],
    stop: &(impl Fn() -> bool + Sync),
    mut on_file: impl FnMut(Reading),
) -> Option<WorkspaceLinkHealth> {
    let open_text: HashMap<String, &str> = open
        .iter()
        .filter_map(|(path, text)| Some((place_key(path, ignore_case)?, text.as_str())))
        .collect();

    // Every Markdown file across open roots, each once.
    let files = listed::list(roots, index, ignore_case, stop)?;
    let mut sources: Vec<Source> = Vec::with_capacity(files.len());
    let mut workspace_anchors: HashMap<String, Arc<Heads>> = HashMap::with_capacity(files.len());
    let total = files.len();
    for (read, file) in files.into_iter().enumerate() {
        if stop() {
            return None;
        }
        on_file(Reading { read, files: total });
        let parts = match open_text.get(&file.key) {
            Some(text) => Some(parts_of(text)),
            None => parts_in(&file),
        };
        let (Some((heads, links)), Some(base)) = (parts, LinkBase::of(&file.path)) else {
            continue;
        };
        workspace_anchors.insert(file.key.clone(), heads);
        sources.push(Source {
            key: file.key,
            path: file.path,
            base,
            links,
        });
    }

    // Markdown files outside the workspace are read as links lead to them.
    let mut external_anchors: HashMap<String, Option<Arc<Heads>>> = HashMap::new();
    let mut exists_cache: HashMap<String, bool> = HashMap::new();

    let mut linked_targets: HashSet<String> = HashSet::new();
    let mut broken: Vec<BrokenWorkspaceLink> = Vec::new();
    let mut truncated = false;

    for source in &sources {
        if stop() {
            return None;
        }
        // Whether a link leads to something: a file of the workspace, or one the disk is asked for.
        let mut exists_at = |key: &str, link_path: &str| {
            workspace_anchors.contains_key(key)
                || *exists_cache.entry(key.to_owned()).or_insert_with(|| {
                    resolve_relative_path(&source.path, link_path).is_some_and(|path| path.exists())
                })
        };

        // 1. Check all local file links (and record incoming links for orphan detection).
        for link in source.links.to_files() {
            let Some(target_key) = source.base.key(link.path, ignore_case) else {
                continue;
            };
            if !exists_at(&target_key, link.path) {
                if broken.len() < MAX_BROKEN_LINKS {
                    broken.push(BrokenWorkspaceLink {
                        path: display_path(&source.path),
                        line: link.line,
                        column: link.column,
                        target: link.raw.to_owned(),
                        kind: BrokenLinkKind::MissingFile,
                        reason: "Missing file".into(),
                    });
                } else {
                    truncated = true;
                }
            } else if target_key != source.key && workspace_anchors.contains_key(&target_key) {
                linked_targets.insert(target_key);
            }
        }

        // 2. Check all same-file and cross-file `#anchor` links.
        for anchor in source.links.to_headings() {
            if anchor.path.is_empty() {
                let known = workspace_anchors
                    .get(&source.key)
                    .is_some_and(|heads| heads.has_anchor(anchor.fragment));
                if !known {
                    if broken.len() < MAX_BROKEN_LINKS {
                        broken.push(BrokenWorkspaceLink {
                            path: display_path(&source.path),
                            line: anchor.line,
                            column: anchor.column,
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

            let Some(target_key) = source.base.key(anchor.path, ignore_case) else {
                continue;
            };
            if guard::kind_of(Path::new(&target_key)) != Some(FileKind::Markdown) {
                continue;
            }
            // Missing target file is already reported as `MissingFile` in pass 1.
            if !exists_at(&target_key, anchor.path) {
                continue;
            }
            let target_anchors: Option<&Heads> =
                if let Some(ws) = workspace_anchors.get(&target_key) {
                    Some(ws)
                } else {
                    external_anchors
                        .entry(target_key)
                        .or_insert_with(|| {
                            let path = resolve_relative_path(&source.path, anchor.path)?;
                            let text = encoding::decode(&std::fs::read(path).ok()?).into_text();
                            Some(Arc::new(Heads::of(&text).0))
                        })
                        .as_deref()
                };
            let Some(anchors) = target_anchors else {
                continue;
            };
            if anchors.has_anchor(anchor.fragment)
                || guard::fragment_line(anchor.fragment).is_some()
            {
                continue;
            }
            if broken.len() < MAX_BROKEN_LINKS {
                broken.push(BrokenWorkspaceLink {
                    path: display_path(&source.path),
                    line: anchor.line,
                    column: anchor.column,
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

    let mut orphans: Vec<String> = sources
        .iter()
        .filter(|source| !linked_targets.contains(&source.key))
        .map(|source| display_path(&source.path))
        .collect();
    orphans.sort_by_cached_key(|p| p.to_lowercase());

    Some(WorkspaceLinkHealth {
        broken,
        orphans,
        scanned_files: sources.len(),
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

        let check = |buffers: &[Buffer]| {
            let checked = check_workspace(&state, buffers, || false, |_| {}).expect("health");
            checked.expect("nothing stops it")
        };
        let health = check(&[]);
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
        let after_dirty = check(&buffers);
        assert_eq!(after_dirty.broken.len(), 2);
    }
}
