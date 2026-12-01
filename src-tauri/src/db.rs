use rusqlite::Connection;
use std::collections::{HashMap, HashSet};
use std::path::PathBuf;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use tauri::Manager;

/// Shared app state: a single mutex-guarded SQLite connection.
/// The app is single-user/local-first, so a single serialized connection
/// is simple and safe, and plenty fast for tens of thousands of rows.
///
/// 2.0.72: "single-user" above is now "single signed-in ACCOUNT at a time",
/// not "single file forever" - see commands::database::switch_active_database.
/// `db` can be swapped out mid-session to point at a completely different
/// account's own file. `db_path` tracks which file that currently is, purely
/// so restore_database/get_app_info can report/derive things relative to the
/// CURRENT file instead of always the original legacy one. LOCK ORDERING
/// RULE: whenever a function needs both fields together, lock `db` first,
/// then `db_path`, inside the same critical section - never as two separate
/// lock/unlock cycles. This is what stops a caller from ever observing the
/// new connection paired with the old path (or vice versa) mid-switch.
/// `switch_active_database_impl` is the only place that writes `db_path`,
/// and it already follows this order.
pub struct AppState {
    pub db: Mutex<Connection>,
    pub db_path: Mutex<PathBuf>,
    /// 2.0.12: lets a "Cancel" click interrupt an in-flight "Sign in with
    /// Google" wait (see google_oauth::run_sign_in/accept_one_redirect) -
    /// `Some` only while commands::google_auth::start_google_sign_in is
    /// actually blocked waiting for Google's browser redirect, `None`
    /// otherwise (including right after an attempt finishes on its own, so a
    /// stale cancel can never reach a later, unrelated sign-in attempt). A
    /// plain `Mutex`, not part of the `db` one above - cancelling must never
    /// have to wait on whatever the database happens to be doing.
    pub oauth_cancel_flag: Mutex<Option<Arc<AtomicBool>>>,
    /// 2.0.46: the same idea as `oauth_cancel_flag` above, but for the
    /// SEPARATE "Continue with Google" app sign-in button
    /// (commands::firebase_google_auth) - a genuinely different in-flight
    /// attempt from the Sheets one above, so it gets its own slot rather
    /// than sharing: cancelling one must never accidentally interrupt the
    /// other if both somehow ended up in flight at once.
    pub firebase_oauth_cancel_flag: Mutex<Option<Arc<AtomicBool>>>,
    /// 2.100.0: a THIRD slot, for connecting the mailbox
    /// (commands::mail::connect_gmail). Same reasoning the comment above
    /// gives for why Firebase did not share the Sheets slot: these are three
    /// genuinely different in-flight attempts, and cancelling one must never
    /// interrupt another. A mail sign-in asks Google for a different scope
    /// than either of the other two, so it is never the same attempt.
    pub mail_oauth_cancel_flag: Mutex<Option<Arc<AtomicBool>>>,
    /// 2.1.9: every currently-open Price Checker "Visible Scanner" window,
    /// keyed by the request/session id `PriceChecker.tsx` mints per "Open &
    /// Scan" click (same "frontend mints the id, backend only ever echoes
    /// it back" convention the old auto-check's `request_id` already
    /// established) - see commands::price_checker_scanner's own module doc
    /// comment for the full design. Unlike the single-slot cancel flags
    /// above, this is a MAP: the old hidden auto-check could only ever have
    /// one attempt in flight (a single background thread, a single slot),
    /// but a visible window is something marko looks at and interacts with
    /// directly, so nothing stops him opening StubHub AND Vivid Seats side
    /// by side - each gets its own independent entry here, and one
    /// marketplace's window misbehaving can never affect another's (marko's
    /// own explicit spec requirement).
    pub price_scanner_sessions: Mutex<HashMap<u64, ScannerSession>>,
}

/// One open Visible Scanner window's live state (2.1.9). Lives here, next to
/// `AppState` itself, rather than in `commands::price_checker_scanner` - the
/// same reasoning `AppState` itself already follows: this is shared mutable
/// app state a command module reaches INTO, not something private to one
/// command function. Never persisted to SQLite - see migrations/
/// 018_price_checker_scanner.sql's own doc comment for why the only thing
/// that ever reaches the database is the final, marko-reviewed
/// `price_checks` row, through the ordinary `save_price_check` command.
#[derive(Debug)]
pub struct ScannerSession {
    /// Tauri window label for `AppHandle::get_webview_window` - the actual
    /// `WebviewWindow` handle itself is never stored here; every command
    /// that needs it looks it up fresh by label, matching how this app
    /// already looks up its own main window (see lib.rs's single-instance
    /// plugin callback, `app.get_webview_window("main")`).
    pub window_label: String,
    pub event_id: i64,
    pub marketplace_id: i64,
    /// Flips to interrupt an in-flight `scan_visible_prices` eval - same
    /// `AtomicBool`-checked-during-a-bounded-wait pattern every other
    /// cancellable operation in this codebase already uses (see
    /// google_oauth::accept_one_redirect). Per-session, not a single shared
    /// slot - cancelling one marketplace's scan must never touch another's.
    pub cancel_flag: Arc<AtomicBool>,
    /// "ready" | "scanning" | "success" | "partial" | "unable_to_read" |
    /// "blocked" | "error" - see commands::price_checker_scanner's own
    /// `derive_session_status` for exactly how this is computed after each
    /// scan (reflects the ACCUMULATED session, not just the latest scan's
    /// own delta - see that function's own doc comment).
    pub status: String,
    /// Deduplicated across every scan so far this session - see
    /// commands::price_checker_scanner's own `merge_scan_into_session`.
    pub listings: Vec<crate::models::NormalizedListing>,
    /// The fingerprint of every listing already in `listings` above - kept
    /// alongside it (not recomputed from it) so a repeat scan's dedup check
    /// is a single HashSet lookup per candidate, not an O(n) rescan.
    pub fingerprints: HashSet<String>,
    pub scan_count: u32,
    pub last_scan_at: Option<String>,
    /// 2.9.0: the marketplace URL this session was opened on - already a
    /// parameter of `open_price_scanner`, just never kept before. Needed so
    /// a CSV export can name the page each listing was read from without the
    /// frontend having to pass it back down.
    pub url: String,
}

const MIGRATIONS: &[(&str, &str)] = &[
    (
        "001_initial_schema",
        include_str!("../migrations/001_initial_schema.sql"),
    ),
    (
        "002_refunds",
        include_str!("../migrations/002_refunds.sql"),
    ),
    (
        "003_sale_batch_id",
        include_str!("../migrations/003_sale_batch_id.sql"),
    ),
    (
        "004_sales_active_unique",
        include_str!("../migrations/004_sales_active_unique.sql"),
    ),
    (
        "005_pulls",
        include_str!("../migrations/005_pulls.sql"),
    ),
    (
        "006_pulls_seat_fields",
        include_str!("../migrations/006_pulls_seat_fields.sql"),
    ),
    (
        "007_payments",
        include_str!("../migrations/007_payments.sql"),
    ),
    (
        "008_sheet_sync",
        include_str!("../migrations/008_sheet_sync.sql"),
    ),
    (
        "009_orders_external_reference",
        include_str!("../migrations/009_orders_external_reference.sql"),
    ),
    (
        "010_ticket_resale_delivery_status",
        include_str!("../migrations/010_ticket_resale_delivery_status.sql"),
    ),
    (
        "011_pulls_received",
        include_str!("../migrations/011_pulls_received.sql"),
    ),
    (
        "012_event_categories",
        include_str!("../migrations/012_event_categories.sql"),
    ),
    (
        "013_notifications",
        include_str!("../migrations/013_notifications.sql"),
    ),
    (
        "014_price_checker",
        include_str!("../migrations/014_price_checker.sql"),
    ),
    (
        "015_finance",
        include_str!("../migrations/015_finance.sql"),
    ),
    (
        "016_finance_v2",
        include_str!("../migrations/016_finance_v2.sql"),
    ),
    (
        "017_price_checker_viagogo",
        include_str!("../migrations/017_price_checker_viagogo.sql"),
    ),
    (
        "018_price_checker_scanner",
        include_str!("../migrations/018_price_checker_scanner.sql"),
    ),
    (
        "019_price_checker_market_analysis",
        include_str!("../migrations/019_price_checker_market_analysis.sql"),
    ),
    (
        "020_remove_stubhub",
        include_str!("../migrations/020_remove_stubhub.sql"),
    ),
    (
        "021_finance_entry_order_link",
        include_str!("../migrations/021_finance_entry_order_link.sql"),
    ),
    (
        "022_ticket_listings",
        include_str!("../migrations/022_ticket_listings.sql"),
    ),
    (
        "023_add_seatriks_marketplace",
        include_str!("../migrations/023_add_seatriks_marketplace.sql"),
    ),
    (
        "024_ticket_tier",
        include_str!("../migrations/024_ticket_tier.sql"),
    ),
    (
        "025_deactivate_seatriks_price_checker",
        include_str!("../migrations/025_deactivate_seatriks_price_checker.sql"),
    ),
    (
        "026_price_checker_market_monitor",
        include_str!("../migrations/026_price_checker_market_monitor.sql"),
    ),
    (
        "027_row_uids",
        include_str!("../migrations/027_row_uids.sql"),
    ),
    (
        "028_tombstones",
        include_str!("../migrations/028_tombstones.sql"),
    ),
    (
        "029_event_codes",
        include_str!("../migrations/029_event_codes.sql"),
    ),
    (
        "030_pull_paid",
        include_str!("../migrations/030_pull_paid.sql"),
    ),
    (
        "031_notes",
        include_str!("../migrations/031_notes.sql"),
    ),
    (
        "032_workspace",
        include_str!("../migrations/032_workspace.sql"),
    ),
    (
        "033_sheet_alerts",
        include_str!("../migrations/033_sheet_alerts.sql"),
    ),
    (
        "034_sheet_format",
        include_str!("../migrations/034_sheet_format.sql"),
    ),
    (
        "035_sheet_merge",
        include_str!("../migrations/035_sheet_merge.sql"),
    ),
    (
        "036_notepad",
        include_str!("../migrations/036_notepad.sql"),
    ),
    (
        "037_ticket_restrictions",
        include_str!("../migrations/037_ticket_restrictions.sql"),
    ),
    (
        "038_note_page_links",
        include_str!("../migrations/038_note_page_links.sql"),
    ),
    (
        "039_normalise_currency_codes",
        include_str!("../migrations/039_normalise_currency_codes.sql"),
    ),
    // 2.100.0: Mail Intelligence (phase 1). New tables only - nothing
    // existing is altered, so this migration cannot change a single
    // order, sale, ticket or finance row. See the file's own header for
    // why these three tables are deliberately NOT in `MERGE_TABLES`.
    (
        "040_mail_intelligence",
        include_str!("../migrations/040_mail_intelligence.sql"),
    ),
    // 2.104.0: the mail section becomes a real inbox - two columns on
    // mail_messages, nothing else touched.
    (
        "041_mail_inbox",
        include_str!("../migrations/041_mail_inbox.sql"),
    ),
    // 2.105.0: starred mail, Gmail's own folders, OTP codes, full sender.
    (
        "042_mail_gmail_parity",
        include_str!("../migrations/042_mail_gmail_parity.sql"),
    ),
    // 2.106.0: what a message turned into, so it can never turn into it
    // twice.
    (
        "043_mail_automation",
        include_str!("../migrations/043_mail_automation.sql"),
    ),
    // 2.109.0: the fetch queue, so mail arrives continuously and a long
    // first sync survives the app being closed.
    (
        "044_mail_fetch_queue",
        include_str!("../migrations/044_mail_fetch_queue.sql"),
    ),
    // 2.109.0: marko's own mail rules, and a sender list he can edit
    // instead of one hard-coded in the binary.
    (
        "045_mail_rules_and_senders",
        include_str!("../migrations/045_mail_rules_and_senders.sql"),
    ),
    (
        "046_live_sync",
        include_str!("../migrations/046_live_sync.sql"),
    ),
    // 2.116.0: a picture for every event - what was chosen by hand
    // (travels) and what the picture services answered (stays here).
    (
        "047_event_artwork",
        include_str!("../migrations/047_event_artwork.sql"),
    ),
    // 2.116.1: the event pictures removed again, with what they had stored.
    // 047 stays above: a file that already has it must keep finding it here.
    (
        "048_remove_event_artwork",
        include_str!("../migrations/048_remove_event_artwork.sql"),
    ),
    // 2.118.0: a pull's own notes, given and received, beside `more_info`.
    ("049_pull_notes", include_str!("../migrations/049_pull_notes.sql")),
];

