//! The Tokedex gateway: its address, both routes against recorded replies, a turn of the chat through it, and a request over plain
//! HTTP to a gateway on this machine. Nothing here reaches a real gateway.

use std::io::{Read, Write};
use std::net::TcpListener;
use std::sync::Arc;
use std::time::{Duration, Instant};

use bimcraft_core::bridge::Access;
use bimcraft_core::engine::Session;
use serde_json::{Value, json};

use crate::net::{Ureq, allowed};
use crate::testing::Fake;
use crate::tokedex::{self, DEFAULT_BASE, base_from};
use crate::{Chat, Done, Line, Msg, Provider, complete_at, model_ok};

const KEY: &str = "tdx-test-0123456789abcdef";
const BASE: &str = "http://127.0.0.1:4000";
const WALL: &str = r#"{"command":"wall","params":{"points":[[0,0],[4000,0]]}}"#;

fn chat_reply(message: Value, finish: &str) -> String {
    json!({"id": "chatcmpl-1", "object": "chat.completion", "model": "openai/gpt-6-luna",
        "choices": [{"index": 0, "message": message, "finish_reason": finish}],
        "usage": {"prompt_tokens": 12, "completion_tokens": 3}})
    .to_string()
}

fn chat_call(id: &str, name: &str, args: &str) -> String {
    chat_reply(
        json!({"role": "assistant", "content": null,
            "tool_calls": [{"id": id, "type": "function", "function": {"name": name, "arguments": args}}]}),
        "tool_calls",
    )
}

fn chat_text(text: &str) -> String {
    chat_reply(json!({"role": "assistant", "content": text}), "stop")
}

#[test]
fn the_gateway_address_defaults_to_this_machine_and_takes_both_sdk_forms() {
    assert_eq!(base_from(None).unwrap(), DEFAULT_BASE);
    assert_eq!(base_from(Some("  ")).unwrap(), DEFAULT_BASE);
    // The OpenAI SDK's base ends in /v1, the Anthropic SDK's does not: both name the same gateway.
    assert_eq!(base_from(Some("http://127.0.0.1:4000/v1")).unwrap(), BASE);
    assert_eq!(base_from(Some("http://127.0.0.1:4000/")).unwrap(), BASE);
    assert_eq!(base_from(Some("http://localhost:4000/v1/")).unwrap(), "http://localhost:4000");
    assert_eq!(base_from(Some("http://[::1]:4000")).unwrap(), "http://[::1]:4000");
    assert_eq!(base_from(Some("https://Gateway.Example.com/api/v1")).unwrap(), "https://gateway.example.com/api");
    assert_eq!(base_from(Some("https://gw.example.com:8443")).unwrap(), "https://gw.example.com:8443");
    for no in [
        "http://gateway.example.com",    // plain HTTP leaves this machine only over https
        "http://127.0.0.1.evil.example", // not this machine
        "ftp://127.0.0.1:4000",
        "127.0.0.1:4000",
        "https://user:pass@gw.example.com",
        "https://gw.example.com/?key=1",
        "https://gw.example.com/#x",
        "https://gw.example.com/a/../b",
        "https://gw.example.com:port",
        "https://",
        "https://gw.example.com/a b",
    ] {
        assert!(base_from(Some(no)).is_err(), "{no}");
    }
}

#[test]
fn only_the_gateways_two_endpoints_are_allowed_and_no_provider_host_widens() {
    assert!(tokedex::allowed("http://127.0.0.1:4000/v1/chat/completions", BASE));
    assert!(tokedex::allowed("http://127.0.0.1:4000/v1/messages", BASE));
    for no in [
        "http://127.0.0.1:4000/v1/models",
        "http://127.0.0.1:4001/v1/messages",
        "http://127.0.0.1:4000/v1/messages/../x",
        "https://api.openai.com/v1/chat/completions",
    ] {
        assert!(!tokedex::allowed(no, BASE), "{no}");
    }
    // The three hosts' own check is unchanged: the gateway is never one of them.
    assert!(!allowed("http://127.0.0.1:4000/v1/messages"));
}

