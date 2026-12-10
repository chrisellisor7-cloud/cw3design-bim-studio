//! Tokedex: a model gateway the user runs (by default on this machine, `http://127.0.0.1:4000`) that takes one gateway key and
//! calls any model the key can reach, named `provider/model` (`openai/gpt-6-luna`). It speaks two of the providers' forms, and the
//! palette offers both as providers of their own:
//!
//! - the OpenAI route, Chat Completions (`POST {base}/v1/chat/completions`), as the OpenAI SDK pointed at the gateway sends it;
//! - the Anthropic route, the Messages API (`POST {base}/v1/messages`), as the Anthropic SDK pointed at the gateway sends it.
//!
//! The address comes from `TOKEDEX_URL` and the key from `TOKEDEX_API_KEY` (or the palette's key field), never from anything a
//! reply or the project says. An address is HTTPS to any host, or plain HTTP only to this machine (`127.0.0.1`, `localhost`,
//! `[::1]`); no credentials, query or fragment. The network ([`crate::net`]) sends only to the address the variable names now.

use serde_json::{Value, json};

use crate::net::Request;
use crate::{Call, Msg, Reply, SYSTEM, Usage, anthropic, api_error, clip, count, json_body, tools, user_parts};

/// The variable the gateway's address is read from.
pub const URL_ENV: &str = "TOKEDEX_URL";
/// The variable the gateway's key is read from (the palette's key field is used when it is not set).
pub const KEY_ENV: &str = "TOKEDEX_API_KEY";
/// Where the gateway listens when `TOKEDEX_URL` is not set.
pub const DEFAULT_BASE: &str = "http://127.0.0.1:4000";
/// Room for an answer: the same as the Anthropic route's own.
const MAX_TOKENS: u32 = 16_000;

/// The gateway's base address from the variable's value (none: [`DEFAULT_BASE`]), without a trailing `/` or `/v1`, so that
/// `http://127.0.0.1:4000/v1` (the OpenAI SDK's form) and `http://127.0.0.1:4000` (the Anthropic SDK's) name the same gateway.
pub fn base_from(value: Option<&str>) -> Result<String, String> {
    let raw = value.map(str::trim).filter(|v| !v.is_empty()).unwrap_or(DEFAULT_BASE);
    let bad = |why: &str| format!("{URL_ENV} is not an address the assistant sends to ({why}): give one like {DEFAULT_BASE}");
    if raw.len() > 300 || !raw.bytes().all(|b| b.is_ascii_graphic()) {
        return Err(bad("odd characters"));
    }
    if raw.contains(['?', '#', '@', '\\']) || raw.contains("..") {
        return Err(bad("no credentials, query or fragment"));
    }
    let (scheme, rest) = raw.split_once("://").ok_or_else(|| bad("no http:// or https://"))?;
    let scheme = scheme.to_ascii_lowercase();
    let (authority, path) = rest.split_once('/').map_or((rest, ""), |(a, p)| (a, p));
    let host = host_of(authority).ok_or_else(|| bad("no host"))?;
    match scheme.as_str() {
        "https" => {}
        "http" if is_loopback(&host) => {}
        "http" => return Err(bad("plain http only to this machine; use https for another")),
        _ => return Err(bad("http or https only")),
    }
    let mut path = path.trim_end_matches('/').to_string();
    if path.eq_ignore_ascii_case("v1") || path.to_ascii_lowercase().ends_with("/v1") {
        path.truncate(path.len() - 2);
        path = path.trim_end_matches('/').to_string();
    }
    let base = format!("{scheme}://{}", authority.to_ascii_lowercase());
    Ok(if path.is_empty() { base } else { format!("{base}/{path}") })
}

/// The gateway's base address now, from the environment.
pub fn base() -> Result<String, String> {
    base_from(std::env::var(URL_ENV).ok().as_deref())
}

/// The host of `host[:port]`, lowercased, brackets kept off an IPv6 address; none for an empty host or a port that is no number.
fn host_of(authority: &str) -> Option<String> {
    let (host, port) = if let Some(rest) = authority.strip_prefix('[') {
        let (h, after) = rest.split_once(']')?;
        (h, after.strip_prefix(':'))
    } else {
        match authority.rsplit_once(':') {
            Some((h, p)) => (h, Some(p)),
            None => (authority, None),
        }
    };
    if port.is_some_and(|p| p.is_empty() || p.len() > 5 || !p.bytes().all(|b| b.is_ascii_digit())) {
        return None;
    }
    (!host.is_empty()).then(|| host.to_ascii_lowercase())
}

fn is_loopback(host: &str) -> bool {
    matches!(host, "127.0.0.1" | "localhost" | "::1")
}

/// Whether `url` is one of the gateway's two endpoints under `base` (as [`base_from`] gives it). The network asks this with the
/// base the environment names now, so a request built for another gateway, or anything else, is refused.
pub fn allowed(url: &str, base: &str) -> bool {
    [OPENAI_PATH, ANTHROPIC_PATH].iter().any(|p| url == format!("{base}{p}"))
}

/// Whether `url` goes over plain HTTP (to this machine only, as [`base_from`] allows).
pub fn is_plain_http(url: &str) -> bool {
    url.get(..7).is_some_and(|s| s.eq_ignore_ascii_case("http://"))
}