/// Resolves the per-user, per-installation database file path.
/// On Windows this lives under `%APPDATA%\com.tiqrmanager.app\` (never inside
/// the Program Files install folder), on Linux under `~/.local/share/...`.
pub fn resolve_db_path(app: &tauri::AppHandle) -> anyhow::Result<PathBuf> {
    let dir = app.path().app_data_dir()?;
    crate::files::create_dir_all(&dir)?;
    Ok(dir.join("tiqr-manager.sqlite3"))
}

/// 2.0.72: the one thing standing between a corrupted/unexpected Firebase
/// uid value and a path-traversal-shaped filename. Rejects (never silently
/// strips-and-continues) anything outside a plain alphanumeric/underscore/
/// hyphen allowlist, plus empty input and anything implausibly long (real
/// Firebase uids are short, fixed-length, URL-safe strings - 128 is a very
/// generous ceiling, not a measured limit).
pub fn sanitize_uid_for_filename(uid: &str) -> anyhow::Result<String> {
    if uid.is_empty() {
        anyhow::bail!("uid must not be empty");
    }
    if uid.len() > 128 {
        anyhow::bail!("uid is implausibly long ({} chars)", uid.len());
    }
    if !uid.chars().all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-') {
        anyhow::bail!("uid contains characters outside [A-Za-z0-9_-]");
    }
    Ok(uid.to_string())
}

/// 2.0.72: per-account counterpart to `resolve_db_path` above - one whole
/// separate database file per signed-in Firebase account, so every existing
/// query in this codebase keeps working completely unchanged (see
/// commands::database's own module doc comment for the full reasoning).
/// Deliberately NESTED (`users/<uid>/tiqr-manager.sqlite3`, not a flat
/// `users/<uid>.sqlite3`) so that `db_path.parent()` - already used by
/// restore_database to derive its `safety-backups` sibling directory -
/// naturally lands inside that one account's own folder, with zero
/// special-casing needed there.
pub fn resolve_user_db_path(app: &tauri::AppHandle, uid: &str) -> anyhow::Result<PathBuf> {
    let safe_uid = sanitize_uid_for_filename(uid)?;
    let dir = app.path().app_data_dir()?.join("users").join(safe_uid);
    crate::files::create_dir_all(&dir)?;
    Ok(dir.join("tiqr-manager.sqlite3"))
}

/// 2.14.0: set by SQLite's own update hook the moment anything in this
/// database changes, and cleared by a successful cloud sync. This is what
/// lets automatic sync know whether THIS machine has work the other one has
/// not seen - the question that decides, without guessing, whether pulling
/// the remote copy down would destroy anything.
///
/// A timestamp scan cannot answer it: 17 of the 29 tables have no
/// `updated_at` at all (transfers, and every lookup list), and even where the
/// column exists a plain DELETE leaves no trace behind. The hook sees all
/// three operations on every table.
///
/// In-memory on purpose - **a hook must never write to the database it is
/// watching** (SQLite forbids it, and it would recurse). `cloud_sync`
/// persists the flag from outside the hook so it survives a restart; see
/// `local_dirty` there for how the two are combined.
pub static LOCAL_DIRTY: AtomicBool = AtomicBool::new(false);

/// Tables whose writes must NOT count as "marko changed something". These are
/// the app's own bookkeeping - if they counted, a sync would dirty the
/// database by recording that it had just synced, and auto-push would never
/// stop pushing.
fn is_bookkeeping_table(table: &str) -> bool {
    matches!(
        table,
        "app_settings"
            | "counters"
            | "notification_log"
            | "sheet_sync_links"
            | "schema_migrations"
            // 2.112.0: live sync's own bookkeeping (migration 046). Sending a
            // change must not itself look like a change to send.
            | "sync_control"
            | "sync_outbox"
            | "sync_row_meta"
            | "sync_uid_alias"
            | "sync_pending"
    )
}

/// What the update hook counts as "marko changed something".
///
/// 2.110.0: nothing in the `mail` schema does. That file never travels to
/// the other machine (mail_store.rs), and a message arriving every second
/// during a long first sync would otherwise keep the cloud copy permanently
/// "changed" and push the whole main file over and over.
fn counts_as_user_change(db: &str, table: &str) -> bool {
    db != "mail" && !is_bookkeeping_table(table)
}

/// 2.115.0: `tiqr_fold(text)` - `mail_facts::fold_words` in SQL: lower case,
/// accents folded, words only. A subject mute compares with it (mail.rs,
/// `muted_sql`). Deterministic, so SQLite may reuse a result in a statement.
/// On every connection the mail is queried on: `open_connection` and
/// `test_conn`.
pub(crate) fn register_functions(conn: &Connection) -> rusqlite::Result<()> {
    use rusqlite::functions::FunctionFlags;
    conn.create_scalar_function(
        "tiqr_fold",
        1,
        FunctionFlags::SQLITE_UTF8 | FunctionFlags::SQLITE_DETERMINISTIC,
        |ctx| {
            let text: Option<String> = ctx.get(0)?;
            Ok(text.map(|s| crate::commands::mail_facts::fold_words(&s)))
        },
    )
}

pub fn open_connection(path: &std::path::Path) -> rusqlite::Result<Connection> {
    let mut conn = Connection::open(path)?;
    register_functions(&conn)?;
    // journal_mode returns a row with the resulting mode, so query_row it explicitly.
    let _mode: String = conn.query_row("PRAGMA journal_mode=WAL", [], |r| r.get(0))?;
    conn.execute_batch(
        "PRAGMA foreign_keys = ON;
         PRAGMA synchronous = NORMAL;
         PRAGMA busy_timeout = 5000;",
    )?;
    // The hook fires inside the writing statement, so it does the least
    // possible work: one atomic store, no allocation, no I/O, no SQL. (A hook
    // must never write to the database it is watching.)
    //
    // 2.118.0: rusqlite 0.41's `update_hook` takes `&mut self` and returns
    // `Result<()>` (0.32.1's returned `()`), hence the `mut` above and the `?`.
    conn.update_hook(Some(|_action: rusqlite::hooks::Action, db: &str, table: &str, _rowid: i64| {
        if counts_as_user_change(db, table) {
            LOCAL_DIRTY.store(true, std::sync::atomic::Ordering::Relaxed);
        }
    }))?;
    Ok(conn)
}

/// 2.110.0: THE connection the app works on - the main file with its mail
/// file attached. Only the live database gets one: a backup being checked or
/// a copy downloaded from the other machine is opened with `open_connection`
/// and never sees the mail (mail_store.rs).
pub fn open_live_connection(path: &std::path::Path) -> rusqlite::Result<Connection> {
    let conn = open_connection(path)?;
    // Mail is optional; the app starting is not. If the mail file cannot be
    // attached (locked, unwritable), the app opens without it and mail stays
    // where it was until a start where it can - `mail_store::ensure` moves
    // it then. Mail commands report an error meanwhile; nothing else is
    // affected.
    if let Err(e) = crate::mail_store::attach(&conn, &crate::mail_store::mail_db_path(path)) {
        crate::diag::log(crate::diag::Severity::Error, "mail file", &format!("could not be opened, starting without it: {e}"));
    }
    Ok(conn)
}

/// Very small forward-only migration runner. Each migration is applied at
/// most once, tracked in `schema_migrations`. Future features (invoices,
/// payments, fx rates, ...) just add a new `002_xxx.sql` file + array entry.
pub fn run_migrations(conn: &Connection) -> rusqlite::Result<()> {
    apply_migrations(conn, MIGRATIONS)?;
    // 2.112.0: live sync's change capture - one set of triggers per table
    // that travels, built from cloud_merge's MERGE_TABLES (live_sync.rs).
    crate::commands::live_sync::install_triggers(conn)?;
    // 2.110.0: the mail cache's own schema, and the one-time move of the
    // cache out of this file. A no-op unless the mail file is attached.
    crate::mail_store::ensure(conn)?;
    Ok(())
}

