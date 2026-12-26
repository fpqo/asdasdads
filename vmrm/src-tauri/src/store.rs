use serde::de::IgnoredAny;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::collections::{HashMap, HashSet};
use std::fs::{self, OpenOptions};
use std::io::{BufReader, Read, Seek, SeekFrom, Write};
use std::path::{Path, PathBuf};
use std::sync::{Mutex, OnceLock};
use tauri::ipc::{InvokeBody, Request, Response};
use tauri::{AppHandle, Emitter, Manager};

const FIRST_PACK: &str = "pixels-1.pack";
const COMPACT_MIN: u64 = 1 << 20;

fn valid_id(id: &str) -> bool {
    !id.is_empty() && id.len() <= 64 && id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-')
}

fn pack_gen(name: &str) -> Option<u64> {
    name.strip_prefix("pixels-")?.strip_suffix(".pack")?.parse().ok()
}

const HASH_LEN: usize = 16;

fn valid_hash(h: &str) -> bool {
    h.len() == HASH_LEN && h.bytes().all(|c| c.is_ascii_digit() || (b'a'..=b'f').contains(&c))
}

fn chunk_gen(name: &str) -> Option<u64> {
    name.strip_prefix("chunks-")?.strip_suffix(".idx")?.parse().ok()
}

fn chunk_file_gen(name: &str) -> Option<u64> {
    let rest = name.strip_prefix("chunks-")?;
    rest.strip_suffix(".idx").or_else(|| rest.strip_suffix(".pack"))?.parse().ok()
}

fn chunk_pack(gen: u64) -> String {
    format!("chunks-{gen}.pack")
}

fn chunk_idx(gen: u64) -> String {
    format!("chunks-{gen}.idx")
}

fn fmix(mut h: u32) -> u32 {
    h ^= h >> 16;
    h = h.wrapping_mul(0x85eb_ca6b);
    h ^= h >> 13;
    h = h.wrapping_mul(0xc2b2_ae35);
    h ^ (h >> 16)
}

pub(crate) fn chunk_hash(bytes: &[u8]) -> String {
    let mut a: u32 = 0x9747_b28c;
    let mut b: u32 = 0x5bd1_e995;
    for w in bytes.chunks(4) {
        let mut word = [0u8; 4];
        word[..w.len()].copy_from_slice(w);
        let k0 = u32::from_le_bytes(word);
        let k = k0.wrapping_mul(0xcc9e_2d51).rotate_left(15).wrapping_mul(0x1b87_3593);
        a = (a ^ k).rotate_left(13).wrapping_mul(5).wrapping_add(0xe654_6b64);
        let k = (k0 ^ (k0 >> 16)).wrapping_mul(0x85eb_ca6b).rotate_left(17).wrapping_mul(0xc2b2_ae35);
        b = (b ^ k).rotate_left(19).wrapping_mul(9).wrapping_add(0x7fb5_d329);
    }
    let len = bytes.len() as u32;
    format!("{:08x}{:08x}", fmix(a ^ len), fmix(b ^ len))
}

struct Table {
    gen: u64,
    map: HashMap<String, (u64, u64)>,
}

fn tables() -> &'static Mutex<HashMap<PathBuf, Table>> {
    static TABLES: OnceLock<Mutex<HashMap<PathBuf, Table>>> = OnceLock::new();
    TABLES.get_or_init(|| Mutex::new(HashMap::new()))
}

fn read_table(dir: &Path) -> Table {
    let gen = fs::read_dir(dir)
        .map(|it| it.flatten().filter_map(|e| chunk_gen(&e.file_name().to_string_lossy())).max())
        .ok()
        .flatten()
        .unwrap_or(1);
    let size = fs::metadata(dir.join(chunk_pack(gen))).map(|m| m.len()).unwrap_or(0);
    let mut map = HashMap::new();
    if let Ok(text) = fs::read_to_string(dir.join(chunk_idx(gen))) {
        let mut lines: Vec<&str> = text.split('\n').collect();
        lines.pop();
        for line in lines {
            let mut it = line.split(' ');
            let (Some(h), Some(o), Some(l), None) = (it.next(), it.next(), it.next(), it.next()) else { continue };
            let (Ok(o), Ok(l)) = (o.parse::<u64>(), l.parse::<u64>()) else { continue };
            if valid_hash(h) && o.checked_add(l).is_some_and(|end| end <= size) {
                map.insert(h.to_string(), (o, l));
            }
        }
    }
    Table { gen, map }
}

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    let dir = app.path().app_data_dir().map_err(|e| e.to_string())?.join("projects");
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    Ok(dir)
}

