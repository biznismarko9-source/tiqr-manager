//! Pull (1.9.7): buying tickets on someone else's behalf for a fee. See
//! migrations/005_pulls.sql for the full feature rationale and why this is
//! deliberately standalone (no FK to events/orders/tickets/sales, never
//! folded into finance.rs/Dashboard numbers). 1.9.8 (migrations/
//! 006_pulls_seat_fields.sql) reshaped the old single `seats` free-text
//! field into `section`/`row_label`/`seat`, mirroring `Ticket`'s own shape,
//! and dropped the manual `transfer_deadline` input in favor of a
//! client-side "N days before the event" warning computed from `event_date`
//! (see `Pull.transfer_deadline`'s doc comment in models.rs for why the
//! column itself is still kept around, just unused going forward).

use crate::codes;
use crate::db::AppState;
use crate::error::{AppError, AppResult};
use crate::models::{BulkDeleteResult, BulkDeleteSkip, Pull, PullEditInput, PullInput};
use rusqlite::{params, Connection, OptionalExtension, Row};
use tauri::State;

// Same safety cap and rationale as every other unfiltered list view in this
// app (see e.g. commands/tickets.rs::LIST_CAP) - ordinary use never gets
// close to it.
const LIST_CAP: i64 = 5000;

const BASE_SQL: &str = "
    SELECT p.id, p.code, p.buyer_name, p.event_name, p.event_date, p.quantity,
      p.platform_id, pl.name as platform_name, p.section, p.row_label, p.seat,
      p.more_info, p.notes, p.price_cents, p.currency, p.transfer_deadline, p.transfer_done,
      p.transfer_done_at, p.paid, p.paid_at, p.is_demo, p.created_at, p.updated_at
    FROM pulls p
    LEFT JOIN platforms pl ON pl.id = p.platform_id
";

fn map_pull(row: &Row) -> rusqlite::Result<Pull> {
    Ok(Pull {
        id: row.get("id")?,
        code: row.get("code")?,
        buyer_name: row.get("buyer_name")?,
        event_name: row.get("event_name")?,
        event_date: row.get("event_date")?,
        quantity: row.get("quantity")?,
        platform_id: row.get("platform_id")?,
        platform_name: row.get("platform_name")?,
        section: row.get("section")?,
        row_label: row.get("row_label")?,
        seat: row.get("seat")?,
        more_info: row.get("more_info")?,
        notes: row.get("notes")?,
        price_cents: row.get("price_cents")?,
        currency: row.get("currency")?,
        transfer_deadline: row.get("transfer_deadline")?,
        transfer_done: row.get("transfer_done")?,
        transfer_done_at: row.get("transfer_done_at")?,
        paid: row.get("paid")?,
        paid_at: row.get("paid_at")?,
        is_demo: row.get("is_demo")?,
        created_at: row.get("created_at")?,
        updated_at: row.get("updated_at")?,
    })
}

/// `pub(crate)` since 2.0.3: commands::pulls_sheet_sync reuses this to load
/// the current app-side state of a linked pull before deciding whether an
/// incoming sheet change is safe to apply or is a genuine two-sided conflict.
pub(crate) fn fetch_one(conn: &Connection, id: i64) -> AppResult<Pull> {
    let sql = format!("{BASE_SQL} WHERE p.id = ?1");
    conn.query_row(&sql, [id], map_pull)
        .map_err(|_| AppError::NotFound(format!("Pull #{id} not found")))
}

/// Free-text search across every field marko would actually recognize a
/// pull by (buyer, event, own code, platform, section/row/seat, more info,
/// and since 2.118.0 its notes) -
/// same `LIKE` OR-chain convention as list_orders_impl's search, just
/// without a semi-join since pulls has no child rows to search through.
///
/// `platform_id`/`date_from`/`date_to` (2.0.65) mirror list_orders_impl's own
/// filters exactly - same "plain equality"/"inclusive range on the date
/// column" shape - except the date range here is against `event_date`
/// (when the pull happens), not a purchase date, since a pull has no
/// purchase date of its own.
#[allow(clippy::too_many_arguments)]
fn list_pulls_impl(
    conn: &Connection,
    search: Option<String>,
    transfer_done: Option<bool>,
    platform_id: Option<i64>,
    date_from: Option<String>,
    date_to: Option<String>,
) -> AppResult<Vec<Pull>> {
    let mut sql = format!("{BASE_SQL} WHERE 1=1");
    let mut params_vec: Vec<Box<dyn rusqlite::ToSql>> = vec![];

    if let Some(done) = transfer_done {
        sql.push_str(" AND p.transfer_done = ?");
        params_vec.push(Box::new(done as i64));
    }
    if let Some(pid) = platform_id {
        sql.push_str(" AND p.platform_id = ?");
        params_vec.push(Box::new(pid));
    }
    if let Some(from) = date_from.as_deref() {
        if !from.is_empty() {
            sql.push_str(" AND p.event_date >= ?");
            params_vec.push(Box::new(from.to_string()));
        }
    }
    if let Some(to) = date_to.as_deref() {
        if !to.is_empty() {
            sql.push_str(" AND p.event_date <= ?");
            params_vec.push(Box::new(to.to_string()));
        }
    }
    if let Some(q) = search.as_deref() {
        let q = q.trim();
        if !q.is_empty() {
            sql.push_str(
                " AND (p.buyer_name LIKE ? OR p.event_name LIKE ? OR p.code LIKE ? OR pl.name LIKE ? \
                 OR p.section LIKE ? OR p.row_label LIKE ? OR p.seat LIKE ? OR p.more_info LIKE ? \
                 OR p.notes LIKE ?)",
            );
            let like = format!("%{q}%");
            for _ in 0..9 {
                params_vec.push(Box::new(like.clone()));
            }
        }
    }
    sql.push_str(&format!(" ORDER BY p.created_at DESC, p.id DESC LIMIT {LIST_CAP}"));

    let mut stmt = conn.prepare(&sql)?;
    let param_refs: Vec<&dyn rusqlite::ToSql> = params_vec.iter().map(|p| p.as_ref()).collect();
    let rows = stmt.query_map(param_refs.as_slice(), map_pull)?;
    Ok(rows.collect::<Result<Vec<_>, _>>()?)
}