/// The numbered files themselves, each at most once. Split out of
/// `run_migrations` in 2.116.0 so a test can hand it a migration that fails
/// half way and see that nothing of it stays behind.
fn apply_migrations(conn: &Connection, migrations: &[(&str, &str)]) -> rusqlite::Result<()> {
    conn.execute_batch(
        "CREATE TABLE IF NOT EXISTS schema_migrations (
            version TEXT PRIMARY KEY,
            applied_at TEXT NOT NULL
         );",
    )?;
    for (version, sql) in migrations {
        let already: bool = conn.query_row(
            "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = ?1)",
            [version],
            |r| r.get(0),
        )?;
        if already {
            continue;
        }
        // 2.116.0: a migration and the row that records it commit together.
        // Before, a start killed between the two (or a statement failing half
        // way) left the migration partly applied with no record of it, and
        // the next start ran it again from the top - an ALTER TABLE ADD
        // COLUMN that already happened fails the second time, and the app
        // could not open its database. The old migrations that hold their own
        // BEGIN/COMMIT (004, 017, 020, 027-030) run exactly as they always
        // did: SQLite has no nested BEGIN, and they are atomic already.
        let own_transaction = sql.contains("BEGIN TRANSACTION");
        if !own_transaction {
            conn.execute_batch("BEGIN IMMEDIATE")?;
        }
        let applied = conn.execute_batch(sql).and_then(|_| {
            conn.execute(
                "INSERT INTO schema_migrations(version, applied_at) VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
                [version],
            )
        });
        match applied {
            Ok(_) if !own_transaction => conn.execute_batch("COMMIT")?,
            Ok(_) => {}
            Err(e) => {
                if !own_transaction {
                    let _ = conn.execute_batch("ROLLBACK");
                }
                return Err(e);
            }
        }
        // 2.30.0: the one-time rewrite of existing codes to the event-derived
        // form runs HERE, immediately after its own migration added
        // `legacy_code` - not as a separate startup step. Tying it to the
        // migration is what makes it run exactly once per database, on the
        // same all-or-nothing path every other schema change uses, and it can
        // never run before the column it writes into exists.
        //
        // Both machines run it against their own copy. Because the numbering
        // is by `id` within each prefix, identical data produces identical
        // codes - so as long as the two are in sync when they update, they
        // agree. If they are not, the merge resolves by `uid` exactly as it
        // does for any other divergence.
        if *version == "029_event_codes" {
            crate::codes::backfill_event_codes(conn)?;
        }
    }
    Ok(())
}

/// In-memory, fully-migrated connection for unit tests. Foreign keys are
/// enabled (in-memory DBs default them off, same as any SQLite connection)
/// so delete-safety / cascade behaviour is exercised exactly like production.
#[cfg(test)]
pub fn test_conn() -> Connection {
    let conn = Connection::open_in_memory().expect("open in-memory db");
    register_functions(&conn).expect("register SQL functions");
    conn.execute_batch("PRAGMA foreign_keys = ON;")
        .expect("enable foreign keys");
    // 2.110.0: the same two-file layout the app runs on.
    crate::mail_store::attach_in_memory(&conn).expect("attach in-memory mail file");
    run_migrations(&conn).expect("run migrations");
    conn
}

#[cfg(test)]
mod change_hook_tests {
    use super::counts_as_user_change;

    #[test]
    fn mail_arriving_is_never_a_change_to_push() {
        assert!(!counts_as_user_change("mail", "mail_messages"));
        assert!(!counts_as_user_change("mail", "mail_fetch_queue"));
    }

    #[test]
    fn his_own_records_and_mail_rules_still_are() {
        assert!(counts_as_user_change("main", "orders"));
        assert!(counts_as_user_change("main", "mail_rules"));
        assert!(!counts_as_user_change("main", "app_settings"));
    }
}

#[cfg(test)]
mod sanitize_uid_tests {
    use super::sanitize_uid_for_filename;

    #[test]
    fn a_normal_firebase_shaped_uid_passes_through_unchanged() {
        assert_eq!(sanitize_uid_for_filename("abc123XYZ_-9").unwrap(), "abc123XYZ_-9");
    }

    #[test]
    fn the_same_input_always_gives_the_same_output() {
        let a = sanitize_uid_for_filename("Sameuid123").unwrap();
        let b = sanitize_uid_for_filename("Sameuid123").unwrap();
        assert_eq!(a, b);
    }

    #[test]
    fn two_different_uids_give_two_different_outputs() {
        let a = sanitize_uid_for_filename("userAAA").unwrap();
        let b = sanitize_uid_for_filename("userBBB").unwrap();
        assert_ne!(a, b);
    }

    #[test]
    fn a_uid_containing_path_traversal_characters_is_rejected_not_mangled() {
        assert!(sanitize_uid_for_filename("../../etc/passwd").is_err());
        assert!(sanitize_uid_for_filename("a/b").is_err());
        assert!(sanitize_uid_for_filename("a.b").is_err());
    }

    #[test]
    fn an_empty_uid_is_rejected() {
        assert!(sanitize_uid_for_filename("").is_err());
    }

    #[test]
    fn an_implausibly_long_uid_is_rejected() {
        let too_long = "a".repeat(129);
        assert!(sanitize_uid_for_filename(&too_long).is_err());
    }
}

/// Regression tests for a real bug an independent review of 2.1.6 found:
/// `run_migrations` applies each migration file via a plain `execute_batch`
/// with no transaction of its own (see that function's own doc comment) -
/// so a migration that fails partway leaves its earlier statements
/// committed and itself unrecorded in `schema_migrations`, meaning every
/// later launch retries the SAME sql against an already-half-applied
/// schema. Migration 017 (Viagogo added, StubHub retired) is now wrapped in
/// its own explicit transaction specifically because of this - see that
/// file's own doc comment for the full story - these tests prove the
/// actual scenario that motivated it stays fixed.
#[cfg(test)]
mod migration_017_safety_tests {
    use super::*;

    fn migrated_through_016() -> Connection {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        conn.execute_batch(
            "CREATE TABLE schema_migrations (version TEXT PRIMARY KEY, applied_at TEXT NOT NULL);",
        )
        .unwrap();
        for (version, sql) in &MIGRATIONS[..16] {
            conn.execute_batch(sql).unwrap();
            conn.execute(
                "INSERT INTO schema_migrations(version, applied_at) VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
                [version],
            )
            .unwrap();
        }
        conn
    }

    #[test]
    fn migration_017_succeeds_even_if_a_viagogo_marketplace_already_exists() {
        // Simulates the exact scenario the review found: something (in
        // practice, only create_marketplace could do this - no UI calls it
        // today, but it IS a real, registered command) creates a 'Viagogo'
        // marketplace row before migration 017 ever gets a chance to run.
        let conn = migrated_through_016();
        conn.execute("INSERT INTO marketplaces(name) VALUES ('Viagogo')", []).unwrap();

        // Must not error, and must not leave migration 017 half-applied -
        // this calls the REAL run_migrations, not a hand-replayed 017.
        run_migrations(&conn).expect("migration 017 must tolerate a pre-existing Viagogo row, not brick the app");

        let viagogo_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM marketplaces WHERE name = 'Viagogo'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(viagogo_count, 1, "must never end up with two Viagogo rows");

        let applied: bool = conn
            .query_row(
                "SELECT EXISTS(SELECT 1 FROM schema_migrations WHERE version = '017_price_checker_viagogo')",
                [],
                |r| r.get(0),
            )
            .unwrap();
        assert!(applied, "017 must be recorded as applied, not silently skipped or left pending forever");

        // The rest of the chain must still have run too - a partial,
        // silently-rolled-back-except-for-the-conflicting-statement outcome
        // would be just as bad as a hard failure. 2.2.0: StubHub is now
        // fully DELETED by migrations/020_remove_stubhub.sql (marko's own
        // explicit follow-up request, confirmed via AskUserQuestion) rather
        // than just retired by 017 - see that migration's own doc comment.
        // run_migrations always runs the whole chain, so asserting it's
        // gone here still proves the chain ran to completion past 017,
        // which is this test's real point.
        let stubhub_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM marketplaces WHERE name = 'StubHub'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(stubhub_count, 0, "StubHub must be fully gone once the whole migration chain (through 020) has run");
    }

    #[test]
    fn migration_017_still_works_normally_with_no_pre_existing_viagogo_row() {
        // The ordinary case (every real install today) - OR IGNORE/the
        // transaction wrapper must change nothing about it.
        let conn = migrated_through_016();

        run_migrations(&conn).unwrap();

        let viagogo: (String, bool) = conn
            .query_row("SELECT name, active FROM marketplaces WHERE name = 'Viagogo'", [], |r| Ok((r.get(0)?, r.get(1)?)))
            .unwrap();
        assert_eq!(viagogo, ("Viagogo".to_string(), true));
        // 2.2.0: StubHub is fully DELETED by migrations/020_remove_
        // stubhub.sql by the time the whole chain has run, not just
        // retired by 017 anymore - see that migration's own doc comment.
        let stubhub_count: i64 =
            conn.query_row("SELECT COUNT(*) FROM marketplaces WHERE name = 'StubHub'", [], |r| r.get(0)).unwrap();
        assert_eq!(stubhub_count, 0);
    }
}

/// Performance sanity check (section 10 of the stability pass): seeds a
/// realistic-shape, disk-backed (WAL mode, same pragmas as production)
/// database at 10k/50k/100k tickets and times the exact query shapes the
/// Dashboard, Tickets, Sales and Orders screens run, plus checks the
/// filtered queries hit an index instead of a full table scan.
///
/// Ignored by default (`cargo test` stays fast) - run explicitly with:
///   cargo test --release -- --ignored --nocapture perf_smoke
#[cfg(test)]
mod perf_smoke {
    use super::*;
    use web_time::Instant;

    struct TempDb {
        path: std::path::PathBuf,
    }
    impl TempDb {
        fn new(tag: &str) -> Self {
            let pid = std::process::id();
            let path = std::env::temp_dir().join(format!("tiqr_perf_{tag}_{pid}.sqlite3"));
            let _ = std::fs::remove_file(&path);
            TempDb { path }
        }
    }
    impl Drop for TempDb {
        fn drop(&mut self) {
            let _ = std::fs::remove_file(&self.path);
            let _ = std::fs::remove_file(self.path.with_extension("sqlite3-wal"));
            let _ = std::fs::remove_file(self.path.with_extension("sqlite3-shm"));
        }
    }

