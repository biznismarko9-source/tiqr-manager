use crate::db::AppState;
use crate::error::AppResult;
use serde::Serialize;
use std::path::PathBuf;
use tauri::State;

/// 2.0.72: powers per-account data isolation - marko's own follow-up request
/// after noticing two different signed-in accounts on the same computer saw
/// the exact same tickets/orders/etc. Rather than adding an `owner_uid`
/// column and a `WHERE owner_uid = ?` to every one of this app's ~100
/// existing queries (invasive, and the one thing that could accidentally
/// leak one account's rows into another's if a single query got it wrong),
/// this swaps the LIVE CONNECTION to point at a completely different whole
/// SQLite file - one per signed-in Firebase account. Every existing query in
/// this codebase keeps working completely unchanged; it has no idea whose
/// data it's looking at, because from its point of view there has only ever
/// been one file.
///
/// See db.rs's `resolve_db_path` (the one original/legacy file - kept
/// exactly as-is forever, for any account that already existed before this
/// feature shipped) and `resolve_user_db_path` (a brand-new, empty file per
/// account approved from now on). Which of the two applies to a given
/// account (`legacy` below) is decided ONCE, on the frontend, by
/// src/lib/auth.tsx's `isGrandfatheredAccount` - Rust trusts that boolean
/// rather than re-deriving it from Firebase account-creation timestamps
/// itself. That's a deliberate, acceptable trust boundary here specifically
/// because this is a single-user local desktop app - the frontend and this
/// backend run as the same person, on the same machine, not across a
/// multi-tenant server boundary. The worst case of a hypothetical frontend
/// bug here is data landing in the wrong file (a data-hygiene mistake to fix
/// once found), never a security breach.
#[derive(Debug, Clone, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct DatabaseSwitchOutcome {
    pub db_path: String,
    /// True the first time this exact file is ever switched to (it didn't
    /// exist yet, so it was just created from scratch and fully migrated) -
    /// lets the frontend know for certain it's showing a brand-new, empty
    /// workspace rather than inferring that from an empty ticket list, which
    /// would also be (mis)read as "the switch silently failed."
    pub is_new: bool,
}

/// Does the actual swap. Takes a plain `&AppState` (not `State<AppState>`)
/// and a resolved `PathBuf`, the same "impl fn takes plain values, command
/// wrapper resolves Tauri-specific types" split every other command in this
/// codebase already uses - see e.g. `commands::backup::restore_database_impl`.
pub(crate) fn switch_active_database_impl(state: &AppState, target_path: PathBuf) -> AppResult<DatabaseSwitchOutcome> {
    // Lock ordering per AppState's own doc comment: `db` first, then
    // `db_path`, both held for this entire function - never released and
    // separately re-acquired. That's what guarantees no other command can
    // ever observe the new connection paired with the old path, or vice
    // versa, mid-switch.
    let mut conn_guard = state.db.lock().unwrap();
    let mut path_guard = state.db_path.lock().unwrap();

    if *path_guard == target_path {
        // Already the active file - the common case on every ordinary
        // launch (marko's own legacy account signing back in). A no-op:
        // opening a second connection to a file the live one already has
        // open and fully migrated would just be wasted work, and would
        // needlessly drop/reopen a perfectly good connection.
        return Ok(DatabaseSwitchOutcome { db_path: target_path.display().to_string(), is_new: false });
    }

    // 2.14.0: the automatic-sync write flag is one process-wide atomic, so
    // it has to be handed over with the connection. Writing it into the
    // database it actually belongs to first means unsent work on the account
    // being left behind is still known the next time that account is opened;
    // clearing it after means the account being opened doesn't inherit a
    // "changed" verdict it never earned.
    crate::commands::cloud_sync::flush_local_dirty(&conn_guard);

    let is_new = !crate::files::exists(&target_path);
    // 2.110.0: with that account's own mail file attached (mail_store.rs).
    let new_conn = crate::db::open_live_connection(&target_path)?;
    crate::db::run_migrations(&new_conn)?;
    // 2.113.0: that account's tokens and keys out of its database file.
    crate::secrets::adopt_from_database(&new_conn)?;
    *conn_guard = new_conn; // old Connection drops here - WAL flushed, same as a normal app quit
    crate::db::LOCAL_DIRTY.store(false, std::sync::atomic::Ordering::Relaxed);
    // After the flag is handed over, not before: the stamp this may write on
    // the first start of 2.110.0 is this account's own unsent change, and
    // clearing the flag after it would leave it waiting for some unrelated
    // edit before the other computer ever saw it (shared_settings.rs).
    let _ = crate::commands::shared_settings::bootstrap(&conn_guard);
    *path_guard = target_path.clone();
    Ok(DatabaseSwitchOutcome { db_path: target_path.display().to_string(), is_new })
}

