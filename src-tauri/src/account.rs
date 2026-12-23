//! Which account an AI assistant on this computer is signed in with, so Settings can say
//! so. Only the email and the plan leave this file; sign-in tokens never do.

use std::io::Read;
use std::path::PathBuf;
use std::process::Stdio;
use std::time::{Duration, Instant};

use base64::Engine;
use serde::Serialize;
use serde_json::Value;

use crate::programs;

#[derive(Serialize, Debug, PartialEq, Default)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    signed_in: bool,
    email: Option<String>,
    plan: Option<String>,
    /// How it is signed in, when that isn't with an email.
    note: Option<String>,
}

/// None: this assistant doesn't say, or isn't one Job Desk knows how to ask.
#[tauri::command(async)]
pub fn ai_account(cli: String) -> Option<Account> {
    match cli.as_str() {
        "claude" => claude(&claude_status()?),
        "codex" => {
            let dir = std::env::var_os("CODEX_HOME").map(PathBuf::from).or_else(|| Some(programs::home()?.join(".codex")))?;
            codex(&std::fs::read_to_string(dir.join("auth.json")).ok()?)
        }
        "gemini" => gemini(&std::fs::read_to_string(programs::home()?.join(".gemini").join("google_accounts.json")).ok()?),
        _ => None,
    }
}

/// What `claude auth status` prints. It also prints when nobody is signed in.
fn claude_status() -> Option<String> {
    let mut cmd = programs::command(programs::find_claude()?);
    cmd.args(["auth", "status"]).stdin(Stdio::null()).stdout(Stdio::piped()).stderr(Stdio::null());
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        cmd.creation_flags(0x0800_0000); // CREATE_NO_WINDOW
    }
    let mut child = cmd.spawn().ok()?;
    let mut out = child.stdout.take()?;
    let text = std::thread::spawn(move || {
        let mut s = String::new();
        out.read_to_string(&mut s).map(|_| s).ok()
    });
    let end = Instant::now() + Duration::from_secs(20);
    while child.try_wait().ok()?.is_none() {
        if Instant::now() > end {
            let _ = child.kill();
            let _ = child.wait();
            return None;
        }
        std::thread::sleep(Duration::from_millis(50));
    }
    text.join().ok()?
}

fn text(v: &Value) -> Option<String> {
    v.as_str().map(str::trim).filter(|s| !s.is_empty()).map(String::from)
}

fn claude(status: &str) -> Option<Account> {
    let v: Value = serde_json::from_str(status.trim()).ok()?;
    let signed_in = v["loggedIn"].as_bool()?;
    if !signed_in {
        return Some(Account::default());
    }
    let email = text(&v["email"]);
    let key = email.is_none() && text(&v["authMethod"]).is_some_and(|m| m.to_lowercase().contains("key"));
    Some(Account { signed_in, email, plan: text(&v["subscriptionType"]), note: key.then(|| "An API key, not an account".into()) })
}

fn codex(auth: &str) -> Option<Account> {
    let v: Value = serde_json::from_str(auth).ok()?;
    if let Some(token) = v["tokens"]["id_token"].as_str() {
        // The middle part of the token is plain JSON about who signed in.
        let part = token.split('.').nth(1)?.trim_end_matches('=');
        let who: Value = serde_json::from_slice(&base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(part).ok()?).ok()?;
        return Some(Account { signed_in: true, email: text(&who["email"]), plan: text(&who["https://api.openai.com/auth"]["chatgpt_plan_type"]), note: None });
    }
    text(&v["OPENAI_API_KEY"]).map(|_| Account { signed_in: true, note: Some("An API key, not an account".into()), ..Default::default() })
}

fn gemini(accounts: &str) -> Option<Account> {
    let v: Value = serde_json::from_str(accounts).ok()?;
    text(&v["active"]).map(|e| Account { signed_in: true, email: Some(e), ..Default::default() })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(email: &str, plan: Option<&str>) -> Option<Account> {
        Some(Account { signed_in: true, email: Some(email.into()), plan: plan.map(String::from), note: None })
    }

    #[test]
    fn claude_accounts() {
        assert_eq!(claude(r#"{"loggedIn":true,"authMethod":"claude.ai","email":"asha@example.com","subscriptionType":"max"}"#), with("asha@example.com", Some("max")));
        assert_eq!(claude("{\n  \"loggedIn\": false,\n  \"authMethod\": \"none\"\n}\n"), Some(Account::default()));
        assert_eq!(claude(r#"{"loggedIn":true,"authMethod":"api_key"}"#).unwrap().note.as_deref(), Some("An API key, not an account"));
        // An older Claude Code has no such command and prints something else.
        assert_eq!(claude("error: unknown command 'auth'"), None);
    }

    #[test]
    fn codex_accounts_never_carry_a_token() {
        let who = base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(r#"{"email":"asha@example.com","https://api.openai.com/auth":{"chatgpt_plan_type":"plus"}}"#);
        let got = codex(&format!(r#"{{"OPENAI_API_KEY":null,"tokens":{{"id_token":"aaa.{who}.sss","access_token":"secret"}}}}"#));
        assert_eq!(got, with("asha@example.com", Some("plus")));
        let key = codex(r#"{"OPENAI_API_KEY":"secret-key"}"#).unwrap();
        assert!(key.signed_in && !serde_json::to_string(&key).unwrap().contains("secret"));
        assert_eq!(codex("{}"), None);
    }

    #[test]
    fn gemini_accounts() {
        assert_eq!(gemini(r#"{"active":"asha@example.com","old":[]}"#), with("asha@example.com", None));
        assert_eq!(gemini(r#"{"active":null,"old":["asha@example.com"]}"#), None);
    }
}