    /// Seeds `n_tickets` tickets spread across ~`n_tickets/50` orders and
    /// ~`n_tickets/200` events, with ~70% of tickets sold (so the sales
    /// table is large too), matching the general shape of a real reseller
    /// database rather than one giant order.
    fn seed(conn: &mut Connection, n_tickets: i64) {
        let tx = conn.transaction().unwrap();
        let n_events = (n_tickets / 200).max(1);
        let n_orders = (n_tickets / 50).max(1);
        for i in 0..n_events {
            tx.execute(
                "INSERT INTO events (name, event_date, status) VALUES (?1, ?2, 'upcoming')",
                rusqlite::params![
                    format!("Perf Event {i}"),
                    format!("2026-{:02}-01", (i % 12) + 1)
                ],
            )
            .unwrap();
        }
        for i in 0..n_orders {
            let event_id = (i % n_events) + 1;
            tx.execute(
                "INSERT INTO orders (code, event_id, purchase_date, quantity, unit_price_cents, fees_cents, total_cost_cents, currency)
                 VALUES (?1, ?2, ?3, 1, 5000, 100, 5100, 'EUR')",
                rusqlite::params![format!("PERF-ORD-{i}"), event_id, format!("2026-{:02}-15", (i % 12) + 1)],
            )
            .unwrap();
        }
        for i in 0..n_tickets {
            let order_id = (i % n_orders) + 1;
            let event_id = (i % n_events) + 1;
            let sold = i % 10 < 7; // ~70% sold
            let status = if sold { "sold" } else { "available" };
            tx.execute(
                "INSERT INTO tickets (code, event_id, order_id, purchase_cost_cents, purchase_fees_cents, currency, status)
                 VALUES (?1, ?2, ?3, 5000, 100, 'EUR', ?4)",
                rusqlite::params![format!("PERF-TKT-{i}"), event_id, order_id, status],
            )
            .unwrap();
            if sold {
                let ticket_id = i + 1;
                tx.execute(
                    "INSERT INTO sales (code, ticket_id, sale_date, sale_price_cents, selling_fees_cents, currency, payment_status)
                     VALUES (?1, ?2, ?3, 7000, 200, 'EUR', 'paid')",
                    rusqlite::params![format!("PERF-SAL-{i}"), ticket_id, format!("2026-{:02}-20", (i % 12) + 1)],
                )
                .unwrap();
            }
        }
        tx.commit().unwrap();
    }

    fn explain_uses_index(conn: &Connection, sql: &str, params: &[&dyn rusqlite::ToSql]) -> String {
        let plan_sql = format!("EXPLAIN QUERY PLAN {sql}");
        let mut stmt = conn.prepare(&plan_sql).unwrap();
        let rows = stmt
            .query_map(params, |r| r.get::<_, String>(3))
            .unwrap();
        rows.map(|r| r.unwrap()).collect::<Vec<_>>().join(" | ")
    }

