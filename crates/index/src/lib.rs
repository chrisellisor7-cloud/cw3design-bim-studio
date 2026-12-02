//! The project index: every BIMCraft project the user has added, in one SQLite file, so the CLI, the MCP server and the
//! .NET shell can find a project by name or path without opening each file. The `.bimc` file stays the source of truth;
//! the index only remembers where a project is and what it is called, and `add` reads the file again to update it.

use bimcraft_core::bimc;
use bimcraft_core::model::Model;
use rusqlite::{Connection, params};
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

/// The most a project file may hold, compressed or not, when it is read for the index.
pub const MAX_BYTES: u64 = 256 * 1024 * 1024;

/// The index's own schema version, kept in `PRAGMA user_version`.
const SCHEMA_VERSION: u32 = 1;

const SCHEMA: &str = r"
CREATE TABLE IF NOT EXISTS projects (
    path     TEXT PRIMARY KEY,
    name     TEXT NOT NULL,
    format   INTEGER NOT NULL,
    uid      TEXT NOT NULL,
    modified INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS projects_name ON projects (name);
";

/// One indexed project: where it is, and what it says about itself.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Project {
    /// The file's absolute path, the key the index is kept by.
    pub path: String,
    /// The project's name, as `new_model` gave it.
    pub name: String,
    /// The `.bimc` format version the file was written in.
    pub format: u32,
    /// The project's seed for IFC GlobalIds, which every export of it keeps.
    pub uid: u64,
    /// When the file was last written, in seconds since 1970 (0 when the file system doesn't say).
    pub modified: i64,
}

/// A connection to the index file.
pub struct Index {
    conn: Connection,
}

fn err(e: impl std::fmt::Display) -> String {
    format!("project index: {e}")
}

/// Where the index lives: `BIMCRAFT_INDEX` when it is set, else `.bimcraft/index.sqlite` in the home folder.
pub fn default_path() -> Result<PathBuf, String> {
    if let Some(path) = std::env::var_os("BIMCRAFT_INDEX").filter(|p| !p.is_empty()) {
        return Ok(PathBuf::from(path));
    }
    let home = std::env::var_os("HOME").or_else(|| std::env::var_os("USERPROFILE")).ok_or("no home folder: set BIMCRAFT_INDEX")?;
    Ok(PathBuf::from(home).join(".bimcraft").join("index.sqlite"))
}

impl Index {
    /// Open the index at `path`, creating the file and its tables the first time.
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
            std::fs::create_dir_all(dir).map_err(|e| err(format!("{}: {e}", dir.display())))?;
        }
        Self::with(Connection::open(path).map_err(err)?)
    }

    /// Open the index at `default_path`.
    pub fn open_default() -> Result<Self, String> {
        Self::open(&default_path()?)
    }

    /// An index that lives only in memory, for tests.
    pub fn in_memory() -> Result<Self, String> {
        Self::with(Connection::open_in_memory().map_err(err)?)
    }

    fn with(conn: Connection) -> Result<Self, String> {
        conn.execute_batch(SCHEMA).map_err(err)?;
        conn.pragma_update(None, "user_version", SCHEMA_VERSION).map_err(err)?;
        Ok(Self { conn })
    }

    /// Read the `.bimc` file at `file` and record it, or update the record it already has.
    pub fn add(&self, file: &Path) -> Result<Project, String> {
        let project = read_project(file)?;
        self.record(&project)?;
        Ok(project)
    }

    /// Record `project` under its path, replacing what was there.
    pub fn record(&self, project: &Project) -> Result<(), String> {
        self.conn
            .execute(
                "INSERT INTO projects (path, name, format, uid, modified) VALUES (?1, ?2, ?3, ?4, ?5)
                 ON CONFLICT (path) DO UPDATE SET name = ?2, format = ?3, uid = ?4, modified = ?5",
                params![project.path, project.name, project.format, project.uid.to_string(), project.modified],
            )
            .map(|_| ())
            .map_err(err)
    }

    /// The first `limit` projects by name.
    pub fn list(&self, limit: u32) -> Result<Vec<Project>, String> {
        self.query("SELECT path, name, format, uid, modified FROM projects ORDER BY name, path LIMIT ?1", params![limit])
    }

    /// Projects whose name or path contains `text`, ignoring case, by name.
    pub fn find(&self, text: &str, limit: u32) -> Result<Vec<Project>, String> {
        let pattern = format!("%{}%", escape_like(text));
        self.query(
            r"SELECT path, name, format, uid, modified FROM projects
              WHERE name LIKE ?1 ESCAPE '\' OR path LIKE ?1 ESCAPE '\'
              ORDER BY name, path LIMIT ?2",
            params![pattern, limit],
        )
    }

    /// Forget the project at `path`. Says whether there was one.
    pub fn remove(&self, path: &str) -> Result<bool, String> {
        self.conn.execute("DELETE FROM projects WHERE path = ?1", params![path]).map(|n| n > 0).map_err(err)
    }

    fn query(&self, sql: &str, args: impl rusqlite::Params) -> Result<Vec<Project>, String> {
        let mut stmt = self.conn.prepare(sql).map_err(err)?;
        let rows = stmt
            .query_map(args, |row| {
                let uid: String = row.get(3)?;
                Ok(Project {
                    path: row.get(0)?,
                    name: row.get(1)?,
                    format: row.get(2)?,
                    // Written by `record` from a u64, so it always parses; a damaged value reads as 0 rather than failing the list.
                    uid: uid.parse().unwrap_or(0),
                    modified: row.get(4)?,
                })
            })
            .map_err(err)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(err)
    }
}

