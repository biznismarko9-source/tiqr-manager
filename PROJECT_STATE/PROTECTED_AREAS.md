# Protected areas - notes for future sessions

Moved here from the old root-level `PROTECTED-AREAS-NOTES.md` (same
content, same convention, just relocated so all three state files live
together per the TIQR development protocol - see `CURRENT_STATE.md` and
`KNOWN_BUGS.md` in this same folder). A running checklist of things in
this codebase that are easy to break, or easy to forget, when touching
the areas they cover - not a changelog (see `CHANGELOG.md` for that going
forward, or the `REDESIGN-*-REPORT.md` / `*-REPORT.md` files in
`history/` for the detailed per-release history), just traps worth knowing
about before working here again. New entries go at the top, dated by the
version that found them.

2026-09-01 reconciliation note: this file merges two parallel copies that
grew independently in different sessions after 2.0.80 - the dated,
version-tagged entries below (2.1.6 through 2.2.0) came from the session
that built Finance/Price-Checker/Market-Analysis; the undated "Long-standing
invariants" section at the bottom came from a separate session's own
bootstrap of this same file, written from first-hand knowledge of the
older financial/orders/Sheets-sync code that the 2.1.x/2.2.0 work never
touched (so it never needed writing about there). Both halves are real and
current - nothing here is superseded, they just cover different areas.

## 2.118.0 - pull notes, Pull Detail, the note mark

* **A sheet sync must pass a pull's note through.** The Pulls sheet has no
  Notes column, so `pulls_sheet_sync`'s update builds `PullEditInput` with
  `notes: pull.notes.clone()` - the same rule as `paid` (2.31.0). Any new
  writer of `PullEditInput`/`PullReceivedEditInput` must do the same, or a
  sync silently wipes the note typed in the app.
* **`notes` is not `more_info`.** `more_info` says where the tickets go (an
  email); `notes` is free text. New Pull's column was headed "Notes" while
  writing `more_info` from 2.45.0 to 2.118.0 - old pulls carry remarks in
  `more_info`, which is expected, not a bug to migrate.
* **`NoteMark` draws nothing for an empty note** and never changes a row's
  height, which is why lists can carry it without funding a column (the
  2.64.0 rule). Put it beside a name or code inside a `flex min-w-0` wrapper
  with the text `truncate`, or a long name pushes it out of the cell.
* **`SaleGroup.notes` is one note, `noteCount` says if there are more.** A
  group's lines can differ once a line is edited; the list's tooltip adds
  "+N more" and Sale Detail shows the common note in its card and marks the
  lines that differ. Do not join notes in SQL with GROUP_CONCAT(DISTINCT):
  it allows no separator, so notes would run together.
* **Pull Detail ticks Paid/Transferred through the same two commands as the
  list's dots** - the timestamp rule lives in `pulls::stamp_sql` only.

## 2.117.0 - Web access (src-tauri/src/web_access.rs, src/web/)

- **127.0.0.1 only.** The internet reaches it through a tunnel on the same
  computer. Never bind another address, and never make a request through
  without a token: only `/api/health`, the web screens and Firebase's
  sign-in pages are answered without one.
- **A token is the open account or nothing.** `verify_token` checks RS256,
  Google's key, aud/iss, expiry and issue time, then `sub` against
  `note_signed_in` - set only by `switch_active_database`. A browser's
  `switch_active_database` for another uid is refused, so a valid sign-in of
  someone else can never open their database on the server.
- **A command that writes a file, opens a window or runs the window's own
  loops goes into `BLOCKED`**, with its reason. The test
  `every_refused_command_is_a_command_this_app_has` catches a renamed one;
  nothing catches a NEW one that should be refused - add it when adding the
  command.
- **The sign-in pass-through stays this narrow**: `/__/auth/` and
  `/__/firebase/` only, Firebase's own host only, no cookies either way
  (this address's cookies are Cloudflare Access's), a header allowlist each
  way, and no `protect` headers on those answers (TIQR's page frames
  Firebase's iframe, so `X-Frame-Options: DENY` there breaks sign-in).
- **Browser tabs never run the server's loops**: live sync, mail share and
  the mail reader start only where `IS_WEB` is false. Two tabs running them
  beside the server's window would send every change twice and fight over
  the mail lease.
- **The CSP** (`web_access::CSP`) allows apis.google.com scripts and the
  firebaseapp.com frame for Firebase Auth; a change to the sign-in needs a
  check in a real browser, not just the tests.
- **The phone layout is below `md` only.** The desktop window cannot get
  that narrow (1080 px minimum), and the phone block in `index.css` (the
  848 px table minimum, the two-column figures, the sideways rows) must stay
  inside its media query so the desktop app does not change.

## 2.116.1 - event pictures removed

- **Migration 047 stays registered in `db.rs`**, before 048. A file that
  already ran it must keep finding it there; 048 is what takes the pictures
  out (drops `artwork_lookups`, empties `event_artworks`, clears its live
  sync bookkeeping and the `event_artwork_auto` setting).
- **`event_artworks` stays as an empty table** until no computer runs
  2.116.0. A 2.116.0 Drive merge walks its own MERGE_TABLES, and
  `merge_one_table` stops the whole merge on a table the copy does not have
  ("has no uid on one of the two machines"). Dropping it later is a new
  migration of its own.
- **048 drops the table's triggers before it empties it**, so emptying
  leaves no tombstones and queues nothing for live sync: this computer's
  pictures go, and the other computer's go when it runs 048 itself.
- **`live_sync::RETIRED_TABLES`**: a document for a table this version no
  longer keeps is set aside as unchanged, not counted as a conflict. A table
  taken out of MERGE_TABLES while an older version may still send it goes
  there too.

## 2.116.0 - diagnostics, atomic migrations (its event pictures: see 2.116.1)

- **No network under the database lock, and none on the window's thread**
  (`detect_event_categories`): read, let go, ask, then lock again to write -
  and write only what is still true (`category_id IS NULL`).
- **`db::apply_migrations` wraps each migration with its record in one
  transaction** - except a migration holding its own `BEGIN TRANSACTION`
  (004, 017, 020, 027-030), because SQLite has no nested BEGIN. A new
  migration should not carry its own BEGIN; it gets one.
- **Every log line goes through `diag::redact`**, and the panic hook must
  never wait for a lock (`try_lock`) - the panic may have happened while
  that same thread was writing.
- **Escape is decided once per key press** (`ui.tsx`, `listenForEscape`):
  one listener per dialog closed the top dialog, React re-drew between
  listeners, and the next one found itself on top and closed too.

## 2.115.1 - a sale's row and seats are a spoiler

- **Escape first, then wrap in `||`** (`seat_lines`). A row or seat that
  carries `||` must never close the spoiler early - the test
  `hidden_seats_keep_the_section_in_sight_and_nothing_can_close_the_spoiler`
  holds that.
- **`DiscordSaleConfig` defaults to hiding** - a config without the block
  (every config before 2.115.1) hides. Keep the default on its own
  `Default` impl: the derived `Default` of `DiscordChannelConfig` calls it.

## 2.115.0 - one Gmail reader for two computers; pictures keep their place

- **Only the lease holder reads Gmail; a follower's reader stands by**
  (`mail_sync::following`). Whatever goes wrong with Firebase - refused,
  unreachable, the daily limit - the session goes `solo` and this computer
  reads Gmail itself. Never leave a computer standing by on a lease nobody
  renews: `FOLLOWING_FOR_MS` must stay longer than the tick, and `stop()`
  must turn following off.
- **"Lately" is measured by this computer's own clock against what it saw
  change** (`seeLease`, `presentUntil`) - never by comparing the other
  computer's server timestamp with local time, except for the 15-minute
  "abandoned" rule and a cursor's first look. Two clocks that disagree must
  never have both computers taking the lease in turns.
- **A batch is stored, the cursor moved, the batch deleted - in that order**,
  and a batch that can never be stored is deleted too. Nothing may pile up
  in Firestore: stop-and-wait per follower, one batch in flight.
- **What travels is what Gmail gave** (`SharedMail`) plus the extract text.
  Never a category, an OTP code as such, a local move, a record. The
  receiving side re-checks every field (`checked`) and reads each message
  itself; it never announces "mail arrived" on Discord.
- **A follower's first cursor is written down once** (`first_cursor` via
  `cursor`) - computing it again later could skip mail. A mailbox that is
  not read through starts from the beginning.
- **firestore.rules must be published by hand** for any of this to work;
  the app says so ("Firebase refused - publish the new firestore.rules").
- **Pictures: a wanted picture keeps its token** in the kept body even when
  it did not come, and `mail_bodies.images` (v2) says where each comes from
  - that is what lets `kept_view` try again. Pictures are fetched by TIQR
  only, never by the message's frame.
- **The Delete key only ever moves a message to the Trash** - never in the
  Trash, never "Delete forever".
- **No BigInt in the frontend** (`mailShareCore.ts::leaseId` is two 32-bit
  halves): the Mac build targets Safari 13, and `vite build` fails on a
  BigInt literal.

## 2.114.3 - the mail reader is a thread; reading progress is precious

- **The reader runs in the backend** (`mail_sync::start_reader`), not on a
  window timer: a webview slows its timers while minimised or covered, and
  the reading went with them. Keep the pacing in `next_after` and test it
  there; Layout.tsx only starts, wakes, holds and republishes. Never start a
  second loop that calls `run_once` - `RunGuard` would make the two take
  turns and each would think the other is "already running".
- **Only another mailbox resets where reading has got to** - in BOTH
  merges (`live_sync::settings_apply` and `shared_settings::merge_from_remote`).
  A newer mute, folder, rule or reader choice is the same mailbox.
- **A set-aside folder is not done for good**: `retry_set_aside` walks it
  again after `SET_ASIDE_RETRY_SECS`. It still counts as done in between, so
  the reader does not spin on a folder it cannot list.
- **Gmail's total is Gmail's own number** (`messagesTotal`), sent mail
  included - never an estimate of what TIQR will read, and a totals-only
  profile read must never move `last_history_id`.

## 2.114.2 - Given pulls' Earned bar is an overall figure

- **Earned / Paid / Outstanding count every pull the search, platform and
  dates select** - Active and Completed together, any transfer state. The
  tab and the Status filter narrow only the table (`visiblePulls`). Do not
  move the Status filter back into `api.listPulls` (`transferDone`): the bar
  would quietly start following it.
- **Fees in different currencies are never added together or converted**
  (`feeTotals`, one amount per currency, biggest first), the same rule as
  Received's *Sold for*.

## 2.114.1 - what a received pull sold for

- **"Sold for" is read, never stored.** `pulls_received::attach_sold`
  computes it on every read from the linked order's tickets and their
  sales that are not refunded - the same rule as
  `orders::fetch_sales_summary` (Order Detail's Revenue). Keep the two
  rules the same, and keep it one grouped query for a whole list, never one
  per row.
- **Currencies are never added together or converted** - one `SoldTotal`
  per currency. The cell lets two amounts wrap onto a second line rather
  than truncate money.
- **The Received table's colgroups are now 8 (narrow) and 9 (wide)
  columns.** *Sold for* was funded from Event; both still sum to what they
  summed to before (99.999, the rounding of the original percentages).

## 2.114.0 - compact Discord messages, the Promotions cleanup

- **A Discord message is a title and a few whole lines.** No field grid;
  the mail description is built line by line under 1500 characters so a
  spoiler is never cut. Personal details off means they are never sent
  (the preview shows dots), not merely unspoilered.
- **The Promotions cleanup never moves mail by itself.** `scan_promotions`
  only records J/K/? per message (`mail_ai` task `triage`); only marko's
  click trashes, into TIQR's restorable Trash. Starred, marketplace,
  recognised, code-carrying and moved mail is kept by rule and never sent to
  the AI; only the sender's domain, the subject and 140 characters of the
  preview are sent.
- **Select all is the whole folder** (`list_mail_folder_ids`), so bulk
  actions must stay transactional and chunked (thousands of ids).

## 2.113.1 - table cells, row lines, the Discord logo, key details, link downloads, mute, stars

- **`overflow-wrap: anywhere` belongs to `table-fixed` tables only.** In an
  auto-layout table it lets the browser size a column to one letter
  (Finance Transactions showed "B iz ni s"). `index.css` scopes it with
  `table:not(.table-fixed) ... { overflow-wrap: break-word }`. A new list
  should be `table-fixed` with a `<colgroup>`, like every other list.
- **One line between rows.** `.table-shell`/`.table-flush` rows draw their
  own inset bottom line; the `divide-y` border Tailwind adds on the tbody is
  neutralised there (`border-top-width: 0`). Two lines per boundary on half
  pixels rendered unevenly ("random biela ciara"). Keep 11px cells at
  `leading-4` so rows stay whole pixels.
- **The Discord logo comes from raw.githubusercontent.com** (`main/docs/
  tiqr-logo.png`), not GitHub Pages, which is not enabled for the repository.
  Moving or renaming `docs/tiqr-logo.png` breaks every message's logo.
- **Key details never guess** (`mail_facts.rs`): a value only beside a label
  the mail wrote, or from a sentence that asks to send tickets to an
  address. No AI. A person's details are `private` - dots in TIQR until
  clicked, `||spoilers||` in Discord; a Discord field or preview must never
  be cut inside a spoiler (whole lines only, dots past the length cap).
- **Muting hides, never drops or misses a record.** A muted sender's mail is
  still downloaded and kept; `muted_sql` must keep excluding the record
  categories (sale, purchase, payout, refund, cancellation, event update,
  order status) and must only ever contain values `mute_target` checked.
  Shared mailbox domains (gmail.com...) cannot be muted whole.
- **Read and star state: Gmail's CHANGES win, Gmail's state does not.** The
  history's UNREAD/STARRED transitions are applied (`gmail_changed`); a
  folder walk never undoes a star or unstar set in TIQR (`starred_here`).
  TIQR never writes to Gmail - the scope stays `gmail.readonly`.
- **A link is downloaded only by Rust, with the picture rules**
  (`download_mail_link`): public addresses, ports 80/443, every redirect
  checked, pinned resolve, 25 MB. Never from Spam or Trash. The URL is never
  logged. A web page is never kept as a file - it opens in the browser.

## 2.113.0 - the mail reader's two walls, secrets out of the database, the release zip

- **A message's HTML reaches the screen only through BOTH walls.** Rust
  cleans it (`mail_view.rs::builder`, ammonia: no script, handler, form,
  frame or object; `a href` only http/https/mailto; an `img src` survives
  only as a `tiqr-img:<sha>` token for a picture TIQR copied itself), and
  the screen shows it only inside `MailHtmlFrame`'s iframe:
  `sandbox="allow-same-origin"` WITHOUT `allow-scripts`, document from
  `lib/mailText.ts::readerDocument` with the CSP meta first
  (`default-src 'none'; img-src data:`). Never render mail HTML with
  `dangerouslySetInnerHTML`, never add `allow-scripts` or `allow-popups`,
  and never loosen the CSP to let the frame fetch anything - pictures are
  fetched by Rust (`fetch_remote_image`: public IPs only, pinned resolve,
  manual redirects, raster sniffed, size caps). `allow-same-origin` is
  there only so the parent can measure the frame and catch its clicks;
  with no script allowed inside, the frame cannot reach the app.
- **Links open only through `MailReader`'s `onLink`** (http/https/mailto,
  confirm on a text/target mismatch or in Spam/Trash). `<base
  target="_blank">` plus the sandbox (no popups) means an uncaught click
  does nothing - keep both.
- **Attachments:** what a file IS comes from its bytes (`sniff_kind`), not
  its name or declared type. Open only `pdf | image | text | office` and
  never a `dangerous_extension`; HTML/SVG previews as text. Previews build
  a Blob with the sniffed type (`previewType`), never the declared one.
- **The AI helper runs only on a click**, the email is data inside
  `<email>` tags (tags neutralised), input capped, answers kept in
  `mail_ai`. Do not add a background or automatic AI call in Mail without
  marko asking - "čo najmenej usagu".
- **Credentials live in `<stem>.secrets.json`** (`secrets.rs`), not in the
  database: the Gmail refresh token and scope, the Google sign-in token,
  the Anthropic key. `adopt_from_database` moves any it finds on every open,
  account switch and restore (secure_delete). A new credential goes through
  `secrets::get/set`, never `set_setting`, or it lands in the Drive copy,
  restore points and live sync again. `settings.rs`'s generic get/set serve
  screen preferences only (`is_screen_preference`).
- **Records from mail are made on ONE computer** (`mail_records_computer`,
  shared) and only for mail after `mail_auto_<kind>_since` (per computer;
  absent = "from now"). Both are what stop a second computer, or switching
  Automatic on, from creating records out of old mail.
- **The release zip is three things** - `1-CLICK-UPDATE.bat`,
  `AKO-ZACAT.txt`, `tiqr-manager/` (the repository + `release.ps1`). The
  `.bat` runs `tiqr-manager\release.ps1`; anything at the zip's top never
  reaches the repository. The deletion guard runs AFTER `git add -A` on
  `git diff --cached --name-status -M`, so a move (234 files into
  `history/` in this release) is a rename, not a deletion. Moving it back
  before `git add` would stop every release that moves files.

## 2.112.0 - live sync's invariants (commands/live_sync.rs, lib/liveSyncSession.ts)

* **The list of tables that travel is `cloud_merge::MERGE_TABLES`, and only
  that.** `live_sync::install_triggers` builds three triggers per table from
  it at every start (dropped and recreated, so the update trigger's column
  list is always current). A table added there travels both ways; a table
  that is not there never does.
* **The triggers capture once `sync_control.seeded_at` is set, on or off.**
  Off only stops SENDING. Never make them stop at `enabled = 0`: turning live
  sync back on relies on the outbox holding what changed meanwhile, stamped
  when it changed - there is no second seed.
* **`applying = 1` means "not an edit made here"** and silences the insert and
  update triggers: `live_sync::apply` and `cloud_merge::merge_attached` set
  it. Deletions are captured even then, on purpose (cascades, name-matched
  lookups). Anything else that writes rows that are NOT marko's own edits -
  a future import from the other computer - must set it too, or it is sent
  on stamped "now" and beats a newer edit made over there.
* **The version of a record is its hybrid clock `h`, then the device id.**
  The same rule is in three places that must agree: `apply_doc` (Rust),
  `replaces` (lib/liveSyncCore.ts) and `replacesStored` (firestore.rules).
  A deletion beats any edit and is replaced only by a deletion - in all three.
* **The device id lives in `<db>.device` next to the database, never in it.**
  A Sync down copies the whole database file; an id inside it would make two
  computers take each other's changes for their own.
* **References travel as uids** (`{"$ref": uid}`), never local ids - including
  `sheet_alerts.row_id`, which has no foreign key (`SOFT_REFS`). A new column
  pointing at another record WITHOUT a foreign key must be added there.
* **The Gmail credential never goes to Firestore** (`NOT_LIVE`). Do not add a
  secret to a shared settings group without adding it there too.
* **A whole-database replacement pauses live sync** (`backup::perform_restore`
  -> `pause_after_restore`). Every restore path goes through it; a new one
  must too, or the restore undoes itself within seconds.
* **Firestore layout and rules go together.** `users/{uid}/rows|parts|
  settings|devices`; a new field on a row document must be added to
  `validRow`'s `hasOnly` list in firestore.rules, AND marko must publish the
  rules again. Check it with `scripts/live-sync-emulator-check.ts`.

## 2.110.0 - the mail cache is its own file, and it is locked

`mail_messages`, `mail_processing_log`, `mail_sync_state`, `mail_labels`,
`mail_fetch_queue`, `mail_sync_sections`, `mail_section_seen`,
`mail_deleted` and `mail_lock` live in `<main>.mail.sqlite3`, ATTACHED to
the live connection as schema `mail` (`mail_store.rs`). Only
`db::open_live_connection` attaches it; a backup being checked or the other
machine's downloaded copy is opened with `open_connection` and never sees it.

* **No numbered migration may touch a cache table again.** Those run on the
  downloaded remote copy too, which has no `mail`. A cache schema change is
  a new `PRAGMA mail.user_version` step in `mail_store::ensure` -
  `SCHEMA_V1` (2.110.0), `SCHEMA_V2` (2.111.0). A released step is never
  edited, only followed by the next.
* **Unqualified SQL is fine; CREATE is not.** Lookups fall through `main`
  to `mail`; a `CREATE TABLE` without `mail.` lands in `main`.
* **The lock is a trigger** (`mail_messages_locked`). The only unlock is
  `mail_store::with_delete_unlocked`, used by `delete_forever_impl` alone.
  Never add a second caller; "the user can lose mail" is the bug marko asked
  this to make impossible ("aby tie maily nemohli len tak zmiznut").
* **Writes to `mail` never set `LOCAL_DIRTY`** (`db::counts_as_user_change`).
  Mail arriving every second must not push the main file every second.
* `mail_rules` and `mail_senders` are CONFIG and stay in `main`.

## 2.111.0 - the reading engine's invariants (commands/mail_sync.rs)

