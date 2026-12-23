use std::fs;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

/// Copies local books into `backups/` and returns that folder.
pub fn backup_local(data_dir: &Path) -> Result<PathBuf, String> {
    let pglite = data_dir.join("pglite");
    if !pglite.is_dir() {
        return Err("Local data is missing, so the update was not installed.".to_string());
    }
    let stamp = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|duration| duration.as_secs())
        .unwrap_or(0);
    let dest = data_dir.join("backups").join(format!("pre-update-{stamp}"));
    fs::create_dir_all(&dest).map_err(|_| backup_failed())?;
    copy_dir(&pglite, &dest.join("pglite"))?;
    let documents = data_dir.join("documents");
    if documents.is_dir() {
        copy_dir(&documents, &dest.join("documents"))?;
    } else {
        fs::create_dir_all(dest.join("documents")).map_err(|_| backup_failed())?;
    }
    fs::write(dest.join("manifest.txt"), "pglite\ndocuments\n").map_err(|_| backup_failed())?;
    if !dest.join("pglite").is_dir() {
        return Err(backup_failed());
    }
    let probe = data_dir
        .join("backups")
        .join(format!("restore-probe-{stamp}"));
    restore_local(&dest, &probe)?;
    let _ = fs::remove_dir_all(&probe);
    Ok(dest)
}

/// Puts a pre-update backup back over the local data folders.
pub fn restore_local(backup: &Path, data_dir: &Path) -> Result<(), String> {
    let pglite = backup.join("pglite");
    if !pglite.is_dir() {
        return Err("The backup cannot be restored.".to_string());
    }
    replace_dir(&pglite, &data_dir.join("pglite"))?;
    let documents = backup.join("documents");
    if documents.is_dir() {
        replace_dir(&documents, &data_dir.join("documents"))?;
    }
    Ok(())
}

fn backup_failed() -> String {
    "The pre-update backup failed, so the update was not installed.".to_string()
}

fn replace_dir(from: &Path, to: &Path) -> Result<(), String> {
    if to.exists() {
        fs::remove_dir_all(to).map_err(|_| "The backup cannot be restored.".to_string())?;
    }
    copy_dir(from, to).map_err(|_| "The backup cannot be restored.".to_string())
}

fn copy_dir(from: &Path, to: &Path) -> Result<(), String> {
    fs::create_dir_all(to).map_err(|_| backup_failed())?;
    let entries = fs::read_dir(from).map_err(|_| backup_failed())?;
    for entry in entries {
        let entry = entry.map_err(|_| backup_failed())?;
        let target = to.join(entry.file_name());
        let kind = entry.file_type().map_err(|_| backup_failed())?;
        if kind.is_dir() {
            copy_dir(&entry.path(), &target)?;
        } else if kind.is_file() {
            fs::copy(entry.path(), &target).map_err(|_| backup_failed())?;
        }
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::{backup_local, restore_local};

    #[test]
    fn a_backup_restores_local_books() {
        let dir = std::env::temp_dir().join(format!("tallyhand-backup-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(dir.join("pglite")).unwrap();
        std::fs::create_dir_all(dir.join("documents")).unwrap();
        std::fs::write(dir.join("pglite").join("books.txt"), "before-update").unwrap();
        std::fs::write(dir.join("documents").join("slip.txt"), "slip").unwrap();
        let backup = backup_local(&dir).unwrap();
        std::fs::write(dir.join("pglite").join("books.txt"), "changed").unwrap();
        std::fs::remove_file(dir.join("documents").join("slip.txt")).unwrap();
        restore_local(&backup, &dir).unwrap();
        assert_eq!(
            std::fs::read_to_string(dir.join("pglite").join("books.txt")).unwrap(),
            "before-update"
        );
        assert_eq!(
            std::fs::read_to_string(dir.join("documents").join("slip.txt")).unwrap(),
            "slip"
        );
        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn a_missing_data_folder_refuses_the_backup() {
        let dir =
            std::env::temp_dir().join(format!("tallyhand-backup-missing-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let error = backup_local(&dir).unwrap_err();
        assert!(error.contains("was not installed"));
        let _ = std::fs::remove_dir_all(&dir);
    }
}