/// Called exactly once by the frontend right after Firebase confirms who's
/// signed in AND that they're approved (src/lib/auth.tsx's
/// `switchDatabaseFor`) - never before, since there's nothing meaningful to
/// switch to for a not-yet-approved account (App.tsx's `RequireAuth` never
/// even reaches a data-consuming page for one).
#[tauri::command(async)]
pub fn switch_active_database(
    app: tauri::AppHandle,
    state: State<'_, AppState>,
    uid: String,
    legacy: bool,
) -> AppResult<DatabaseSwitchOutcome> {
    // 2.118.0: a phone keeps every account in a file of its own - the one
    // older shared file is a computer's history, and live sync fills the
    // phone's.
    let legacy = legacy && cfg!(not(target_arch = "wasm32"));
    let target_path = if legacy {
        crate::db::resolve_db_path(&app)?
    } else {
        crate::db::resolve_user_db_path(&app, &uid)?
    };
    let outcome = switch_active_database_impl(&state, target_path)?;
    // 2.117.0: whose database is open is whose browser gets in (web_access.rs).
    #[cfg(not(target_arch = "wasm32"))]
    crate::web_access::note_signed_in(&uid);
    Ok(outcome)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::{open_connection, run_migrations};
    use rusqlite::Connection;
    use std::sync::atomic::{AtomicU64, Ordering};
    use std::sync::Mutex;

    fn unique_temp_path(label: &str) -> PathBuf {
        static COUNTER: AtomicU64 = AtomicU64::new(0);
        let n = COUNTER.fetch_add(1, Ordering::SeqCst);
        let dir = std::env::temp_dir().join(format!("tiqr_test_db_switch_{}_{}", std::process::id(), n));
        std::fs::create_dir_all(&dir).unwrap();
        dir.join(format!("{label}.sqlite3"))
    }

    fn state_at(path: &std::path::Path) -> AppState {
        let conn = open_connection(path).unwrap();
        run_migrations(&conn).unwrap();
        AppState {
            db: Mutex::new(conn),
            db_path: Mutex::new(path.to_path_buf()),
            oauth_cancel_flag: Mutex::new(None),
            firebase_oauth_cancel_flag: Mutex::new(None),
            mail_oauth_cancel_flag: Mutex::new(None),
            price_scanner_sessions: Mutex::new(std::collections::HashMap::new()),
        }
    }

    fn insert_event(conn: &Connection, name: &str) {
        conn.execute(
            "INSERT INTO events (name, event_date, status) VALUES (?1, '2026-01-01', 'upcoming')",
            [name],
        )
        .unwrap();
    }

    fn event_names(conn: &Connection) -> Vec<String> {
        let mut stmt = conn.prepare("SELECT name FROM events ORDER BY name").unwrap();
        stmt.query_map([], |r| r.get(0))
            .unwrap()
            .collect::<Result<Vec<_>, _>>()
            .unwrap()
    }

    #[test]
    fn switching_to_the_already_active_path_is_a_no_op() {
        let path_a = unique_temp_path("same_a");
        let state = state_at(&path_a);
        insert_event(&state.db.lock().unwrap(), "Original Event");

        let outcome = switch_active_database_impl(&state, path_a.clone()).unwrap();
        assert!(!outcome.is_new, "switching to the path marko is already on must never report is_new");
        assert_eq!(event_names(&state.db.lock().unwrap()), vec!["Original Event".to_string()]);
    }

    #[test]
    fn data_survives_a_round_trip_from_a_to_b_and_back_to_a() {
        let path_a = unique_temp_path("roundtrip_a");
        let path_b = unique_temp_path("roundtrip_b");
        let state = state_at(&path_a);
        insert_event(&state.db.lock().unwrap(), "A's Event");

        switch_active_database_impl(&state, path_b.clone()).unwrap();
        assert!(
            event_names(&state.db.lock().unwrap()).is_empty(),
            "B must start completely empty - it must never see A's data"
        );
        insert_event(&state.db.lock().unwrap(), "B's Event");

        switch_active_database_impl(&state, path_a.clone()).unwrap();
        assert_eq!(
            event_names(&state.db.lock().unwrap()),
            vec!["A's Event".to_string()],
            "A's own data must still be there, and B's event must never leak into it"
        );
    }

    #[test]
    fn a_brand_new_path_ends_up_fully_migrated() {
        let path_a = unique_temp_path("fresh_a");
        let state = state_at(&path_a);
        let path_new = unique_temp_path("fresh_new");

        let outcome = switch_active_database_impl(&state, path_new).unwrap();
        assert!(outcome.is_new, "a path that never existed before must report is_new");

        let conn = state.db.lock().unwrap();
        let migration_count: i64 = conn
            .query_row("SELECT COUNT(*) FROM schema_migrations", [], |r| r.get(0))
            .unwrap();
        // 2.2.7: bumped from 23 to 24 - migrations/024_ticket_tier.sql.
        // 2.2.9: bumped from 24 to 25 -
        // migrations/025_deactivate_seatriks_price_checker.sql.
        // 2.4.0: the "Live Event Intelligence Foundation" build briefly
        // bumped this to 26 (migrations/026_live_event_intelligence.sql) -
        // that direction was cancelled outright before ever being released
        // (see PROTECTED_AREAS.md's "2.4.0 (pre-release direction)" entry)
        // and its migration file was deleted, bringing this back to 25 for
        // a moment. The real 2.4.1 release (briefly also planned as a
        // reused 2.4.0 - see CURRENT_STATE.md's "## Version" note) reuses
        // "026" for the Live Market Monitor's own migration instead
        // (migrations/026_price_checker_market_monitor.sql) - see that
        // entry for why reusing the number is safe (nothing on 026 was
        // ever shipped). This is a deliberate canary: it must be bumped by
        // exactly the number of new migrations any time one is added, so a
        // forgotten MIGRATIONS registration (see db.rs) fails loudly here
        // instead of silently shipping an unmigrated fresh install.
        // 2.87.0: 26 -> 39. The canary did exactly what it was built to do
        // and nobody was there to hear it: migrations 027-039 were added
        // across thirteen releases while this number stayed at 26, because
        // `cargo test` only became part of CI in 2.73.0 and there is no Rust
        // toolchain on the machine these releases are built on. All 39 are
        // registered in db.rs's MIGRATIONS and all 39 apply to a fresh file,
        // which is the thing this count actually proves.
        // 2.118.0: 48 -> 49. Migration 049 (a pull's own notes).
        // 2.116.1: 47 -> 48. Migration 048 (event pictures removed).
        // 2.116.0: 46 -> 47. Migration 047 (event pictures).
        // 2.112.0: 45 -> 46. Migration 046 (live sync bookkeeping).
        // 2.109.0: 43 -> 44. Migration 044 (mail fetch queue).
        // 2.106.0: 42 -> 43. Migration 043 (mail automation link).
        // 2.105.0: 41 -> 42. Migration 042 (starred, folders, OTP).
        // 2.104.0: 40 -> 41. Migration 041 (the mail inbox).
        // 2.100.0: 39 -> 40. Migration 040 (Mail Intelligence) was added, and
        // this canary caught it in CI exactly as designed - unlike the
        // 027-039 run above, which went unnoticed because `cargo test` was
        // not yet in CI. Deliberately still a HARDCODED number and not
        // `MIGRATIONS.len()`: derived from the same list it is checking, it
        // would always agree with itself and prove nothing.
        assert_eq!(migration_count, 49, "a fresh per-account file must end up on the same schema version as every other file");
        assert!(event_names(&conn).is_empty());
    }

    #[test]
    fn is_new_is_true_only_the_first_time_a_path_is_used() {
        let path_a = unique_temp_path("isnew_a");
        let state = state_at(&path_a);
        let path_b = unique_temp_path("isnew_b");

        let first = switch_active_database_impl(&state, path_b.clone()).unwrap();
        assert!(first.is_new);

        switch_active_database_impl(&state, path_a.clone()).unwrap();
        let second = switch_active_database_impl(&state, path_b.clone()).unwrap();
        assert!(!second.is_new, "the second time this same path is switched to, it already exists");
    }
}