    fn run_at_scale(n_tickets: i64) {
        let db = TempDb::new(&n_tickets.to_string());
        let mut conn = open_connection(&db.path).expect("open temp db");
        run_migrations(&conn).expect("migrate");

        let t_seed = Instant::now();
        seed(&mut conn, n_tickets);
        eprintln!("[perf {n_tickets}] seed: {:?}", t_seed.elapsed());

        // ---- Dashboard: currency-mix distinct scan -----------------------
        let t = Instant::now();
        conn.query_row(
            "SELECT COUNT(*) FROM (SELECT DISTINCT currency FROM tickets)",
            [],
            |r| r.get::<_, i64>(0),
        )
        .unwrap();
        eprintln!("[perf {n_tickets}] distinct currency: {:?}", t.elapsed());

        // ---- Dashboard: inventory snapshot (filtered by currency) --------
        let t = Instant::now();
        conn.query_row(
            "SELECT COUNT(*), COALESCE(SUM(purchase_cost_cents+purchase_fees_cents+other_costs_cents),0)
             FROM tickets WHERE currency = ?1",
            ["EUR"],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
        )
        .unwrap();
        eprintln!("[perf {n_tickets}] inventory snapshot: {:?}", t.elapsed());
        let plan = explain_uses_index(
            &conn,
            "SELECT COUNT(*) FROM tickets WHERE currency = ?1",
            &[&"EUR"],
        );
        eprintln!("[perf {n_tickets}] plan(tickets by currency): {plan}");

        // ---- Dashboard: period-filtered purchase/sales aggregates --------
        let t = Instant::now();
        conn.query_row(
            "SELECT COUNT(t.id), COALESCE(SUM(t.purchase_cost_cents+t.purchase_fees_cents+t.other_costs_cents),0)
             FROM tickets t JOIN orders o ON o.id = t.order_id
             WHERE o.purchase_date BETWEEN ?1 AND ?2 AND t.currency = ?3",
            rusqlite::params!["0001-01-01", "9999-12-31", "EUR"],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
        )
        .unwrap();
        eprintln!("[perf {n_tickets}] period purchase aggregate: {:?}", t.elapsed());

        let t = Instant::now();
        conn.query_row(
            "SELECT COUNT(*), COALESCE(SUM(s.sale_price_cents),0)
             FROM sales s JOIN tickets t ON t.id = s.ticket_id
             WHERE s.sale_date BETWEEN ?1 AND ?2 AND s.currency = ?3 AND s.payment_status != 'refunded'",
            rusqlite::params!["0001-01-01", "9999-12-31", "EUR"],
            |r| Ok((r.get::<_, i64>(0)?, r.get::<_, i64>(1)?)),
        )
        .unwrap();
        eprintln!("[perf {n_tickets}] period sales aggregate: {:?}", t.elapsed());

        // ---- Tickets screen: filtered by event (should use idx_tickets_event) --
        let plan = explain_uses_index(
            &conn,
            "SELECT t.id FROM tickets t WHERE t.event_id = ?1",
            &[&1i64],
        );
        eprintln!("[perf {n_tickets}] plan(tickets by event_id): {plan}");
        assert!(
            plan.contains("USING INDEX") || plan.contains("idx_tickets_event"),
            "tickets-by-event should hit an index, got: {plan}"
        );

        // ---- Tickets screen: unfiltered full list (worst case, no filters) --
        let t = Instant::now();
        let mut stmt = conn
            .prepare(
                "SELECT t.id, t.code, t.event_id, e.name, t.order_id, o.code,
                    t.section, t.row_label, t.seat, t.ticket_type,
                    t.purchase_cost_cents, t.purchase_fees_cents, t.other_costs_cents,
                    t.listing_price_cents, t.currency, t.status, t.notes, t.is_demo,
                    t.created_at, t.updated_at, sa.sale_price_cents
                 FROM tickets t
                 JOIN events e ON e.id = t.event_id
                 JOIN orders o ON o.id = t.order_id
                 LEFT JOIN sales sa ON sa.ticket_id = t.id AND sa.payment_status != 'refunded'
                 ORDER BY t.id DESC",
            )
            .unwrap();
        let rows: Vec<i64> = stmt
            .query_map([], |r| r.get::<_, i64>(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        eprintln!(
            "[perf {n_tickets}] full unfiltered ticket list ({} rows): {:?}",
            rows.len(),
            t.elapsed()
        );

        // ---- Sales screen: unfiltered full list ---------------------------
        let t = Instant::now();
        let mut stmt = conn
            .prepare(
                "SELECT s.id, s.code, s.ticket_id, t.code, t.event_id, e.name,
                    s.platform_id, p.name, s.sale_date, s.sale_price_cents, s.selling_fees_cents,
                    s.currency, s.payment_status, s.buyer_reference, s.notes, s.is_demo, s.created_at, s.updated_at,
                    s.refunded_at, s.refund_reason,
                    (t.purchase_cost_cents + t.purchase_fees_cents + t.other_costs_cents)
                 FROM sales s
                 JOIN tickets t ON t.id = s.ticket_id
                 JOIN events e ON e.id = t.event_id
                 LEFT JOIN platforms p ON p.id = s.platform_id
                 ORDER BY s.sale_date DESC, s.id DESC",
            )
            .unwrap();
        let rows: Vec<i64> = stmt
            .query_map([], |r| r.get::<_, i64>(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        eprintln!(
            "[perf {n_tickets}] full unfiltered sales list ({} rows): {:?}",
            rows.len(),
            t.elapsed()
        );

        // ---- Tickets/Inventory screen (order-grouped list), unfiltered ---
        // Mirrors list_orders_impl's BASE_SQL: GROUP BY o.id over a LEFT JOIN
        // to every one of that order's tickets (using idx_tickets_order).
        // This is now what the Tickets page actually loads on open, so it
        // must stay fast even though it aggregates every ticket in the
        // database on an unfiltered load.
        let plan = explain_uses_index(
            &conn,
            "SELECT o.id FROM orders o LEFT JOIN tickets t ON t.order_id = o.id GROUP BY o.id",
            &[],
        );
        eprintln!("[perf {n_tickets}] plan(order-grouped tickets list): {plan}");
        let t = Instant::now();
        let mut stmt = conn
            .prepare(
                "SELECT o.id,
                    COUNT(CASE WHEN t.status='sold' THEN 1 END),
                    COUNT(CASE WHEN t.status='available' THEN 1 END),
                    COUNT(CASE WHEN t.status='listed' THEN 1 END),
                    COUNT(CASE WHEN t.status='cancelled' THEN 1 END)
                 FROM orders o
                 JOIN events e ON e.id = o.event_id
                 LEFT JOIN suppliers sup ON sup.id = o.supplier_id
                 LEFT JOIN platforms p ON p.id = o.platform_id
                 LEFT JOIN tickets t ON t.order_id = o.id
                 GROUP BY o.id
                 ORDER BY o.purchase_date DESC, o.id DESC",
            )
            .unwrap();
        let rows: Vec<i64> = stmt
            .query_map([], |r| r.get::<_, i64>(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        eprintln!(
            "[perf {n_tickets}] order-grouped tickets list ({} orders): {:?}",
            rows.len(),
            t.elapsed()
        );

        // ---- Sales screen (batch-grouped list), unfiltered ---------------
        // Mirrors list_sale_groups_impl's GROUP_BASE_SELECT: GROUP BY the
        // expression COALESCE(batch_id, 'single:'||id), so every unfiltered
        // load scans and aggregates every `sales` row - no index can speed up
        // grouping by an expression. The seed data gives this the worst case
        // for grouping overhead (every sale is its own group of one, i.e. the
        // maximum possible group count) rather than a few huge batches.
        let plan = explain_uses_index(
            &conn,
            "SELECT COUNT(*) FROM sales s GROUP BY COALESCE(s.batch_id, 'single:' || s.id)",
            &[],
        );
        eprintln!("[perf {n_tickets}] plan(batch-grouped sales list): {plan}");
        let t = Instant::now();
        let mut stmt = conn
            .prepare(
                "SELECT MIN(s.id),
                    COUNT(*),
                    COALESCE(SUM(CASE WHEN s.payment_status != 'refunded' THEN s.sale_price_cents END), 0)
                 FROM sales s
                 JOIN tickets t ON t.id = s.ticket_id
                 JOIN events e ON e.id = t.event_id
                 LEFT JOIN platforms p ON p.id = s.platform_id
                 GROUP BY COALESCE(s.batch_id, 'single:' || s.id)
                 ORDER BY MAX(s.sale_date) DESC, MIN(s.id) DESC",
            )
            .unwrap();
        let rows: Vec<i64> = stmt
            .query_map([], |r| r.get::<_, i64>(0))
            .unwrap()
            .map(|r| r.unwrap())
            .collect();
        eprintln!(
            "[perf {n_tickets}] batch-grouped sales list ({} groups): {:?}",
            rows.len(),
            t.elapsed()
        );

        eprintln!("[perf {n_tickets}] db file size: {} bytes", std::fs::metadata(&db.path).map(|m| m.len()).unwrap_or(0));
    }

    #[test]
    #[ignore]
    fn perf_10k() {
        run_at_scale(10_000);
    }

    #[test]
    #[ignore]
    fn perf_50k() {
        run_at_scale(50_000);
    }

    #[test]
    #[ignore]
    fn perf_100k() {
        run_at_scale(100_000);
    }
}

/// Regression coverage for migration 004 (BUG #1 fix: a refunded ticket
/// could never be resold, because sales.ticket_id was UNIQUE across ALL
/// rows forever, not just active ones). Unlike test_conn() (which always
/// applies every migration to a brand-new empty database, i.e. what a FRESH
/// install experiences), this simulates the scenario that actually matters
/// most for a schema-rebuild migration: an EXISTING v1.4.0 install, with
/// real data already sitting under the OLD schema, opening the app after an
/// update and having migration 004 run against that real data for the first
/// time.
#[cfg(test)]
mod migration_004_tests {
    use super::*;

    #[test]
    fn migration_004_preserves_existing_data_and_fixes_refund_resell_on_upgrade() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        conn.execute_batch("PRAGMA foreign_keys = ON;")
            .expect("enable foreign keys");

        // Apply exactly what every existing v1.4.0 install already has on
        // disk today: migrations 001-003, nothing more. This mirrors
        // run_migrations' own bookkeeping so the real run_migrations() call
        // below sees a legitimate "003 already applied" state.
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL
             );",
        )
        .unwrap();
        for (version, sql) in &MIGRATIONS[..3] {
            conn.execute_batch(sql).unwrap();
            conn.execute(
                "INSERT INTO schema_migrations(version, applied_at) VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
                [version],
            )
            .unwrap();
        }

        // Seed real-shaped pre-existing data under the OLD schema (where
        // ticket_id UNIQUE still covers every row, refunded or not).
        //
        // 2.2.7: seeded via plain SQL against exactly the migrations[..3]
        // schema above, NOT via `insert_order_with_tickets`/`OrderInput` -
        // that is the CURRENT production insert path, and its SQL now also
        // references `tickets.tier` (migration 024, twenty-one migrations
        // after this one). Calling it here would fail against this
        // deliberately-partial pre-004 schema, which has no such column yet.
        // This test is about the `sales` table rebuild (migration 004), not
        // ticket creation, so a plain INSERT is both simpler and immune to
        // whatever columns later migrations add to `tickets`.
        conn.execute("INSERT INTO events (name) VALUES ('Old Event')", [])
            .unwrap();
        let event_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO orders (code, event_id, purchase_date, quantity, unit_price_cents, currency, payment_status)
             VALUES ('ORD-000001', ?1, '2026-01-01', 3, 1000, 'EUR', 'paid')",
            [event_id],
        )
        .unwrap();
        let order_id = conn.last_insert_rowid();
        let mut tickets: Vec<i64> = Vec::new();
        for i in 0..3 {
            conn.execute(
                "INSERT INTO tickets (code, event_id, order_id, purchase_cost_cents, currency, status)
                 VALUES (?1, ?2, ?3, 1000, 'EUR', 'available')",
                rusqlite::params![format!("TKT-{:06}", i + 1), event_id, order_id],
            )
            .unwrap();
            tickets.push(conn.last_insert_rowid());
        }

        // Ticket 0: sold, still active.
        conn.execute(
            "INSERT INTO sales (code, ticket_id, sale_date, sale_price_cents, payment_status)
             VALUES ('SAL-000001', ?1, '2026-02-01', 2000, 'paid')",
            [tickets[0]],
        )
        .unwrap();
        conn.execute("UPDATE tickets SET status='sold' WHERE id=?1", [tickets[0]])
            .unwrap();
        // Ticket 1: sold, then refunded - exactly the row that used to make
        // this ticket permanently unsellable under the old schema.
        conn.execute(
            "INSERT INTO sales (code, ticket_id, sale_date, sale_price_cents, payment_status, refunded_at, refund_reason)
             VALUES ('SAL-000002', ?1, '2026-02-02', 1500, 'refunded', '2026-02-03T00:00:00.000Z', 'buyer cancelled')",
            [tickets[1]],
        )
        .unwrap();
        conn.execute("UPDATE tickets SET status='available' WHERE id=?1", [tickets[1]])
            .unwrap();
        // Ticket 2: never sold.

        let snapshot_before: Vec<(i64, i64, i64, String, Option<String>, Option<String>)> = {
            let mut stmt = conn
                .prepare("SELECT id, ticket_id, sale_price_cents, payment_status, refunded_at, refund_reason FROM sales ORDER BY id")
                .unwrap();
            stmt.query_map([], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
            })
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap()
        };
        assert_eq!(snapshot_before.len(), 2);

        // This is the real upgrade moment: an existing user opens the app
        // after updating. run_migrations sees 001-003 already recorded, so
        // it applies ONLY 004 - exactly like a real upgrade would.
        run_migrations(&conn).expect("migration 004 must apply cleanly on top of real pre-existing data");

        // Nothing lost, nothing changed, nothing duplicated by the rebuild.
        let snapshot_after: Vec<(i64, i64, i64, String, Option<String>, Option<String>)> = {
            let mut stmt = conn
                .prepare("SELECT id, ticket_id, sale_price_cents, payment_status, refunded_at, refund_reason FROM sales ORDER BY id")
                .unwrap();
            stmt.query_map([], |r| {
                Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?, r.get(5)?))
            })
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap()
        };
        assert_eq!(
            snapshot_before, snapshot_after,
            "every pre-existing sale row must survive the table rebuild byte-for-byte"
        );

        // 2.87.0: `code` is deliberately out of that comparison. The comment
        // above about applying "ONLY 004" stopped being true as migrations
        // accumulated - run_migrations now carries this file all the way to
        // 039, and 029 hands every row to `codes::backfill_event_codes`,
        // which rewrites codes to the event-derived form (2.30.0). This
        // fixture's event is "Old Event", so SAL-000001 becomes OLD-001.
        // That is the documented contract, not data loss: the old code moves
        // into `legacy_code`, which is what keeps an already-synced Google
        // Sheet matching its rows. So assert exactly that instead of a
        // byte-for-byte claim about `code` the chain now makes false by
        // design. How the new code is spelled is the prefix rule's business,
        // not this test's.
        let codes_after: Vec<(String, Option<String>)> = {
            let mut stmt = conn
                .prepare("SELECT code, legacy_code FROM sales ORDER BY id")
                .unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?)))
                .unwrap()
                .collect::<Result<Vec<_>, _>>()
                .unwrap()
        };
        assert_eq!(codes_after.len(), 2);
        assert_eq!(
            codes_after[0].1.as_deref(),
            Some("SAL-000001"),
            "the rewrite must preserve the pre-existing code in legacy_code, never discard it"
        );
        assert_eq!(codes_after[1].1.as_deref(), Some("SAL-000002"));
        assert_ne!(
            codes_after[0].0.as_str(),
            "SAL-000001",
            "the live code must have been rewritten by 029, not left alone"
        );
        assert_ne!(codes_after[1].0.as_str(), "SAL-000002");

        // Referential integrity must be clean after the rebuild.
        let violations: Vec<String> = {
            let mut stmt = conn.prepare("PRAGMA foreign_key_check").unwrap();
            stmt.query_map([], |r| r.get::<_, String>(0))
                .unwrap()
                .collect::<Result<Vec<_>, _>>()
                .unwrap()
        };
        assert!(
            violations.is_empty(),
            "foreign_key_check must be clean after the rebuild, found: {violations:?}"
        );

        // The actual bug fix: ticket 1 (refunded) can now be sold again.
        conn.execute(
            "INSERT INTO sales (code, ticket_id, sale_date, sale_price_cents, payment_status)
             VALUES ('SAL-000003', ?1, '2026-03-01', 1800, 'pending')",
            [tickets[1]],
        )
        .expect("a previously-refunded ticket must be sellable again after migration 004");

        // AUTOINCREMENT/id continuity: the new row's id must be strictly
        // greater than every pre-existing id - never reused, never collided
        // - even though the table itself was dropped and recreated.
        let new_id: i64 = conn
            .query_row("SELECT id FROM sales WHERE code='SAL-000003'", [], |r| r.get(0))
            .unwrap();
        let max_old_id = snapshot_before.iter().map(|r| r.0).max().unwrap();
        assert!(
            new_id > max_old_id,
            "id sequence must continue past pre-existing ids, not collide: new_id={new_id}, max_old_id={max_old_id}"
        );

        // History fully intact: the refunded row AND the new active sale
        // both exist side by side for this one ticket.
        let ticket1_sales: i64 = conn
            .query_row("SELECT COUNT(*) FROM sales WHERE ticket_id=?1", [tickets[1]], |r| r.get(0))
            .unwrap();
        assert_eq!(
            ticket1_sales, 2,
            "refund history plus the new sale must both be visible - nothing overwritten"
        );

        // Still impossible to have two ACTIVE sales of the same ticket at once.
        let dup = conn.execute(
            "INSERT INTO sales (code, ticket_id, sale_date, sale_price_cents, payment_status)
             VALUES ('SAL-000004', ?1, '2026-03-02', 999, 'pending')",
            [tickets[1]],
        );
        assert!(
            dup.is_err(),
            "a ticket must never have two simultaneously active sales, even after the rebuild"
        );
    }
}