fn project_dir(app: &AppHandle, id: &str) -> Result<PathBuf, String> {
    if !valid_id(id) {
        return Err(format!("invalid project id: {id}"));
    }
    Ok(root(app)?.join(id))
}

#[derive(Deserialize, Serialize)]
pub struct Header {
    #[serde(default)]
    id: String,
    #[serde(default)]
    name: String,
    #[serde(rename = "type", default)]
    kind: String,
    #[serde(default)]
    created: f64,
    #[serde(default)]
    modified: f64,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    thumb: Option<String>,
    #[serde(default, skip_serializing)]
    data: Option<IgnoredAny>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    blobs: Option<u32>,
}

fn read_header(dir: &Path, id: &str) -> Option<Header> {
    let bytes = fs::read(dir.join("project.json")).ok()?;
    let mut h: Header = serde_json::from_slice(&bytes).ok()?;
    if h.kind.is_empty() {
        return None;
    }
    h.id = id.to_string();
    h.data = None;
    Some(h)
}

#[tauri::command]
pub async fn project_list(app: AppHandle) -> Result<Vec<Header>, String> {
    let root = root(&app)?;
    let dirs: Vec<_> = fs::read_dir(&root).map_err(|e| e.to_string())?.flatten().filter(|e| e.path().is_dir()).collect();
    let size = dirs.len().div_ceil(workers(dirs.len())).max(1);
    Ok(std::thread::scope(|s| {
        let jobs: Vec<_> = dirs
            .chunks(size)
            .map(|part| s.spawn(move || part.iter().filter_map(|e| read_header(&e.path(), &e.file_name().to_string_lossy())).collect::<Vec<_>>()))
            .collect();
        jobs.into_iter().flat_map(|j| j.join().unwrap_or_default()).collect()
    }))
}

#[tauri::command]
pub async fn project_header(app: AppHandle, id: String) -> Result<Option<Header>, String> {
    let dir = project_dir(&app, &id)?;
    Ok(read_header(&dir, &id))
}

struct Ref {
    id: String,
    at: Option<(u64, u64)>,
}

struct ChunkRef {
    id: String,
    hashes: Vec<String>,
}

fn collect_refs(v: &Value, out: &mut Vec<Ref>, chunked: &mut Vec<ChunkRef>, seen: &mut HashSet<String>) {
    match v {
        Value::Array(list) => list.iter().for_each(|x| collect_refs(x, out, chunked, seen)),
        Value::Object(map) => {
            if let Some(Value::String(id)) = map.get("$chunks") {
                let k = map.get("k").and_then(Value::as_str).unwrap_or("");
                if valid_id(id) && k.len() % HASH_LEN == 0 && seen.insert(id.clone()) {
                    let hashes: Vec<String> = k.as_bytes().chunks(HASH_LEN).map(|c| String::from_utf8_lossy(c).into_owned()).collect();
                    if hashes.iter().all(|h| valid_hash(h)) {
                        chunked.push(ChunkRef { id: id.clone(), hashes });
                    }
                }
                return;
            }
            if let Some(Value::String(id)) = map.get("$blob") {
                if valid_id(id) && seen.insert(id.clone()) {
                    let at = match (map.get("o").and_then(Value::as_u64), map.get("l").and_then(Value::as_u64)) {
                        (Some(o), Some(l)) => Some((o, l)),
                        _ => None,
                    };
                    out.push(Ref { id: id.clone(), at });
                }
                return;
            }
            map.values().for_each(|x| collect_refs(x, out, chunked, seen));
        }
        _ => {}
    }
}