/// `text` with the LIKE wildcards escaped, so a search for `50%` finds `50%` and not everything.
fn escape_like(text: &str) -> String {
    text.chars()
        .flat_map(|c| if matches!(c, '\\' | '%' | '_') { vec!['\\', c] } else { vec![c] })
        .collect()
}

/// Read the project at `file` for the index: its name, format and uid, from the same parser the app uses.
pub fn read_project(file: &Path) -> Result<Project, String> {
    let meta = std::fs::metadata(file).map_err(|e| err(format!("{}: {e}", file.display())))?;
    if meta.len() > MAX_BYTES {
        return Err(err(format!("{} is larger than the index reads", file.display())));
    }
    let bytes = std::fs::read(file).map_err(|e| err(format!("{}: {e}", file.display())))?;
    let text = if bimc::is_zip(&bytes) {
        bimc::unpack(bytes, MAX_BYTES).map_err(err)?
    } else {
        String::from_utf8(bytes).map_err(|_| err(format!("{} is not a BIMCraft project", file.display())))?
    };
    let (model, _left_out) = Model::read(&text).map_err(|e| err(format!("{}: {e}", file.display())))?;
    let absolute = std::fs::canonicalize(file).map_err(|e| err(format!("{}: {e}", file.display())))?;
    let modified = meta
        .modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map_or(0, |d| i64::try_from(d.as_secs()).unwrap_or(i64::MAX));
    Ok(Project {
        path: absolute.to_string_lossy().into_owned(),
        name: model.name.clone(),
        format: model.format,
        uid: model.uid,
        modified,
    })
}

#[cfg(test)]
mod tests {
    use super::*;
    use bimcraft_core::engine::Session;
    use serde_json::json;

    /// A real project saved by the engine, named `name`, at `dir/file`.
    fn saved_project(dir: &Path, file: &str, name: &str) -> PathBuf {
        let mut s = Session::new();
        s.execute("new", &json!({ "name": name })).expect("new model");
        let path = dir.join(file);
        s.execute("save", &json!({ "path": path.to_string_lossy() })).expect("save");
        path
    }

    #[test]
    fn a_saved_project_is_added_and_found_by_name_and_path() {
        let dir = tempfile::tempdir().expect("tempdir");
        let file = saved_project(dir.path(), "house.bimc", "Maple House");
        let index = Index::in_memory().expect("index");

        let added = index.add(&file).expect("add");
        assert_eq!(added.name, "Maple House");
        assert_eq!(added.format, bimcraft_core::model::FORMAT);
        assert_eq!(index.list(10).expect("list"), vec![added.clone()]);
        assert_eq!(index.find("maple", 10).expect("find by name"), vec![added.clone()]);
        assert_eq!(index.find("house.bimc", 10).expect("find by path"), vec![added]);
        assert!(index.find("oak", 10).expect("find").is_empty());
    }

    #[test]
    fn adding_again_updates_the_record_and_remove_forgets_it() {
        let dir = tempfile::tempdir().expect("tempdir");
        let file = saved_project(dir.path(), "a.bimc", "First");
        let index = Index::in_memory().expect("index");
        index.add(&file).expect("add");
        saved_project(dir.path(), "a.bimc", "Renamed");
        index.add(&file).expect("add again");
        let listed = index.list(10).expect("list");
        assert_eq!(listed.len(), 1, "the same path is one project");
        assert_eq!(listed[0].name, "Renamed");

        assert!(index.remove(&listed[0].path).expect("remove"));
        assert!(!index.remove(&listed[0].path).expect("remove again"), "nothing left to remove");
        assert!(index.list(10).expect("list").is_empty());
    }

    #[test]
    fn search_text_is_literal_so_wildcards_do_not_match_everything() {
        let index = Index::in_memory().expect("index");
        for (path, name) in [("/x/50%.bimc", "Fifty percent"), ("/x/plain.bimc", "Plain")] {
            index.record(&Project { path: path.into(), name: name.into(), format: 21, uid: 7, modified: 0 }).expect("record");
        }
        assert_eq!(index.find("50%", 10).expect("find").len(), 1);
        assert_eq!(index.find("%", 10).expect("find").len(), 1, "a lone % finds only the name or path that has one");
        assert_eq!(index.find("_", 10).expect("find").len(), 0);
    }

    #[test]
    fn a_file_that_is_not_a_project_is_refused_not_recorded() {
        let dir = tempfile::tempdir().expect("tempdir");
        let file = dir.path().join("notes.bimc");
        std::fs::write(&file, [0xff, 0xfe, 0x00]).expect("write");
        let index = Index::in_memory().expect("index");
        assert!(index.add(&file).is_err());
        assert!(index.list(10).expect("list").is_empty());
    }
}