/// Regression coverage for migration 007 (the `payments` table). The 2.0.0
/// Payments Ledger feature that used to read/write this table was reverted
/// in 2.0.1 (marko tried it and decided against it) - but the migration
/// itself, and any real `payments` rows an already-installed 2.0.0 build may
/// have written, must never be touched: migrations are forward-only (see
/// this file's module doc comment), and this table can hold real user data
/// on an upgrade from 2.0.0. This test mirrors migration_004_tests' own
/// approach (simulate a real EXISTING install - here, v1.9.10, migrations
/// 001-006 already applied, with real sales/orders data sitting under the
/// old schema - opening the app after an update) but only proves the
/// migration itself is still safe and the table it creates is usable via
/// plain SQL - it no longer exercises payments.rs (removed in 2.0.1, since
/// nothing in the app calls into it any more).
#[cfg(test)]
mod migration_007_tests {
    use super::*;

    #[test]
    fn migration_007_preserves_existing_data_and_creates_a_usable_empty_ledger_on_upgrade() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        conn.execute_batch("PRAGMA foreign_keys = ON;")
            .expect("enable foreign keys");

        // Apply exactly what every existing v1.9.10 install already has on
        // disk today: migrations 001-006, nothing more.
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL
             );",
        )
        .unwrap();
        for (version, sql) in &MIGRATIONS[..6] {
            conn.execute_batch(sql).unwrap();
            conn.execute(
                "INSERT INTO schema_migrations(version, applied_at) VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
                [version],
            )
            .unwrap();
        }

        // Seed real pre-existing data under the pre-payments-ledger schema:
        // an order and a sale, exactly as any real installation would have
        // right up until the moment it upgrades.
        //
        // 2.2.7: seeded via plain SQL against exactly the migrations[..6]
        // schema above, NOT via `insert_order_with_tickets`/`OrderInput` -
        // see migration_004_tests' own seeding above for why (its SQL now
        // also references `tickets.tier`, migration 024, eighteen
        // migrations after this one).
        conn.execute("INSERT INTO events (name) VALUES ('Old Event')", [])
            .unwrap();
        let event_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO orders (code, event_id, purchase_date, quantity, unit_price_cents, currency, payment_status)
             VALUES ('ORD-000001', ?1, '2026-01-01', 1, 1000, 'EUR', 'paid')",
            [event_id],
        )
        .unwrap();
        let order_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO tickets (code, event_id, order_id, purchase_cost_cents, currency, status)
             VALUES ('TKT-000001', ?1, ?2, 1000, 'EUR', 'available')",
            rusqlite::params![event_id, order_id],
        )
        .unwrap();
        let ticket_id: i64 = conn
            .query_row("SELECT id FROM tickets WHERE order_id=?1", [order_id], |r| r.get(0))
            .unwrap();
        conn.execute(
            "INSERT INTO sales (code, ticket_id, sale_date, sale_price_cents, payment_status)
             VALUES ('SAL-000001', ?1, '2026-02-01', 2000, 'paid')",
            [ticket_id],
        )
        .unwrap();
        let sale_id: i64 = conn.query_row("SELECT id FROM sales WHERE code='SAL-000001'", [], |r| r.get(0)).unwrap();

        let orders_before: Vec<(i64, String)> = {
            let mut stmt = conn.prepare("SELECT id, payment_status FROM orders ORDER BY id").unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().collect::<Result<Vec<_>, _>>().unwrap()
        };
        let sales_before: Vec<(i64, i64, String)> = {
            let mut stmt = conn.prepare("SELECT id, sale_price_cents, payment_status FROM sales ORDER BY id").unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap().collect::<Result<Vec<_>, _>>().unwrap()
        };

        // The real upgrade moment: run_migrations sees 001-006 already
        // recorded, so it applies ONLY 007 - exactly like a real upgrade.
        run_migrations(&conn).expect("migration 007 must apply cleanly on top of real pre-existing data");

        // Nothing about existing orders/sales changed at all - 007 is pure
        // addition, it touches neither table.
        let orders_after: Vec<(i64, String)> = {
            let mut stmt = conn.prepare("SELECT id, payment_status FROM orders ORDER BY id").unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().collect::<Result<Vec<_>, _>>().unwrap()
        };
        let sales_after: Vec<(i64, i64, String)> = {
            let mut stmt = conn.prepare("SELECT id, sale_price_cents, payment_status FROM sales ORDER BY id").unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).unwrap().collect::<Result<Vec<_>, _>>().unwrap()
        };
        assert_eq!(orders_before, orders_after, "every pre-existing order must survive the upgrade untouched");
        assert_eq!(sales_before, sales_after, "every pre-existing sale must survive the upgrade untouched");

        // 2.87.0: `code` is out of both comparisons above. 007 itself really
        // does touch neither table - but run_migrations no longer stops at
        // 007, it carries this file to 039, and 029's rewrite (2.30.0)
        // re-codes every row by design. See migration_004_tests for the full
        // reasoning. What must still hold is that the old code was preserved
        // rather than discarded.
        let order_codes: (String, Option<String>) = conn
            .query_row("SELECT code, legacy_code FROM orders ORDER BY id", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(
            order_codes.1.as_deref(),
            Some("ORD-000001"),
            "the rewrite must preserve the order's pre-existing code in legacy_code"
        );
        assert_ne!(
            order_codes.0.as_str(),
            "ORD-000001",
            "the order's live code must have been rewritten by 029"
        );
        let sale_codes: (String, Option<String>) = conn
            .query_row("SELECT code, legacy_code FROM sales ORDER BY id", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(
            sale_codes.1.as_deref(),
            Some("SAL-000001"),
            "the rewrite must preserve the sale's pre-existing code in legacy_code"
        );
        assert_ne!(
            sale_codes.0.as_str(),
            "SAL-000001",
            "the sale's live code must have been rewritten by 029"
        );

        // The table is immediately usable via plain SQL against this
        // pre-existing data, even though nothing in the app writes to it any
        // more after 2.0.1 - a stray already-upgraded 2.0.0 install must
        // never see the table become unusable/corrupt.
        conn.execute(
            "INSERT INTO payments (code, sale_group_key, amount_cents, currency, payment_date, method)
             VALUES ('PAY-TEST-000001', ?1, 2000, 'EUR', '2026-04-01', 'cash')",
            [format!("single:{sale_id}")],
        )
        .expect("the payments table must stay usable after upgrading, even though the app no longer writes to it");

        // Referential integrity must be clean after the upgrade.
        let violations: Vec<String> = {
            let mut stmt = conn.prepare("PRAGMA foreign_key_check").unwrap();
            stmt.query_map([], |r| r.get::<_, String>(0)).unwrap().collect::<Result<Vec<_>, _>>().unwrap()
        };
        assert!(violations.is_empty(), "foreign_key_check must be clean after the upgrade, found: {violations:?}");
    }

    #[test]
    fn migration_007_on_a_completely_fresh_database_starts_with_an_empty_ledger() {
        // The other half of "old database -> new database": a BRAND NEW
        // install (test_conn() applies every migration, including 007, to
        // an empty database) must start with zero payments - upgrading
        // must never fabricate payment history that never happened.
        let conn = test_conn();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM payments", [], |r| r.get(0)).unwrap();
        assert_eq!(count, 0);
    }
}

/// Regression coverage for migration 008 (`sheet_sync_links` - Google Sheets
/// sync, see commands/sheets_sync.rs and google_sheets.rs). Same shape as
/// migration_007_tests: prove the migration is safe on top of a real
/// existing install's data, and that a brand-new database starts with no
/// sync history fabricated out of nothing.
#[cfg(test)]
mod migration_008_tests {
    use super::*;

    #[test]
    fn migration_008_preserves_existing_data_and_creates_a_usable_empty_table_on_upgrade() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        conn.execute_batch("PRAGMA foreign_keys = ON;").expect("enable foreign keys");

