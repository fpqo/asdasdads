use std::collections::HashSet;
use std::fs;
use std::path::PathBuf;
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Manager};

const MAX_BYTES: usize = 32 * 1024 * 1024;
const EXTS: [&str; 4] = ["png", "jpg", "gif", "webp"];

fn images_dir(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_config_dir().map_err(|e| e.to_string())?.join("theme-images");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn kind(bytes: &[u8]) -> Option<&'static str> {
    if bytes.starts_with(&[0x89, b'P', b'N', b'G', 0x0d, 0x0a, 0x1a, 0x0a]) {
        Some("png")
    } else if bytes.starts_with(&[0xff, 0xd8, 0xff]) {
        Some("jpg")
    } else if bytes.starts_with(b"GIF87a") || bytes.starts_with(b"GIF89a") {
        Some("gif")
    } else if bytes.len() > 12 && &bytes[0..4] == b"RIFF" && &bytes[8..12] == b"WEBP" {
        Some("webp")
    } else {
        None
    }
}

fn valid_id(id: &str) -> bool {
    id.len() == 16 && id.chars().all(|c| c.is_ascii_hexdigit() && !c.is_ascii_uppercase())
}

#[tauri::command]
pub async fn theme_image_put(app: AppHandle, request: Request<'_>) -> Result<String, String> {
    let InvokeBody::Raw(bytes) = request.body() else {
        return Err("expected binary body".into());
    };
    if bytes.len() > MAX_BYTES {
        return Err("image is larger than 32 MB".into());
    }
    let ext = kind(bytes).ok_or("not a PNG, JPEG, GIF or WebP image")?;
    let id = crate::store::chunk_hash(bytes);
    let dir = images_dir(&app)?;
    let path = dir.join(format!("{id}.{ext}"));
    if !path.is_file() {
        let tmp = dir.join(format!("{id}.{ext}.tmp"));
        fs::write(&tmp, bytes).map_err(|e| e.to_string())?;
        fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
    }
    Ok(id)
}

#[tauri::command]
pub async fn theme_image(app: AppHandle, id: String) -> Result<Response, String> {
    if !valid_id(&id) {
        return Err("invalid image id".into());
    }
    let dir = images_dir(&app)?;
    for ext in EXTS {
        let path = dir.join(format!("{id}.{ext}"));
        if path.is_file() {
            return fs::read(path).map(Response::new).map_err(|e| e.to_string());
        }
    }
    Err(format!("theme image {id} is missing"))
}

#[tauri::command]
pub async fn theme_images_keep(app: AppHandle, ids: Vec<String>) -> Result<u32, String> {
    let keep: HashSet<String> = ids.into_iter().filter(|i| valid_id(i)).collect();
    let dir = images_dir(&app)?;
    let mut removed = 0;
    for entry in fs::read_dir(&dir).map_err(|e| e.to_string())?.flatten() {
        let path = entry.path();
        let Some(name) = path.file_name().and_then(|n| n.to_str()) else { continue };
        let Some((stem, ext)) = name.split_once('.') else { continue };
        if !valid_id(stem) || !(EXTS.contains(&ext) || ext.ends_with(".tmp")) || keep.contains(stem) {
            continue;
        }
        if fs::remove_file(&path).is_ok() {
            removed += 1;
        }
    }
    Ok(removed)
}