fn patch_refs(v: &mut Value, offsets: &HashMap<String, (u64, u64)>) {
    match v {
        Value::Array(list) => list.iter_mut().for_each(|x| patch_refs(x, offsets)),
        Value::Object(map) => {
            if let Some(Value::String(id)) = map.get("$blob") {
                if let Some(&(o, l)) = offsets.get(id) {
                    map.insert("o".into(), o.into());
                    map.insert("l".into(), l.into());
                }
                return;
            }
            map.values_mut().for_each(|x| patch_refs(x, offsets));
        }
        _ => {}
    }
}

fn workers(n: usize) -> usize {
    std::thread::available_parallelism().map(|p| p.get()).unwrap_or(4).clamp(1, 8).min(n.max(1))
}

fn read_loose(dir: &Path, ids: &[String]) -> Vec<(String, Vec<u8>)> {
    let size = ids.len().div_ceil(workers(ids.len())).max(1);
    std::thread::scope(|s| {
        let jobs: Vec<_> = ids
            .chunks(size)
            .map(|part| s.spawn(move || part.iter().filter_map(|r| fs::read(dir.join(format!("{r}.bin"))).ok().map(|b| (r.clone(), b))).collect::<Vec<_>>()))
            .collect();
        jobs.into_iter().flat_map(|j| j.join().unwrap_or_default()).collect()
    })
}

fn push_u32(buf: &mut Vec<u8>, n: usize) {
    buf.extend_from_slice(&(n as u32).to_le_bytes());
}

fn backup_legacy(dir: &Path) {
    let current = dir.join("project.json");
    let backup = dir.join("project.legacy.json");
    if backup.exists() {
        return;
    }
    let Ok(mut file) = fs::File::open(&current) else { return };
    let mut head = [0u8; 10];
    let n = file.read(&mut head).unwrap_or(0);
    if n > 0 && !head[..n].starts_with(b"{\"blobs\":") {
        let _ = fs::copy(&current, &backup);
    }
}

fn write_json(dir: &Path, value: &Value) -> Result<Vec<u8>, String> {
    backup_legacy(dir);
    let json = serde_json::to_vec(value).map_err(|e| e.to_string())?;
    let tmp = dir.join("project.json.tmp");
    fs::write(&tmp, &json).map_err(|e| e.to_string())?;
    fs::rename(&tmp, dir.join("project.json")).map_err(|e| e.to_string())?;
    Ok(json)
}

fn slice(pack: &[u8], at: (u64, u64)) -> Option<&[u8]> {
    let (o, l) = (at.0 as usize, at.1 as usize);
    pack.get(o..o.checked_add(l)?)
}

const CHUNK: usize = 8 << 20;

struct Progress<'a> {
    app: &'a AppHandle,
    token: Option<String>,
    last: std::time::Instant,
}

impl Progress<'_> {
    fn send(&mut self, stage: &str, done: u64, total: u64, force: bool) {
        let Some(token) = &self.token else { return };
        if !force && self.last.elapsed().as_millis() < 50 {
            return;
        }
        self.last = std::time::Instant::now();
        let _ = self.app.emit("vmrm:project-load", serde_json::json!({ "token": token, "stage": stage, "done": done, "total": total }));
    }
}

fn read_live(path: &Path, mut items: Vec<(&String, u64, u64)>, progress: &mut Progress, base: u64, grand: u64) -> (Vec<u8>, HashMap<String, (u64, u64)>) {
    items.sort_by_key(|x| x.1);
    let mut offsets = HashMap::new();
    let Ok(raw) = fs::File::open(path) else { return (Vec::new(), offsets) };
    let size = raw.metadata().map(|m| m.len()).unwrap_or(0);
    let mut file = BufReader::with_capacity(1 << 20, raw);
    items.retain(|x| x.1.checked_add(x.2).is_some_and(|end| end <= size));
    let total: u64 = items.iter().map(|x| x.2).sum();
    let mut fresh: Vec<u8> = Vec::with_capacity(total as usize);
    let mut pos = 0u64;
    progress.send("read", base, grand, true);
    for (id, o, l) in items {
        if o != pos {
            let moved = if pos != u64::MAX && o > pos { file.seek_relative((o - pos) as i64).is_ok() } else { file.seek(SeekFrom::Start(o)).is_ok() };
            if !moved {
                continue;
            }
        }
        let begin = fresh.len();
        let mut left = l as usize;
        let mut ok = true;
        while left > 0 {
            let n = left.min(CHUNK);
            let at = fresh.len();
            fresh.resize(at + n, 0);
            if file.read_exact(&mut fresh[at..]).is_err() {
                ok = false;
                break;
            }
            left -= n;
            progress.send("read", base + fresh.len() as u64, grand, false);
        }
        if !ok {
            fresh.truncate(begin);
            pos = u64::MAX;
            continue;
        }
        pos = o + l;
        offsets.insert(id.clone(), (begin as u64, l));
    }
    progress.send("read", base + total, grand, true);
    (fresh, offsets)
}