        // Apply exactly what every existing v2.0.1 install already has on
        // disk today: migrations 001-007, nothing more.
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL
             );",
        )
        .unwrap();
        for (version, sql) in &MIGRATIONS[..7] {
            conn.execute_batch(sql).unwrap();
            conn.execute(
                "INSERT INTO schema_migrations(version, applied_at) VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
                [version],
            )
            .unwrap();
        }

        // Seed real pre-existing data (a pull, exactly the kind of record
        // 008 exists to sync) under the pre-sync schema.
        conn.execute(
            "INSERT INTO pulls (code, buyer_name, event_name, quantity, price_cents, currency, transfer_done)
             VALUES ('PULL-000001', 'A Buyer', 'An Event', 2, 5000, 'EUR', 0)",
            [],
        )
        .unwrap();
        let pulls_before: Vec<(i64, String)> = {
            let mut stmt = conn.prepare("SELECT id, buyer_name FROM pulls ORDER BY id").unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().collect::<Result<Vec<_>, _>>().unwrap()
        };

        // The real upgrade moment: run_migrations sees 001-007 already
        // recorded, so it applies ONLY 008 - exactly like a real upgrade.
        run_migrations(&conn).expect("migration 008 must apply cleanly on top of real pre-existing data");

        let pulls_after: Vec<(i64, String)> = {
            let mut stmt = conn.prepare("SELECT id, buyer_name FROM pulls ORDER BY id").unwrap();
            stmt.query_map([], |r| Ok((r.get(0)?, r.get(1)?))).unwrap().collect::<Result<Vec<_>, _>>().unwrap()
        };
        assert_eq!(pulls_before, pulls_after, "every pre-existing pull must survive the upgrade untouched");

        // 2.87.0: `code` is out of that comparison - 029's rewrite (2.30.0)
        // re-codes the pull by design, keying on its `event_name` ("An
        // Event"). The old code moves into legacy_code, and that is the claim
        // worth making. See migration_004_tests for the full reasoning.
        let pull_codes: (String, Option<String>) = conn
            .query_row("SELECT code, legacy_code FROM pulls ORDER BY id", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(
            pull_codes.1.as_deref(),
            Some("PULL-000001"),
            "the rewrite must preserve the pull's pre-existing code in legacy_code"
        );
        assert_ne!(
            pull_codes.0.as_str(),
            "PULL-000001",
            "the pull's live code must have been rewritten by 029"
        );

        // The new table is immediately usable via plain SQL.
        conn.execute(
            "INSERT INTO sheet_sync_links (data_source, local_id, sheet_marker, last_synced_snapshot, last_synced_at)
             VALUES ('pulls', 1, 'PULL-000001', '{}', strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
            [],
        )
        .expect("the sheet_sync_links table must be usable right after the upgrade");

        let violations: Vec<String> = {
            let mut stmt = conn.prepare("PRAGMA foreign_key_check").unwrap();
            stmt.query_map([], |r| r.get::<_, String>(0)).unwrap().collect::<Result<Vec<_>, _>>().unwrap()
        };
        assert!(violations.is_empty(), "foreign_key_check must be clean after the upgrade, found: {violations:?}");
    }

    #[test]
    fn migration_008_on_a_completely_fresh_database_starts_with_no_sync_links() {
        let conn = test_conn();
        let count: i64 = conn.query_row("SELECT COUNT(*) FROM sheet_sync_links", [], |r| r.get(0)).unwrap();
        assert_eq!(count, 0);
    }

    #[test]
    fn migration_008_rejects_a_duplicate_link_for_the_same_data_source_and_local_id() {
        // The primary key is the whole safety property here: it's what
        // stops a repeat sync from ever double-linking the same local
        // record to two different sheet rows.
        let conn = test_conn();
        conn.execute(
            "INSERT INTO sheet_sync_links (data_source, local_id, sheet_marker, last_synced_snapshot, last_synced_at)
             VALUES ('pulls', 1, 'PULL-000001', '{}', strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
            [],
        )
        .unwrap();
        let dup = conn.execute(
            "INSERT INTO sheet_sync_links (data_source, local_id, sheet_marker, last_synced_snapshot, last_synced_at)
             VALUES ('pulls', 1, 'PULL-000002', '{}', strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
            [],
        );
        assert!(dup.is_err(), "a local record must never be linked to two different sheet rows at once");
    }
}

/// 2.2.7: `024_ticket_tier` - marko's own explicit requirement ("migration
/// upgrade z existujucej DB") for the new nullable `tickets.tier` column.
/// Same template as `migration_008_tests` above: apply everything through
/// 023 exactly as a real pre-2.2.7 install has it on disk, seed a real
/// ticket under the OLD schema (no `tier` column exists yet at that point -
/// this INSERT would fail to compile against today's schema if it tried to
/// reference one), then run just migration 024 and confirm the ticket
/// survives completely unchanged AND its new `tier` column reads back NULL -
/// never an invented value, per marko's explicit "existujuce tikety dostanu
/// NULL/empty hodnotu".
#[cfg(test)]
mod migration_024_tests {
    use super::*;

    #[test]
    fn migration_024_preserves_existing_tickets_and_adds_a_null_tier_column() {
        let conn = Connection::open_in_memory().expect("open in-memory db");
        conn.execute_batch("PRAGMA foreign_keys = ON;").expect("enable foreign keys");

        // Apply exactly what every existing 2.2.6 install already has on
        // disk today: migrations 001-023, nothing more.
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_migrations (
                version TEXT PRIMARY KEY,
                applied_at TEXT NOT NULL
             );",
        )
        .unwrap();
        for (version, sql) in &MIGRATIONS[..23] {
            conn.execute_batch(sql).unwrap();
            conn.execute(
                "INSERT INTO schema_migrations(version, applied_at) VALUES (?1, strftime('%Y-%m-%dT%H:%M:%fZ','now'))",
                [version],
            )
            .unwrap();
        }

        // Seed a real pre-existing event/order/ticket under the pre-024
        // schema - deliberately raw SQL naming only columns that already
        // exist at this point, so this genuinely exercises "a ticket row
        // that predates the `tier` column", not one created by today's
        // tier-aware Rust code.
        conn.execute("INSERT INTO events (name) VALUES ('Pre-existing Event')", [])
            .unwrap();
        let event_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO orders (code, event_id, purchase_date, quantity, currency)
             VALUES ('ORD-PRE-024', ?1, '2026-01-01', 1, 'EUR')",
            [event_id],
        )
        .unwrap();
        let order_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO tickets (code, event_id, order_id, section, row_label, seat, currency)
             VALUES ('TKT-PRE-024', ?1, ?2, 'A1', '12', '5', 'EUR')",
            rusqlite::params![event_id, order_id],
        )
        .unwrap();
        // 2.87.0: hold onto the id. Every lookup below used to key on the
        // literal 'TKT-PRE-024', which stopped finding the row once
        // run_migrations began carrying this file past 029 - that migration's
        // rewrite (2.30.0) gives the ticket an event-derived code, so the old
        // string matches nothing and this test died on QueryReturnedNoRows.
        // The id is what identifies the row; the code is now data that the
        // chain is allowed to change.
        let ticket_id = conn.last_insert_rowid();
        let ticket_before: (Option<String>, Option<String>, Option<String>) = conn
            .query_row(
                "SELECT section, row_label, seat FROM tickets WHERE id = ?1",
                [ticket_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .unwrap();

        // The real upgrade moment: run_migrations sees 001-023 already
        // recorded, so it applies ONLY 024 - exactly like a real upgrade.
        run_migrations(&conn).expect("migration 024 must apply cleanly on top of real pre-existing data");

        let ticket_after: (String, Option<String>, Option<String>, Option<String>, Option<String>) = conn
            .query_row(
                "SELECT code, section, row_label, seat, tier FROM tickets WHERE id = ?1",
                [ticket_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?, r.get(3)?, r.get(4)?)),
            )
            .unwrap();
        assert_eq!(
            (ticket_after.1.clone(), ticket_after.2.clone(), ticket_after.3.clone()),
            ticket_before,
            "every pre-existing ticket field must survive the upgrade completely unchanged"
        );
        assert_eq!(ticket_after.4, None, "a ticket that predates this migration must read tier as NULL, never an invented value");

        // 2.87.0: `code` is out of that comparison on purpose - 029 re-codes
        // the row by design. What must hold is that the old code was
        // preserved rather than discarded, which is what keeps an
        // already-synced Google Sheet matching its rows.
        let legacy_code: Option<String> = conn
            .query_row("SELECT legacy_code FROM tickets WHERE id = ?1", [ticket_id], |r| r.get(0))
            .unwrap();
        assert_eq!(
            legacy_code.as_deref(),
            Some("TKT-PRE-024"),
            "the rewrite must preserve the pre-existing code in legacy_code, never discard it"
        );
        assert_ne!(
            ticket_after.0.as_str(),
            "TKT-PRE-024",
            "the live code must have been rewritten by 029, not left alone"
        );

        // The new column is immediately usable via plain SQL.
        conn.execute("UPDATE tickets SET tier = 'VIP' WHERE id = ?1", [ticket_id])
            .expect("the new tier column must be usable right after the upgrade");
        let tier_now: Option<String> = conn
            .query_row("SELECT tier FROM tickets WHERE id = ?1", [ticket_id], |r| r.get(0))
            .unwrap();
        assert_eq!(tier_now, Some("VIP".to_string()));

        let violations: Vec<String> = {
            let mut stmt = conn.prepare("PRAGMA foreign_key_check").unwrap();
            stmt.query_map([], |r| r.get::<_, String>(0)).unwrap().collect::<Result<Vec<_>, _>>().unwrap()
        };
        assert!(violations.is_empty(), "foreign_key_check must be clean after the upgrade, found: {violations:?}");
    }

    #[test]
    fn migration_024_on_a_completely_fresh_database_every_ticket_starts_with_no_tier() {
        let conn = test_conn();
        conn.execute("INSERT INTO events (name) VALUES ('Fresh Event')", []).unwrap();
        let event_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO orders (code, event_id, purchase_date, quantity, currency) VALUES ('ORD-FRESH-024', ?1, '2026-01-01', 1, 'EUR')",
            [event_id],
        )
        .unwrap();
        let order_id = conn.last_insert_rowid();
        conn.execute(
            "INSERT INTO tickets (code, event_id, order_id, currency) VALUES ('TKT-FRESH-024', ?1, ?2, 'EUR')",
            rusqlite::params![event_id, order_id],
        )
        .unwrap();
        let tier: Option<String> = conn
            .query_row("SELECT tier FROM tickets WHERE code = 'TKT-FRESH-024'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(tier, None, "a ticket inserted with no tier value must read back NULL, not an empty string or a default");
    }
}

/// 027: the identity a merge is built on. These tests exist because every one
/// of them is a way the merge could silently do nothing at all - a table with
/// no `uid`, a row that never got one, or a trigger that overwrites the uid
/// the OTHER machine sent.
#[cfg(test)]
mod row_uid_tests {
    use super::*;

    /// Every table migration 027 covers. Written out rather than derived, so
    /// a table added to the migration without being added here (or the other
    /// way round) shows up as a failing test instead of as a row that quietly
    /// never syncs.
    const UID_TABLES: &[&str] = &[
        "events",
        "orders",
        "tickets",
        "sales",
        "pulls",
        "pulls_received",
        "ticket_listings",
        "event_marketplace_links",
        "payments",
        "finance_entries",
        "accounts",
        "transfers",
        "recurring_expenses",
        "platforms",
        "suppliers",
        "event_categories",
        "finance_categories",
    ];

