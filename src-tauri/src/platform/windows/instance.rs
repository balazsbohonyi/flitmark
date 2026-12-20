//! One running app for each data folder, through a named pipe.
//!
//! The pipe is both the lock and the way in. The first process makes it, which only one can do; a
//! later one finds it taken, writes its paths to it and ends. The system removes the pipe with the
//! process, so a crash leaves nothing behind.
//!
//! One exchange: a `u32` length and that many bytes of JSON (a list of paths) one way, and one
//! byte of answer back.

use crate::platform::{Claim, OnLaunch};
use std::fs::File;
use std::io::{Error, ErrorKind, Read as _, Result, Write as _};
use std::os::windows::fs::OpenOptionsExt as _;
use std::os::windows::io::{AsRawHandle as _, FromRawHandle as _, OwnedHandle};
use std::path::PathBuf;
use std::sync::{Arc, mpsc};
use std::time::{Duration, Instant};
use windows::Win32::Foundation::{ERROR_PIPE_CONNECTED, HANDLE};
use windows::Win32::Storage::FileSystem::{FILE_FLAG_FIRST_PIPE_INSTANCE, PIPE_ACCESS_DUPLEX};
use windows::Win32::System::Pipes::{
    ConnectNamedPipe, CreateNamedPipeW, GetNamedPipeServerProcessId, PIPE_REJECT_REMOTE_CLIENTS,
    PIPE_TYPE_BYTE, PIPE_UNLIMITED_INSTANCES,
};
use windows::Win32::UI::WindowsAndMessaging::AllowSetForegroundWindow;
use windows_core::HSTRING;

/// How long a launch tries to hand over, or waits for a closing app to be gone.
const PATIENCE: Duration = Duration::from_secs(15);
const PAUSE: Duration = Duration::from_millis(25);
/// A command line holds 32,767 characters at most, so no real launch comes near this.
const LONGEST: u32 = 1024 * 1024;

const TAKEN: u8 = 1;
const CLOSING: u8 = 0;

/// Makes one end of the pipe. With `first`, only when nobody has the pipe yet.
fn make_end(name: &str, first: bool) -> Result<OwnedHandle> {
    let mut mode = PIPE_ACCESS_DUPLEX;
    if first {
        mode |= FILE_FLAG_FIRST_PIPE_INSTANCE;
    }
    // SAFETY: the name is a live, NUL-terminated string for the length of the call, and no
    // security attributes are passed, so the pipe gets the default ones: only this user, the
    // administrators and the system may write to it.
    let handle = unsafe {
        CreateNamedPipeW(
            &HSTRING::from(name),
            mode,
            PIPE_TYPE_BYTE | PIPE_REJECT_REMOTE_CLIENTS,
            PIPE_UNLIMITED_INSTANCES,
            4096,
            4096,
            0,
            None,
        )
    };
    if handle.is_invalid() {
        return Err(Error::last_os_error());
    }
    // SAFETY: the call succeeded, so this is an open handle that nothing else owns.
    Ok(unsafe { OwnedHandle::from_raw_handle(handle.0) })
}

/// Waits until a launch connects to this end.
fn wait_for_launch(end: &OwnedHandle) -> Result<()> {
    // SAFETY: the handle is open for as long as `end` is borrowed, and the call is synchronous.
    match unsafe { ConnectNamedPipe(HANDLE(end.as_raw_handle()), None) } {
        Ok(()) => Ok(()),
        // It connected between the making of this end and the wait.
        Err(error) if error.code() == ERROR_PIPE_CONNECTED.to_hresult() => Ok(()),
        Err(error) => Err(error.into()),
    }
}

/// Reads the paths of one launch and answers it.
fn answer(mut pipe: File, on_launch: &OnLaunch) -> Result<()> {
    let mut length = [0; 4];
    pipe.read_exact(&mut length)?;
    let length = u32::from_le_bytes(length);
    if length > LONGEST {
        return Err(ErrorKind::InvalidData.into());
    }
    let mut body = vec![0; length as usize];
    pipe.read_exact(&mut body)?;
    let paths: Vec<String> = serde_json::from_slice(&body)?;
    let taken = on_launch(paths.into_iter().map(PathBuf::from).collect());
    pipe.write_all(&[if taken { TAKEN } else { CLOSING }])?;
    // Waits until the launch has read the answer, which closing the pipe would throw away.
    pipe.sync_all()
}

/// Answers launches until the app ends. Each gets a thread, so one that connects and says nothing
/// holds up no other.
fn serve(name: &str, mut end: OwnedHandle, on_launch: &Arc<OnLaunch>) {
    loop {
        let connected = wait_for_launch(&end);
        // The next end is made before this one is let go, so the name is never free.
        let Ok(next) = make_end(name, false) else {
            return;
        };
        let current = std::mem::replace(&mut end, next);
        if connected.is_ok() {
            let on_launch = Arc::clone(on_launch);
            std::thread::spawn(move || {
                // A launch that broke off has nobody left to tell.
                let _ = answer(File::from(current), &on_launch);
            });
        }
    }
}