* **The lanes are by what a message IS, not its age**: new mail (0), every
  starred message (10), every message in his own labels (20), and only then
  the backlog (30-80: Important, Finances, Inbox, Promotions, Spam, Trash -
  marko's 2.110.0 order kept INSIDE the backlog). A year-old star comes
  before yesterday's ordinary mail. Starred and labels are label walks with
  no date and no filter in them. Renumbering the lanes needs a mail schema
  step that renumbers queued ids and walk tiers too (SCHEMA_V2 did).
* **The queue keeps the order, not the discovery.** One id, one row
  (`provider_message_id` is the key); `enqueue` only ever moves an id UP to a
  better lane, recording where it was found (`source`). Walks find in lane
  order, but a later walk's ids are often queued while an earlier lane is
  still downloading - `peek`'s `ORDER BY priority, seq, id` is what keeps a
  label ahead of the history then. The end-to-end test against the fake
  Gmail is built so only the queue can get that right.
* **All new mail is lane 0**, promotions and spam included (drafts, chats
  and sent-only mail are not read at all). The history is read every
  `HISTORY_EVERY_SECS` while there is work, so new mail never waits for a
  long first read.
* **Never drop a queued message.** A failure counts against a message only
  while Google answered for the rest of its batch (`store_fetched`); it then
  steps aside (`next_attempt_at`, 30 s doubling) and after `MAX_ATTEMPTS` is
  parked and retried every 6 h. Until 2.111.0 the fifth failure deleted it,
  and a finished folder is only walked again after history expires.
* **Only due ids count** - for `LOW_WATER`, for "more waiting", for runs to
  chain. Counting parked ids would stop the walks, or spin every 250 ms.
* **A 403 is read for its reason.** `userRateLimitExceeded` /
  `rateLimitExceeded` is a rate limit (keep the batch, pause every worker),
  not a refusal. Run-level waits grow per run in a row (`*_streak` in
  `mail_sync_state`), with jitter, never below Google's `Retry-After`.
* **A run that reached nothing waits** (30 s doubling to 2 min) and says
  "Could not reach Gmail" - never chains against a dead connection.
* **Lost history (404 or 400) re-anchors and walks everything again, at most
  once an hour** (`walks_reset_at`). A page listed in that same run is NOT
  applied - it would carry the thrown-away walk on.
* **One run, one transaction** (`apply_committed`). Automatic's records get a
  savepoint each, and their Discord messages go out after the commit - never
  a network call with the transaction open.
* **Never swallow a listing error with `unwrap_or_default`.** That is how
  2.109.0's starred listing could fail and silently queue nothing.
* **The checkpoint and walks never travel between machines** - they are in
  the mail file. Sharing one cursor is how mail stops on one of them (the
  reason migration 040 gave, still true).
* A folder Gmail refuses on its FIRST page is set aside (`skip_walk`), never
  restarted in a loop - it would hold up every folder after it.
* **The status never guesses a total.** Lane counts are what is queued;
  "discovering" says more may come (the screen shows `N+`).

## 2.110.0 - a folder is defined in ONE place

`commands/mail.rs::folder_expr` is the only definition of what a folder
holds. Lists render it per row (`row_atom`), counts render it over a
materialised row (`count_atom`). Never filter a folder in the frontend again:
2.107.0-2.109.x filtered the newest 200 rows in the browser (the backend
silently capped a request for 2 000 at 200), which is why Starred and the
labels looked empty.

## 2.110.0 - shared settings are newest-wins, automation is not shared

`commands/shared_settings.rs`: the mail group (connection, rules, senders,
filter, scope, retention, interval) and the notifications group travel
through the cloud merge, whole, newest stamp wins, deletions included.
Every write to one of those keys must call `shared_settings::touch`, or it
never reaches the other computer. `mail_auto_*` must never join a group:
two computers on Auto would each create the same record from one email.

## 2.64.0 - a currency column holds a CODE, and two things enforce that

marko's Dashboard was offering "Convert to EUR: € (2)". Converting euros into
euros is not the damage. Every money total on that screen is computed for ONE
currency, so two orders - and their tickets, and their sales - were being left
out of his figures entirely. **Money he owns was invisible.**

The cause was literal: the column held the SYMBOL. Every test in the app asks
"is this 'EUR'?" and `€` is not `EUR`.

`fx::normalize_currency` already existed, and its own doc comment describes
this exact bug being found once before **in the conversion path** and fixed
there. The other half was never done. 2.64.0 does both halves:

- **migration 039** normalises the rows already written, in all fourteen
  tables that carry a currency;
- **`create_order` and `update_order` normalise on the way in**, so a new one
  cannot be written dirty.

**Neither is sufficient alone. Do not remove one without the other.** The
migration cleans history; the guard stops it repeating. A future session that
deletes the guard as "redundant" re-opens the hole the moment marko edits an
order's currency by hand.

The symbol map in the migration is **copied from `normalize_currency`** so the
two cannot drift. `kr` is deliberately absent from both: Swedish, Norwegian and
Danish all use it, and picking one would be guessing about somebody's money.

## 2.64.0 - Listings is gone from the UI, the data is not

marko: *"v events su 3 zlozky, overview, listings, sales, odstran listings"*.
Event Detail now has two tabs.

What went: `ListingsTab`, `ListingsBulkBar`, `TicketListingFormModal` and their
module constants, about 1,135 lines, all of which lived only in that file.

**What stays, deliberately:** the `ticket_listings` table, migration 022, all
seven Rust commands, and the **"Listing price" column on Order Detail**, which
still reads that data. Same call as the Sheets removal in 2.61.0 - he asked for
the section, not for the records. Dropping the table is a separate decision and
a separate migration, and it needs his word.

## 2.64.0 - adding a column to a table means paying for it out of another

Order Detail and Sale Detail gained an Event date column. Every one of those
tables has TWO colgroups, narrow and wide, and this file's 2.6.0 entry says
their percentages are measured against real rendered data and must keep summing
to 100.

So the new column is funded, not appended:

- **Order Detail**: ten points straight out of Seat, which had 49% (narrow) and
  53% (wide) for strings like "409 · 56 · 23".
- **Sale Detail**: Seat only has 10% in the narrow table and cannot pay alone -
  the ten points come off Order, Profit, Delivery, Payout and the action
  column. The wide table takes them from Seat's 20%.

Both colgroups in both files still sum to exactly 100. If you add another
column, do the same arithmetic; do not let a table drift off 100.

## 2.63.0 - the brand ramp WAS changed, and here is the permission

The 2.6.0 entry below says never to touch `brand` without asking marko,
because a palette change was tried in 2.0.56 and rejected in production in
2.0.58. 2.63.0 changes it anyway, to `#7c5cf0`.

That is not the rule being ignored. He built the palette himself in a live
style picker running on his own figures, looked at six of them, and picked
this one by name along with the typeface, the corner radius, the density and
the chart shape. A choice made that way is stronger than an answer to a
question, and it is the thing 2.0.56 lacked.

**`brand-500` is his exact colour. `brand-600` is NOT.** 600 is the fill
under every `bg-brand-600` button and white text on `#7c5cf0` measures
4.45:1, just under AA. 600 is `#6e4ce4`, the same hue one step down, at
5.1:1. Do not "correct" 600 back to 500's value to make them match.

## 2.63.0 - the app now really loads a typeface, and it is a file

Until this version the `Inter` at the head of the Tailwind sans stack was
decoration: no `@font-face`, no bundled file, nothing fetched, so the app
rendered in whatever the system had. `src/index.css` said so itself.

Bricolage Grotesque is different. Two woff2 subsets live in
`src/assets/fonts/` and are declared at the very top of `index.css`, above
the `@tailwind` directives. Rules that follow from that:

- **Never swap those `url()`s for a Google Fonts link.** The app is offline
  by default. A link turns a cold start with no network into blank or
  fallback text, and adds an outbound call this app does not otherwise make.
- **Both subsets are needed.** latin alone loses c s z t d n l r with the
  hacek, which is most of written Slovak. Vietnamese was deliberately left
  out.
- The licence is OFL 1.1 and its text sits next to the files. It has to
  travel with them.

## 2.63.0 - the slate ramp is still the lever, and 400 is load bearing

The Noir repaint is almost entirely one ramp. Retuning `slate` is what turns
roughly 23k lines of already written `bg-slate-N` / `text-slate-N` /
`border-slate-N` neutral in one edit, exactly as the 2.6.0 entry describes.

`slate-400` kept the luminance it had (0.19) even though its hue changed.
That is deliberate: it is what `placeholder:text-slate-400` and every muted
label ride on, in BOTH modes at once. Lighten it and dark mode gains a
little while light mode drops below AA; darken it and the reverse. Leave its
brightness alone unless you are measuring both modes.

## 2.62.0 - a note's images belong to the NOTE, not to the block

`note_images.note_id` is what `list_note_images` filters on, and the block only
carries `{"k":"image","id":N}`. So:

- copying a **sub-tab** inside a note may keep the same ids - same note, same
  rows;
- copying a **note** may not. `duplicate_note` inserts its own `note_images`
  rows and rewrites the ids in every `blocks_json` (`remap_images`). Without
  that rewrite the copy renders "Obrázok sa nenašiel" for every picture in it,
  and it looks like data loss.

Anything else that ever creates a note from another note's pages has to do the
same thing. `remap_images` rewrites ONLY image blocks whose id is in the map
and leaves everything else byte-for-byte alone - keep it that way; it is the
only code in the app that rewrites a stored block body.

## 2.62.0 - the numbering of a `num` block is NOT stored

A numbered line knows it is numbered, not which number it is. `numberOf` counts
the unbroken run of `num` blocks above it at render time. Do not "fix" this by
writing the digit into the block: two lines could then disagree about who is
third, and every insert/move/delete would have to renumber the file.

The same holds for `w: "half"` - it says "half the column", not "column 1" or
"column 2". Which two blocks end up side by side is whatever the `flex-wrap`
row does with them. There is no grid and no slot, deliberately: a stored slot
would have to be repaired every time a block moves.

## 2.62.0 - the notes width slider is per-MACHINE and must stay out of the DB

`tiqr.notes.docWidth` in `localStorage`, read through a try/catch (private mode
and disabled storage both return/throw). It is a view preference, like the
`autoSyncLog` record: putting it in `notes` or `app_settings` would either sync
one machine's window size onto the other or need a migration. 2.62.0 shipped
with **no migration at all** and the next new one is still 039.

## 2.62.0 - three link kinds have no detail page, by decision

`link_href` sends **ticket** to `/orders/{order_id}`, **pull** to `/pulls` and
**finance** to `/finance`, because TIQR has no ticket, pull or finance detail
route (`App.tsx` - `/pulls` and `/finance` are list pages; `tickets` redirects).
This was flagged to marko rather than solved by inventing three pages. If those
routes are ever added, `link_href` is the single place to change - the chips
read `NoteLink.href` and know nothing else about where they go.

## 2.61.0 - the Sheets TABLES still exist and hold real data

The spreadsheet section was deleted from the app in 2.61.0, but
`note_sheets` / `note_columns` / `note_rows` / `sheet_alerts` are **still in
the database, still carry marko's data, and still sync**. Nothing reads them.

**Do not drop them as "cleanup".** He asked for the section to go, not for the
data to be destroyed, and that is not a distinction to decide on his behalf.
If it is ever really retired, the tables, their tombstone triggers and their
MERGE_TABLES entries go together in one migration, and only after he says so.

`commands::notes` (the spreadsheet) and `commands::alerts` are now unreferenced
by the UI. They are left registered, like the other orphaned commands.

## 2.61.0 - `note_links` has BOTH note_id and page_id, and they must agree

`page_id` says which sub-tab shows the link; `note_id` says which note owns it
and is what makes "every link on this note" one index lookup.

**Only the backend writes them, always together, with `note_id` derived from
the page.** `add_note_link` takes a `page_id` and looks the note up - it must
never accept both from the caller, or the two can disagree and a link ends up
listed under one note and shown on another note's tab.

Both are declared in MERGE_TABLES so both ids are translated on a merge.

## 2.61.0 - reordering renumbers the WHOLE set

`renumber` in `commands/notepad.rs` rewrites every position from 0 upward in
the order given, rather than swapping two rows.

A list that has ever had a row deleted has gaps in its positions. Swapping two
numbers across a gap silently moves something else. Whole-set renumbering ends
at 0..n-1 with no gaps and no duplicates whatever shape it started in.

`reorder_notes` deliberately does NOT bump `updated_at`: moving a note in a
list is not editing it, and the bump would reshuffle the very ordering being
set, since `updated_at` is the tiebreaker.

## 2.60.0 - `update_ticket_impl` CLEARS every field a caller omits

Its big UPDATE writes `section`, `row_label`, `tier`, `seat`, `ticket_type`,
`listing_price_cents`, `status`, `resale_status`, `delivery_status` and `notes`
unconditionally. A caller that does not send one **erases it**. That is the
existing contract and more than one path calls this.

So `restrictions` is written by its **own statement**, only when `Some`. Add a
new ticket field the same way unless every caller is known to send it - the
edit form is not the only one.

## 2.60.0 - restriction CODES are data, labels are not

`tickets.restrictions_json` holds short codes. Every label is in
`src/lib/restrictions.ts`. Renaming "Obmedzený výhľad" must stay a text edit,
never a data migration, and the same words must appear in Inventory, Sales and
the editor from one source.

`clean_restrictions` (Rust) and the UI both **keep unknown codes**. A newer
version adding one must not have it silently dropped by an older one after a
sync. Do not turn that into a validation error.

## 2.60.0 - the colgroups sum to 100 and must keep summing to 100

Inventory has THREE colgroups (7 / 6 / 8 columns, chosen by `isNarrow` and
`lockedStatus`) and Sales has TWO IDENTICAL ones. Widening a column means
taking the width from others in the same group.

Change one and change its twin: Sales' two colgroups are byte-identical on
purpose, and a table whose widths sum to 99 or 101 does not fail - it just
quietly stops lining up.

## 2.59.0 - an onCloseRequested listener OWNS closing the window

The moment a close-requested listener exists, Tauri stops closing the window
itself: the listener closes it after the handler resolves, and it does that
with `destroy()`.

Two consequences, both load-bearing:

1. **`core:window:allow-destroy` must stay in `capabilities/default.json`.**
   Without it the default path throws and **the app cannot be closed at all**.
2. **`preventDefault()` is called first and synchronously on every path**, and
   the handler always ends in an explicit `win.destroy()`. Letting a path fall
   through after an `await` hands closing back to machinery this code no longer
   controls.

The close-time push is wrapped in an 8 s `Promise.race` and swallows every
error. **Keep both.** What is not sent stays dirty and goes on the next launch;
a window that will not close is unrecoverable.

## 2.59.0 - sync deferral must ask about TYPING, not about focus

`busyEditing()` decides whether an automatic pull/merge waits. It used to
return true for any focused `<textarea>` or `<select>`.

2.58.0's notes editor is made of textareas, so that one line made automatic
sync defer forever whenever a note was open - which reads as "sync is broken",
not as "sync is being polite". It now asks whether there is unsaved TYPING.

**If a new editor is added, check this function against it.** The rule is the
question, not the tag list: is there something a reload would destroy?

## 2.59.0 - automatic sync is launch + close, on purpose

No timer. marko asked for exactly this, and the trade is real and accepted:
with the app left open on one machine, changes made on the other are not
noticed until a restart or a hand-pressed sync. Do not quietly add a timer or
a focus trigger back - 2.48.1 added focus triggers, 2.50.1 removed them
because he objected, and 2.59.0 removed the timer for the same reason.

## 2.58.0 - `notes` is the NOTEPAD, `note_sheets` is the SPREADSHEET

Two features, one unfortunate prefix:

    note_sheets / note_columns / note_rows   spreadsheet   (031, /sheets)
    notes / note_pages / note_images /
    note_links                               notepad       (036, /notes)

`commands::notes` is the spreadsheet. `commands::notepad` is the notepad.
Check which one you are in before changing anything called `note_*`.

## 2.58.0 - a note's links are six FK columns; never collapse them to (kind, id)

`note_links` has `order_id`, `event_id`, `ticket_id`, `sale_id`, `pull_id` and
`finance_entry_id`, exactly one non-null per row.

The tempting simplification is one `(kind TEXT, ref_id INTEGER)` pair. It is
**silently wrong here**: `cloud_merge` translates the other machine's ids to
this one's by NAMED COLUMN -> parent table (`MergeTable.fks`). A generic pair
has no named parent, so after a merge a note would point at whatever local
record happened to carry that number - a different order, or a sale.

`note_links` must stay LAST in `MERGE_TABLES`; every one of its six parents has
to be merged before it. Adding a seventh kind means a column, an `fks` entry,
and a row in `LINK_COLUMNS` in `commands/notepad.rs` - that constant is the
single list the module iterates, so nothing can be added to the table and
forgotten in the code.

## 2.58.0 - the backend does not parse note blocks, on purpose

`note_pages.blocks_json` goes in and out as `serde_json::Value`.
`commands::notepad` only ever reaches in for a `t` field to build a list
preview and to search.

**Do not add block validation there.** Block kinds will grow, and a backend
that rejected an unknown one would have to be shipped to BOTH machines before
the newer one could save anything - and a rejected save loses the text that
came with it. The UI skips kinds it does not know instead.

## 2.58.0 - note images are downscaled in the UI before they are ever stored

Canvas, 1400px longest edge, JPEG 0.72, stored as a `data:` TEXT column. The
cap in `add_note_image` is a backstop, not the mechanism.

This matters because sync pushes the WHOLE database file to Drive: an
un-shrunk 6MB screenshot is paid for on every sync from then on. If the
downscale is ever moved or removed, the cap alone will not save the upload.

## 2.57.0 - merges are STRINGS so one closure moves everything

`merges_json` holds `""`/`"1"`/`"N"`/`"0"` as strings, not numbers, purely so
`reshape_rows`'s single `Fn(Vec<String>) -> Vec<String>` can carry cells,
formats AND merges through the same transformation in the same transaction.

A numeric array would need a second, parallel reshape - the exact thing that
gets forgotten and silently lands a merge on the wrong cell. **If a fourth
positional array is ever added, make it strings too** and add it to that one
loop; do not introduce a typed variant.

`set_note_cell_merge` must keep **releasing the old span before applying the
new one**. Shrinking a 4-wide merge to 2 without that leaves `"0"` on two cells
nothing covers any more, and they render as nothing at all - invisible, and
untypeable, for good.

## 2.57.0 - `toggleFlag` must produce `clean_format`'s normal form

The UI appended style letters in click order; Rust sorts them. `BUS` and `BSU`
draw identically, so nothing looked wrong - but the stored string and the
in-memory one had diverged, and any comparison between them would be wrong.

`normaliseFlags` in Grid.tsx mirrors `clean_format` exactly: colour, fill,
sorted styles, alignment. **Change one and change the other**, and re-run the
round-trip check (every value the UI produces must survive the backend byte for
byte).

The four alphabets are disjoint on purpose - `rogbpm`, `1234567`, `BIUS`,
`LMR`. Adding a flag to one of them is safe; adding a letter that already
appears in another silently reclassifies it.

## 2.57.0 - a drag is tracked on the document and written once

Column/row resize listens on `document` for mousemove/mouseup, from an origin
captured at mousedown, because the pointer leaves a 6px handle instantly. The
size is written to the database **on mouse-up only** - a write per mousemove
would be hundreds of rows per drag and would fight the live preview.

## 2.56.0 - formats live in the CELLS' shape; `reshape_rows` moves both

`note_rows.formats_json` is aligned by index with `cells_json`, and
`reshape_rows` runs the caller's closure over BOTH arrays, in the same
transaction, padding the formats to the cell count first.

That is deliberate and load-bearing. Any other storage - a `cell_formats`
table keyed by (row_id, col_index), a map on the sheet - drifts the instant a
column is added, deleted or moved, because nothing carries the format along
with the cell. **A new column operation gets format handling for free only so
long as it goes through `reshape_rows`.** One that touches `cells_json`
directly must move `formats_json` identically or colours land on the wrong
cells, silently.

`widths_json` on the sheet has the same contract against `columns_json`, and
is reshaped by hand in `add_note_column`, `delete_note_column` and
`reorder_note_column`. If a fourth column operation ever appears, it needs the
same three lines.

## 2.56.0 - a format flag is forgiving on purpose

`clean_format` keeps one colour (`rogbpm`) plus `B`/`I`, sorted, deduped, and
**drops anything else rather than erroring**. `formatClass` in the UI ignores
unknown letters the same way.

This is so a newer version writing a flag this one has never heard of cannot
make a cell unreadable after a merge. Do not "tighten" it into a validation
error - the value is cosmetic, and a rejected write would lose the text edit
that came with it.

`toggleFlag` (UI) and `clean_format` (Rust) must keep agreeing: everything the
UI produces has to survive the backend unchanged, or a colour will appear to
flip back the next time the sheet loads.

## 2.56.0 - cell format is written by its OWN command

`set_note_cell_format` exists instead of widening `update_note_row` because the
grid saves a cell on blur. A colour picked while that write is in flight would
be overwritten by it, and the person would see the colour appear and then
vanish. Keep the two writes separate.

## 2.55.0 - alert times are LOCAL wall-clock; do not "fix" them to UTC

`sheet_alerts.remind_at` is `YYYY-MM-DDTHH:MM` with **no timezone**, and it is
the only time in this app that is not UTC. It comes straight out of
`<input type="datetime-local">` and is compared against
`strftime('%Y-%m-%dT%H:%M','now','localtime')`.

This is deliberate. "Remind me at 9:00" means nine o'clock where marko is, on
whichever of his two machines he is at. Converting to UTC and back would let a
reminder set on the Mac fire an hour early on the PC across a DST change, for
no gain - he is one person in one place.

`clean_when` refuses anything that is not exactly that shape. **Keep it
refusing**: a reminder stored in a format the due query cannot match is worse
than one that was never created, because it looks saved.

## 2.55.0 - `notified` and `done` answer different questions

`notified` = the desktop notification has already been shown, which is what
stops a reminder firing every 60 seconds while it is overdue. `done` = marko
ticked it off. **Never infer one from the other.**

Two rules that fall out of it and must stay: changing `remind_at` clears
`notified` (a reminder moved to next week has not been delivered for next
week), and setting `done` sets `notified` (an overdue alert being ticked off
must not pop up once more on the next tick).

`notified` syncs with the row on purpose, so a reminder already shown on one
machine does not fire again on the other.

## 2.55.0 - a column label is optional and must stay optional

The header is letters. A column's name is a label that may be an empty string,
and `create_note_sheet` / `add_note_column` / `rename_note_column` all accept
that - the validation that rejected an empty name was removed in 2.55.0 on
marko's explicit instruction ("chcem aby to bolo volne").

**Do not put it back**, and do not filter blanks out of `columns_json`:
`create_note_sheet` used to do exactly that, which silently turned a request
for a 14-wide empty grid into a single column called "Note".

## 2.55.0 - the Sheets page sizes itself; `Layout` gives pages no height

`Layout` renders `<Outlet/>` inside a plain `px-7 py-5` div with no height, so
`h-full` on a page collapses to its content. Sheets sets
`height: calc(100vh - 150px)` and `min-h-0` on the grid wrapper, which is what
pins the bottom tab strip under the grid instead of letting the table's own
height push it off screen.

If a page ever needs to be a real fixed-height column, it has to do the same -
or `Layout` has to grow a height chain, which is a bigger change than it
looks and would touch every page.

## 2.54.1 - a green CI does not mean the Rust compiled

`beforeBuildCommand` is `npm run build` = `tsc -b && vite build`, and it runs
**before** cargo. A TypeScript error stops the whole build, so **no Rust is
compiled at all**. 2.52.0, 2.53.0 and 2.54.0 all shipped Rust that had never
reached a compiler.

So: a release whose only CI failure was a TS error tells you nothing about its
Rust. Fix the TS, and then look at the Rust again before assuming it is fine -
particularly anything touching borrows, which is where the two real problems
were (`and_then(|at| vec.get_mut(*at))` returning a `&mut` out of a closure,
and a `drop(tx)` used to release a borrow early). Both are now long-hand.

## 2.54.1 - a rename leftover is invisible to every structural check

2.54.0 failed on `Cannot find name 'isEditing'` - one occurrence missed when
`isEditing` became `cellEdit`. Balanced brackets, resolved imports, exported
symbols, registered commands and matched invoke targets were all green.

`scratchpad/orphan.py` exists for exactly this: it lists **camelCase
identifiers used exactly once** in a file. A rename leftover is used once and
declared nowhere, so it surfaces; English prose in JSX text is not camelCase,
so it does not. **Run it on every changed page**, and treat a name you do not
recognise as a bug until proven otherwise.

Do not try to replace it with a general scope checker built from regexes -
that was attempted and is unusable: `=>` breaks JSX-text stripping, and
`useState` array destructuring defeats declaration collection.

## 2.54.0 - a selection move after a write must know the grid grew

`Grid.commit()` returns `true` when it turned the blank bottom row into a real
one, and `moveTo(r, c, grown)` adds that to its upper clamp.

This is not a nicety. `rowCount` is read from the render that is still on
screen while the write is in flight, so Enter on the blank row clamps back onto
the row it has only just created and the selection appears stuck. **Anything
that adds rows and then moves the selection has to pass `grown`**, or wait for
the re-render.

## 2.54.0 - the grid is text, not inputs - keep it that way

Cells render as plain `<div>` text; exactly one `<input>` exists at a time, in
the cell being edited. This is what makes it read as a spreadsheet instead of a
form, and it also closes the 2.53.0 bug below by construction: there is no
uncontrolled input holding a stale `defaultValue`, so a column change cannot
leave old values sitting under new headers.

**Do not go back to an input per cell** to save a click. If a future change
needs one, the `structure` remount key from 2.53.0 has to come back with it.

The grid keeps focus on ONE element - the scroll container, `tabIndex={0}`.
Keys are handled there and `onGridKey` returns early while `editing` is set, so
the open cell's own input owns the keyboard. Putting `tabIndex` on cells would
break that and give Tab the browser's meaning instead of the spreadsheet's.

## 2.54.0 - `workspace_items` is still live data with no reader

Migration 032's table is still created, still written by nothing, still carried
by sync and still listed in `MERGE_TABLES`. The only code that reads it is the
"Import as a sheet" banner in `Sheets.tsx`.

**Do not drop the table, the merge entry or the commands** on the grounds that
the UI stopped using them - a database that marko has been running since 2.52.0
may hold rows, and the import is how they get out. If the table is ever really
retired, the tombstone and merge wiring go with it in the same change.

## 2.53.0 - a table cell input is UNCONTROLLED; remount it when columns move

The cells are `<Input defaultValue={...}>`, not controlled inputs, so typing is
never fought by a re-render and a cell can save on blur. The cost is that an
uncontrolled input **ignores a new `defaultValue`** - React only reads it on
mount.

So whenever the COLUMNS change shape, the `<td key={i}>` elements re-key 0..n
and React happily reuses the old DOM at those keys. Delete the middle column of
A/B/C and the screen keeps showing `a, b` under the headers `A, C` while the
database holds `a, c`. **This was a real bug in 2.51.0 and 2.52.0.**

`NoteTable` fixes it with a `structure` counter in the row key
(`${r.id}:${structure}`), bumped by `afterColumnChange()`. **Any future column
operation must bump it**, or the same silent mismatch comes back.

Sort and filter do NOT bump it and must not: they only change which rows are
drawn and in what order, and each `<Input>` travels with its row's `key={r.id}`
part, carrying the right value with it.

## 2.53.0 - Notes writes `kind='note'` and ONLY that, but must not drop the rest

2.52.0 wrote records and tasks into `workspace_items`; 2.53.0's UI has neither.
The table, the `kind` column and `fields_json` / `checklist_json` all stayed -
nothing was migrated away, and no migration was added.

**`NoteEditor.save()` passes `note.fields` and `note.checklist` straight back
untouched.** That is what keeps a 2.52.0 record from being silently emptied the
first time marko opens it. If a future editor stops round-tripping those, it
must migrate them into `content` first, not just stop sending them - a save
with `fields: []` overwrites the stored list.

`search_workspace` still reads `fields_json` and still masks secret-looking
field values, so an old record stays findable.

## 2.53.0 - two names for one feature: `/notes` in the UI, `workspace` in Rust

The section is **Notes** at **`/notes`**. The Rust module, its commands
(`list_workspace_items`, `save_workspace_item`, `search_workspace`, …), the
table `workspace_items` and its `MERGE_TABLES` entry all still say
**workspace**, from 2.52.0.

**This is deliberate and must stay.** Renaming the table would orphan the
tombstones in `deleted_rows` that name it by string (same reason the 031 note
tables kept their names - see below), and renaming the commands buys nothing
but a diff across `lib.rs`, `mod.rs` and `api.ts`. Internal names do not have
to match the label on the sidebar.

## 2.52.0 - Workspace masking is presentation, NOT security

`looks_secret()` (Rust, `commands/workspace.rs`) and `looksSecret()` (TS,
`pages/workspace/ItemEditor.tsx`) exist so a password-ish field is not on
screen when nobody asked to see it: dots in search results, `type="password"`
with a Show toggle in the editor.

**The value is stored in plain text in `workspace_items.fields_json`**, in the
same unencrypted SQLite file as Sales and Finance, and it travels through
Google Drive sync like every other row. This is the app-wide trust boundary
already recorded under "Secrets stay plain text in `app_settings`" below.

**Do not describe Workspace as a password manager, and do not let the UI imply
it.** If encryption is ever wanted, that is its own task marko has to ask for -
not something to bolt on because a field is called "password".

The two keyword lists are duplicated on purpose (one per language, no shared
source). If either grows, grow both, or a field masked in search shows up in
the clear in the editor.

## 2.52.0 - Workspace is ONE table with a `kind`; never split it

`workspace_items` (migration 032) holds notes, records and tasks in one table.
`kind` is `note | record | task`, and changing it is a plain `UPDATE` that
keeps the row's `id`, `uid`, tags, timestamps and everything already typed.

That is the whole point: marko does not know at typing time what a thing will
become. **Splitting this into three tables would turn every conversion into a
delete + insert**, which loses the uid, writes a tombstone for a row that still
exists, and re-syncs as a different object on the other machine.

`fields_json`, `checklist_json`, `status` and `due_date` are never cleared by a
kind change - the kinds that have no use for them simply stop rendering them.
Keep it that way; clearing them makes a mis-click destructive.

All four JSON columns default to a valid empty value (`'[]'`) and are read
through `from_json`, which falls back to an empty default instead of failing
the whole list. A single unreadable row must never make Workspace unopenable.

## 2.52.0 - the 031 note table names are load-bearing; do not rename them

`note_sheets` / `note_columns` / `note_rows` keep their 2.51.0 names even
though the UI now calls them Workspace tables. They already carry uids,
tombstones and `MERGE_TABLES` entries, and **existing `deleted_rows` rows name
them by string** - a rename orphans real deletions on marko's other machine.

032 only ADDS columns to `note_sheets` (`description`, `tags_json`, `pinned`,
`archived`, `column_types_json`). `column_types_json` is written and **not read
by anything yet** - every table cell is still free text. It is there so adding
types later does not need another migration; do not assume a cell is validated.

## 2.48.0 - a background task may never swallow its errors

`Layout.tsx`'s automatic-sync tick used to end in `catch {}` with a comment
explaining that offline and signed-out are normal. They are - but they arrive
as a PLAN from the backend (`Off`, `Offline`), not as a throw. Anything that
actually throws is a real failure, and swallowing it made automatic sync
undiagnosable on both machines at once.

**Any timer that moves marko's data must record every outcome and surface its
failures.** Silence is indistinguishable from success, and for sync that is the
worst possible failure mode.

`lib/autoSyncLog.ts` is per-machine (localStorage) ON PURPOSE. "Is autosync
alive here" is a question about *here*, and putting it in the database would
make it one more thing sync has to carry between the two machines.

## 2.51.0 - a note row's cells are POSITIONAL; keep them aligned

`note_rows.cells_json` is a list aligned by index with its sheet's
`columns_json`. There is no key on a cell - the position IS the key.

**Never change a sheet's columns by diffing a new list against the old one.**
The three operations (`add_note_column`, `rename_note_column`,
`delete_note_column`) each know exactly what they do to every row, and the two
that touch rows do it in ONE transaction. A generic reshape would have to guess
whether a column was renamed or replaced, and a wrong guess silently moves
what marko wrote into the wrong column.

`fit()` pads and trims on read. Keep it: a row can legitimately be the wrong
length after a merge from the other machine, and a notepad that refuses to show
what is in it is worse than one showing a blank cell.

## 2.51.0 - a new synced table needs all THREE pieces

`note_sheets`/`note_rows` carry `uid` + the insert trigger (027 pattern), the
delete tombstone (028 pattern), AND an entry in `cloud_merge::MERGE_TABLES`.

Miss any one and whole-file push/pull still carries the table - so it looks
fine - while a MERGE silently keeps only the local copy. Any future table that
holds something marko types must do all three.

## 2.50.0 - normalize a currency before comparing it, always

`orders.currency` is NOT normalized at write time - CSV import stores a cell
verbatim, and an AI-filled or pasted value can be a symbol. So `"€"`, `"eur"`
and `"EUR"` all mean euros and only one of them equals the string `"EUR"`.

**Compare through `fx::normalize_currency`, never with `=` or `UPPER(TRIM())`.**
Upper-casing fixes casing and does nothing to a symbol, which is exactly how
euros ended up being offered for conversion into euros.

**`kr` is deliberately NOT mapped.** It is Swedish, Norwegian and Danish. A
guess there would silently convert money at the wrong rate.

## 2.50.0 - EUR is a DEFAULT, no longer an assumption

The conversion target is `commands::currency::preferred_currency` (EUR/USD/GBP,
default EUR). Anything that used to hard-code "EUR" as the destination now
reads it, and **the currency equal to the target is never a conversion
candidate**.

`convert_currencies_to_eur` keeps its name on purpose - it is a registered
Tauri command, and the rename would touch every caller to change nothing.

Frontend labels come from `lib/preferredCurrency.ts`, which is cached and
notifies on save. **Do not re-hard-code "Convert to EUR" in a new screen** -
the label and the behaviour must come from the same place.

## 2.49.1 - a granted scope is not the requested scope

Google's consent screen lets a person untick individual permissions. The token
endpoint then returns a valid token whose `scope` field lists only what was
actually granted. **Always compare the two.** Storing a token that is missing a
scope produces a sign-in that looks successful and an API that refuses every
call afterwards - which is exactly how marko lost days to a 403.

**Compare the API scopes by substring, never the whole string.** `openid` comes
back as `openid`, `email` comes back as `https://.../auth/userinfo.email`. A
literal comparison reports failure on every successful sign-in.

**An absent `scope` is not a refusal.** Failing a sign-in over a field Google
simply did not send would be worse than the bug being fixed.

## 2.49.1 - 401, 403-no-permission and 403-API-off are three different bugs

`drive_error` used to give 401 and 403 one shared sentence that led with "the
Drive API is not switched on". Only one of the three causes is fixed in the
Cloud Console; the other two are fixed by signing in again, and one of those
cannot be fixed at all without re-ticking a permission. Keep them apart -
`forbidden_hint` reads the response body to tell which it is.

## 2.49.0 - a half-typed date must never reach `value`

`DateField` keeps what is being typed in `draft` and only calls `emit` once
`dayFirstToIso` says it is a real calendar day. "21.0" is not a date, and a
form that receives it would store rubbish or blank a good value.

**Every path that sets the date must clear `draft`** - a calendar day, Today,
Clear. Miss one and the field keeps displaying the abandoned keystrokes over a
value that has already changed underneath.

`dayFirstToIso` validates by round-tripping through `Date`, not by a
days-per-month table. That is what makes 29.02.2024 pass and 29.02.2026 fail
without anybody maintaining leap-year rules.

## 2.49.0 - one currency list: `CURRENCIES` in Orders.tsx

All three row forms, Orders and EventDetail read the same 13-item list. **A
value outside it is kept and pinned at the front, never rewritten.** Marko has
real orders in currencies the list does not carry, and silently turning one of
them into EUR would be a money bug wearing a UI fix.

## 2.48.1 - automatic download is NOT launch-only any more (reverses 2.48.0)

The entry below was the design until marko reported, twice, that the two
machines never combine. It was also built on a false premise: the "launch"
window was one tick at mount, and at mount the Google token is usually not
ready, so in practice there often WAS no launch sync either.

Pull and merge now run on any tick. **The one and only deferral is
`busyEditing()`** in `Layout.tsx`: an open modal or a field with typed content.
Keep that guard - a merge is safe for the database (it only adds rows), but the
reload behind it is not safe for a half-typed form.

**Do not re-introduce a time-based gate.** The question is never "how long has
the app been open", it is "would this throw away what he is typing".

## 2.48.0 - automatic DOWNLOAD is launch-only, by design (SUPERSEDED by 2.48.1)

Automatic upload happens any time: it only adds a version to Drive and the
backend's lost-update guard refuses it if the other machine got there first.

Automatic download does NOT. A pull replaces the database and relaunches; a
merge reloads the page. Either one, fired under a half-typed order form, loses
work. So mid-session a newer remote raises the banner and waits.

**This is a deliberate trade, not an oversight** - do not "fix" it by making
pull automatic mid-session. If marko wants convergence while both machines are
open, the contained change is to let **merge** run mid-session (it only adds
rows), and that is his call to make, not a tidy-up.

## 2.47.5 - do not audit language with a diacritics grep

2.47.3 swept the app for Slovak by looking for diacritics and a word list, got
zero, and shipped. Four Slovak words were still on screen: `nie`, `Kupec`, `Ks`
and `Doprava` - all plain ASCII, none in the list.

**The sweep that works**: dump every user-visible string (JSX text nodes plus
`placeholder` / `title` / `aria-label` / `label` / `addLabel` / `submitLabel`
attributes), filter to the short label-sized ones, and READ them. It was ~400
strings and took one pass.

A word list can only find what you already thought of.

## 2.47.4 - `.card` has NO border width; use a ring

`.card` in index.css is `rounded-xl bg-surface shadow-card` with an explicit
`border: 0`. **A `border-<colour>` class on a Card therefore renders nothing** -
that is how `StatCard`'s emphasis shipped a border nobody ever saw from 2.13.3
to 2.47.3, leaving only its fill doing the work.

Use `ring-1 ring-<colour>` on a Card instead. A ring needs no width class, and
unlike a background utility it cannot lose to `.card`'s own `bg-surface`.

**Brand tint belongs on actions and notices, not on data tiles.** `brand-50`
is a saturated lavender; one tinted tile in a row of neutral ones reads as
"selected" and fights a coloured figure sitting on it. The app's other
`bg-brand-50` uses (selection bars, chips, banners) are correct - they ARE
actions.

## 2.47.3 - the UI is English. All of it.

marko decided this outright: "vsetko by malo byt v apke v anglictine, nie
v ziadnom inom jazyku". Every string a user can see - labels, placeholders,
buttons, toasts, validation messages, `aria-label`s and `title`s - is English.

**Code comments are exempt and should stay as they are.** Many quote marko's
own Slovak wording for why a decision was made; that is the record of intent,
and nobody sees it in the app.

`priceParse.ts`'s currency regex keeps `Kč`, `zł`, `лв`, `Ft` and `lei`. Those
are tokens it MATCHES in pasted prices, not text it renders.

**Do not reintroduce a second language in a new form** because a preview was
mocked up in Slovak - that is exactly how 2.45.0's four row forms ended up
needing this pass.

## 2.47.1 - a popup inside a scrolling table must be FIXED, not absolute

`DateField`'s panel is `position:fixed` with coordinates computed from the
trigger's `getBoundingClientRect()`. **Do not "simplify" it back to
`absolute`.** `.table-shell` has `overflow:auto` and the Modal body has
`overflow-y-auto`; either one clips an absolutely-positioned descendant, which
is how the calendar silently stopped working in all three row forms at once.

The scroll/resize listener that closes it is part of the fix, not tidying: a
fixed panel does not move with the field underneath it.

The same trap applies to anything else that ever floats out of a row - a
combobox list, a tooltip, a menu.

## 2.47.1 - never `type="number"` in a row-form cell

WebKit draws the stepper INSIDE the box. In a cell narrow enough to fit ten
columns it covers the digits, which is what marko photographed. Row-form
numeric cells use a plain field with `inputMode="numeric"` and a digits-only
filter on change.

## 2.47.1 - `matchByName` may be fuzzy, never ambiguous

Each pass (exact, starts-with, contains) returns null when MORE THAN ONE option
matches. This is deliberate and is the whole safety property: an empty picker
costs marko one click, while a wrongly matched event books tickets against the
wrong night and looks correct. Options shorter than three characters are exempt
from the fuzzy passes.

## 2.47.0 - the AI lays down rows; `groupRows` decides what is an order

`AiImportPanel` hands the form **every** group it read. The row forms turn each
into one row and **stop there**. What becomes one order and what becomes two is
`groupRows`' decision, by the same rule it applies to rows marko typed himself.

**Do not add a second, AI-specific merge rule.** If the image's grouping and
the typed grouping could ever disagree, the same screenshot would produce
different orders depending on whether it arrived by photo or by keyboard.

`group` (singular) stays on `AiImportApplied` because the older per-field forms
carry ONE section/row/price for the whole order and genuinely cannot take more.
`multiGroup` changes only the sentence the panel shows - never what it sends.

**Two fill rules that are easy to break:**
- An untouched form is REPLACED by the read rows; a form already typed into is
  APPENDED to. Wiping typed work because a photo arrived is the bug this
  prevents.
- An image with no ticket detail fills field-level values into the existing row
  and never empties it.

## 2.47.0 - the radius scale is one file, and `full` is not part of it

`tailwind.config.js`'s `borderRadius` is the whole radius system - every
`rounded-lg`/`xl`/`2xl` across the app resolves through it, the same one-file
mechanism the colour ramps use. Change it there, never per page.

**`rounded-full` is deliberately absent from that block.** Its 46 uses are
status dots, avatars and pills. Sharpening it would put corners on a dot.

6/8/10px reverses 2.29.0's 13/20/24px. It is NOT zero, and that was explicit:
marko said "nech su viac ostre **nie uplne**".

## 2.46.1 - the row forms have a width budget, and it is measured
##            (2.47.2: the budget is now 1520, not 1112)

A row form's modal is `max-w-[min(1560px,94vw)]` with `px-5`, so **1520px is
the whole budget**. `RowNumber` takes 28 and `RowRemove` takes 64, leaving
**1428 for the data columns**. Every one of the four sums to exactly that
(Sales less). It was 1112/1020 until 2.47.2, when marko pointed out the form
was ignoring most of his monitor.

**Before adding a column to any of them, subtract it from the others.** 2.46.0
added a row-number column without re-measuring and Pull ended up 314px over -
which is what marko saw. A form that overflows does not fail loudly; it just
squeezes every cell until the whole thing looks cheap.

`.td-c`/`.th-c` is the density these forms use. That class's own values
(`px-2 py-2`, `text-[11px]`) were measured against real data years earlier and
are still not to be edited - the row forms USE it, they do not change it.

**A derived value is a figure, not a disabled control.** The Ks cell shows the
seat-derived count as plain text. It was a read-only `<Input>` for exactly one
release and marko called it out: a greyed-out box reads as a control refusing
you, where a number reads as the answer.

## 2.46.0 - a chart's window is the period, never wider

`buildSeries` in `pages/finance/Overview.tsx` may change the BUCKET SIZE to
suit the span (day up to 92 days, month beyond). It may not change the
WINDOW. The entries it receives are already period-filtered, so any bucket
drawn outside the selected period renders as zero while real money sits in it
- a chart that lies about a month marko actually traded in.

Empty buckets INSIDE the window are fine and are the point: nothing was booked
that day, and the zeros are what give the line an axis to run along.

"Today" drawing a single point is correct, not a bug. Do not pad it.

## 2.46.0 - row-form validation lives in the shared shell

`RowProblem` / `cellError` / `visibleProblems` / `RowNumber` in `ui.tsx` are
shared for the same reason `RowFormTable` is: the four forms must not drift.
A new form-specific rule belongs in that form's own `validate(rows)`, not in a
second error mechanism.

**The two kinds are not interchangeable.** `missing` is an empty required
field and stays invisible until Create is pressed - flagging a blank form on
open is how a form starts out looking broken. `invalid` is something typed
that cannot be what it claims, and shows immediately.

**Do not re-add a seats-vs-qty mismatch check to OrderRowsModal.** 2.46.0 had
one for about ten minutes. `qty` defaults to `"1"` and `rowQty` lets seats win,
so typing `14-15` into a fresh row is normal, correct usage that the check
called an error. The Ks cell shows the derived seat count read-only instead -
the two cannot disagree, so there is nothing to check.

## 2.45.0 - creating anything is a ROW FORM, in a MODAL over its list

**All four create flows have the same shape and it was asked for twice.**
marko: "vsade events, inventory, sales a pulls budu podobne tie vyplnovace
udajov", and separately "nechcem aby to ked kliknes na new order, sales, pull
atd ako svoje okno ale tak aby to bolo nad orders, sales pulls atd a podtym
rozmazane vidis ostatne orders". So:

- Do not turn any of the four back into a page. **This already reversed
  2.42.0**, which had made New Order a full page one release earlier;
  `/orders/new` has now been added and removed twice. Nothing goes back
  without marko saying so in as many words.
- Do not give one of the four a different shell. `RowFormTable`, `RowRemove`
  and `RowFormFooter` in `ui.tsx` exist so the four cannot drift apart; a
  form-specific tweak belongs in that form's columns, not in the shell.
- The blurred backdrop is `Modal`'s own (`backdrop-blur-[2px]` +
  `bg-slate-950/70`). It is not decoration - it is the thing he described.

**Editing is a separate question and was not part of this.** `EventFormModal`
(EventDetail) and `PullFormModal` (editing a pull) are untouched and still
per-field. `OrderFormModal` and `SaleFormModal` are now unreferenced; they
were deliberately LEFT in place rather than deleted.

## 2.45.0 - MetricChart has two callers' worth of wording, one set of maths

`MetricChart`'s `labels` and `emptyLabel` props exist so Finance can call the
same three series Income / Expenses / Net without touching `METRICS`, which is
the **Dashboard's own tab list**. Dashboard and Recap pass neither prop.
Renaming a metric is presentation; if a caller ever needs a different NUMBER,
that is a new series in `valueOf`, not a label.

**The number above a chart must come from the same source as the cards beside
it.** Finance's headline is the period total handed down from the Income /
Expenses / Net Cash Flow stat cards, NOT a sum of the plotted buckets -
`buildMonthlySeries` caps at 24 months, so summing bars would silently
disagree with the cards on the same screen.

## 2.45.0 - 2.44.0 is a burned version number

A 2.44.0 build (Finance migration 031, `finance_entries.event_id`,
`recurring_expenses.kind`) was assembled and zipped, then abandoned when marko
pointed the session back at the 2.43.0 zip. **`tiqr-manager-2.44.0.zip` is
still on his Mac with those contents**, so 2.45.0 skipped the number rather
than put a second, different 2.44.0 into his Downloads - the same reasoning as
the 2.4.0 -> 2.4.1 filename collision. Do not "reclaim" 2.44.0 later.

## 2.43.0 - the sidebar has no groups, and that is the point

**Every row in the sidebar is a real `NavLink`.** There is no collapsible
group, no group header, and no `heading` row. marko asked for all four ticket
screens to be visible at all times ("bude tam vzdy ukazovat vsetko"), so
anything that hides a destination behind a disclosure undoes that.

**The 2.29.4 and 2.41.0 entries below are now history, not guidance.** They
argued about whether a group header should carry the active state; there is
no header to carry it. Do not reinstate a group in order to settle that
argument.

`NavItem` is deliberately ONE shape (`{to, label, icon, end?}`). Adding a
variant back - a group, a heading, a divider - brings back the three-branch
render this release removed, so it needs marko's word first.

## 2.42.0 - one row is one place, and the split rule is the feature

**`groupRows` in `pages/OrderNew.tsx` is the whole point of that screen.** It
decides how many orders a form submit creates. Two rows merge ONLY when
section, row, price, currency, ticket type, platform and pull all match and
their seats are contiguous with no gap and no duplicate. Loosening any part of
that silently merges purchases that were not one purchase - different prices
into one unit price, someone else's pull onto marko's own order.

