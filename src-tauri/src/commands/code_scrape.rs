//! 2.118.0 - Scrape codes: presale codes out of mailboxes, over IMAP.
//!
//! Asked for in these words: "urobi sa nova sekcia scrape codes, toto bude
//! sluzit hlavne na scrapovanie kodov, ktore dostanes od roznych stranok ako
//! presale kody, nie otp kody ... das len hlavicku toho mailu alebo nejaky
//! subject ... vyberies kolko mailov to ma citat, ake stare ... a das scrape,
//! a vypise ti vsetky tie presale kody ... zadarmo a nepracovalo s tym api key
//! od AI".
//!
//! ## How
//! A mailbox is added once (Settings -> Integrations -> Scrape codes): its
//! address, its IMAP server (imap.gmail.com for Gmail) and a password - for
//! Gmail an app password, the only kind Gmail lets IMAP use. The Scrape codes
//! screen asks what the subject says (and, if it helps, who sends it), how
//! many mails and how old, and lists every code in those mails.
//!
//! * **Read-only, by construction.** A mailbox is opened with EXAMINE and each
//!   mail is fetched with BODY.PEEK, so nothing is marked as read, moved,
//!   flagged or deleted - nothing here sends a command that could.
//! * **Free, and decided here.** Codes are found by rules (`find_codes`),
//!   never by AI. Nothing about the mail leaves this computer.
//! * **Source, confidence, duplicates.** Each code comes with the mail it was
//!   in and the line around it. A code the rules are only fairly sure of is
//!   marked to be checked by eye; a code met in several mails is counted.
//! * **The password stays on this computer** (secrets.rs): never in the
//!   database, a backup, live sync or a log.
//! * **Not one-time codes.** A verification or login code is the Mail screen's
//!   (`mail::extract_otp`); the rules here pass over it.
//!
//! The newest mail is read first. The server is asked only for mail since the
//! chosen day; which of those match is decided here, on the subject and
//! sender as written - accents and case folded, every word has to appear -
//! because a server's own search matches whole words only ("presal" finds
//! nothing on Gmail).
use crate::commands::mail_facts::fold_words;
use crate::commands::sheets_sync::{get_setting, set_setting};
use crate::db::AppState;
use crate::error::{AppError, AppResult};
use async_imap::imap_proto::NameAttribute;
use async_imap::Session;
use chrono::{DateTime, Utc};
use futures_util::TryStreamExt;
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fmt::Debug;
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::Duration;
use tauri::{Emitter, State};
use tokio::io::{AsyncRead, AsyncWrite};

// ---------------------------------------------------------------------------
// The mailboxes.
// ---------------------------------------------------------------------------

/// The mailboxes, without their passwords. This computer's own: not one of
/// the settings that travel (shared_settings.rs).
const MAILBOXES_KEY: &str = "code_scrape_mailboxes";

fn password_key(id: &str) -> String {
    format!("code_scrape_password_{id}")
}

/// What Gmail is reached at over IMAP.
const GMAIL_IMAP: &str = "imap.gmail.com";

