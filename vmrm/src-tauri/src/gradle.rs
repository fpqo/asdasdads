use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::fs;
use std::io::{BufRead, BufReader, Read};
use std::path::{Component, Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU32, Ordering};
use std::sync::{Arc, Mutex};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State};

use crate::{granted_folder, Granted};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[cfg(windows)]
const CREATE_NO_WINDOW: u32 = 0x0800_0000;

#[cfg(windows)]
mod job {
    use std::ffi::c_void;
    use std::os::windows::io::AsRawHandle;

    #[link(name = "kernel32")]
    extern "system" {
        fn CreateJobObjectW(attrs: *mut c_void, name: *const u16) -> *mut c_void;
        fn AssignProcessToJobObject(job: *mut c_void, process: *mut c_void) -> i32;
        fn TerminateJobObject(job: *mut c_void, code: u32) -> i32;
        fn CloseHandle(handle: *mut c_void) -> i32;
    }

    pub struct Job(*mut c_void);

    unsafe impl Send for Job {}
    unsafe impl Sync for Job {}

    impl Job {
        pub fn attach(child: &std::process::Child) -> Option<Job> {
            let h = unsafe { CreateJobObjectW(std::ptr::null_mut(), std::ptr::null()) };
            if h.is_null() {
                return None;
            }
            let job = Job(h);
            let ok = unsafe { AssignProcessToJobObject(job.0, child.as_raw_handle() as *mut c_void) };
            (ok != 0).then_some(job)
        }

        pub fn kill(&self) {
            unsafe {
                TerminateJobObject(self.0, 1);
            }
        }
    }

    impl Drop for Job {
        fn drop(&mut self) {
            unsafe {
                CloseHandle(self.0);
            }
        }
    }
}

#[cfg(not(windows))]
mod job {
    pub struct Job;

    impl Job {
        pub fn attach(_: &std::process::Child) -> Option<Job> {
            None
        }

        pub fn kill(&self) {}
    }
}

struct Run {
    pid: u32,
    job: Option<Arc<job::Job>>,
}

#[derive(Default)]
pub struct Gradle {
    runs: Mutex<HashMap<u32, Run>>,
    next: AtomicU32,
}

#[derive(Clone, Serialize)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum GradleEvent {
    Line { text: String, err: bool },
    Exit { code: Option<i32> },
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GradleStart {
    id: u32,
    root: String,
    args: Vec<String>,
    java: Option<String>,
}

#[derive(Clone, Serialize)]
pub struct JavaHome {
    path: String,
    version: u32,
    name: String,
}

fn java_version(dir: &Path) -> Option<u32> {
    let text = fs::read_to_string(dir.join("release")).ok()?;
    let v = text.lines().find_map(|l| l.strip_prefix("JAVA_VERSION="))?.trim().trim_matches('"').to_string();
    let mut parts = v.split(|c: char| !c.is_ascii_digit());
    let first: u32 = parts.next()?.parse().ok()?;
    if first == 1 {
        parts.next()?.parse().ok()
    } else {
        Some(first)
    }
}

fn java_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    for var in ["ProgramFiles", "ProgramW6432", "ProgramFiles(x86)"] {
        if let Some(p) = std::env::var_os(var) {
            let p = PathBuf::from(p);
            for v in ["Eclipse Adoptium", "Java", "Microsoft", "Zulu", "Amazon Corretto", "BellSoft", "Semeru", "OpenJDK", "AdoptOpenJDK", "Eclipse Foundation"] {
                roots.push(p.join(v));
            }
        }
    }
    if let Some(h) = std::env::var_os("USERPROFILE").or_else(|| std::env::var_os("HOME")) {
        let h = PathBuf::from(h);
        roots.push(h.join(".jdks"));
        roots.push(h.join(".gradle").join("jdks"));
    }
    if let Some(g) = std::env::var_os("GRADLE_USER_HOME") {
        roots.push(PathBuf::from(g).join("jdks"));
    }
    roots
}

