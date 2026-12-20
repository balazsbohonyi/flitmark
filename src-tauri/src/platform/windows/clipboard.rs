//! Reading text from the Windows clipboard.
//!
//! The web view refuses the page `navigator.clipboard.readText()` (it answers "Read permission
//! denied" at once, with no prompt), so Paste from the menu and the palette reads the clipboard
//! here. Ctrl+V does not come this way: the editor gets the browser's own paste event.

use std::ffi::c_void;
use std::ptr::null_mut;
use std::time::Duration;

/// The clipboard format of UTF-16 text (`CF_UNICODETEXT`).
const CF_UNICODETEXT: u32 = 13;
/// How many times to try to open the clipboard when another program has it, and the pause between.
const OPEN_TRIES: u32 = 10;
const OPEN_PAUSE: Duration = Duration::from_millis(10);

#[link(name = "user32")]
unsafe extern "system" {
    fn OpenClipboard(owner: *mut c_void) -> i32;
    fn CloseClipboard() -> i32;
    fn IsClipboardFormatAvailable(format: u32) -> i32;
    fn GetClipboardData(format: u32) -> *mut c_void;
}

#[link(name = "kernel32")]
unsafe extern "system" {
    fn GlobalLock(memory: *mut c_void) -> *mut c_void;
    fn GlobalUnlock(memory: *mut c_void) -> i32;
    fn GlobalSize(memory: *mut c_void) -> usize;
}

/// The text of UTF-16 `units` up to the first NUL, or all of them when there is none. Anything that
/// is not valid UTF-16 becomes U+FFFD. Line breaks are kept as they are.
fn text_of(units: &[u16]) -> String {
    let end = units
        .iter()
        .position(|&unit| unit == 0)
        .unwrap_or(units.len());
    String::from_utf16_lossy(&units[..end])
}

/// Closes the clipboard when it goes out of scope, so no return leaves it open for the next program.
struct Open;

impl Open {
    fn new() -> std::io::Result<Self> {
        for attempt in 0..OPEN_TRIES {
            // SAFETY: a null owner is allowed, and ties the open clipboard to the calling task.
            if unsafe { OpenClipboard(null_mut()) } != 0 {
                return Ok(Self);
            }
            if attempt + 1 < OPEN_TRIES {
                std::thread::sleep(OPEN_PAUSE);
            }
        }
        Err(std::io::Error::other(
            "another program is using the clipboard",
        ))
    }
}

impl Drop for Open {
    fn drop(&mut self) {
        // SAFETY: balances the successful OpenClipboard of `Open::new`, on the same thread.
        unsafe { CloseClipboard() };
    }
}

/// The text on the clipboard, or None when it holds none (an image, files, nothing).
pub(super) fn read_text() -> std::io::Result<Option<String>> {
    let _open = Open::new()?;
    // SAFETY: the clipboard is open, which these two calls need.
    if unsafe { IsClipboardFormatAvailable(CF_UNICODETEXT) } == 0 {
        return Ok(None);
    }
    // SAFETY: as above. The handle stays the clipboard's: it is locked and read, never freed.
    let handle = unsafe { GetClipboardData(CF_UNICODETEXT) };
    if handle.is_null() {
        return Ok(None);
    }
    // SAFETY: `handle` is the global memory the clipboard holds for CF_UNICODETEXT.
    let locked = unsafe { GlobalLock(handle) };
    if locked.is_null() {
        return Err(std::io::Error::last_os_error());
    }
    // SAFETY: `handle` is locked, so its size is the size of the block `locked` points to.
    let bytes = unsafe { GlobalSize(handle) };
    // SAFETY: the block is `bytes` long, global memory is suitably aligned for UTF-16, and nothing
    // writes it while it is locked and the clipboard is open here.
    let units = unsafe { std::slice::from_raw_parts(locked.cast::<u16>(), bytes / 2) };
    let text = text_of(units);
    // SAFETY: balances the successful GlobalLock above; `units` is not used after this.
    unsafe { GlobalUnlock(handle) };
    Ok(Some(text))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn units(text: &str) -> Vec<u16> {
        text.encode_utf16().collect()
    }

    #[test]
    fn text_stops_at_the_first_nul() {
        let mut raw = units("abc");
        raw.extend([0, 0, 0x41]);
        assert_eq!(text_of(&raw), "abc");
    }

    #[test]
    fn a_block_with_no_nul_is_read_whole() {
        assert_eq!(text_of(&units("abc")), "abc");
        assert_eq!(text_of(&[]), "");
    }

    #[test]
    fn line_breaks_and_unicode_are_kept_byte_for_byte() {
        let text = "one\r\ntwo\nthree\rfour é ü 日本 😀";
        assert_eq!(text_of(&units(text)), text);
    }

    #[test]
    fn a_lone_surrogate_becomes_the_replacement_character() {
        assert_eq!(text_of(&[0x61, 0xD800, 0x62]), "a\u{FFFD}b");
    }
}
