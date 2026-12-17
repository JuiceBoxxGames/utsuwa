//! App-private recovery copies. Only generated IDs and numeric parts cross IPC.
//! Each part is authenticated against its snapshot and position. A crash before
//! the final directory rename leaves the previous backups available.
use ring::{
    aead::{Aad, LessSafeKey, Nonce, UnboundKey, AES_256_GCM},
    rand::{SecureRandom, SystemRandom},
};
use std::{
    fs::{self, File, OpenOptions},
    io::{self, Write},
    path::{Path, PathBuf},
};
use tauri::{ipc, AppHandle, Manager};

const LIMIT: usize = 1024 * 1024;

fn invalid() -> io::Error {
    io::Error::new(io::ErrorKind::InvalidData, "Invalid recovery data")
}

fn valid_id(id: &str) -> bool {
    id.len() == 36
        && id.bytes().enumerate().all(|(i, c)| {
            if matches!(i, 8 | 13 | 18 | 23) {
                c == b'-'
            } else {
                c.is_ascii_digit() || (b'a'..=b'f').contains(&c)
            }
        })
}

fn root(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_local_data_dir()
        .map(|p| p.join("profile-recovery"))
        .map_err(|_| "Recovery location unavailable".into())
}

fn folder(root: &Path, id: &str, pending: bool) -> io::Result<PathBuf> {
    if !valid_id(id) {
        return Err(invalid());
    }
    Ok(root.join(if pending {
        format!("{id}.pending")
    } else {
        id.into()
    }))
}