pub fn java_homes() -> Vec<JavaHome> {
    let exe = if cfg!(windows) { "java.exe" } else { "java" };
    let javac = if cfg!(windows) { "javac.exe" } else { "javac" };
    let mut seen = HashSet::new();
    let mut out = Vec::new();
    let mut consider = |dir: PathBuf| {
        if !dir.join("bin").join(exe).is_file() || !dir.join("bin").join(javac).is_file() {
            return;
        }
        let key = fs::canonicalize(&dir).unwrap_or(dir.clone());
        if !seen.insert(key) {
            return;
        }
        if let Some(version) = java_version(&dir) {
            let name = dir.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
            out.push(JavaHome { path: dir.to_string_lossy().into_owned(), version, name });
        }
    };
    if let Some(j) = std::env::var_os("JAVA_HOME") {
        let j = j.to_string_lossy().trim_end_matches(['\\', '/']).to_string();
        if !j.is_empty() {
            consider(PathBuf::from(j));
        }
    }
    for root in java_roots() {
        let Ok(list) = fs::read_dir(&root) else { continue };
        for e in list.flatten() {
            let p = e.path();
            if !p.is_dir() {
                continue;
            }
            consider(p.clone());
            if let Ok(inner) = fs::read_dir(&p) {
                for e2 in inner.flatten() {
                    if e2.path().is_dir() {
                        consider(e2.path());
                    }
                }
            }
        }
    }
    out.sort_by(|a, b| b.version.cmp(&a.version).then(a.path.cmp(&b.path)));
    out
}

#[tauri::command]
pub async fn gradle_javas() -> Vec<JavaHome> {
    tauri::async_runtime::spawn_blocking(java_homes).await.unwrap_or_default()
}

const FLAGS: &[&str] = &[
    "--offline",
    "--stacktrace",
    "--info",
    "--debug",
    "--refresh-dependencies",
    "--rerun-tasks",
    "--continue",
    "--no-daemon",
    "--parallel",
];

fn wrapper() -> &'static str {
    if cfg!(windows) {
        "gradlew.bat"
    } else {
        "gradlew"
    }
}

fn build_root(dir: &Path) -> Option<PathBuf> {
    let settings = |d: &Path| d.join("settings.gradle").is_file() || d.join("settings.gradle.kts").is_file();
    let has = |d: &Path| d.join(wrapper()).is_file();
    dir.ancestors()
        .take(5)
        .find(|d| settings(d) && has(d))
        .or_else(|| dir.ancestors().take(5).find(|d| has(d)))
        .map(Path::to_path_buf)
}

fn task_ok(t: &str) -> bool {
    !t.is_empty() && t.len() <= 128 && t.chars().all(|c| c.is_ascii_alphanumeric() || c == ':' || c == '_' || c == '-' || c == '.')
        && !t.starts_with('-')
}

fn prefix(root: &Path, dir: &Path) -> Result<String, String> {
    let rel = dir.strip_prefix(root).map_err(|_| "invalid project folder".to_string())?;
    let mut parts = Vec::new();
    for c in rel.components() {
        match c {
            Component::Normal(s) => {
                let s = s.to_string_lossy();
                if !task_ok(&s) || s.contains(':') {
                    return Err(format!("unsupported subproject folder: {s}"));
                }
                parts.push(s.into_owned());
            }
            _ => return Err("invalid project folder".into()),
        }
    }
    Ok(if parts.is_empty() { String::new() } else { format!(":{}:", parts.join(":")) })
}

pub fn gradle_args(root: &Path, dir: &Path, tasks: &[String]) -> Result<Vec<String>, String> {
    let pre = prefix(root, dir)?;
    let mut args = vec!["--console=plain".to_string()];
    let mut any = false;
    for t in tasks {
        let t = t.trim();
        if t.is_empty() {
            continue;
        }
        if t.starts_with("--") {
            if !FLAGS.contains(&t) {
                return Err(format!("unsupported option: {t}"));
            }
            args.push(t.to_string());
            continue;
        }
        if !task_ok(t) {
            return Err(format!("invalid task: {t}"));
        }
        any = true;
        args.push(if t.starts_with(':') { t.to_string() } else { format!("{pre}{t}") });
    }
    if !any {
        return Err("no task".into());
    }
    if args.len() > 64 {
        return Err("too many tasks".into());
    }
    Ok(args)
}

fn decode(bytes: &[u8]) -> String {
    let end = bytes.iter().rposition(|b| *b != b'\n' && *b != b'\r').map_or(0, |i| i + 1);
    String::from_utf8_lossy(&bytes[..end]).into_owned()
}