#[test]
fn gateway_model_ids_take_a_slash_but_gemini_and_odd_ids_do_not() {
    for m in ["openai/gpt-6-luna", "anthropic/claude-sonnet-5-5", "gpt-6-luna"] {
        assert!(model_ok(m), "{m}");
    }
    for m in ["/gpt", "gpt/", "a//b", "a/../b", "a b/c", "m:generate"] {
        assert!(!model_ok(m), "{m}");
    }
    let net = Fake::default();
    assert!(complete_at(Provider::Gemini, &net, "", "a/b", KEY, &[Msg::user("hi")]).is_err());
    assert!(net.seen().is_empty());
    assert_eq!(Provider::Tokedex.default_model(), "openai/gpt-6-luna");
    assert_eq!(Provider::Tokedex.env(), "TOKEDEX_API_KEY");
    assert_eq!(Provider::from_key("tokedex-anthropic"), Some(Provider::TokedexAnthropic));
}

#[test]
fn the_openai_route_sends_chat_completions_with_the_key_in_headers_and_reads_the_answer() {
    let net = Fake::default().reply(200, chat_text("hello"));
    let r = complete_at(Provider::Tokedex, &net, BASE, "openai/gpt-6-luna", KEY, &[Msg::user("say hello")]).unwrap();
    assert_eq!(r.text, "hello");
    assert_eq!((r.usage.input, r.usage.output), (12, 3));
    let sent = &net.seen()[0];
    assert_eq!(sent.url, "http://127.0.0.1:4000/v1/chat/completions");
    assert!(sent.headers.contains(&("Authorization".into(), format!("Bearer {KEY}"))));
    let body: Value = serde_json::from_str(&sent.body).unwrap();
    assert_eq!(body["model"], "openai/gpt-6-luna");
    assert_eq!(body["messages"][0]["role"], "system");
    assert_eq!(body["messages"][1], json!({"role": "user", "content": "say hello"}));
    assert_eq!(body["tools"][0]["type"], "function");
    assert!(body["tools"][0]["function"]["parameters"].is_object());
    assert!(!sent.body.contains(KEY), "the key is in a header, never the body");
    assert!(!format!("{sent:?}").contains(KEY), "nor in a debug print");
}

#[test]
fn the_openai_route_reads_a_tool_call_and_sends_its_answer_back_by_id() {
    let r = tokedex::openai_parse(200, &chat_call("call_1", "execute", WALL)).unwrap();
    assert_eq!(r.calls.len(), 1);
    assert_eq!((r.calls[0].id.as_str(), r.calls[0].name.as_str()), ("call_1", "execute"));
    assert_eq!(r.calls[0].args["command"], "wall");
    let history = [
        Msg::user("draw a wall"),
        Msg::Assistant(r),
        Msg::Results(vec![Done { id: "call_1".into(), name: "execute".into(), text: "ok".into(), error: false }]),
    ];
    let req = tokedex::openai_request(BASE, "openai/gpt-6-luna", KEY, &history);
    let body: Value = serde_json::from_str(&req.body).unwrap();
    assert_eq!(body["messages"][2]["tool_calls"][0]["id"], "call_1");
    assert_eq!(body["messages"][3], json!({"role": "tool", "tool_call_id": "call_1", "content": "ok"}));
    // Bad arguments are kept for the tool runner to refuse.
    let bad = tokedex::openai_parse(200, &chat_call("c", "execute", "{not json")).unwrap();
    assert!(bad.calls[0].args.is_string());
}