/// IMAP over TLS. The only kind spoken here: a password never crosses the
/// network in the clear.
const IMAP_TLS_PORT: u16 = 993;

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeMailbox {
    pub id: String,
    /// The login - the mailbox's address.
    pub email: String,
    pub host: String,
    pub port: u16,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeMailboxView {
    #[serde(flatten)]
    pub mailbox: ScrapeMailbox,
    pub has_password: bool,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeMailboxInput {
    /// `None` for a new mailbox.
    pub id: Option<String>,
    pub email: String,
    #[serde(default)]
    pub host: Option<String>,
    #[serde(default)]
    pub port: Option<u16>,
    /// Empty: an existing mailbox keeps the password it has.
    #[serde(default)]
    pub password: Option<String>,
}

fn load(conn: &rusqlite::Connection) -> AppResult<Vec<ScrapeMailbox>> {
    Ok(get_setting(conn, MAILBOXES_KEY)?
        .and_then(|v| serde_json::from_str(&v).ok())
        .unwrap_or_default())
}

fn store(conn: &rusqlite::Connection, list: &[ScrapeMailbox]) -> AppResult<()> {
    let json = serde_json::to_string(list).map_err(|e| AppError::Other(e.to_string()))?;
    set_setting(conn, MAILBOXES_KEY, &json)
}

fn view(conn: &rusqlite::Connection, mailbox: ScrapeMailbox) -> ScrapeMailboxView {
    let has_password = crate::secrets::get(conn, &password_key(&mailbox.id)).ok().flatten().is_some_and(|p| !p.is_empty());
    ScrapeMailboxView { mailbox, has_password }
}

/// Gmail's own server for a Gmail address; anything else has to be said.
fn default_host(email: &str) -> Option<&'static str> {
    let domain = email.rsplit_once('@').map(|(_, d)| d.to_ascii_lowercase())?;
    matches!(domain.as_str(), "gmail.com" | "googlemail.com").then_some(GMAIL_IMAP)
}

fn valid_host(host: &str) -> bool {
    !host.is_empty()
        && host.len() <= 253
        && host.contains('.')
        && host.chars().all(|c| c.is_ascii_alphanumeric() || c == '.' || c == '-')
        && !host.starts_with(['.', '-'])
        && !host.ends_with(['.', '-'])
}

/// An app password as Google shows it - "abcd efgh ijkl mnop" - is that
/// password without the spaces.
fn clean_password(host: &str, password: &str) -> String {
    let trimmed = password.trim();
    let squeezed: String = trimmed.chars().filter(|c| !c.is_whitespace()).collect();
    if host == GMAIL_IMAP && squeezed.len() == 16 && squeezed.chars().all(|c| c.is_ascii_alphabetic()) {
        squeezed
    } else {
        trimmed.to_string()
    }
}

#[tauri::command]
pub fn list_scrape_mailboxes(state: State<AppState>) -> AppResult<Vec<ScrapeMailboxView>> {
    let conn = state.db.lock().unwrap();
    Ok(load(&conn)?.into_iter().map(|m| view(&conn, m)).collect())
}

#[tauri::command]
pub fn save_scrape_mailbox(state: State<AppState>, input: ScrapeMailboxInput) -> AppResult<ScrapeMailboxView> {
    let email = input.email.trim().to_string();
    if !email.contains('@') || email.len() > 254 || email.chars().any(|c| c.is_whitespace() || c.is_control()) {
        return Err(AppError::Validation("Enter the mailbox's address, for example name@gmail.com.".into()));
    }
    let host = match input.host.as_deref().map(str::trim).filter(|h| !h.is_empty()) {
        Some(h) => h.to_ascii_lowercase(),
        None => default_host(&email)
            .ok_or_else(|| AppError::Validation("Enter the mailbox's IMAP server, for example imap.gmail.com.".into()))?
            .to_string(),
    };
    if !valid_host(&host) {
        return Err(AppError::Validation("That IMAP server does not look like a server name (imap.example.com).".into()));
    }
    let port = input.port.unwrap_or(IMAP_TLS_PORT);
    if port == 143 {
        return Err(AppError::Validation(
            "TIQR connects to a mailbox over TLS only - use port 993, the server's secure port.".into(),
        ));
    }
    let password = input.password.as_deref().map(|p| clean_password(&host, p)).filter(|p| !p.is_empty());

    let conn = state.db.lock().unwrap();
    let mut list = load(&conn)?;
    let duplicate = list.iter().any(|m| {
        m.email.eq_ignore_ascii_case(&email) && m.host == host && Some(m.id.as_str()) != input.id.as_deref()
    });
    if duplicate {
        return Err(AppError::Validation("That mailbox is added already.".into()));
    }
    let mailbox = match input.id.as_deref() {
        Some(id) => {
            let existing = list
                .iter_mut()
                .find(|m| m.id == id)
                .ok_or_else(|| AppError::NotFound("That mailbox is not here any more.".into()))?;
            existing.email = email;
            existing.host = host;
            existing.port = port;
            existing.clone()
        }
        None => {
            if password.is_none() {
                return Err(AppError::Validation("Enter the mailbox's password (for Gmail, an app password).".into()));
            }
            let id: String = (0..8).map(|_| format!("{:02x}", rand::random::<u8>())).collect();
            let mailbox = ScrapeMailbox { id, email, host, port };
            list.push(mailbox.clone());
            mailbox
        }
    };
    if let Some(p) = password {
        crate::secrets::set(&conn, &password_key(&mailbox.id), &p)?;
    }
    store(&conn, &list)?;
    Ok(view(&conn, mailbox))
}

/// The mailbox and its password are gone from TIQR; nothing in the mailbox
/// itself changes.
#[tauri::command]
pub fn delete_scrape_mailbox(state: State<AppState>, id: String) -> AppResult<()> {
    let conn = state.db.lock().unwrap();
    let mut list = load(&conn)?;
    list.retain(|m| m.id != id);
    store(&conn, &list)?;
    crate::secrets::delete(&conn, &password_key(&id))
}

fn with_password(conn: &rusqlite::Connection, id: &str) -> AppResult<(ScrapeMailbox, String)> {
    let mailbox = load(conn)?
        .into_iter()
        .find(|m| m.id == id)
        .ok_or_else(|| AppError::NotFound("That mailbox is not here any more.".into()))?;
    let password = crate::secrets::get(conn, &password_key(id))?
        .filter(|p| !p.is_empty())
        .ok_or_else(|| AppError::Validation(format!("{} has no password on this computer yet - add it in Settings.", mailbox.email)))?;
    Ok((mailbox, password))
}

// ---------------------------------------------------------------------------
// The connection.
// ---------------------------------------------------------------------------

const CONNECT_TIMEOUT: Duration = Duration::from_secs(20);
/// One command and its answer - a batch of mail included.
const STEP_TIMEOUT: Duration = Duration::from_secs(90);

type Tls = tokio_rustls::client::TlsStream<tokio::net::TcpStream>;

fn unreachable(mailbox: &ScrapeMailbox) -> AppError {
    AppError::External(format!(
        "Could not reach {} - check the internet connection and the server name.",
        mailbox.host
    ))
}

async fn within<T, E>(f: impl std::future::Future<Output = Result<T, E>>, what: &str) -> AppResult<T>
where
    E: std::fmt::Display,
{
    match tokio::time::timeout(STEP_TIMEOUT, f).await {
        Ok(Ok(v)) => Ok(v),
        Ok(Err(e)) => Err(AppError::External(format!("The mailbox stopped answering while {what}: {e}"))),
        Err(_) => Err(AppError::External(format!("The mailbox took too long while {what}."))),
    }
}

/// TLS as the rest of TIQR speaks it (reqwest): rustls, checked against
/// this computer's own certificate store.
fn tls_config() -> AppResult<tokio_rustls::rustls::ClientConfig> {
    use rustls_platform_verifier::BuilderVerifierExt;
    use tokio_rustls::rustls::ClientConfig;
    let provider = Arc::new(tokio_rustls::rustls::crypto::aws_lc_rs::default_provider());
    let config = ClientConfig::builder_with_provider(provider)
        .with_safe_default_protocol_versions()
        .and_then(|b| b.with_platform_verifier())
        .map_err(|e| AppError::Other(format!("TLS could not be set up: {e}")))?
        .with_no_client_auth();
    Ok(config)
}

async fn connect(mailbox: &ScrapeMailbox, password: &str) -> AppResult<Session<Tls>> {
    use tokio_rustls::rustls::pki_types::ServerName;
    let tcp = tokio::time::timeout(CONNECT_TIMEOUT, tokio::net::TcpStream::connect((mailbox.host.as_str(), mailbox.port)))
        .await
        .map_err(|_| unreachable(mailbox))?
        .map_err(|_| unreachable(mailbox))?;
    let name = ServerName::try_from(mailbox.host.clone()).map_err(|_| unreachable(mailbox))?;
    let connector = tokio_rustls::TlsConnector::from(Arc::new(tls_config()?));
    let tls = tokio::time::timeout(CONNECT_TIMEOUT, connector.connect(name, tcp))
        .await
        .map_err(|_| unreachable(mailbox))?
        .map_err(|e| AppError::External(format!("A secure connection to {} was not possible: {e}", mailbox.host)))?;
    login(tls, &mailbox.email, password).await
}

/// The greeting, then the login. Generic over the connection, so the tests
/// below talk to a scripted server.
async fn login<S>(stream: S, user: &str, password: &str) -> AppResult<Session<S>>
where
    S: AsyncRead + AsyncWrite + Unpin + Debug + Send,
{
    let mut client = async_imap::Client::new(stream);
    match tokio::time::timeout(STEP_TIMEOUT, client.read_response()).await {
        Ok(Ok(Some(_))) => {}
        _ => return Err(AppError::External("The mail server did not greet - is this its IMAP address?".into())),
    }
    match tokio::time::timeout(STEP_TIMEOUT, client.login(user, password)).await {
        Ok(Ok(session)) => Ok(session),
        Ok(Err((async_imap::error::Error::No(_), _))) => Err(AppError::Validation(format!(
            "{user} refused the password. For Gmail use an app password - Google Account, Security, \
             2-Step Verification, App passwords - not the account's own password."
        ))),
        Ok(Err((e, _))) => Err(AppError::External(format!("Signing in to {user} failed: {e}"))),
        Err(_) => Err(AppError::External(format!("{user} took too long to sign in."))),
    }
}

/// All mail where the server keeps it in one place (Gmail's "All Mail", by
/// whatever name the account's language gives it), else the inbox.
async fn open_all_mail<S>(session: &mut Session<S>) -> AppResult<(String, u32)>
where
    S: AsyncRead + AsyncWrite + Unpin + Debug + Send,
{
    let names: Vec<async_imap::types::Name> =
        within(async { session.list(Some(""), Some("*")).await?.try_collect().await }, "listing its folders").await?;
    let folder = names
        .iter()
        .find(|n| n.attributes().iter().any(|a| matches!(a, NameAttribute::All)))
        .map(|n| n.name().to_string())
        .unwrap_or_else(|| "INBOX".to_string());
    // EXAMINE: the read-only way in.
    let opened = within(session.examine(&folder), "opening it").await?;
    Ok((folder, opened.exists))
}

#[derive(Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeMailboxTest {
    pub folder: String,
    pub messages: u32,
}

#[tauri::command]
pub async fn test_scrape_mailbox(state: State<'_, AppState>, id: String) -> AppResult<ScrapeMailboxTest> {
    let (mailbox, password) = {
        let conn = state.db.lock().unwrap();
        with_password(&conn, &id)?
    };
    let mut session = connect(&mailbox, &password).await?;
    let (folder, messages) = open_all_mail(&mut session).await?;
    let _ = session.logout().await;
    Ok(ScrapeMailboxTest { folder, messages })
}

// ---------------------------------------------------------------------------
// The scrape.
// ---------------------------------------------------------------------------