fn write_chunked(path: &Path, bytes: &[u8], progress: &mut Progress) -> Result<(), String> {
    let mut file = fs::File::create(path).map_err(|e| e.to_string())?;
    let total = bytes.len() as u64;
    for (i, part) in bytes.chunks(CHUNK).enumerate() {
        file.write_all(part).map_err(|e| e.to_string())?;
        progress.send("compact", ((i * CHUNK + part.len()) as u64).min(total), total, false);
    }
    file.flush().map_err(|e| e.to_string())?;
    progress.send("compact", total, total, true);
    Ok(())
}

#[tauri::command]
pub async fn project_load(app: AppHandle, id: String, gc: bool, token: Option<String>) -> Result<Response, String> {
    let mut progress = Progress { app: &app, token, last: std::time::Instant::now() };
    let dir = project_dir(&app, &id)?;
    let mut json = fs::read(dir.join("project.json")).map_err(|e| e.to_string())?;
    let mut value: Value = serde_json::from_slice(&json).map_err(|e| e.to_string())?;
    let mut refs = Vec::new();
    let mut chunked = Vec::new();
    let mut seen = HashSet::new();
    collect_refs(&value, &mut refs, &mut chunked, &mut seen);
    let pack_name = value.get("pack").and_then(Value::as_str).filter(|p| pack_gen(p).is_some()).map(str::to_string);
    let legacy: Vec<(&String, u64, u64)> = refs.iter().filter_map(|r| r.at.map(|(o, l)| (&r.id, o, l))).collect();
    let mut all_tables = tables().lock().unwrap_or_else(|e| e.into_inner());
    if gc || !all_tables.contains_key(&dir) {
        all_tables.insert(dir.clone(), read_table(&dir));
    }
    let table = all_tables.get_mut(&dir).ok_or("chunk table missing")?;
    let wanted: HashSet<&String> = chunked.iter().flat_map(|r| r.hashes.iter()).collect();
    let chunk_items: Vec<(&String, u64, u64)> = wanted.into_iter().filter_map(|h| table.map.get(h).map(|&(o, l)| (h, o, l))).collect();
    let legacy_total: u64 = legacy.iter().map(|x| x.2).sum();
    let grand = legacy_total + chunk_items.iter().map(|x| x.2).sum::<u64>();
    let (pack, offsets) = match &pack_name {
        Some(p) if !legacy.is_empty() => read_live(&dir.join(p), legacy, &mut progress, 0, grand),
        _ => (Vec::new(), HashMap::new()),
    };
    let (cbuf, coffsets) = if chunk_items.is_empty() {
        (Vec::new(), HashMap::new())
    } else {
        read_live(&dir.join(chunk_pack(table.gen)), chunk_items, &mut progress, legacy_total, grand)
    };
    let blob_dir = dir.join("blobs");
    let loose_ids: Vec<String> = refs.iter().filter(|r| r.at.is_none()).map(|r| r.id.clone()).collect();
    let loose = if loose_ids.is_empty() { Vec::new() } else { read_loose(&blob_dir, &loose_ids) };

    if gc {
        let _ = fs::remove_file(dir.join("project.json.tmp"));
        let live = pack.len() as u64;
        if let Some(name) = &pack_name {
            let total = fs::metadata(dir.join(name)).map(|m| m.len()).unwrap_or(0);
            if total > COMPACT_MIN && total > live * 2 {
                let next = format!("pixels-{}.pack", pack_gen(name).unwrap_or(1) + 1);
                write_chunked(&dir.join(&next), &pack, &mut progress)?;
                patch_refs(&mut value, &offsets);
                if let Value::Object(map) = &mut value {
                    map.insert("pack".into(), Value::String(next.clone()));
                }
                json = write_json(&dir, &value)?;
                let _ = fs::remove_file(dir.join(name));
            }
        }
        let live = cbuf.len() as u64;
        let total = fs::metadata(dir.join(chunk_pack(table.gen))).map(|m| m.len()).unwrap_or(0);
        if total > COMPACT_MIN && total > live * 2 {
            let next = table.gen + 1;
            write_chunked(&dir.join(chunk_pack(next)), &cbuf, &mut progress)?;
            let mut lines = String::with_capacity(coffsets.len() * 40);
            for (h, (o, l)) in &coffsets {
                lines.push_str(&format!("{h} {o} {l}\n"));
            }
            let tmp = dir.join("chunks.idx.tmp");
            fs::write(&tmp, lines).map_err(|e| e.to_string())?;
            fs::rename(&tmp, dir.join(chunk_idx(next))).map_err(|e| e.to_string())?;
            *table = Table { gen: next, map: coffsets.clone() };
        }
        let _ = fs::remove_file(dir.join("chunks.idx.tmp"));
        let current = value.get("pack").and_then(Value::as_str).map(str::to_string);
        if let Ok(entries) = fs::read_dir(&dir) {
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                if pack_gen(&name).is_some() && Some(&name) != current.as_ref() {
                    let _ = fs::remove_file(e.path());
                }
                if chunk_file_gen(&name).is_some_and(|g| g != table.gen) {
                    let _ = fs::remove_file(e.path());
                }
            }
        }
        if let Ok(entries) = fs::read_dir(&blob_dir) {
            let keep: HashSet<&str> = loose_ids.iter().map(|s| s.as_str()).collect();
            for e in entries.flatten() {
                let name = e.file_name().to_string_lossy().into_owned();
                if !name.strip_suffix(".bin").is_some_and(|stem| keep.contains(stem)) {
                    let _ = fs::remove_file(e.path());
                }
            }
            if keep.is_empty() {
                let _ = fs::remove_dir(&blob_dir);
            }
        }
    }

    drop(all_tables);
    progress.send("send", 0, 0, true);
    let assembled: Vec<(&String, Vec<&[u8]>, usize)> = chunked
        .iter()
        .filter_map(|r| {
            let parts = r.hashes.iter().map(|h| coffsets.get(h).and_then(|&a| slice(&cbuf, a))).collect::<Option<Vec<&[u8]>>>()?;
            let len = parts.iter().map(|p| p.len()).sum();
            Some((&r.id, parts, len))
        })
        .collect();
    let chunked_len: usize = assembled.iter().map(|a| a.2 + a.0.len() + 8).sum();
    let mut buf = Vec::with_capacity(json.len() + pack.len() + refs.len() * 48 + chunked_len + 8);
    push_u32(&mut buf, json.len());
    buf.extend_from_slice(&json);
    let packed: Vec<(&String, &[u8])> = refs.iter().filter_map(|r| offsets.get(&r.id).and_then(|&a| slice(&pack, a)).map(|b| (&r.id, b))).collect();
    push_u32(&mut buf, packed.len() + loose.len() + assembled.len());
    for (r, bytes) in packed.into_iter().chain(loose.iter().map(|(r, b)| (r, b.as_slice()))) {
        push_u32(&mut buf, r.len());
        buf.extend_from_slice(r.as_bytes());
        push_u32(&mut buf, bytes.len());
        buf.extend_from_slice(bytes);
    }
    for (r, parts, len) in assembled {
        push_u32(&mut buf, r.len());
        buf.extend_from_slice(r.as_bytes());
        push_u32(&mut buf, len);
        for p in parts {
            buf.extend_from_slice(p);
        }
    }
    Ok(Response::new(buf))
}