fn pump<R: Read + Send + 'static>(src: R, err: bool, out: Channel<GradleEvent>) -> std::thread::JoinHandle<()> {
    std::thread::spawn(move || {
        let mut reader = BufReader::new(src);
        let mut buf = Vec::new();
        loop {
            buf.clear();
            match reader.read_until(b'\n', &mut buf) {
                Ok(0) | Err(_) => break,
                Ok(_) => {
                    let _ = out.send(GradleEvent::Line { text: decode(&buf), err });
                }
            }
        }
    })
}

fn kill_tree(pid: u32) {
    #[cfg(windows)]
    {
        let _ = Command::new("taskkill")
            .args(["/PID", &pid.to_string(), "/T", "/F"])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .creation_flags(CREATE_NO_WINDOW)
            .status();
    }
    #[cfg(not(windows))]
    {
        let _ = Command::new("kill").args(["-TERM", &pid.to_string()]).status();
    }
}

#[tauri::command]
pub fn gradle_run(
    app: AppHandle,
    granted: State<'_, Granted>,
    gradle: State<'_, Gradle>,
    root: String,
    tasks: Vec<String>,
    java: Option<String>,
    on_event: Channel<GradleEvent>,
) -> Result<GradleStart, String> {
    let dir = granted_folder(&granted, &root)?;
    let build = build_root(&dir).ok_or(format!("{} was not found", wrapper()))?;
    let args = gradle_args(&build, &dir, &tasks)?;
    let java = match java.filter(|j| !j.is_empty()) {
        Some(j) => Some(java_homes().into_iter().find(|h| h.path == j).ok_or("unknown Java")?.path),
        None => None,
    };
    let mut cmd = Command::new(build.join(wrapper()));
    if let Some(j) = &java {
        cmd.env("JAVA_HOME", j);
    }
    cmd.args(&args)
        .current_dir(&build)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    #[cfg(windows)]
    cmd.creation_flags(CREATE_NO_WINDOW);
    let mut child = cmd.spawn().map_err(|e| e.to_string())?;
    let job = job::Job::attach(&child).map(Arc::new);
    let id = gradle.next.fetch_add(1, Ordering::Relaxed) + 1;
    gradle.runs.lock().unwrap().insert(id, Run { pid: child.id(), job });
    let a = pump(child.stdout.take().unwrap(), false, on_event.clone());
    let b = pump(child.stderr.take().unwrap(), true, on_event.clone());
    std::thread::spawn(move || {
        let code = child.wait().ok().and_then(|s| s.code());
        let _ = a.join();
        let _ = b.join();
        app.state::<Gradle>().runs.lock().unwrap().remove(&id);
        let _ = on_event.send(GradleEvent::Exit { code });
    });
    Ok(GradleStart { id, root: build.to_string_lossy().into_owned(), args, java })
}

#[tauri::command]
pub fn gradle_stop(gradle: State<'_, Gradle>, id: u32) -> bool {
    let run = gradle.runs.lock().unwrap().get(&id).map(|r| (r.pid, r.job.clone()));
    match run {
        Some((pid, job)) => {
            std::thread::spawn(move || {
                if let Some(job) = job {
                    job.kill();
                }
                kill_tree(pid);
            });
            true
        }
        None => false,
    }
}

pub fn stop_all(app: &AppHandle) {
    let runs: Vec<(u32, Option<Arc<job::Job>>)> = app.state::<Gradle>().runs.lock().unwrap().values().map(|r| (r.pid, r.job.clone())).collect();
    for (pid, job) in runs {
        if let Some(job) = job {
            job.kill();
        }
        kill_tree(pid);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn args_prefix_subproject() {
        let root = Path::new("C:/m");
        let args = gradle_args(root, Path::new("C:/m/forge"), &["runData".into(), "runClient".into(), "--offline".into()]).unwrap();
        assert_eq!(args, vec!["--console=plain", ":forge:runData", ":forge:runClient", "--offline"]);
    }

    #[test]
    fn args_reject_bad() {
        let root = Path::new("C:/m");
        assert!(gradle_args(root, root, &["run&calc".into()]).is_err());
        assert!(gradle_args(root, root, &["--init-script=x".into(), "build".into()]).is_err());
        assert!(gradle_args(root, root, &["-x".into()]).is_err());
        assert_eq!(gradle_args(root, root, &[":1.20.1-forge:runClient".into()]).unwrap(), vec!["--console=plain", ":1.20.1-forge:runClient"]);
        assert!(gradle_args(root, root, &["--offline".into()]).is_err());
        assert_eq!(gradle_args(root, root, &["build".into()]).unwrap(), vec!["--console=plain", "build"]);
    }
}