**Price is compared as cents, never as the typed string.** "201,00" and
"201.00" are the same price; a string compare would split them into two
orders and nobody would know why.

**Every group's seat list length must equal its quantity.** The backend
(`insert_order_with_tickets`) requires one seat per ticket. `rowQty` therefore
lets the seat list win over the typed quantity - do not "fix" that by
trusting the number field.

**The form does not collect fees, other costs or a pull fee, on purpose.**
The price field is the complete per-ticket cost. Re-adding fees here means
re-deciding whether the typed price is net or gross, which is a money
question, not a form question - ask marko first.

**Order creation is not transactional across groups.** Three groups are three
`createOrder` calls. If the second fails, the first is already real - the
error message says which codes exist. Do not wrap this in something that
implies a rollback the backend does not offer.

## 2.41.0 - the nav group is NOT a destination (this reverses 2.29.4)

**Only one nav row is ever highlighted: the one you are on.** The "Tickets"
group header renders with `NAV_IDLE` always, and draws no `NAV_ACTIVE_BAR`,
even when one of its children is the current route.

**This is a deliberate reversal of 2.29.4, which marko asked for in those
words** ("ked mam nieco vybrate v tickets tak tickets niesu oznacene"). He
looked at the result and asked for the opposite in 2.41.0 ("zvyraznena ma byt
len polozka"), after seeing all three options side by side in a preview. Do
not restore the 2.29.4 behaviour because an old comment argues for it - both
decisions are his, and the later one stands.

`ticketsGroupActive` still exists and must stay: it decides whether the group
auto-opens. It just no longer feeds any styling.

**EventDetail deliberately shows tickets and NOT orders.** The `orders` prop
is still fetched and passed to ListingsTab/SalesTab - do not "clean it up" as
unused, and do not add the Orders table back. Every ticket row already names
its order, and `/orders` lists them in full.

## 2.40.0 - one tone table, two renderings; and the contrast pairing is now correct

**`STATUS_TONES` is still the only status colour table, and it still carries
`bg-*`/`ring-*` classes even though `Badge` no longer draws them.** `Badge`
filters them out at render (`quietTone`); `InlineStatusSelect` uses the string
whole, because it is a control and needs the fill. Do not "clean up" the table
by deleting the fills - that silently flattens every editable status badge on
Sale Detail and Order Detail. Equally, do not add a second, dot-only colour
table: the whole point is that one table decides every tone.

Any tone added here needs **both** a `text-*` and a `dark:text-*` class. With
the fill gone, those two are the only thing making a quiet badge visible; a
tone with only a fill renders as an invisible label. (All 22 existing tones
were checked when this shipped.)

**The muted-text pairing is `text-slate-500 dark:text-slate-400`.** 2.40.0
swept 260 occurrences of the reverse pairing out of the app; it was picking
the darker step for the darker ground and measured 3.16:1. New code must use
this order. Writing `text-slate-400 dark:text-slate-500` re-introduces the bug
one file at a time, and there is no longer a sweep pending to catch it.

**`lib/lastRow.ts` is session-only and consumed on read.** It is not state, not
a cache and not persisted - `takeRow` deletes the mark so a row flashes once
per departure. Making it survive a restart, or reading it without consuming,
turns a helpful nudge into a row that lights up every time you open the list.

## 2.39.0 - the Inventory screen is `/orders`, and `pages/Tickets.tsx` is still load-bearing

**There is ONE order list and its route is `/orders`.** It is labelled
Inventory. `/tickets` is a redirect that **must keep forwarding the query
string** - EventDetail links `/orders?code=<ticket code>` today, but older
saved links and any future hand-off still arrive at `/tickets?code=`. A
redirect that drops `search` silently turns those into "show me everything".

**`pages/Tickets.tsx` has no route and no nav entry, and must not be
deleted.** `SaleDetail` imports `DELIVERY_STATUS_OPTIONS` and
`RESALE_STATUS_OPTIONS` from it; `OrderDetail` imports
`DELIVERY_STATUS_OPTIONS` and `TicketEditModal`. Its default export
(`Tickets`) is the only dead part. Anything that "tidies up the unused page"
takes the ticket status lists and the ticket edit modal with it.

**Ticket-code search lives in `orders.rs`, not in the page.** The Inventory
screen finds an order by a TICKET's code because `list_orders_impl` applies
the free-text search as a semi-join on `tickets` (its own BUG #5 test,
`search_finds_order_by_exact_ticket_code`). Narrowing that search to order
codes breaks every `?code=` link in the app.

**Margin is removed from the UI but still computed in the backend.**
`finance::compute_summary` fills `FinanceSummary.margin` and every screen
still receives it; nothing renders it, on purpose (marko: "ako keby
zanikla"). Do not "clean up" by deleting the field from `finance.rs` - that
is the shared financial module every screen calls, it has tests asserting the
struct, and the saving is zero. Equally, do not re-add a Margin card because
the data is there.

## 2.38.0 - two component contracts changed under every call site

**`TabSwitcher` no longer carries `mb-4`.** The margin lives at the call site
now, because four pages needed the switcher INSIDE their filter row (where a
bottom margin is wrong) and two needed it standing alone (where it is right).
A new stand-alone call site that forgets `className="mb-4"` will sit flush
against whatever is under it. Do not "fix" this by putting the margin back in
the component - `mb-4` and a caller's `mb-0` do not reliably override each
other in Tailwind (utilities of the same property sort by value, not by the
order you wrote them in the string), which is exactly why the default was
removed rather than overridden.

**`Input` intercepts `type="date"`** and renders `DateField` (a hand-drawn
calendar) instead of a real `<input type="date">`. Consequences to know before
relying on native behaviour:

- The rendered element is a `<button>`, so **native form validation, `min`,
  `max`, `step`, `required` and typing a date do not apply.** No date field in
  the app used any of them when this shipped (checked); if one needs them,
  extend `DateField`, do not route around `Input`.
- `onChange` receives a **stand-in object**, not a real React change event -
  it carries `target.value` and `target.name` and nothing else. Every date
  call site in the app reads only `e.target.value`. A new one that reaches
  for `e.currentTarget`, `e.preventDefault()` or `e.target.checked` will
  break at runtime, not at compile time.
- `value` must stay `"YYYY-MM-DD"` or the field shows its placeholder.
  Anything else parses to null by design - the parser is deliberately
  hand-written rather than `new Date(s)`, which reads a bare ISO date as UTC
  midnight and renders it in local time, showing the previous day west of
  Greenwich.
- Escape inside the calendar is stopped at the wrapper so it does not also
  reach `Modal`'s own `window` keydown listener. Do not move that handler to
  `document`/`window` - closing the calendar would close the form under it.

**`components/Recap.tsx` has no importer any more.** Settings -> Insights was
its only entry point and 2.38.0 removed that section at marko's request. The
file is intact on disk. It is not dead weight to be tidied away on a whim -
deleting it is marko's call, and anything that re-adds a Recap entry point
should re-read that file first rather than rebuilding it.

## 2.29.2 - Flat, and the one shadow that stays

**The design is FLAT. `--sh-card`, `--sh-raised` and `--sh-inset` are 1px
rings, not shadows.** Marko asked for the 3D lighting off. Anything that
reintroduces a glow, a gradient on a surface, or a pressed-in state is undoing
that - the 2.29.0 entry below describes the soft material it replaced and is
history, not current guidance.

**`--sh-overlay` is the exception and must keep a real drop shadow.** A dialog
floats above a dimmed page; strip its shadow "for consistency" and the modal
and the backdrop become one dark mass with no edge between them.

**With the lighting gone, the hairline IS the edge.** `slate-800` is
deliberately lifted so a 1px line reads against `slate-900`. Darkening it back
toward the surface for "subtlety" erases every panel boundary in the app at
once.

**Light mode surface is white again, and that is not a regression.** The "never
`bg-white`" rule from 2.29.1 was a property of the SOFT design - a white card
contradicted one sheet of material. Flat has no such rule. The `bg-surface`
token stays the right thing to reach for, because it is correct in both themes;
it simply resolves to white in light mode now.

## 2.29.0 - Onyx is a material, and materials have rules

**The shadow is a PAIR, derived from the ground.** `--sh-card`, `--sh-raised`,
`--sh-overlay` and `--sh-inset` each carry a darker shadow AND a lighter one,
measured against the surface they sit on. Replace either half with a single
soft shadow and the whole app stops looking extruded and starts looking like a
flat card with a blur behind it. They are variables rather than fixed values
because light and dark need DIFFERENT pairs - and on the dark ground the light
half has to be a real lighter grey, not `rgba(255,255,255,.05)`. That one
substitution is why most dark neumorphism looks muddy.

**Surfaces have no border.** `.card`, `.table-shell` and `.input` deliberately
set `border: 0`. Adding a 1px outline back "for definition" puts two design
languages on the same element - the pair already defines the edge.

**900 and 950 are two values apart on purpose.** The slate ramp is flat at the
dark end because the card and the page ARE one sheet here. Re-opening that gap
to give cards "contrast" undoes the material.

**Four files, and `ui.tsx` is the one that bites.** The look lives in
`tailwind.config.js`, `src/index.css`, `components/ui.tsx` and
`components/Layout.tsx`. 2.29.0 changed the first two and I called it a
two-file change - it was not, and marko found the gap immediately: **`ui.tsx`
does not use `.card`.** Modal, ConfirmDialog, the shared panel, the secondary
button, the tab strip and the empty state each declare their own surface
inline, so every dialog in the app kept the old flat white box. Anything that
restyles surfaces has to go through `ui.tsx` by hand as well as through the
tokens. Check a dialog, not just a page, before calling a restyle done.

**`bg-surface`, never `bg-white`.** A literal white box on this ground is the
opposite of one sheet of material, and it is what made the real app look
nothing like the approved preview. The semantic colours (`surface`,
`surface-muted`, `surface-raised`) resolve to the per-theme variables and are
correct in both; `text-white` and `ring-offset-white` are genuinely white and
stay.

**The ground and the surface must NOT be the same colour.** 2.29.0 made them
identical - textbook soft UI, and washed out in practice. The card sits a step
lighter than the page, and each shadow pair is measured against the card's own
colour, not the page's.

## 2.27.0 - Comments whose content is also syntax

Three build failures in this project now share one shape: **a comment or string
whose TEXT is syntax in the surrounding language.**

- 2.24.0: `"Mixed events"` written inside a SQL comment that lived inside a
  non-raw Rust string literal. The quote closed the string; the rest of the SQL
  was parsed as Rust.
- 2.27.0: `{/* ... */}` placed in a ternary BRANCH. That form is only legal as
  a child of a JSX element; in expression position it is a syntax error.
- 2.27.0 again, in the fix for the above: a block comment explaining the rule
  quoted a comment terminator, which closed the comment early.

- 2.29.3: a scripted insert into an import list that already had a trailing
  comma, producing `Textarea,` then `, PreviewPanel }`. Same family: the file
  balanced perfectly and still did not parse.

Rules that follow, and they are cheap:
- A JSX comment goes inside an element's children. In a ternary branch, after
  `=>`, or in any expression position, use a plain line comment.
- Never write a comment terminator inside a block comment. If the explanation
  needs to mention one, use line comments - they cannot be closed by their own
  contents.
- SQL comments inside a Rust string carry the STRING's escaping rules, not
  SQL's. No quotes, or make it a raw string.

- When editing an import list by script, rewrite the whole list rather than
  splicing a name in. A trailing comma is invisible to a regex and fatal to
  the parser.

None of these are caught by brace/paren balance checking, which is what the
local verification here relies on - every one of them balanced perfectly and
still did not compile. Token-level errors need a token-level check; there is
now one for import lists specifically.

## 2.27.0 - The automatic run is finite, and that is the whole safety argument

**`start_price_scan_run` is NOT the Live Market Monitor** (deleted in 2.4.2,
see that entry below) and must never be allowed to drift into it. The line is
exact: this run only ever starts from a button marko pressed, on a window he
opened himself, and it **ends and stays ended**. No schedule, no timer, no
polling, nothing that re-arms it.

**The three caps are the safety property, not tuning knobs.**
`RUN_STOP_AFTER_EMPTY_PASSES` (3), `RUN_MAX_PASSES` (60) and `RUN_MAX_DURATION`
(300s) are what stop an infinite feed - a page that lazily mints money-shaped
nodes forever - from becoming a process that scans until the app is closed.
Removing any one of them removes the guarantee that a run terminates. The empty
count is 3 rather than 1 on purpose: a lazy-loading page routinely needs a beat
to fetch the next block, and stopping at the first empty pass cuts those pages
off halfway.

**`perform_one_scan` is the one and only scan path.** It is the body
`scan_visible_prices` used to run inline, moved out unchanged. Both the single
scan and the run call it. Never grow a second copy - every rule in it (check
the cancel flag before, check it AGAIN after the eval returns, unwrap the
double-encoded payload) was learned the hard way in 2.1.9.

**A scan RESULT is one pass, not the end of a run.** The frontend must not
clear `scanning` on a scan-result event - that is what
`price-scanner-run-finished` is for. Clearing it per pass makes the button
flicker back to idle mid-run.

**Never unmount a panel to show it is refreshing.** The Market Map recomputes
after every pass; swapping it for a loading box each time is what marko
reported as violent glitching. The big loading state is for the first build
only. This applies to anything that recomputes on a timer-like cadence.

**`zoom` is not a layout tool.** It is non-standard, it re-lays-out the entire
subtree, and applying it from React state re-runs that on every render. It was
the other half of the glitching. If zooming is ever wanted again it needs a
different mechanism and a real reason.

**The macOS user agent is a completion, not an impersonation.** WKWebView omits
the `Version/… Safari/…` suffix, so sites read "outdated browser". The suffix
sent says Safari/WebKit, which is what is actually rendering. It is not there
to look like a different browser and it bypasses nothing - challenge detection
in `price_checker_scan.js` still reports honestly and never circumvents.

## 2.26.1 - Scans save themselves, and fixed-column grids are the bug

**A scan is the ONLY way a price check is recorded.** The manual entry modal is
deleted. If a future task wants hand-entered checks back, that is a new screen,
not a revert - and it should not come back as a form pre-filled with numbers
the scanner already read, which is exactly what marko asked to be removed.

**The auto-save guard is a scan NUMBER, never a boolean.** `savedScanRef`
compares against `session.scanCount` because the effect re-runs when
`analysisLoading` flips - with a boolean, the same scan lands in history twice.
On failure it steps the ref BACK so the next scan can retry, rather than
sticking on a scan number that never landed.

**No currency means no save.** A price check needs a currency; guessing one is
worse than recording nothing. The card says so in one line.

**`compute_market_map` is keyed on the EVENT, not a session**, and merges every
open session for it - one map for all marketplaces, drawn above the cards. It
does NOT deduplicate across marketplaces: the same seat on two sites is two
real offers, and the scanner has no cross-site identity that could tell a true
duplicate from two sellers who happen to match.

**Fixed column counts in these cards are a bug, not a style.** The latest-check
stats row was `grid-cols-5` inside cards that sit `lg:grid-cols-3`, which
rendered `EUR1,815.00` and `64` as `EUR1,815.0064`. Any stat row in a card that
can be narrow uses `auto-fit` + a `minmax` floor wide enough for a real money
value - the same rule `.summary-bar` has followed since 2.19.0.

## 2.26.0 - Market Map (REMOVED in 2.28.0)

The Market Map and its invariants are gone - marko's own call, "odstranme tu
mapu kompletne lebo aj tak to vbc nejde". Nothing here to protect any more.

Two findings from building it OUTLIVE it and are still live rules:
- **The scanner produces no seat, no venue, no geometry and no per-listing
  URL.** Audited in `price_checker_scan.js`, not assumed. Anything that ever
  wants those has to add real extraction, not infer them.
- **`price_checker_scan.js` is ONE generic reader.** The three `read*`
  functions differ only in the marketplace LABEL they stamp - they all pass the
  same selector list. That is why the missing viagogo branch silently labelled
  every viagogo listing `"generic"` for six releases.

## 2.25.0 - The story reads, the tour points, the CSV appends

**The Recap story computes NOTHING.** `slides` in `components/Recap.tsx` is a
`useMemo` over the SAME `data` object the report renders - every slide is a
field the report already shows. The moment a slide does its own arithmetic,
the story and the report can disagree about the same period, and the recap
stops being a presentation layer (see the 2.24.0 entry below, which this
extends rather than replaces). A slide with nothing true to say is NOT pushed:
that is why an empty period gets its own honest slide instead of a wall of
zeroes, and why "unpaid orders" appears as a count with the reason printed on
the slide.

**`allTime` is not a new period concept.** It returns `0001-01-01` /
`9999-12-31` - byte for byte what `period_bounds`'s own `Some("all")` arm
already produces - so the backend learns nothing and one code path
(`period: "custom"` + two dates) still serves every period. Two consequences
that must not be "tidied up":
- `previous_period_bounds` in `dashboard.rs` explicitly special-cases those two
  strings and returns `None`. Removing that check makes the recap compare
  against a window before year 1.
- `range.unbounded` exists only so the hero line and the share card print "All
  time" instead of "1 Jan 0001 - 31 Dec 9999". It is a display flag; do not
  make it mean anything about the query.

**`data-tour` attributes are load-bearing.** They look like dead attributes and
they are not: `components/Tour.tsx` finds every element it highlights through
them. They live in exactly four files (`ui.tsx`'s `PageHeader`, `Layout.tsx`'s
sidebar and nav links, two on `Dashboard.tsx`) and carry no behaviour, which is
exactly why a later cleanup would delete them. Removing one does not break the
build - it silently downgrades that tour step to a centred card.

**The Tour is mounted in `Layout.tsx`, not in a route.** It navigates between
pages as it runs; anything rendered inside a route would unmount itself on its
own first step.

**CSV columns are APPENDED, never inserted.** Every export in `csv_export.rs`
adds new columns at the END of the header and the end of the `write_record`
array, and reads them back BY NAME while existing columns stay positional.
Marko reads these files in sheets; inserting a column silently shifts every
column after it. The header array and the row array must always have the same
length - the `csv` crate errors on a length mismatch at runtime, not at compile
time, so this is not something the compiler will catch.

**The suggestion image cap exists in two places and they must agree.**
`SUGGESTION_IMAGE_MAX_CHARS` in `Settings.tsx` and the 600000 in
`firestore.rules` are the same number for the same reason: Firestore allows
1 MiB per DOCUMENT, and the text, email and metadata share the document with
the picture. Raising one without the other either breaks sending or removes
the server-side guard. The image is stored IN the document deliberately -
Firebase Storage is a service this app does not use and would have to be set
up, billed and secured separately for one attachment.

## 2.24.0 - Recap is a presentation layer, and must stay one

- **`get_dashboard` needs `period: "custom"` to honour `from`/`to`.**
  `period_bounds` matches on the period NAME first; the `None` arm returns
  `today -> today` and never looks at the dates. Passing a range without the
  name is a silent wrong answer, not an error - a month's heading over one
  day's figures. Any new caller must pass it.
- **The Recap must never compute a figure of its own.** Every number on it
  comes from `get_dashboard`'s existing aggregation, under the existing
  definitions. The moment it needs a number that does not exist, the answer is
  to say so on screen (as it already does for biggest sale, fastest event and
  best tier) - not to add an aggregation, which is how a recap becomes a second
  reporting backend with its own slightly different idea of profit.
- **Realized / Pending / Potential never share a band, and each prints its own
  definition.** Unsold stock is not profit; money owed is not money received.
  The definitions on screen are load-bearing, not decoration - drop them and
  the three read as one.
- **Percent vs percentage points is not cosmetic.** Money and counts use
  `computeTrend`; ROI and margin are already ratios and use
  `computeTrendPoints`. Using the first on a ratio reports "+50%" for a margin
  that moved 20 -> 30, which reads as a margin near 45.
- **The all-time scope on the best-event line is stated because it is real.**
  `EventWithStats.stats` is all-time; re-scoping it to the recap's period would
  need a new per-event per-period aggregation. Label the scope, never quietly
  present one scope as another.
- **`save_png_file` takes bytes and writes them. Nothing else belongs in it** -
  no database handle, no knowledge of what the image shows. It verifies the PNG
  signature so a mis-stripped data URL cannot write a file that will not open.

## 2.23.0 - Three traps: a class that eats the wheel, a code, and a rules file

- **`.table-flush` MUST be given a height cap by its caller.** It is
  `overflow: auto` plus `overscroll-behavior: contain` (index.css). On a box
  with no height that combination is the worst of both: the box cannot scroll
  itself, and `contain` still stops the wheel from reaching the page behind it,
  so the content is reachable only by dragging the window's own scrollbar. All
  three Finance tabs had it; Price Checker and Settings never did because they
  pass `max-h-*`. The class's own doc comment already says it belongs on a box
  that scrolls - honour that, or use `.table-shell`, which brings its own
  height.
- **One code, shown in full, everywhere.** `shortCode` is gone (2.30.0): it
  rendered `ORD-000014` as `#14` in three list views and nowhere else, which is
  the "91 in one place, 0091 in another" marko reported. Codes are now derived
  from the event - `CELINE-001`, `OASIS-012` - minted per event from a
  `counters` row named `order:CELINE` (`codes::scoped_counter`). Things outside
  this app read these strings: a connected Google Sheet shows them, and the
  merge parses the numeric tail to keep two machines' counters in step. So:
  never shorten a code for display, and never rewrite stored codes again
  without also writing the old value to `legacy_code` - that column is the only
  reason an already-synced sheet kept matching its rows through 2.30.0.
- **Lists show the EVENT date; detail screens show the purchase/sale date.**
  Both are kept, one is chosen per screen by what that screen is for. A list is
  scanned for what is coming up. Do not "fix" this by adding both columns to
  the list - the version with both is what marko asked to get away from.
- **`firestore.rules` is never deployed by anything.** It has to be pasted into
  the Firebase Console by hand, once, and again every time the file changes -
  the file's own header has said so since 2.0.71 and 2.23.0's suggestion box
  makes it matter twice over. And `admin: true` on a `users/{uid}` doc is
  Console-only by design: the rules forbid every update from the app, so the
  app can never promote itself. If the inbox is empty or sending fails, check
  those two things before touching code.
- **The suggestion box reads nothing back.** A user cannot see their own note
  after sending, on purpose - it is a postbox, not a forum, and a reply thread
  nobody answers is worse than none.

## 2.20.0 - Tombstones, and three things that must not be "tidied up"

- **A tombstone is never deleted.** They are a table name and a uid. Removing
  one lets the record it describes come back on the next merge from any machine
  that still has it - which is the exact bug 028 exists to fix. There is no
  retention policy here on purpose.
- **The insert pass MUST keep its second `NOT IN (SELECT uid FROM
  main.deleted_rows ...)`.** Without it a record deleted here is just a record
  "this machine has never seen", and the merge copies it back. That one clause
  is the whole feature.
- **Tombstones are applied children first** (reverse `MERGE_TABLES`), because
  `tickets.event_id` is `ON DELETE RESTRICT`. Do not "simplify" the loop to
  forward order; and a delete the schema refuses is counted and named, never
  retried with foreign keys off.
- **A tombstone beats an edit, and that is a decision.** Nothing here records
  which machine deleted the row or when relative to an edit, so the only
  alternative is resurrecting a record its owner deliberately removed.
- **`deleted_rows` is deliberately a rowid table, not `WITHOUT ROWID`.**
  SQLite's update hook - how this app notices unsynced changes - is not called
  for `WITHOUT ROWID` tables, so a tombstone arriving from the other machine
  would not mark the database as needing a push and could sit unpropagated.
- **`INPUT_CENTS_PER_MTOK` / `OUTPUT_CENTS_PER_MTOK` in `ai_import.rs` are tied
  to `ANTHROPIC_MODEL`.** They are Claude Opus 5's list price, read off
  Anthropic's pricing page on 2026-09-12. If the model constant changes, these
  must change with it - a cost shown against the wrong model's price is worse
  than no cost at all. Integer cents per million tokens so the arithmetic never
  touches a float.
- **`keepForever` is never set on a Drive upload.** Drive prunes revision
  history itself; pinning every sync would multiply marko's Drive usage by the
  number of syncs. The UI says Google decides how long they are kept, and that
  has to stay true.
- **Restoring a Drive revision records the version that is CURRENTLY live, and
  deliberately leaves the pushed-hash stale.** That is what makes the rescue
  travel: this machine has seen the newer copy and is choosing not to keep it,
  so there is no conflict to report, and the stale hash is what stops the
  upload being skipped.

## 2.19.0 - `.summary-bar` is a grid, and why it must stay one

- **Never put `flex-1` cards in a `flex-wrap` row.** The cards that land on the
  last row stretch to fill it: six cards at the app's minimum window width
  produced five at 157px and one at 832px. `.summary-bar` is now
  `repeat(auto-fit, minmax(9rem, 1fr))`, which keeps every card the same width
  on every row AND still lets three cards fill the width exactly as `flex-1`
  did. Measured in a browser at 832px and 1152px content width, 6 and 9 cards,
  before and after - do not "simplify" it back to flex.
- **`StatCard` needs `min-w-0`.** A grid item defaults to min-content width, so
  without it a long money figure widens its own column and pushes the row off
  the page instead of truncating. The 9rem floor is what keeps a 22px figure
  readable at minWidth 1080.
- **`SummaryStat` (the chip) is the exception and still wants flex** - see its
  own note in ui.tsx. A chip in a grid cell stretches and stops reading as a
  chip. `.summary-bar` is for `StatCard`, not for chips.
- **The Price Checker scanner's commands stay synchronous.** They create and
  close webview windows through the `AppHandle`, and window work off the main
  thread is not safe on every platform. Everything else that does network or
  whole-file I/O is `#[tauri::command(async)]`; the scanner is the documented
  exception, not an oversight.
- **z-index order, top down: toasts `z-[100]`, updater `z-[70]/[60]`, the sync
  blocking overlay `z-[65]`, `ConfirmDialog` `z-[60]`, `Modal` `z-50`, the busy
  pill `z-40`.** Two bugs came from getting this wrong: the pill shared the
  bottom-right corner with the toast stack (every toast hid it), and the
  blocking overlay at `z-50` let a confirm dialog be clicked into a database
  being merged underneath it. Anything new that covers the screen belongs in
  this list.

## 2.18.0 - Sync hardening: one guard, bounded retries, a content hash

- **Every sync entry point must take `SyncGuard`.** push, pull, merge - and any
  future one. The per-screen guards (`Layout.tsx`'s ref, Settings' disabled
  buttons) do NOT count: they never knew about each other, and since 2.17.0
  these commands genuinely run in parallel. Two uploads racing decide the
  winner by whichever HTTP request finishes last and then store a `version` for
  a file the other has already replaced. The guard never blocks - a sync that
  queued would pile up behind the five-minute timer forever.
- **`retrying` must only ever retry `AppError::External`, and never an auth
  rejection.** 401/403/404 and `invalid_grant` are answers. And the delay list
  is what bounds it: there is no endless retry, on purpose - "it will try again
  in five minutes" is a perfectly good outcome for a local-first app. The
  `thread::sleep` inside it is ONLY safe while these commands stay
  `#[tauri::command(async)]`; on the main thread it is a four-second freeze.
- **`PUSHED_HASH_KEY` answers a different question from the dirty flag.** Dirty
  means "the database was written to"; the hash means "the bytes differ from
  what Drive has". Migrations on launch make the first true without making the
  second true. Never replace one with the other: the dirty flag is what decides
  IF a sync is needed, the hash is what decides whether the UPLOAD is needed.
  `cloud_sync_pull` records it too, or a freshly downloaded database gets
  pushed straight back.
- **The conflict flag is cleared by a clean merge and by nothing else.** Not by
  a push, not by a pull. Skipped rows and `legacy-N` clashes mean the two
  machines still disagree about specific records; letting the next upload paint
  a green tick over that is how it would never get fixed.
- **`summarize_state` is the single source of the word the UI shows.** The
  frontend must not re-derive it from the booleans - that is how a panel starts
  saying "synced" while the timer thinks otherwise. Pure, and tested for all
  eight states.

## 2.17.0 - A synchronous Tauri command runs on the MAIN THREAD

- **Any command that can touch the network or move the whole database must be
  `#[tauri::command(async)]`.** Tauri's own v2 docs: *"Commands without the
  async keyword are executed on the main thread unless defined with
  `#[tauri::command(async)]`."* A sync command doing a multi-megabyte upload
  blocks the event loop and the OS paints "Not responding" over the window.
  This is not a performance nicety - it is the difference between a working app
  and one that looks crashed. Ordinary DB reads/writes are microseconds and
  stay sync on purpose; the line is network I/O or whole-database work.
- **Async commands in this codebase spell the State lifetime out:**
  `state: State<'_, AppState>`, never `State<AppState>`. `test_ntfy_notification`
  and `check_and_send_notifications` set that precedent long before 2.17.0.
  They also must return a `Result` - that is the documented workaround for
  borrowed arguments in an async command, and every command here already does.
- **Making these async means they now genuinely run concurrently.** The
  `state.db` mutex is what still serialises them, so per-command atomicity is
  unchanged - but a long merge now HOLDS that lock while the UI's own queries
  wait on it. That is correct and much better than freezing the window; it is
  also why the blocking overlay exists rather than a spinner nobody sees.
- **`SyncActivity`'s two shapes are a rule, not decoration.** A background
  upload gets a corner pill and must never interrupt: marko did not ask for it
  and can keep working through it. A download or a merge gets the whole screen,
  because both end in a relaunch or a reload, and a restart that arrives
  unannounced reads as a crash.
- **`count_identity_clashes` must never "fix" what it finds.** Two records
  wearing the same `legacy-N` identity (machines that drifted apart before 027)
  cannot be told apart by any rule this app owns - deciding which is which is
  marko's call. Detect, count, name the one manual sync that resolves it, and
  stop there. Auto-repair here would be exactly the guess this whole design
  exists to avoid.

## 2.16.0 - Cloud Merge (new module, no schema change, no new dependency)

- **The merge is INSERT-ONLY, and that is the safety property, not a gap in
  it.** A record only one machine has is copied; a record both have is left
  exactly as it is here. Never add "and update the row if theirs is newer"
  without a real design pass: `insert_order_with_tickets` splits an order's
  cost across its tickets to the exact cent, so taking their order row while
  keeping our ticket rows produces a split that no longer sums. An edit-merge
  has to move whole aggregates or nothing.
- **`translate_id` MUST keep its natural-key fallback.** A lookup both machines
  created (a platform called "Ticketmaster") is LINKED to the local row, not
  copied - so this machine holds nothing carrying the other's `uid`. Without
  the name fallback every arriving order pointing at that platform looks like
  an orphan and is dropped: records would vanish for the sole reason that both
  machines had once typed the same platform name. There is a test named for
  exactly this.
- **A pull's two checkboxes are independent, and the sheet knows about only
  one of them.** `transfer_done` (marko handed the tickets over) and `paid`
  (the buyer paid marko's fee, 2.31.0) are separate columns because they
  finish in either order and "transferred but not paid" has to be visible.
  Both use `commands/pulls.rs::stamp_sql` for their `*_at` column - stamp on
  a real false->true flip, clear on true->false, LEAVE ALONE on a plain
  re-save - so never write one of those timestamps from a new code path
  without going through that helper. The Google Sheet has a `Transfer` column
  and no `Paid` one: `pulls_sheet_sync` therefore reads `paid` off the local
  pull and passes it straight back into `PullEditInput`. Drop that one line
  and every sheet sync silently un-ticks every paid pull, with nothing on
  screen to explain it. Giving the sheet a real `Paid` column means changing
  marko's live spreadsheet - his call, not a refactor's.
- **Price Checker, Ticket Center and Calendar have no UI as of 2.33.0 - but
  their backend is alive.** Marko asked for the three screens gone; the pages
  and routes were deleted and nothing else was. Every Rust command still
  exists and is still registered, `api.ts` still exposes them, and the
  `price_checks` / `price_check_tiers` / `event_marketplace_links` tables
  still hold every row they held. So: do NOT "clean up" the unreferenced
  commands, the api.ts methods, the Calendar/PriceChecker types in
  `lib/types.ts`, or those tables as dead code - they are the reason bringing
  a screen back costs a route and a nav entry instead of a rebuild, and the
  scan history in particular cannot be recreated once dropped. If a future
  task really is meant to delete the data, that has to be marko's explicit,
  separate instruction.
- **`reconcile_counter` is not housekeeping.** `codes::next_code` hands out
  `counters.value + 1` and never checks that it is free, because on one machine
  it always is. A merge breaks that: `ORD-000009` can arrive while the counter
  reads 5, and then everything works until the counter climbs back to 9 and
  ORDER CREATION fails on a UNIQUE constraint, days later, with nothing on
  screen connecting it to a sync. It runs before and after every coded table
  and only ever raises the counter. **It has to cover every counter a table
  mints from, not just the fixed one.** 2.30.0 added the event-scoped rows
  (`order:CELINE`) and did not extend this function, so the same failure came
  straight back one counter row over - fixed in 2.30.1, with a test named for
  it. `counters` is deliberately NOT in `MERGE_TABLES`: each machine owns its
  own numbering, and this function is the only thing that keeps it honest.
- **Natural-key matching follows the schema's own `UNIQUE(name)`, never a
  hunch.** platforms, suppliers, event_categories, finance_categories declare
  it; `accounts` does not, so two same-named accounts stay two rows. Following
  the schema is a rule; inventing one for a table that never made the claim is
  a guess, and a wrong guess there silently re-parents money.
- **A merge never half-applies and never forces a row in.** One transaction, on
  top of a safety backup taken first. A row the schema refuses (the same ticket
  sold on both machines) is skipped, counted and named - never swallowed, never
  allowed to abandon the rest of the merge.
- **The parent-before-child order of `MERGE_TABLES` is load-bearing** and is
  checked by a test against the list's own foreign keys. A table moved up by
  hand would silently start skipping children as orphans.
- **Merging at launch reloads the page; it does not relaunch the app.** Rows
  were added, the database file was not swapped, so the process is fine - and
  mid-session a merge stays a banner for the same reason a pull does.

## 2.15.0 - Migration 027: row identity (schema change, no behaviour change)

- **`uid` is what makes a merge possible at all - never break its two rules.**
  (1) Existing rows are backfilled `legacy-<id>`, and that is not laziness: two
  databases descended from the same file share ids, so they land on the same
  uid without talking. Re-backfilling at random would tear every already-shared
  row into two. (2) New rows get theirs from an AFTER INSERT trigger that fires
  only `WHEN NEW.uid IS NULL` - drop that condition and every row the merge
  inserts is stamped with a fresh identity, comes back as a duplicate, and the
  two machines multiply their data instead of merging it.
- **A future migration that REBUILDS one of the 17 tables must re-create its
  uid column, unique index AND trigger.** SQLite's create-copy-drop-rename
  dance (migration 004 is the precedent) silently drops both index and trigger.
  A rebuilt table without them keeps working perfectly - and silently stops
  being mergeable, which is the kind of break no test catches unless it is
  looking for it. `db.rs`'s `row_uid_tests::UID_TABLES` is that test.
- **The uid list and `is_bookkeeping_table` are two different lists for two
  different jobs.** Bookkeeping = "writing this must not trigger a sync". uid =
  "this row can travel between machines". `marketplaces` is in neither: it is
  seeded identically by the migrations themselves, so it needs no identity and
  is not a dirty-flag exception either.
- **There is exactly one manual whole-file sync left, and it is not
  automatable.** Machines that diverged BEFORE 027 carry colliding `legacy-N`
  uids on their post-divergence rows. Push from the current machine, pull on
  the other, once. Automating it would mean a timer choosing which side is
  "current" - the precise guess this whole design exists to avoid.

## 2.14.0 - Automatic Cloud Sync (no schema change, no migration, no new dependency)

marko asked for the hand-off between his two machines to stop needing a click,
so the "nothing syncs automatically" rule from 2.12.0 is now retired (see that
section). These are the rules that replace it, and they are what make the
feature safe rather than merely convenient.

- **`cloud_sync_auto` decides; it never acts.** One Drive metadata request, no
  upload, no download, no restore. `Layout.tsx` performs the action by calling
  the same `cloud_sync_push` / `cloud_sync_pull` the Settings buttons have
  always called, so automatic sync added **no second destructive path** and
  every download still goes through `restore_database_impl`'s validation,
  safety backup and rollback. It also *cannot* call them itself: push, pull and
  auto all take `state.db`, and `std::sync::Mutex` is not reentrant - a Rust
  "convenience wrapper" that calls push from inside auto is an instant deadlock.
- **An automatic push must never pass `force: true`.** The lost-update guard is
  the only thing standing between "I forgot to sync" and losing the other
  machine's day. `force` is a decision a human makes, on a button.
- **Automatic pull happens at app launch ONLY.** A pull replaces this database
  and therefore relaunches the app; doing that from a timer would restart the
  app under marko mid-sentence. Mid-session a `pull` verdict becomes the banner
  instead. Do not "improve" this into a background pull.
- **`decide_auto` (cloud_sync.rs) is the whole policy, and it refuses to guess
  in exactly two cases.** Both sides changed -> ask. This machine has never
  synced and Drive already holds data -> ask (nothing on this side can tell
  whether that file is this machine's own data or the other one's). Whole-file
  sync has to pick a winner, and a winner picked by a timer is a coin toss with
  marko's work. It is a pure function with no database, no network and no Tauri
  precisely so this table can be read and tested in one place - keep it that way.
- **An unreachable Drive is never "unchanged".** `decide_auto` returns `Offline`
  and does nothing. Note that `cloud_sync_push` itself skips its guard when the
  metadata request fails (`if let Ok(meta)`) - deliberate for an explicit click,
  fatal for a timer, which is why auto stops one step earlier.
- **The dirty flag is SQLite's own update hook, not a timestamp scan.** 17 of
  this app's 29 tables have no `updated_at` (`transfers` and every lookup list
  among them), and no table records a DELETE, so a scan over timestamps would
  silently miss whole classes of edit. `db::open_connection` registers
  `conn.update_hook`, which fires on every insert, update and delete. It needs
  rusqlite's `hooks` feature - the same rusqlite, one more flag, not a new
  dependency. **A hook must never write to the database it watches**: this one
  does a single atomic store, no allocation, no SQL, no I/O.
- **`db::is_bookkeeping_table` is a safety list, not a tidiness list.** Tables
  the app writes by itself (`app_settings`, `counters`, `notification_log`,
  `sheet_sync_links`, `schema_migrations`) must stay excluded: if a table the
  30-minute notification tick writes counted as "marko changed something",
  auto-push would upload the whole database forever, on both machines, without
  anyone touching anything. Before adding a table here, check nothing on a
  timer writes to it. `app_secrets` is deliberately NOT here - it only changes
  when marko sets his API key, and being on the list would not stop it syncing
  anyway (the whole file goes up either way); the list only decides what
  *triggers* a sync.
- **The dirty flag is persisted, and that is not redundant.** The atomic dies
  with the process. `cloud_sync_local_dirty` in `app_settings` is what lets a
  machine closed before it could push still know, next launch, that it holds
  unsent work - which is exactly the case where the startup auto-pull would
  otherwise overwrite it. It is written through by `local_dirty` on every check,
  by `flush_local_dirty` on `ExitRequested` (best-effort, `try_lock`, never
  blocking an exit) and on `switch_active_database` (into the database being
  left behind, then cleared, so the account being opened inherits nothing).
- **`list_restore_points` must stay read-only.** It lists the safety backups
  that already exist on disk; it must never create, rotate, prune or delete
  one. A snapshot of marko's database is his data - the 20-item cap is a
  display cap, not a retention policy, and older files stay on disk untouched.
  It also has to read BOTH folders: `cloud_sync_pull` writes its safety backup
  next to the active database, `restore_database` writes its own into
  `safety-backups/`. Reading one folder silently halves the list.
- **`mark_local_clean` is called only after Drive accepted the bytes, or after
  a restore actually succeeded.** Never on the strength of having tried. Note
  the pushed snapshot still carries `dirty = true` inside it (it is taken before
  the upload); the pull side clears it after restoring, which is why that call
  in `cloud_sync_pull` is not optional.

## 2.13.2 - Adding a field to an input struct is never a one-file change

- **`OrderEditInput` is built in THREE places, and one of them is a sync.**
  `orders.rs` (its test helper), `OrderDetail.tsx`, and - the one that is easy
  to miss - `orders_sheet_sync.rs`'s `apply_order_rows`. Adding
  `unit_price_cents` / `fees_cents` / `other_costs_cents` in 2.13.2 broke that
  third site, and the compiler caught it only because every field is required.
  **That was luck worth keeping:** never give `OrderEditInput` a `Default`, an
  `Option` fallback or `..Default::default()`, because the failure mode there
  is silent. Filling those three with 0 in the sync - the obvious way to make
  it compile again - would have zeroed the purchase price of every synced
  order on the next sheet sync, with no error anywhere.
- **The orders sheet does not carry a price.** `OrderRowSnapshot` holds
  `purchase_date`, `currency`, `notes` and `external_reference` and nothing
  else, which is exactly why `apply_order_rows` re-reads `supplier_id` and
  `payment_status` out of the database before building its `OrderEditInput`.
  The three price columns are now read the same way for the same reason.
  Anything else `OrderEditInput` gains later must follow that pattern: if the
  sheet does not own the field, read it back and pass it through unchanged.
- **Editing an order's price rewrites history, on purpose.** `update_order_impl`
  re-splits cost across the order's tickets including the ones already sold,
  so the profit already reported on those sales changes. marko chose this
  explicitly over blocking the edit once anything is sold. The dialog says so
  whenever `soldCount > 0`; do not quietly remove that warning.
- **The re-split must stay identical to `insert_order_with_tickets`.** Unit
  price lands on every ticket whole; fees and other costs go through
  `allocate_cents`. An order created at a price and one edited to that price
  have to end up byte-identical - there are tests for the sum, and they are
  the reason a cent cannot go missing. Change one path, change both.

## 2.13.0 - Two balances that must agree, and one component that moves ~50 places

- **`finance_accounts::ACCOUNT_SELECT` and `finance_forecast::eur_balance_as_of`
  compute the same number and must stay in agreement.** They did not, for a
  long time: `eur_balance_as_of` filtered `entry_date <= today`, `ACCOUNT_SELECT`
  had **no date filter at all**, and Finance Overview rendered both of them a
  few hundred pixels apart - the stat card labelled *Current Balance* from the
  first, the Forecast card's own *Current balance* line from the second. They
  differed by exactly the sum of the user's future-dated entries. The rule was
  never ambiguous; `finance_forecast`'s own test states it:
  *a future-dated entry must not already be folded into 'current' balance*.
  2.13.0 moved `ACCOUNT_SELECT` to match. **If you ever add a third place that
  computes a balance, make it call one of these two rather than writing the
  arithmetic again.**
- **`ACCOUNT_SELECT`'s cut-off is SQL's own `date('now','localtime')`, not a
  `today` parameter, and that was a deliberate trade-off.** Passing the date in
  is the convention everywhere else (`dashboard.rs`, `calendar.rs`,
  `finance_forecast.rs`) and is why those are deterministically testable - but
  it would renumber `?1` at four production call sites that carry no date
  today. A *current* balance has no caller that wants it as of another day;
  that caller is `eur_balance_as_of`, which already exists and already takes
  the date. Consequence: **any test touching account balances must use dates
  that are unambiguously past or future** (the four added in 2.13.0 use 2000
  and 2999) - a date near today silently changes meaning as the clock moves.
- **`ui.tsx`'s `StatCard` is used ~50 times across 5 files.** Changing how it
  renders changes Dashboard, EventDetail, PriceChecker and Finance at once -
  including `EventDetail`, which is the biggest screen in the app and was not
  part of the 2.13.0 design review. That blast radius is the *point* (one
  summary style everywhere, which is what marko asked for), but check
  EventDetail before assuming a StatCard change is small.
- **`StatCard` callers must wrap it in `flex flex-wrap gap-2`, never a grid.**
  A chip inside a grid cell stretches to fill the column and stops reading as
  a chip. 2.13.0 converted 12 such wrappers; a new summary row that reaches for
  `grid grid-cols-N` will look wrong in a way that is easy to misread as a
  styling bug in the component.
- **`Inventory` is not a screen.** It is `Tickets.tsx`'s `TicketsView` with
  `lockedStatus="available,listed"` and `allowCrossLinks`. Anything done to
  Tickets happens to Inventory too, and "redesign Inventory" means either
  restyling both or writing a genuinely new screen - a 2.13.0 preview showed a
  per-event roll-up before anyone noticed the two share a component. marko
  chose to keep them shared.
- **Settings has no home screen any more.** `/settings` with no `:section`
  opens the first tab; `activeSection` falls back to `SECTIONS[0]` and every
  section body keys off `sec` (the resolved key), not the raw route param.
  `activeSection` is declared **above** the sync-refresh effect on purpose -
  `const` is not hoisted and that effect names it in its dependency array.

## 2.12.0 - Cloud Sync (whole-file, one direction at a time; no schema change)

- **Cloud Sync must never become a row-level merge without a real design
  pass.** It syncs the WHOLE database file. Merging rows would require
  globally-unique ids (every PK in this app is a per-machine `INTEGER
  AUTOINCREMENT` - two machines both mint id 5) plus a conflict policy for
  invariants that have no automatic answer: `insert_order_with_tickets`
  splits an order's cost across its tickets to the exact cent, and
  `refund_sale_impl` is a one-way atomic transition, so a naive merge can
  produce a state the app considers impossible. If this is ever revisited, it
  is a project, not a patch.
- **The lost-update guard is the whole safety story - do not weaken it.**
  `REMOTE_VERSION_KEY` holds the Drive `version` this machine last read or
  wrote; `remote_has_moved` compares it before every upload. Removing that
  check, or making `force` the default, turns "I forgot to sync" into
  silently destroying the other machine's work. The one deliberate gap: a
  missing version from Drive is treated as unchanged, because refusing on a
  missing field would make sync impossible rather than safe.
- **Every download goes through `backup::restore_database_impl`.** That is
  what gives it validation, an automatic safety backup and automatic
  rollback. Never add a faster path that writes a downloaded file straight
  over the live database.
- **`backup::snapshot_db_to` is the single snapshot implementation.** Both
  the safety backup and the sync upload use it, and it uses SQLite's Online
  Backup API - a raw file copy of a WAL-mode database that is open right now
  is not consistent.
- **`OAUTH_SCOPE` now includes `drive.file`, and that has a migration cost.**
  An existing refresh token was issued against the old scope set and will NOT
  grant Drive access - everyone signs in with Google once more after
  upgrading. `drive.file` is deliberately the narrowest scope that works: it
  reaches only files this app itself created. Do not widen it to `drive` or
  `drive.readonly`; nothing here needs to see the rest of a person's Drive.
- **This crate's reqwest has no `RequestBuilder::query`.** It is built with
  `default-features = false` and only `blocking, json, form, rustls`, and
  `query` needs a `serde_urlencoded` path those do not enable - the first
  2.12.0 build failed on exactly this, on both platforms. Every URL in this
  codebase is assembled with `format!` plus `utf8_percent_encode(...,
  NON_ALPHANUMERIC)` for dynamic parts, the way `google_sheets.rs` has always
  done it. Before reaching for any reqwest method, check it is one this repo
  already uses somewhere - the feature set is deliberately minimal.
- ~~**Nothing syncs automatically.**~~ **RETIRED IN 2.14.0 at marko's explicit
  request** - he asked for the Mac/Windows hand-off to happen without clicking,
  and answered "both directions automatic" when asked. This rule was weakened
  once already (2.13.1: check and tell, never sync); 2.14.0 removes it. What
  replaced it is the 2.14.0 section at the top of this file - read that before
  touching anything here. The half that did NOT change: sync is still off until
  switched on, and with it off nothing here runs at all, so the app is still
  local-first and fully usable offline.
- **The single Sync button guesses the direction, except in the one case it
  must not** (2.13.1). `remoteNewer == false` means the Drive copy has not
  moved since this machine last synced, so pushing cannot destroy the other
  machine's work - the button just pushes. `remoteNewer == true` means it HAS
  moved, and nothing in this app tracks whether the local side also has
  unsynced changes, so **both sides may hold work and only marko knows which
  he wants** - the button stops and asks (Take theirs / Keep mine). Do not
  "improve" this by picking a side automatically; that guess is exactly the
  silent data loss the whole lost-update guard exists to prevent.

## 2.11.1 - An unset GitHub secret is an EMPTY env var, not an absent one

- **Never wire an optional signing variable into a workflow "ready for later".**
  `env: APPLE_CERTIFICATE: ${{ secrets.APPLE_CERTIFICATE }}` with no such
  secret does NOT leave the variable unset - it defines it as an empty string.
  The Tauri macOS bundler checks only whether `APPLE_CERTIFICATE` is set, so an
  empty one makes it try to sign, run `security import` on nothing, and fail
  the entire build with `failed to import keychain certificate`. This broke
  2.11.0's macOS leg after the Rust build had already succeeded. The six
  `APPLE_*` lines now live as a commented block in `release.yml`; uncomment
  them **only** in the same change that adds the secrets.
- **The same trap applies to any future optional credential** whose consumer
  branches on presence rather than on emptiness. The app's own build-time
  secrets (`ANTHROPIC_API_KEY`, the Google ones) are safe here because
  `build.rs` treats empty as absent - but that is their choice, not a
  guarantee the next tool will make.
- **`universal-apple-darwin` is confirmed working on CI** (built in 3m36s on
  `macos-latest` during the 2.11.0 run, before signing aborted it). If a
  future macOS build fails, signing is the first thing to rule out, not the
  target.

## 2.11.0 - Release pipeline: macOS added, matrix serialised, manifest verified

- **`.github/workflows/release.yml` and `release.ps1`'s workflow guard must
  always name the same file.** The guard exists because of the 2.0.59
  incident: `robocopy /MIR` makes the clone match this folder exactly, so a
  workflow file missing from the folder is silently DELETED from the repo, and
  every later tag push then starts no build at all with no error anywhere. The
  file was renamed from `build-windows.yml` to `release.yml` in 2.11.0 and the
  guard was renamed with it. If it is ever renamed again, change both in the
  same commit.
- **The "delete stale release" step must stay in its own job that runs before
  the build matrix.** It used to live inside the (single-platform) build job.
  With a matrix that is a real bug: the second runner deletes the release the
  first one just published. `prepare-release` exists for exactly this.
- **The release matrix must stay `max-parallel: 1`.** Both platform legs
  publish to the same GitHub Release and both rewrite `latest.json`. Running
  them concurrently races on creating the release and makes the final manifest
  order-dependent. A release happens rarely; correctness is worth the extra
  wall-clock minutes.
- **`verify-release` is not optional decoration.** The updater manifest is the
  one artifact whose breakage is invisible - the app just quietly stops
  offering updates. That job asserts both platform families are in
  `latest.json` and that every entry has a real signature and url. Do not
  remove it to speed a release up.
- **There is exactly ONE updater UI.** The download/install flow and its
  full-screen `UpdateOverlay` live in Settings → Software. The Dashboard pill
  reads the already-known result (`getLastUpdateCheck()`, an in-memory read)
  and LINKS there; it must never grow its own `downloadAndInstall` call, or
  there would be two progress states for one install.
- **Update checking must stay slow.** One check shortly after launch plus a
  6-hour interval (`UPDATE_CHECK_INTERVAL_MS`). No polling, no check on
  navigation, no check on focus - marko was explicit, and this app is
  offline-first: a failed check is a normal, silent event everywhere except
  Settings, where the user asked for it.
- **Updater signing and code signing are different things, and only one is
  configured.** `TAURI_SIGNING_PRIVATE_KEY` (updater) is set up and is what
  makes an update safe to apply; the matching public key ships in
  `tauri.conf.json` on purpose. Windows code signing and Apple Developer ID /
  notarization are NOT configured and need paid external credentials. Never
  substitute a self-signed or test certificate to make this "look" done - it
  produces the same OS warning while hiding that nothing is really signed.
- **An update must never touch the database.** It replaces the application
  only; the SQLite file stays where it is and the new version runs its normal
  forward-only migrations at startup. Do not add a migration, a reset path, or
  any data step "for the updater".

## 2.10.0 - Price Checker event overview (read-only aggregation; no schema change)

- **There is no persisted "scan failed" state, and a badge for one must not be
  invented.** `price_checks` has no status column (migration 014), and a row
  only ever reaches that table through the explicit review-then-save step - so
  by construction every stored check succeeded. The scanner's own
  `error`/`blocked`/`unable_to_read` states live in `AppState`'s session map
  for the lifetime of one scanner window and are gone when it closes. The
  overview's four filters (All / Needs link / Not scanned / Scanned) are
  exactly the states real rows can answer. `price_checker.rs`'s
  `no_marketplace_status_can_ever_report_a_failure_because_none_is_stored`
  is the standing guard; if a failure ever really becomes persisted, revisit
  that test deliberately rather than letting a badge appear with nothing
  behind it.
- **`list_price_checker_overview_impl` must stay read-only and must not become
  N calls to `get_price_checker_summary_impl`.** It is four flat queries
  assembled in memory, regardless of event count - same "each view aggregator
  writes its own query" convention as `attention_center`/`calendar`. The
  per-event summary command does real extra work (unsold inventory,
  recommended pricing, full per-marketplace history) that the list has no use
  for. There is a test asserting that listing the overview changes nothing in
  the database.
- **Two rules are mirrored from elsewhere and must stay mirrored.** Which
  events: `status = 'upcoming'` only - the same rule PriceChecker.tsx applied
  client-side from 2.2.2, just moved into SQL. Which marketplaces: every
  active one, plus any inactive one this specific event already has a link or
  a check against - the same predicate `get_price_checker_summary_impl` uses,
  so a retired marketplace keeps showing where it has real data and is never
  offered on a clean event.
- **Opening the Price Checker page must never cost a network request.** The
  overview reads existing rows only. No scan, no marketplace fetch, no
  polling, no background refresh - marko's own performance constraint, and the
  same line this feature has held since the hidden auto-check was removed in
  2.1.9.
- **"Check selected" is deliberately not a batch runner.** The scanner opens a
  real, visible browser window per marketplace that marko scrolls himself;
  there is no architecture for several events at once, and inventing parallel
  sessions was explicitly out of scope. It opens the first selected event and
  leaves the selection intact. Do not turn this into a queue, a loop, or
  anything that opens windows without a click.
- **"Select all" is scoped to the visible (searched/filtered) rows**, not to
  every loaded event. Selecting rows the user cannot currently see is how a
  bulk action becomes dangerous.

## 2.9.0 - Price Checker scan accuracy (parser + dedup + currency; no schema change)

- **A price must always come from the element the money was actually matched
  in.** The single worst bug in this feature's history was `candidateFrom`
  being handed a PARENT element and re-deriving a price from its whole text,
  which silently preferred whatever money appeared first - routinely a
  crossed-out "was" price or a fees-inclusive total. Any future change to
  `price_checker_scan.js` must keep passing the matched money and matched text
  down; re-parsing an ancestor "to get more context" reintroduces this exact
  bug.
- **The three rejection rules are load-bearing, not decoration.**
  `isStruckThrough`, `NON_LISTING_PRICE_RE` and `inExcludedRegion` are the only
  things standing between the scanner and old prices, fee totals and cart
  badges. They are deliberately conservative (keyword-based, never rejecting a
  bare number), and a listing they reject is COUNTED in the skip summary
  rather than silently dropped - so if one of them is ever too aggressive it
  shows up as a number in the UI instead of as missing data.
- **`findListingContainer` returns `{el, confident}` and the flag matters.**
  When it is false, metadata is read from a tight scope and the listing is
  marked `incomplete`. Reading section/row/quantity from a non-confident wide
  ancestor is how metadata used to leak in from neighbouring listings. Do not
  "simplify" this back to returning a bare element.
- **Dedup rules, and why they are asymmetric.** With a real listing id, the id
  is the WHOLE key - nothing else needs to agree, because an id is an identity
  by definition. Without one, `price_cents` stays in the key on purpose: there
  is no way to distinguish "same listing, re-read" from "a second listing at
  another price in the same row", and of those two mistakes keeping a
  duplicate is recoverable while deleting a real listing is not. `tier` is in
  the fallback key and must stay there. Do not make this more aggressive
  without a real identity to hang it on.
- **`compute_scan_stats` must never blend currencies again.** It now delegates
  to `compute_scan_stats_scoped`, which computes inside the largest
  single-currency group and returns how many listings were excluded. Listings
  with no currency are excluded rather than assumed to match the majority.
  `price_checker_analysis` was always correct here; the scanner headline was
  the one that disagreed with it.
- **The scan summary must keep adding up.** `found` = everything either layer
  recognised as money BEFORE any rejection ran; `accepted + skipped` must
  reconcile to it, and `duplicates` covers both the in-scan collapse and the
  cross-scan fingerprint rejection. If a future change adds a rejection path,
  it has to call `countSkip` too or the summary quietly starts lying.
- **Still true, still not to be changed**: Tier/Level is a market GROUPING and
  Section/Row/Seat are metadata - no pricing by section, row or seat, and no
  automatic price suggestions or repricing anywhere in Price Checker. No
  background monitoring, no scheduled scan, no polling, no CAPTCHA/anti-bot
  bypass. `detectBlocked` is detection only and must stay that way.
- **None of the DOM-level work in 2.9.0 was verified against a live
  marketplace.** That has been true of this script since 2.1.9 (network access
  to the marketplaces has never been available from the sandbox it is written
  in), and 2.9.0 additionally could not even execute the JS - there is no
  Node.js on the machine. The Rust half IS unit-tested; the browser half is
  reasoned from the code. Treat a real listings page as the actual acceptance
  test.

## 2.8.0 - Calendar: four views, two new date sources (read-only; no schema change, no migration, no index)

- **The payout/payment/fulfillment question was re-asked and re-answered, and
  the answer is written down as a TEST this time.** marko asked for all three
  again in 2.8.0. Re-derived from the live schema and command code (not from
  the 2.5.0 note): still no payout entity or date anywhere; migration 007's
  `payments` table still has ZERO live SQL in any command module; and
  `tickets.delivery_status` still has no date column. `calendar.rs`'s
  `payouts_payments_and_fulfillment_are_still_absent_from_every_response`
  test now guards this - if one of them ever becomes real, that test should
  fail loudly and be updated deliberately rather than the calendar quietly
  drifting into inventing a date.
- **What the 2.5.0 pass missed, and 2.8.0 added: Finance.** The 2.5.0
  research checked marko's three named categories against Orders/Sales/
  Tickets and never asked whether the Finance module has dates. It does:
  `finance_entries.entry_date` (a real user-entered date on a real row) and
  `recurring_expenses.next_date`. Those are now `kind = "finance"` and
  `kind = "recurring"`. **They are NOT a rebranded payout/payment** - naming
  them that would have been exactly the invented-data this feature exists to
  avoid. If a future task is tempted to rename them, the honest names are the
  point.
- **`recurring_expenses.next_date` is the ONLY real due date in this app**,
  and therefore the only thing "Overdue" may ever count. The rule mirrors
  `finance/Accounts.tsx` exactly - `is_active` AND `next_date < today` - and
  is kept independently in Rust, the same "same rule, not the same code"
  precedent `PULL_WARNING_WINDOW_DAYS` already set. **If Accounts.tsx's rule
  changes, change `recurring_in_range` too or the two silently disagree.**
  Paused templates are excluded on purpose: their `next_date` is frozen and
  deliberately not actionable until resumed (see
  `commands/finance_recurring.rs`'s own module doc comment), so showing one -
  let alone as overdue - would be showing a deadline that does not exist.
- **There is no time-of-day axis, and there must not be one until the data
  has times.** Every date the calendar reads is date-only "YYYY-MM-DD". Week
  is seven day COLUMNS, not a 24-hour timetable, and Day groups by kind
  rather than by hour. A future "nicer" week view with hour rows would have
  to invent positions for data that has none.
- **Dates stay strings, end to end.** Placement, bucketing and comparison all
  happen on ISO text; the only `new Date(...)` calls in `Calendar.tsx` are
  for grid geometry and human labels. This is what keeps an entry on the day
  it was entered on regardless of the machine's timezone - do not "tidy" this
  into date arithmetic.
- **The summary strip's 90-day lookback is a bounded compromise, not an
  arbitrary number.** It exists only so an overdue recurring item can be
  counted; `next_date` advances one occurrence at a time, so anything
  genuinely overdue is at most a few cycles back. Widening it turns a bounded
  read into a full-history one for no extra correctness.
- **Quick-add was asked for and deliberately not built.** There is no task,
  note or reminder table anywhere in this schema (checked), and marko's own
  spec said not to stand up a new task database for it in this release. If it
  is ever picked up, it needs its own design pass, not a column bolted onto
  the calendar.

## 2.7.0 - AI Import Assistant (new backend module + new panel; no schema change, no migration, no new dependency)

The first feature in this app where a model's output reaches a create form.
These are the invariants that keeps safe, and they are easy to erode one
convenient shortcut at a time.

- **`commands/ai_import.rs` must never touch the database.** It takes no
  `AppState`, opens no `Connection`, and has no insert/update path - that is
  not an accident of the current implementation, it is the enforcement of
  marko's own hard rule ("AI NIKDY nesmie priamo vytvoriť alebo meniť
  databázový záznam"). Adding a `State<AppState>` parameter to that module,
  however small the reason, is the thing this entry exists to prevent. If a
  future feature genuinely needs it, that is a design conversation with marko,
  not an incremental edit.
- **Every save still goes through the existing create commands.** The panel's
  only output is a bag of strings handed to a form's own `setState`. There is
  no second create path, and `create_event` / `create_order` /
  `create_sale_batch` and their validation are untouched. Do not "streamline"
  this by having the panel submit anything.
- **`temperature` must NOT be sent.** `ai_categorize.rs` sends
  `temperature: 0.0`, which is correct for the model IT uses; `ai_import.rs`'s
  model rejects sampling parameters with a 400. Copying that line across - or
  "making the two callers consistent" - breaks every AI import request. There
  is a test asserting the field is absent.
- **`output_config` carries BOTH `format` and `effort` as siblings.** They are
  not two top-level parameters, and `output_format` is the deprecated spelling
  of `format`. Both are asserted by tests, because getting either wrong is a
  400 that only shows up at runtime.
- **The reply's JSON comes from the first `text` block, not `content[0]`.**
  The configured model runs with thinking on by default, so a `thinking` block
  is routinely first and deserializes with an empty `text`. `first_text_block`
  exists for exactly this; do not simplify it back to an index.
- **Structured-output schema rules are strict**: every object needs
  `additionalProperties: false` AND every property listed in `required`;
  nullability must be `anyOf: [string, null]`, since "absent" isn't available.
  Add a property to `AiImportTicketGroup` and you must add it to `required`
  too - there is a test that counts them against each other.
- **`dragDropEnabled: false` on the main window is load-bearing.** With Tauri's
  default of `true`, the OS-level handler swallows file drops and no HTML drop
  event ever reaches the webview, so drag & drop silently stops working with no
  error anywhere. Nothing in the app uses Tauri's own drag-drop event (checked
  before flipping it); if something ever does, these two need reconciling
  rather than one being flipped back.
- **The Ctrl+V listener must only `preventDefault()` when it actually took an
  image.** It is a `document`-level listener, so a version that swallowed every
  paste would break text pasting in every form in the app. `imageFromClipboard`
  returning null must stay a complete no-op.
- **The `sale` kind deliberately has no seat/section/row/tier fields.** A sale
  is recorded against ticket rows that already exist (`SaleInput.ticketId`), so
  extracted seat text would have nowhere valid to go and would only invite
  someone to build a path that creates tickets from a screenshot. Adding those
  fields "for completeness" is the start of that path.
- **Two ticket groups are two orders.** `OrderInput` carries one
  section/row/tier/price for the whole order; the panel fills one group at a
  time and tells marko why. Do not add a merge, and do not invent a multi-group
  order shape - both would produce tickets whose seating or price no real
  ticket has.
- **Extracted lookups may only POINT AT existing rows.** `matchByName` returns
  null on no match and the field is then left alone. The AI must never create
  an event category, a platform or any other lookup row.
- **Cost control is part of the spec, not an optimization.** One analysis per
  explicit user action; a per-session fingerprint cache (`AiImportSession`) so
  the same image is never analyzed twice; editing extracted fields never
  re-calls; retry only from a button; exactly one API call per invocation in
  Rust with at most one transient retry. Do not add a "re-analyze as you type",
  an on-open analysis, or any background pass.
- **`release.ps1`'s `$CommitMsg` must never contain a literal double quote.**
  Windows PowerShell 5.1 does not escape an embedded `"` when it rebuilds the
  command line for a native `.exe`, so `git commit -m $CommitMsg` hands git a
  mangled argument list and git exits non-zero. The script then reports its own
  generic "git commit failed - see the message above", which points at git and
  says nothing about the real cause - it cost marko a failed release run on
  2.7.0. Every earlier message happened to be quote-free by luck (2.5.2's was
  5,115 characters and worked fine), so length is NOT the problem and never
  was. There is now an explicit guard immediately before the commit that throws
  with a real explanation; do not remove it, and do not "fix" a future message
  by escaping the quotes as `""` - that is exactly the form that fails. Use
  single quotes or rephrase.
- **2.7.0 shipped WITHOUT a build, and that includes its tests.** Same
  situation as 2.6.0 but with more at stake: this round added a new Rust module
  with 28 unit tests that have never been executed, plus new IPC types on both
  sides of the boundary. `cargo test --lib`, `cargo check --lib`, `npx tsc -b`
  and `npm run build` must be run before this tag is published, and
  `Cargo.lock`/`package-lock.json` regenerated. If anything here misbehaves,
  that is the first thing to suspect.
- **The feature is gated on the `ANTHROPIC_API_KEY` GitHub Actions secret**,
  which before 2.7.0 only gated event-category detection (where being
  unconfigured was invisible because free keyword rules still worked). AI
  import has no free fallback: without the secret its panel says "AI import
  isn't available in this build". That is a deliberate, honest dead end rather
  than a degraded guess.

## 2.6.0 - Complete visual redesign (shared design layer; no backend, no schema, no logic change)

The app's whole look was rebuilt this version. These are the traps that
creates.

- **The app's look is defined in FOUR files, and a page is not one of them.**
  `tailwind.config.js`, `src/index.css`, `src/components/ui.tsx`,
  `src/components/Layout.tsx`. The reason this matters is historical: before
  2.6.0 the same "bordered white box with a table in it" markup was
  copy-pasted around 14 pages, the same segmented-control classes were
  hand-rolled in 5 places, and the same section-label classes in 28 - which
  is exactly how two of them drifted apart. If a page needs a new visual
  pattern, add it to the layer and use it from the page. Do not restyle one
  page locally, however small the change looks.
- **`brand` is fixed identity, `slate` is the redesign's lever.** The
  `brand` ramp (600 = `#4a68f7`) was NOT touched in 2.6.0 and should not be
  touched without asking marko first - he tried a palette change in 2.0.56
  and rejected it in production (2.0.58). `slate` WAS retuned, deliberately,
  because overriding that one ramp is how ~23k lines of already-written
  `bg-slate-N`/`text-slate-N`/`border-slate-N` change at once. Its endpoints
  are no longer Tailwind's published defaults - that is intentional, not
  drift, so do not "restore" them.
- **`.th-c-narrow`/`.td-c-narrow` still keep their exact 2.0.37 metrics.**
  The redesign changed their color and tracking, never their `px-1` padding
  or `text-[11px]` size. Those two values were measured against real
  formatted data in three locales to guarantee no horizontal scrollbar at
  the app's minimum window width - see the 2.0.37 note in this file. Same
  for every table's `colgroup` percentages and `useNarrowTables()`'s
  breakpoint: untouched by 2.6.0, and not to be adjusted "for balance."
- **`.table-shell` owns vertical scrolling, and its cap is a guess with an
  escape hatch.** `max-height: calc(100vh - var(--table-inset, 13.5rem))`
  assumes roughly a page header plus one filter row above the table. A page
  with taller chrome will scroll the page a little AS WELL as the table;
  the fix is `style={{ ["--table-inset"]: "18rem" }}` on that shell, not a
  new wrapper. Event Detail stacks two tables on one tab and uses
  `.table-shell-compact` (a fixed 24rem) instead, for the same reason.
- **Sticky headers must stay opaque.** `.table-shell thead th` /
  `.table-flush thead th` set `background-color: var(--surface-muted)`
  explicitly. A translucent sticky header lets rows show through as they
  scroll under it - the exact dark-mode bug 2.4.4 fixed once on the old
  Control Center page. It is fixed for every table at once now; do not
  reintroduce a `dark:bg-slate-800/60`-style translucent header on a
  `<thead>`.
- **`STATUS_TONES` keys are business vocabulary, not styling.** 2.6.0
  restyled every tone with one recipe but changed no key and no mapping.
  Adding, removing or re-pointing a key changes what a status LOOKS LIKE to
  marko, which is a product decision - the color recipe is not.
- **`prefers-reduced-motion` collapses durations to 0.01ms rather than to
  `none`.** That is deliberate: `lib/toast.tsx` sequences a toast's removal
  off `animationend`, so an animation that never runs would hang it. Do not
  "simplify" that media query to `animation: none`.
- **The shimmer keyframe lives in `index.css`, not in the Tailwind config.**
  Tailwind v3 only emits `@keyframes` for keyframes referenced through a
  named `theme.animation` entry, so an `animate-[shimmer_...]` arbitrary
  value would compile to an animation with no keyframes and silently do
  nothing. `.skeleton::after` writes `animation: shimmer 1.4s infinite`
  directly, next to the existing `fadein`/`pop-in`/`toast-out` blocks.
- **`ModalFooter` is full-bleed via negative margins (`-mx-5 -mb-4`) and so
  is coupled to `Modal`'s own `px-5 py-4` body padding.** They are a matched
  pair; changing one without the other leaves a footer that doesn't reach
  the panel edges. All 22 call sites render it as a direct child of the
  modal body - keep it that way.
- **2.6.0 shipped WITHOUT a build.** It was implemented on a machine with no
  Node.js and no Rust toolchain; `npx tsc -b`, `npm run build` and
  `cargo check --lib` were never run, and `Cargo.lock`/`package-lock.json`
  had their version entries hand-edited instead of regenerated. marko was
  told and chose to proceed. If anything from this version misbehaves, that
  is the first thing to suspect - and the first thing to do is run those
  three commands plus `cargo check` / `npm install --package-lock-only`.

## 2.5.2 - "Forgot password?" deep-link flow; Discord sign-in deferred (frontend + new tauri-plugin-deep-link, no schema change)

marko asked for both after 2.5.1; this section covers what to know before
touching either area again.

- **Discord sign-in was NOT built.** If picking this up later: Firebase has
  no native Discord provider (unlike Google) - it needs a Cloud Function
  (Firebase Admin SDK, `createCustomToken`) to bridge Discord's OAuth into
  the same Firebase-backed identity/approval-gate/per-account-database
  system Google/email already use, which requires this project's first Cloud
  Function ever (none exist - no `firebase.json`/`.firebaserc` anywhere in
  this repo, confirmed before writing this) and upgrading to Firebase's paid
  Blaze plan (a billing card on the project - marko chose against this for
  now, same reasoning as below).
- **The password-reset link deliberately does NOT use a typed short code**,
  even though that was marko's own first request - a real short-code flow
  needs exactly the same Cloud Function + Blaze plan as Discord above
  (Firebase's client SDK can only send its own link-based reset email;
  changing a signed-out person's password needs either that link's own
  oobCode or a trusted backend). This was surfaced back to marko directly
  (not silently built or silently downgraded) - he chose a deep link into the
  app instead. Don't "simplify" this to a typed code later without
  re-confirming he still wants to pay for that infrastructure.
- **`PASSWORD_RESET_ACTION_CODE_SETTINGS` (`lib/firebase.ts`) and
  `docs/reset-redirect.html` are a matched pair - changing one without the
  other breaks the flow silently.** The `url` in the former must always match
  wherever the latter is actually published; if the GitHub Pages site or file
  path ever moves, both need updating together, and the new URL needs
  re-adding to Firebase Console -> Authentication -> Settings -> Authorized
  domains (the old one doesn't need removing, but a stale one left behind is
  a dangling authorization worth cleaning up).
- **`tauri-plugin-single-instance`'s `features = ["deep-link"]` (Cargo.toml)
  is load-bearing, not decoration.** Without it, clicking a
  `tiqrmanager://` link while TIQR is already running launches a second
  process instead of reaching the running one - see that dependency's
  existing 2.0.52 comment for why a second process touching the same SQLite
  file is a real corruption risk here, not just a UI nuisance. Don't remove
  this feature flag even if nothing seems to obviously depend on it.
- **Deep links only fire for an INSTALLED app on Windows**
  (tauri-plugin-deep-link's own documented limitation) - a `cargo tauri dev`
  build needs `lib.rs`'s debug-only `register_all()` call (see its own
  comment) to test this flow at all; don't mistake "doesn't work in dev" for
  "broken" without checking that first.
- **This repo still has no Firebase CLI project wired up, on purpose** (see
  `firestore.rules`'s own comment, unchanged by this round) -
  `docs/reset-redirect.html` was deliberately added to the EXISTING GitHub
  Pages site (`docs/` folder, same one `docs/privacy.html` already uses)
  rather than standing up Firebase Hosting, to avoid introducing a second,
  inconsistent deploy mechanism. Follow the same reasoning if a future
  feature needs one more static page.

## 2.5.1 - Ticket Center rebuilt around orders (frontend-only, no schema change)

marko's own direct follow-up on the 2.5.0 release above: Ticket Center
pulled back out of Finance and rebuilt from scratch around orders instead
of individual tickets/sale-batches. Things worth knowing before touching
any of this again:

- **`ticket_control_center.rs` (backend) is now fully orphaned.** Its one
  command, `list_control_center_tickets`, has no frontend caller anymore -
  `TicketControlCenter.tsx`, the only page that ever called it, is deleted.
  It was deliberately LEFT IN PLACE rather than removed (same
  "document, don't necessarily delete" precedent as the `payments` table
  and migration 026's tables, see the 2.5.0 entry below) - reviving it
  costs nothing, and ripping out a whole command/impl/its own test module
  wasn't part of what marko actually asked for this round. If a future task
  wants to genuinely remove it (command, `generate_handler!` entry,
  `api.ts`'s `listControlCenterTickets`, `ControlCenterTicket`/
  `ControlCenterFilters` in `types.ts`), that's a separate, deliberate
  cleanup task - don't do it as a side effect of an unrelated change.
- **`FulfillmentCenter.tsx` and its exports are gone - don't resurrect a
  cross-file import to them.** `isReadyToComplete`/`matchesFulfillmentCategory`/
  `FulfillmentCategoryKey` no longer exist anywhere; nothing else in the
  app imported them (confirmed by grep before deleting), so nothing else
  needed updating when the file went. `TicketCenter.tsx`'s own
  `matchesCategory` is a fresh, order-grain reimplementation of the same
  IDEA (payment/delivery completeness), not a port of that code.
- **`OrderDetail.tsx`'s `backTo` allowlist now includes `/ticket-center`.**
  If Ticket Center's own route path ever changes, update the allowlist
  (and `backLabel`'s matching ternary branch) in the same change - the
  existing "arrived from X, Back goes to X" convention silently degrades to
  "Back to orders" instead of erroring, so a mismatch here is easy to miss
  without deliberately testing the click-through.
- **Ticket Center's own "Completed"/category logic depends on
  `orderCompletionChecks`/`completionStatus`, imported from `Orders.tsx`.**
  Don't change what "done" means for an order (the Sold/Delivered/Paid
  checks) without checking `TicketCenter.tsx`'s own 4 category thresholds
  (`availableCount`/`paidCount`/`deliveredCount` vs `soldCount`) still make
  sense against the new definition - they read the same `OrderRecord`
  fields directly, not through `orderCompletionChecks` itself, so a change
  to one won't automatically flow through to the other.
- **The sidebar's top-level order (`Layout.tsx`'s `NAV` array) is now
  marko's own explicit, named sequence** - Dashboard, Tickets, Price
  Checker, Pulls, Finance, Ticket Center, Calendar. Don't reshuffle it for
  "consistency" or alphabetical order in a future change without checking
  with him first; this exact order was the one thing he corrected out of
  the whole 2.5.0 delivery.
- **A zip/release report for 2.5.1 was built and delivered, but only after a
  separate "zabal to" (package it) request** - marko's own message right
  after this round's code changes signaled more feedback was coming
  ("zatial toto a potom pojdeme dalej"), so packaging was deliberately
  deferred rather than produced and immediately superseded;
  `REDESIGN-2.5.1-REPORT.md` and the zip were built once he actually asked.

## 2.5.0 - TIQR Operations Calendar (new read-only aggregation page, no schema change)

marko's own spec for a cross-domain Month/Week calendar, delivered directly
after the 2.4.4 round above (see that entry - both shipped together).
Things worth knowing before touching any of this again:

- **Only 5 of marko's 8 originally-named candidate categories are real -
  do not add the other 3 back without genuinely new underlying data.**
  `commands/calendar.rs` supports event/order/sale/pull/attention only.
  **Payouts**: there is no distinct "payout" entity, table, or date
  anywhere in this app - "Payout" exists ONLY as Google Sheets
  column-header text (`orders_sheet_sync.rs`'s "Payout Per Ticket"/"Payout
  status"), aliasing `Sale.sale_price_cents`/`Sale.payment_status` 1:1.
  **Payments**: migration 007's `payments` table exists in the schema
  (readable, migrated) but has ZERO live Rust command code anywhere that
  reads or writes it - the `payments.rs` its own migration comment
  references was never built. This is now a SECOND confirmed instance of
  the "schema-present-but-functionally-dead" shape this codebase already
  has once (migration 026's `price_checker_monitor` tables, orphaned since
  2.4.2 for a different reason - a shipped-then-removed feature, kept per
  the forward-only migration rule) - `payments` was more likely laid down
  ahead of a feature that was never actually built at all, not
  shipped-then-removed, but the practical result for anyone reading this
  schema is the same: a table existing is NOT proof a feature exists.
  **Fulfillment**: `tickets.delivery_status` is a plain free-text enum
  ("Delivered"/"Not delivered"/etc, see `Ticket::delivery_status`'s own doc
  comment) with NO associated date column anywhere - no `delivery_date`/
  `delivered_at`/`delivery_deadline` exists. If any of these 3 ever gains a
  real, written-to date column in a future task, re-derive this list from
  the actual schema + command code again rather than assuming this note is
  still exhaustive.
- **`pulls.transfer_deadline` is NOT the pull calendar date - use
  `pulls.event_date`.** This is the SAME deprecated column
  `PROTECTED_AREAS.md`'s `models.rs` doc comment already flags (1.9.8
  replaced it with a client-side "N days before the event" warning
  computed from `event_date`) - confirmed again here since it's exactly
  the kind of trap marko's "don't invent a date" instruction is guarding
  against. `commands/calendar.rs`'s pull severity mirrors Pulls.tsx's own
  `WARNING_WINDOW_DAYS`/`daysUntil` logic independently in Rust
  (`PULL_WARNING_WINDOW_DAYS = 3`) rather than importing across a
  page-file boundary - same "same rule, not the same code" precedent
  `attention_center::event_is_done` already set for mirroring Orders.tsx's
  `isOrderDone`. If Pulls.tsx's own warning window ever changes, update
  `PULL_WARNING_WINDOW_DAYS` in `commands/calendar.rs` to match, or the two
  will silently disagree.
- **Pulls has no per-record detail route.** A calendar "pull" entry's
  `linkKind` is `"pulls"` with `linkId: null`, and always navigates to the
  Pulls LIST page (`/pulls`), not a per-pull page - there isn't one
  (`PullEditModal` opens straight off the list; no `/pulls/:id` route
  exists in `App.tsx`). If a pull detail route is ever added, revisit
  `pulls_in_range` in `commands/calendar.rs` (and `CalendarEntry.linkKind`'s
  own doc comment in `models.rs`) to link there directly instead.
  Event/order/sale entries all link to their existing, unchanged detail
  routes exactly as Attention Center/Ticket Control Center/Fulfillment
  Center already do for the same records - no new detail view was added.
- **Read-only aggregation only, like Attention Center/Inventory
  Intelligence - `calendar.rs` must never become a second place that
  writes to Orders/Tickets/Sales/Pulls/Attention/Finance.** It also
  deliberately does NOT call into `orders::list_orders_impl`/
  `sales::list_sale_groups_impl`/`pulls::list_pulls_impl` and reshape their
  results - each kind gets its own small, purpose-built SELECT (same "each
  view aggregator writes its own query" convention `ticket_control_center`'s
  own doc comment already explains), reusing only `sales::GROUP_KEY_EXPR`
  (grouping) and `attention_center::get_attention_center_impl` (the
  "attention" entries + event severity) directly. A sale batch's shown
  amount is a deliberately SIMPLER variant of `SaleGroup`'s own
  revenue-currency rule (`None` whenever the batch's lines don't all share
  one `sales.currency`, without SaleGroup's extra profit/margin/ROI
  machinery) - if a future task needs Calendar to show real profit/margin
  for a sale entry, reuse `SaleGroup`'s own fields properly rather than
  extending this simplified version ad hoc.
- **No new index was added for `pulls.event_date`, on purpose.** Every
  other date column Calendar reads already has one from earlier migrations
  (`idx_events_date`, `idx_orders_date`, `idx_sales_date` - migration 001).
  `pulls.event_date` does not, but neither does `pulls::list_pulls_impl`'s
  own already-shipping `date_from`/`date_to` filter - adding one now would
  be an index added without a genuinely new reason, which marko was
  explicit not to do. Revisit only if pulls' own list ever needs one for
  an unrelated, real performance reason.

## 2.4.4 - Ticket Center consolidation, sidebar regroup, theme toggle (frontend-only, no schema/backend change)

marko's own request, delivered as one combined UI/UX round before his
separate 2.5.0 Calendar spec (see that version's own entry once it lands).
Things worth knowing before touching any of this again:

- **Ticket Control Center (2.4.3) and Fulfillment Center (2.2.12) are no
  longer standalone routes.** `/control-center` and `/fulfillment` are
  gone from `App.tsx`, and both lost their own sidebar entries in
  `Layout.tsx`. Before removing them, both were grepped across all of
  `src/` for any OTHER internal `Link`/`navigate` reference (there were
  none - each was only ever reached via its own now-removed sidebar entry)
  and for their own named exports (`isReadyToComplete`,
  `matchesFulfillmentCategory`, `FulfillmentCategoryKey` - all local to
  `FulfillmentCenter.tsx` itself, nothing else imports them). Both
  components are now mounted by `src/pages/finance/TicketCenter.tsx`
  instead, as two subtabs under Finance's own tab strip (5th tab, "Ticket
  Center") - completely unchanged internally except the 3 Control Center
  fixes below, and each dropped its own `<PageHeader>` (the outer Finance
  tab pill + this subtab pill already label it - matches Finance's other 4
  tabs, none of which repeat their own title as a second header either).
  **If either page ever needs a standalone route/sidebar entry again,
  that's a real routing change, not just re-adding a `NAV` entry** - it
  would need its own `<Route>` in `App.tsx` again too.
- **Sidebar "Tickets" group is an accordion, not a hub page.** marko's
  spec said "tickets, ktorý si vieš naň kliknúť a zobrazia sa ti events,
  orders tickets sales inventory" - two readings existed: (a) a sidebar
  disclosure revealing 5 existing, unchanged routes as nested links, or
  (b) consolidating those 5 pages into one hub page with internal tabs
  (the same treatment Ticket Center just got above). Went with (a) -
  `TICKETS_GROUP_CHILDREN`/`NavItem` in `Layout.tsx` - since (b) would mean
  re-architecting 5 large, independently-stateful pages (Events, Orders,
  Tickets, Sales, Inventory) that are deep-linked from all over the app
  (`/orders/:id` links from Dashboard, Attention Center, etc.) into a
  shared tab shell - a much bigger, riskier "new parallel system" than
  marko's own "reuse existing, no redesign" instructions would suggest he
  wanted from one sidebar-wording line. **If marko actually wants reading
  (b), that's a separate, much larger task - flag it back to him rather
  than assuming.** Every one of the 5 routes (`/events`, `/orders`,
  `/tickets`, `/sales`, `/inventory`) is 100% unchanged either way.
- **Settings -> Appearance is gone, not duplicated.** The old 3-way Light/
  System/Dark picker (`THEME_OPTIONS` in `Settings.tsx`) was deleted along
  with its `SECTIONS` entry; the sidebar's new one-click toggle
  (`Layout.tsx`) is the only theme control left, and it calls the exact
  same `lib/theme.ts` `useTheme()` hook the old picker used to - the
  persisted `app_settings` key (`"theme"`) and its values
  (`"light"|"dark"|"system"`) are unchanged, so an existing install's
  saved preference still applies correctly on next launch. The new toggle
  is binary by design (marko's own "jedným klikom zmeniť medzi bielym/
  čiernym") - clicking it always writes an explicit `"light"` or `"dark"`,
  never `"system"`. A fresh install still defaults to `"system"`
  (`useTheme`'s own initial state, untouched) - there is just no UI left
  that writes `"system"` explicitly once you've clicked the toggle once.
- **Sticky header dark-mode bug, and where else to check for it.** Ticket
  Control Center's sticky `<th>` background was `dark:bg-slate-800/60` -
  translucent, copied from this app's ordinary (non-sticky) `<thead
  className="... dark:bg-slate-800/60">` convention used elsewhere (e.g.
  `FulfillmentCenter.tsx`), where 60% opacity is harmless because nothing
  ever scrolls underneath a non-sticky header. It is NOT harmless on a
  `position: sticky` header actively covering scrolling rows - marko's
  screenshot showed scrolled-past row text visibly bleeding through the
  header. Fixed to a fully opaque `dark:bg-slate-800` for this one sticky
  use. **This table is still the only sticky-header table in the app** (see
  its own 2.4.3 entry above) - if another one is ever added, give its
  sticky background full opacity from the start rather than copying the
  translucent non-sticky convention.
- **"Ticket / Seats" column is now "Seats"-only** (Control Center) - the
  ticket code no longer renders in that cell at all (still in its `title`
  tooltip, and still shown on Order Detail/Sale Detail, which is what the
  row's own click already opens). Don't reintroduce the code into this
  cell without checking marko still wants Seats-only.
- **Order cell is independently clickable** (Control Center) - opens Order
  Detail directly (`stopPropagation`) regardless of what the row's own
  click does (Sale Detail for a sold ticket, Order Detail otherwise - see
  `openDetail`). Same pattern `FulfillmentCenter.tsx`'s own row-level
  "Open" link already used.
- **Dashboard's "Sales by platform" no longer has its own
  `overflow-y-auto`/`max-h-72`.** marko's own request to remove that
  nested scrollbar entirely (some OS/browser combinations render a
  persistent scrollbar gutter on it even at 4 rows, his own screenshot).
  Replaced with the exact same slice + "Show N more" `ShowMoreToggle`
  pattern the 3 Activity-tab Recent cards already use
  (`RECENT_LIST_PREVIEW_COUNT`) - a new `platformsExpanded` state, not a
  new component. If a business's own distinct-platform count ever gets
  very large, this card can now grow tall rather than scroll internally -
  same tradeoff the Recent cards already accept.

## 2.4.3 - Ticket Control Center (new page, 1 new backend module, no schema change)

marko's own spec: one dense work screen ("Ticket Control Center",
`/control-center`) to manage/check tickets across EVERY event at once,
built entirely on the EXISTING `tickets`/`ticket_listings`/`sales` data -
explicitly NOT a new parallel ticket system. New files:
`src-tauri/src/commands/ticket_control_center.rs` (one read-only list query,
`list_control_center_tickets`) and `src/pages/TicketControlCenter.tsx`. See
`commands::ticket_control_center`'s own module doc comment (Rust) for the
full query design. Things worth knowing before touching any of this again:

- **A ticket currently listed on more than one marketplace at once produces
  more than one row in this view - one per (ticket, listing) pair, same
  fan-out `ticket_listings::list_ticket_listings_for_event_impl` already
  produces for its own, listings-only view.** A ticket with zero listings
  still appears exactly once (`LEFT JOIN`). `TicketControlCenter.tsx`'s
  `rowKey()` (the listing's own id, or a NEGATED ticket id when there is no
  listing) is what gives each such row a stable, unique selection key even
  though `ControlCenterTicket.id` repeats across a ticket's own rows - bulk
  actions dedupe back down to distinct ticket ids (or listing ids) before
  calling anything, so selecting both of one ticket's rows never double-
  submits it.
- **New additive, read-only signal: `ControlCenterTicket.isRefunded`.** The
  active-sale join this view uses (`LEFT JOIN sales sa ON sa.ticket_id=t.id
  AND sa.payment_status != 'refunded'`) is the SAME guarded shape
  `tickets::BASE_SQL` already uses (migration 004, BUG #1) - untouched,
  still the correct join for `sale_id`/`sale_payment_status`. But that guard
  structurally means a refunded-and-not-yet-resold ticket's
  `sale_payment_status` reads identically to a never-sold ticket's (both
  `None`) - there was no existing way to tell them apart. `isRefunded` is a
  new, purely additive `EXISTS (SELECT 1 FROM sales WHERE ticket_id=t.id AND
  payment_status='refunded')` correlated subquery added ONLY to this new
  query - it does not touch, and is not read by, `tickets.rs`,
  `ticket_listings.rs`, or any refund/resell logic anywhere. It exists
  solely so the "Refunded" Quick Filter and the Payment status column's own
  badge can surface this case. **The manual "Payment status" filter dropdown
  deliberately has no "Refunded" option** - filtering the active-sale-only
  join for `payment_status='refunded'` would always return zero rows;
  "Refunded" is reachable only via the Quick Filter, which uses
  `refundedOnly`/`isRefunded` instead. Don't add a "Refunded" option to that
  dropdown without changing what it filters against.
- **"Listing price" coalesces two different columns, on purpose - same
  precedent as Inventory Intelligence's own Overview cards ("2.2.6" entry
  below).** `COALESCE(tl.price_cents, t.listing_price_cents)`: the ticket's
  real per-marketplace `ticket_listings.price_cents` for THIS row's own
  listing when one exists, else the legacy single `tickets.listing_price_
  cents`. Not unified into one concept elsewhere in the app - don't "clean
  this up" without checking both are still meant to stay separate systems.
- **`BulkTicketField::Tier` (models.rs) added - supersedes the "2.2.7" entry
  below's "No bulk-tier-edit was added" note.** marko's own Control Center
  spec explicitly asked for a "change tier" bulk action, so
  `bulk_update_tickets_impl` (tickets.rs) now has a 5th column arm
  (`Tier => "tier"`) and `BulkTicketEditBar.tsx`'s shared `FIELD_OPTIONS`
  has a 4th entry ("Tier / Level") - this benefits Sale Detail/Order Detail
  too, not just the Control Center, since all three share that one
  component. Still no bulk `status` support anywhere - that guard is
  unrelated and untouched.
- **`tickets::LIST_CAP` (was private) is now `pub(crate)`** so this new
  module's own list query reuses the exact same 5000-row safety cap instead
  of a second hardcoded number. Purely a visibility change - the constant's
  value and `list_tickets_impl`'s own behavior are untouched.
- **"Change listing status" and "Export selected" call existing, unmodified
  commands directly** (`bulk_update_ticket_listings_status`,
  `export_tickets_csv_selected`) - neither `ticket_listings.rs` nor
  `csv_export.rs` was touched by this task. The Control Center's own
  selection already happened in its own table, so "Export selected" skips
  `ExportPickerModal`'s search-driven picker UI entirely and just reuses its
  same save-dialog-then-export shape directly.
- **No Sort control** - marko's spec listed ZOBRAZENIE/FILTERS/QUICK
  FILTERS/SEARCH/BULK, not a sort, so the backend applies one fixed order
  (soonest event date first, nulls last, then ticket id) and the page has no
  sort dropdown. Don't add one without checking marko actually wants it -
  this was a deliberate "don't add UI surface nobody asked for" call, not an
  oversight.
- **First page in this app where a table owns its own scroll (`max-h-[68vh]
  overflow-y-auto` with a sticky `<thead>`/`<th>` inside it) instead of
  letting the whole page grow past the window.** marko's own "žiadny
  zbytočný page scroll (tabuľka môže mať vlastný scroll)". `sticky` is
  applied per-`<th>`, not on `<thead>` itself (more reliable across engines
  once a table also uses `border-collapse`, which every table in this app
  does). The filters/quick-filters row above the table is ALSO `sticky
  top-0` inside `main`'s own scroll, independently. `68vh` is a plain,
  un-measured constant (unlike `useNarrowTables`' own 1649px breakpoint,
  which WAS measured against real rendered content) - safe to tune in one
  place if marko wants the table taller/shorter.
- **Column set was trimmed from marko's literal 12-field list for density**:
  Event name and Event date render as one combined cell (name + date
  subtext), not two table columns - same pattern Orders.tsx/ExportPickerModal
  already use for pairing a name with a date. Marketplace has no column of
  its own either - its name renders as a small subtext line inside the
  Listing status cell instead, since without it two of one ticket's own rows
  (one per marketplace) would otherwise look visually identical. Flagged
  here as a "smallest consistent solution" judgment call, not an oversight -
  revisit if marko wants Event date or Marketplace broken out as their own
  columns.
- **Order, Tier, and Purchase price hide below the shared `useNarrowTables()`
  breakpoint** (same 1649px breakpoint every other table uses) - a plain,
  un-measured judgment call about which of the 12 columns are least critical
  to keep, NOT verified against real rendered content/locales the way
  Tickets.tsx's own narrow-mode column set was (see that page's own 2.0.37/
  2.0.38 entries) - there was no Playwright/browser check available for this
  task. Revisit the exact hidden-column set or the widths in
  `TicketControlCenter.tsx`'s two `<colgroup>`s if marko reports anything
  cramped.

## 2.4.2 - Live Market Monitor removed; Price Checker back to manual-only

**Read this before touching migration `026_price_checker_market_monitor.sql`,
`price_checker_analysis.rs`'s `group_by_tier`, or before ever creating a new
migration file.** marko decided he does not want the 2.4.1 Live Market
Monitor feature in the app at all
(*"TÚTO FUNKCIU NECHCEM V APLIKÁCII VÔBEC"*) and asked for it removed
entirely, with Price Checker returned to a purely manual tool - no
background/scheduled scanning, no automatic monitoring, ever. Everything
2.4.1 added was deleted: backend module `price_checker_monitor.rs` and its
2 commands, both scan-result hooks in `price_checker_scanner.rs`, the
`market_alert` Attention Center category (`push_item` reverted to its
original 2-shape key), Auto Monitor, "Scan All", the Live Market Monitor
panel, the Market History view, and every related Rust struct/TS type. See
the "2.4.1" entry directly below (trimmed to history only) for what used to
be here, `CHANGELOG.md`'s "2.4.2" entry for the removal itself, and
`REDESIGN-2.4.2-REPORT.md` for the full file-by-file report. Price Checker's
own pre-existing functionality (event selection, marketplace links, the
Visible Scanner, Market Analysis, tier/section grouping, price history, Your
Tickets comparison) is unchanged - no redesign.

This removal leaves two invariants behind that the deleted feature's own
entry can no longer explain, since the code it was protecting is gone:

- **Migration `026_price_checker_market_monitor.sql` and its 4 tables
  (`market_snapshots`, `market_snapshot_tiers`, `market_source_status`,
  `market_alerts`) are now permanently orphaned - NOT deleted, and never to
  be deleted.** Unlike the "2.4.0 (pre-release direction)" entry below,
  where reusing migration number "026" was verified safe because that
  migration had never shipped to anyone, **this 026 migration DID ship** -
  it was part of the real, released 2.4.1 build, so marko's own installed
  copy has already run it and may hold real snapshot/alert history in these
  tables. This codebase's forward-only migration rule means an
  already-applied migration is never deleted, edited, or renumbered, even
  once every table it created becomes unused - so the migration file and
  its 4 tables stay in the schema forever, unused by any application code
  from 2.4.2 onward. **Never delete this migration file or these tables,
  and never reuse the number "026" for anything. The next new migration is
  027.**
- **`price_checker_analysis.rs`'s `group_by_tier` stayed `pub(crate)`,
  deliberately not reverted to private.** 2.4.1 bumped its visibility so
  `price_checker_monitor.rs` could reuse it; that module is gone, so
  nothing outside `price_checker_analysis.rs` needs the wider visibility
  anymore, but this cleanup left it as-is rather than make a cosmetic-only
  touch to this protected Market Analysis file for zero functional gain.
  Harmless - noted here so a future session doesn't wonder what still
  depends on it.

**Verification**: `cargo test --lib` (1026 passed, -32 removed with the
feature, 0 failed, 3 ignored), `npx tsc -b`, `npm run build` all clean.

## 2.4.1 - Price Checker Live Market Monitor - REMOVED in 2.4.2, kept as history only

Built and shipped as **2.4.1** (briefly planned as a reused 2.4.0, until
redelivering the report/zip under filenames already used once before in
this same chat for the cancelled direction forced one more version bump -
see `CURRENT_STATE.md`'s "## Version" note): every online/live-market
capability folded directly into Price Checker instead of a separate
feature - EVENT -> MARKETPLACE SOURCES -> SCAN -> SNAPSHOT -> HISTORY ->
CHANGE DETECTION -> MARKET ALERTS, built entirely on top of the
already-shipped Visible Scanner (2.1.9) and Market Analysis (2.2.0):
backend module `price_checker_monitor.rs` (migration
`026_price_checker_market_monitor.sql`), an Auto Monitor ON/OFF toggle plus
"Scan All", a Live Market Monitor panel and Market History view per
marketplace card, and a 6th Attention Center category ("LIVE MARKET
ALERTS" / `market_alert`, titled differently from marko's own spec wording
"MARKET ATTENTION" because that title was already taken by the existing
`outside_market_price` box - see the 2.2.11 entry's "box title <->
category mapping" note).

marko reviewed this in production and asked for it to be removed entirely
- see the "2.4.2" entry above for what that removal did and the two
invariants (orphaned migration 026, `group_by_tier` staying `pub(crate)`)
it left behind. **None of the code, commands, structs, types, routes, or UI
this feature added still exist in this codebase.** If the detailed original
design (thresholds, transition-only failure alerting, the third `push_item`
key shape, the offline-cache guarantee, etc.) is ever useful as a reference
for a differently-shaped future feature, see `CHANGELOG.md`'s "2.4.1" entry
or `REDESIGN-2.4.1-REPORT.md` - do not assume any of it still applies here.

## 2.4.0 (pre-release direction) - "Live Event Intelligence Foundation" - BUILT THEN FULLY REVERTED, never shipped

Designed and built in full within the same release cycle that ultimately
shipped as 2.4.1 - briefly also labeled 2.4.0 (a new
`event_online_sources` table + `migrations/026_live_event_intelligence.sql`,
the whole `commands/live_event_intelligence.rs` module and its 7 commands,
`db::LiveIntelSession`/`AppState::live_intel_sessions`, a matching
`EventOnlineSource*`/`LiveEventSource`/`LiveIntel*` family in `models.rs`/
`types.ts`/`api.ts`, and an `EventDetail.tsx` UI block above Inventory
Intelligence) - but never released to marko as a real build, only handed
over as a review package. After reviewing it, marko cancelled the whole
direction outright ("Predchádzajúci nápad 'Live Event Intelligence'
RUŠÍME ÚPLNE") in favor of putting all online/live-market functionality
directly inside Price Checker instead - see this file's own "2.4.1 - Price
Checker Live Market Monitor" entry (below the "Long-standing invariants"
section is the wrong place to look - new entries go at the top of this
file, so the real entry sits above this one) for what actually shipped as
2.4.1.

Every trace was removed, not just hidden: the migration file itself, the
`event_online_sources` table, both session-state additions in `db.rs`, the
entire `live_event_intelligence.rs` module and its `mod.rs`/`lib.rs`
registrations, every matching struct/interface/wrapper on both the Rust and
TypeScript sides, and the complete `LiveEventIntelligenceBlock`/`SourceRow`/
`LiveIntelWindowModal`/`ConnectManuallyModal` section of `EventDetail.tsx`
plus its call site and now-unused imports (`listen`, `openUrl`, `IconCheck`,
`IconRefresh` - the latter two confirmed unused anywhere else in that file
before removal). This file's own detailed design notes for that build (the
standalone-table rationale, the verified/active flag split, the duplicated-
window-mechanism reasoning, the no-backend-HTTP-call rule, the no-Price-
Checker-coupling rule) were removed along with the code, since keeping
"read this before touching `commands/live_event_intelligence.rs`" style
guidance for a file that no longer exists would only mislead a future
session - see `CHANGELOG.md`'s own "2.4.0 (pre-release direction, never
shipped) - Live Event Intelligence Foundation" entry (kept, additive, per
this file's own "Process/packaging invariants" section below) if that
original design is ever useful as a reference for a differently-shaped
future feature.

**Migration number "026" was reused, not permanently retired - this is a
narrower, different case from 2.3.0's below, not the same rule.** 2.3.0 had
to move the version number forward after a revert because the auto-updater
had already offered a real build to real installs; this Live Event
Intelligence direction never shipped ANY build - reviewed only - so no
install anywhere has ever recorded a migration literally named
`026_live_event_intelligence`, and the file was deleted outright rather
than left as a permanently-skipped number. The real 2.4.1 release's own new
migration(s) start at `026_` again. If a THIRD direction is ever built and
reverted before release, re-check this same fact (has anything with that
migration number actually been installed anywhere?) before deciding whether
reusing the number is safe - it depends entirely on that, not on how the
version number itself was handled.

## 2.3.5 - Sync/push behavioral redesign (self-healing push, real sync diff, async commands)

**Read this before touching `orders_sheet_sync.rs`'s sync/push functions, or
either module's `#[tauri::command]` wrappers, again.**

**1. All 11 sheet-sync commands are now `async fn` + `spawn_blocking` -
never add a new one as a plain synchronous `fn`.** `orders_sheet_sync.rs`
(`sync_orders`, `push_orders`, `sync_sales`, `push_sales`, `force_push_sales`,
`create_orders_sheet`, `setup_orders_sheet`) and `pulls_sheet_sync.rs`
(`sync_pulls`, `push_pulls`, `create_pulls_sheet`, `setup_pulls_sheet`) all
follow the exact pattern `google_auth.rs`'s `start_google_sign_in` set in
2.0.13, and that `commands/notifications.rs`'s own module doc comment
already names explicitly:
```rust
#[tauri::command]
pub async fn NAME(app: tauri::AppHandle) -> AppResult<T> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let conn = state.db.lock().unwrap();
        NAME_impl(&conn)
    })
    .await
    .map_err(|e| AppError::External(format!("the ... task did not complete cleanly: {e}")))?
}
```
Takes `AppHandle`, not `State<AppState>`, ON PURPOSE - `AppState::db` is a
bare `Mutex<Connection>`, not `Arc`-wrapped, so `State<'_, AppState>` cannot
be moved into a `'static` `spawn_blocking` closure (a real Rust lifetime
constraint, not a style choice); `app.state::<AppState>()` (the `tauri::
Manager` trait - both files needed a fresh `use tauri::Manager;`, `State`
was removed from both since nothing else in either file still used it)
re-derives the identical managed state from inside the closure instead. Only
the `_impl` functions changed callers, never their own internal logic - the
whole point was zero risk to the sync/push logic itself while fixing the
freeze. Before this, EVERY click of any sync/push button froze the entire
app - Tauri dispatches a non-async command straight onto its single main/
IPC thread, and these commands all do blocking `reqwest::blocking` network
I/O through Google Sheets. Confirmed via the exact same bug class this
codebase already hit and fixed once for Google sign-in (2.0.12->2.0.13).
**A new sheet-sync command (or any command doing real network I/O) must be
written this way from the start - a plain `fn` here is a regression, not a
style nit.**

**2. Order sync (`apply_order_rows`) now diffs and updates an already-linked
row - but ONLY 5 specific fields, and this boundary is load-bearing, not
arbitrary.** `OrderRowSnapshot` (right above `apply_order_rows`) tracks
`platform_name`, `purchase_date` (the sheet's "Date (DD/MM/YYYY)"),
`currency`, `notes` (Email), `external_reference` (Order ID) - and nothing
else. **`quantity`/`unit_price_cents`/`Total Purchase Price` are
deliberately NOT in this snapshot, full stop - never add them without
asking marko first.** `insert_order_with_tickets` allocates each ticket's
exact-cent purchase cost from those 3 numbers at creation time
(`allocate_cents`); silently re-deriving/rewriting that allocation from a
later sheet edit is exactly the "protected financial logic, don't touch
without asking" territory the 2.0.53 currency-push feature already drew a
line around for the PUSH direction - this is the same line, drawn for the
SYNC (pull) direction instead. A sheet-side change to any of those 3 fields
on an already-linked row is simply invisible to `OrderRowSnapshot` - not
flagged, not applied, not even validated - exactly today's (pre-2.3.5)
behavior for them, unchanged. The 5 tracked fields carry no such risk (all
5 are already safely editable after the fact via `update_order_impl`/the
manual "Edit order" form; `external_reference` is the one exception - not
part of that form, but always a plain, cost-free UPDATE, same as this
module's own create path already performs). Legacy `'{}'` snapshots (every
order linked before 2.3.5) need no migration: `OrderRowSnapshot` derives
`Default` with container-level `#[serde(default)]`, so `'{}'` parses as
all-blank fields, looks "different" from any real row on its very next
sync, and silently backfills a real snapshot through the ordinary update
path - never hits the "unreadable snapshot" error branch. Same two-sided
conflict check as Pulls (`order.updated_at > link.last_synced_at`) before
applying anything. **Sales sync (`apply_sales_rows`) was deliberately NOT
given equivalent diff-and-update logic this round** - its own "already
fully sold" branch only ever (idempotently) retries the pull-info link, and
marko's complaint was scoped to Orders/Sales sync/push as a pair described
at a high level, never specifically to Sales' own resale_status/delivery_
status/payout fields on an already-sold row. If he reports that gap
specifically, port the same snapshot-diff pattern there, still never
touching `Sale.sale_price_cents`/an already-booked sale's amount for the
same cost-allocation-adjacent reason as above.

**3. Push Orders is self-healing by marker; Push Sales deliberately is
not (and doesn't need to be) - do not "fix" Sales to match.**
`apply_order_push` now treats an already-linked order as needing a fresh
append when its marker (the order's own `code`) is missing from the sheet's
CURRENTLY-FETCHED data, not just when it was never linked at all - re-using
the existing code, never generating a new one, and never re-inserting the
`sheet_sync_links` row (the old one was never wrong). **This is a
deliberate, permanent divergence from `pulls_sheet_sync::apply_pull_push`**,
which treats the identical situation (linked, marker missing) as an ERROR
instead, explicitly to avoid a possible duplicate - see that function's own
doc comment. marko asked for Orders/Sales self-healing twice, explicitly,
concretely (including the literal repro: delete a row by hand, push again,
it must come back) - his words were treated as the authoritative, considered
design choice for Orders/Sales specifically, not generalized to Pulls, which
he separately described as already working correctly and asked to move past.
**If Pulls ever gets the same complaint for real, this is the entry to
re-read and the design tension to re-resolve (probably by asking him
directly, since the two data sources now deliberately disagree) - don't
assume porting 2.3.5's Orders behavior over is automatically correct for
Pulls too.** `apply_sales_push`/`apply_sales_push_internal` needed, and got,
ZERO code changes for this: neither ever creates a sheet row (`push_sales`
only ever fills Sales-sync columns of a row that already exists) - once
`apply_order_push` restores a deleted order's row (Sales-sync columns
necessarily blank again on the fresh row), the very next Push Sales already
re-fills them through its existing, unchanged "only write when every target
cell is still blank" rule. Proved end-to-end, not just by inference, in
`deleting_a_fully_sold_orders_entire_row_is_healed_by_order_push_then_sales_
push_alone` (chains `apply_order_push` -> `apply_sales_push` against one
shared, marker-linked sheet row built from a combined Orders+Sales header
layout - `combined_order_and_sales_headers()`, a closer stand-in for
marko's real one-sheet layout than `full_headers()`/`sales_headers()` are
individually). **This resolves the row-426 data-integrity gap the
"2.3.2-2.3.4" entry below flagged as needing a deliberate fix** - the next
Push Orders after 2.3.5 ships will notice that order's marker is missing
and re-add it automatically; see that entry, now marked resolved, for the
original incident.

## 2.3.2-2.3.4 - Dashboard Total cost card, and a Google Sheets push bug that took two tries

**Two `totalCostCents` fields on the Dashboard now, don't merge them.**
`data.period.totalCostCents` (Overview tab, "Purchase cost") is
period-filtered and SOLD-ONLY (`cogs_cents`, the 2.0.68 fix - it exists so
Revenue - Purchase cost = Profit reconciles for that period).
`data.inventory.totalCostCents` (new, Financials tab, "Total cost") is
all-time and covers EVERY ticket regardless of status - the true
"everything ever spent" figure marko actually asked for. Same field name
inside two different `FinanceSummary`-shaped objects, deliberately
different populations - see `CURRENT_STATE.md`'s "Current focus" 2.3.2
entry before ever touching either.

**Google Sheets push - two complaints from the same message as the card
above.** 2.3.2 shipped with neither fixed yet - marko was asked directly
first (AskUserQuestion) rather than guessed, since both live in his real,
real-money Google Sheet and this app has the only OAuth access to it (no
separate read path available to a session to check its actual contents).
His answers: row 18 is completely empty and always was; rows 19-425 also
look completely empty, he has no idea why Google jumped past them; and he
had ALREADY retried Push Orders/Sales once since noticing the missing
formulas, and they were still missing. That last answer is what unblocked
2.3.3 below - it rules out the formula gap being just the already-expected
"one push behind" lag (see that entry's own doc comment in
`orders_sheet_sync.rs`), and pointed at the row-placement bug as the more
likely shared cause of both symptoms instead of two unrelated bugs.

- **FIXED in 2.3.4 (2.3.3's first attempt was NOT enough - read this
  before trusting raw row/cell counts against this sheet again) - Push
  Orders landed a new row at 426 instead of ~18** (marko: "no mala to dat
  do 18, tam kde je posledny vynechany riadok"). Root cause:
  `push_orders_impl` (`orders_sheet_sync.rs`) called
  `google_sheets::append_values` with a bare `"A1"` range anchor and
  `insertDataOption=INSERT_ROWS` - this delegated row placement ENTIRELY to
  Google's own table auto-detection, not to anything this app tracks
  itself. `apply_order_push` never had any gap-scanning/row-reuse logic of
  its own to begin with.

  **2.3.3's first fix** computed the target explicitly from
  `data_rows.len()` (the same `"A1:AZ"` read this function already trusts
  for header/marker-column detection) instead of trusting Google's opaque
  auto-detect - sound in isolation, verified wrong in practice: marko sent
  a screenshot showing Revenue (P) and Profit (Q) filled with live formulas
  all the way to row 425, despite confirming rows 18-425 have no real order
  data. **A formula is non-empty content too** - `plan_sheet_structure_
  updates` had, at some point in this sheet's history (before this bug was
  ever investigated - the trigger is not known and not worth chasing
  further), written Revenue/Profit formulas that far down, and once
  written, nothing in this codebase ever clears them. That means `data_rows.
  len()` was NEVER a small, honest "how many real orders" number in marko's
  sheet - it already agreed with Google's own confused auto-detection,
  because both were reading the same formula residue as "the table". 2.3.3
  trusted that same contaminated count, so it reproduced the exact bug it
  was meant to close. **Lesson: raw row/cell count from a plain values.get
  is not a reliable "where does real data end" signal once a sheet has ever
  had formulas written past its real data - which, given the paragraph
  above, this app itself can cause.**

  **2.3.4's fix**: `next_append_row`/`next_append_range` now scan `data_
  rows` for the LAST row whose **marker cell** (TIQR ID column) is
  non-empty, and target the row right after it - completely ignoring
  anything else in the row, including stray formulas.  The marker column is
  the one column in this sheet ONLY this app ever writes, and ONLY for a
  row that holds a real pushed order; `plan_sheet_structure_updates` never
  touches it. 5 unit tests cover this, including
  `next_append_row_ignores_stray_formula_rows_past_the_real_data` (the
  literal "16 real + 408 stray-formula rows" shape of marko's actual sheet)
  and `next_append_row_never_reuses_a_gap_left_by_a_row_cleared_in_the_
  middle` (deliberately scans for the LAST marked row, not the first empty
  one - a row cleared out of order, e.g. an order deleted straight in the
  sheet, must never look like "the next free slot" to a future push - see
  the next bullet for exactly this happening for real). The write itself
  goes through `update_values` (exact-range overwrite, already used
  elsewhere in this file) instead of `append_values`.

  **Still does NOT retroactively clean up marko's actual sheet** - two
  things left exactly as they are, on purpose, because both mean editing
  live data this app cannot see the full context of, and neither blocks
  correct behavior going forward:
  - The stray Revenue/Profit formula residue in rows 18-425 stays (cosmetic
    only - harmless zeros, not wrong data). `ensure_orders_sheet_structure`
    will keep re-writing/re-confirming that same residue on every future
    push too (it still computes `data_row_count` from raw `data_rows.len()`,
    unchanged by this fix) - this is expected, not a regression.
  - The order that was at row 426 - marko deleted its content directly in
    the sheet while testing this (see the very next bullet).

  `pulls_sheet_sync.rs` (`push_pulls_impl`) still uses the same bare-anchor
  `append_values` pattern this fixes here - NOT touched, since marko never
  reported this symptom for Pulls and there is no confirmed evidence its
  sheet has the same formula-residue issue. If a similar "landed in the
  wrong row" report ever comes in for Pulls, this entry (both attempts,
  not just 2.3.4's) is what to port over.

- **RESOLVED in 2.3.5 (see that entry, point 3, above this one) - the order
  that used to be at row 426 was permanently "invisible" to this app.**
  While testing between 2.3.3 and 2.3.4, marko deleted that row's content
  directly in the sheet (not through the app), then ran Order/Sales sync
  again and saw no change - expected, not a bug: `apply_order_rows`
  (the PULL/sync direction, a different code path from push) treats a
  fully blank row as just a gap and silently skips it (see that function's
  own "just a gap" comment) - sync was never going to notice or repair a
  deletion either way, push or pull. The real, lingering problem was that
  order's `sheet_sync_links` row (written back when it was first pushed,
  per the 2.2.10 fix) still existing in this app's own local database, so
  `apply_order_push`'s old `WHERE NOT EXISTS (SELECT 1 FROM
  sheet_sync_links ...)` filter would never offer to push it again - the
  app kept believing it was already synced forever. 2.3.5's self-healing
  push (checks the linked marker against the sheet's CURRENT data, not just
  whether a link row exists) fixes this generically, for this order and any
  future one like it - no manual `sheet_sync_links` surgery needed. The
  next "Push orders" after upgrading to 2.3.5 re-adds it automatically.

- **Believed fixed as a side effect of 2.3.4 above, NOT independently
  verified - Revenue/Profit formulas missing on many rows**, still missing
  even after marko retried the push once before 2.3.4 shipped (ruling out
  the ordinary "next-push" lag as the full explanation - see that lag's own
  doc comment in `orders_sheet_sync.rs`). `plan_sheet_structure_updates`
  already writes one formula per row across the sheet's CURRENT full extent
  on every push (`0..data_row_count`, recomputed from a fresh `"A1:AZ"`
  read each time) - and per the formula-residue discovery above, that
  extent already reaches row 425 regardless of whether anything real is
  there. That means once 2.3.4 correctly places a new order at its real
  next row (e.g. 18), THAT SAME PUSH's own structure-refresh should already
  cover it with a formula too, with no second push needed this time - the
  residue that caused the placement bug happens to make formula coverage
  generous enough to include it immediately. **Ask marko to click Push
  Orders/Push Sales once on 2.3.4 and confirm** - if formulas are still
  missing after that, this needs a fresh report with the EXACT row
  number(s) still affected and whether the push-results panel
  (`SyncResultView`, `Settings.tsx`) showed any red error text (structure-
  refresh failures land there as "Row 0: the sheet's dropdowns/Revenue/
  Profit formulas could not be refreshed this time: ..." -
  `refresh_sheet_structure_soft_fail` - already wired, not silent) - do not
  assume this is resolved until he confirms.

## 2.3.0 - Event Lifecycle - BUILT THEN FULLY REVERTED, same session

Designed and shipped in full (derived `EventLifecyclePhase` on Events.tsx/
EventDetail.tsx, zero backend change), then marko asked to remove it
entirely and go back to the previous version after reviewing the delivered
build - no specific complaint given beyond not liking it in place. Both
files were reverted edit-for-edit to their exact pre-2.3.0 (= 2.2.12)
content; this entry's detailed design notes (phase rule, precedence, Next
Actions/pending-fulfillment sourcing, every DÔLEŽITÉ constraint check) were
removed since they described protections for code that no longer exists in
this codebase - see `CHANGELOG.md`'s "2.3.0" entry for the full original
design if it's ever useful as a reference. **If a similar event-status/
phase feature is requested again, ask what specifically didn't work about
this one first** - no concrete reason was captured this time, so
re-proposing the identical shape blind is a real risk. **Separately: the
version number was NOT rolled back to 2.2.12 even though the code was** -
marko caught this himself, reusing an old version number breaks the
auto-updater for anyone already offered a newer one - so the reverted code
shipped as version 2.3.1. See `CURRENT_STATE.md`'s "## Version" section for
the lesson this leaves for future sessions.

## 2.2.12 - Fulfillment Center

Marko's ČASŤ C from the same message as 2.2.11, shipped as its own release
right after it (explicitly requested as two separate releases). See
`REDESIGN-2.2.12-REPORT.md` (Slovak) for the full report.

- **Every DÔLEŽITÉ constraint from marko's message was checked, not just
  assumed, before this was called done:** no refund/resell logic was
  touched (this page only READS `refundedCount`/`paymentStatus`, the exact
  same fields Sales.tsx's table already reads - `refund_sale_impl` itself
  was never opened); no `batch_id` logic was touched (not referenced
  anywhere in `FulfillmentCenter.tsx`); no money/cents logic was touched
  (every amount is `formatMoneyOrMixed(g.revenueCents, g.currency)`, the
  same call Sales.tsx's table already makes - no new arithmetic on cents
  anywhere in this file); Listings/Price Checker/market pricing/Finance are
  not referenced at all; Tier/Level is not referenced at all, let alone
  used for pricing; and the existing Sales Completed/Pending rule is not
  just "consistent" but the SAME FUNCTION CALL (`isSaleGroupDone`, imported
  from `Sales.tsx`, not reimplemented) - this page is structurally
  incapable of disagreeing with Sales.tsx about what counts as done.
- **"Ready to Complete" - the one real design decision this task required,
  since marko's message didn't define it.** Traced from `SaleGroup`'s own
  field semantics rather than guessed: `soldCount` is "how many of this
  group's `ticketCount` tickets currently have status 'sold' - normally
  equals `ticketCount`, lower only when a line was refunded" (its own doc
  comment, `lib/types.ts`). `isSaleGroupDone` requires `soldCount ===
  ticketCount` (among other things) OR a full refund - so the ONLY way a
  group can be simultaneously fully paid, fully delivered, AND still
  Pending is a PARTIAL refund (some but not all lines refunded), which
  permanently keeps `soldCount < ticketCount` for that group. Therefore
  `isReadyToComplete(g) = paidCount === ticketCount && deliveredCount ===
  ticketCount` is automatically disjoint from "done" (if it also had
  `soldCount === ticketCount` it would already be Completed and excluded
  from this page entirely) - there is no other way to reach this state. In
  plain terms: on this page, "Ready to Complete" always means "this batch's
  remaining refund/resell bookkeeping is the only thing left," never a
  group that's genuinely still missing payment or delivery. **If marko
  disagrees with this definition**, it's a one-function change
  (`isReadyToComplete` in `FulfillmentCenter.tsx`) with zero ripple - it's
  not read anywhere else.
- **KPI row and category filters were unified into ONE set of 4 clickable
  tiles, not built as two separate things.** Marko's message listed "KPI:
  Pending Sales/Awaiting Payment/Awaiting Delivery/Ready to Complete" and,
  separately, "Kategórie... môžu byť: ALL PENDING/PAYMENT/DELIVERY/READY TO
  COMPLETE" (his own softer "môžu byť"/"can be" phrasing, not a rigid
  mandate) - these are the exact same 4 counts under two different naming
  schemes. Showing the same 4 numbers twice (once as static KPI cards, once
  as separate filter pills) would be visual duplication for no benefit, so
  they're one row of 4 tiles that both display the count AND filter the
  table - reusing 2.2.11's own just-established Attention-Center-box
  pattern for visual consistency across both new screens this batch. If
  marko specifically wants a KPI row that stays fixed regardless of which
  filter is active (so you can see "Awaiting Payment: 5" even while looking
  at the Delivery-filtered table), that's a real, easy follow-up - flagged
  here rather than guessed at.
- **Delivery status needed a genuinely new badge** - unlike Payment status
  (copied verbatim from Sales.tsx's own `g.paymentStatus ? <Badge
  tone={g.paymentStatus}>...` pattern), Sales.tsx has no existing
  GROUP-level delivery badge to copy (only the combined Sold+Delivered+Paid
  "Completed" badge). `deliveryStatusBadge` in `FulfillmentCenter.tsx`
  derives one from `deliveredCount`/`ticketCount`, reusing the exact
  `delivered`/`"not delivered"`/`mixed` tone keys `ui.tsx`'s `STATUS_TONES`
  already defines (today used by the per-TICKET `InlineStatusSelect` on
  Sale/Order Detail) - no new color was added anywhere.
- **No responsive narrow-table breakpoint was added** (unlike Sales.tsx/
  Orders.tsx's dual `useNarrowTables()` colgroups) - this table only has 7
  modest columns (vs. their 10-13), so a single fixed `colgroup` was judged
  sufficient without measuring against the app's enforced 1080px minimum
  window width the way those two tables' own narrow mode was originally
  measured. Flag to marko if it ever looks cramped on a small window - it
  would be a small, contained addition, not a redesign.
- **Sidebar placement**: `/fulfillment` sits right after Sales in
  `Layout.tsx`'s `NAV` (not standalone-top-level like Price Checker/Finance)
  - it's a narrower work-view OVER Sales' own data, not an independent
  feature area of its own. Reuses the existing `IconCheck` rather than
  adding a new icon.
- **Testing, given this codebase has no frontend test framework** (grepped
  first, confirmed - no vitest/jest, no `*.test.*` file anywhere, ever, in
  this project's history): `isSaleGroupDone`/`isReadyToComplete`/
  `matchesFulfillmentCategory` were verified with a disposable,
  esbuild-bundled Node script - built OUTSIDE the repo (`/root/verify-
  2.2.12/`, never inside `src/`), importing the REAL exported functions
  (not reimplemented copies) with fabricated `SaleGroup` fixtures covering
  every scenario marko listed (payment pending, delivery pending, both at
  once, ready-to-complete via the partial-refund edge case, a fully-done
  group correctly excluded from the Pending set, the full-refund rule
  correctly excluded too) - 21/21 assertions passed, then the script and
  its output were deleted (not committed, not part of the shipped zip).
  Navigation-to-Sale-Detail and the Attention Center's click/select
  behavior (2.2.11) are UI/routing behavior a pure-function script can't
  exercise - both were instead confirmed by reading the actual route/`<Link
  to=...>` targets against `App.tsx`'s real route table, the same
  code-reading-based verification every prior release's frontend-only
  changes have always relied on in this sandbox (which has no display to
  run the real Tauri app in).

## 2.2.11 - Attention Center UX rework + Dashboard cleanup

Marko's own next request, sent as one large structured message explicitly
split into two releases (this one, plus 2.2.12's Fulfillment Center - see
that entry below/above once it ships). This entry covers 2.2.11 only: Part
A (Attention Center) and Part B (Dashboard cleanup), both entirely
frontend-only. See `REDESIGN-2.2.11-REPORT.md` (Slovak) for the full report.

- **Attention Center: category, not priority, is now the grouping axis -
  and this was a pure frontend change.** `AttentionCenterItem.category`
  (`"event_soon" | "missing_listing_price" | "no_active_listing" |
  "outside_market_price" | "sold_undelivered"`) already existed on every
  item the backend sends (`attention_center.rs`, unchanged since 2.2.9) -
  the OLD frontend (`ATTENTION_CENTER_GROUPS`/`AttentionCenterGroup`) just
  happened to group by the OTHER existing field, `priority`, instead. 2.2.11
  removes both of those and replaces them with `ATTENTION_CENTER_CATEGORIES`
  (5 entries, marko's own exact title/order) + `AttentionCategoryCard` (one
  clickable box per category) + a rewritten `AttentionCenterBlock` that
  tracks which ONE category is `selected` and shows only that category's
  rows below the 5-box grid, via the untouched `AttentionCenterRow`. No new
  field was added anywhere, no new command, no new sort - `items` arrives
  in exactly the same shape and order as before this task.
- **Box title <-> category mapping (memorize this, it's a 1:1 map, not a
  re-derivation):** NO LISTING PRICE YET = `missing_listing_price`, NO
  ACTIVE LISTING = `no_active_listing`, NOT DELIVERED YET =
  `sold_undelivered`, EVENT COMING SOON = `event_soon`, MARKET ATTENTION =
  `outside_market_price`. If a 6th category is ever added to
  `attention_center.rs`, it will silently show 0 boxes for it unless
  `ATTENTION_CENTER_CATEGORIES` is also updated - there is no fallback
  "everything else" bucket by design (marko asked for exactly 5 named
  boxes, not an open-ended list).
- **Judgment call: a box's count is the number of Attention Center ROWS in
  that category, not a raw ticket count.** Every ticket-level category has
  already been grouped by ORDER since 2.2.9 (one row can carry many
  `ticketIds`) - the box count reuses that same existing grouping
  (`items.filter(i => i.category === key).length`) rather than summing
  `ticketIds.length`, matching the precedent the old priority-group headers
  already set (`{label} ({items.length})`). If marko wants "how many
  tickets" instead of "how many rows/orders" shown on the box face, that's
  a one-line change (sum `ticketIds.length`, falling back to 1 for
  `event_soon`'s ticket-less rows) - flagged here rather than guessed at.
- **Judgment call: a 0-count box is disabled, not hidden.** All 5 boxes
  always render (marko's spec: 5 NAMED boxes, not a variable-length list),
  but a box with nothing behind it can't be clicked into - there's no
  detail view to open. If a category empties out while its detail panel is
  open (a fresh `getAttentionCenter()` fetch drops its last row), a
  `useEffect` closes that panel automatically rather than leaving it open
  and empty under a now-disabled box.
- **MARKET ATTENTION's hard constraints were already fully satisfied
  BEFORE this task started - confirmed by reading, not assumed.** Marko's
  message repeated 4 explicit constraints for this box (only when real
  Price Checker data exists; no automatic price determination; section/row
  must not be a pricing factor; tier/level must not determine or change
  price). Read `attention_center.rs`'s own module doc comment line-by-line
  before writing any frontend code: "No new migration, no new dependency,
  no automatic pricing/repricing anywhere in this file, and `tier`/
  `section`/`row` are never read as a pricing factor - every 'value' this
  module ever shows is a value that already exists verbatim on the ticket."
  Its `outside_market_price` arm only ever fires when
  `attention_item.available` is true (Price Checker data exists for that
  event - see `inventory_intelligence.rs`), and its own test
  (`outside_market_price_only_fires_when_price_checker_data_exists_for_
  that_event`) already locks this in. Net result: **zero backend changes
  for Part A**, and none were needed - do not "helpfully" add a pricing
  suggestion or a tier-based adjustment to this module later without
  re-reading marko's own explicit constraints above first.
- **`AttentionSection` (the OTHER Dashboard attention block, further down
  the same Activity tab - alert bell era, 2.0.75/2.0.76/2.0.79) is
  deliberately, completely untouched.** It is a different, already-shipped
  feature backed by `DashboardAlerts`/`data.alerts`, not
  `AttentionCenterItem[]` - see `attention_center.rs`'s own doc comment for
  exactly how the two differ and why both exist. Marko's 2.2.11 message
  named "Attention Center" specifically (capital letters, matching this
  block's own on-page heading) and never mentioned the alert bell/
  `AttentionSection` cards - touching those would also have been a bigger,
  unrequested visual change than anything else in this release.
- **Dashboard cleanup (Part B) root cause: `SalesByPlatformCard`'s `<ul>`
  was the one truly unbounded list on the Overview tab.** Every other
  Overview element is either a fixed handful of StatCards or a single
  chart; this list grows by one row per DISTINCT platform a business has
  ever sold through (free-text/picker field on Orders/Sales), so it has no
  natural ceiling. Fixed with `max-h-72 overflow-y-auto` on just that
  `<ul>` - a handful of platforms (marko's own screenshot showed 4) still
  renders in full with no scrollbar at all; a long list now scrolls inside
  its own card instead of pushing the page down. Paired with a small,
  one-step trim of two existing Tailwind spacing values on the same tab
  (StatCard grid `mb-6`->`mb-5`, metric chart Card `mb-8`->`mb-6`) - picked
  because Layout.tsx's own content wrapper (`<div className="px-6 py-6">`)
  already adds 48px of fixed top+bottom padding around every page, so a
  borderline-overflowing Overview tab is plausible even with few platforms,
  on a smaller/scaled display. Deliberately NOT changed: `PageHeader`'s own
  margin (`ui.tsx`, shared by every page - out of this task's scope, and
  changing it would ripple everywhere) and `Layout.tsx`'s `<main
  className="overflow-y-auto">` itself (already correct - confirmed by
  reading, it only ever scrolls when content genuinely overflows; the bug
  was in how much content there was, not in that wrapper).
- **Caveat marko should know, stated plainly in the report too**: this
  sandbox cannot render a real browser at a specific OS/display scaling, so
  the exact pixel point at which the Overview tab used to overflow (if it
  ever did on marko's own machine at 1920x1080) was reasoned about, not
  literally reproduced. The unbounded list was identified as the one
  concrete, well-justified, always-correct-to-fix root cause regardless of
  whether it was ALSO the exact trigger marko personally saw - if a full-
  page scrollbar still appears on his machine after this release, the next
  thing to check is Windows display scaling (a scaled-down viewport is
  smaller than the 1920x1080 CSS pixels the screenshot suggests).

## 2.2.10 - Eight follow-ups from marko's 2.2.9 review

Marko reviewed 2.2.9 and sent two rapid-fire messages (7 screenshots
combined) covering eight mostly-independent items, shipped together. See
`REDESIGN-2.2.10-REPORT.md` (Slovak) for the full report. No migration this
release - still `025_deactivate_seatriks_price_checker.sql`, everything
below is query/logic/frontend only.

- **Seats format: the "Sec"/"Row"/"Seat" labels 2.2.9 just added are gone
  again, everywhere.** `formatSeatLocation`/`formatSeatsSummary`
  (`src/lib/format.ts`) now join bare values with " · " - "402 · 56 · 27"
  instead of "Sec 402 · Row 56 · Seat 27". Reason: a real `section` value is
  sometimes already a full label on its own (marko's own screenshots -
  "Sec 408" as the stored section text, "Category D, Standing" as another),
  and prepending another "Sec "/gluing the two together read as broken
  ("Sec Sec 408", "Sec Category D, Stan..."). Both functions are called from
  every "Seats" column across Orders/Tickets/Inventory/Sales/Pulls/
  OrderDetail/SaleDetail (all already routed through these two shared
  helpers as of 2.2.9's own consolidation - see that entry below) so this
  one change reaches everywhere with no per-page edits. If a future request
  asks for labels back, put them back on BOTH functions together (they
  share the exact same convention deliberately) - don't add a prefix to one
  and not the other.

- **`isEventDone` (`Orders.tsx`) treats an event as done on EITHER status OR
  date, not status alone - this is a deliberate widening past this
  codebase's own existing precedent, not an oversight.** Two DIFFERENT
  "is this event over" conventions already existed before this release:
  `Events.tsx`'s own Upcoming/Completed tabs and `PriceChecker.tsx`'s event
  picker are purely status-based (`ev.status === "upcoming"`), while
  `inventory_intelligence.rs`'s `event_soon` logic is purely date-based.
  `events.status` (`EventStatus` - upcoming/completed/cancelled) is a
  plain, manually-set field with ZERO automatic date-based transition
  anywhere in the backend (confirmed by grep before writing this) - so a
  status-only check, like PriceChecker's own, silently does nothing for an
  event whose date has quietly passed while marko never flipped its status
  by hand. Marko's own screenshot showed exactly this: a past-dated event
  ("Bad Bunny 2026-08-22", checked against "today" 2026-09-02) still
  selectable in New Order's event picker. `isEventDone` therefore ORs both
  signals: `status === "completed" || status === "cancelled" ||
  (eventDate !== null && eventDate < todayIso())`. This is used by BOTH
  `isOrderDone` (Orders tab bucketing) and the New Order event picker
  filter (see next item) - if only one of the two had been fixed, the tab
  and the picker would disagree about which events are "active", which
  would look like a new bug. Do not narrow this back to status-only without
  first confirming marko is now reliably keeping `events.status` current by
  hand - the whole reason this ORs both is that the codebase gives no
  guarantee he is.

- **Orders tabs reworked: "Active"/"Paid" (2.0.59) -> "Active"/"Completed",
  with a genuinely different bucketing rule, not just a relabel.** Old rule
  was purely `paymentStatus`. New rule (`isOrderDone`, `Orders.tsx`):
  `isEventDone(order) || completionStatus(orderCompletionChecks(order)).tone
  === "completed"` - an order is Completed once EITHER its event is done
  (above) OR the order itself is fully wrapped up (sold + delivered + paid,
  reusing the exact same `orderCompletionChecks`/`completionStatus` pair
  that already powers the order's own "Completed" badge column, 2.0.66/
  2.0.68). This is an OR, not an AND, matching marko's own wording exactly
  ("v completed len vtedy, ak presiel datum ... alebo ak v sales bolo vsetko
  splnene") - an order for a future event that is nonetheless already fully
  sold/delivered/paid belongs in Completed too, it does not have to wait
  for the event date. `useListTab("ordersTab", [...])`'s key changed from
  `"paid"` to `"completed"` - no migration needed, a stale saved `"paid"`
  value simply falls back to the hook's own default (`"active"`, its
  `keys[0]`) the first time a returning user opens this page, by that
  hook's existing built-in design (see `useListTab.ts`). `Order` gained
  `eventDate`/`eventStatus` (`models.rs`, `types.ts`) purely as a read-time
  denormalization via `orders.rs`'s `BASE_SQL` join on `events` - no new
  column, no migration; `map_order` is the only construction site
  (confirmed by grep), so no other call site needed touching.

- **New Order's event picker now excludes done events too (`isEventDone`,
  same helper as above) - previously it listed every event with no
  filter at all.** Marko's screenshot showed a past/already-completed event
  still creatable-against. Confirmed via grep that `OrderFormModal` (the
  component with this picker) is used in exactly one place, always for
  brand-new order creation ("New order" is the modal's own hardcoded
  title) - there is no order-EDIT flow anywhere in this codebase that
  reuses this same picker, so restricting it carries no risk of blocking
  someone from re-opening/re-saving an existing order against its own
  (now "done") event. This filter is deliberately stricter than
  `PriceChecker.tsx`'s own event picker, which still filters on
  `status === "upcoming"` only - that one was not touched this release
  (out of scope, marko did not mention it), so the two pickers now
  disagree slightly (PriceChecker would still offer a past-dated-but-
  status-"upcoming" event; New Order would not). If marko later notices
  that and wants them consistent, decide explicitly which of the two
  conventions should win rather than silently copying one over the other -
  PriceChecker's own picker exists for a different purpose (checking
  market prices while planning a purchase, arguably useful even close to
  showtime) than New Order's (recording a purchase against an event that
  hasn't happened yet).

- **Attention Center (`attention_center.rs`) "je to mixed" root cause: the
  sort's own tie-break key, not the grouping-by-order logic itself.**
  2.2.9's `group_by_order` rework (see that entry below) was and remains
  correct - the bug was purely in `items.sort_by`'s final tie-break, which
  compared `a.key.cmp(&b.key)` where `key` is formatted
  `"{category}:order:{oid}"` - i.e. it sorted by CATEGORY NAME first among
  same-priority/same-event rows, scattering one order's several reason-rows
  apart from each other, interleaved with every other order sharing that
  same category. This exactly reproduced marko's screenshot (all
  `missing_listing_price` rows first, across several different orders, THEN
  all `no_active_listing` rows). Fixed by inserting real tie-breakers
  BEFORE the category-name one: priority -> soonest event date (unchanged)
  -> `event_id` -> `order_id` -> `category` -> `key`. This groups every row
  for the same order adjacently regardless of which categories they came
  from, while still keeping deterministic ordering for everything else.
  Different-reason rows for the same order are still NOT merged into one
  row - marko's own earlier explicit allowance from the 2.2.8 round - this
  fix only changes their ORDER relative to each other, never their count or
  shape.

- **Attention Center now also excludes DONE events (same `event_is_done`
  concept as `isEventDone` above, reimplemented in Rust since this command
  has no access to the frontend helper) from 3 of its 5 categories -
  `missing_listing_price`/`no_active_listing`/`outside_market_price` - but
  deliberately NOT from the other 2.** `event_soon` is exempted because it
  already only fires for events within its own urgency window
  (`EVENT_SOON_DAYS`) - a soon event cannot also be "done" by date, and
  cancelling it should still surface if the app doesn't already know (it
  does - added an explicit `event_status != "cancelled"` guard there too,
  since a cancelled event has nothing to prepare for). `sold_undelivered`
  is exempted ON PURPOSE: a ticket that was sold but never delivered stays
  a real, actionable problem regardless of whether the event already
  happened or was cancelled - if anything, an undelivered ticket for an
  event that's already passed is MORE urgent, not less. Do not extend the
  done-event exclusion to `sold_undelivered` without checking with marko
  first - it would silently hide exactly the kind of "did I ever actually
  send this ticket" gap this category exists to catch. `events_by_id`'s
  value tuple grew a third field (event status) to support this - every
  existing match-arm/destructuring site was updated (`event_is_done`'s own
  new helper, the `sold_undelivered` section's destructuring explicitly
  ignores the new field with `_event_status` since that category must never
  be gated by it).

- **Sales Pending/Completed: `isSaleGroupDone` (`Sales.tsx`) replaces a
  payment-status-only check with the same completion-badge machinery
  Orders now uses, PLUS an explicit refunded carve-out.** Marko's
  screenshot showed a sale with Payment "Paid" but Delivery "Not
  Delivered" still listed under Completed - the old filter apparently
  looked at payment status alone. New rule:
  `paymentStatus === "refunded" || completionStatus(saleGroupCompletionChecks(g)).tone
  === "completed"` - i.e. Completed now requires ALL of sold+delivered+paid
  (any one missing, including just delivery, keeps it in Pending - exactly
  marko's own wording, "aj keby len delivery chyba ostava v pending"),
  UNLESS the sale is fully refunded. The refunded carve-out is NOT new
  behavior - it preserves a 2.0.59 rule that would otherwise silently break,
  since `saleGroupCompletionChecks`'s own "Sold" check fails (correctly, by
  its own definition) for a refunded group, which would have pushed every
  refunded sale into Pending forever with no way out. If a "Mixed" payment-
  status group existed before, it now falls into Pending naturally (it was
  never fully paid, so it can't be fully "completed" either) - there is no
  separate "Mixed" bucket in this rule and none is needed.

- **Two real, confirmed Google Sheets push bugs fixed in
  `orders_sheet_sync.rs`/`pulls_sheet_sync.rs` - both were the SAME root
  cause, present independently in each file.** Marko: "tabulka napisala ze
  bola updated, no ziadna zmena nenastala" (the app reported success, but
  the sheet never actually changed). Root cause, confirmed by reading the
  code (not guessed): `apply_order_push`/`apply_pull_push` (the pure,
  testable "core" half of each push) were writing their `sheet_sync_links`
  bookkeeping row - and counting the item as `created`/`updated` -
  **before** the network call that was supposed to make it true had even
  been attempted, let alone confirmed to succeed. If `push_orders_impl`'s/
  `push_pulls_impl`'s subsequent `append_values`/`update_values` call then
  failed, the local DB already believed the write had happened - silently
  and permanently marking that record "already synced" even though the
  sheet was never touched, with NO way to notice or retry short of
  disconnecting and reconnecting the sheet. Checked and confirmed this
  does NOT affect `sales_sheet_sync`'s own push path - `apply_sales_push`
  performs zero DB writes of its own (confirmed by reading it end to end).
  **The fix changes the calling contract of both core functions: they no
  longer write to `sheet_sync_links` (or count anything as created/updated
  in the pulls case - see below) at all.** They only decide what needs
  writing and hand it back - `apply_order_push` returns a third tuple
  element (`Vec<(order_id, code)>`), and `PullPushWrite`'s two variants
  (`Append`/`Update`) each grew the extra fields (`pull_id`/`code`/
  `snapshot_json`) the shell needs. `push_orders_impl`/`push_pulls_impl`
  now perform the actual `sheet_sync_links` INSERT/UPDATE only in the
  success arm of the matching `append_values`/`update_values` call. Orders'
  append is one all-or-nothing batch call, so `result.created` resets to 0
  entirely on failure; Pulls' per-row `Update` writes are independent
  per-row API calls, so a partial failure there decrements `result.updated`
  for just that row and leaves ITS stored snapshot untouched (letting the
  next push/"Sync from sheet" naturally retry or flag it), while unrelated
  rows in the same run are unaffected. **Any future push-direction sync for
  a new data source must follow this same "decide first, confirm the
  network write, THEN record locally" order** - writing local sync
  bookkeeping before a network call it describes is done is the exact
  anti-pattern this release exists to remove, not a style preference.
  `apply_order_push`/`apply_pull_push`'s own unit tests now explicitly
  assert `sheet_sync_links` has 0 rows immediately after calling them alone
  (previously asserted 1) - a regression back to "linked immediately" would
  fail these tests, which is the point.

- **Google Sheets `invalid_grant` OAuth error now short-circuits to a
  clean "sign in again" message instead of dumping the raw JSON body -
  best-effort, NOT independently confirmed in this sandbox.** Marko: after
  signing in under Settings -> Integrations, pushing anything soon after
  throws "nejaky dlhy error" (some long error). `describe_error_response`
  (`google_sheets.rs`) is shared by BOTH the Sheets API's own error
  responses and `google_oauth.rs`'s token-refresh endpoint
  (`refresh_access_token`) - on any non-2xx response it previously always
  produced `"Google Sheets rejected the request ({status}): {body}"`,
  dumping Google's raw error JSON verbatim regardless of source. The single
  most common real-world OAuth failure of exactly this shape is
  `invalid_grant` (an expired/revoked refresh token - routine for a small/
  personal OAuth client still in Google's "Testing" publishing status,
  where Google auto-expires refresh tokens after 7 days) - a new branch,
  checked FIRST and unlike the two pre-existing hint branches REPLACING the
  message entirely rather than appending to the raw dump (since an OAuth
  token error's raw body has no useful diagnostic value for marko, unlike a
  Sheets-API error's), catches `body.contains("invalid_grant")` and returns
  a short "Google sign-in has expired - go to Settings -> Integrations and
  sign in again" message. **This is a well-reasoned but UNCONFIRMED fix** -
  this sandbox has no live Google OAuth access, so the actual error text
  marko saw was never seen or reproduced here, only inferred from how
  common this specific failure is for this exact kind of OAuth client. If
  the long error still appears after this release, the report explicitly
  asks marko for the literal text next time - don't assume this branch
  already covers it.

- **Native webview right-click context menu (Späť/Obnoviť/Uložiť ako/
  Tlačiť/Ďalšie nástroje) disabled app-wide via
  `document.addEventListener("contextmenu", e => e.preventDefault())` in
  `main.tsx`, run once before the app mounts.** Tauri/WRY has NO
  config-flag to disable its default context menu - this JS-side
  `preventDefault` is the standard, documented fix for this exact webview
  stack, not a workaround. Confirmed via a scoped grep (`src/` +
  `index.html` only - an earlier unscoped attempt across the whole repo
  including `node_modules` timed out) that no context-menu handling existed
  anywhere before this change - a clean slate, no conflicting handler to
  reconcile. If a future feature genuinely needs a custom right-click menu
  somewhere (e.g. a table row), it must build its own explicit menu
  component and stop propagation on that element specifically - it cannot
  rely on the browser's native one coming back, anywhere, ever, since this
  listener is global.

## 2.2.9 - Six follow-ups from marko's 2.2.8 review

Six mostly-independent small changes from one rapid-fire feedback message
(6 screenshots), not a single feature - covered together since they shipped
in one release. Judgment calls and traps, one per item:

- **Seatriks removed from Price Checker via `active = 0`
  (`migrations/025_deactivate_seatriks_price_checker.sql`), NOT an
  unconditional cut.** Exactly the StubHub precedent
  (`017_price_checker_viagogo.sql`): `get_price_checker_summary_impl`'s own
  query still shows an inactive marketplace for an event that ALREADY has a
  saved `event_marketplace_links`/`price_checks` row against it - only
  fresh offering to a new/untouched event stops. Marko said "odstranit
  seatiks uplne" (remove entirely) - if he still sees a Seatriks card on
  some specific event after this ships, that event already has real
  history against it, and the fix is a stronger, unconditional exclusion
  (a real, deliberate follow-up, not a bug in this change). Do NOT
  "fix" this by hardcoding the name "Seatriks" into `price_checker.rs`'s
  query logic - this codebase keeps marketplaces purely data-driven (zero
  hardcoded marketplace names in logic anywhere, confirmed before this
  change), and the migration's own `UPDATE ... WHERE name = 'Seatriks'` is
  the one, precedented place a literal name belongs.
- **`AnthropicApiKeyCard` (`Settings.tsx`) relabeled, storage/commands
  UNCHANGED.** Still `app_secrets`/`get_anthropic_api_key_configured`/
  `set_anthropic_api_key` (`commands/settings.rs`), still only ever a
  presence flag to the frontend, never the key. Only the `h3` label
  ("AI features"), its description paragraph, and the Integrations section
  description changed. If a genuinely new AI feature is wired to this key
  later, this is the card to extend, not a new one to build.
- **No live Anthropic balance is shown anywhere, and no Admin API key was
  added to this app.** Checked directly against Anthropic's own docs
  (`platform.claude.com/docs/en/manage-claude/usage-cost-api`) before
  building anything: there is no endpoint, for any key type, that returns a
  current/remaining credit balance - the Usage & Cost API only returns
  HISTORICAL token/cost data, and that alone requires an Admin API key
  (`sk-ant-admin01-...`) or an unscoped personal/service key; the plain
  workspace key this app's own field asks for explicitly does not work for
  it. Do not "solve" marko's balance request later by adding a second,
  Admin-scoped key field to this same card without asking him first - that
  is a materially bigger, more sensitive ask than "a small balance
  indicator" implied, and still would not produce a live balance figure
  even then (only historical usage/cost). The card instead links to
  `console.anthropic.com/settings/billing` via `openUrl`
  (`@tauri-apps/plugin-opener`, already a dependency - `google_oauth.rs`
  already uses the Rust side of the same plugin for the sign-in browser
  flow, so this added no new dependency, just a new frontend call site).
- **Finance Overview's "New entry"/"New account" buttons open the SAME
  modals as Transactions/Accounts, not copies.** `EntryFormModal`
  (`finance/Transactions.tsx`) and `AccountFormModal`
  (`finance/Accounts.tsx`) are now `export`ed (were module-local) and
  imported directly into `finance/Overview.tsx`. If either modal's form
  changes in the future, there is still only ONE place to change it - do
  not fork a second copy for Overview's convenience.
- **The per-event Attention list deletion was scoped to ONLY the Attention
  rows, not the whole Inventory Intelligence card.** `EventDetail.tsx`'s
  `InventoryIntelligenceBlock` keeps its KPIs/Aging/By tier/section/
  marketplace sections exactly as they were (2.2.6/2.2.7) - only the
  `ATTENTION_COPY` const and the "Attention" `<div>` block (plus the now-
  unused `AttentionItem` type import and `IconAlertTriangle`/`IconCheck`
  icon imports) were removed. **The backend `get_inventory_intelligence`
  command/impl function is completely untouched and must stay that way** -
  `commands/attention_center.rs` calls `get_inventory_intelligence_impl`
  directly (a plain Rust function call, not through the frontend) for 4 of
  its own 5 categories; deleting or changing that backend function would
  silently break the Dashboard's Attention Center, not just this one
  now-removed frontend block.
- **Attention Center (2.2.8) reworked to group by ORDER, not ticket.**
  `AttentionCenterItem` (`models.rs`/`types.ts`) dropped its old singular
  `ticketId`/`ticketCode` fields for `orderId`/`orderCode` (both `null`
  only for `event_soon`) plus `ticketIds`/`ticketCodes` arrays (every
  ticket the row now stands for - length 1 for an order with only one
  affected ticket). `commands/attention_center.rs`'s new `group_by_order`
  helper groups a category's flagged ticket ids by `TicketMini.order_id`
  (a NEW field on that struct - the module's own independent
  `SELECT ... FROM tickets` query now also selects `order_id`) before
  emitting one `AttentionCenterItem` per (event, category, order) instead
  of per ticket; a new `orders_by_id` lookup (`SELECT id, code FROM
  orders`) resolves each group's human-facing order code. This relies on
  every ticket under one order sharing that order's `event_id` - true by
  construction (`orders::create_order_impl` inserts the order and every one
  of its tickets with the same `input.event_id` in one call) - do not group
  by order across a query that could mix tickets from different events
  without re-verifying that invariant still holds. `event_soon` is
  UNCHANGED: still one row per event, `orderId: None`, `ticketIds: []` -
  it has no single order to group under (a soon event's unsold tickets can
  span several orders), and was already aggregated at the coarser event
  level before this task even started. `amountCents`/`currency` (only ever
  populated for `outside_market_price`) are now `None` whenever a group has
  more than one ticket - there is no single "the" listing price for a
  multi-ticket group, so this deliberately does not guess or average one.
  Dashboard's `AttentionCenterRow` (`Dashboard.tsx`) now links a grouped row
  to `/orders/:id` (`OrderDetail.tsx`, which already lists every one of
  `ticketIds` with its own status/listing price/delivery indicators)
  instead of a single ticket's `/tickets?code=` deep link - a genuinely new
  navigation target for this feature, not a reuse of the 2.2.8 pattern, but
  still an EXISTING route/page, consistent with this feature's own original
  "click-to-navigate via existing routes" design. If a future change adds a
  6th category, decide explicitly whether it is ticket-level (group by
  order, like 4 of the current 5) or event-level (like `event_soon`) before
  writing it - don't default to per-ticket rows again, that is exactly the
  "nedáva zmysel" shape marko asked to have fixed this round.
- **Seats formatting: `formatSeatsSummary` (`src/lib/format.ts`) changed
  its OUTPUT FORMAT ONLY, not its grouping/compaction logic.** Each
  section+row group now renders as `formatSeatLocation`'s own
  "Sec X · Row Y · Seat Z" labeled/dot-joined text instead of a bare
  "X/Y Z" slash-join - the grouping-by-section+row and seat-number-range-
  compaction (`compactSeatList`) are byte-for-byte unchanged. Six ad-hoc
  duplicate `[section, rowLabel, seat].filter(Boolean).join(" / ")` call
  sites inside `EventDetail.tsx` (Tickets tab, Listings tab, Create Sale
  modal x4) and two more inside `Sales.tsx`'s own Create Sale modal were
  replaced with calls to the shared `formatSeatLocation` instead of being
  hand-patched - if a NEW ad-hoc `.join(" / ")` for section/row/seat shows
  up anywhere in a future change, that's a regression of this cleanup, not
  a legitimate new one-off. Two sites' empty-state copy changed as a
  side-effect (from "No seat info"/a bare "-" to "General admission") since
  `formatSeatLocation` always returns a real label - this was a deliberate
  consistency choice (matching OrderDetail.tsx/SaleDetail.tsx's own
  existing convention for the same fallback), not an oversight.

## 2.2.8 - Dashboard global "Attention Center"

**Superseded in part by 2.2.9 (above): the 4 ticket-level categories now
group by order, not ticket** - anywhere below that says "per ticket"/"per-
ticket row" for `missing_listing_price`/`no_active_listing`/
`outside_market_price`/`sold_undelivered` describes the shape as it
shipped in 2.2.8, not how it behaves today. Kept here unedited for history,
per this file's own "not a changelog... just traps worth knowing" policy -
see the 2.2.9 entry above for the current shape. Everything else below
(the separateness from `DashboardAlerts`, the reuse of
`get_inventory_intelligence_impl`, the priority mapping, `event_soon`'s
per-event granularity) is still accurate as written.

Focused task adding one new, GLOBAL (every event) Dashboard block listing
individual things needing a look, built almost entirely by reusing
already-shipped logic (`commands/attention_center.rs`, new file; one new
read-only command `get_attention_center`; no migration, no dependency).
Things worth knowing before touching this again:

- **This is a SEPARATE, ADDITIONAL feature from the Dashboard's existing
  `DashboardAlerts` (the alert bell + Activity tab's own "Attention" cards,
  2.0.75/2.0.76/2.0.79) - it does NOT replace or merge with it, and that
  existing feature is completely untouched.** The two overlap on exactly
  one thing - unsold tickets with no listing price - computed the same way
  in both (ticket-scoped, `status IN ('available','listed') AND
  listing_price_cents IS NULL`) but surfaced differently: `DashboardAlerts`
  counts it per ORDER (feeds a glanceable card + the outbound-notifications
  feature), this new block lists it per TICKET (an actionable inbox row).
  Don't "simplify" these into one code path without checking both
  consumers still get what they need - they were kept separate on purpose,
  not by oversight.
- **Four of the five categories are a byte-for-byte reuse of
  `inventory_intelligence::get_inventory_intelligence_impl`'s own
  `attention` list (2.2.6)** - this module calls that function once per
  event that has at least one unsold ticket (a plain performance
  pre-filter via `events_with_unsold`, never a correctness one - an event
  with zero unsold tickets could never produce any of these 4 anyway) and
  flattens the result into individual rows. A future change to
  `EVENT_SOON_DAYS`/`OUTSIDE_MARKET_THRESHOLD_PCT` or either predicate in
  that module automatically applies here too - there is nothing duplicated
  that could quietly drift out of sync. The one visibility change this
  task made to that file: `EVENT_SOON_DAYS` went from private to
  `pub(crate)` so this module could reuse it directly - zero behavior
  change.
- **`event_soon` is deliberately ONE ROW PER EVENT, not one per unsold
  ticket - the other 4 categories are per-ticket.** Marko's own spec listed
  "Ticket/code" as optional ("ak je relevantný"), and an event with e.g. 40
  unsold tickets 1 day out would otherwise flood the list with 40
  near-identical rows, directly against his own "UI musí zostať
  prehľadné". Mirrors how the Dashboard's own existing "Upcoming events"
  list already shows one row per event, not one per ticket. If a future
  ask specifically wants per-ticket event-soon rows, that's a deliberate
  reversal of this call, not a bug fix.
- **The fifth category (`sold_undelivered`) is a NEW alert this task adds,
  and it IS reliably computable - it was not omitted.** It reuses the
  exact `tickets.delivery_status = 'Delivered'` convention the 2.0.66
  "Completed" indicator already established (`orders.rs`/`sales.rs`'s own
  `delivered_count` - see migration 010's own doc comment for why
  `delivery_status` is free text with no CHECK enum: despite that, the
  app's OWN bulk-update commands and the 2.0.66 indicator already treat it
  as an effective two-value field, "Delivered" vs. everything else). Scoped
  directly to `tickets.status = 'sold'` - a refund reverts that column back
  to `'available'` (`refund_sale_impl`), so a refunded ticket drops out on
  its own with no extra join needed. Independent of the
  `events_with_unsold` pre-filter above on purpose - a fully sold-out event
  can still have an undelivered sold ticket (covered by its own regression
  test).
- **Priority mapping (Critical / Attention / Info) is a brand-new judgment
  call this task makes - marko named the 3 tiers but not which category
  goes where:** `event_soon` is always Critical (irreversible if missed -
  can't sell a ticket after the event has passed). `missing_listing_price`
  and `no_active_listing` are Attention (real, actionable gaps in your own
  process). `outside_market_price` is Info, not Attention - deliberately,
  since marko was explicit this task must never recommend or imply a price
  action ("žiadne automatické určovanie ani navrhovanie ceny"); it's a
  pricing OBSERVATION, not a gap to fill in. `sold_undelivered` is Critical
  when the event is within `EVENT_SOON_DAYS` of today OR already in the
  past (reusing that exact constant rather than a new threshold - same
  "no lower bound, never exempt a past event" reasoning `dashboard.rs`'s
  own `PULLS_WARNING_WINDOW_DAYS` check already documents), Attention
  otherwise, and Attention (never a guessed Critical) when the event has no
  `event_date` at all. Revisit this mapping only if marko explicitly says
  a category feels mis-prioritized - it's one small match statement in
  `attention_center.rs`.
- **Click-to-navigate reuses the ONLY cross-page ticket deep link this app
  already has**: `Tickets.tsx`'s own `?code=` query param (prefills the
  search box - see the 2.2.6 entry below for why no richer cross-page
  ticket filtering exists anywhere in this app yet). Event-level rows
  (`event_soon`) link to that event's own Event Workspace (`/events/:id`).
  No new route, no new navigation mechanism was added - if a future ask
  wants Tickets.tsx to actually auto-open one ticket's edit modal instead
  of just pre-filling search, that's a real, separate change to
  `Tickets.tsx` itself, not something to bolt onto this block.
- **"Reasonable limit + Show all" reuses the Activity tab's existing
  `ShowMoreToggle` component and `RECENT_LIST_PREVIEW_COUNT` constant
  verbatim, applied per priority group** - the backend command itself never
  truncates or paginates; `get_attention_center_impl` always returns the
  complete list, exactly like `inventory_intelligence.rs`'s own ticket-id
  lists do. If this list ever grows large enough that returning everything
  becomes a real cost, that's a backend pagination change to make
  deliberately, not something to silently cap without telling marko.
- **No table/list in this app shows tier/section/row as a pricing input,
  and this task doesn't start now** - `outside_market_price`'s "value" is
  always the ticket's own already-entered `listing_price_cents`, never a
  computed/suggested figure, and the market-average comparison itself is
  entirely inside the already-shipped, unmodified
  `get_price_checker_summary_impl`.

## 2.2.7 - Ticket metadata: Tier / Level (Section / Row confirmed unchanged)

Focused task, fully resolving the recurring "tickets have no tier/level
column" gap the "2.2.6" and "2.2.0" entries below both found and flagged as
checked-not-missing. `tickets.tier` (new nullable `TEXT` column,
`migrations/024_ticket_tier.sql`) now exists for real - **the 2.2.0/2.2.6
entries below describing its absence are now historical only**, kept for
context (they explain WHY it didn't exist yet and what the smallest fix
would look like, which is exactly what got built here). Things worth
knowing before touching this column again:

- **`tier` is a separate field from `ticket_type` - this is now the THIRD
  time this exact mix-up has been flagged in this file** (see "2.2.0" and
  "2.2.6" entries below). `ticket_type` is a DELIVERY method (E-ticket/PDF/
  Mobile transfer/Physical/Will call, `TICKET_TYPES` in Orders.tsx); `tier`
  is a seating/pricing category (VIP/Lower Bowl/Level 200/...), free text,
  no CHECK enum (same reasoning as migration 010's resale_status/
  delivery_status - marko's own vocabulary, not a closed set this app
  should validate). Never conflate the two again.
- **No standalone "Add Ticket" flow exists anywhere in this app - tickets
  are only ever created via Order creation.** `tier` is therefore entered
  in exactly the same two places `section`/`row_label` already are:
  `OrderFormModal` (order-level, copied onto every ticket the order
  generates via `insert_order_with_tickets`) and `TicketEditModal`
  (per-ticket edit afterward, `update_ticket_impl`). If a real
  per-ticket-at-creation-time flow is ever built, `tier` needs wiring
  there too - this task only touched the two entry points that already
  existed for section/row.
- **Existing tickets got NULL, never a guessed/inferred value** - marko's
  own explicit instruction ("nevymýšľaj automatické hodnoty tier/section/
  row pre existujúce tikety"). The migration is a plain `ALTER TABLE ADD
  COLUMN tier TEXT`, no backfill of any kind.
- **Column order convention for this task: `tier` sits immediately after
  `row`/`row_label` everywhere it appears** - Rust struct fields, SQL
  SELECTs (see below), CSV headers (both the import template and the
  Settings description text), and both UI forms. Keep new order/ticket
  fields grouped this way if more get added later; don't scatter them
  alphabetically or tack them onto the end just because that's less
  typing.
- **`csv_export.rs`'s existing "append new SQL columns at the end, read
  back BY NAME" convention was followed for `tier` too** - the SELECTs in
  `export_tickets_inner`/`write_sales_csv` got `t.tier` appended at the
  very end, never inserted where "tier" sits in the human-facing header,
  so none of the pre-existing POSITIONAL `row.get(i)` indices in either
  function shifted. Several existing tests in that file DID still need
  their hardcoded column-index assertions bumped by one, though, because
  the human-facing CSV header/`write_record` array order (which those
  tests read back with `csv::Reader`) is intentionally independent from
  the SQL SELECT order. Re-check every `rows[0][N]`-style assertion in a
  test file after adding a column there, not just the SQL/struct code -
  this cost real time this round (5 pre-existing sales-export tests had
  silently-wrong indices after the insertion, all caught by `cargo test`,
  none by `cargo check`).
- **Migration-upgrade tests that seed "pre-existing data" via the CURRENT
  production `insert_order_with_tickets`/`OrderInput` break the moment
  that function's SQL references a column added by a LATER migration than
  the one under test.** `db.rs`'s `migration_004_tests`/`migration_007_tests`
  both did exactly this (seeding via `insert_order_with_tickets` against a
  deliberately-partial `MIGRATIONS[..3]`/`MIGRATIONS[..6]` schema) and
  broke as soon as `tier` (migration 024) was added to that function's
  INSERT - fixed by seeding those two tests with plain SQL matching their
  OWN historical schema instead (same pattern `migration_024_tests`
  already used for its own seeding). If a future column ever gets added
  to `insert_order_with_tickets`'s INSERT, grep `db.rs`'s migration test
  modules for `insert_order_with_tickets`/`OrderInput` first and check
  whether they still apply fewer migrations than exist at the time.
- **`inventory_intelligence.rs`'s breakdown-by-tier uses "Unknown" for
  blank/null - deliberately DIFFERENT wording from the section
  breakdown's own "No section"**, per marko's own explicit instruction for
  this one field specifically. Don't "harmonize" the two labels later
  without checking this was intentional.
- **HISTORICAL, superseded by "2.4.3" above: bulk-tier-edit now exists.**
  `BulkTicketField` gained a `Tier` variant once marko's Control Center spec
  explicitly asked for a "change tier" bulk action - see that entry. Kept
  here for context: the original decision NOT to add it (below) was a plain
  "wasn't asked for" scope call, not a safety concern, which is exactly why
  it was safe to add later without revisiting anything else. Original text:
  no bulk-tier-edit was added - `BulkTicketField`/`BulkTicketUpdateInput`
  (`tickets.rs`/`models.rs`) deliberately still only cover Section/RowLabel/
  Seat/ListingPriceCents. Not an oversight; bulk-editing tier wasn't asked
  for, and adding it means deliberately extending that closed enum, not
  doing so by default.
- **No tier column was added to any list/table display** (Tickets.tsx's
  list, OrderDetail.tsx's ticket table, Sales.tsx, SaleDetail.tsx) -
  checked first: section/row aren't shown as table columns in any of
  those today either, so leaving tier out too is consistent, not a gap.
- **Google Sheets Order sync (`orders_sheet_sync.rs`) is deliberately NOT
  wired to `tier`** - no sheet column exists for it, and adding one is a
  separate, out-of-scope decision (which column, what header text, does
  marko even want it in the sheet at all). The one call site that
  constructs an `OrderInput` from sheet data sets `tier: None` with a
  comment explaining this is deliberate, not a bug.
- **`price_checker_analysis.rs`'s `YourTicketGroup.tier` is STILL always
  `None` - this is now the second time this exact field has been
  deliberately left unwired** (see "2.2.0" entry below for the first). The
  real column now exists, but wiring it into Market Analysis grouping is
  explicitly a NOT-YET-DONE follow-up per marko's own "pripravit data,
  nepouzivat este" instruction this round - don't wire it in without him
  asking for that specific next step, and don't be surprised the data is
  sitting right there unused if you're reading this before that ask
  happens.

## 2.2.6 - Inventory Intelligence block on Overview

Focused, explicitly-scoped task on top of 2.2.5: a compact "Inventory
Intelligence" block above the Orders/Tickets tables on the Overview tab -
KPIs, an aging breakdown, an attention list, and section/marketplace
breakdowns, all reusing existing money logic (see `CURRENT_STATE.md`'s
"Current focus" section for the full field list). One new file
(`commands/inventory_intelligence.rs`), one new command
(`get_inventory_intelligence`), no migration, no new dependency. Things
worth knowing before touching this again:

- **This task's own closing checklist initially named only targeted
  tests, a build check, and updating these two docs - not a version bump,
  a `REDESIGN-*-REPORT.md`, or packaging, unlike every prior task.** Taken
  literally at first (implemented, tested, docs updated, closing summary
  given in chat, no bump/report/zip) and flagged to marko as a judgment
  call in that summary; he confirmed in the very next message that he did
  want the file too ("jasne ze aj file potrebujem"), so the normal cadence
  (version bump, this report, packaging) was completed right after, same
  session. Net effect: a real, normal 2.2.6 release - the brief gap is
  recorded here only so a future session isn't confused by any leftover
  trace of the shorter path (e.g. a stray "2.2.6" code comment written
  before the bump actually happened).
- **Two parallel "listing price" systems both got reused, deliberately not
  unified.** "Current listed value" sums ACTIVE `ticket_listings.price_cents`
  (the 2.2.4+ real per-marketplace system, matching Listings' own "Listed
  value" card); "Potential profit" uses the LEGACY single
  `tickets.listing_price_cents` field (matching Sales' own existing
  "Potential Profit" card and `price_checker.rs`'s market-comparison
  summary). Both are real, existing, independently-shown numbers elsewhere
  in this app - unifying them was not asked for and would make one of them
  disagree with a number marko already trusts on another tab. Don't merge
  these into one "listing price" concept without asking first.
- **HISTORICAL, superseded by 2.2.7 above: "No 'by tier' breakdown" is no
  longer true.** `tickets.tier` exists now (migration 024) and the
  breakdown shows it for real - see 2.2.7's own entry above. The original
  note is kept below for context (it correctly predicted the smallest fix,
  which is exactly what 2.2.7 built). Original text: checked, not missing,
  same gap 2.2.0's own entry above already found. `tickets` has no
  tier/level column anywhere in the schema; `ticket_type` is a delivery
  method (E-ticket/PDF/Mobile transfer/Physical/Will call), not a price
  tier. Per marko's own explicit instruction that round ("ak niektorý údaj
  už databáza spoľahlivo nevie vyrátať, nevymýšľaj fallback dáta"), this
  breakdown was simply omitted, with a plain-text note in the UI saying
  so. Smallest fix if marko wants it for real: a new nullable
  `tickets.tier` column plus UI to set it (Add/Edit ticket forms, CSV
  import mapping) - a real migration + several small UI touch points, not
  a quick add.
- **Two numeric judgment calls, neither given an exact number by marko -
  both easy to tune, both isolated to one `const` each in
  `inventory_intelligence.rs`:** `EVENT_SOON_DAYS = 2` (marko said "48h";
  `event_date` has no time component anywhere in this schema, so this
  means "event date is today, tomorrow, or the day after," not a rolling
  48-hour clock) and `OUTSIDE_MARKET_THRESHOLD_PCT = 0.20` (marko said
  "výrazne mimo market ceny" - significantly outside - with no number).
  Change either in one place if marko wants a different threshold; no
  other code depends on the specific values.
- **Sell-through % denominator is ALL tickets including cancelled ones**,
  matching the "Total tickets" KPI shown right next to it in the same row
  (same scope `finance::compute_summary`/`events.rs`'s own stats already
  use) - an "exclude cancelled" reading of sell-through is equally
  defensible and was NOT what got built; revisit only if marko says the
  number looks wrong against his own mental model.
- **The aging buckets fix an overlap in marko's own spec.** He listed
  "8-30" and "30-60" (day 30 in both); implemented as 0-7 / 8-30 / 31-60 /
  61+ so every unsold ticket lands in exactly one bucket. Flagged here
  rather than silently double-counting day-30 tickets in both buckets.
- **Every clickable KPI/aging/attention/breakdown row filters Overview's
  own Tickets table by an id list the backend already returns** - it does
  NOT navigate to Tickets.tsx or Orders.tsx, because neither page has any
  URL/state-based filtering mechanism to receive such a list today
  (Tickets.tsx only supports `?code=` for one ticket; Orders.tsx's
  `presetEventId` only pre-fills the New Order modal). "Current listed
  value" is the one exception - it switches to this same page's own
  Listings tab (`onSwitchTab`), since that number is about
  `ticket_listings` rows, not raw tickets. If a future ask wants real
  cross-page deep links (e.g. "open Tickets.tsx pre-filtered"), that means
  adding actual filtering support to those pages first, not extending this
  block's local-highlight approach further.

## 2.2.5 - Event Workspace down to 3 tabs; Listings gets filters/search/bulk actions

Fourth pass on the Event Workspace, plus one small Price Checker lookup
addition. Final tab order: **Overview | Listings | Sales** (Finance folded
into Sales - see the judgment-call note below). Things worth knowing before
touching this page or `ticket_listings.rs` again:

- **The Sales-absorbs-Finance judgment call.** 2.2.4's own entry below
  explains why Finance stayed a separate tab that release: marko's message
  said "Sales Market Finance spoj do jedneho" (merge these) but then
  explicitly listed "sales" AND "finance" as two of the 4 surviving tabs,
  so only Market got folded (into Sales). This round marko asked again,
  this time with no such list keeping them apart - "sales a finance daj
  dokopy" (put sales and finance together), unambiguous. Same "first-named
  tab survives, absorbs the rest" convention as every merge on this page so
  far (Overview/Inventory, Sales/Market) - Sales was named first, so Sales
  is the surviving tab; Finance's entries table now renders at the bottom
  of `SalesTab`, below the Market section 2.2.4 already put there. Flagged
  in `EventDetail.tsx`'s own top-of-file doc comment and in
  `REDESIGN-2.2.5-REPORT.md` in case marko meant the name the other way
  round - it's one clearly-bounded block, easy to move back out.
- **Listings bulk actions (`bulk_update_ticket_listings_status`/`_price`,
  `bulk_delete_ticket_listings`, all in `ticket_listings.rs`) are
  ALL-OR-NOTHING transactions - deliberately stricter than
  `bulk_delete_sale_groups`'s own "per-item skip, report what failed"
  contract.** Marko explicitly asked for "ideálne transakčné - buď sa
  zmena podarí pre všetky vybrané listingy, alebo pre žiadny" this round -
  every id is validated to exist in one query BEFORE any row is written,
  same "validate everything, then write everything" shape as
  `tickets::bulk_update_tickets_impl`/`sales::bulk_update_sale_payment_
  status_impl`. Do not weaken this to a skip-and-report model to match
  the sales-list convention without re-confirming with marko first - this
  was an explicit, named requirement, not a default this codebase always
  uses for bulk actions.
- **Bulk price edit refuses a mixed-currency selection outright, on BOTH
  ends.** `bulk_update_ticket_listings_price_impl` reads back every
  selected listing's CURRENT currency in its validation query and rejects
  the whole batch if more than one distinct value is found - a bare amount
  can never be applied blindly across listings priced in different
  currencies. The frontend (`ListingsBulkBar`) also disables the "Edit
  price" button up front when the selection is mixed, so this is defense
  in depth, not the only guard. Currency itself is NEVER written by this
  command - only `price_cents` changes, per marko's own "zachovaj
  currency" instruction.
- **Listings' row checkboxes are always visible - no separate "selection
  mode" toggle** like Sales.tsx/Orders.tsx use for their own (usually much
  longer) lists. Deliberate, reversible UI call for this smaller,
  per-event table - flagged in the report, not in marko's own spec.
  Select-all/deselect-all is scoped to the currently filtered/searched
  rows only, same convention as Sales.tsx's own `allSelected`/
  `toggleSelectAll`.
- **The "Add listing" ticket picker was rebuilt as an order-browse flow**
  (search this event's own orders, open one, pick tickets from it, repeat
  across orders) mirroring Sales.tsx's New Sale flow almost exactly -
  marko's own explicit ask ("urobme to ako pri sale"). Unlike New Sale,
  this needs NO live fetch: `TicketListingFormModal` already receives this
  whole event's own `tickets`/`orders` as props (small, already loaded by
  `ListingsTab`), so the picker is pure client-side filtering. Several
  tickets can be selected at once ("vybrat dany pocet listkov" taken
  literally) - creates one listing per selected ticket on the one chosen
  marketplace. **This batch-create path is deliberately NOT all-or-nothing**
  (unlike the 3 bulk actions above) - marko's "transactional" requirement
  was stated specifically for editing EXISTING listings, not for this
  create flow; a failure partway through keeps whatever succeeded and
  reports exactly which tickets failed and why, leaving just those
  selected to retry. Listing ID/URL are only offered when exactly one
  ticket is selected (each marketplace posting has its own external id/
  URL - a shared value across a batch would be meaningless); for a batch,
  they're added afterward via Edit on each created listing.
- **`marketplaces` gained a 4th seeded row, Seatriks** (marko's request -
  `migrations/023_add_seatriks_marketplace.sql`, pure data, no schema
  change - same precedent as `020_remove_stubhub.sql` for a data-only
  migration against this table). Spelling/capitalization is my own best
  guess at what marko typed ("seatriks") - trivially renameable from Price
  Checker's own marketplace list if wrong, no migration needed for that.

## 2.2.4 - Event Workspace down to 4 tabs; Listings is now a real system

Third pass on the Event Workspace. Final tab order: **Overview | Listings |
Sales | Finance** (Inventory folded into Overview, Market folded into
Sales - see the judgment-call note below). A few things worth knowing
before touching this page or the new backend module again:

- **The Market-vs-Sales judgment call.** Marko's request grouped "Sales
  Market Finance spoj do jedneho" (merge these into one) but then, in the
  same message, explicitly listed the 4 tabs that should remain -
  "overview, listings, sales a finance" - keeping BOTH "sales" and
  "finance" as separate names. Since Market is the one name that
  disappeared from that list, its content (Market vs. mine + Potential
  Profit) was folded into Sales, not Finance - Market's content is about
  pricing/what-could-I-get-for-this-now, which reads as a Sales concern
  more than a Finance ledger one. This is flagged in `EventDetail.tsx`'s
  own top-of-file doc comment and in `REDESIGN-2.2.4-REPORT.md` so marko
  can correct it if he meant the other tab - if he does, it's a small,
  self-contained move (the whole block is one clearly-bounded section at
  the bottom of `SalesTab`).
- **Inventory's old bullet points from the 2.2.2 entry below are now
  historical only** - there is no more "Inventory" tab; its Orders/Tickets
  tables now render at the bottom of `OverviewTab`, completely unchanged
  otherwise. Same for "Market" in that same entry.
- **`ticket_listings` (new table, `migrations/022_ticket_listings.sql`) is
  a real multi-marketplace listing system - one ticket can have several
  rows, one per marketplace.** Reuses the EXISTING `marketplaces` lookup
  table (Price Checker's own, `014_price_checker.sql`) via
  `marketplace_id` rather than inventing a second marketplace concept.
  Both `ticket_id` and `marketplace_id` are `ON DELETE CASCADE` - the
  established rule for every `marketplace_id` column in this schema (see
  the "2.2.0" entry below). **`commands::price_checker::
  delete_marketplace_impl`'s own existing guard query was extended to also
  count `ticket_listings`** - without this, deleting a marketplace that
  still has real listings against it would have silently cascaded them
  away, exactly the bug that guard already exists to prevent for
  `event_marketplace_links`/`price_checks`. Grep for `marketplace_id`
  across migrations again before adding yet another such table.
- **The dedup constraint is `UNIQUE(ticket_id, marketplace_id, listing_id)`,
  with `listing_id` nullable.** SQLite treats every `NULL` as distinct in a
  UNIQUE index, so several hand-entered listings for the same ticket +
  marketplace with no external id yet can coexist - only an EXACT repeat
  (same ticket, same marketplace, same real listing id) is rejected. Don't
  "simplify" this to `NOT NULL` or drop `listing_id` from the key without
  re-reading this reasoning - marko will very often not have an id to
  enter, this being manual-entry-only (no marketplace API this release).
- **`ticket_listings.status` (`active`/`sold`/`removed`) is deliberately a
  SEPARATE vocabulary from `tickets.status` (`available`/`listed`/`sold`/
  `cancelled`), and this feature never reads or writes `tickets.status`/
  `tickets.listingPriceCents` at all.** One ticket can now have listings in
  different states on different marketplaces at once (active on Vivid,
  sold on Ticombo) - folding this into `tickets.status` would make that
  column ambiguous, and marko explicitly asked not to touch existing
  tickets/inventory/sales/refund logic. If a listing being marked "sold"
  should ever also flip the ticket itself to sold, that is a deliberate
  NEW cross-writing behavior to design and confirm with marko, not
  something to wire in quietly.
- **The Listings tab's table shows every listing regardless of status**
  (not just active) - the top summary cards (`Active listings`/`Listed
  value`/`Lowest`/`Highest`) are the ones scoped to `status === "active"`
  only. This is deliberate: marko's own field list asks for a `status`
  column, which is only meaningful if a row can show something other than
  "active".

## 2.2.3 - Event Workspace: Tasks removed, Listings tab added, tables full-width

Second pass on the Event Workspace from 2.2.2, all frontend-only
(`EventDetail.tsx`). Final tab order: **Overview | Inventory | Listings |
Sales | Market | Finance**. A few things worth knowing before touching
this page again:

- **The Tasks tab is gone, completely - not just hidden.** Marko decided
  against it before it ever got a spec (see 2.2.2's own entry below: it
  was always an `EmptyState` placeholder with no schema, no commands, no
  types). The 2.2.2 bullet about Tasks below is now historical only - read
  it as "this is what used to be there," not as a description of current
  code. If Tasks ever comes back, it starts from nothing again; there is
  no branch or dead code to resurrect.
- **The new Listings tab deliberately does NOT show marketplace, listing
  URL, or last-checked/updated - three of the seven fields marko asked
  for - because none of them exist anywhere in this codebase.** Verified
  by reading the full `Ticket` TypeScript interface, grepping every
  `ALTER TABLE tickets` across all 21 migrations (only migration 010 ever
  added columns beyond the original 001 schema: `resale_status`,
  `delivery_status` - neither is a marketplace/URL/timestamp field), and
  checking Price Checker's own `YourTicketGroup` (the closest existing
  "listing" concept), which also has none of the three. The tab shows
  ticket/listing price/currency/status (all real, all already on
  `tickets`) plus an Active listings/Listed value/Lowest/Highest summary,
  and says plainly, in the UI itself, that the other three aren't tracked
  yet. **Do not add fake/placeholder columns for these to "complete" the
  table** - if marko wants them tracked for real, that is a real schema
  migration (new `tickets` columns, likely a new marketplace-link concept)
  and a deliberate follow-up, not a UI-only addition.
- **`ListingsTab` receives `tickets` as a prop from the same fetch
  `InventoryTab` already uses - no new API, no new fetch, no new
  filtering pass beyond `status === "listed"` client-side.** Matches
  marko's explicit "žiadne nové API" / "nevytváraj duplicitný systém"
  constraints for this release. If Listings ever needs data `tickets`
  doesn't carry, that's a sign a real backend change is due, not a reason
  to bolt more client-side derivation onto this component.
- **The `max-w-[1400px]` cap was removed from all 4 of this page's tables**
  (Orders/Tickets in Inventory, Sales, Finance) so they fill the window
  width on wide screens - the same fix `Layout.tsx` itself got in 2.0.31,
  just never carried over to these tables. Deliberately NOT given
  `Sales.tsx`'s own percentage-based `colgroup` treatment (see that file's
  2.0.32-2.0.35 history) - that was judged to be more machinery than this
  ask calls for. Accepted trade-off: a column could look oddly stretched
  on a very wide/ultra-wide monitor. Only add a colgroup here if marko
  actually reports that happening - don't pre-emptively engineer it.

## 2.2.2 - EventDetail.tsx is now the "Event Workspace" (tabbed)

`EventDetail.tsx` went from one long scrolling page to 6 tabs (Overview,
Inventory, Sales, Market, Finance, Tasks), via the same `TabSwitcher`
component Tickets.tsx/Events.tsx already use for their own tabs. A few
things worth knowing before extending this further:

- **Sales, Market and Finance each fetch their own data independently,
  inside their own tab component's `useEffect`, keyed on the tab
  component actually being mounted.** There is no lifted/shared state and
  no caching - switching away from a tab and back re-fetches it every
  time. Deliberate (kept simple, matches "iba základ"); revisit only if
  marko reports it feeling slow, not preemptively.
- **The Finance tab has NO new backend command.** It calls
  `list_finance_entries_for_order` (2.2.1) once per this event's own
  `orders` and merges the results client-side. Fine at event scale (a
  handful of orders); do not copy this N-calls pattern anywhere that could
  see more than a handful of rows - add a real
  `list_finance_entries_for_event`-style command instead if that ever
  comes up.
- **Inventory intentionally does NOT use the shared `TicketsView`
  component** (`Tickets.tsx`, also used by `Inventory.tsx` the sidebar
  page, via its `lockedStatus` prop). It reuses this page's OWN
  already-existing Orders + Tickets tables instead, unchanged, just moved
  under a tab. This was a deliberate scope call to avoid touching a
  component two other pages depend on - if a future ask wants the full
  Tickets toolset (search/sort/bulk actions) scoped to one event, that
  means adding a `lockedEventId`-style prop to `TicketsView` (mirroring
  `lockedStatus`), not duplicating its logic here.
- **Market's "Market vs. mine" card only renders when
  `get_price_checker_summary` returns a non-null `marketLowestPriceCents`**
  - i.e. it's hidden entirely rather than shown with a "no data yet"
  message, unlike PriceChecker.tsx's own always-visible version of the
  same card. Intentional (an empty card reads as clutter here); keep this
  in mind if the two ever need to look identical.
- **Tasks is a placeholder only** (`EmptyState`, no schema, no commands,
  no types). Building the real feature means starting from nothing - there
  is no partial implementation to extend.

## 2.2.2 - Price Checker's event picker now filters to `status === "upcoming"`

`PriceChecker.tsx`'s own `events` list (used only for its "Event" picker)
now excludes anything not `"upcoming"` - reusing the exact field
Events.tsx's own Upcoming/Completed tabs use (2.0.59), not a new
date-derived rule. This means an event still shows up here until marko
manually marks it "completed"/"cancelled" elsewhere (Edit modal) - it is
NOT automatically inferred from `event_date` having passed. If marko ever
wants that to happen automatically from the date alone (no manual status
flip required), that is a different, bigger change - status is currently
a plain manually-set field everywhere else in this codebase too (Orders/
Sales payment status work the same way), so auto-flipping it here alone
would be a new, inconsistent behavior, not a bug fix.

## 2.2.1 - Finance entries can now link to an Order

`finance_entries.order_id` (`migrations/021_finance_entry_order_link.sql`)
is marko's own explicit, confirmed decision to reverse ONE part of
`015_finance.sql`'s original design - that migration's own doc comment
argued Finance should be "fully independent" of Orders/Tickets/Sales
specifically to avoid double-counting. A few things worth knowing before
extending this further:

- **This stays a soft reference, not a merge of the two ledgers.** Nothing
  anywhere sums a Finance entry's `amount_cents` together with an order's
  `total_cost_cents` into one combined total - Dashboard and Finance
  Reports remain two completely separate views, unchanged by this
  migration. If a future change ever DOES combine them into one number
  (e.g. a "total spent on this event, Finance + Orders" report), it must
  either exclude order-linked Finance entries from that sum or it will
  double-count real money - re-read this note before building that.
- **`OrderDetail.tsx`'s "Record in Finance" modal locks Amount/Currency to
  the order's own `total_cost_cents`/`currency` - deliberately not
  editable there.** This is the actual mechanism that makes "aby to
  sedelo" (so the two reconcile) true by construction rather than by
  convention: the two numbers cannot legitimately drift apart because the
  Finance side is never independently typed in. Every other Finance entry
  creation path (`Transactions.tsx`'s own "New entry", recurring expenses)
  is completely untouched and still free-typed, same as before.
- **No UNIQUE constraint, and no currency-match requirement, on
  `order_id`** - unlike `account_id` (`validate_account`, which DOES
  require a currency match because an account has a running balance an
  entry directly feeds), `validate_order` (`finance_entries.rs`) only
  checks the order exists. More than one Finance entry may point at the
  same order (e.g. a deposit now, the balance later - marko may
  reasonably want this), and a Finance entry could in principle be
  recorded in a different currency than its linked order after a
  conversion. Don't add either constraint without checking this reasoning
  still holds.
- **Editing an order-linked entry from `Transactions.tsx`'s `EntryFormModal`
  must round-trip `orderId` unchanged** - that form has no UI to set or
  clear the link, so its submit handler explicitly carries
  `initial?.orderId ?? null` through rather than defaulting to `null`
  always, which would silently unlink an entry the first time marko
  merely fixed a typo in its note. The currency-conversion re-save in
  `Overview.tsx` has the same requirement and the same fix. If a THIRD
  place ever writes a `FinanceEntryInput` for an existing entry, it needs
  the same care.

## 2.2.0 - Price Checker Market Analysis (built on the Visible Scanner)

`commands/price_checker_analysis.rs` is a pure/derived-data layer over a
scanner session's already-accumulated `NormalizedListing`s - it never
opens a window, runs an eval, or touches `ScannerSession`'s own fields
beyond reading `listings`. Read that module's own doc comment first. A
few things worth knowing before touching this area again:

- **Tier/section grouping must be case-insensitive, even though the
  underlying labels are raw, unnormalized DOM text.** `tierFor`
  (`price_checker_scan.js`) returns whatever text the page itself showed,
  with no case normalization - the exact same real tier can legitimately
  render as "Level 100" in one spot and "LEVEL 100" in another on the same
  page (a legend vs. a listing row is a realistic way this happens).
  `classify_comparable` already compares labels case-insensitively via
  `same_str`, so `group_by_tier`/`group_by_section` must agree - grouping
  on the raw (merely trimmed) string found and fixed during this
  release's own review pass, since it would otherwise silently split one
  real tier/section into two rows in the breakdown. Both functions now key
  on a lowercased form internally while displaying whichever casing was
  seen FIRST (same "first occurrence wins" convention `compute_scan_stats`
  already uses for currency) - if you add another place that groups by a
  page-sourced label, it needs the same treatment, not a plain
  `HashMap<String, _>` keyed on the trimmed-only string.
- **`data_quality` and comparable `level` are two independent
  classifications and must never gate each other.** A listing can be
  `"exact_comparable"` (its section matches the reference) while its own
  `data_quality` is still `"partial"` (nothing else about it is
  confirmed) - marko's own priority order checks section first,
  unconditionally, before tier/row/quantity even come into it. An earlier
  draft of this feature gated one on the other and was corrected before
  anything depended on it (see `RankedComparable`'s own doc comment,
  models.rs) - don't reintroduce that coupling.
- **`ComparableReferenceInput.currency` is required, not optional** - a
  deliberate addition beyond marko's own literal spec wording, applying
  the same "never blend EUR/USD/GBP" rule this whole feature follows
  everywhere else to the comparable-ticket flow specifically. If this
  type is ever reshaped, keep `currency` required; making it optional
  reopens a currency-blending hole in `rank_comparable`.
- **`YourTicketGroup.tier` is always `None` - this is checked, not
  missing.** The real `tickets` table has `section`/`row_label`/`seat`
  but no tier/level column at all; `ticket_type` looks like it could
  stand in for one but is actually a DELIVERY method ("E-ticket"/"PDF"/
  "Mobile transfer"/"Physical"/"Will call" - see `TICKET_TYPES`,
  Orders.tsx). Do not wire `ticket_type` in as a tier source without
  first adding a REAL tier/level column to `tickets` - it would silently
  produce nonsense groupings. **Update, 2.2.7: that real column now
  exists (`tickets.tier`, migration 024) - but this field is STILL
  deliberately `None`, unwired on purpose per marko's own "prepare, don't
  use yet" instruction. See 2.2.7's own entry above before changing
  this.**
- **`compute_market_analysis` is the first command that needs both
  `AppState::price_scanner_sessions` and `AppState::db` - it locks
  `price_scanner_sessions` just long enough to clone the session's
  listings out, then drops that lock BEFORE acquiring `db`.** Never hold
  both at once; that ordering (plus never taking them in the opposite
  order elsewhere) is the entire deadlock-safety argument, not anything
  more clever.
- **`migrations/020_remove_stubhub.sql` fully deletes the StubHub
  marketplace row and its whole history** (marko's own explicit,
  confirmed-twice decision - 2.1.6 kept history on purpose, 2.2.0 goes
  further on request). It explicitly deletes child rows
  (`price_check_tiers` -> `price_checks` -> `event_marketplace_links`)
  before the parent `marketplaces` row, in a transaction, even though the
  existing `ON DELETE CASCADE`s (from `014_price_checker.sql`) would have
  done the same thing on their own with `PRAGMA foreign_keys = ON` -
  belt-and-suspenders, not a workaround for a real gap. If StubHub (or
  any other marketplace) is ever fully deleted again, follow this same
  explicit child-first pattern rather than trusting cascade alone, and
  grep the migrations for every table with a `marketplace_id` column
  first - a new one added later that ISN'T `ON DELETE CASCADE` would
  make a future full-delete either orphan rows (if FK enforcement were
  ever off) or hard-fail the whole migration (with it on, which is TIQR's
  actual setting) and leave the app unable to start for anyone with
  matching history.

## 2.1.9 - Price Checker: hidden auto-check replaced by the Visible Scanner

The ENTIRE 2.1.1-2.1.8 hidden-WebView auto-check line (`price_checker_auto*`)
is deleted, not just disabled - marko's own explicit call after it kept
being unreliable no matter how the extraction logic was patched. In its
place: `commands/price_checker_scanner.rs` (session state + the 4 Tauri
commands) and `commands/price_checker_scan.js` (the injected 3-layer
extraction script) open a real, visible `WebviewWindow` the user drives
himself. Read that module's own doc comment first for the session model
and status-derivation rules before changing anything here. A few things
that bit during this rewrite, worth knowing before touching this area
again:

- **`WebviewWindow::eval_with_callback`'s result is encoded TWICE, not
  once, when the injected script itself returns `JSON.stringify(x)`.**
  `eval_with_callback`'s own doc comment says the JS completion value "will
  be serialized into a JSON string" for the callback - true, but
  `price_checker_scan.js`'s completion value is ITSELF already a JSON
  string (`return JSON.stringify(payload)`), so the callback's raw `String`
  is a JSON string LITERAL wrapping another JSON string. A single
  `serde_json::from_str::<ScanJsPayload>(&raw)` fails on literally every
  real scan with "invalid type: string ..., expected struct ScanJsPayload"
  - it silently never worked until caught by REAL runtime verification (a
  genuine `WebviewWindow` under Xvfb; no pure-Rust unit test or jsdom-only
  JS test can reach this, since both sides deserialize correctly in
  isolation - only the real Tauri wire format has the extra layer). Fixed
  in `parse_scan_js_payload` (two `serde_json::from_str` calls, unwrap the
  outer JSON string first) - if the injected script is ever changed to
  return a plain object completion value instead of a stringified one,
  this needs to come out again, and re-verify with a real WebviewWindow run
  when you do, not just the unit tests.
- **A session's `cancel_flag` must be REPLACED (a new `Arc`), never reset
  in place, at the start of each scan attempt.** Resetting the same shared
  `AtomicBool` back to `false` when a new scan starts can silently undo an
  in-flight scan's own Stop: scan A is blocked waiting on
  `eval_with_callback`, the user clicks Stop (sets the flag true), then
  clicks Scan again before A's result arrives - if the new attempt just
  flips the SAME flag back to false, A's own cancel check (after its eval
  finally returns) wrongly reads "not cancelled" and merges in a result the
  user explicitly stopped. `scan_visible_prices` now does
  `session.cancel_flag = Arc::new(AtomicBool::new(false))` so each attempt
  owns an independent flag; `cancel_price_scan`/`finish_session` still just
  flip whatever the CURRENT one is.
- **The dedup fingerprint is a literal composite of marketplace + price +
  currency + section + row + quantity + listing id (`fingerprint_for`,
  same file)** - every field feeds the key, missing ones contribute an
  empty slot. This means a listing whose section/row genuinely isn't
  visible yet on one scan, then becomes visible on a later scan of the
  SAME physical listing, is counted as a SECOND listing rather than
  recognized as the same one maturing from "partial" to "success" - an
  accepted, documented trade-off of marko's own literal fingerprint spec,
  not something silently patched over with a heuristic (a heuristic here
  risks the opposite, worse mistake: wrongly merging two genuinely
  different listings that happen to share a price, e.g. a
  general-admission listing and a specific-seat listing). If this ever
  needs real fixing, it needs actual cross-scan listing identity, which
  most real pages don't expose - not a quick tweak.
- **Proving this feature actually works needs a REAL `WebviewWindow`, and
  that needs `Builder::any_thread()` plus `App::run_return` under
  `xvfb-run -a`, run as a temporary/throwaway test.** `cargo test`'s
  harness runs each `#[test]` on a pooled worker thread, not the true OS
  main thread that `tao`'s Linux event loop insists on by default -
  `Builder::any_thread()` is the documented escape hatch, and it's only
  safe/appropriate for a test harness like this, never for the real
  shipped app (which legitimately starts on the real main thread via
  `fn main`). `App::run_return(callback)` (not `.run()`, which never
  returns) pumps the real event loop on the calling thread and hands control
  back once something calls `AppHandle::exit()` - drive the actual
  `#[tauri::command]` functions directly from a spawned thread inside
  `.setup()` (they're plain callable Rust functions), poll `AppState`/
  listen for the real Tauri events, and DELETE the throwaway test module
  again once it's done its job - this is not something to leave enabled in
  the permanent suite (it opens a real window and binds a real local
  socket for a fixture HTTP server; keep it out of ordinary `cargo test`
  runs, including `--ignored`, by not committing it at all).

## 2.1.8 - Price Checker real-DOM reader rewrite

`price_checker_auto_extract.js`/`price_checker_auto_readiness.js` were
rewritten around per-marketplace readers (StubHub/Vivid Seats/Ticombo, each
with its own layered selectors, all falling through to `readGeneric()` as a
last resort) instead of one generic parser, plus a bounded multi-attempt
retry loop in `poll_then_extract`. A few things that bit during this work,
worth knowing before touching this area again:

- **Never concatenate sibling elements' text without a separator when
  scanning for context.** `.textContent` on a parent with adjacent
  `<span>` children (exactly how JSX compiles
  `<span>{a}</span><span>{b}</span>`, with zero whitespace between them)
  runs their text together with NOTHING between them - "Row 12" next to "2
  tickets" reads as "122 tickets" and silently reports the wrong quantity,
  not just messy text. `nearbyListingContext` now uses `textWithGaps` (an
  element-boundary-aware walker) instead of plain `textOf`/`.textContent`
  for exactly this reason - if you add another context-scanning regex, feed
  it `textWithGaps`, not `textOf`.
- **A price parser is not done until it's been checked against a European
  decimal-comma format.** `parseMoney`'s original number parsing did
  `parseFloat(numRaw.replace(/,/g, ""))`, which silently treats a comma as
  a thousands separator always - correct for "$1,234.56", silently 100x-1000x
  wrong for "234,56 €" (marko is in Slovakia; this is the format he
  actually sees). `src/lib/priceParse.ts`'s `normalizeAmountToken` already
  had the correct locale-aware logic (look at the LAST separator and how
  many digits follow it) - `price_checker_auto_extract.js` now has its own
  plain-JS port of the same algorithm (can't `import` a TS module into a
  webview eval string). If either file's money parsing is touched again,
  re-verify BOTH "234,56 €" and "$1,234.56" still come out right, not just
  one format.
- **"ok" now specifically means "a price correlated with real section/row/
  seat context", not just "a price was found".** A bare, uncorrelated price
  is `"partial"` (own status, own amber banner in PriceChecker.tsx, still
  prefills the editable fields) - this rule applies to EVERY path that can
  produce an `AutoCheckResult`, including the AI-assisted fallback
  (`try_ai_extraction_fallback`), which structurally can never populate
  `listings` (its prompt/schema has no section/row/seat slot at all) and so
  can never legitimately be `"ok"` either. If a future change adds a new
  way to produce a result, it needs to honestly decide ok vs. partial by
  this same rule, not default to "ok" because prices exist.
- **An extraction attempt's own eval timeout must NEVER be derived from a
  shrinking remaining-budget clock** - this is the THIRD time this exact
  lesson mattered (2.1.6, 2.1.7, and again while adding the 2.1.8 retry
  loop, where the between-attempts readiness/scroll eval - not the
  extraction eval itself - needed a budget cap for a DIFFERENT reason: its
  result is always discarded, so shrinking IT is safe, but it still needed
  the cap to stop it silently adding up to a whole extra `EVAL_TIMEOUT` of
  overshoot on top of the documented ~63s ceiling). The rule stands: only
  a boolean "is this the last attempt" may depend on remaining budget: no
  eval whose RESULT is actually used may ever get a shrunken timeout.
- **Diagnostics text/attribute scrubbing is a defense-in-depth heuristic,
  not a guarantee** - `scrubSensitiveText`/`stripSuspiciousAttributeValues`
  in the extract script catch labeled patterns (Bearer/JWT/token=/session=)
  plus generic long opaque runs (all-digit 16+, all-letter 24+, mixed
  base64-alphabet 24+), but deliberately EXCLUDE hyphens/dots from the
  generic mixed-run check specifically so ordinary hyphenated section/row
  slugs ("grandstand-outfield-413") survive - don't widen that character
  class back to include hyphens without re-testing against real listing
  markup, or legitimate diagnostic detail silently disappears again.

## 2.1.6 - a version bump is not just the 3 JSON/TOML files

The obvious version-number locations are `package.json`, `src-tauri/tauri.conf.json`
and `src-tauri/Cargo.toml` (all three - `release.ps1` itself cross-checks
that all three agree, see below). It is easy to stop there and still ship a
broken or misleading release. Also check, every time:

- **`release.ps1`'s `$Version` constant.** This drives the actual git tag,
  and `release.ps1` HARD STOPS if `$Version` (with its `v` stripped) doesn't
  match what it finds in the 3 files above after mirroring this folder into
  a fresh clone - so forgetting to bump it is caught, but with a confusing
  "this clone does not actually have vX.Y.Z everywhere / $SourceDir is
  stale" message that points at the wrong cause. Bump `$Version` itself,
  don't rely on that check to remind you.
- **`release.ps1`'s `$CommitMsg`.** This is a fully static string, not
  generated from anything - it describes whatever release it was LAST
  written for. If it isn't rewritten, the git tag for the new version ships
  with a commit message describing the PREVIOUS release's changes instead.
  Easy to miss because nothing fails or warns - the script runs fine either
  way, it just publishes a misleading commit message forever.
- **`1-CLICK-UPDATE.bat`'s title/echo text.** Purely cosmetic (the actual
  release mechanics come entirely from `release.ps1`), but it has its own
  hardcoded `vX.Y.Z` strings that do not follow `release.ps1`'s `$Version`
  automatically - found still saying "v2.1.3" while 3 real releases (2.1.3,
  2.1.4, 2.1.5) had already shipped without it ever being updated.
- **`Cargo.lock` / `package-lock.json`.** Not hand-edited - after bumping
  `Cargo.toml`/`package.json`, run `cargo check` (regenerates the
  `tiqr-manager` entry in `Cargo.lock`) and `npm install --package-lock-only`
  (regenerates the root `""` package entries in `package-lock.json`,
  currently 2 of them) so the lockfiles don't silently drift from the
  manifests. `package-lock.json` also contains unrelated third-party
  packages that happen to share a version number with the app (e.g.
  `@nodelib/fs.scandir` was genuinely at `2.1.5` too) - don't touch those.

None of this is enforced by a test; it was found by grepping the whole repo
for the outgoing version string right before packaging 2.1.6 and reading
`release.ps1` in full rather than assuming its only version reference was
the obvious `$Version` line.

(2.1.6 is the oldest dated entry that existed in this file - this move
carried over the complete original content, nothing was cut.)

## Long-standing invariants (not tied to one dated release)

The areas below predate this file's dated-entry convention and were never
re-visited by the 2.1.x/2.2.0 work above, so they have no "found in vX.Y.Z"
entry of their own - they are still real, current, and especially relevant
to any task touching Finance, Orders, or Sheets sync.

### Financial / data-integrity logic

- **`insert_order_with_tickets`'s exact-cent cost allocation across
  tickets** (`commands/orders.rs`) - splits an order's total cost across N
  tickets to the exact cent. Explicitly called out elsewhere in this
  codebase as "protected financial/data-integrity logic this project's
  house rules say not to touch without asking first." This is also *why*
  Google Sheets sync is deliberately creation-only for orders: editing an
  order's purchase-side numbers after tickets already exist would touch
  this allocation.
- **`finance.rs`** (`profit_cents`, `safe_ratio`) - the single source of
  truth for profit/margin/ROI math. The in-app Sales screen, the CSV
  export, the Price Checker Market Analysis recommendations (2.2.0, see
  above), and (indirectly) the Google Sheets Summary formulas must all stay
  consistent with this; don't reimplement the formula locally anywhere.
- **Sale `payment_status` transitions** (`sales.rs`) -
  pending -> paid is a normal edit; refunding is a one-way, atomic
  transition (`refund_sale_impl`: sale -> `refunded`, ticket back to
  `available`, in one transaction) that can never be undone from the UI.
  A refunded sale is never deleted (history is kept) and never
  re-editable.
- **The new `finance_accounts`/`finance_entries`/`finance_recurring`/
  `finance_forecast` module family (2.1.0+) is a SEPARATE ledger, not
  currently linked to Orders/Tickets in any way.** Any work that connects
  Finance entries to a specific Order (marko has asked for this - see
  `CURRENT_STATE.md`'s current-task notes) needs to decide the link
  direction and cardinality deliberately; there is no existing foreign key
  or convention to copy here yet.

### Google Sheets sync modules

- **`orders_sheet_sync.rs` / `pulls_sheet_sync.rs`** - "creation-only"
  philosophy: ordinary sync/push must never overwrite a cell that already
  has *anything* in it, even if it looks wrong. The only way to correct an
  already-written cell is the explicit, separately-confirmed "Fix sync"
  (force) action, and even that never blanks a field the app has no
  opinion on (see `apply_sales_push_internal`'s 2.0.61 doc comment for the
  regression this rule exists to prevent). Do not make an ordinary
  sync/push more aggressive without asking - this has already caused a
  real regression once.
- **Locale-sensitive Sheets formulas** - any formula this app writes back
  to a sheet must avoid a literal comma as a function-argument separator
  (`SUMIF(a,b,c)`), because Google Sheets parses that separator per the
  spreadsheet's own locale, and this app has no reliable way to know it
  (only the 3-letter currency code, a different setting). Use a single
  array-expression `SUMPRODUCT(...)` argument instead - see
  `plan_orders_summary_updates`'s 2.0.42/2.0.80 doc comments for the real
  incident and the pattern to follow.
- **Reuse existing thresholds/mechanisms, don't invent new scoring or
  rules.** Stated in this project's own original plan file and followed
  since: e.g. the Dashboard alert bell and outbound notifications
  deliberately reuse the exact same 4 "Attention" categories and the same
  3-day upcoming-event window already shown elsewhere, rather than a new
  rule; the "pulls near deadline" Dashboard alert reuses Pulls.tsx's own
  existing warning window rather than a new one; Price Checker Market
  Analysis (2.2.0) reuses `compute_scan_stats` and `finance::safe_ratio`
  rather than reimplementing either.

### Backend fields that outlive one UI consumer

- Before deleting a backend field/column because one screen stopped
  showing it, check whether another feature still reads it. Example:
  `unpaid_orders_count` was removed from the Dashboard's own Activity tab
  in 2.0.79 but deliberately left in the backend `DashboardAlerts`
  struct/computation, because the outbound-notifications feature still
  depends on it and marko only asked to change the Dashboard.

### Explicitly out of scope until marko asks again

- **2FA and email verification at registration** - deliberately deferred
  ("postupom časom"). No design work, no partial implementation.

### Process/packaging invariants

- **Version bump is 9 occurrences across 7 files**, every release (see
  `CURRENT_STATE.md` and the "2.1.6" dated entry above for the full
  checklist beyond the obvious 3 files). Missing one produces a build with
  mismatched version strings.
- **`REDESIGN-X.Y.Z-REPORT.md` (Slovak) is written for every version and
  keeps being written** - confirmed with marko that `CHANGELOG.md` is
  additive, not a replacement. Rule held even when 2.2.6's own closing
  checklist initially didn't ask for one - see that task's own dated entry
  above: implemented without a bump/report first, then marko confirmed he
  wanted the full cadence too, so it was completed the same session. Don't
  assume a closing checklist that omits "version bump"/"report" means
  marko doesn't want them this time - ask, or flag the interpretation
  plainly and let him correct it, rather than silently skipping the report
  for good.
- **Secrets are plain text, but since 2.113.0 not in the database** - the
  OAuth tokens and the Anthropic key live in `<stem>.secrets.json` beside
  it (see the 2.113.0 entry at the top), because marko asked that tokens
  never end up in an unwanted cloud copy. The file itself is still plain
  text; encrypting it is a separate change to make only when marko asks
  for that specifically. Other settings (Pushover user key, Firebase
  config, ...) are still in `app_settings`.
