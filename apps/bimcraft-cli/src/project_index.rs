//! The project index from the command line and the MCP server: `bimcraft-cli index …` and the `index_*` tools. The index
//! itself is `bimcraft-index`; this only reads its arguments and prints what it finds.

use bimcraft_index::{Index, Project};
use serde_json::{Value, json};
use std::io::Write;
use std::path::Path;

const DEFAULT_LIMIT: u32 = 50;
const MAX_LIMIT: u32 = 1000;
const USAGE: &str = "usage: bimcraft-cli index add <file.bimc> | list [--limit N] | find <text> [--limit N] | remove <path>";

fn value(p: &Project) -> Value {
    json!({ "path": p.path, "name": p.name, "format": p.format, "uid": p.uid.to_string(), "modified": p.modified })
}

fn projects(list: Vec<Project>) -> Value {
    Value::Array(list.iter().map(value).collect())
}

/// `--limit N` after a command, or the default.
fn limit_flag(args: &[String]) -> Result<u32, String> {
    match args {
        [] => Ok(DEFAULT_LIMIT),
        [flag, n] if flag == "--limit" => n
            .parse::<u32>()
            .ok()
            .filter(|n| (1..=MAX_LIMIT).contains(n))
            .ok_or_else(|| format!("--limit is a number from 1 to {MAX_LIMIT}\n\n{USAGE}")),
        _ => Err(USAGE.into()),
    }
}

/// `bimcraft-cli index …`, with what follows `index`.
pub fn cli(args: &[String], out: &mut impl Write) -> Result<(), String> {
    let index = Index::open_default()?;
    let reply = match args {
        [cmd, file] if cmd == "add" => value(&index.add(Path::new(file))?),
        [cmd, rest @ ..] if cmd == "list" => projects(index.list(limit_flag(rest)?)?),
        [cmd, text, rest @ ..] if cmd == "find" => projects(index.find(text, limit_flag(rest)?)?),
        [cmd, path] if cmd == "remove" => json!({ "removed": index.remove(path)? }),
        _ => return Err(USAGE.into()),
    };
    writeln!(out, "{}", serde_json::to_string_pretty(&reply).unwrap_or_default()).map_err(|e| format!("stdout: {e}"))
}

/// The index's MCP tools, listed with the others.
pub fn tools() -> Vec<Value> {
    let limit = json!({ "type": "integer", "minimum": 1, "maximum": MAX_LIMIT });
    vec![
        json!({"name": "index_add", "description": "Add a saved .bimc project to the project index, so index_find and index_list can find it by name. Reads the file; the app's open project is not changed. Refused when the agent may only read.",
               "inputSchema": {"type": "object", "properties": {"path": {"type": "string"}}, "required": ["path"]}}),
        json!({"name": "index_list", "description": "The projects in the index, by name: path, name, format, uid (the project's seed for IFC GlobalIds) and modified time (seconds since 1970). `limit` is 50 by default.",
               "inputSchema": {"type": "object", "properties": {"limit": limit}}}),
        json!({"name": "index_find", "description": "Projects in the index whose name or path contains `text`, ignoring case, by name. The text is literal: % and _ are not wildcards. `limit` is 50 by default.",
               "inputSchema": {"type": "object", "properties": {"text": {"type": "string"}, "limit": limit}, "required": ["text"]}}),
    ]
}

fn str_arg<'a>(args: &'a Value, key: &str) -> Result<&'a str, String> {
    args.get(key).and_then(Value::as_str).ok_or_else(|| format!("`{key}` is a string"))
}

fn limit_arg(args: &Value) -> Result<u32, String> {
    match args.get("limit") {
        None | Some(Value::Null) => Ok(DEFAULT_LIMIT),
        Some(v) => v
            .as_u64()
            .and_then(|n| u32::try_from(n).ok())
            .filter(|n| (1..=MAX_LIMIT).contains(n))
            .ok_or_else(|| format!("`limit` is a number from 1 to {MAX_LIMIT}")),
    }
}

/// Run an index tool by `name`, or `None` when `name` is not one of them.
pub fn tool(name: &str, args: &Value) -> Option<Result<Value, String>> {
    let result = match name {
        "index_add" => str_arg(args, "path")
            .and_then(|path| Index::open_default().and_then(|index| index.add(Path::new(path))))
            .map(|project| value(&project)),
        "index_list" => limit_arg(args)
            .and_then(|n| Index::open_default().and_then(|index| index.list(n)))
            .map(projects),
        "index_find" => str_arg(args, "text").and_then(|text| {
            limit_arg(args).and_then(|n| Index::open_default().and_then(|index| index.find(text, n)).map(projects))
        }),
        _ => return None,
    };
    Some(result)
}