#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeRequest {
    pub mailbox_ids: Vec<String>,
    /// What the subject says - every word has to appear in it.
    #[serde(default)]
    pub subject: String,
    /// Who sends it - every word has to appear in the sender.
    #[serde(default)]
    pub from: String,
    /// What the mail prints right before the code ("Your code:"), for mail
    /// the rules alone do not read right. Empty: the rules decide.
    #[serde(default)]
    pub before_code: String,
    /// Most mails read in each mailbox.
    pub limit: u32,
    /// How many days back; 0 is any age.
    pub days: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct FoundCode {
    pub code: String,
    /// The rules are sure. When not, `context` is there to check it by.
    pub sure: bool,
    /// The line the code is on, as the mail has it.
    pub context: String,
    pub mailbox: String,
    /// Who the mail was to - which of several accounts it is for.
    pub to: String,
    pub from: String,
    pub subject: String,
    pub received_at: String,
    /// How many of the mails read carry this same code.
    pub seen_in: u32,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MailWithoutCode {
    pub mailbox: String,
    pub to: String,
    pub from: String,
    pub subject: String,
    pub received_at: String,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct MailboxReport {
    pub mailbox: String,
    /// Mails whose sender and subject were looked at.
    pub looked_at: u32,
    /// Mails that matched and were read.
    pub read: u32,
    pub error: Option<String>,
}

#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct ScrapeOutcome {
    pub codes: Vec<FoundCode>,
    pub without_code: Vec<MailWithoutCode>,
    pub mailboxes: Vec<MailboxReport>,
    pub cancelled: bool,
}

/// What the screen hears while a scrape runs.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
struct ScrapeProgress {
    mailbox: String,
    stage: &'static str,
    done: u32,
    total: u32,
}

const EVENT_PROGRESS: &str = "code-scrape-progress";

/// The most mails one scrape reads in a mailbox, and the most whose sender
/// and subject it looks at to find them.
const MAX_LIMIT: u32 = 1000;
const MAX_LOOKED_AT: usize = 25_000;
const HEADER_BATCH: usize = 250;
const BODY_BATCH: usize = 20;
/// The part of a mail read: the text is at its start; what is cut off is
/// pictures and attachments.
const BODY_BYTES: usize = 1024 * 1024;

const HEADER_QUERY: &str = "(UID INTERNALDATE BODY.PEEK[HEADER.FIELDS (SUBJECT FROM TO DATE)])";

static CANCEL: AtomicBool = AtomicBool::new(false);

/// Stops the scrape under way after the batch it is on.
#[tauri::command]
pub fn cancel_code_scrape() {
    CANCEL.store(true, Ordering::SeqCst);
}

/// A mail's sender, recipient and subject, as the list shows them.
#[derive(Debug, Clone)]
struct Head {
    uid: u32,
    from: String,
    to: String,
    subject: String,
    received_at: String,
}

fn address_text(address: Option<&mail_parser::Address>) -> String {
    let Some(first) = address.and_then(|a| a.first()) else { return String::new() };
    match (first.name(), first.address()) {
        (Some(n), Some(a)) if !n.trim().is_empty() => format!("{} <{a}>", n.trim()),
        (_, Some(a)) => a.to_string(),
        (Some(n), None) => n.to_string(),
        (None, None) => String::new(),
    }
}

fn head_of(fetch: &async_imap::types::Fetch) -> Option<Head> {
    let uid = fetch.uid?;
    let raw = fetch.header()?;
    let parsed = mail_parser::MessageParser::default().parse_headers(raw)?;
    let received_at = fetch
        .internal_date()
        .map(|d| d.with_timezone(&Utc).to_rfc3339())
        .or_else(|| parsed.date().map(|d| d.to_rfc3339()))
        .unwrap_or_default();
    Some(Head {
        uid,
        from: address_text(parsed.from()),
        to: address_text(parsed.to()),
        subject: parsed.subject().unwrap_or_default().to_string(),
        received_at,
    })
}

/// Every word of `wanted`, folded, is somewhere in `have`, folded - "presal"
/// finds "Presale", "Kod" finds "Kód". Nothing wanted matches anything.
pub(crate) fn has_words(have: &str, wanted: &str) -> bool {
    let have = fold_words(have);
    fold_words(wanted).split_whitespace().all(|w| have.contains(w))
}

fn since_query(days: u32, today: DateTime<Utc>) -> String {
    if days == 0 {
        "ALL".to_string()
    } else {
        let since = today - chrono::Duration::days(i64::from(days));
        // IMAP's date: 03-Nov-2026 - English month names whatever the
        // computer's language (chrono's are).
        format!("SINCE {}", since.format("%d-%b-%Y"))
    }
}

/// The text a person reads in the mail: the plain part and the HTML part
/// both, since one is often only "view this mail in a browser".
fn mail_text(raw: &[u8]) -> String {
    let Some(message) = mail_parser::MessageParser::default().parse(raw) else { return String::new() };
    let mut text = String::new();
    for part in message.text_bodies() {
        if let mail_parser::PartType::Text(t) = &part.body {
            text.push_str(t);
            text.push('\n');
        }
    }
    for part in message.html_bodies() {
        if let mail_parser::PartType::Html(h) = &part.body {
            text.push_str(&html_text(h));
            text.push('\n');
        }
    }
    text
}

/// HTML as lines: each block - a paragraph, a table cell, a heading - on a
/// line of its own, which is how a code under "YOUR CODE" stays apart from
/// the sentence after it. mail-parser does the rest (entities, styles,
/// scripts).
fn html_text(html: &str) -> String {
    const BLOCKS: &[&str] = &[
        "div", "p", "td", "th", "tr", "li", "ul", "ol", "table", "h1", "h2", "h3", "h4", "h5", "h6", "section", "header",
        "footer", "center", "blockquote", "hr", "br",
    ];
    let mut out = String::with_capacity(html.len() + html.len() / 16);
    let mut rest = html;
    while let Some(lt) = rest.find('<') {
        out.push_str(&rest[..lt]);
        let tag = &rest[lt + 1..];
        let name: String = tag.trim_start_matches('/').chars().take_while(char::is_ascii_alphanumeric).collect();
        if BLOCKS.contains(&name.to_ascii_lowercase().as_str()) {
            out.push_str("<br>");
        }
        out.push('<');
        rest = tag;
    }
    out.push_str(rest);
    mail_parser::decoders::html::html_to_text(&out)
}

#[tauri::command]
pub async fn scrape_codes(app: tauri::AppHandle, state: State<'_, AppState>, request: ScrapeRequest) -> AppResult<ScrapeOutcome> {
    if request.subject.trim().is_empty() && request.from.trim().is_empty() {
        return Err(AppError::Validation("Say what the subject says, or who sends the mail.".into()));
    }
    if request.mailbox_ids.is_empty() {
        return Err(AppError::Validation("Choose at least one mailbox.".into()));
    }
    let boxes: Vec<(ScrapeMailbox, String)> = {
        let conn = state.db.lock().unwrap();
        request.mailbox_ids.iter().map(|id| with_password(&conn, id)).collect::<AppResult<_>>()?
    };
    CANCEL.store(false, Ordering::SeqCst);
    let mut found: Vec<FoundCode> = Vec::new();
    let mut without_code = Vec::new();
    let mut reports = Vec::new();
    for (mailbox, password) in &boxes {
        if CANCEL.load(Ordering::SeqCst) {
            break;
        }
        let progress = |stage: &'static str, done: u32, total: u32| {
            let _ = app.emit(EVENT_PROGRESS, ScrapeProgress { mailbox: mailbox.email.clone(), stage, done, total });
        };
        progress("connecting", 0, 0);
        let result = match connect(mailbox, password).await {
            Ok(mut session) => {
                let r = scrape_session(&mut session, &mailbox.email, &request, Utc::now(), &progress).await;
                let _ = tokio::time::timeout(Duration::from_secs(5), session.logout()).await;
                r
            }
            Err(e) => Err(e),
        };
        match result {
            Ok(r) => {
                reports.push(MailboxReport { mailbox: mailbox.email.clone(), looked_at: r.looked_at, read: r.read, error: None });
                found.extend(r.codes);
                without_code.extend(r.without_code);
            }
            Err(e) => reports.push(MailboxReport { mailbox: mailbox.email.clone(), looked_at: 0, read: 0, error: Some(e.to_string()) }),
        }
    }
    let cancelled = CANCEL.swap(false, Ordering::SeqCst);
    Ok(ScrapeOutcome { codes: count_repeats(found), without_code, mailboxes: reports, cancelled })
}