/// Gives the paths to the app that has the pipe. True when it took them.
fn hand_over(name: &str, paths: &[PathBuf]) -> Result<bool> {
    let mut pipe = std::fs::OpenOptions::new()
        .read(true)
        .write(true)
        // Anonymous: whoever is on the other end cannot act with this process's rights.
        .security_qos_flags(0)
        .open(name)?;
    let mut server = 0;
    // SAFETY: the handle is open while `pipe` lives and `server` outlives the call.
    if unsafe { GetNamedPipeServerProcessId(HANDLE(pipe.as_raw_handle()), &raw mut server) }.is_ok()
    {
        // Windows lets this process, which the user just started, pass on the right to come to the
        // front. Without it the window would only flash in the taskbar.
        // SAFETY: a plain call with a process id. Being refused costs only the focus.
        let _ = unsafe { AllowSetForegroundWindow(server) };
    }
    let paths: Vec<_> = paths.iter().map(|path| path.to_string_lossy()).collect();
    let body = serde_json::to_vec(&paths)?;
    let length = u32::try_from(body.len()).map_err(|_| ErrorKind::InvalidInput)?;
    let mut message = length.to_le_bytes().to_vec();
    message.extend(body);
    pipe.write_all(&message)?;
    let mut answer = [CLOSING];
    pipe.read_exact(&mut answer)?;
    Ok(answer[0] == TAKEN)
}

/// [`hand_over`] that gives up after `patience`, for an app that has stopped answering.
fn hand_over_within(name: &str, paths: &[PathBuf], patience: Duration) -> Result<bool> {
    let (done, outcome) = mpsc::channel();
    let (name, paths) = (name.to_owned(), paths.to_vec());
    std::thread::spawn(move || done.send(hand_over(&name, &paths)));
    outcome
        .recv_timeout(patience)
        .unwrap_or_else(|_| Err(ErrorKind::TimedOut.into()))
}

pub(super) fn claim(key: &str, paths: &[PathBuf], on_launch: OnLaunch) -> Claim {
    claim_within(key, paths, on_launch, PATIENCE)
}

fn claim_within(key: &str, paths: &[PathBuf], on_launch: OnLaunch, patience: Duration) -> Claim {
    let name = format!(r"\\.\pipe\flitmark-{key}");
    let deadline = Instant::now() + patience;
    loop {
        if let Ok(end) = make_end(&name, true) {
            let on_launch = Arc::new(on_launch);
            std::thread::spawn(move || serve(&name, end, &on_launch));
            return Claim::First;
        }
        let left = deadline.saturating_duration_since(Instant::now());
        if left.is_zero() {
            return Claim::NoAnswer;
        }
        // Not taken means that the app is closing. An error means that it has just gone, or that
        // every end was busy for a moment. Both are worth another try.
        if matches!(hand_over_within(&name, paths, left), Ok(true)) {
            return Claim::HandedOver;
        }
        std::thread::sleep(PAUSE);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::Mutex;
    use std::sync::atomic::{AtomicBool, Ordering};

    fn key(test: &str) -> String {
        format!("test-{test}-{}", std::process::id())
    }

    fn nobody() -> OnLaunch {
        Box::new(|_| panic!("this claim must not become the first"))
    }

    #[test]
    fn single_instance_hands_the_paths_of_every_later_launch_to_the_first() {
        let key = key("many");
        let seen = Arc::new(Mutex::new(Vec::new()));
        let sink = Arc::clone(&seen);
        let first = claim(
            &key,
            &[],
            Box::new(move |paths| {
                sink.lock().expect("not poisoned").extend(paths);
                true
            }),
        );
        assert_eq!(first, Claim::First);
        let path = |n: usize| PathBuf::from(format!(r"C:\ő {n}.md"));
        let launches: Vec<_> = (0..12)
            .map(|n| {
                let key = key.clone();
                std::thread::spawn(move || claim(&key, &[path(n)], nobody()))
            })
            .collect();
        for launch in launches {
            assert_eq!(launch.join().expect("joins"), Claim::HandedOver);
        }
        let mut seen = seen.lock().expect("not poisoned").clone();
        seen.sort();
        let mut wanted: Vec<_> = (0..12).map(path).collect();
        wanted.sort();
        assert_eq!(seen, wanted);
    }

    #[test]
    fn single_instance_lets_another_data_folder_have_its_own() {
        assert_eq!(claim(&key("one"), &[], Box::new(|_| true)), Claim::First);
        assert_eq!(claim(&key("two"), &[], Box::new(|_| true)), Claim::First);
    }

    #[test]
    fn single_instance_waits_for_an_app_that_is_closing() {
        let key = key("closing");
        let asked = Arc::new(AtomicBool::new(false));
        let flag = Arc::clone(&asked);
        let closing = claim(
            &key,
            &[],
            Box::new(move |_| {
                flag.store(true, Ordering::SeqCst);
                false
            }),
        );
        assert_eq!(closing, Claim::First);
        let waited = claim_within(&key, &[], nobody(), Duration::from_millis(300));
        assert_eq!(waited, Claim::NoAnswer);
        assert!(asked.load(Ordering::SeqCst));
    }

    #[test]
    fn single_instance_gets_past_a_launch_that_says_nothing() {
        let key = key("silent");
        assert_eq!(claim(&key, &[], Box::new(|_| true)), Claim::First);
        let silent = File::open(format!(r"\\.\pipe\flitmark-{key}"));
        assert!(silent.is_ok());
        assert_eq!(claim(&key, &[], nobody()), Claim::HandedOver);
    }
}