#[derive(Deserialize)]
struct SaveMeta {
    id: String,
    project: Value,
    pack: Option<String>,
}

#[derive(Serialize)]
pub struct SaveResult {
    pack: String,
}

fn read_u32(bytes: &[u8], at: usize) -> Result<usize, String> {
    bytes
        .get(at..at + 4)
        .map(|b| u32::from_le_bytes([b[0], b[1], b[2], b[3]]) as usize)
        .ok_or_else(|| "truncated body".to_string())
}

#[tauri::command]
pub async fn project_save(app: AppHandle, request: Request<'_>) -> Result<SaveResult, String> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err("expected binary body".into());
    };
    let meta_len = read_u32(body, 0)?;
    let mut meta: SaveMeta = serde_json::from_slice(body.get(4..4 + meta_len).ok_or("truncated body")?).map_err(|e| e.to_string())?;
    let dir = project_dir(&app, &meta.id)?;
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let pack = meta.pack.take().filter(|p| pack_gen(p).is_some()).unwrap_or_else(|| FIRST_PACK.to_string());
    let Value::Object(map) = &mut meta.project else {
        return Err("project must be an object".into());
    };
    map.insert("pack".into(), Value::String(pack.clone()));
    write_json(&dir, &meta.project)?;
    Ok(SaveResult { pack })
}