fn create_private(path: &Path, data: &[u8]) -> io::Result<()> {
    let mut options = OpenOptions::new();
    options.create_new(true).write(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    let mut file = options.open(path)?;
    file.write_all(data)?;
    file.sync_all()
}

fn key(root: &Path, create: bool) -> io::Result<LessSafeKey> {
    let path = root.join("device.key");
    if create && !path.exists() {
        let mut secret = [0u8; 32];
        SystemRandom::new()
            .fill(&mut secret)
            .map_err(|_| invalid())?;
        // create_new prevents changing the key for any existing snapshot.
        match create_private(&path, &secret) {
            Ok(()) => (),
            Err(e) if e.kind() == io::ErrorKind::AlreadyExists => (),
            Err(e) => return Err(e),
        }
    }
    let secret = fs::read(path)?;
    Ok(LessSafeKey::new(
        UnboundKey::new(&AES_256_GCM, &secret).map_err(|_| invalid())?,
    ))
}

fn save(root: &Path, id: &str, part: u32, mut bytes: Vec<u8>) -> io::Result<()> {
    if bytes.len() > LIMIT {
        return Err(invalid());
    }
    let dir = folder(root, id, true)?;
    if folder(root, id, false)?.exists() {
        return Err(invalid());
    }
    let mut options = fs::DirBuilder::new();
    options.recursive(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::DirBuilderExt;
        options.mode(0o700);
    }
    options.create(&dir)?;
    let mut nonce = [0u8; 12];
    SystemRandom::new()
        .fill(&mut nonce)
        .map_err(|_| invalid())?;
    key(root, true)?
        .seal_in_place_append_tag(
            Nonce::assume_unique_for_key(nonce),
            Aad::from(format!("{id}/{part}")),
            &mut bytes,
        )
        .map_err(|_| invalid())?;
    bytes.extend_from_slice(&nonce);
    create_private(&dir.join(part.to_string()), &bytes)
}

fn load(root: &Path, id: &str, part: u32, pending: bool) -> io::Result<Vec<u8>> {
    let mut bytes = fs::read(folder(root, id, pending)?.join(part.to_string()))?;
    let n = bytes.len().checked_sub(12).ok_or_else(invalid)?;
    let (encrypted, nonce) = bytes.split_at_mut(n);
    let plain = key(root, false)?
        .open_in_place(
            Nonce::try_assume_unique_for_key(nonce).map_err(|_| invalid())?,
            Aad::from(format!("{id}/{part}")),
            encrypted,
        )
        .map_err(|_| invalid())?;
    let len = plain.len();
    bytes.truncate(len);
    Ok(bytes)
}

fn finish(root: &Path, id: &str) -> io::Result<()> {
    let dir = folder(root, id, true)?;
    let target = folder(root, id, false)?;
    if target.exists() {
        return Err(invalid());
    }
    // Part zero is the manifest, written and checked last.
    load(root, id, 0, true)?;
    #[cfg(unix)]
    File::open(&dir)?.sync_all()?;
    fs::rename(dir, target)?;
    #[cfg(unix)]
    File::open(root)?.sync_all()?;
    Ok(())
}

#[tauri::command]
pub fn profile_backup_write(app: AppHandle, request: ipc::Request<'_>) -> Result<(), String> {
    let id = request
        .headers()
        .get("x-backup-id")
        .and_then(|v| v.to_str().ok())
        .ok_or("Missing ID")?;
    let part = request
        .headers()
        .get("x-part")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.parse().ok())
        .ok_or("Missing part")?;
    let data = match request.body() {
        ipc::InvokeBody::Raw(raw) => raw.clone(),
        ipc::InvokeBody::Json(json) => {
            serde_json::from_value(json.clone()).map_err(|_| "Invalid part")?
        }
    };
    save(&root(&app)?, id, part, data).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn profile_backup_read(
    app: AppHandle,
    id: String,
    part: u32,
    pending: bool,
) -> Result<ipc::Response, String> {
    load(&root(&app)?, &id, part, pending)
        .map(ipc::Response::new)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn profile_backup_finish(app: AppHandle, id: String) -> Result<(), String> {
    finish(&root(&app)?, &id).map_err(|e| e.to_string())
}

#[tauri::command]
pub fn profile_backup_list(app: AppHandle) -> Result<Vec<String>, String> {
    let root = root(&app)?;
    if !root.exists() {
        return Ok(vec![]);
    }
    let mut ids = Vec::new();
    for entry in fs::read_dir(root).map_err(|e| e.to_string())? {
        let entry = entry.map_err(|e| e.to_string())?;
        let name = entry.file_name().to_string_lossy().into_owned();
        if valid_id(&name) && entry.file_type().map_err(|e| e.to_string())?.is_dir() {
            ids.push(name);
        }
    }
    Ok(ids)
}

#[tauri::command]
pub fn profile_backup_remove(app: AppHandle, id: String, pending: bool) -> Result<(), String> {
    let dir = folder(&root(&app)?, &id, pending).map_err(|e| e.to_string())?;
    if dir.exists() {
        fs::remove_dir_all(dir).map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    const ID: &str = "cdcb81e1-5be4-4cda-8181-32e376e7bd66";
    #[test]
    fn refuses_traversal_and_non_ids() {
        for id in [
            "",
            ".",
            "/",
            "original",
            "../../escape",
            &ID.replace('-', "/"),
        ] {
            assert!(folder(Path::new("test"), id, true).is_err());
        }
    }

    #[test]
    fn verifies_before_publication_and_rejects_tampering() {
        let root = std::env::temp_dir().join(format!(
            "utsuwa-backup-{}-{:?}",
            std::process::id(),
            std::thread::current().id()
        ));
        fs::create_dir(&root).unwrap();
        let bin = vec![127; LIMIT];
        assert!(save(&root, ID, 1, vec![0; LIMIT + 1]).is_err());
        save(&root, ID, 1, bin.clone()).unwrap();
        assert!(save(&root, ID, 1, bin.clone()).is_err());
        assert!(finish(&root, ID).is_err());
        assert!(load(&root, ID, 1, false).is_err());
        assert_eq!(load(&root, ID, 1, true).unwrap(), bin);
        save(&root, ID, 0, b"private".to_vec()).unwrap();
        finish(&root, ID).unwrap();
        assert_eq!(load(&root, ID, 1, false).unwrap(), bin);
        assert!(save(&root, ID, 1, vec![]).is_err());
        let dir = root.join(ID);
        let bytes = fs::read(dir.join("0")).unwrap();
        assert!(!bytes.windows(7).any(|w| w == b"private"));
        fs::copy(dir.join("0"), dir.join("1")).unwrap();
        assert!(load(&root, ID, 1, false).is_err());
        fs::write(dir.join("0"), &bytes[..9]).unwrap();
        assert!(load(&root, ID, 0, false).is_err());
        fs::remove_dir_all(root).unwrap();
    }
}
