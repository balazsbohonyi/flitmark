//! Workspace-wide heading search (`#` in `Ctrl+P`): what the page asks and gets. The searching is
//! done by [`crate::workspace::headings`], from the headings it holds; nothing here reads a file.

use crate::documents::AppState;
use crate::links::flow::Buffer;
use serde::Serialize;
use std::path::PathBuf;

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
#[derive(Clone, Debug, Default, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct WorkspaceHeadingsAnswer {
    pub(crate) items: Vec<WorkspaceHeadingItem>,
    pub(crate) total: usize,
    /// Some headings are left out: too many of them, or a file too large to be read.
    pub(crate) truncated: bool,
    /// Headings are still being read, so asking again finds more.
    pub(crate) reading: bool,
    /// Files whose headings were searched, of `files` there are.
    pub(crate) files_read: usize,
    pub(crate) files: usize,
}

/// Holds the unsaved text of open documents for the searches of one palette opening.
pub(crate) fn begin(state: &AppState, session: u64, buffers: &[Buffer]) {
    let unsaved: Vec<(PathBuf, String)> = buffers
        .iter()
        .filter_map(|buffer| {
            let path = state.documents().get(buffer.id)?.path.clone();
            Some((path, buffer.text.clone()))
        })
        .collect();
    state.index().headings().begin(session, &unsaved);
}

/// Searches the headings of every open root. `search` is the number `begin_search` gave; when a
/// newer search began, the answer is empty and says there is more to come.
pub(crate) fn query(
    state: &AppState,
    search: u64,
    query: &str,
    limit: usize,
) -> WorkspaceHeadingsAnswer {
    state
        .index()
        .headings()
        .search(search, query, limit)
        .unwrap_or_else(|| WorkspaceHeadingsAnswer {
            reading: true,
            ..WorkspaceHeadingsAnswer::default()
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::path::Path;
    use tempfile::tempdir;

    fn ask(state: &AppState, text: &str) -> WorkspaceHeadingsAnswer {
        query(state, state.index().headings().begin_search(), text, 50)
    }

    #[test]
    fn finds_headings_across_roots_skips_excluded_and_uses_dirty_buffers() {
        let dir = tempdir().expect("a temp dir");
        let root = fs::canonicalize(dir.path()).expect("resolves");
        let write = |rel: &str, text: &str| {
            let path = root.join(rel);
            fs::create_dir_all(path.parent().unwrap_or(Path::new(""))).expect("made");
            fs::write(path, text).expect("written");
        };
        write(
            "one/docs/guide.md",
            "# Getting Started\n\n## Install Steps\n",
        );
        write("one/docs/api.md", "# API Reference\n## Auth Flow\n");
        write("one/node_modules/pkg/README.md", "# Excluded Install\n");
        write("two/setup.md", "# Install\n");

        let state = AppState::new(crate::platform::Platform::paths_ignore_case(
            &crate::platform::current(),
        ));
        state.index().headings().by_hand();
        for name in ["one", "two"] {
            state
                .access()
                .grant_root(&root.join(name))
                .expect("granted");
            state.index().add_root_now(&root.join(name));
        }
        state.index().headings().settle();

        let found = ask(&state, "install");
        let rows: Vec<(&str, &str, usize)> = found
            .items
            .iter()
            .map(|item| (item.rel.as_str(), item.slug.as_str(), item.line))
            .collect();
        assert_eq!(
            rows,
            [
                ("two/setup.md", "install", 1),
                ("one/docs/guide.md", "install-steps", 3)
            ]
        );
        assert!(!found.reading && !found.truncated);

        // An open document with unsaved edits is searched as it is in its tab.
        let api = state
            .access()
            .grant_file(&root.join("one/docs/api.md"))
            .expect("granted");
        let id = state.documents().register(&api, None, 0);
        let buffers = [Buffer {
            id,
            text: "# API Reference\n## Unsaved Magic Heading\n".into(),
        }];
        begin(&state, 7, &buffers);
        let unsaved = ask(&state, "magic");
        assert_eq!(unsaved.items.len(), 1);
        assert_eq!(unsaved.items[0].text, "Unsaved Magic Heading");
        assert_eq!(unsaved.items[0].slug, "unsaved-magic-heading");
        assert_eq!(ask(&state, "auth flow").total, 0);
        state.index().headings().end(7);
        assert_eq!(ask(&state, "magic").total, 0);
    }
}
