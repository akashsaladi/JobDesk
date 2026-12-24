//! The computer's own notifications, for new jobs found while Job Desk is behind other
//! windows or minimised. A click on one brings Job Desk to the front.

use tauri::AppHandle;

#[tauri::command]
pub async fn notice_show(app: AppHandle, title: String, body: String) -> Result<(), String> {
    show(&app, &title, &body)
}

// Windows knows Job Desk by the identifier its Start menu shortcut carries.
#[cfg(windows)]
fn show(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    use tauri::{Emitter, Manager};
    use windows::core::HSTRING;
    use windows::Data::Xml::Dom::XmlDocument;
    use windows::Foundation::TypedEventHandler;
    use windows::UI::Notifications::{ToastNotification, ToastNotificationManager};

    let app = app.clone();
    let id = HSTRING::from(app.config().identifier.as_str());
    let text = toast(title, body);
    let shown = move || -> windows::core::Result<()> {
        let xml = XmlDocument::new()?;
        xml.LoadXml(&HSTRING::from(text))?;
        let note = ToastNotification::CreateToastNotification(&xml)?;
        note.Activated(&TypedEventHandler::new(move |_, _| {
            if let Some(w) = app.get_webview_window("main") {
                let _ = w.unminimize();
                let _ = w.set_focus();
            }
            let _ = app.emit_to("main", "notice", ());
            Ok(())
        }))?;
        ToastNotificationManager::CreateToastNotifierWithId(&id)?.Show(&note)
    };
    shown().map_err(|e| e.message().to_string())
}

#[cfg(not(windows))]
fn show(app: &AppHandle, title: &str, body: &str) -> Result<(), String> {
    use tauri_plugin_notification::NotificationExt;
    app.notification().builder().title(title).body(body).show().map_err(|e| e.to_string())
}

/// A job's title comes from a website: nothing in it may become part of the notification's own code.
#[cfg_attr(not(windows), allow(dead_code))]
fn toast(title: &str, body: &str) -> String {
    let safe = |s: &str| {
        s.chars()
            .filter(|c| !c.is_control())
            .take(200)
            .map(|c| match c {
                '&' => "&amp;".into(),
                '<' => "&lt;".into(),
                '>' => "&gt;".into(),
                '"' => "&quot;".into(),
                c => c.to_string(),
            })
            .collect::<String>()
    };
    format!("<toast><visual><binding template=\"ToastGeneric\"><text>{}</text><text>{}</text></binding></visual></toast>", safe(title), safe(body))
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_title_stays_text() {
        let t = super::toast("R&D <b>Intern</b>", "\"Acme\"\u{0} Labs");
        assert!(t.contains("<text>R&amp;D &lt;b&gt;Intern&lt;/b&gt;</text><text>&quot;Acme&quot; Labs</text>"), "{t}");
        assert!(super::toast(&"a".repeat(900), "").len() < 400);
    }
}