const OPENAI_PATH: &str = "/v1/chat/completions";
const ANTHROPIC_PATH: &str = "/v1/messages";

/// The key in both headers gateways read it from: `Authorization: Bearer` (the OpenAI SDK's) and `x-api-key` (the Anthropic SDK's).
fn headers(key: &str) -> Vec<(String, String)> {
    vec![("Authorization".into(), format!("Bearer {key}")), ("x-api-key".into(), key.into())]
}

// ---------- the OpenAI route: Chat Completions ----------

pub fn openai_request(base: &str, model: &str, key: &str, history: &[Msg]) -> Request {
    let mut messages = vec![json!({"role": "system", "content": SYSTEM})];
    for m in history {
        match m {
            Msg::User(text, files) if files.is_empty() => messages.push(json!({"role": "user", "content": text})),
            Msg::User(text, files) => messages.push(json!({"role": "user", "content": user_parts(
                text,
                files,
                |t| json!({"type": "text", "text": t}),
                |mime, b64| json!({"type": "image_url", "image_url": {"url": format!("data:{mime};base64,{b64}")}}),
            )})),
            // The model's message goes back as it came: its words and its tool calls.
            Msg::Assistant(reply) => messages.push(reply.raw.clone()),
            Msg::Results(done) => messages.extend(done.iter().map(|d| json!({"role": "tool", "tool_call_id": d.id, "content": d.text}))),
        }
    }
    let tools: Vec<Value> = tools::all()
        .into_iter()
        .map(|t| json!({"type": "function", "function": {"name": t.name, "description": t.about, "parameters": t.schema}}))
        .collect();
    let body = json!({"model": model, "max_tokens": MAX_TOKENS, "messages": messages, "tools": tools});
    Request { url: format!("{base}{OPENAI_PATH}"), headers: headers(key), body: body.to_string() }
}

pub fn openai_parse(status: u16, body: &str) -> Result<Reply, String> {
    const WHO: &str = "Tokedex";
    if !(200..300).contains(&status) {
        return Err(api_error(WHO, status, body));
    }
    let v = json_body(WHO, body)?;
    let choice = &v["choices"][0];
    let message = &choice["message"];
    if !message.is_object() {
        return Err(format!("{WHO} sent a reply with no message ({})", clip(body.trim(), 80)));
    }
    if let Some(refusal) = message["refusal"].as_str().filter(|r| !r.is_empty()) {
        return Err(format!("{WHO} declined this request: {}", clip(refusal, 300)));
    }
    let mut text = message["content"].as_str().unwrap_or_default().to_string();
    // Some gateways pass a model's reasoning on as `reasoning_content`: shown apart from the answer, never sent back.
    let thinking = message["reasoning_content"].as_str().unwrap_or_default().to_string();
    let mut calls = Vec::new();
    for call in message["tool_calls"].as_array().into_iter().flatten() {
        let (Some(id), Some(name)) = (call["id"].as_str(), call["function"]["name"].as_str()) else {
            return Err(format!("{WHO} sent a tool call with no id or name"));
        };
        // The arguments are JSON written as text: what is not an object is answered as an error by the tool runner.
        let raw = call["function"]["arguments"].as_str().unwrap_or("{}");
        let args = serde_json::from_str(raw).unwrap_or_else(|_| Value::String(raw.to_string()));
        calls.push(Call { id: id.into(), name: name.into(), args });
    }
    match choice["finish_reason"].as_str() {
        Some("length") if !calls.is_empty() => {
            return Err(format!("{WHO}'s reply was cut off at its length limit, in the middle of a tool call: ask for less at once"));
        }
        Some("length") => text.push_str("\n\n(cut off at the length limit)"),
        Some("content_filter") => return Err(format!("{WHO} declined this request (content filter)")),
        _ => {}
    }
    // What goes back is only what the API takes in an assistant message.
    let mut raw = json!({"role": "assistant", "content": message["content"].clone()});
    if let Some(tc) = message.get("tool_calls").filter(|t| t.as_array().is_some_and(|a| !a.is_empty())) {
        raw["tool_calls"] = tc.clone();
    }
    let u = &v["usage"];
    Ok(Reply { thinking, text, calls, raw, usage: Usage { input: count(&u["prompt_tokens"]), output: count(&u["completion_tokens"]) } })
}

// ---------- the Anthropic route: the Messages API ----------

/// The Anthropic request without its `thinking` setting (a gateway may hand the call to a model of another provider, which has
/// none), at the gateway's address and with the gateway's key.
pub fn anthropic_request(base: &str, model: &str, key: &str, history: &[Msg]) -> Request {
    let mut request = anthropic::request(model, key, history);
    if let Ok(mut body) = serde_json::from_str::<Value>(&request.body) {
        if let Some(o) = body.as_object_mut() {
            o.remove("thinking");
        }
        request.body = body.to_string();
    }
    request.url = format!("{base}{ANTHROPIC_PATH}");
    let mut h = headers(key);
    h.extend(request.headers.into_iter().filter(|(name, _)| name != "x-api-key"));
    request.headers = h;
    request
}

pub fn anthropic_parse(status: u16, body: &str) -> Result<Reply, String> {
    anthropic::parse(status, body).map_err(|e| e.replacen("Anthropic", "Tokedex", 1))
}