#[tauri::command]
pub fn list_pulls(
    state: State<AppState>,
    search: Option<String>,
    transfer_done: Option<bool>,
    platform_id: Option<i64>,
    date_from: Option<String>,
    date_to: Option<String>,
) -> AppResult<Vec<Pull>> {
    let conn = state.db.lock().unwrap();
    list_pulls_impl(&conn, search, transfer_done, platform_id, date_from, date_to)
}

#[tauri::command]
pub fn get_pull(state: State<AppState>, id: i64) -> AppResult<Pull> {
    let conn = state.db.lock().unwrap();
    fetch_one(&conn, id)
}

fn validate_pull_fields(
    buyer_name: &str,
    event_name: &str,
    quantity: i64,
    price_cents: i64,
    currency: &str,
) -> AppResult<()> {
    if buyer_name.trim().is_empty() {
        return Err(AppError::Validation("Buyer name is required".into()));
    }
    if event_name.trim().is_empty() {
        return Err(AppError::Validation("Event name is required".into()));
    }
    if quantity <= 0 {
        return Err(AppError::Validation("Quantity must be at least 1".into()));
    }
    if quantity > 1000 {
        return Err(AppError::Validation("Quantity is unreasonably large".into()));
    }
    if price_cents < 0 {
        return Err(AppError::Validation("Price cannot be negative".into()));
    }
    if currency.trim().is_empty() {
        return Err(AppError::Validation("Currency is required".into()));
    }
    Ok(())
}

/// 2.118.0: a note that is only whitespace is no note - stored as NULL, so
/// the list's note marker and the detail page's "-" agree with what was typed.
/// Kept as typed otherwise: line breaks are part of a note.
pub(crate) fn clean_notes(notes: Option<&str>) -> Option<String> {
    notes.filter(|n| !n.trim().is_empty()).map(|n| n.trim_end().to_string())
}

pub(crate) fn create_pull_impl(conn: &Connection, input: &PullInput, is_demo: bool) -> AppResult<Pull> {
    validate_pull_fields(
        &input.buyer_name,
        &input.event_name,
        input.quantity,
        input.price_cents,
        &input.currency,
    )?;
    // A pull stores the event NAME rather than an id, so the prefix comes
    // off that name directly.
    let code = match codes::prefix_for_event(&input.event_name) {
        Some(p) => codes::next_event_code(conn, "pull", &p)?,
        None => codes::next_code(conn, "pull", "PULL")?,
    };
    conn.execute(
        "INSERT INTO pulls (code, buyer_name, event_name, event_date, quantity, platform_id,
           section, row_label, seat, more_info, price_cents, currency, is_demo, notes)
         VALUES (?1,?2,?3,?4,?5,?6,?7,?8,?9,?10,?11,?12,?13,?14)",
        params![
            code,
            input.buyer_name.trim(),
            input.event_name.trim(),
            input.event_date,
            input.quantity,
            input.platform_id,
            input.section,
            input.row_label,
            input.seat,
            input.more_info,
            input.price_cents,
            input.currency,
            is_demo as i64,
            clean_notes(input.notes.as_deref()),
        ],
    )?;
    let id = conn.last_insert_rowid();
    fetch_one(conn, id)
}

#[tauri::command]
pub fn create_pull(state: State<AppState>, input: PullInput) -> AppResult<Pull> {
    let conn = state.db.lock().unwrap();
    create_pull_impl(&conn, &input, false)
}

