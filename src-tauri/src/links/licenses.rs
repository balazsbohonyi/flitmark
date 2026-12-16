//! The addresses of the Licenses dialog: the one list the app may open that no document wrote.
//!
//! The page shows `src/features/licenses/licenses.csv` and asks to open the address of a row. The
//! same file is built into this binary, and an address opens only when its exact text is one of the
//! two address columns there, so the page cannot name a place of its own (ISC-1388).

use super::Opener;
use super::guard::Approved;
use crate::error::AppError;
use std::collections::HashSet;
use std::sync::OnceLock;

/// The file the Licenses dialog reads, as it was when this binary was built.
const LICENSES_CSV: &str = include_str!("../../../src/features/licenses/licenses.csv");

/// The fields of one CSV record. A field in double quotes may hold commas and doubled quotes.
fn fields(line: &str) -> Vec<String> {
    let mut out = Vec::new();
    let mut field = String::new();
    let mut quoted = false;
    let mut chars = line.chars().peekable();
    while let Some(ch) = chars.next() {
        match (quoted, ch) {
            (true, '"') if chars.peek() == Some(&'"') => {
                field.push('"');
                chars.next();
            }
            (true, '"') => quoted = false,
            (true, _) => field.push(ch),
            (false, '"') => quoted = true,
            (false, ',') => out.push(std::mem::take(&mut field)),
            (false, _) => field.push(ch),
        }
    }
    out.push(field);
    out
}

/// Every address in the software and license columns of `csv`, without the header row.
fn addresses(csv: &str) -> HashSet<String> {
    let mut found = HashSet::new();
    for line in csv.lines().skip(1).filter(|line| !line.trim().is_empty()) {
        let columns = fields(line);
        for address in columns.iter().skip(3).take(2) {
            found.insert(address.clone());
        }
    }
    found
}

fn listed() -> &'static HashSet<String> {
    static LISTED: OnceLock<HashSet<String>> = OnceLock::new();
    LISTED.get_or_init(|| addresses(LICENSES_CSV))
}

/// The address as a target the opener may receive, when it is an `https` address the list holds
/// word for word. Anything else is refused, whatever it looks like.
fn approve_in(url: &str, list: &HashSet<String>) -> Result<Approved, AppError> {
    if url.starts_with("https://") && list.contains(url) {
        Ok(Approved::listed(url))
    } else {
        Err(AppError::NotAllowed(url.to_owned()))
    }
}

/// Opens `url` through `opener` when the Licenses list holds it, and does nothing otherwise.
pub(crate) fn open_listed_in(
    opener: &dyn Opener,
    url: &str,
    list: &HashSet<String>,
) -> Result<(), AppError> {
    opener.open(&approve_in(url, list)?)
}

/// [`open_listed_in`] against the list built into this binary.
pub(crate) fn open_listed(opener: &dyn Opener, url: &str) -> Result<(), AppError> {
    open_listed_in(opener, url, listed())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::cell::RefCell;

    /// An opener that records what it was given instead of starting a browser.
    #[derive(Default)]
    struct Recorder(RefCell<Vec<String>>);

    impl Opener for Recorder {
        fn open(&self, target: &Approved) -> Result<(), AppError> {
            self.0.borrow_mut().push(target.as_str().to_owned());
            Ok(())
        }
    }

    const SAMPLE: &str = "software,version,license,software_url,license_url\n\
        serde,1.0.0,MIT OR Apache-2.0,https://github.com/serde-rs/serde,https://spdx.org/licenses/MIT.html\n\
        \"a, b\",1,\"say \"\"hi\"\"\",https://a.test/b,https://spdx.org/licenses/ISC.html\n";

    #[test]
    fn licenses_read_both_address_columns_and_quoted_fields() {
        let list = addresses(SAMPLE);
        assert_eq!(list.len(), 4);
        assert!(list.contains("https://github.com/serde-rs/serde"));
        assert!(list.contains("https://spdx.org/licenses/MIT.html"));
        assert!(list.contains("https://a.test/b"));
        assert_eq!(
            fields("\"a, b\",1,\"say \"\"hi\"\"\",x,y"),
            ["a, b", "1", "say \"hi\"", "x", "y"]
        );
    }

    #[test]
    fn licenses_open_a_listed_address_and_nothing_else() {
        let list = addresses(SAMPLE);
        let opener = Recorder::default();
        assert!(open_listed_in(&opener, "https://a.test/b", &list).is_ok());
        for refused in [
            "",
            "https://a.test/b/",
            "https://A.test/b",
            "https://a.test/b ",
            "http://a.test/b",
            "file:///C:/Windows/System32/cmd.exe",
            "C:\\Windows\\System32\\cmd.exe",
            "https://evil.test/",
            "serde",
            // The column names and other fields are not addresses to open.
            "https://",
        ] {
            let error = open_listed_in(&opener, refused, &list).unwrap_err();
            assert_eq!(error.kind(), "not-allowed", "{refused:?}");
        }
        assert_eq!(*opener.0.borrow(), ["https://a.test/b"]);
    }

    #[test]
    fn licenses_refuse_an_http_address_even_when_the_list_holds_it() {
        let list = addresses("h,h,h,h,h\nx,1,MIT,http://x.test/,http://x.test/l\n");
        assert!(list.contains("http://x.test/"));
        let opener = Recorder::default();
        assert!(open_listed_in(&opener, "http://x.test/", &list).is_err());
        assert!(opener.0.borrow().is_empty());
    }

    #[test]
    fn licenses_built_in_list_holds_every_row_of_the_file() {
        let list = listed();
        let rows = LICENSES_CSV
            .lines()
            .skip(1)
            .filter(|l| !l.trim().is_empty())
            .count();
        assert!(rows > 300, "the list was built with {rows} rows");
        // Many rows share a license page, so the set is smaller than two addresses per row.
        assert!(
            list.len() > rows / 2,
            "{} addresses for {rows} rows",
            list.len()
        );
        assert!(list.iter().all(|address| address.starts_with("https://")));
        // Every address of every row opens, whatever the row's quoting looks like.
        let opener = Recorder::default();
        for line in LICENSES_CSV
            .lines()
            .skip(1)
            .filter(|l| !l.trim().is_empty())
        {
            for address in fields(line).iter().skip(3).take(2) {
                assert!(open_listed(&opener, address).is_ok(), "{address}");
            }
        }
        assert!(list.contains("https://spdx.org/licenses/MIT.html"));
        // The one address the About dialog opens has its own command and is not on this list.
        assert!(!list.contains(crate::links::guard::PROJECT_PAGE));
        assert!(open_listed(&opener, "https://spdx.org/licenses/MIT.html").is_ok());
        let opened = opener.0.borrow().len();
        assert!(open_listed(&opener, "https://example.com/").is_err());
        assert_eq!(
            opener.0.borrow().len(),
            opened,
            "a refused address opens nothing"
        );
    }
}
