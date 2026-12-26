use std::path::PathBuf;
use tauri::{AppHandle, Manager, State};

use crate::{granted_folder, Granted};

const SCRIPT: &str = "scripts/icons-build.mjs";

fn source(root: PathBuf) -> Option<PathBuf> {
    [root.join("vmrm"), root]
        .into_iter()
        .find(|d| d.join(SCRIPT).is_file() && d.join("src-tauri").join("tauri.conf.json").is_file())
}

#[tauri::command]
pub fn vmrm_build(app: AppHandle, granted: State<'_, Granted>, root: String) -> Result<String, String> {
    let dir = source(granted_folder(&granted, &root)?).ok_or("VMRM source was not found")?;
    let icons = app.path().app_config_dir().map_err(|e| e.to_string())?.join("icons");
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NEW_CONSOLE: u32 = 0x0000_0010;
        std::process::Command::new("cmd")
            .args(["/k", "node", SCRIPT])
            .env("VMRM_ICONS", &icons)
            .current_dir(&dir)
            .creation_flags(CREATE_NEW_CONSOLE)
            .spawn()
            .map_err(|e| e.to_string())?;
        Ok(dir.to_string_lossy().into_owned())
    }
    #[cfg(not(windows))]
    {
        let _ = (dir, icons);
        Err("building is only available on Windows".into())
    }
}