/// The three-way timestamp rule both of a pull's checkboxes follow, in one
/// place so they can never drift apart: stamp on an actual false->true flip,
/// clear on true->false, and leave the existing value completely alone on a
/// plain re-save (which is what makes re-saving the edit form non-destructive).
///
/// Returns a literal SQL fragment rather than a bound value. It is never user
/// input - one of exactly three hardcoded strings, the third being the column's
/// own name - so every `?N` placeholder in the caller's statement is still used
/// exactly once, the convention every query in this codebase follows.
fn stamp_sql(was: bool, now: bool, column: &'static str) -> &'static str {
    match (was, now) {
        (false, true) => "strftime('%Y-%m-%dT%H:%M:%fZ','now')",
        (true, false) => "NULL",
        _ => column,
    }
}

/// Flips one of a pull's two boolean flags and keeps its timestamp consistent,
/// without needing the full edit form. `flag`/`stamp` are hardcoded column
/// names from the two call sites below, never anything user-supplied.
fn set_pull_flag(
    conn: &Connection,
    id: i64,
    flag: &'static str,
    stamp: &'static str,
    value: bool,
) -> AppResult<Pull> {
    let was: bool = conn
        .query_row(&format!("SELECT {flag} FROM pulls WHERE id = ?1"), [id], |r| {
            r.get(0)
        })
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Pull #{id} not found")))?;

    let stamp_expr = stamp_sql(was, value, stamp);
    let sql = format!(
        "UPDATE pulls SET {flag} = ?1, {stamp} = {stamp_expr},
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?2"
    );
    conn.execute(&sql, params![value as i64, id])?;
    fetch_one(conn, id)
}

/// Full-edit path (buyer/event/quantity/platform/section/row/seat/more info/
/// price/currency, AND both checkboxes - see `PullEditInput`'s doc comment for
/// why they are correctable here too). Each flag's timestamp is kept consistent
/// with it by `stamp_sql` above, the same helper the two quick-action commands
/// use, so no code path can disagree about what a timestamp should be.
/// 2.31.0: `paid` joined `transfer_done` here; both are read in ONE query
/// before the write, since either may be flipping in either direction.
pub(crate) fn update_pull_impl(conn: &Connection, id: i64, input: &PullEditInput) -> AppResult<Pull> {
    validate_pull_fields(
        &input.buyer_name,
        &input.event_name,
        input.quantity,
        input.price_cents,
        &input.currency,
    )?;

    let (was_done, was_paid): (bool, bool) = conn
        .query_row("SELECT transfer_done, paid FROM pulls WHERE id = ?1", [id], |r| {
            Ok((r.get(0)?, r.get(1)?))
        })
        .optional()?
        .ok_or_else(|| AppError::NotFound(format!("Pull #{id} not found")))?;

    let transfer_done_at_sql = stamp_sql(was_done, input.transfer_done, "transfer_done_at");
    let paid_at_sql = stamp_sql(was_paid, input.paid, "paid_at");

    let sql = format!(
        "UPDATE pulls SET
            buyer_name = ?1, event_name = ?2, event_date = ?3, quantity = ?4,
            platform_id = ?5, section = ?6, row_label = ?7, seat = ?8, more_info = ?9,
            price_cents = ?10, currency = ?11, transfer_done = ?12, paid = ?13,
            notes = ?15,
            transfer_done_at = {transfer_done_at_sql},
            paid_at = {paid_at_sql},
            updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
         WHERE id = ?14"
    );
    let updated = conn.execute(
        &sql,
        params![
            input.buyer_name.trim(),
            input.event_name.trim(),
            input.event_date,
            input.quantity,
            input.platform_id,
            input.section,
            input.row_label,
            input.seat,
            input.more_info,
            input.price_cents,
            input.currency,
            input.transfer_done as i64,
            input.paid as i64,
            id,
            clean_notes(input.notes.as_deref()),
        ],
    )?;
    if updated == 0 {
        return Err(AppError::NotFound(format!("Pull #{id} not found")));
    }
    fetch_one(conn, id)
}

#[tauri::command]
pub fn update_pull(state: State<AppState>, id: i64, input: PullEditInput) -> AppResult<Pull> {
    let conn = state.db.lock().unwrap();
    update_pull_impl(&conn, id, &input)
}

/// Dedicated quick-action behind the Pulls list's inline "Transfer done"
/// checkbox - flips just that one field (plus its timestamp) without
/// requiring the full edit form to be opened. Shares the exact same
/// three-way `transfer_done_at` rule as `update_pull_impl` above (see its
/// doc comment) so the two code paths can never disagree about what the
/// timestamp should be after either one runs.
pub(crate) fn set_pull_transfer_done_impl(conn: &Connection, id: i64, done: bool) -> AppResult<Pull> {
    set_pull_flag(conn, id, "transfer_done", "transfer_done_at", done)
}

#[tauri::command]
pub fn set_pull_transfer_done(state: State<AppState>, id: i64, done: bool) -> AppResult<Pull> {
    let conn = state.db.lock().unwrap();
    set_pull_transfer_done_impl(&conn, id, done)
}

/// 2.31.0: the same quick action for the second checkbox - has the buyer paid
/// marko's fee? Marko asked for both to be tickable straight from the list.
pub(crate) fn set_pull_paid_impl(conn: &Connection, id: i64, paid: bool) -> AppResult<Pull> {
    set_pull_flag(conn, id, "paid", "paid_at", paid)
}

#[tauri::command]
pub fn set_pull_paid(state: State<AppState>, id: i64, paid: bool) -> AppResult<Pull> {
    let conn = state.db.lock().unwrap();
    set_pull_paid_impl(&conn, id, paid)
}

#[tauri::command]
pub fn delete_pull(state: State<AppState>, id: i64) -> AppResult<()> {
    let conn = state.db.lock().unwrap();
    conn.execute("DELETE FROM pulls WHERE id = ?1", [id])?;
    Ok(())
}

/// 2.0.28: bulk delete for the new "Delete" selection mode on the Pulls
/// (Given) list. A pull has no child rows and `delete_pull` above has no
/// precondition at all, so there's no real business rule to enforce per id -
/// the only way one can be "skipped" is if it's already gone (e.g. the
/// frontend's list was stale). See `models::BulkDeleteResult` for why this
/// still isn't the codebase's usual all-or-nothing bulk-write pattern: every
/// id that DOES exist is deleted, in one transaction, and any id that
/// doesn't is reported back rather than silently ignored or aborting the
/// whole selection.
pub(crate) fn bulk_delete_pulls_impl(conn: &mut Connection, ids: &[i64]) -> AppResult<BulkDeleteResult> {
    if ids.is_empty() {
        return Err(AppError::Validation("Select at least one pull to delete".into()));
    }
    let tx = conn.transaction()?;
    let mut deleted_ids = Vec::new();
    let mut skipped = Vec::new();
    for &id in ids {
        let changed = tx.execute("DELETE FROM pulls WHERE id = ?1", [id])?;
        if changed > 0 {
            deleted_ids.push(id);
        } else {
            skipped.push(BulkDeleteSkip {
                id,
                reason: "Not found - already deleted?".into(),
            });
        }
    }
    tx.commit()?;
    Ok(BulkDeleteResult { deleted_ids, skipped })
}

#[tauri::command]
pub fn bulk_delete_pulls(state: State<AppState>, ids: Vec<i64>) -> AppResult<BulkDeleteResult> {
    let mut conn = state.db.lock().unwrap();
    bulk_delete_pulls_impl(&mut conn, &ids)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::db::test_conn;

    fn base_input(buyer: &str) -> PullInput {
        PullInput {
            buyer_name: buyer.to_string(),
            event_name: "Coldplay Arena Show".to_string(),
            event_date: Some("2026-09-01".to_string()),
            quantity: 2,
            platform_id: None,
            section: None,
            row_label: None,
            seat: None,
            more_info: None,
            notes: None,
            price_cents: 1500,
            currency: "EUR".to_string(),
        }
    }

    /// 2.31.0: `paid` carries the pull's CURRENT value, so every existing
    /// test still describes a re-save that leaves the payment flag untouched -
    /// which is the whole point of the three-way stamp rule.
    fn edit_input_from(p: &Pull, transfer_done: bool) -> PullEditInput {
        PullEditInput {
            buyer_name: p.buyer_name.clone(),
            event_name: p.event_name.clone(),
            event_date: p.event_date.clone(),
            quantity: p.quantity,
            platform_id: p.platform_id,
            section: p.section.clone(),
            row_label: p.row_label.clone(),
            seat: p.seat.clone(),
            more_info: p.more_info.clone(),
            notes: p.notes.clone(),
            price_cents: p.price_cents,
            currency: p.currency.clone(),
            transfer_done,
            paid: p.paid,
        }
    }

    fn seed_platform(conn: &Connection, name: &str, kind: &str) -> i64 {
        conn.execute(
            "INSERT INTO platforms(name, kind) VALUES (?1, ?2)",
            params![name, kind],
        )
        .unwrap();
        conn.last_insert_rowid()
    }

    // ---- create -----------------------------------------------------------

    #[test]
    fn create_pull_generates_sequential_pull_codes() {
        let conn = test_conn();
        let a = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let b = create_pull_impl(&conn, &base_input("Maria"), false).unwrap();
        // 2.87.0: 2.30.0 made codes event-derived. This fixture's event is
        // "Coldplay Arena Show", so the prefix is COLDPLAY and the counter is
        // scoped to that prefix - three digits, not six. "PULL-" survives
        // only as the fallback for an event with no usable name. What the
        // test is for is unchanged: two pulls on one event number in sequence.
        assert_eq!(a.code, "COLDPLAY-001");
        assert_eq!(b.code, "COLDPLAY-002");
    }

    #[test]
    fn create_pull_defaults_transfer_done_to_false() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        assert!(!p.transfer_done);
        assert!(p.transfer_done_at.is_none());
    }

    #[test]
    fn create_pull_rejects_empty_buyer_name() {
        let conn = test_conn();
        let mut input = base_input("   ");
        input.buyer_name = "   ".to_string();
        assert!(create_pull_impl(&conn, &input, false).is_err());
    }

    #[test]
    fn create_pull_rejects_empty_event_name() {
        let conn = test_conn();
        let mut input = base_input("Jano");
        input.event_name = "".to_string();
        assert!(create_pull_impl(&conn, &input, false).is_err());
    }

    #[test]
    fn create_pull_rejects_zero_quantity() {
        let conn = test_conn();
        let mut input = base_input("Jano");
        input.quantity = 0;
        assert!(create_pull_impl(&conn, &input, false).is_err());
    }

    #[test]
    fn create_pull_rejects_negative_price() {
        let conn = test_conn();
        let mut input = base_input("Jano");
        input.price_cents = -1;
        assert!(create_pull_impl(&conn, &input, false).is_err());
    }

    #[test]
    fn create_pull_with_platform_returns_platform_name() {
        let conn = test_conn();
        let platform_id = seed_platform(&conn, "Ticketmaster", "purchase");
        let mut input = base_input("Jano");
        input.platform_id = Some(platform_id);
        let p = create_pull_impl(&conn, &input, false).unwrap();
        assert_eq!(p.platform_name.as_deref(), Some("Ticketmaster"));
    }

    #[test]
    fn platform_name_is_null_when_no_platform_set() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        assert!(p.platform_id.is_none());
        assert!(p.platform_name.is_none());
    }

    #[test]
    fn create_pull_stores_section_row_and_seat() {
        let conn = test_conn();
        let mut input = base_input("Jano");
        input.section = Some("Floor".to_string());
        input.row_label = Some("A".to_string());
        input.seat = Some("12".to_string());
        let p = create_pull_impl(&conn, &input, false).unwrap();
        assert_eq!(p.section.as_deref(), Some("Floor"));
        assert_eq!(p.row_label.as_deref(), Some("A"));
        assert_eq!(p.seat.as_deref(), Some("12"));
    }

    #[test]
    fn create_pull_leaves_section_row_seat_null_when_general_admission() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        assert!(p.section.is_none());
        assert!(p.row_label.is_none());
        assert!(p.seat.is_none());
    }

    // ---- list / search ------------------------------------------------------

    #[test]
    fn list_pulls_orders_newest_first() {
        let conn = test_conn();
        let a = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let b = create_pull_impl(&conn, &base_input("Maria"), false).unwrap();
        let results = list_pulls_impl(&conn, None, None, None, None, None).unwrap();
        assert_eq!(results.len(), 2);
        assert_eq!(results[0].id, b.id);
        assert_eq!(results[1].id, a.id);
    }

    #[test]
    fn list_pulls_search_finds_by_buyer_name() {
        let conn = test_conn();
        create_pull_impl(&conn, &base_input("Zuzana Kovacova"), false).unwrap();
        create_pull_impl(&conn, &base_input("Peter Novak"), false).unwrap();
        let results = list_pulls_impl(&conn, Some("Kovac".to_string()), None, None, None, None).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].buyer_name, "Zuzana Kovacova");
    }

    #[test]
    fn list_pulls_search_finds_by_event_name() {
        let conn = test_conn();
        let mut input = base_input("Jano");
        input.event_name = "Ed Sheeran Tour".to_string();
        create_pull_impl(&conn, &input, false).unwrap();
        create_pull_impl(&conn, &base_input("Maria"), false).unwrap();
        let results = list_pulls_impl(&conn, Some("sheeran".to_string()), None, None, None, None).unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn list_pulls_search_finds_by_platform_name() {
        let conn = test_conn();
        let platform_id = seed_platform(&conn, "Viagogo", "purchase");
        let mut input = base_input("Jano");
        input.platform_id = Some(platform_id);
        create_pull_impl(&conn, &input, false).unwrap();
        create_pull_impl(&conn, &base_input("Maria"), false).unwrap();
        let results = list_pulls_impl(&conn, Some("viagogo".to_string()), None, None, None, None).unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn list_pulls_search_finds_by_section() {
        let conn = test_conn();
        let mut input = base_input("Jano");
        input.section = Some("VIP Floor".to_string());
        create_pull_impl(&conn, &input, false).unwrap();
        create_pull_impl(&conn, &base_input("Maria"), false).unwrap();
        let results = list_pulls_impl(&conn, Some("vip floor".to_string()), None, None, None, None).unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn list_pulls_search_finds_by_row_label() {
        let conn = test_conn();
        let mut input = base_input("Jano");
        input.row_label = Some("Row Z".to_string());
        create_pull_impl(&conn, &input, false).unwrap();
        create_pull_impl(&conn, &base_input("Maria"), false).unwrap();
        let results = list_pulls_impl(&conn, Some("row z".to_string()), None, None, None, None).unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn list_pulls_search_finds_by_seat() {
        let conn = test_conn();
        let mut input = base_input("Jano");
        input.seat = Some("Seat 42".to_string());
        create_pull_impl(&conn, &input, false).unwrap();
        create_pull_impl(&conn, &base_input("Maria"), false).unwrap();
        let results = list_pulls_impl(&conn, Some("seat 42".to_string()), None, None, None, None).unwrap();
        assert_eq!(results.len(), 1);
    }

    #[test]
    fn list_pulls_search_by_nonexistent_term_returns_no_results() {
        let conn = test_conn();
        create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let results = list_pulls_impl(&conn, Some("nonexistent".to_string()), None, None, None, None).unwrap();
        assert!(results.is_empty());
    }

    #[test]
    fn list_pulls_filters_by_transfer_done() {
        let conn = test_conn();
        let a = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let _b = create_pull_impl(&conn, &base_input("Maria"), false).unwrap();
        set_pull_transfer_done_impl(&conn, a.id, true).unwrap();

        let done = list_pulls_impl(&conn, None, Some(true), None, None, None).unwrap();
        assert_eq!(done.len(), 1);
        assert_eq!(done[0].id, a.id);

        let pending = list_pulls_impl(&conn, None, Some(false), None, None, None).unwrap();
        assert_eq!(pending.len(), 1);
        assert_eq!(pending[0].id, _b.id);
    }

    // ---- platform / date-range filters (2.0.65) ----------------------------

    #[test]
    fn list_pulls_filters_by_platform_id() {
        let conn = test_conn();
        let ticketmaster = seed_platform(&conn, "Ticketmaster", "purchase");
        let viagogo = seed_platform(&conn, "Viagogo", "purchase");
        let mut on_tm = base_input("Jano");
        on_tm.platform_id = Some(ticketmaster);
        let a = create_pull_impl(&conn, &on_tm, false).unwrap();
        let mut on_vg = base_input("Maria");
        on_vg.platform_id = Some(viagogo);
        create_pull_impl(&conn, &on_vg, false).unwrap();

        let results = list_pulls_impl(&conn, None, None, Some(ticketmaster), None, None).unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].id, a.id);
    }

    #[test]
    fn list_pulls_platform_filter_excludes_pulls_with_no_platform_set() {
        let conn = test_conn();
        let ticketmaster = seed_platform(&conn, "Ticketmaster", "purchase");
        create_pull_impl(&conn, &base_input("Jano"), false).unwrap(); // no platform
        let results = list_pulls_impl(&conn, None, None, Some(ticketmaster), None, None).unwrap();
        assert!(results.is_empty());
    }

    #[test]
    fn list_pulls_filters_by_date_from_and_date_to_inclusive() {
        let conn = test_conn();
        let mut early = base_input("Jano");
        early.event_date = Some("2026-01-01".to_string());
        let a = create_pull_impl(&conn, &early, false).unwrap();
        let mut mid = base_input("Maria");
        mid.event_date = Some("2026-06-15".to_string());
        let b = create_pull_impl(&conn, &mid, false).unwrap();
        let mut late = base_input("Peter");
        late.event_date = Some("2026-12-31".to_string());
        let c = create_pull_impl(&conn, &late, false).unwrap();

        let from_mid = list_pulls_impl(&conn, None, None, None, Some("2026-06-15".to_string()), None).unwrap();
        let mut ids: Vec<i64> = from_mid.iter().map(|p| p.id).collect();
        ids.sort();
        assert_eq!(ids, vec![b.id, c.id]);

        let up_to_mid = list_pulls_impl(&conn, None, None, None, None, Some("2026-06-15".to_string())).unwrap();
        let mut ids: Vec<i64> = up_to_mid.iter().map(|p| p.id).collect();
        ids.sort();
        assert_eq!(ids, vec![a.id, b.id]);

        let exact_range = list_pulls_impl(
            &conn,
            None,
            None,
            None,
            Some("2026-01-01".to_string()),
            Some("2026-12-31".to_string()),
        )
        .unwrap();
        assert_eq!(exact_range.len(), 3);
    }

    #[test]
    fn list_pulls_date_range_and_platform_filters_combine_with_search() {
        let conn = test_conn();
        let ticketmaster = seed_platform(&conn, "Ticketmaster", "purchase");
        let mut matching = base_input("Zuzana Kovacova");
        matching.platform_id = Some(ticketmaster);
        matching.event_date = Some("2026-06-15".to_string());
        let a = create_pull_impl(&conn, &matching, false).unwrap();

        // Same buyer name substring, but on a different platform - must be excluded.
        let mut wrong_platform = base_input("Zuzana Kovacova Two");
        wrong_platform.event_date = Some("2026-06-15".to_string());
        create_pull_impl(&conn, &wrong_platform, false).unwrap();

        let results = list_pulls_impl(
            &conn,
            Some("Kovac".to_string()),
            None,
            Some(ticketmaster),
            Some("2026-01-01".to_string()),
            Some("2026-12-31".to_string()),
        )
        .unwrap();
        assert_eq!(results.len(), 1);
        assert_eq!(results[0].id, a.id);
    }

    // ---- update -------------------------------------------------------------

    #[test]
    fn update_pull_changes_fields() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let mut edit = edit_input_from(&p, false);
        edit.buyer_name = "Jano Novak".to_string();
        edit.price_cents = 2000;
        let updated = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert_eq!(updated.buyer_name, "Jano Novak");
        assert_eq!(updated.price_cents, 2000);
    }

    #[test]
    fn update_pull_can_set_section_row_and_seat() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let mut edit = edit_input_from(&p, false);
        edit.section = Some("Floor".to_string());
        edit.row_label = Some("B".to_string());
        edit.seat = Some("7".to_string());
        let updated = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert_eq!(updated.section.as_deref(), Some("Floor"));
        assert_eq!(updated.row_label.as_deref(), Some("B"));
        assert_eq!(updated.seat.as_deref(), Some("7"));
    }

    #[test]
    fn update_pull_rejects_missing_pull() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let edit = edit_input_from(&p, false);
        assert!(update_pull_impl(&conn, 999_999, &edit).is_err());
    }

    #[test]
    fn update_pull_rejects_invalid_fields_same_as_create() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let mut edit = edit_input_from(&p, false);
        edit.quantity = 0;
        assert!(update_pull_impl(&conn, p.id, &edit).is_err());
    }

    #[test]
    fn update_pull_via_edit_form_can_mark_transfer_done() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let edit = edit_input_from(&p, true);
        let updated = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert!(updated.transfer_done);
        assert!(updated.transfer_done_at.is_some());
    }

    #[test]
    fn update_pull_preserves_transfer_done_at_when_resaving_without_changing_the_checkbox() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let done = set_pull_transfer_done_impl(&conn, p.id, true).unwrap();
        let stamp = done.transfer_done_at.clone().unwrap();

        // Re-save the full edit form with transfer_done still true and some
        // unrelated field changed - the timestamp must not move.
        let mut edit = edit_input_from(&done, true);
        edit.more_info = Some("called buyer to confirm".to_string());
        let resaved = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert!(resaved.transfer_done);
        assert_eq!(resaved.transfer_done_at, Some(stamp));
    }

    #[test]
    fn update_pull_clears_timestamp_when_transfer_done_is_switched_back_off() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let done = set_pull_transfer_done_impl(&conn, p.id, true).unwrap();
        assert!(done.transfer_done_at.is_some());

        let edit = edit_input_from(&done, false);
        let reverted = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert!(!reverted.transfer_done);
        assert!(reverted.transfer_done_at.is_none());
    }

    // ---- transfer done quick action ------------------------------------------

    #[test]
    fn set_pull_transfer_done_stamps_timestamp_on_first_true() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let updated = set_pull_transfer_done_impl(&conn, p.id, true).unwrap();
        assert!(updated.transfer_done);
        assert!(updated.transfer_done_at.is_some());
    }

    #[test]
    fn set_pull_transfer_done_clears_timestamp_when_set_back_to_false() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        set_pull_transfer_done_impl(&conn, p.id, true).unwrap();
        let reverted = set_pull_transfer_done_impl(&conn, p.id, false).unwrap();
        assert!(!reverted.transfer_done);
        assert!(reverted.transfer_done_at.is_none());
    }

    #[test]
    fn set_pull_transfer_done_does_not_restamp_when_already_true() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let first = set_pull_transfer_done_impl(&conn, p.id, true).unwrap();
        let stamp = first.transfer_done_at.clone().unwrap();
        let second = set_pull_transfer_done_impl(&conn, p.id, true).unwrap();
        assert_eq!(second.transfer_done_at, Some(stamp));
    }

    #[test]
    fn set_pull_transfer_done_rejects_a_missing_pull() {
        let conn = test_conn();
        assert!(set_pull_transfer_done_impl(&conn, 999_999, true).is_err());
    }

    // ---- paid (2.31.0) --------------------------------------------------------

    #[test]
    fn create_pull_defaults_paid_to_false() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        assert!(!p.paid);
        assert!(p.paid_at.is_none());
    }

    #[test]
    fn set_pull_paid_stamps_timestamp_on_first_true() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let updated = set_pull_paid_impl(&conn, p.id, true).unwrap();
        assert!(updated.paid);
        assert!(updated.paid_at.is_some());
    }

    #[test]
    fn set_pull_paid_clears_timestamp_when_set_back_to_false() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        set_pull_paid_impl(&conn, p.id, true).unwrap();
        let reverted = set_pull_paid_impl(&conn, p.id, false).unwrap();
        assert!(!reverted.paid);
        assert!(reverted.paid_at.is_none());
    }

    #[test]
    fn set_pull_paid_does_not_restamp_when_already_true() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let first = set_pull_paid_impl(&conn, p.id, true).unwrap();
        let stamp = first.paid_at.clone().unwrap();
        let second = set_pull_paid_impl(&conn, p.id, true).unwrap();
        assert_eq!(second.paid_at, Some(stamp));
    }

    #[test]
    fn set_pull_paid_rejects_a_missing_pull() {
        let conn = test_conn();
        assert!(set_pull_paid_impl(&conn, 999_999, true).is_err());
    }

    #[test]
    fn paid_and_transfer_done_never_touch_each_other() {
        // The reason `paid` is its own column rather than a second meaning for
        // `transfer_done`: "transferred but not paid" has to be expressible,
        // and neither quick action may disturb the other's timestamp.
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();

        let transferred = set_pull_transfer_done_impl(&conn, p.id, true).unwrap();
        assert!(transferred.transfer_done && !transferred.paid);
        assert!(transferred.paid_at.is_none());
        let transfer_stamp = transferred.transfer_done_at.clone().unwrap();

        let paid = set_pull_paid_impl(&conn, p.id, true).unwrap();
        assert!(paid.paid && paid.transfer_done);
        assert_eq!(
            paid.transfer_done_at,
            Some(transfer_stamp.clone()),
            "paying must not re-stamp the transfer"
        );

        // ...and flipping payment back off leaves the transfer alone.
        let unpaid = set_pull_paid_impl(&conn, p.id, false).unwrap();
        assert!(!unpaid.paid && unpaid.transfer_done);
        assert!(unpaid.paid_at.is_none());
        assert_eq!(unpaid.transfer_done_at, Some(transfer_stamp));
    }

    #[test]
    fn update_pull_via_edit_form_can_mark_paid() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let mut edit = edit_input_from(&p, false);
        edit.paid = true;
        let updated = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert!(updated.paid);
        assert!(updated.paid_at.is_some());
        assert!(!updated.transfer_done);
    }

    #[test]
    fn update_pull_preserves_paid_at_when_resaving_without_changing_the_checkbox() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let paid = set_pull_paid_impl(&conn, p.id, true).unwrap();
        let stamp = paid.paid_at.clone().unwrap();

        let mut edit = edit_input_from(&paid, paid.transfer_done);
        edit.more_info = Some("changed something else".to_string());
        let resaved = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert!(resaved.paid);
        assert_eq!(resaved.paid_at, Some(stamp));
    }

    #[test]
    fn update_pull_clears_paid_at_when_payment_is_switched_back_off() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let paid = set_pull_paid_impl(&conn, p.id, true).unwrap();
        assert!(paid.paid_at.is_some());

        let mut edit = edit_input_from(&paid, paid.transfer_done);
        edit.paid = false;
        let reverted = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert!(!reverted.paid);
        assert!(reverted.paid_at.is_none());
    }

    #[test]
    fn one_edit_form_save_can_flip_both_checkboxes_at_once() {
        // Both stamps come from the same UPDATE, so this is the case where a
        // single-flag rule written twice would have been easiest to get wrong.
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let mut edit = edit_input_from(&p, true);
        edit.paid = true;
        let updated = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert!(updated.paid && updated.transfer_done);
        assert!(updated.paid_at.is_some() && updated.transfer_done_at.is_some());
    }

    // ---- delete ---------------------------------------------------------------

    #[test]
    fn delete_pull_removes_it() {
        let conn = test_conn();
        let p = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        conn.execute("DELETE FROM pulls WHERE id = ?1", [p.id]).unwrap();
        assert!(fetch_one(&conn, p.id).is_err());
    }

    // ---- bulk delete (2.0.28) ---------------------------------------------

    #[test]
    fn bulk_delete_pulls_removes_every_selected_id() {
        let mut conn = test_conn();
        let a = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();
        let b = create_pull_impl(&conn, &base_input("Maria"), false).unwrap();
        let c = create_pull_impl(&conn, &base_input("Peter"), false).unwrap();

        let result = bulk_delete_pulls_impl(&mut conn, &[a.id, b.id]).unwrap();

        assert_eq!(result.deleted_ids, vec![a.id, b.id]);
        assert!(result.skipped.is_empty());
        assert!(fetch_one(&conn, a.id).is_err());
        assert!(fetch_one(&conn, b.id).is_err());
        assert!(fetch_one(&conn, c.id).is_ok(), "an unselected pull must survive");
    }

    #[test]
    fn bulk_delete_pulls_reports_a_missing_id_as_skipped_not_as_a_failure() {
        let mut conn = test_conn();
        let a = create_pull_impl(&conn, &base_input("Jano"), false).unwrap();

        let result = bulk_delete_pulls_impl(&mut conn, &[a.id, 999_999]).unwrap();

        assert_eq!(result.deleted_ids, vec![a.id]);
        assert_eq!(result.skipped.len(), 1);
        assert_eq!(result.skipped[0].id, 999_999);
    }

    // ---- notes (2.118.0) ---------------------------------------------------

    #[test]
    fn notes_are_stored_apart_from_more_info_and_edited_on_their_own() {
        let conn = test_conn();
        let mut input = base_input("Bighorn");
        input.more_info = Some("hemlock@icloud.com".to_string());
        input.notes = Some("Paid in cash\nCall before the transfer".to_string());
        let p = create_pull_impl(&conn, &input, false).unwrap();
        assert_eq!(p.more_info.as_deref(), Some("hemlock@icloud.com"));
        assert_eq!(p.notes.as_deref(), Some("Paid in cash\nCall before the transfer"), "line breaks are kept");

        let mut edit = edit_input_from(&p, false);
        edit.notes = Some("Paid".to_string());
        let p = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert_eq!(p.notes.as_deref(), Some("Paid"));
        assert_eq!(p.more_info.as_deref(), Some("hemlock@icloud.com"), "editing the note leaves more info alone");

        edit.notes = Some("   ".to_string());
        let p = update_pull_impl(&conn, p.id, &edit).unwrap();
        assert_eq!(p.notes, None, "a blank note is no note");
    }

    #[test]
    fn a_pull_is_found_by_its_note() {
        let conn = test_conn();
        let mut input = base_input("Mia");
        input.notes = Some("owes for two pulls".to_string());
        let p = create_pull_impl(&conn, &input, false).unwrap();
        create_pull_impl(&conn, &base_input("Tom"), false).unwrap();

        let found = list_pulls_impl(&conn, Some("owes".to_string()), None, None, None, None).unwrap();
        assert_eq!(found.iter().map(|x| x.id).collect::<Vec<_>>(), vec![p.id]);
    }

    #[test]
    fn an_input_without_notes_still_reads() {
        // An older frontend (or the other computer's) sends no `notes` key.
        let input: PullInput = serde_json::from_value(serde_json::json!({
            "buyerName": "Ann", "eventName": "Show", "quantity": 1, "priceCents": 100, "currency": "EUR"
        }))
        .unwrap();
        assert_eq!(input.notes, None);
    }

    #[test]
    fn bulk_delete_pulls_rejects_an_empty_selection() {
        let mut conn = test_conn();
        let err = bulk_delete_pulls_impl(&mut conn, &[]).unwrap_err();
        assert!(matches!(err, AppError::Validation(_)));
    }
}