#[tauri::command]
pub async fn chunks_missing(app: AppHandle, id: String, hashes: Vec<String>) -> Result<Vec<String>, String> {
    let dir = project_dir(&app, &id)?;
    let mut all = tables().lock().unwrap_or_else(|e| e.into_inner());
    let table = all.entry(dir.clone()).or_insert_with(|| read_table(&dir));
    Ok(hashes.into_iter().filter(|h| !table.map.contains_key(h)).collect())
}

#[derive(Deserialize)]
struct PutMeta {
    id: String,
    chunks: Vec<(String, usize)>,
}

#[tauri::command]
pub async fn chunks_put(app: AppHandle, request: Request<'_>) -> Result<(), String> {
    let InvokeBody::Raw(body) = request.body() else {
        return Err("expected binary body".into());
    };
    let meta_len = read_u32(body, 0)?;
    let meta_end = 4 + meta_len;
    let meta: PutMeta = serde_json::from_slice(body.get(4..meta_end).ok_or("truncated body")?).map_err(|e| e.to_string())?;
    let dir = project_dir(&app, &meta.id)?;
    let mut parts = Vec::with_capacity(meta.chunks.len());
    let mut at = meta_end;
    for (hash, len) in &meta.chunks {
        let bytes = body.get(at..at + len).ok_or("truncated body")?;
        if !valid_hash(hash) || chunk_hash(bytes) != *hash {
            return Err(format!("chunk does not match its hash: {hash}"));
        }
        parts.push((hash, bytes));
        at += len;
    }
    fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let mut all = tables().lock().unwrap_or_else(|e| e.into_inner());
    let table = all.entry(dir.clone()).or_insert_with(|| read_table(&dir));
    let mut file = OpenOptions::new().create(true).append(true).open(dir.join(chunk_pack(table.gen))).map_err(|e| e.to_string())?;
    let mut pos = file.metadata().map_err(|e| e.to_string())?.len();
    let mut data = Vec::new();
    let mut lines = String::new();
    let mut added: Vec<(String, (u64, u64))> = Vec::new();
    let mut fresh = HashSet::new();
    for (hash, bytes) in parts {
        if table.map.contains_key(hash) || !fresh.insert(hash) {
            continue;
        }
        let len = bytes.len() as u64;
        data.extend_from_slice(bytes);
        lines.push_str(&format!("{hash} {pos} {len}\n"));
        added.push((hash.clone(), (pos, len)));
        pos += len;
    }
    if added.is_empty() {
        return Ok(());
    }
    file.write_all(&data).map_err(|e| e.to_string())?;
    file.flush().map_err(|e| e.to_string())?;
    let mut idx = OpenOptions::new().create(true).append(true).open(dir.join(chunk_idx(table.gen))).map_err(|e| e.to_string())?;
    idx.write_all(lines.as_bytes()).map_err(|e| e.to_string())?;
    idx.flush().map_err(|e| e.to_string())?;
    table.map.extend(added);
    Ok(())
}
