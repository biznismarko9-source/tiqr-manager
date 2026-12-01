import { useEffect, useRef, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import {
  IconAlertTriangle,
  IconCalendarDays,
  IconChevronLeft,
  IconChevronRight,
  IconChevronUp,
  IconGauge,
  IconClipboard,
  IconLayoutGrid,
  IconLogOut,
  IconMenu,
  IconMoon,
  IconPackage,
  IconReceipt,
  IconSettings,
  IconSun,
  IconUsers,
  IconWallet,
  IconMail,
  IconSearch,
} from "./icons";
import { relaunch } from "@tauri-apps/plugin-process";
import { ConfirmDialog, Spinner } from "./ui";
import { checkForUpdate, UPDATE_CHECK_INTERVAL_MS } from "../lib/updater";
import { api, errMsg } from "../lib/api";
import { recordAutoSync } from "../lib/autoSyncLog";
import { onMailSyncRequested, publishMailSync } from "../lib/mailSync";
import { auth } from "../lib/firebase";
import {
  driveIsBackupOnly,
  liveSyncView,
  onLiveSync,
  setLiveSyncEnabled,
  startLiveSync,
  waitForLiveSync,
  type LiveSyncView,
} from "../lib/liveSync";
import { phaseLabel, phaseTone } from "../lib/liveSyncCore";
import { closeMailShare, startMailShare } from "../lib/mailShare";
import { useToast } from "../lib/toast";
import { useAuth } from "../lib/auth";
import { useTheme } from "../lib/theme";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { IS_PHONE, IS_WEB } from "../lib/platform";
import type { MailSyncResult, ScanRunFinishedPayload } from "../lib/types";
import { Tour } from "./Tour";
import { ErrorBoundary } from "./ErrorBoundary";
import logo from "../assets/logo.png";
import { quietly } from "../lib/diagnostics";

// 2.14.0: how often automatic sync looks at the other machine while the app
// stays open. Five minutes is picked for what it costs, not for how fast it
// feels: a check is one small Drive metadata request, but a check that finds
// unsent work uploads the whole database, so a tighter interval would mean
// re-uploading the same file every couple of minutes through a long working
// session. Five minutes is far below the time it takes to walk from one
// machine to the other, which is the only deadline that matters here.
// 2.59.0: how long the app is willing to hold the window open to finish
// sending before it gives up and closes anyway.
//
// Eight seconds, and the "anyway" is the important half: an upload that stalls
// must NOT leave marko unable to close his own app. Nothing is lost by giving
// up - the database is still marked dirty, so the very next launch sends it.
const CLOSE_SYNC_TIMEOUT_MS = 8000;

// 2.0.44: initials shown in the profile widget's avatar circle - up to 2,
// from up to 2 words of the name, uppercased. "T" for an empty/whitespace
// name rather than crashing on `[0]` of an empty array.
function initialsFor(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return "?";
  return parts
    .slice(0, 2)
    .map((p) => p[0]!.toUpperCase())
    .join("");
}

// 2.4.4: marko's own request to group Events/Orders/Tickets/Sales/Inventory
// under one collapsible "Tickets" sidebar entry instead of 5 flat top-level
// rows - none of these 5 routes themselves changed (still /events, /orders,
// etc., unchanged everywhere else that links to them), this only changes
// how the sidebar GROUPS the links to them.
//
// 2.5.1: marko's own follow-up - Ticket Center (briefly a Finance subtab in
// 2.4.4, see Finance.tsx's own 2.5.1 comment) is back out as its own
// top-level entry, and the whole top-level order changed to match his exact
// list: Dashboard, Tickets, Price Checker, Pulls, Finance, Ticket Center,
// Calendar. See TicketCenter.tsx's own module doc comment for why it's an
// ORDERS list now (not the old per-ticket Control Center/Fulfillment Center
// pages, both removed this version).
// Explicit discriminated union (rather than letting TS infer one from the
// NAV array literal below) so the "children" in item check in the render
// below narrows cleanly - a plain inferred type here widens to one merged
// shape with every field optional instead of a real A | B union.
// 2.43.0: ONE shape. The collapsible "Tickets" group and the unused
// `heading` row are both gone - marko: "odstran tuto zalozku ze bude tam
// vzdy ukazovat vsetko events inventory sales pulls". Every entry is a plain
// link now, always visible, nothing to open or close before you can click.
// (The `heading` variant had had no entries since 2.36.0 removed "Market &
// money"; it went with the group rather than sitting here unused.)
type NavItem = { to: string; label: string; icon: typeof IconGauge; end?: boolean };

// 2.113.0: three groups, in marko's order - "aj tuto cast rozdelit na 3
// casti": the ticket business (Dashboard, Events, Inventory, Sales), then
// Finance on its own, then Mail and Notes. Still only links, no headers and
// nothing to open or close (PROTECTED_AREAS, 2.43.0) - just a hairline
// between the groups. 2.113.1: Pulls right under Sales, in the ticket group
// ("pulls daj pod sales") - no longer at the very bottom where 2.98.0 had
// put it.
const NAV_GROUPS: NavItem[][] = [
  [
    { to: "/", label: "Dashboard", icon: IconGauge, end: true },
    // 2.35.1 folded /inventory into /tickets; 2.39.0 folded Orders and
    // Inventory into one list at /orders; 2.43.0 takes the wrapper off
    // entirely - in the order the job runs: the event exists, you buy stock
    // for it, you sell it.
    { to: "/events", label: "Events", icon: IconCalendarDays },
    { to: "/orders", label: "Inventory", icon: IconPackage },
    { to: "/sales", label: "Sales", icon: IconReceipt },
    { to: "/pulls", label: "Pulls", icon: IconUsers },
  ],
  // Finance covers money that has nothing to do with tickets (rent, fees,
  // personal spend) and owns its own four tabs, categories and accounts.
  [{ to: "/finance", label: "Finance", icon: IconWallet }],
  [
    // 2.100.0: Mail Intelligence - somewhere you GO to look at a list.
    { to: "/mail", label: "Mail", icon: IconMail },
    // 2.118.0: presale codes out of mailboxes over IMAP - a computer's
    // (a phone's browser cannot reach a mailbox), so not in the phone build.
    ...(IS_PHONE ? [] : [{ to: "/codes", label: "Scrape codes", icon: IconSearch }]),
    // 2.61.0: Notes. The 2.51-2.57 spreadsheet is gone from the app; its
    // TABLES are deliberately still in the database (CURRENT_STATE 2.61.0).
    { to: "/notes", label: "Notes", icon: IconClipboard },
  ],
];

// Shared by every NavLink below, so the active/hover look is defined in
// exactly one place. 2.43.0: there is no longer a group header computing an
// equivalent class of its own - every row in the sidebar is a real link.
// 2.6.0 (visual redesign): the active state is now a tinted surface plus a
// short accent bar pinned to the item's left edge (see `NAV_ACTIVE_BAR`
// below), instead of a flat brand-tinted pill. The bar is what makes the
// current page findable at a glance in a 192px-wide rail; the tint alone
// was easy to miss next to the hover state, which used a similar weight.
// Nothing about which items exist, their order, or where they link changed.
const NAV_BASE =
  "group relative flex items-center gap-2.5 rounded-lg px-3 py-[5px] text-[12.5px] transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500";
// 2.29.0 (Onyx): the current item is PRESSED INTO the rail rather than
// tinted on top of it - the one gesture this material has that a flat one
// does not, and it is unmistakable at a glance in a narrow rail. The accent
// bar stays: the dent alone is quiet, and the bar is what 2.6.0 added
// precisely because the tint alone was easy to miss.
// 2.92.0: the active row carries the accent in its TEXT as well as its fill,
// which is how the reference marks it. A tint alone reads as "hovered" at
// this rail width, and the accent exists for exactly this "you are here"
// meaning.
const NAV_ACTIVE =
  "bg-brand-500/[0.12] font-semibold text-brand-700 dark:text-brand-300";
const NAV_IDLE =
  "font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100";

const NAV_ACTIVE_BAR =
  "absolute left-0 top-1/2 h-4 w-[3px] -translate-y-1/2 rounded-r-full bg-brand-500";

const navLinkClass = ({ isActive }: { isActive: boolean }) =>
  `${NAV_BASE} ${isActive ? NAV_ACTIVE : NAV_IDLE}`;

// 2.115.0, marko: "aj tuto cast kus stiahnut nech je mensia a hned viac sa
// toho zmesti". The rail is narrower (176px), and folds to its icons with
// one click - remembered on this computer.
const RAIL_KEY = "tiqr:rail";

function railFolded(): boolean {
  try {
    return localStorage.getItem(RAIL_KEY) === "icons";
  } catch {
    return false;
  }
}

// 2.112.0: the live sync line's dot, by `phaseTone`.
const LIVE_DOT: Record<"ok" | "busy" | "warn" | "off", string> = {
  ok: "bg-emerald-500",
  busy: "bg-sky-500 animate-pulse",
  warn: "bg-amber-500",
  off: "bg-slate-300 dark:bg-slate-600",
};

export default function Layout() {
  const toast = useToast();

  // 2.27.0 - marko asked to be told when an automatic run finishes, so he can
  // start one and go and do something else. (2.28.0: the wording no longer
  // mentions a map - that feature was removed.) The run exists so he can go
  // and do
  // something else, so the thing that tells him it is done has to reach him
  // wherever he is - not on the Price Checker page he has already left. This
  // listener lives in the Layout, which is mounted for every page.
  //
  // The backend ALSO raises an OS notification for the same event, which is
  // what reaches him when TIQR is behind another window. This one is for when
  // he is looking at the app.
  useEffect(() => {
    // 2.117.0: the scanner runs only in TIQR on a computer.
    if (IS_WEB) return;
    let dispose: (() => void) | undefined;
    let disposed = false;
    listen<ScanRunFinishedPayload>("price-scanner-run-finished", (event) => {
      const p = event.payload;
      // A run he stopped himself needs no announcement.
      if (p.stopped) return;
      toast.success(
        `Price scan finished - ${p.listingCount} listing${p.listingCount === 1 ? "" : "s"} read (${p.reason}).`,
      );
    }).then((fn) => {
      if (disposed) fn();
      else dispose = fn;
    });
    return () => {
      disposed = true;
      dispose?.();
    };
  }, [toast]);
  const { user, logout } = useAuth();
  const location = useLocation();
  // 2.112.0: live sync between computers (lib/liveSync.ts). Started here,
  // for the whole app, once Firebase says who is signed in - the records go
  // under that account's own space in Firestore.
  const [live, setLive] = useState<LiveSyncView>(liveSyncView());
  // Asked once per database: records leave this computer only when he says so.
  const [liveOffer, setLiveOffer] = useState(false);
  // Paused because the database was just replaced from a copy - said once.
  const [livePaused, setLivePaused] = useState(false);
  // 2.116.0: the note the last run left when it stopped unexpectedly - shown
  // once (src-tauri/src/diag.rs keeps it for the diagnostic report).
  const [crashNote, setCrashNote] = useState<string | null>(null);
  useEffect(() => {
    api.takeCrashReport().then(setCrashNote).catch(quietly("Layout: last crash note"));
  }, []);
  const [liveOfferBusy, setLiveOfferBusy] = useState(false);
  // Decided at launch (see the Drive tick): Drive is only the backup copy,
  // because every computer seen lately syncs live.
  const driveBackupOnly = useRef(false);
  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const off = onLiveSync(setLive);
    // 2.117.0: in a browser, TIQR on the server is the computer - its own
    // window there runs live sync and the mail sharing, never a browser tab.
    // 2.118.0: TIQR on a phone is TIQR itself, and live sync is how its data
    // gets there.
    const stop = IS_WEB && !IS_PHONE ? () => undefined : startLiveSync(uid);
    // 2.115.0: beside it, in the same Firestore space - while both computers
    // run, one reads Gmail and sends the other the mail.
    const stopShare = IS_WEB ? () => undefined : startMailShare(uid);
    api
      .liveSyncStatus()
      .then((s) => {
        // 2.118.0: a phone has no data but what live sync brings, so there
        // it is simply on - nothing to offer or decide.
        if (IS_PHONE) {
          if (!s.enabled) setLiveSyncEnabled(uid, true).catch(quietly("Layout: live sync on for this phone"));
          return;
        }
        setLiveOffer(!s.decided);
        setLivePaused(s.pausedAfterRestore);
      })
      .catch(quietly("Layout: live sync status"));
    return () => {
      off();
      stop();
      stopShare();
    };
  }, [user?.email]);
  const [profileOpen, setProfileOpen] = useState(false);
  const [folded, setFolded] = useState(railFolded);
  const fold = (on: boolean) => {
    setFolded(on);
    setProfileOpen(false);
    try {
      localStorage.setItem(RAIL_KEY, on ? "icons" : "full");
    } catch {
      // A window that keeps nothing: it opens unfolded next time.
    }
  };
  const profileRef = useRef<HTMLDivElement>(null);
  // 2.13.1 checked and told; 2.14.0 acts - marko asked for the hand-off
  // between his Mac and his Windows PC to stop needing a click. This holds
  // the one sentence the backend could NOT decide by itself (see
  // cloud_sync.rs's `decide_auto`); everything it could decide happens
  // without ever reaching this banner.
  const [syncNotice, setSyncNotice] = useState<string | null>(null);
  // 2.48.0: what automatic sync did last, and whether it FAILED. Until now
  // the tick swallowed every error (`catch {}`), so a machine whose upload was
  // being refused looked exactly like a machine with nothing to send - marko:
  // "AUTOSYNC NEFUNGUJE". It could not have told him, on either machine.
  const [syncFailure, setSyncFailure] = useState<string | null>(null);
  // 2.49.2: true when Drive refused for the ONE reason no retry can ever fix -
  // the signed-in Google account never granted Drive. marko: "doteraz to
  // fungovalo, urob to tak aby to fungovalo aj teraz bez zmien". A permission
  // that was never granted cannot be conjured from this side; what CAN be
  // removed is the hunt for it, so the banner carries the sign-in itself.
  const [needsGoogleConsent, setNeedsGoogleConsent] = useState(false);
  const [reconsenting, setReconsenting] = useState(false);
  // The banner re-runs the SAME tick the timer does, rather than a second
  // copy of the logic that could drift from it.
  const tickRef = useRef<null | (() => Promise<void>)>(null);
  // Guards against a tick starting while the previous one is still
  // uploading - a slow upload on a slow connection must not stack.
  const autoSyncBusy = useRef(false);
  // 2.48.1: the `atStartup` flag is GONE, and that is the fix.
  //
  // It used to be true for exactly one tick, at mount, and only that tick was
  // allowed to pull or merge. Two things went wrong with that. At mount the
  // Google token is usually not ready, so the one privileged tick returned
  // `off` and the chance was spent having never had one. And every later tick
  // was unprivileged, so two machines holding different data raised a banner
  // every five minutes and never combined - marko: "stale sa nespajaju tie
  // info ... a stale to nieje automaticke".
  //
  // Now every tick may pull or merge. The only thing that ever defers it is
  // `busyEditing()` below, which is the real question anyway: not "how long
  // has the app been open" but "would a reload throw away something he is
  // typing right now".
  // 2.17.0: what the app is doing with marko's data right now, in words. It
  // exists because a whole database crossing the internet takes real seconds
  // and, until this release, they were seconds of nothing - see SyncActivity
  // at the bottom of this file. `blocking` separates "carry on working, this
  // is happening quietly" from "this ends in a restart, there is nothing
  // useful to click".
  const [syncActivity, setSyncActivity] = useState<{ label: string; blocking: boolean } | null>(null);
  // 2.68.0: automatic Pull and Merge now ASK. They used to run off the timer
  // with no question put to marko, and on 1.10.2026 that cost him three
  // orders, six tickets and two sales: the backend believed this machine had
  // nothing unsent (`cloud_sync_local_dirty` was false while a day of work sat
  // unsynced), chose Pull, and replaced the whole file with an older copy from
  // Drive. Four restore points named "Before Sync Down" say it had happened
  // before.
  //
  // Push stays automatic - it only ever SENDS, and its own overwrite guard
  // already asks before it can flatten the other machine. Pull replaces this
  // database wholesale; Merge deletes here whatever was deleted there. Those
  // two are the only paths in the app that could destroy data without a
  // confirmation, and now they do not.
  //
  // The work itself is unchanged - it is parked in `pendingRunRef` exactly as
  // it was written, and runs verbatim once marko says yes.
  const [pendingSync, setPendingSync] = useState<{ action: "pull" | "merge"; reason: string } | null>(null);
  const [pendingSyncBusy, setPendingSyncBusy] = useState(false);
  const pendingRunRef = useRef<null | (() => Promise<void>)>(null);
  // Mirrors `pendingSync` for the tick, which reads from a closure where state
  // would be stale. Also stops a second dialog stacking on the first.
  const pendingSyncRef = useRef(false);
  // Set once he answers No. The question is then not re-asked every five
  // minutes - the banner below carries it instead, and Settings -> Data does
  // it on his schedule.
  const syncDeclinedRef = useRef(false);
  // 2.4.4: one-click light/dark toggle above the profile widget - replaces
  // Settings -> Appearance's old 3-way Light/System/Dark picker (marko's own
  // request). Reuses the exact same lib/theme.ts useTheme() hook that picker
  // used to call - only the UI moved, not the underlying preference
  // mechanism. `isDark` resolves "system" mode to whatever it's currently
  // actually rendering (same OS media query theme.ts's own applyMode already
  // checks) so the toggle's icon/label always matches reality, and clicking
  // it always sets an explicit light/dark mode - "system" isn't a state this
  // control ever sets, only one it can start from.
  const [themeMode, setThemeMode] = useTheme();
  const isDark = themeMode === "dark" || (themeMode === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  // 2.0.44: click-outside-to-close for the profile dropdown - it's a small
  // anchored menu, not a full-screen Modal (which already has its own
  // backdrop for this), so it needs its own listener.
  useEffect(() => {
    if (!profileOpen) return;
    const onClick = (e: MouseEvent) => {
      if (profileRef.current && !profileRef.current.contains(e.target as Node)) setProfileOpen(false);
    };
    document.addEventListener("mousedown", onClick);
    return () => document.removeEventListener("mousedown", onClick);
  }, [profileOpen]);

  // 2.55.0: sheet reminders. Deliberately its OWN effect with its own timer,
  // touching nothing the sync tick does - it reads one table and shows a
  // notification. It lives here rather than on the Sheets page because a
  // reminder that only fires while you happen to be looking at the sheet is
  // not a reminder.
  //
  // It is not a scheduler: with the app closed nothing fires, and whatever
  // came due meanwhile arrives on the first tick after the next start. The
  // Reminders panel says so in as many words.
  useEffect(() => {
    let alive = true;
    const tick = () => {
      api
        .checkSheetAlerts()
        .then((due) => {
          if (!alive) return;
          // The desktop notification is sent by the backend; this is the same
          // thing said inside the app, for when notifications are turned off
          // at the OS level.
          due.forEach((a) => {
            const where = a.note.trim() || a.sheetName;
            toast.info(where ? `${a.title} — ${where}` : a.title);
          });
        })
        .catch(() => undefined);
    };
    tick();
    const id = window.setInterval(tick, 60_000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [toast]);

  useEffect(() => {
    // Quiet, one-time check on launch. Never blocks the UI and never
    // surfaces an error - if it's offline or GitHub is unreachable, the
    // app just carries on as a fully offline tool. Nothing downloads until
    // the user explicitly approves it from Settings.
    // 2.11.0: the same one-shot check as before, plus a slow repeat for the
    // rare session that stays open for days. UPDATE_CHECK_INTERVAL_MS is 6
    // hours - marko asked explicitly for no aggressive polling, and a desktop
    // app that gets opened and closed the same day will still only ever check
    // once. Failures stay silent here (offline is normal for this app); the
    // only place a check failure is ever surfaced is Settings, where the user
    // asked for it.
    // 2.117.0: TIQR on the server is updated there; its screens come with it.
    if (IS_WEB) return;
    const runCheck = () => {
      checkForUpdate()
        .then((update) => {
          if (update) toast.info(`TIQR Manager ${update.version} is available - open Settings to install it.`);
        })
        .catch(quietly("Layout: check for an update"));
    };
    runCheck();
    const interval = setInterval(runCheck, UPDATE_CHECK_INTERVAL_MS);
    return () => clearInterval(interval);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2.14.0: automatic two-machine sync. `cloud_sync_auto` DECIDES and does
  // nothing - the acting is done here by calling the very same push/pull the
  // Settings buttons call, so nothing destructive gained a second code path.
  //
  // Two deliberate asymmetries:
  //
  // * Uploading is invisible and can happen any time; it only ever adds a
  //   version to Drive and is refused outright by the backend's lost-update
  //   guard if the other machine got there first. Never `force`.
  // * Downloading REPLACES this database and therefore restarts the app, so
  //   it is only ever done automatically at launch. Mid-session it becomes
  //   the banner instead - restarting the app under marko while he is typing
  //   into a form would be a bug, not a feature. 2.16.0's merge follows the
  //   same rule for the same reason: it only adds rows, but they still land
  //   underneath whatever is already on screen, so it reloads the page.
  useEffect(() => {
    // 2.117.0: TIQR's window on the server keeps its own Drive copy.
    if (IS_WEB) return;
    let cancelled = false;
    // Is marko in the middle of something a reload would destroy? A merge only
    // ADDS rows, so the database is never the risk - the page reload that
    // follows it is. An open modal or a field he has typed into is the whole
    // list of things worth waiting for.
    const busyEditing = () => {
      if (document.querySelector(".fixed.inset-0.z-50")) return true;
      const el = document.activeElement as HTMLElement | null;
      if (!el) return false;
      const tag = el.tagName;
      // 2.59.0: it used to be enough for a <textarea> or <select> to merely
      // HAVE focus. The 2.58.0 notes editor is built out of textareas, so from
      // then on the cursor sitting in an empty note line deferred every
      // automatic pull and merge for as long as marko had a note open - which
      // looks exactly like sync being dead. The question was always whether
      // there is unsaved TYPING to protect, so ask that of all three.
      if (tag === "TEXTAREA") return (el as HTMLTextAreaElement).value.trim().length > 0;
      if (tag === "INPUT") return (el as HTMLInputElement).value.trim().length > 0;
      if (tag === "SELECT") return false;
      return el.isContentEditable;
    };
    const tick = async () => {
      if (autoSyncBusy.current || pendingSyncRef.current) return;
      autoSyncBusy.current = true;
      try {
        const plan = await api.cloudSyncAuto();
        if (cancelled) return;
        // 2.112.0: with live sync on here AND on every other computer, all
        // their changes already arrived record by record. Combining the Drive
        // copy would ask a question with nothing behind it (and a reload),
        // so Drive is left as the backup it now is. Any computer still
        // without live sync keeps the old way, unchanged.
        if (plan.action !== "off" && plan.action !== "offline") {
          const uid = auth.currentUser?.uid;
          const liveReady = uid ? await waitForLiveSync(20_000) : false;
          driveBackupOnly.current = liveReady && uid ? await driveIsBackupOnly(uid) : false;
          if (cancelled) return;
          if (driveBackupOnly.current && (plan.action === "pull" || plan.action === "merge")) {
            // 2.113.0: and a copy this computer has not saved there yet - its
            // last close did not get to finish, say - is saved now instead of
            // only at the next close. This computer's copy is as complete as
            // any, so it replaces the backup, as on close.
            if (plan.localDirty) {
              setSyncActivity({ label: "Saving the backup to Google Drive", blocking: false });
              await api.cloudSyncPush(true);
            }
            recordAutoSync({
              at: Date.now(),
              action: plan.localDirty ? "push" : "idle",
              reason: plan.localDirty
                ? "Backup saved to Google Drive - live sync keeps both computers level."
                : "Live sync keeps both computers level - Google Drive is the backup copy.",
              error: null,
            });
            setSyncFailure(null);
            return;
          }
        }
        if (plan.action === "push") {
          setSyncActivity({ label: "Saving your changes to Google Drive", blocking: false });
          await api.cloudSyncPush();
        } else if (plan.action === "off" || plan.action === "offline") {
          // Both are normal states for a local-first app: recorded so the
          // history in Settings shows the timer IS alive, but never shown.
          recordAutoSync({ at: Date.now(), action: plan.action, reason: plan.reason, error: null });
          setSyncFailure(null);
          return;
        } else if (plan.action === "pull" && !busyEditing() && !syncDeclinedRef.current) {
          // 2.68.0: parked for the dialog instead of run. The body below is
          // the 2.14.0 code, unchanged, one `async () =>` deeper.
          pendingRunRef.current = async () => {
            setSyncActivity({ label: "Getting newer data from your other computer", blocking: false });
            const safetyPath = await api.cloudSyncPull();
            toast.success(`Synced down from your other computer. Your previous data was saved to ${safetyPath}. Restarting...`);
            setTimeout(() => relaunch(), 900);
          };
          pendingSyncRef.current = true;
          setPendingSync({ action: "pull", reason: plan.reason });
        } else if (plan.action === "merge" && !busyEditing() && !syncDeclinedRef.current) {
          // 2.16.0 ran this on the timer, reasoning that "nothing is replaced
          // and nothing is deleted, so there is no question left to put to
          // marko". The second half of that sentence was never true: the
          // tombstone pass below removes rows here that were deleted on the
          // other machine, and `totalDeleted` right underneath counts them.
          // 2.68.0 asks.
          //
          // The reload at the end is still a plain one, not `relaunch()`: the
          // database file is added to, not swapped, so the running process is
          // fine - only the screen is stale, because rows arrived underneath
          // everything already on it.
          pendingRunRef.current = async () => {
            setSyncActivity({ label: "Combining what's on both computers", blocking: false });
            const merged = await api.cloudMergePull();
            const parts = [`Added ${merged.totalInserted} record${merged.totalInserted === 1 ? "" : "s"} from your other computer.`];
            if (merged.totalDeleted > 0) {
              parts.push(`${merged.totalDeleted} removed here because you deleted them there.`);
            }
            if (merged.totalRenumbered > 0) {
              parts.push(`${merged.totalRenumbered} got a new code (both computers had used the same one).`);
            }
            if (merged.totalSkipped > 0) {
              parts.push(`${merged.totalSkipped} couldn't be added - see Settings → Data.`);
            }
            if (merged.totalIdentityClashes > 0) {
              parts.push(`${merged.totalIdentityClashes} couldn't be told apart from yours - see Settings → Data.`);
            }
            toast.success(parts.join(" "));
            setTimeout(() => window.location.reload(), 1200);
          };
          pendingSyncRef.current = true;
          setPendingSync({ action: "merge", reason: plan.reason });
        } else if (plan.action === "pull" || plan.action === "merge") {
          // 2.48.1: reached when marko is mid-edit. 2.68.0: also reached once
          // he has answered No this session. Either way the work is real and
          // waiting, and the banner is there so it is not a silent stall.
          setSyncNotice(
            syncDeclinedRef.current
              ? `${plan.reason} You chose not to do this automatically - run it from Settings → Data when you want it.`
              : `${plan.reason} It will finish once you're done editing.`,
          );
        }
        // Whatever happened, it happened - including "nothing to do", which is
        // the answer marko most needs to be able to see when he believes sync
        // is dead.
        // 2.68.0: "asked" when the plan was parked for the dialog rather than
        // carried out. `plan.action` here would claim a pull that has not
        // happened - and a sync history that overstates what sync did is the
        // exact thing this release exists to stop.
        recordAutoSync({
          at: Date.now(),
          action: pendingSyncRef.current ? "asked" : plan.action,
          reason: plan.reason,
          error: null,
        });
        setSyncFailure(null);
      } catch (e) {
        // 2.48.0: no longer silent. `Off` and `Offline` are decided by the
        // backend and arrive as a plan, not as a throw - so anything landing
        // HERE is a real failure: a refused upload, a poisoned lock, a broken
        // token refresh. Those used to vanish, which is the whole reason
        // automatic sync could be dead for days without saying so.
        const message = errMsg(e);
        recordAutoSync({ at: Date.now(), action: "error", reason: message, error: message });
        setSyncFailure(message);
        // The backend already classifies this (cloud_sync::forbidden_hint);
        // matching its own words keeps the two from drifting apart.
        setNeedsGoogleConsent(/does not include permission for Drive/i.test(message));
      } finally {
        autoSyncBusy.current = false;
        // Left standing on purpose when a restart or reload is already
        // scheduled above: clearing it would flash the app back to normal for
        // a second and make the restart look like a crash.
        setSyncActivity((current) => (current?.blocking ? current : null));
      }
    };
    // Once at launch, then quietly every five minutes.
    //
    // 2.50.1 REMOVES 2.48.1's focus/visibilitychange triggers. They were added
    // to make the hand-off between his two machines feel immediate, and they
    // did - but marko: "vzdy ked kliknem na tiqr tak sa spusti sync, ked
    // vyjdem na par sekund a vratim sa tak tiez". Alt-tabbing is not an event
    // worth moving a database for, and every one of those syncs announced
    // itself in the header. The five-minute timer already covers the same
    // hand-off within a few minutes, without turning every click on the
    // window into activity.
    // 2.59.0: NO timer any more. marko: "automaticky su len ked zapinas a
    // vypinas apku v pozadi". Once here at launch, once on the way out (below),
    // and any number of times by hand from Settings. Every write already marks
    // the database dirty (db::LOCAL_DIRTY + the persisted DIRTY_KEY), so
    // "there is something to send" is known at all times and a hand-pressed
    // sync is always correct - the timer was never what made that true.
    tickRef.current = tick;
    void tick();
    return () => {
      cancelled = true;
      tickRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2.59.0: the other half of "automaticky len ked zapinas a vypinas apku" -
  // send what is unsent on the way out, so walking to the other machine always
  // finds the latest work there.
  //
  // Only ever a PUSH. Pulling or merging while closing would mean replacing the
  // database under an app that is halfway shut down, and there is nobody
  // watching to be told about it.
  useEffect(() => {
    // 2.117.0: closing a browser tab closes nothing on the server.
    if (IS_WEB) return;
    let unlisten: (() => void) | null = null;
    let closing = false;
    void (async () => {
      try {
        const win = getCurrentWindow();
        unlisten = await win.onCloseRequested(async (event) => {
          if (closing) return;
          // preventDefault FIRST, and synchronously. Once a close-requested
          // listener exists, the window is no longer closed for us - the
          // listener closes it after the handler resolves. Deciding to let it
          // through AFTER an await would hand that job back on a path this
          // code no longer controls, so this takes the job on every path and
          // always closes explicitly below.
          event.preventDefault();
          closing = true;
          try {
            const plan = await api.cloudSyncAuto().catch(() => null);
            // 2.112.0: Drive is only the backup while every computer syncs
            // live - this one's copy is as complete as any, so it replaces
            // the backup even when the other computer sent one later.
            const backup = driveBackupOnly.current && !!plan?.localDirty && plan.action !== "off" && plan.action !== "offline";
            if (backup) {
              setSyncActivity({ label: "Saving the backup before closing", blocking: false });
              await Promise.race([
                api.cloudSyncPush(true).catch(() => undefined),
                new Promise((r) => setTimeout(r, CLOSE_SYNC_TIMEOUT_MS)),
              ]);
            } else if (plan?.action === "push") {
              setSyncActivity({ label: "Saving your changes before closing", blocking: false });
              // Whichever finishes first. The timeout is not a fallback for a
              // broken upload - it is the promise that the window closes.
              await Promise.race([
                api.cloudSyncPush().catch(() => undefined),
                new Promise((r) => setTimeout(r, CLOSE_SYNC_TIMEOUT_MS)),
              ]);
            }
          } catch {
            // Closing must never depend on any of it having worked. What was
            // not sent is still marked dirty and goes on the next launch.
          }
          // 2.115.0: if this computer reads Gmail for the other one, it hands
          // that back first - or, past the timeout, the other computer takes
          // it over by itself a few minutes later.
          await Promise.race([closeMailShare().catch(() => undefined), new Promise((r) => setTimeout(r, 2_500))]);
          void win.destroy();
        });
      } catch {
        // No window handle (or an older runtime): closing simply stays instant,
        // and the next launch sends what is unsent. Never worth blocking on.
      }
    })();
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  // 2.0.76: periodic check for the outbound-notification feature (desktop/
  // ntfy - Settings -> Notifications) - see commands/notifications.rs's
  // module doc comment. Fires once shortly after mount,
  // not just after the first full interval, so a category that's already
  // due isn't left waiting up to 30 minutes to be noticed - then every 30
  // minutes after that for as long as the app stays open. Silent on both
  // success and failure, the same "never blocks, never surfaces an error"
  // shape as checkForUpdate right above - every channel is independently
  // optional, and any of them being off, misconfigured, or unreachable must
  // never interrupt the app with an error toast (the "Send test" buttons in
  // Settings are where a real failure IS shown, on purpose).
  useEffect(() => {
    // 2.117.0: TIQR's window on the server sends them, once.
    if (IS_WEB) return;
    const check = () => {
      api.checkAndSendNotifications().catch(quietly("Layout: checkAndSendNotifications"));
    };
    check();
    const interval = setInterval(check, 30 * 60 * 1000);
    return () => clearInterval(interval);
  }, []);

  // 2.100.0: Mail Intelligence sync, on the same "while the app is open"
  // footing as the notification check above - this app has no background
  // service, so nothing syncs when it is closed (KNOWN_BUGS.md, "Documented
  // limitations"). Same silent shape too: mail is an optional integration
  // and its being off, paused or unreachable must never interrupt the app.
  //
  // 2.110.0: marko: "chcem aby to citalo spravy od najmladsiej po najstarsiu
  // po tych castiach a samo, nie ze ja vzdy sync musim davat".
  //
  // 2.114.3: the reader itself runs in the backend now, on a thread of its
  // own (commands/mail_sync.rs, start_reader) - this window's timers are
  // slowed down by the webview whenever it is minimised or behind other
  // windows, and the reading used to go with them (marko: 100,000 messages
  // on the Mac, 16,000 on Windows). This only starts it, passes the Sync
  // button on (lib/mailSync.ts) and announces every run, which the Mail
  // screen refreshes from as before. The interval, the "0 = only when I
  // press Sync" rule and Google's pauses are all decided there.
  useEffect(() => {
    let stopped = false;
    let unlisten: (() => void) | undefined;
    listen<MailSyncResult>("mail-sync", (e) => publishMailSync(e.payload))
      .then((un) => {
        if (stopped) un();
        else unlisten = un;
      })
      .catch(quietly("Layout: listen for mail sync"));
    // 2.117.0: a browser hears each run and can ask for one (Sync); starting
    // and holding the reader stay with TIQR's window on the server - a tab
    // being closed must not pause it.
    if (!IS_WEB) api.startMailReader().catch(quietly("Layout: startMailReader"));
    const off = onMailSyncRequested(() => {
      api.wakeMailReader().catch(quietly("Layout: wakeMailReader"));
    });
    return () => {
      stopped = true;
      off();
      unlisten?.();
      if (!IS_WEB) api.holdMailReader().catch(quietly("Layout: holdMailReader"));
    };
  }, []);

  return (
    <div className="flex h-full w-full overflow-hidden bg-slate-50 dark:bg-transparent">
      {/* 2.0.30: w-56 (224px) -> w-48 (192px) - marko asked to make the
          sidebar narrower to give wide tables (Pulls) more room; nav labels
          and the logo lockup still have comfortable margin at this width.
          2.6.0: width deliberately UNCHANGED - the redesign buys its extra
          breathing room from tighter internal padding and a smaller nav type
          size, not by taking width back off the tables. */}
      {/* 2.115.0: 176px, or 56px folded to its icons (marko: "kus stiahnut
          nech je mensia"). */}
      {/* 2.117.0: on a phone the rail gives way to the tab bar at the
          bottom (PhoneNav below). */}
      <aside
        className={`hidden md:flex ${folded ? "w-14" : "w-44"} shrink-0 flex-col border-r border-line bg-surface-sunken transition-[width] duration-150`}
      >
        {/* Brand lockup. The hairline under it is what separates the app's
            identity from its navigation - the same "one quiet rule per
            section boundary" the sidebar uses throughout, rather than
            boxes or background changes. */}
        <div
          className={`flex items-center gap-2.5 border-b border-slate-100 py-3 dark:border-slate-800/80 ${
            folded ? "justify-center px-2" : "px-3"
          }`}
        >
          <img src={logo} alt="TIQR Manager" className="h-7 w-7 shrink-0 rounded-lg shadow-card ring-1 ring-slate-900/5 dark:ring-white/10" />
          {!folded && (
            <div className="min-w-0">
              <p className="truncate text-[13px] font-semibold leading-tight tracking-tight text-slate-900 dark:text-slate-50">
                TIQR Manager
              </p>
              <p className="truncate text-[11px] leading-tight text-slate-500 dark:text-slate-400">Reseller toolkit</p>
            </div>
          )}
        </div>

        {/* 2.25.0: `data-tour` anchors only - see components/Tour.tsx. */}
        <nav data-tour="nav" className="flex-1 space-y-0.5 overflow-y-auto px-2 py-3">
          {NAV_GROUPS.map((group, g) => (
            <div key={g} className={g > 0 ? "mt-2 space-y-0.5 border-t border-slate-200/70 pt-2 dark:border-slate-800/80" : "space-y-0.5"}>
              {group.map((item) => (
                <NavLink
                  key={item.to}
                  data-tour={`nav:${item.to}`}
                  to={item.to}
                  end={item.end}
                  title={folded ? item.label : undefined}
                  className={(s) => `${navLinkClass(s)}${folded ? " justify-center !px-0" : ""}`}
                >
                  {({ isActive }) => (
                    <>
                      {isActive && <span className={NAV_ACTIVE_BAR} aria-hidden="true" />}
                      <item.icon className="h-[17px] w-[17px] shrink-0" />
                      <span className={folded ? "sr-only" : "truncate"}>{item.label}</span>
                    </>
                  )}
                </NavLink>
              ))}
            </div>
          ))}
        </nav>

        {/* 2.112.0: live sync in a few words. Green when live, amber when it
            needs something - the detail is one click away in Settings. */}
        {live.phase !== "off" && (
          <div className="border-t border-slate-100 px-2 py-1.5 dark:border-slate-800/80">
            <Link
              to="/settings/data"
              title={folded ? phaseLabel(live.phase, live.outbox) : live.detail ?? "Live sync between your computers"}
              className={`${NAV_BASE} w-full ${NAV_IDLE}${folded ? " justify-center !px-0" : ""}`}
            >
              <span className="flex h-[17px] w-[17px] shrink-0 items-center justify-center">
                <span className={`h-2 w-2 rounded-full ${LIVE_DOT[phaseTone(live.phase)]}`} />
              </span>
              <span className={folded ? "sr-only" : "flex-1 truncate text-left"}>{phaseLabel(live.phase, live.outbox)}</span>
            </Link>
          </div>
        )}

        {/* 2.4.4: one-click light/dark toggle - see the isDark/setThemeMode
            comment above. Sits in its own bordered row directly above the
            profile widget, exactly where marko asked for it. 2.6.0: same
            single-click behaviour and the same useTheme() call, restyled -
            the icon now sits in its own small chip so the row reads as a
            control rather than as one more nav item. */}
        <div className="space-y-0.5 border-t border-slate-100 px-2 py-2 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => setThemeMode(isDark ? "light" : "dark")}
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
            className={`${NAV_BASE} w-full ${NAV_IDLE}${folded ? " justify-center !px-0" : ""}`}
          >
            <span className="flex h-[17px] w-[17px] shrink-0 items-center justify-center">
              {isDark ? <IconMoon className="h-4 w-4" /> : <IconSun className="h-4 w-4" />}
            </span>
            <span className={folded ? "sr-only" : "flex-1 truncate text-left"}>{isDark ? "Dark mode" : "Light mode"}</span>
          </button>
          {/* 2.115.0: fold the rail to its icons, and back. */}
          <button
            type="button"
            onClick={() => fold(!folded)}
            title={folded ? "Show the menu's names" : "Fold the menu to its icons - more room for the page"}
            aria-label={folded ? "Unfold the menu" : "Fold the menu"}
            className={`${NAV_BASE} w-full ${NAV_IDLE}${folded ? " justify-center !px-0" : ""}`}
          >
            <span className="flex h-[17px] w-[17px] shrink-0 items-center justify-center">
              {folded ? <IconChevronRight className="h-4 w-4" /> : <IconChevronLeft className="h-4 w-4" />}
            </span>
            {!folded && <span className="flex-1 truncate text-left">Fold the menu</span>}
          </button>
        </div>

        {/* 2.0.44: profile widget - marko's own screenshot pointed at this
            exact spot (previously just the tagline below on its own). The
            dropdown opens UPWARD (bottom-full) since this sits at the very
            bottom of the sidebar - opening down would run off the window. */}
        <div ref={profileRef} className="relative border-t border-slate-100 p-2 dark:border-slate-800/80">
          {profileOpen && (
            // 2.0.74: same "pop-in" entrance as Modal/ConfirmDialog
            // (index.css) - `origin-bottom` so it visibly grows up out of
            // the button it's anchored to (this menu opens upward) instead
            // of scaling from its own center, which would look like it's
            // growing out of thin air above the button.
            <div
              className={`absolute bottom-full mb-1.5 origin-bottom animate-[pop-in_.16s_ease-out] overflow-hidden rounded-xl border border-slate-200 bg-surface p-1 shadow-overlay dark:border-slate-700 dark:bg-slate-800 ${
                folded ? "left-2 z-20 w-44" : "inset-x-2"
              }`}
            >
              <Link
                to="/settings"
                onClick={() => setProfileOpen(false)}
                className="flex items-center gap-2 rounded-lg px-2.5 py-2 text-xs font-medium text-slate-600 transition hover:bg-slate-100 hover:text-slate-900 dark:text-slate-300 dark:hover:bg-slate-700/70 dark:hover:text-slate-50"
              >
                <IconSettings className="h-3.5 w-3.5" /> Settings
              </Link>
              <button
                type="button"
                onClick={async () => {
                  setProfileOpen(false);
                  try {
                    await logout();
                  } catch {
                    toast.error("Couldn't log out - try again.");
                  }
                }}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-2 text-left text-xs font-medium text-red-600 transition hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-500/10"
              >
                <IconLogOut className="h-3.5 w-3.5" /> Log out
              </button>
            </div>
          )}
          <button
            type="button"
            onClick={() => setProfileOpen((o) => !o)}
            aria-expanded={profileOpen}
            title={folded ? user?.email ?? user?.name ?? "Account" : undefined}
            className={`flex w-full items-center gap-2.5 rounded-lg py-2 text-left transition focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 ${
              folded ? "justify-center px-0" : "px-2"
            } ${
              profileOpen
                ? "bg-slate-100 dark:bg-slate-800/70"
                : "hover:bg-slate-100 dark:hover:bg-slate-800/70"
            }`}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-brand-600 text-[11px] font-semibold text-white shadow-card">
              {initialsFor(user?.name ?? "?")}
            </span>
            {!folded && (
              <>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-slate-800 dark:text-slate-200">
                    {user?.name ?? "Account"}
                  </span>
                  <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">{user?.email ?? ""}</span>
                </span>
                <IconChevronUp
                  className={`h-3.5 w-3.5 shrink-0 text-slate-400 transition-transform ${profileOpen ? "" : "rotate-180"}`}
                />
              </>
            )}
          </button>
        </div>
      </aside>
      <main className="min-w-0 flex-1 overflow-y-auto">
        {/* 2.0.31: this div used to cap out at max-w-[1400px] and center
            itself (mx-auto) - invisible on a normal-size window, but on a
            maximized/wide window it left real, visible empty space on both
            sides of the page content instead of filling it (marko's report,
            comparing a maximized vs. a smaller window side by side). Content
            now always fills the actual available width - no more max-w cap.
            Pages with their own grids (Dashboard's stat cards, Pulls'
            table) just get proportionally more breathing room on a wide
            monitor, nothing breaks by growing.
            2.6.0: still no max-width cap (that decision stands) - only the
            gutter changed, 24px -> 28px horizontal / 20px vertical, which is
            the app's page inset every screen now shares. */}
        {liveOffer && live.phase === "off" && (
          // 2.112.0: asked once. Records only leave this computer when he
          // says so - and both computers have to say it.
          <div className="flex flex-wrap items-center gap-2 border-b border-brand-200 bg-brand-50 px-4 py-2 text-xs md:px-7 text-brand-900 dark:border-brand-500/25 dark:bg-brand-500/10 dark:text-brand-200">
            <span>
              <strong className="font-semibold">Live sync between your computers.</strong> Every change shows up on your
              other computer within seconds, through your TIQR account. Turn it on on both computers.
            </span>
            <button
              type="button"
              disabled={liveOfferBusy}
              onClick={async () => {
                const uid = auth.currentUser?.uid;
                if (!uid) return;
                setLiveOfferBusy(true);
                try {
                  await setLiveSyncEnabled(uid, true);
                  setLiveOffer(false);
                  toast.success("Live sync is on. Turn it on on your other computer too.");
                } catch (e) {
                  toast.error(errMsg(e));
                } finally {
                  setLiveOfferBusy(false);
                }
              }}
              className="rounded-md bg-brand-600 px-2 py-1 font-semibold text-white transition hover:bg-brand-500 disabled:opacity-60"
            >
              {liveOfferBusy ? "Turning on…" : "Turn on"}
            </button>
            <button
              type="button"
              disabled={liveOfferBusy}
              onClick={async () => {
                const uid = auth.currentUser?.uid;
                setLiveOffer(false);
                if (uid) await setLiveSyncEnabled(uid, false).catch(() => undefined);
              }}
              className="ml-auto text-brand-800/70 hover:text-brand-950 dark:text-brand-300/70 dark:hover:text-brand-100"
            >
              Not now
            </button>
          </div>
        )}
        {crashNote && (
          <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs md:px-7 text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300">
            <IconAlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span className="min-w-0 flex-1">
              <strong className="font-semibold">TIQR closed unexpectedly last time.</strong> What was saved before it is
              safe. The details are in Settings - Support - Diagnostic report, ready to send.
            </span>
            <Link
              to="/settings/support"
              onClick={() => setCrashNote(null)}
              className="rounded-md bg-amber-600 px-2 py-1 font-semibold text-white transition hover:bg-amber-500"
            >
              Open
            </Link>
            <button
              type="button"
              onClick={() => setCrashNote(null)}
              className="rounded-md px-2 py-1 font-semibold transition hover:bg-amber-100 dark:hover:bg-amber-500/20"
            >
              Dismiss
            </button>
          </div>
        )}
        {livePaused && live.phase === "off" && (
          <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs md:px-7 text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300">
            <IconAlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              <strong className="font-semibold">Live sync is paused on this computer</strong> - its data was just
              replaced from a saved copy. Turning it on again brings in what changed on the other computer since.
            </span>
            <button
              type="button"
              onClick={async () => {
                const uid = auth.currentUser?.uid;
                if (!uid) return;
                try {
                  await setLiveSyncEnabled(uid, true);
                  setLivePaused(false);
                } catch (e) {
                  toast.error(errMsg(e));
                }
              }}
              className="rounded-md bg-amber-600 px-2 py-1 font-semibold text-white transition hover:bg-amber-500"
            >
              Turn on again
            </button>
            <button
              type="button"
              onClick={() => setLivePaused(false)}
              className="ml-auto text-amber-700/70 hover:text-amber-900 dark:text-amber-400/70 dark:hover:text-amber-200"
            >
              Dismiss
            </button>
          </div>
        )}
        {syncFailure && (
          <div className="flex flex-wrap items-center gap-2 border-b border-red-200 bg-red-50 px-4 py-2 text-xs md:px-7 text-red-800 dark:border-red-500/25 dark:bg-red-500/10 dark:text-red-300">
            <IconAlertTriangle className="h-3.5 w-3.5 shrink-0" />
            <span>
              <strong className="font-semibold">Automatic sync failed.</strong> {syncFailure}
            </span>
            {needsGoogleConsent ? (
              // 2.49.2: the fix for THIS failure is one Google consent, and
              // nothing else will do - a permission that was never granted
              // cannot be produced from this side. So the button is here
              // rather than three screens away, and the sync it was blocking
              // runs the moment it succeeds.
              <button
                type="button"
                disabled={reconsenting}
                onClick={async () => {
                  setReconsenting(true);
                  try {
                    await api.startGoogleSignIn();
                    setSyncFailure(null);
                    setNeedsGoogleConsent(false);
                    toast.success("Google access renewed - syncing now.");
                    void tickRef.current?.();
                  } catch (e) {
                    toast.error(errMsg(e));
                  } finally {
                    setReconsenting(false);
                  }
                }}
                className="rounded-md bg-red-600 px-2 py-1 font-semibold text-white transition hover:bg-red-500 disabled:opacity-60"
              >
                {reconsenting ? "Waiting for Google…" : "Allow Google Drive access"}
              </button>
            ) : (
              <Link to="/settings/data" className="font-semibold underline underline-offset-2">
                Open sync
              </Link>
            )}
            <button
              type="button"
              onClick={() => setSyncFailure(null)}
              className="ml-auto text-red-700/70 hover:text-red-900 dark:text-red-400/70 dark:hover:text-red-200"
            >
              Dismiss
            </button>
          </div>
        )}
        {syncNotice && (
          <div className="flex flex-wrap items-center gap-2 border-b border-amber-200 bg-amber-50 px-4 py-2 text-xs md:px-7 text-amber-800 dark:border-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300">
            <IconAlertTriangle className="h-3.5 w-3.5 shrink-0" />
            {syncNotice}
            <Link to="/settings/data" className="font-semibold underline underline-offset-2">
              Open sync
            </Link>
            <button
              type="button"
              onClick={() => setSyncNotice(null)}
              className="ml-auto text-amber-700/70 hover:text-amber-900 dark:text-amber-400/70 dark:hover:text-amber-200"
            >
              Dismiss
            </button>
          </div>
        )}
        {/* 2.117.0: narrower edges on a phone, and room under the page for
            the tab bar and the iPhone's home bar. */}
        <div className="px-3 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-4 md:px-7 md:py-5">
          {/* 2.116.0: a screen that fails, fails alone - the sidebar and
              everything else stay (components/ErrorBoundary.tsx). */}
          <ErrorBoundary area={`page ${location.pathname}`} resetKey={location.pathname}>
            <Outlet />
          </ErrorBoundary>
        </div>
      </main>
      <PhoneNav
        isDark={isDark}
        onTheme={() => setThemeMode(isDark ? "light" : "dark")}
        onLogout={async () => {
          try {
            await logout();
          } catch {
            toast.error("Couldn't log out - try again.");
          }
        }}
      />
      <SyncActivity activity={syncActivity} />
      {/* 2.68.0: the question automatic sync never asked. Only Pull and Merge
          reach it - Push is still silent, because sending can't lose anything
          here. See the comment beside `pendingSync` for what this cost. */}
      <ConfirmDialog
        open={!!pendingSync}
        danger={pendingSync?.action === "pull"}
        busy={pendingSyncBusy}
        title={
          pendingSync?.action === "pull"
            ? "Replace this computer's data with Google Drive's copy?"
            : "Combine what's on both computers?"
        }
        message={
          <>
            <p>{pendingSync?.reason}</p>
            <p className="mt-2">
              {pendingSync?.action === "pull" ? (
                <>
                  Everything on this computer is <strong className="font-semibold">replaced</strong> by the
                  copy from Google Drive. A safety backup of what is here now is saved first, and the app
                  restarts.
                </>
              ) : (
                <>
                  Records from your other computer are added here, and anything you deleted there is
                  deleted here too. Nothing else is replaced.
                </>
              )}
            </p>
          </>
        }
        confirmLabel={pendingSync?.action === "pull" ? "Replace and restart" : "Combine"}
        onConfirm={async () => {
          setPendingSyncBusy(true);
          try {
            await pendingRunRef.current?.();
            pendingRunRef.current = null;
            pendingSyncRef.current = false;
            setPendingSync(null);
          } catch (e) {
            // Same treatment the tick gives its own failures, so a refused
            // download or a dead token reads identically wherever it happens.
            const message = errMsg(e);
            recordAutoSync({ at: Date.now(), action: "error", reason: message, error: message });
            setSyncFailure(message);
            setNeedsGoogleConsent(/does not include permission for Drive/i.test(message));
            pendingSyncRef.current = false;
            setPendingSync(null);
          } finally {
            setPendingSyncBusy(false);
          }
        }}
        onCancel={() => {
          // No is remembered for the session: the timer stops re-opening this
          // every five minutes and leaves the banner standing instead.
          syncDeclinedRef.current = true;
          pendingRunRef.current = null;
          pendingSyncRef.current = false;
          setSyncNotice(
            `${pendingSync?.reason ?? ""} Nothing was changed. Run it from Settings → Data when you want it.`,
          );
          setPendingSync(null);
        }}
      />
      {/* 2.25.0: the guided tour. Mounted HERE because it navigates between
          pages as it runs - anything rendered inside a route would unmount
          itself on its own first step. Renders nothing until started. */}
      <Tour />
    </div>
  );
}

/** 2.17.0: what the app is doing with marko's data, while it does it.
 *
 * The freeze this replaces was not a slow query - every Cloud Sync command was
 * a SYNCHRONOUS Tauri command, and Tauri runs those on the main thread, so
 * pushing a multi-megabyte database over the internet blocked the event loop
 * and the OS drew "Not responding" over the window. The commands are
 * `#[tauri::command(async)]` now, which is the actual fix; this is the other
 * half of it, because an app that is silently busy for eight seconds still
 * looks broken even when it is perfectly responsive.
 *
 * Two shapes on purpose. A background upload gets a corner pill - it must not
 * interrupt anything, marko did not ask for it and can keep working straight
 * through. A download or a merge gets the whole screen, because both end in a
 * restart or a reload: there is nothing useful to click, and a restart that
 * arrives with no warning reads as a crash.
 */
/** 2.117.0: on a phone (TIQR in a browser, Web access) the rail becomes a
 *  tab bar at the bottom - the four screens used most, and More for the rest
 *  of the rail, Settings, the theme and logging out. */
const PHONE_TABS = NAV_GROUPS[0].slice(0, 4);
const PHONE_MORE = NAV_GROUPS.flat().filter((item) => !PHONE_TABS.includes(item));

function PhoneNav({ isDark, onTheme, onLogout }: { isDark: boolean; onTheme: () => void; onLogout: () => void }) {
  const [open, setOpen] = useState(false);
  const location = useLocation();
  useEffect(() => setOpen(false), [location.pathname]);
  const moreActive = PHONE_MORE.some((item) => location.pathname.startsWith(item.to)) || location.pathname.startsWith("/settings");
  const tab = (active: boolean) =>
    `flex flex-1 flex-col items-center justify-center gap-0.5 py-1.5 text-[10.5px] font-medium transition ${
      active ? "text-brand-600 dark:text-brand-400" : "text-slate-500 dark:text-slate-400"
    }`;
  const row =
    "flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm font-medium text-slate-700 transition active:bg-slate-100 dark:text-slate-200 dark:active:bg-slate-800";
  return (
    <div className="md:hidden">
      {open && (
        <div className="fixed inset-0 z-40 bg-slate-900/40 animate-[fadein_.15s_ease-out] dark:bg-[#05030c]/70" onClick={() => setOpen(false)}>
          <div
            className="absolute inset-x-0 bottom-0 rounded-t-2xl border-t border-line bg-surface p-2 pb-[calc(4.5rem+env(safe-area-inset-bottom))] shadow-overlay"
            onClick={(e) => e.stopPropagation()}
          >
            {PHONE_MORE.map((item) => (
              <NavLink key={item.to} to={item.to} className={row}>
                <item.icon className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" />
                {item.label}
              </NavLink>
            ))}
            <div className="my-1 border-t border-line" />
            <NavLink to="/settings" className={row}>
              <IconSettings className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" />
              Settings
            </NavLink>
            <button type="button" onClick={onTheme} className={row}>
              {isDark ? (
                <IconMoon className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" />
              ) : (
                <IconSun className="h-5 w-5 shrink-0 text-slate-500 dark:text-slate-400" />
              )}
              {isDark ? "Dark mode" : "Light mode"}
            </button>
            <button type="button" onClick={onLogout} className={`${row} !text-red-600 dark:!text-red-400`}>
              <IconLogOut className="h-5 w-5 shrink-0" />
              Log out
            </button>
          </div>
        </div>
      )}
      {/* data-phone-nav: lib/useFillHeight stops a screen's panes above it. */}
      <nav
        data-phone-nav
        className="fixed inset-x-0 bottom-0 z-40 flex border-t border-line bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur"
      >
        {PHONE_TABS.map((item) => (
          <NavLink key={item.to} to={item.to} end={item.end} className={({ isActive }) => tab(isActive && !open)}>
            <item.icon className="h-[22px] w-[22px]" />
            {item.label}
          </NavLink>
        ))}
        <button type="button" onClick={() => setOpen(!open)} className={tab(open || moreActive)} aria-expanded={open}>
          <IconMenu className="h-[22px] w-[22px]" />
          More
        </button>
      </nav>
    </div>
  );
}

function SyncActivity({ activity }: { activity: { label: string; blocking: boolean } | null }) {
  if (!activity) return null;
  if (!activity.blocking) {
    return (
      <div
        role="status"
        // 2.19.0: bottom CENTRE, not bottom-right. The toast stack is
        // `fixed bottom-4 right-4 z-[100]` (lib/toast.tsx), so this pill was
        // sitting in the same corner underneath it - every toast hid the one
        // thing that was supposed to say the app is busy, which is the exact
        // opposite of what it is for.
        // 2.117.0: on a phone, above the tab bar.
        className="pointer-events-none fixed bottom-[calc(5rem+env(safe-area-inset-bottom))] left-1/2 z-40 flex -translate-x-1/2 items-center gap-2 rounded-full border border-slate-200 bg-surface/95 px-3.5 py-2 text-xs text-slate-600 shadow-card backdrop-blur md:bottom-4 dark:border-slate-700 dark:bg-[#0c0c10]/95 dark:text-slate-300"
      >
        <Spinner className="h-3.5 w-3.5 text-brand-500" />
        {activity.label}...
      </div>
    );
  }
  return (
    <div
      role="status"
      // 2.19.0: z-[65], not z-50. Modal is z-50 and ConfirmDialog is z-[60]
      // (ui.tsx), so at z-50 a confirm dialog could sit on top of "the app is
      // about to reload" and be clicked into a database that is being merged
      // underneath it. Still below the updater's own overlay (z-[70]), which
      // outranks everything because it ends the process.
      className="fixed inset-0 z-[65] flex items-center justify-center bg-slate-900/45 backdrop-blur-sm"
    >
      <div className="mx-6 flex max-w-sm flex-col items-center gap-3 rounded-2xl border border-slate-200 bg-surface px-7 py-6 text-center shadow-raised dark:border-slate-700">
        <Spinner className="h-7 w-7 text-brand-500" />
        <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">{activity.label}...</p>
        <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          This can take a moment over a slow connection. A backup of your current data is saved first - you can find
          it in Settings &rarr; Data. The app reloads by itself when it&apos;s done.
        </p>
      </div>
    </div>
  );
}