#[test]
fn the_openai_route_says_errors_refusals_and_cut_offs_and_never_panics() {
    let e = tokedex::openai_parse(401, r#"{"error":{"message":"invalid gateway key"}}"#).unwrap_err();
    assert!(e.contains("Tokedex") && e.contains("401") && e.contains("invalid gateway key"), "{e}");
    for junk in ["", "not json", "{}", r#"{"choices":[]}"#, r#"{"choices":[{"message":7}]}"#] {
        assert!(tokedex::openai_parse(200, junk).is_err(), "{junk}");
    }
    let refused = chat_reply(json!({"role": "assistant", "content": null, "refusal": "can't help"}), "stop");
    assert!(tokedex::openai_parse(200, &refused).unwrap_err().contains("declined"));
    assert!(tokedex::openai_parse(200, &chat_reply(json!({"role": "assistant", "content": ""}), "content_filter")).is_err());
    let cut = chat_reply(json!({"role": "assistant", "content": "half"}), "length");
    assert!(tokedex::openai_parse(200, &cut).unwrap().text.contains("cut off"));
    let mut cut_call: Value = serde_json::from_str(&chat_call("c", "execute", "{")).unwrap();
    cut_call["choices"][0]["finish_reason"] = json!("length");
    assert!(tokedex::openai_parse(200, &cut_call.to_string()).is_err());
}

#[test]
fn the_anthropic_route_sends_messages_without_thinking_to_the_gateway() {
    let reply = json!({"id": "msg_1", "type": "message", "role": "assistant", "content": [{"type": "text", "text": "hello"}],
        "stop_reason": "end_turn", "usage": {"input_tokens": 7, "output_tokens": 1}})
    .to_string();
    let net = Fake::default().reply(200, reply).reply(529, r#"{"error":{"message":"overloaded"}}"#);
    let r = complete_at(Provider::TokedexAnthropic, &net, BASE, "openai/gpt-6-luna", KEY, &[Msg::user("hi")]).unwrap();
    assert_eq!(r.text, "hello");
    let sent = &net.seen()[0];
    assert_eq!(sent.url, "http://127.0.0.1:4000/v1/messages");
    assert!(sent.headers.contains(&("x-api-key".into(), KEY.into())));
    assert!(sent.headers.iter().any(|(n, _)| n == "anthropic-version"));
    assert_eq!(sent.headers.iter().filter(|(n, _)| n == "x-api-key").count(), 1);
    let body: Value = serde_json::from_str(&sent.body).unwrap();
    assert!(body.get("thinking").is_none());
    assert_eq!(body["model"], "openai/gpt-6-luna");
    let e = complete_at(Provider::TokedexAnthropic, &net, BASE, "openai/gpt-6-luna", KEY, &[Msg::user("hi")]).unwrap_err();
    assert!(e.starts_with("Tokedex") && e.contains("overloaded"), "{e}");
}

/// Polls until the turn is over, the way frames do.
fn drive(chat: &mut Chat, s: &mut Session) {
    let until = Instant::now() + Duration::from_secs(20);
    while chat.busy() {
        assert!(Instant::now() < until, "the turn did not end: {:?}", chat.log);
        if !chat.poll(s, Access::Edit) {
            std::thread::sleep(Duration::from_millis(2));
        }
    }
}

#[test]
fn a_chat_on_the_gateway_draws_a_wall_in_one_undo_step() {
    let net = Arc::new(Fake::default().reply(200, chat_call("call_1", "execute", WALL)).reply(200, chat_text("Drew the wall.")));
    let mut chat = Chat::new(net.clone());
    chat.provider = Provider::Tokedex;
    chat.model = "openai/gpt-6-luna".into();
    let mut s = Session::new();
    chat.send("draw a wall four metres long", KEY);
    drive(&mut chat, &mut s);
    assert_eq!(s.history(), vec!["Assistant: draw a wall four metres long"]);
    assert_eq!(chat.log.last(), Some(&Line::Says("Drew the wall.".into())));
    // Wherever TOKEDEX_URL points on this machine, the request went to the gateway's chat endpoint.
    assert!(net.seen().iter().all(|r| r.url.ends_with("/v1/chat/completions")), "{:?}", net.seen());
    let second: Value = serde_json::from_str(&net.seen()[1].body).unwrap();
    assert_eq!(second["messages"][3]["tool_call_id"], "call_1");
}

#[test]
fn a_gateway_on_this_machine_is_reached_over_plain_http() {
    let listener = TcpListener::bind("127.0.0.1:0").unwrap();
    let base = format!("http://{}", listener.local_addr().unwrap());
    let server = std::thread::spawn(move || {
        let (mut stream, _) = listener.accept().unwrap();
        let mut head = Vec::new();
        let mut byte = [0u8; 1];
        while !head.ends_with(b"\r\n\r\n") {
            stream.read_exact(&mut byte).unwrap();
            head.push(byte[0]);
        }
        let head = String::from_utf8_lossy(&head).into_owned();
        let length: usize = head
            .lines()
            .find_map(|l| l.to_ascii_lowercase().strip_prefix("content-length:").and_then(|n| n.trim().parse().ok()))
            .unwrap_or(0);
        let mut sent = vec![0u8; length];
        stream.read_exact(&mut sent).unwrap();
        let body = chat_text("hello");
        let _ =
            stream.write_all(format!("HTTP/1.1 200 OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}", body.len()).as_bytes());
        head
    });
    let net = Ureq::loopback(&base);
    let r = complete_at(Provider::Tokedex, &net, &base, "openai/gpt-6-luna", KEY, &[Msg::user("hi")]).unwrap();
    assert_eq!(r.text, "hello");
    let head = server.join().unwrap();
    assert!(head.starts_with("POST /v1/chat/completions "), "{head}");
    assert!(head.to_ascii_lowercase().contains(&format!("authorization: bearer {KEY}").to_ascii_lowercase()));
}