struct SessionScrape {
    codes: Vec<FoundCode>,
    without_code: Vec<MailWithoutCode>,
    looked_at: u32,
    read: u32,
}

/// One mailbox: the newest mail since the day asked, its senders and
/// subjects looked at in batches until enough match, then those read.
async fn scrape_session<S>(
    session: &mut Session<S>,
    mailbox: &str,
    request: &ScrapeRequest,
    today: DateTime<Utc>,
    progress: &impl Fn(&'static str, u32, u32),
) -> AppResult<SessionScrape>
where
    S: AsyncRead + AsyncWrite + Unpin + Debug + Send,
{
    let limit = request.limit.clamp(1, MAX_LIMIT) as usize;
    open_all_mail(session).await?;
    progress("searching", 0, 0);
    let mut uids: Vec<u32> = within(session.uid_search(since_query(request.days, today)), "searching").await?.into_iter().collect();
    uids.sort_unstable_by(|a, b| b.cmp(a));
    uids.truncate(MAX_LOOKED_AT);

    let mut picked: Vec<Head> = Vec::new();
    let mut looked_at = 0u32;
    for chunk in uids.chunks(HEADER_BATCH) {
        if CANCEL.load(Ordering::SeqCst) || picked.len() >= limit {
            break;
        }
        let set = chunk.iter().map(u32::to_string).collect::<Vec<_>>().join(",");
        let fetches: Vec<async_imap::types::Fetch> =
            within(async { session.uid_fetch(&set, HEADER_QUERY).await?.try_collect().await }, "reading senders and subjects").await?;
        let mut heads: Vec<Head> = fetches.iter().filter_map(head_of).collect();
        heads.sort_by_key(|h| std::cmp::Reverse(h.uid));
        for head in heads {
            if picked.len() < limit && has_words(&head.subject, &request.subject) && has_words(&head.from, &request.from) {
                picked.push(head);
            }
        }
        looked_at += chunk.len() as u32;
        progress("looking", looked_at, uids.len() as u32);
    }

    let mut codes = Vec::new();
    let mut without_code = Vec::new();
    let mut read = 0u32;
    let query = format!("(UID BODY.PEEK[]<0.{BODY_BYTES}>)");
    for chunk in picked.chunks(BODY_BATCH) {
        if CANCEL.load(Ordering::SeqCst) {
            break;
        }
        let set = chunk.iter().map(|h| h.uid.to_string()).collect::<Vec<_>>().join(",");
        let fetches: Vec<async_imap::types::Fetch> =
            within(async { session.uid_fetch(&set, &query).await?.try_collect().await }, "reading the mail").await?;
        let bodies: HashMap<u32, String> =
            fetches.iter().filter_map(|f| Some((f.uid?, mail_text(f.body()?)))).collect();
        for head in chunk {
            let text = bodies.get(&head.uid).map(String::as_str).unwrap_or("");
            let found = find_codes(&head.subject, text, &request.before_code);
            if found.is_empty() {
                without_code.push(MailWithoutCode {
                    mailbox: mailbox.to_string(),
                    to: head.to.clone(),
                    from: head.from.clone(),
                    subject: head.subject.clone(),
                    received_at: head.received_at.clone(),
                });
            }
            for c in found {
                codes.push(FoundCode {
                    code: c.code,
                    sure: c.sure,
                    context: c.context,
                    mailbox: mailbox.to_string(),
                    to: head.to.clone(),
                    from: head.from.clone(),
                    subject: head.subject.clone(),
                    received_at: head.received_at.clone(),
                    seen_in: 1,
                });
            }
            read += 1;
        }
        progress("reading", read, picked.len() as u32);
    }
    Ok(SessionScrape { codes, without_code, looked_at, read })
}

/// How many mails carry each code - a code sent to every fan is one code
/// seen many times, not many codes.
fn count_repeats(mut codes: Vec<FoundCode>) -> Vec<FoundCode> {
    let mut seen: HashMap<String, u32> = HashMap::new();
    for c in &codes {
        *seen.entry(c.code.to_ascii_uppercase()).or_default() += 1;
    }
    for c in &mut codes {
        c.seen_in = seen[&c.code.to_ascii_uppercase()];
    }
    codes
}

// ---------------------------------------------------------------------------
// Finding the codes. Pure, so every rule - and every false find worth
// refusing - is testable without a mailbox.
// ---------------------------------------------------------------------------

/// A code found in a mail.
#[derive(Debug, Clone, PartialEq)]
pub(crate) struct Candidate {
    pub code: String,
    pub sure: bool,
    pub context: String,
}

/// Words that announce a code, lower case. "code" alone covers presale
/// code, access code, offer code, promo code, unlock code and the rest.
const CODE_WORDS: &[&str] = &[
    "code", "codes", "passcode", "password", "passwort", "kód", "kod", "heslo", "código", "codigo", "codice", "zugangscode",
];

/// Words in front of "code" that make it something else: a one-time code
/// (the Mail screen's), a postcode, an order number.
const NOT_PRESALE: &[&str] = &[
    "verification", "verify", "security", "confirmation", "confirm", "authentication", "login", "log-in", "sign-in",
    "signin", "one-time", "otp", "2fa", "zip", "postal", "post", "area", "country", "error", "dress", "qr", "bar",
    "order", "booking", "reference", "tracking", "customer", "product", "item", "source", "html", "embed", "overovací",
    "overovaci", "bezpečnostný", "bezpecnostny", "potvrdzovací", "potvrdzovaci", "jednorazový", "jednorazovy", "poštový",
    "postovy", "objednávky", "objednavky",
];

/// What a code never is, lower case: the words around it.
const NOT_A_CODE: &[&str] = &[
    "code", "codes", "presale", "pre-sale", "password", "passcode", "access", "offer", "promo", "unlock", "unique",
    "below", "above", "here", "there", "the", "your", "yours", "will", "this", "that", "these", "with", "from", "when",
    "only", "valid", "until", "expires", "expired", "required", "needed", "necessary", "enter", "use", "using", "used",
    "apply", "applied", "click", "link", "button", "sign", "login", "account", "ticket", "tickets", "event", "events",
    "sale", "onsale", "general", "starts", "start", "begins", "available", "now", "today", "tomorrow", "date", "time",
    "venue", "exclusive", "fans", "member", "members", "membership", "registration", "registered", "verified", "sent",
    "send", "email", "mail", "following", "provided", "included", "attached", "shown", "listed", "box", "field",
    "checkout", "purchase", "buy", "for", "and", "you", "are", "has", "have", "been", "must", "not", "per", "each",
    "none", "more", "info", "information", "details", "note", "please", "thanks", "thank", "hello", "dear", "page",
    "website", "site", "online", "app", "copy", "paste", "reveal", "show", "view", "get", "code:", "nižšie", "nizsie",
    "tu", "pre", "na", "do", "sa", "váš", "vas", "tvoj", "kód", "kod", "heslo", "platný", "platny", "zadajte", "použite",
    "pouzite", "kliknite", "unten", "hier", "bitte", "ihr", "dein", "ist", "für",
    // Headings in capitals say these of a code: "YOUR CODE IS READY".
    "ready", "inside", "enclosed", "unlocked", "waiting", "case", "sensitive", "insensitive", "limited", "personal",
    "active", "activated", "invalid", "incorrect", "wrong", "correct", "live", "open", "opens", "closed", "closes",
    "soon", "tonight", "later", "early", "again", "also", "just", "then", "once", "twice", "same", "different", "free",
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday", "january", "february", "march",
    "april", "june", "july", "august", "september", "october", "november", "december",
    // Who sends the mail is not its code.
    "ticketmaster", "livenation", "axs", "eventim", "seetickets", "stubhub", "viagogo", "ticketportal", "goout",
    "predpredaj",
];

/// Joining words that may stand between the code word and the code: "your
/// code is ABC", "kód je ABC".
const LINK_WORDS: &[&str] = &["is", "je", "ist", "es", "est", "are", "sú", "su"];

fn is_sep(c: char) -> bool {
    c.is_whitespace() || matches!(c, ':' | '：' | '-' | '–' | '—' | '=' | '"' | '\'' | '“' | '”' | '‘' | '’' | '«' | '»' | '*' | '>' | '|')
}

fn is_code_char(c: char) -> bool {
    c.is_ascii_alphanumeric() || c == '-' || c == '_'
}

/// The kinds a found word can be.
#[derive(Debug, PartialEq, Clone, Copy)]
enum Shape {
    /// Letters and digits, capitals only, or digits only - a code's shapes.
    Code,
    /// A word in small letters or Capitalised - a code only if the mail
    /// clearly says so, and then only to be checked.
    Word,
}

fn shape(token: &str) -> Option<Shape> {
    let n = token.chars().count();
    if !(4..=32).contains(&n) || NOT_A_CODE.contains(&token.to_lowercase().as_str()) {
        return None;
    }
    let digits = token.chars().filter(char::is_ascii_digit).count();
    let letters = token.chars().filter(char::is_ascii_alphabetic).count();
    if digits == 0 && letters == 0 {
        return None;
    }
    let lower = token.to_ascii_lowercase();
    let lead = lower.chars().take_while(char::is_ascii_digit).count();
    let tail = &lower[lead..];
    if (1..=2).contains(&lead) && matches!(tail, "am" | "pm" | "st" | "nd" | "rd" | "th" | "h") {
        // "10AM", "21ST", "18h": a time or a date.
        return None;
    }
    if letters == 0 {
        // Digits only: an access code of 4-12, never a year.
        let year = n == 4 && (token.starts_with("19") || token.starts_with("20"));
        return (digits == n && n <= 12 && !year).then_some(Shape::Code);
    }
    if digits > 0 {
        return Some(Shape::Code);
    }
    let caps = token.chars().filter(char::is_ascii_uppercase).count();
    if caps == letters {
        return Some(Shape::Code);
    }
    Some(Shape::Word)
}

/// The token starting at `chars[at..]`, or `None` when what is there is not
/// one (a URL's leftover, an address, a word glued to punctuation).
fn token_at(chars: &[char], at: usize) -> Option<String> {
    let mut end = at;
    while end < chars.len() && is_code_char(chars[end]) {
        end += 1;
    }
    let token: String = chars[at..end].iter().collect::<String>().trim_matches(['-', '_']).to_string();
    if token.is_empty() {
        return None;
    }
    // "ABC123@x.com", "ABC123/path", "12.50": part of something else.
    if end < chars.len() && matches!(chars[end], '@' | '/' | '\\') {
        return None;
    }
    if end + 1 < chars.len() && matches!(chars[end], '.' | ',') && chars[end + 1].is_ascii_digit() {
        return None;
    }
    Some(token)
}

/// A line shortened around `at` for the screen.
fn context_of(line: &str) -> String {
    let line = line.trim();
    if line.chars().count() <= 160 {
        return line.to_string();
    }
    line.chars().take(157).collect::<String>() + "..."
}

/// Lines as a person reads them: no links or addresses (a code in a link is
/// the link's), no invisible characters.
fn lines_of(subject: &str, body: &str) -> Vec<String> {
    let mut out = Vec::new();
    for raw in std::iter::once(subject).chain(body.lines()) {
        let cleaned: String = raw
            .split_whitespace()
            .filter(|w| {
                let lower = w.to_ascii_lowercase();
                !(lower.starts_with("http://") || lower.starts_with("https://") || lower.starts_with("www.") || w.contains('@'))
            })
            .collect::<Vec<_>>()
            .join(" ")
            .chars()
            .filter(|c| !matches!(c, '\u{200b}' | '\u{200c}' | '\u{200d}' | '\u{feff}' | '\u{ad}'))
            .collect();
        out.push(cleaned);
    }
    out
}

/// A token after a code word, and how it was introduced.
struct After {
    token: String,
    /// After a colon or a quote, or alone under its heading.
    colon: bool,
    /// After "is", "je".
    linked: bool,
    /// The line it is on.
    line: usize,
}

/// What follows `from` on line `i`: the first token there, else the next
/// non-empty line when it is a token on its own (a code under its heading).
fn code_after(lines: &[String], i: usize, from: usize) -> Option<After> {
    let chars: Vec<char> = lines[i].chars().collect();
    let mut p = from;
    let (mut colon, mut linked) = (false, false);
    loop {
        while p < chars.len() && is_sep(chars[p]) {
            if matches!(chars[p], ':' | '：' | '=' | '"' | '“' | '«') {
                colon = true;
            }
            p += 1;
        }
        // "is", "je": one joining word.
        let mut q = p;
        while q < chars.len() && chars[q].is_alphabetic() {
            q += 1;
        }
        let word: String = chars[p..q].iter().collect::<String>().to_lowercase();
        if !word.is_empty() && LINK_WORDS.contains(&word.as_str()) && (q == chars.len() || is_sep(chars[q])) {
            linked = true;
            p = q;
            continue;
        }
        break;
    }
    if p < chars.len() {
        return token_at(&chars, p).map(|token| After { token, colon, linked, line: i });
    }
    // Nothing more on this line: the next line with something on it, when
    // that something is one token and nothing else. Empty lines between do
    // not count - HTML leaves several.
    for (j, line) in lines.iter().enumerate().skip(i + 1).take(12) {
        let trimmed = line.trim_matches(|c: char| is_sep(c));
        if trimmed.is_empty() {
            continue;
        }
        if trimmed.chars().all(is_code_char) {
            return Some(After { token: trimmed.to_string(), colon: true, linked, line: j });
        }
        return None;
    }
    None
}

/// "Your code for the presale is ABC123": past a few words of the same
/// sentence to the first token shaped like a code. Sure when "is" or a colon
/// came before it; else to be checked.
fn code_later(line: &str, from: usize) -> Option<(String, bool)> {
    let chars: Vec<char> = line.chars().collect();
    let mut p = from;
    let mut linked = false;
    for _ in 0..7 {
        while p < chars.len() && !is_code_char(chars[p]) {
            if matches!(chars[p], '.' | '!' | '?' | ';') {
                return None;
            }
            if matches!(chars[p], ':' | '：' | '=') {
                linked = true;
            }
            p += 1;
        }
        if p >= chars.len() {
            return None;
        }
        let start = p;
        while p < chars.len() && is_code_char(chars[p]) {
            p += 1;
        }
        let token: String = chars[start..p].iter().collect();
        if LINK_WORDS.contains(&token.to_lowercase().as_str()) {
            linked = true;
            continue;
        }
        let glued = p < chars.len() && matches!(chars[p], '@' | '/' | '\\');
        if !glued && shape(&token) == Some(Shape::Code) {
            return Some((token, linked));
        }
    }
    None
}

/// Every code in a mail, by these rules:
///
/// 1. With `before_code` given, what follows it - on the same line, or alone
///    on the next - is the code, and the rules below are not needed. When it
///    is nowhere in the mail, the rules run and nothing they find is sure.
/// 2. Otherwise a code word must announce it ("presale code", "access code",
///    "password", "kód"), as a whole word, and not as a one-time code, a
///    postcode or an order number ("verification code", "zip code").
/// 3. The code is the first token after the word - past a colon, "is", or
///    the rest of a label up to its colon ("code for Friday's presale: X") -
///    or, when the line ends there, a token standing alone on the next line.
/// 4. A code has 4-32 letters, digits and dashes; digits only it is 4-12
///    long and not a year. Words of the sentence are never codes.
/// 5. Letters-and-digits or capitals is a code's look: sure. A plain word
///    ("Midnight") counts only after a colon or "is", and is to be checked.
///    More than three different codes in one mail: all to be checked.
pub(crate) fn find_codes(subject: &str, body: &str, before_code: &str) -> Vec<Candidate> {
    let lines = lines_of(subject, body);
    let mut found: Vec<Candidate> = Vec::new();
    fn add(found: &mut Vec<Candidate>, code: String, sure: bool, line: &str) {
        if !found.iter().any(|c| c.code.eq_ignore_ascii_case(&code)) {
            found.push(Candidate { code, sure, context: context_of(line) });
        }
    }

    let hint: Vec<char> = before_code.trim().to_lowercase().chars().collect();
    if !hint.is_empty() {
        for i in 0..lines.len() {
            let lower: Vec<char> = lines[i].chars().map(|c| c.to_lowercase().next().unwrap_or(c)).collect();
            let mut at = 0;
            while at + hint.len() <= lower.len() {
                if lower[at..at + hint.len()] == hint[..] {
                    if let Some(after) = code_after(&lines, i, at + hint.len()) {
                        if after.token.chars().count() <= 40 {
                            add(&mut found, after.token, true, &lines[after.line]);
                        }
                    }
                    at += hint.len();
                } else {
                    at += 1;
                }
            }
        }
        if !found.is_empty() {
            return found;
        }
    }

    for i in 0..lines.len() {
        let chars: Vec<char> = lines[i].chars().collect();
        let lower: Vec<char> = chars.iter().map(|c| c.to_lowercase().next().unwrap_or(*c)).collect();
        let lower_line: String = lower.iter().collect();
        for word in CODE_WORDS {
            let w: Vec<char> = word.chars().collect();
            let mut at = 0;
            while at + w.len() <= lower.len() {
                let hit = lower[at..at + w.len()] == w[..]
                    && (at == 0 || !lower[at - 1].is_alphanumeric())
                    && (at + w.len() == lower.len() || !lower[at + w.len()].is_alphanumeric());
                if !hit {
                    at += 1;
                    continue;
                }
                let end = at + w.len();
                let before: String = lower[..at].iter().collect();
                let prior = before.split(|c: char| !c.is_alphanumeric() && c != '-').rfind(|s| !s.is_empty());
                if prior.is_some_and(|p| NOT_PRESALE.contains(&p)) {
                    at = end;
                    continue;
                }
                // "code for Friday's presale: X" - the label runs to its colon.
                let colon = lower_line.chars().skip(end).take(40).position(|c| c == ':' || c == '：').map(|k| end + k);
                let label_words = colon.map(|c| lower[end..c].iter().collect::<String>()).unwrap_or_default();
                let short_label = !label_words.trim().is_empty() && label_words.split_whitespace().count() <= 5;
                let mut picks = Vec::new();
                if let Some(c) = colon.filter(|_| short_label) {
                    picks.extend(code_after(&lines, i, c));
                }
                picks.extend(code_after(&lines, i, end));
                let mut taken = false;
                for after in picks {
                    let capitalised = after.token.chars().next().is_some_and(char::is_uppercase);
                    match shape(&after.token) {
                        Some(Shape::Code) => {
                            add(&mut found, after.token, true, &lines[after.line]);
                            taken = true;
                            break;
                        }
                        // A plain word: after a colon, or a Capitalised one
                        // after "is" - a sentence going on is in small letters.
                        Some(Shape::Word) if after.colon || (after.linked && capitalised) => {
                            add(&mut found, after.token, false, &lines[after.line]);
                            taken = true;
                            break;
                        }
                        _ => {}
                    }
                }
                if !taken {
                    if let Some((token, linked)) = code_later(&lines[i], end) {
                        add(&mut found, token, linked, &lines[i]);
                    }
                }
                at = end;
            }
        }
    }
    // What comes before the code was said and did not lead to one: what the
    // rules found instead is to be checked, as is a crowd of codes.
    if !hint.is_empty() || found.len() > 3 {
        for c in &mut found {
            c.sure = false;
        }
    }
    found
}

#[cfg(test)]
mod tests {
    use super::*;

    fn codes(subject: &str, body: &str) -> Vec<(String, bool)> {
        find_codes(subject, body, "").into_iter().map(|c| (c.code, c.sure)).collect()
    }

    fn sure(code: &str) -> (String, bool) {
        (code.to_string(), true)
    }

    #[test]
    fn a_presale_code_after_its_label_is_found_and_sure() {
        assert_eq!(codes("Presale tomorrow", "Hi Jana,\nYour Presale Code is: TMVF2026X\nUse it on Friday at 10am."), vec![sure("TMVF2026X")]);
        assert_eq!(codes("", "Access code: 83749201"), vec![sure("83749201")]);
        assert_eq!(codes("", "Use code SAVE20 at checkout."), vec![sure("SAVE20")]);
        assert_eq!(codes("", "Fan club presale password: WARRIORS"), vec![sure("WARRIORS")]);
    }

    #[test]
    fn a_code_under_its_heading_is_found() {
        assert_eq!(codes("", "YOUR UNIQUE CODE\n\nABCD-1234-EFGH\n\nPresale starts Tuesday"), vec![sure("ABCD-1234-EFGH")]);
    }

    #[test]
    fn a_label_up_to_its_colon_is_passed() {
        assert_eq!(codes("", "Váš kód do predpredaja: KOD2026"), vec![sure("KOD2026")]);
        assert_eq!(codes("", "Code for Friday's presale: FRI-7781"), vec![sure("FRI-7781")]);
    }

    #[test]
    fn a_plain_word_is_only_to_be_checked() {
        assert_eq!(codes("", "Password: Midnight"), vec![("Midnight".to_string(), false)]);
        // Without a colon or "is", a plain word is the sentence going on.
        assert!(codes("", "Use the code shown in the app").is_empty());
    }

    #[test]
    fn one_time_codes_postcodes_and_orders_are_not_presale_codes() {
        assert!(codes("Your verification code", "Your verification code is 482913").is_empty());
        assert!(codes("", "Enter your zip code: 81101").is_empty());
        assert!(codes("", "Order code: 10402931").is_empty());
        assert!(codes("", "Váš overovací kód je 551204").is_empty());
    }

    #[test]
    fn the_sentence_around_a_code_word_is_not_taken_for_a_code() {
        assert!(codes("", "No code is needed for this presale.").is_empty());
        assert!(codes("", "The presale code will be sent tomorrow.").is_empty());
        assert!(codes("", "Presale code valid until 2026-11-20").is_empty());
        assert!(codes("", "Use your code here: https://tm.example/?code=ABC123").is_empty());
        assert!(codes("", "Your code: 2026").is_empty(), "a year is not a code");
        assert!(codes("", "Barcode 88231 and codex WXYZ").is_empty(), "code must be a word of its own");
    }

    #[test]
    fn a_heading_that_talks_about_the_code_is_not_a_code() {
        assert!(codes("", "YOUR CODE IS READY").is_empty());
        assert!(codes("", "PRESALE CODE INSIDE").is_empty());
        assert!(codes("", "Your code is personal and limited to 4 tickets").is_empty());
        assert!(codes("", "The code is case sensitive.").is_empty());
        assert!(codes("", "Codes are limited").is_empty());
        assert!(codes("", "Presale code arrives Friday at 10AM").is_empty(), "a time is not a code");
        assert!(codes("", "YOUR CODE FROM TICKETMASTER").is_empty());
    }

    #[test]
    fn a_code_further_on_in_the_sentence_is_found() {
        assert_eq!(codes("", "Your code for the presale is ABC123."), vec![sure("ABC123")]);
        assert_eq!(codes("", "Your presale code for London is LONDON24"), vec![sure("LONDON24")]);
        // Not said what it is: found, to be checked.
        assert_eq!(codes("", "Presale code for members ZXQ9981 only"), vec![("ZXQ9981".to_string(), false)]);
        // Another sentence is another matter.
        assert!(codes("", "Get your code now. Order 55X91 ships today").is_empty());
    }

    #[test]
    fn a_capitalised_word_after_is_may_be_a_password() {
        assert_eq!(codes("", "The presale password is Midnight"), vec![("Midnight".to_string(), false)]);
    }

    #[test]
    fn several_codes_in_one_mail_are_all_listed() {
        assert_eq!(codes("", "Presale code A: AAAA1111\nPresale code B: BBBB2222"), vec![sure("AAAA1111"), sure("BBBB2222")]);
    }

    #[test]
    fn more_than_three_codes_in_one_mail_are_to_be_checked() {
        let body = "code: AAAA1111\ncode: BBBB2222\ncode: CCCC3333\ncode: DDDD4444";
        let found = codes("", body);
        assert_eq!(found.len(), 4);
        assert!(found.iter().all(|(_, s)| !s));
    }

    #[test]
    fn the_same_code_twice_in_a_mail_is_one_code() {
        assert_eq!(codes("Your code: ZX81QQ", "Your presale code: ZX81QQ\nRemember: code ZX81QQ"), vec![sure("ZX81QQ")]);
    }

    #[test]
    fn what_comes_before_the_code_can_be_said() {
        let found = find_codes("", "Hello!\nYour passcode for the event is RIVER-OTTER\nSee you", "passcode for the event is");
        assert_eq!(found.into_iter().map(|c| (c.code, c.sure)).collect::<Vec<_>>(), vec![sure("RIVER-OTTER")]);
        // Said, and not in the mail: the rules run, and nothing is sure.
        let found = find_codes("", "Presale code: QWER1234", "Your unlock key");
        assert_eq!(found.into_iter().map(|c| (c.code, c.sure)).collect::<Vec<_>>(), vec![("QWER1234".to_string(), false)]);
    }

    #[test]
    fn the_line_around_the_code_comes_with_it() {
        let found = find_codes("", "blah\nYour Presale Code is: TMVF2026X - valid Friday", "");
        assert_eq!(found[0].context, "Your Presale Code is: TMVF2026X - valid Friday");
    }

    #[test]
    fn html_blocks_become_lines_so_a_heading_and_its_code_stay_apart() {
        let html = "<html><head><style>.x{color:red}</style></head><body><table><tr><td>YOUR PRESALE CODE</td></tr>\
                    <tr><td><strong>HX-4471-QP</strong></td></tr><tr><td>Presale starts Friday&nbsp;10:00</td></tr></table></body></html>";
        let text = html_text(html);
        assert_eq!(codes("", &text), vec![sure("HX-4471-QP")]);
        assert!(!text.contains("color:red"));
    }

    #[test]
    fn a_whole_mail_is_read_plain_and_html_alike() {
        let raw = "From: Ticketmaster <noreply@ticketmaster.example>\r\nTo: fan@gmail.com\r\nSubject: =?UTF-8?Q?Tvoj_k=C3=B3d?=\r\n\
                   MIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary=\"b\"\r\n\r\n--b\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n\
                   View this mail in your browser.\r\n--b\r\nContent-Type: text/html; charset=utf-8\r\n\r\n<p>Your presale code:</p><p><b>PLAIN-HTML-77</b></p>\r\n--b--\r\n";
        let text = mail_text(raw.as_bytes());
        assert_eq!(codes("", &text), vec![sure("PLAIN-HTML-77")]);
    }

    #[test]
    fn subject_and_sender_words_are_matched_folded_and_in_part() {
        assert!(has_words("Your Presale Code for Coldplay", "presal coldplay"));
        assert!(has_words("Tvoj kód do predpredaja", "Kod predpredaj"));
        assert!(has_words("Ticketmaster <noreply@email.ticketmaster.com>", "ticketmaster.com"));
        assert!(!has_words("Your Presale Code", "presale access"));
        assert!(has_words("Anything", ""), "nothing wanted matches anything");
    }

    #[test]
    fn the_server_is_asked_for_mail_since_the_day_in_imap_s_own_date() {
        let today = DateTime::parse_from_rfc3339("2026-11-10T12:00:00Z").unwrap().with_timezone(&Utc);
        assert_eq!(since_query(7, today), "SINCE 03-Nov-2026");
        assert_eq!(since_query(0, today), "ALL");
    }

    #[test]
    fn mailbox_addresses_and_servers_are_checked() {
        assert_eq!(default_host("Fan@Gmail.com"), Some(GMAIL_IMAP));
        assert_eq!(default_host("fan@seznam.cz"), None);
        assert!(valid_host("imap.seznam.cz"));
        assert!(!valid_host("imap seznam"));
        assert!(!valid_host("localhost"));
        assert_eq!(clean_password(GMAIL_IMAP, " abcd efgh ijkl mnop "), "abcdefghijklmnop");
        assert_eq!(clean_password("imap.seznam.cz", "my pass word"), "my pass word");
    }

    #[test]
    fn a_code_in_several_mails_is_counted_each_time_it_is_listed() {
        let one = |code: &str| FoundCode {
            code: code.into(),
            sure: true,
            context: String::new(),
            mailbox: "a@gmail.com".into(),
            to: String::new(),
            from: String::new(),
            subject: String::new(),
            received_at: String::new(),
            seen_in: 1,
        };
        let counted = count_repeats(vec![one("ABC123"), one("abc123"), one("ZZZ999")]);
        assert_eq!(counted.iter().map(|c| c.seen_in).collect::<Vec<_>>(), vec![2, 2, 1]);
    }

    // -- A scripted IMAP server: the whole scrape, and that it only reads. --

    use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};

    /// One mail as the server holds it.
    struct Stored {
        uid: u32,
        raw: String,
    }

    fn mail(from: &str, to: &str, subject: &str, body: &str) -> String {
        format!(
            "From: {from}\r\nTo: {to}\r\nSubject: {subject}\r\nDate: Mon, 9 Nov 2026 10:00:00 +0000\r\nContent-Type: text/plain; charset=utf-8\r\n\r\n{body}\r\n"
        )
    }

    fn header_of(raw: &str) -> String {
        let end = raw.find("\r\n\r\n").map_or(raw.len(), |e| e + 4);
        raw[..end].lines().filter(|l| !l.starts_with("Content-Type") && !l.is_empty()).map(|l| format!("{l}\r\n")).collect::<String>() + "\r\n"
    }

    /// Answers a session's commands from `mails` and records every command.
    async fn serve(stream: tokio::net::TcpStream, mails: Vec<Stored>, seen: Arc<std::sync::Mutex<Vec<String>>>) {
        let (read, mut write) = stream.into_split();
        let mut read = BufReader::new(read);
        write.write_all(b"* OK [CAPABILITY IMAP4rev1] scripted\r\n").await.unwrap();
        let mut line = String::new();
        loop {
            line.clear();
            if read.read_line(&mut line).await.unwrap_or(0) == 0 {
                return;
            }
            let command = line.trim_end().to_string();
            seen.lock().unwrap().push(command.clone());
            let (tag, rest) = command.split_once(' ').unwrap();
            let upper = rest.to_ascii_uppercase();
            let mut out = String::new();
            if upper.starts_with("LOGIN") {
                if rest.contains("\"right-password\"") {
                    out += &format!("{tag} OK logged in\r\n");
                } else {
                    out += &format!("{tag} NO [AUTHENTICATIONFAILED] Invalid credentials\r\n");
                }
            } else if upper.starts_with("LIST") {
                out += "* LIST (\\HasNoChildren) \"/\" \"INBOX\"\r\n";
                out += "* LIST (\\All \\HasNoChildren) \"/\" \"[Gmail]/All Mail\"\r\n";
                out += &format!("{tag} OK done\r\n");
            } else if upper.starts_with("EXAMINE") {
                out += &format!("* {} EXISTS\r\n* OK [UIDVALIDITY 7] ok\r\n{tag} OK [READ-ONLY] examined\r\n", mails.len());
            } else if upper.starts_with("UID SEARCH") {
                let uids = mails.iter().map(|m| m.uid.to_string()).collect::<Vec<_>>().join(" ");
                out += &format!("* SEARCH {uids}\r\n{tag} OK done\r\n");
            } else if upper.starts_with("UID FETCH") {
                let set = rest.split(' ').nth(2).unwrap();
                let wanted: Vec<u32> = set.split(',').map(|u| u.parse().unwrap()).collect();
                for (n, m) in mails.iter().enumerate().filter(|(_, m)| wanted.contains(&m.uid)) {
                    if upper.contains("HEADER.FIELDS") {
                        let h = header_of(&m.raw);
                        out += &format!(
                            "* {} FETCH (UID {} INTERNALDATE \"09-Nov-2026 10:00:00 +0000\" BODY[HEADER.FIELDS (SUBJECT FROM TO DATE)] {{{}}}\r\n{h})\r\n",
                            n + 1,
                            m.uid,
                            h.len()
                        );
                    } else {
                        out += &format!("* {} FETCH (UID {} BODY[]<0> {{{}}}\r\n{})\r\n", n + 1, m.uid, m.raw.len(), m.raw);
                    }
                }
                out += &format!("{tag} OK done\r\n");
            } else if upper.starts_with("LOGOUT") {
                write.write_all(format!("* BYE\r\n{tag} OK bye\r\n").as_bytes()).await.unwrap();
                return;
            } else {
                out += &format!("{tag} BAD not scripted\r\n");
            }
            write.write_all(out.as_bytes()).await.unwrap();
        }
    }

    async fn scripted(mails: Vec<Stored>) -> (tokio::net::TcpStream, Arc<std::sync::Mutex<Vec<String>>>) {
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
        let addr = listener.local_addr().unwrap();
        let seen = Arc::new(std::sync::Mutex::new(Vec::new()));
        let log = seen.clone();
        tokio::spawn(async move {
            let (stream, _) = listener.accept().await.unwrap();
            serve(stream, mails, log).await;
        });
        (tokio::net::TcpStream::connect(addr).await.unwrap(), seen)
    }

    fn request(subject: &str, limit: u32) -> ScrapeRequest {
        ScrapeRequest { mailbox_ids: vec![], subject: subject.into(), from: String::new(), before_code: String::new(), limit, days: 7 }
    }

    #[tokio::test]
    async fn a_whole_scrape_finds_the_codes_newest_first_and_only_ever_reads() {
        let mails = vec![
            Stored { uid: 11, raw: mail("Ticketmaster <tm@tm.example>", "a@gmail.com", "Your Presale Code", "Your presale code: AAA111") },
            Stored { uid: 12, raw: mail("Shop <s@shop.example>", "a@gmail.com", "Weekly offers", "Use code SHOP10 today") },
            Stored { uid: 13, raw: mail("Ticketmaster <tm@tm.example>", "b@gmail.com", "Your Presale Code", "Presale code: BBB222") },
            Stored { uid: 14, raw: mail("Ticketmaster <tm@tm.example>", "c@gmail.com", "Your Presale Code", "No code needed this time") },
        ];
        let (stream, seen) = scripted(mails).await;
        let mut session = login(stream, "a@gmail.com", "right-password").await.unwrap();
        let progress = |_: &'static str, _: u32, _: u32| {};
        let today = DateTime::parse_from_rfc3339("2026-11-10T12:00:00Z").unwrap().with_timezone(&Utc);
        let r = scrape_session(&mut session, "a@gmail.com", &request("presale code", 10), today, &progress).await.unwrap();
        let _ = session.logout().await;

        assert_eq!(r.codes.iter().map(|c| c.code.as_str()).collect::<Vec<_>>(), vec!["BBB222", "AAA111"], "newest first");
        assert_eq!(r.codes[0].to, "b@gmail.com");
        assert_eq!(r.codes[0].from, "Ticketmaster <tm@tm.example>");
        assert_eq!(r.without_code.len(), 1, "the presale mail with no code is listed, not lost");
        assert_eq!(r.looked_at, 4);
        assert_eq!(r.read, 3, "the shop's mail does not match and is not read");

        let commands = seen.lock().unwrap().clone();
        assert!(commands.iter().any(|c| c.contains("EXAMINE \"[Gmail]/All Mail\"")), "All Mail, read-only: {commands:?}");
        assert!(commands.iter().any(|c| c.contains("UID SEARCH SINCE 03-Nov-2026")), "{commands:?}");
        for c in &commands {
            let upper = c.to_ascii_uppercase();
            assert!(!upper.contains(" SELECT ") && !upper.contains("STORE") && !upper.contains("EXPUNGE") && !upper.contains("COPY")
                && !upper.contains("MOVE") && !upper.contains("APPEND") && !upper.contains("DELETE"), "only reading: {c}");
            if upper.contains("FETCH") {
                assert!(upper.contains("BODY.PEEK["), "never marks as read: {c}");
            }
        }
    }

    #[tokio::test]
    async fn the_limit_stops_at_the_newest_mails_asked_for() {
        let mails = (1..=5)
            .map(|n| Stored { uid: n, raw: mail("TM <tm@tm.example>", "a@gmail.com", "Presale code", &format!("Presale code: CODE{n}{n}{n}")) })
            .collect();
        let (stream, _) = scripted(mails).await;
        let mut session = login(stream, "a@gmail.com", "right-password").await.unwrap();
        let today = Utc::now();
        let r = scrape_session(&mut session, "a@gmail.com", &request("presale", 2), today, &|_, _, _| {}).await.unwrap();
        assert_eq!(r.codes.iter().map(|c| c.code.as_str()).collect::<Vec<_>>(), vec!["CODE555", "CODE444"]);
    }

    #[tokio::test]
    async fn a_refused_password_says_what_password_gmail_wants() {
        let (stream, _) = scripted(vec![]).await;
        let e = login(stream, "a@gmail.com", "wrong").await.err().unwrap().to_string();
        assert!(e.contains("app password"), "{e}");
        assert!(!e.contains("wrong"), "the password itself is never in a message: {e}");
    }
}