    #[test]
    fn every_table_that_can_travel_between_machines_carries_a_uid() {
        let conn = test_conn();
        for table in UID_TABLES {
            let has: i64 = conn
                .query_row(
                    &format!("SELECT COUNT(*) FROM pragma_table_info('{table}') WHERE name = 'uid'"),
                    [],
                    |r| r.get(0),
                )
                .unwrap();
            assert_eq!(has, 1, "{table} has no uid column - it could never be merged");
        }
    }

    #[test]
    fn rows_that_already_existed_get_an_identity_both_machines_agree_on() {
        // event_categories is seeded by 001, so its rows pre-date 027 in
        // exactly the way marko's real orders and sales do. Two databases
        // descended from the same file share these ids, and therefore end up
        // sharing these uids without ever talking to each other - that is the
        // whole point of backfilling from the id instead of at random.
        let conn = test_conn();
        let (id, uid): (i64, String) = conn
            .query_row("SELECT id, uid FROM event_categories ORDER BY id LIMIT 1", [], |r| {
                Ok((r.get(0)?, r.get(1)?))
            })
            .unwrap();
        assert_eq!(uid, format!("legacy-{id}"));

        let unidentified: i64 = conn
            .query_row("SELECT COUNT(*) FROM event_categories WHERE uid IS NULL", [], |r| r.get(0))
            .unwrap();
        assert_eq!(unidentified, 0);
    }

    #[test]
    fn a_new_row_gets_a_uid_without_any_code_asking_for_one() {
        // This is an ordinary INSERT - no column list change, no new Rust.
        // Every existing insert site in the app (orders, CSV import, Sheets
        // sync, AI import) gets identity the same way, which is why 027
        // touches no application code at all.
        let conn = test_conn();
        conn.execute("INSERT INTO events(name) VALUES ('Test event')", []).unwrap();
        let uid: String = conn
            .query_row("SELECT uid FROM events WHERE name = 'Test event'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(uid.len(), 32, "expected a 128-bit hex uid, got {uid}");
        assert!(!uid.starts_with("legacy-"));
    }

    #[test]
    fn two_rows_can_never_share_a_uid() {
        let conn = test_conn();
        conn.execute("INSERT INTO events(name) VALUES ('A')", []).unwrap();
        conn.execute("INSERT INTO events(name) VALUES ('B')", []).unwrap();
        let distinct: i64 = conn
            .query_row("SELECT COUNT(DISTINCT uid) FROM events", [], |r| r.get(0))
            .unwrap();
        assert_eq!(distinct, 2);

        // Not merely unlikely - refused by the index.
        let collide = conn.execute(
            "UPDATE events SET uid = (SELECT uid FROM events WHERE name = 'A') WHERE name = 'B'",
            [],
        );
        assert!(collide.is_err(), "the unique index on uid should have refused a duplicate");
    }

    #[test]
    fn a_uid_that_came_from_the_other_machine_is_left_alone() {
        // The merge inserts rows that ALREADY carry the other machine's uid.
        // `WHEN NEW.uid IS NULL` is what stops the trigger from stamping a
        // fresh one over it - without that, every merged row would arrive as
        // a brand-new row and come straight back as a duplicate.
        let conn = test_conn();
        conn.execute(
            "INSERT INTO events(name, uid) VALUES ('From the other machine', 'abc123')",
            [],
        )
        .unwrap();
        let uid: String = conn
            .query_row("SELECT uid FROM events WHERE name = 'From the other machine'", [], |r| r.get(0))
            .unwrap();
        assert_eq!(uid, "abc123");
    }
}

#[cfg(test)]
mod migration_atomicity_tests {
    use super::apply_migrations;
    use rusqlite::Connection;

    fn exists(conn: &Connection, table: &str) -> bool {
        conn.query_row("SELECT EXISTS(SELECT 1 FROM sqlite_master WHERE name = ?1)", [table], |r| r.get(0))
            .unwrap()
    }

    /// 2.116.0 regression: a migration that fails half way used to leave its
    /// first statements applied and itself unrecorded, so every later start
    /// ran it again and failed on what was already there.
    #[test]
    fn a_migration_that_fails_half_way_leaves_nothing_behind_and_runs_cleanly_once_fixed() {
        let conn = Connection::open_in_memory().unwrap();
        let broken: &[(&str, &str)] =
            &[("900_test", "CREATE TABLE t900 (x INTEGER); ALTER TABLE t900 ADD COLUMN y TEXT; SELECT * FROM missing;")];
        assert!(apply_migrations(&conn, broken).is_err());
        assert!(!exists(&conn, "t900"), "the half that ran was rolled back");
        let recorded: i64 =
            conn.query_row("SELECT COUNT(*) FROM schema_migrations WHERE version = '900_test'", [], |r| r.get(0)).unwrap();
        assert_eq!(recorded, 0);

        // The same migration, fixed (an ADD COLUMN that already ran would
        // fail here if anything had stayed behind).
        let fixed: &[(&str, &str)] = &[("900_test", "CREATE TABLE t900 (x INTEGER); ALTER TABLE t900 ADD COLUMN y TEXT;")];
        apply_migrations(&conn, fixed).unwrap();
        assert!(exists(&conn, "t900"));
        // And never again.
        apply_migrations(&conn, fixed).unwrap();
    }

    #[test]
    fn a_migration_with_its_own_transaction_still_runs_as_before() {
        let conn = Connection::open_in_memory().unwrap();
        let own: &[(&str, &str)] = &[("901_test", "BEGIN TRANSACTION; CREATE TABLE t901 (x INTEGER); COMMIT;")];
        apply_migrations(&conn, own).unwrap();
        assert!(exists(&conn, "t901"));
    }

    fn count(conn: &Connection, sql: &str) -> i64 {
        conn.query_row(sql, [], |r| r.get(0)).unwrap()
    }

    /// 2.116.1: a file 2.116.0 used - pictures found and chosen, live sync
    /// holding some of them - loses every picture and nothing else.
    #[test]
    fn removing_the_pictures_takes_what_they_stored_and_nothing_else() {
        let conn = Connection::open_in_memory().unwrap();
        super::register_functions(&conn).unwrap();
        conn.execute_batch("PRAGMA foreign_keys = ON;").unwrap();
        crate::mail_store::attach_in_memory(&conn).unwrap();
        let upto_047 = super::MIGRATIONS.iter().position(|(v, _)| *v == "047_event_artwork").unwrap();
        apply_migrations(&conn, &super::MIGRATIONS[..=upto_047]).unwrap();
        // The live sync triggers 2.116.0 had put on the table.
        conn.execute_batch(
            "CREATE TRIGGER event_artworks_live_sync_ins AFTER INSERT ON event_artworks BEGIN
                 INSERT OR REPLACE INTO sync_outbox (table_name, row_id, uid, op, hlc, queued_at)
                 VALUES ('event_artworks', NEW.id, NEW.uid, 'upsert', 1, 'now'); END;
             CREATE TRIGGER event_artworks_live_sync_upd AFTER UPDATE ON event_artworks BEGIN SELECT 1; END;
             CREATE TRIGGER event_artworks_live_sync_del AFTER DELETE ON event_artworks BEGIN
                 INSERT OR REPLACE INTO sync_outbox (table_name, row_id, uid, op, hlc, queued_at)
                 VALUES ('event_artworks', OLD.id, OLD.uid, 'delete', 2, 'now'); END;",
        )
        .unwrap();
        conn.execute_batch(
            "INSERT INTO events (name) VALUES ('Coldplay');
             INSERT INTO event_artworks (uid, identity_key, label, state, image, source)
             VALUES ('a1', 'name:coldplay', 'Coldplay', 'set', 'data:image/png;base64,AAAA', 'upload');
             INSERT INTO artwork_lookups (query_key, outcome, image, checked_at)
             VALUES ('artist:coldplay', 'match', 'data:image/jpeg;base64,BBBB', '2026-10-25T10:00:00.000Z');
             INSERT INTO sync_outbox (table_name, row_id, uid, op, hlc, queued_at)
             VALUES ('events', 1, (SELECT uid FROM events), 'upsert', 3, 'now');
             INSERT INTO sync_row_meta (table_name, uid, hlc) VALUES ('event_artworks', 'a1', 1), ('events', 'e1', 1);
             INSERT INTO sync_uid_alias (table_name, remote_uid, local_id) VALUES ('event_artworks', 'b1', 1);
             INSERT INTO sync_pending (doc_id, body, received_at) VALUES ('event_artworks~b2', '{\"t\":\"event_artworks\"}', 'now');
             INSERT INTO deleted_rows (table_name, uid) VALUES ('event_artworks', 'old');
             INSERT INTO app_settings (key, value) VALUES ('event_artwork_auto', '0'), ('kept_setting', 'yes');",
        )
        .unwrap();

        super::run_migrations(&conn).unwrap();

        assert!(!exists(&conn, "artwork_lookups"));
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM event_artworks"), 0);
        // Kept, empty, with the column a 2.116.0 merge matches rows by.
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM pragma_table_info('event_artworks') WHERE name = 'uid'"), 1);
        assert_eq!(
            count(&conn, "SELECT COUNT(*) FROM sqlite_master WHERE type = 'trigger' AND tbl_name = 'event_artworks'"),
            0,
            "no trigger is left to queue or tombstone anything"
        );
        for table in ["sync_outbox", "sync_row_meta", "sync_uid_alias", "deleted_rows"] {
            assert_eq!(count(&conn, &format!("SELECT COUNT(*) FROM {table} WHERE table_name = 'event_artworks'")), 0, "{table}");
        }
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM sync_pending"), 0);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM app_settings WHERE key = 'event_artwork_auto'"), 0);

        // Everything else as it was.
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM events WHERE name = 'Coldplay'"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM sync_outbox WHERE table_name = 'events'"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM sync_row_meta WHERE table_name = 'events'"), 1);
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM app_settings WHERE key = 'kept_setting'"), 1);
    }

    #[test]
    fn a_new_file_ends_without_the_picture_tables_but_the_empty_one() {
        let conn = super::test_conn();
        assert!(!exists(&conn, "artwork_lookups"));
        assert!(exists(&conn, "event_artworks"));
        assert_eq!(count(&conn, "SELECT COUNT(*) FROM event_artworks"), 0);
    }
}
