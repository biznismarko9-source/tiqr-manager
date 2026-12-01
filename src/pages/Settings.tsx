import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useParams } from "react-router-dom";
import { startTour, TOUR_STEP_COUNT } from "../components/Tour";
import { open, save } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { relaunch } from "@tauri-apps/plugin-process";
import { api, errMsg } from "../lib/api";
import { copyText } from "../lib/clipboard";
import {
  type CloudSyncStatus,
  type AppInfo,
  type CreatedSheetResult,
  type CsvPreview,
  type EventCategory,
  type FinanceCategory,
  type GoogleSignInStatus,
  type NotificationConfigInput,
  type NotificationStatus,
  type NotificationTestResult,
  type AiUsageMonth,
  type CloudRevision,
  type MergeLogEntry,
  type MergeOutcome,
  type RestorePoint,
  type Platform,
  type SheetsConnectionStatus,
  type SheetsConnectionTestResult,
  type SheetSyncResult,
  type SpreadsheetTabsResult,
  type DataCheck,
  type DiscordAutoConfig,
  type DiscordDelivery,
  type DiscordDestination,
  type DiscordEmbed,
  type DiscordTestResult,
  type WebAccessStatus,
} from "../lib/types";
import { DiscordEmbedPreview, DiscordRowSection, rememberDiscordStatus } from "../components/Discord";
import { formatDateTime } from "../lib/format";
import { readAutoSyncLog } from "../lib/autoSyncLog";
import { PREFERRED_CURRENCIES, savePreferredCurrency, usePreferredCurrency } from "../lib/preferredCurrency";
import { addDoc, collection, getDocs, limit, orderBy, query, serverTimestamp } from "firebase/firestore";
import { LiveSyncCard } from "../components/LiveSyncCard";
import { ScrapeMailboxesCard } from "../components/ScrapeMailboxes";
import { onLiveSync } from "../lib/liveSync";
import { auth, db } from "../lib/firebase";
import {
  Badge,
  Button,
  Card,
  CHECKBOX_CLASS,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  Modal,
  ModalFooter,
  PageHeader,
  Select,
  Spinner,
} from "../components/ui";
import {
  eventsExportConfig,
  inventoryExportConfig,
  ordersExportConfig,
  salesExportConfig,
  ticketsExportConfig,
  ExportPickerModal,
  type ExportPickerConfig,
} from "../components/ExportPickerModal";
import { EventCategorySwatch } from "../components/EventCategoryBadge";
import { FinanceCategorySwatch } from "../components/FinanceCategoryBadge";
import {
  IconAlertTriangle,
  IconBell,
  IconChevronDown,
  IconDatabase,
  IconDownload,
  IconInfo,
  IconLink,
  IconLogOut,
  IconPlus,
  IconRefresh,
  IconTag,
  IconTicket,
  IconTrash,
  IconUpload,
  IconUser,
  IconWallet,
} from "../components/icons";
import { useToast } from "../lib/toast";
import { checkForUpdate, getLastUpdateCheck, installUpdate, type Update, type UpdateProgress } from "../lib/updater";
import { UpdateOverlay } from "../components/UpdateOverlay";
import { useAuth } from "../lib/auth";
import { firebaseAuthErrorMessage } from "../lib/firebaseErrors";
import { quietly } from "../lib/diagnostics";
import { IS_PHONE, IS_WEB } from "../lib/platform";

// 1.8.2: Settings Home - one card per category, each a real route
// (settings/:section, added in App.tsx) rather than a scroll-to-anchor, so
// it's stable on refresh via HashRouter with no new routing infrastructure.
// Existing features were only re-grouped under these 4 - nothing here is new
// functionality, see REDESIGN-1.8.2-REPORT.md section 4. No explicit array
// type annotation - TS infers `icon` as the shared icon-component type from
// the 4 actual values, which keeps this safe from any structural-typing
// mismatch that a hand-written narrower prop type could risk introducing.
// 2.0.2: Integrations - connect Pulls (Tickets later) to a Google Sheet. See
// SheetsConnectionCard below and REDESIGN-2.0.2-REPORT.md.
const SECTIONS = [
  { key: "lookups", title: "Lookups", description: "Your currency, platforms and other lookup lists.", icon: IconTag },
  { key: "data", title: "Data", description: "Import, export, backup and restore.", icon: IconDatabase },
  {
    key: "integrations",
    title: "Integrations",
    // 2.1.6: was just "Connect Pulls, Orders and Tickets to a Google
    // Sheet." - extended (not split into a new section) once the Anthropic
    // API key card landed here too, since it's the same idea (connect an
    // optional external service) rather than its own new top-level concern.
    // 2.2.9: re-worded from "...for AI-assisted price reading" - marko's own
    // request, since the same key now powers (or will power) more than one
    // AI feature - see AnthropicApiKeyCard's own doc comment below.
    description: "Google Sheets, Scrape codes mailboxes and your Anthropic API key.",
    icon: IconLink,
  },
  // 2.0.76: desktop/mobile-push alerts for the same 4 things the Dashboard's
  // bell already tracks - see NotificationsCard below and REDESIGN-2.0.76-
  // REPORT.md. 2.0.77 removed the email channel this shipped with at
  // marko's own request; 2.0.78 switched the mobile-push channel from
  // Pushover to ntfy - see NotificationsCard's own doc comment.
  { key: "notifications", title: "Notifications", description: "Desktop and ntfy alerts.", icon: IconBell },
  // 2.4.4: the old "Appearance" section (Light/System/Dark) moved out of
  // Settings entirely - marko's own request for a one-click light/dark
  // toggle right above the sidebar's profile widget instead (Layout.tsx,
  // reusing the same lib/theme.ts useTheme() hook this used to call here).
  { key: "software", title: "Software", description: "Updates and your current version.", icon: IconDownload },
  // 2.0.44: your name/email/sign-in + Log out - see the profile widget at
  // the bottom of the sidebar (Layout.tsx), whose "Account settings" item
  // links straight to /settings/account.
  { key: "account", title: "Account", description: "Your name, email and sign-in.", icon: IconUser },
  // 2.23.0: marko asked for a place with a guide and a way for people to say
  // what they want changed - and for him to see those as admin. Both live in
  // this one section rather than anywhere new; see SupportCards at the bottom
  // of this file.
  // 2.25.0: moved to the VERY END of this list at marko's request. It is the
  // thing you go looking for on purpose; everything above it is something you
  // come to Settings to change. Order here is the only thing that decides the
  // Settings home list AND the section rail, so this one move covers both.
  // 2.38.0: the Insights section (Ticket and Finance recaps, 2.24.0) is gone -
  // marko asked for it removed completely. components/Recap.tsx is left on
  // disk untouched but nothing imports it any more, so the Recap is out of
  // the app, not just out of this list. Deleting the file is a separate call
  // and his to make.
  { key: "support", title: "Support", description: "A walkthrough, and a way to reach marko.", icon: IconInfo },
];

/** 2.18.0: the seven states marko asked to be able to see at a glance, in his
 *  words rather than the backend's. `off` never reaches the UI - the card
 *  shows the toggle instead. */
/** 2.23.0: how many restore points show before "Show N more". Two, because
 *  the one worth restoring is almost always the most recent and a list of
 *  fifteen identical-looking rows hides it. */
/* 2.25.0: the seven-paragraph GUIDE_STEPS list that used to live here is
   gone. Marko: "ten guide nieje dobry treba ho prerobit na poriadny guide...
   ze realne ti poukazuje veci". It is now a guided tour that walks the app
   and points at the real thing it is describing - components/Tour.tsx - so
   keeping a wall of text next to it would be keeping exactly what he asked
   to be replaced. */

/** One suggestion as the inbox renders it. */
interface SuggestionDoc {
  id: string;
  email: string;
  name: string;
  kind: string;
  text: string;
  appVersion: string;
  /** 2.25.0: an optional screenshot, as a `data:image/jpeg;base64,...` URL.
   *  Stored in the document itself rather than in Firebase Storage - Storage
   *  is a service this app does not use and would have to be set up, billed
   *  and secured separately for one attachment. See `shrinkImage`. */
  image: string | null;
  /** null while the server timestamp is still being filled in. */
  createdAt: string | null;
}

/** The longest edge a suggestion screenshot is kept at. */
const SUGGESTION_IMAGE_MAX_PX = 1280;
/** Ceiling on the base64 string, in characters.
 *
 *  Firestore's hard limit is 1 MiB per DOCUMENT, and base64 costs about a
 *  third on top of the raw bytes - so this is deliberately well under it,
 *  because the text, the email and the metadata have to fit in the same
 *  document alongside the picture. */
const SUGGESTION_IMAGE_MAX_CHARS = 600_000;

/** Shrinks a picked image to something one Firestore document can hold.
 *
 *  Done on a canvas, which the webview already has: no image library, and no
 *  new dependency for one attachment. The quality steps down until it fits
 *  rather than refusing a big photo outright - a screenshot of the actual
 *  problem is worth more than its last 10% of JPEG quality. Only the final
 *  step failing is a real refusal, and it says so. */
function shrinkImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("unreadable"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("not an image"));
      img.onload = () => {
        const scale = Math.min(1, SUGGESTION_IMAGE_MAX_PX / Math.max(img.width, img.height));
        const w = Math.max(1, Math.round(img.width * scale));
        const h = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("no canvas"));
          return;
        }
        ctx.drawImage(img, 0, 0, w, h);
        for (const q of [0.72, 0.6, 0.48, 0.36, 0.25]) {
          const url = canvas.toDataURL("image/jpeg", q);
          if (url.length <= SUGGESTION_IMAGE_MAX_CHARS) {
            resolve(url);
            return;
          }
        }
        reject(new Error("too big"));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

const RESTORE_POINTS_COLLAPSED = 2;

const SYNC_STATE_LABEL: Record<string, string> = {
  syncing: "Syncing",
  synced: "Synced",
  localChanges: "Local changes",
  cloudChanges: "Cloud changes",
  conflict: "Conflict",
  offline: "Offline",
  failed: "Failed",
  off: "Off",
};

/** 2.113.0: the same states, in backup words - while live sync is on, the
 *  Drive copy is the backup, and the other computer having saved it last is
 *  not a "conflict". */
const BACKUP_STATE_LABEL: Record<string, string> = {
  syncing: "Saving",
  offline: "Offline",
  failed: "Failed",
  off: "Off",
  localChanges: "Saves on close",
};
const BACKUP_STATE_TONE: Record<string, string> = {
  syncing: "partial",
  offline: "available",
  failed: "unpaid",
  off: "available",
  localChanges: "listed",
};

/** Reuses the existing badge tones rather than adding new ones - the same
 *  green/amber/red vocabulary the rest of the app already speaks. */
const SYNC_STATE_TONE: Record<string, string> = {
  syncing: "partial",
  synced: "paid",
  localChanges: "listed",
  cloudChanges: "listed",
  conflict: "unpaid",
  offline: "available",
  failed: "cancelled",
  off: "available",
};

/** The last few automatic-sync attempts on this machine, newest first.
 *  Reads localStorage on mount only: the automatic run happens when TIQR
 *  starts and when it closes (2.59.0), so a live subscription would buy
 *  nothing a panel re-open does not. */
function AutoSyncHistory() {
  const [log] = useState(() => readAutoSyncLog());
  if (log.length === 0) {
    return (
      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
        Automatic sync hasn&apos;t run on this computer yet - it runs when TIQR starts and when it closes.
      </p>
    );
  }
  const failures = log.filter((r) => r.error).length;
  return (
    <div className="mt-3">
      <p className="mb-1.5 text-xs font-medium text-slate-600 dark:text-slate-400">
        Automatic sync on this computer
        {failures > 0 ? ` · ${failures} of the last ${log.length} failed` : ""}
      </p>
      <ul className="space-y-1">
        {log.map((r, i) => (
          <li key={i} className="flex flex-wrap items-baseline gap-2 text-[11px]">
            <span className="tabular-nums text-slate-500 dark:text-slate-400">
              {new Date(r.at).toLocaleString()}
            </span>
            <span className={r.error ? "font-medium text-red-600 dark:text-red-400" : "text-slate-600 dark:text-slate-300"}>
              {r.action}
            </span>
            <span className="text-slate-500 dark:text-slate-400">{r.reason}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * 2.50.0: the one currency the app converts INTO. marko: "do settings daj
 * moznost preffered currency podla toho co clovek chce, na vyber gbp, eur,
 * usd, tiez ten convert bude podla toho co mas zapnute".
 *
 * Every "Convert to ..." in the app reads this - the Dashboard's mixed-currency
 * banner, both single-order buttons and Finance - so the label and what the
 * conversion actually does can never disagree. Saving it updates them all at
 * once without a reload (see lib/preferredCurrency.ts).
 */
function PreferredCurrencyCard() {
  const toast = useToast();
  const current = usePreferredCurrency();
  const [saving, setSaving] = useState<string | null>(null);

  return (
    <div className="card p-4">
      <div className="flex items-center gap-4">
        <IconWallet className="h-6 w-6 shrink-0 text-brand-600 dark:text-brand-400" />
        <div className="min-w-0 flex-1">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Preferred currency</h3>
          <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
            What &ldquo;Convert to&rdquo; converts into, everywhere in the app. Nothing already in this currency is
            ever converted.
          </p>
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-2">
        {PREFERRED_CURRENCIES.map((c) => (
          <button
            key={c}
            type="button"
            disabled={saving !== null}
            onClick={async () => {
              if (c === current) return;
              setSaving(c);
              try {
                await savePreferredCurrency(c);
                toast.success(`Preferred currency is now ${c}.`);
              } catch (e) {
                toast.error(errMsg(e));
              } finally {
                setSaving(null);
              }
            }}
            aria-pressed={c === current}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${
              c === current
                ? "bg-brand-600 text-white"
                : "bg-surface-sunken text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
            } disabled:opacity-60`}
          >
            {saving === c ? "Saving…" : c}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function Settings() {
  const { section } = useParams();
  // 2.13.0 (SET-05): `/settings` with no section opens the first tab rather
  // than a menu, so there is always exactly one active section. Defined here,
  // above the effects that read it - `const` is not hoisted, and the sync
  // refresh effect below names it in its dependency array.
  const activeSection = (section ? SECTIONS.find((s) => s.key === section) : undefined) ?? SECTIONS[0];
  const sec = activeSection.key;
  const toast = useToast();
  const { user, updateName, logout } = useAuth();
  // 2.0.44: local draft of the name field on the Account section - synced
  // from `user` whenever it changes rather than only read once on mount,
  // since Settings.tsx's route ("settings" vs "settings/:section") can
  // re-render this same component instance without necessarily remounting it.
  const [accountName, setAccountName] = useState(user?.name ?? "");
  useEffect(() => {
    setAccountName(user?.name ?? "");
  }, [user?.name]);
  const [savingName, setSavingName] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  // 2.0.27: managed event categories (marko's request - "like Platforms").
  const [categories, setCategories] = useState<EventCategory[]>([]);
  // 2.0.83: managed Finance categories (Finance.tsx) - same "like Platforms"
  // pattern, split into Expense/Income lists the same way Platforms splits
  // into Purchase/Selling (see FinanceCategoryList below).
  const [financeCategories, setFinanceCategories] = useState<FinanceCategory[]>([]);
  const [appInfo, setAppInfo] = useState<AppInfo | null>(null);
  const [importOpen, setImportOpen] = useState(false);
  const [busyAction, setBusyAction] = useState<string | null>(null);
  // 2.73.0: "Check my data". `null` until it has been run once - an empty
  // array would be indistinguishable from "ran and found nothing", and those
  // two have to look different (see the panel's own emerald case).
  const [dataChecks, setDataChecks] = useState<DataCheck[] | null>(null);
  const [checksRunning, setChecksRunning] = useState(false);
  const [confirmRestorePath, setConfirmRestorePath] = useState<string | null>(null);
  /** 2.66.0: the Drive revision waiting on a confirm. Restoring one replaces
   * this computer's whole database and relaunches - the same consequence the
   * file restore above has always asked about, and this path never did. */
  const [confirmRestoreRevision, setConfirmRestoreRevision] = useState<CloudRevision | null>(null);
  const [confirmDeletePlatform, setConfirmDeletePlatform] = useState<Platform | null>(null);
  const [confirmDeleteCategory, setConfirmDeleteCategory] = useState<EventCategory | null>(null);
  const [confirmDeleteFinanceCategory, setConfirmDeleteFinanceCategory] = useState<FinanceCategory | null>(null);
  const [deletingLookup, setDeletingLookup] = useState(false);
  // 2.2.1: marko's own request - Lookups is now 3 clickable summary rows
  // (Settings Home's own row/chevron style, see the SECTIONS.map list above)
  // instead of all three lists permanently expanded on one long Card; which
  // one's management modal is currently open, if any. The add/delete
  // functionality inside each modal (PlatformList/EventCategoryList/
  // FinanceCategoryList below) is completely unchanged - only the
  // container around it is new.
  const [openLookup, setOpenLookup] = useState<"platforms" | "eventCategories" | "financeCategories" | null>(null);
  // 1.9.1: which entity's export picker is open, if any - see
  // ExportPickerModal.tsx. Replaces the old "click = instant whole-file
  // download" Export CSV buttons with "click = pick exactly which records"
  // (marko's request), reusing whichever *ExportConfig matches the button.
  const [exportConfig, setExportConfig] = useState<ExportPickerConfig<any> | null>(null);

  const [updateChecking, setUpdateChecking] = useState(false);
  const [updateChecked, setUpdateChecked] = useState(false);
  const [available, setAvailable] = useState<Update | null>(null);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [installing, setInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState<UpdateProgress | null>(null);
  // 2.11.0: re-read on every render rather than mirrored into state - the
  // launch-time check in Layout.tsx can complete while this screen is already
  // open, and `getLastUpdateCheck()` is a plain in-memory read.
  const lastCheck = getLastUpdateCheck();
  const lastCheckedLabel =
    lastCheck.at === null ? "Not checked yet" : new Date(lastCheck.at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" });

  // 2.0.5: lifted up here (rather than fetched independently inside
  // SheetsConnectionCard too) so a sign-in/sign-out in GoogleSignInCard is
  // reflected in SheetsConnectionCard immediately, with exactly one fetch of
  // this status per Settings visit rather than one per card.
  const [googleStatus, setGoogleStatus] = useState<GoogleSignInStatus | null>(null);

  const reload = () => {
    api.listPlatforms().then(setPlatforms).catch((e) => toast.error(errMsg(e)));
    api.listEventCategories().then(setCategories).catch((e) => toast.error(errMsg(e)));
    api.listFinanceCategories().then(setFinanceCategories).catch((e) => toast.error(errMsg(e)));
    api.getAppInfo().then(setAppInfo).catch(quietly("Settings: getAppInfo"));
  };

  useEffect(reload, []);

  // 1.9.3: platforms are now added straight into one of the two lists
  // (Purchase/Selling) below, so `addPlatform` needs to know which `kind` to
  // create with - see PlatformList, which owns its own input state and
  // calls this with its own fixed `kind`.
  const addPlatform = async (name: string, kind: "purchase" | "sale") => {
    try {
      await api.createPlatform(name, kind);
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  // 1.9.3: re-tags an existing platform (e.g. a pre-1.9.3 platform, which
  // defaulted to "both" and so still shows in both lists) between Purchase/
  // Sale/Both - see PlatformList's per-row Select.
  const changePlatformKind = async (p: Platform, kind: "purchase" | "sale" | "both") => {
    try {
      await api.updatePlatformKind(p.id, kind);
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  // 2.0.27: one list, not two (categories have no Purchase/Selling "kind"
  // split the way platforms do) - see EventCategoryList below.
  const addCategory = async (name: string) => {
    try {
      await api.createEventCategory(name);
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  // 2.0.83: Finance categories - one list backed by `kind` ('expense'/
  // 'income'), same split-into-two-lists-by-kind idea as `addPlatform`
  // above, so FinanceCategoryList's own two instances (Expense/Income) just
  // pass their own fixed `kind` through, same as PlatformList does.
  const addFinanceCategory = async (name: string, kind: "expense" | "income") => {
    try {
      await api.createFinanceCategory(name, kind);
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };
  // 1.8.3 (section 10): only one CSV import exists (orders + tickets
  // together, see csv_import.rs) so only one template is offered - see
  // export_orders_csv_template's doc comment (csv_export.rs).
  const doDownloadTemplate = async () => {
    const path = await save({
      defaultPath: "tiqr-orders-import-template.csv",
      filters: [{ name: "CSV", extensions: ["csv"] }],
    });
    if (!path) return;
    setBusyAction("template");
    try {
      await api.exportOrdersCsvTemplate(path);
      toast.success(`Template saved to ${path}`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  // --- Cloud sync (2.12.0) ---------------------------------------------
  const [sync, setSync] = useState<CloudSyncStatus | null>(null);
  // 2.16.0: "merge" added for Combine both (`doMergeBoth`). Every button in
  // this card reads `syncBusy !== null` to disable itself, so a value missing
  // from this union is a compile error rather than a button that stays live
  // mid-operation.
  const [syncBusy, setSyncBusy] = useState<null | "up" | "down" | "toggle" | "merge">(null);
  // 2.13.1: marko asked for ONE Sync button that works out the direction
  // itself. It can, except in one case. `remoteNewer` means the Drive copy
  // moved since THIS machine last synced - but nothing tracks whether this
  // machine also has unsaved-to-Drive changes, so when the remote has moved,
  // both sides may have work and only marko knows which he wants. That is the
  // one case the button stops and asks; every other press just goes.
  const [syncChoice, setSyncChoice] = useState(false);
  const [showSyncAdvanced, setShowSyncAdvanced] = useState(false);
  // 2.113.0: whether live sync is on here - the Drive part of the sync card
  // is then the backup, and its hand controls fold away under Advanced.
  const [liveOn, setLiveOn] = useState(false);
  const [showDriveTools, setShowDriveTools] = useState(false);
  useEffect(() => {
    const read = () =>
      api
        .liveSyncStatus()
        .then((st) => setLiveOn(st.enabled))
        .catch(() => undefined);
    void read();
    return onLiveSync(() => void read());
  }, []);
  const [confirmOverwrite, setConfirmOverwrite] = useState(false);
  // 2.12.1: the last sync error, kept so a FIXABLE one can be turned into a
  // button. Google's own 403 body carries the exact Cloud Console URL for
  // switching the Drive API on; showing it as a link beats making marko copy
  // it out of a toast that has already disappeared.
  const [syncError, setSyncError] = useState<string | null>(null);

  const refreshSync = useCallback(async () => {
    try {
      setSync(await api.cloudSyncStatus());
    } catch {
      // Offline is a normal state for this app - a status call that cannot
      // reach Drive is not worth a red error on a settings screen.
      setSync(null);
    }
  }, []);

  // 2.14.0: marko asked for a way back "ak by ten sync nebol spravny". These
  // are not new backups - every destructive restore, cloud-sync downloads
  // included, has always taken one BEFORE overwriting anything. The only
  // place their path was ever shown was a toast that disappears, so this
  // lists what is already on disk. Purely local, no network.
  const [restorePoints, setRestorePoints] = useState<RestorePoint[]>([]);

  const refreshRestorePoints = useCallback(async () => {
    try {
      setRestorePoints(await api.listRestorePoints());
    } catch {
      setRestorePoints([]);
    }
  }, []);

  /** 2.23.0: what a restore point was taken FOR, when that can be said.
   *
   *  A point saved before a merge has a merge-log entry from the same moment,
   *  so the two can be paired by time - the log records what arrived, which is
   *  exactly the "what changed" marko asked to see next to each one. Two
   *  minutes of slack, because the backup is taken first and the log is
   *  written after the merge finishes.
   *
   *  Returns null rather than a guess when nothing matches: a point saved
   *  before a whole-file sync down has no merge entry at all, and inventing a
   *  summary for it would be worse than leaving it blank. */
  const changeNote = (rp: RestorePoint): string | null => {
    if (!rp.createdAt) return null;
    const at = new Date(rp.createdAt).getTime();
    if (Number.isNaN(at)) return null;
    const near = mergeHistory.find((e) => Math.abs(new Date(e.at).getTime() - at) < 120_000);
    if (!near) return null;
    const parts = near.changed.map((c) =>
      [c.inserted > 0 ? `${c.inserted} ${c.table.replace(/_/g, " ")}` : null,
       c.deleted > 0 ? `${c.deleted} ${c.table.replace(/_/g, " ")} removed` : null]
        .filter(Boolean)
        .join(", "),
    );
    if (near.skipped > 0) parts.push(`${near.skipped} skipped`);
    return parts.length === 0 ? "nothing arrived" : `then: ${parts.join(", ")}`;
  };

  const refreshMergeHistory = useCallback(async () => {
    try {
      setMergeHistory(await api.cloudMergeHistory());
    } catch {
      setMergeHistory([]);
    }
  }, []);

  useEffect(() => {
    // 2.118.0: Drive, restore points and merges are the computer's.
    if (sec === "data" && !IS_PHONE) {
      void refreshSync();
      void refreshRestorePoints();
      void refreshMergeHistory();
    }
  }, [sec, refreshSync, refreshRestorePoints, refreshMergeHistory]);

  // Not loaded with the section: it is a network call, and marko only wants
  // it when he is actually looking for a version to go back to.
  const loadRevisions = async () => {
    setRevisionsBusy(true);
    try {
      setRevisions(await api.cloudSyncRevisions());
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setRevisionsBusy(false);
    }
  };

  const doRestoreRevision = async (rev: CloudRevision) => {
    setBusyAction("restore");
    setConfirmRestoreRevision(null);
    try {
      const safetyPath = await api.cloudSyncRestoreRevision(rev.id);
      toast.success(`Restored the cloud version. Your previous data was saved to ${safetyPath}. Relaunching...`);
      setTimeout(() => relaunch(), 900);
    } catch (e) {
      toast.error(errMsg(e));
      setBusyAction(null);
    }
  };

  const doSyncToggle = async (enabled: boolean) => {
    setSyncBusy("toggle");
    try {
      await api.setCloudSyncEnabled(enabled);
      await refreshSync();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSyncBusy(null);
    }
  };

  /** Google embeds the "enable this API" console URL in its own 403 body.
   * Pulling it back out is more reliable than hardcoding a project id we do
   * not own. Returns null for every other kind of error. */
  const enableApiUrl = (message: string): string | null => {
    const m = message.match(/https:\/\/console\.(?:developers|cloud)\.google\.com\/[^\s"'),]+/);
    return m ? m[0] : null;
  };

  const doSyncUp = async (force = false) => {
    setSyncBusy("up");
    setSyncError(null);
    try {
      const next = await api.cloudSyncPush(force);
      setSync(next);
      setConfirmOverwrite(false);
      toast.success("Your data is now in your Google Drive.");
    } catch (e) {
      const msg = errMsg(e);
      // The lost-update guard, surfaced as a decision rather than an error:
      // the only way past it is an explicit overwrite.
      if (msg.includes("newer data")) setConfirmOverwrite(true);
      else {
        setSyncError(msg);
        toast.error(msg);
      }
    } finally {
      setSyncBusy(null);
    }
  };

  const doSyncDown = async () => {
    setSyncBusy("down");
    setSyncError(null);
    try {
      const safetyPath = await api.cloudSyncPull();
      toast.success(`Synced down. Your previous data was saved to ${safetyPath}.`);
      // Same reasoning as restore: every screen must reload against the new
      // database rather than keep stale in-memory state.
      await relaunch();
    } catch (e) {
      setSyncError(errMsg(e));
      toast.error(errMsg(e));
    } finally {
      setSyncBusy(null);
    }
  };

  // 2.16.0: the answer to "sync keeps only one side". Adds the other
  // machine's records to this one's - never replaces, never deletes - so the
  // Take-theirs/Keep-mine choice below is no longer the only way out of "both
  // sides changed". Kept visible afterwards because a merge can legitimately
  // skip rows (the same ticket sold on both machines), and a toast that says
  // "see Settings" has to be telling the truth.
  const [mergeResult, setMergeResult] = useState<MergeOutcome | null>(null);
  // 2.20.0: what past merges did, and what Drive still holds. Both load with
  // the Data section, both read-only.
  const [mergeHistory, setMergeHistory] = useState<MergeLogEntry[]>([]);
  const [revisions, setRevisions] = useState<CloudRevision[]>([]);
  const [revisionsBusy, setRevisionsBusy] = useState(false);
  // 2.23.0: marko asked for the last one or two, not fifteen. The list is a
  // way back from a bad sync, and the one you want is almost always the most
  // recent - the rest are a wall that hides it.
  const [restoreExpanded, setRestoreExpanded] = useState(false);
  // 2.25.0: the Drive revision list never had a collapse at all - it loaded
  // every version Google still holds and left them all on screen, which is
  // the wall marko photographed.
  const [revisionsExpanded, setRevisionsExpanded] = useState(false);

  // 2.25.0: "tie restores sa zavru ked odidem." Leaving this section puts both
  // lists back the way they were found - collapsed, and the Drive list not
  // even fetched. Switching Settings sections does NOT unmount this component
  // (the sections are conditional renders inside one page), so without this
  // the lists were still hanging open on the way back. Keyed on `sec` rather
  // than on unmount for exactly that reason.
  useEffect(() => {
    if (sec !== "data") {
      setRestoreExpanded(false);
      setRevisionsExpanded(false);
      setRevisions([]);
    }
  }, [sec]);

  const doMergeBoth = async () => {
    setSyncBusy("merge");
    setSyncError(null);
    try {
      const outcome = await api.cloudMergePull();
      setMergeResult(outcome);
      setSyncChoice(false);
      // 2.66.0: the toast only ever reported what came IN. A merge that also
      // removed rows (deleted on the other machine, migration 028's
      // tombstones) said nothing about them, so the one number the user saw
      // understated what had just happened to their data.
      toast.success(
        [
          `Added ${outcome.totalInserted} record${outcome.totalInserted === 1 ? "" : "s"} from your other computer.`,
          outcome.totalDeleted > 0
            ? `Removed ${outcome.totalDeleted} deleted there.`
            : null,
        ]
          .filter(Boolean)
          .join(" "),
      );
      await refreshSync();
      await refreshRestorePoints();
    } catch (e) {
      setSyncError(errMsg(e));
      toast.error(errMsg(e));
    } finally {
      setSyncBusy(null);
    }
  };

  // 2.19.0: a button that errors out is a broken button. 2.18.0 gave the
  // backend a one-sync-at-a-time guard, so pressing Sync while the 5-minute
  // timer happens to be uploading now comes back "a sync is already running" -
  // which looks like a bug rather than a queue. `state === "syncing"` is the
  // backend's own word for it, so these disable for the timer's sync exactly
  // as they already did for one started here.
  const syncDisabled = syncBusy !== null || sync?.state === "syncing";

  // Only while something is actually in flight, and it stops by itself: the
  // state above comes from a command, so without this the panel would sit on
  // "Syncing" until marko navigated away and back.
  useEffect(() => {
    if (sec !== "data" || sync?.state !== "syncing") return;
    const t = setInterval(() => void refreshSync(), 2000);
    return () => clearInterval(t);
  }, [sec, sync?.state, refreshSync]);

  const runDataChecks = async () => {
    setChecksRunning(true);
    try {
      setDataChecks(await api.checkDataHealth());
    } catch (e) {
      // A toast, not a row in the panel: the checks failing to RUN is not the
      // same thing as a check finding nothing, and the panel only ever speaks
      // about results.
      toast.error(errMsg(e));
    } finally {
      setChecksRunning(false);
    }
  };

  const doBackup = async () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const path = await save({
      defaultPath: `tiqr-manager-backup-${stamp}.sqlite3`,
      filters: [{ name: "SQLite Database", extensions: ["sqlite3", "db", "sqlite"] }],
    });
    if (!path) return;
    setBusyAction("backup");
    try {
      await api.backupDatabase(path);
      toast.success(`Backup saved to ${path}`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const pickRestoreFile = async () => {
    const path = await open({
      multiple: false,
      filters: [{ name: "SQLite Database", extensions: ["sqlite3", "db", "sqlite"] }],
    });
    if (!path || Array.isArray(path)) return;
    // Validate before showing the "this will replace your data" confirmation,
    // so a file that's not a TIQR Manager backup is rejected with a clear
    // error right away instead of behind a scary confirm dialog.
    setBusyAction("restore");
    try {
      await api.validateBackupFile(path);
      setConfirmRestorePath(path);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  // Same shape as `pickRestoreFile` minus the file dialog: validate FIRST, so
  // a restore point that has been damaged or hand-edited is rejected with a
  // clear message instead of behind a "this will replace your data" confirm.
  const restoreFromPoint = async (path: string) => {
    setBusyAction("restore");
    try {
      await api.validateBackupFile(path);
      setConfirmRestorePath(path);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyAction(null);
    }
  };

  const doRestore = async () => {
    if (!confirmRestorePath) return;
    setBusyAction("restore");
    try {
      const result = await api.restoreDatabase(confirmRestorePath);
      toast.success(
        `Backup restored. Your previous data was automatically saved to ${result.safetyBackupPath}. Relaunching...`,
      );
      setTimeout(() => relaunch(), 700);
    } catch (e) {
      toast.error(errMsg(e));
      setBusyAction(null);
      setConfirmRestorePath(null);
    }
  };

  const doCheckForUpdate = async () => {
    setUpdateChecking(true);
    setUpdateError(null);
    try {
      const update = await checkForUpdate();
      setAvailable(update);
      setUpdateChecked(true);
    } catch (e) {
      setUpdateError(errMsg(e) || "Could not check for updates - are you online?");
    } finally {
      setUpdateChecking(false);
    }
  };

  const doInstallUpdate = async () => {
    if (!available) return;
    setInstalling(true);
    setUpdateError(null);
    try {
      await installUpdate(available, setInstallProgress);
      // installUpdate relaunches the app on success; if we're still here
      // after a moment something odd happened, but there's nothing more to do.
    } catch (e) {
      setUpdateError(errMsg(e) || "Update failed to install");
      setInstalling(false);
    }
  };


  return (
    <div>
      <PageHeader title="Settings" subtitle={activeSection.description} />
      {/* 2.13.0 (SET-05): section tabs instead of six door-cards. The old
          Settings Home was a menu you had to walk through to learn anything -
          open a card, read, go back, open the next. The tab strip is always
          on screen, so moving between sections is one click and you never
          leave the page. The routes are unchanged (`/settings/:section`, see
          App.tsx) and every existing deep link - the sidebar profile widget's
          "Account settings", Dashboard's update pill - still lands exactly
          where it did. `/settings` with no section now opens the first tab
          rather than a menu, which is why `activeSection` falls back to
          SECTIONS[0] up top. */}
      {/* 2.29.3: sections move from a tab strip across the top to a rail down
          the LEFT, which is what marko approved in the preview. Routes are
          untouched (`/settings/:section`), so every existing deep link still
          lands exactly where it did - only where the list sits changed.
          Under lg it falls back to a horizontal scroller rather than eating
          half a narrow window. */}
      <div className="flex flex-col gap-5 lg:flex-row lg:items-start">
        <nav
          data-tour="settings-sections"
          className="flex shrink-0 gap-1 overflow-x-auto rounded-xl bg-surface p-2 shadow-card lg:w-56 lg:flex-col lg:overflow-visible"
        >
          {SECTIONS.map((s) => {
            const on = s.key === sec;
            return (
              <Link
                key={s.key}
                to={`/settings/${s.key}`}
                aria-current={on ? "page" : undefined}
                className={`inline-flex shrink-0 items-center gap-2 rounded-lg px-3 py-2 text-[12.5px] transition ${
                  on
                    ? // 2.92.0: the same active treatment the main rail uses - accent
                      // in the text, not only in the fill. These two lists are the
                      // app's only two navigation rails and they must not drift.
                      "bg-brand-500/[0.12] font-semibold text-brand-700 dark:text-brand-300"
                    : "font-medium text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-slate-100"
                }`}
              >
                <s.icon className="h-4 w-4 shrink-0" />
                {s.title}
              </Link>
            );
          })}
        </nav>
        <div className="min-w-0 flex-1">

          {/* 1.8.2: same Card content as before 1.8.2, just re-grouped one
              category per route instead of one long scrolling page - see
              REDESIGN-1.8.2-REPORT.md section 5. Nothing below this point
              in each branch is new functionality. */}
          {/* 2.2.1: marko's own request - was one long Card with all three
              lists permanently expanded (taking a lot of scroll for
              something he only opens occasionally); now exactly 3 rows,
              same row/chevron visual language as the Settings Home list
              itself above (icon, title + a live count, chevron), each
              opening its list(s) in a Modal instead. The add/delete
              functionality inside (PlatformList/EventCategoryList/
              FinanceCategoryList below, and their own onAdd/onDelete
              handlers) is completely unchanged - only the container
              changed, from "always visible" to "opens on click". */}
          {sec === "lookups" && (
            <div className="flex flex-col gap-2 lg:max-w-2xl">
              <PreferredCurrencyCard />
              <button
                type="button"
                onClick={() => setOpenLookup("platforms")}
                className="card flex items-center gap-4 p-4 text-left transition-colors hover:border-brand-300 dark:hover:border-brand-700 hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <IconTag className="h-6 w-6 shrink-0 text-brand-600 dark:text-brand-400" />
                <span className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Platforms</h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {platforms.length} platform{platforms.length === 1 ? "" : "s"} &middot; purchase and selling
                  </p>
                </span>
                <IconChevronDown className="h-4 w-4 shrink-0 -rotate-90 text-slate-300 dark:text-slate-600" />
              </button>

              <button
                type="button"
                onClick={() => setOpenLookup("eventCategories")}
                className="card flex items-center gap-4 p-4 text-left transition-colors hover:border-brand-300 dark:hover:border-brand-700 hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <IconTicket className="h-6 w-6 shrink-0 text-brand-600 dark:text-brand-400" />
                <span className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Event categories</h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {categories.length} categor{categories.length === 1 ? "y" : "ies"} &middot; colors and filters Events, Orders, Sales
                  </p>
                </span>
                <IconChevronDown className="h-4 w-4 shrink-0 -rotate-90 text-slate-300 dark:text-slate-600" />
              </button>

              <button
                type="button"
                onClick={() => setOpenLookup("financeCategories")}
                className="card flex items-center gap-4 p-4 text-left transition-colors hover:border-brand-300 dark:hover:border-brand-700 hover:bg-slate-50 dark:hover:bg-slate-800/60"
              >
                <IconWallet className="h-6 w-6 shrink-0 text-brand-600 dark:text-brand-400" />
                <span className="min-w-0 flex-1">
                  <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Finance categories</h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {financeCategories.length} categor{financeCategories.length === 1 ? "y" : "ies"} &middot; expense and income
                  </p>
                </span>
                <IconChevronDown className="h-4 w-4 shrink-0 -rotate-90 text-slate-300 dark:text-slate-600" />
              </button>
            </div>
          )}

          <Modal open={openLookup === "platforms"} onClose={() => setOpenLookup(null)} title="Platforms" width="max-w-3xl">
            {/* 1.9.3: split into two lists - marko didn't want "where you
                bought it" and "where you sold it" sharing one pool any
                more. Backed by the same `platforms` table either way (its
                `kind` column has existed since the first migration, so no
                schema change was needed) - a platform tagged "Both" simply
                appears in both lists below, via PlatformList's own filter. */}
            <div className="mb-3 flex items-center gap-1.5">
              <InfoHint text={`Purchase platforms show up when recording an order; Selling platforms show up when recording a sale. Tag a platform "Both" if you use it for either. Not hardcoded — add as many as you like.`} />
              <p className="text-xs text-slate-500 dark:text-slate-400">Hover the (i) for what Purchase/Selling/Both mean.</p>
            </div>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <PlatformList
                heading="Purchase platforms"
                kind="purchase"
                platforms={platforms}
                onAdd={addPlatform}
                onDelete={setConfirmDeletePlatform}
                onChangeKind={changePlatformKind}
              />
              <PlatformList
                heading="Selling platforms"
                kind="sale"
                platforms={platforms}
                onAdd={addPlatform}
                onDelete={setConfirmDeletePlatform}
                onChangeKind={changePlatformKind}
              />
            </div>
          </Modal>

          {/* 2.0.27: marko's request - filter and color-code Events/Orders/
              Sales by category (football, concert, etc.). One list, not a
              Purchase/Selling pair - a category has no "kind" split. Each
              category's color is assigned automatically the first time it's
              added (see EventCategoryBadge.tsx) - nothing to pick here. */}
          <Modal open={openLookup === "eventCategories"} onClose={() => setOpenLookup(null)} title="Event categories">
            <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
              Tag events to filter and color-code them. Each gets its own color.
            </p>
            <EventCategoryList categories={categories} onAdd={addCategory} onDelete={setConfirmDeleteCategory} />
          </Modal>

          {/* 2.0.83: Finance categories (Finance.tsx) - same Expense/Income
              split as Platforms' Purchase/Selling split above, backed by the
              same one `finance_categories` table either way (a category's
              `kind` decides which list(s) it shows in). */}
          <Modal open={openLookup === "financeCategories"} onClose={() => setOpenLookup(null)} title="Finance categories" width="max-w-3xl">
            <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
              Used by Finance entries, personal and business. Each gets its own color.
            </p>
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <FinanceCategoryList
                heading="Expense categories"
                kind="expense"
                categories={financeCategories}
                onAdd={addFinanceCategory}
                onDelete={setConfirmDeleteFinanceCategory}
              />
              <FinanceCategoryList
                heading="Income categories"
                kind="income"
                categories={financeCategories}
                onAdd={addFinanceCategory}
                onDelete={setConfirmDeleteFinanceCategory}
              />
            </div>
          </Modal>

          {sec === "data" && (
            // 1.9.5: marko wants these stacked instead of side-by-side.
            // 2.84.0: still one column, but in two named groups. Four
            // full-width cards in an undifferentiated run gave the page no
            // way to say that two of them are everyday tools and two can
            // overwrite the whole database. Only wrappers were added and the
            // order of the four cards changed; not one card's markup,
            // controls, handlers or copy was touched.
            <div className="grid grid-cols-1 gap-6">
              <SettingsGroup
                title="Everyday"
                hint="Moving lists in and out, and checking what is already here. Nothing here can overwrite your data."
              >
              {/* 2.38.0: Import and Export used to be two cards side by side
                  saying the same word twice. One card, two labelled rows -
                  marko asked for Settings to be as simple as it can get, and
                  this is one screen-worth of it. Every handler below
                  (setImportOpen, doDownloadTemplate, setExportConfig and the
                  five export configs) is exactly the one it was. */}
              {/* 2.118.0: no file to bring in or save on a phone yet. */}
              {IS_PHONE ? (
                <Card className="p-5">
                  <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">CSV</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Importing and exporting CSV files is in TIQR on the computer.
                  </p>
                </Card>
              ) : (
              <Card className="p-5">
                <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">CSV</h3>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Bring orders in from a spreadsheet, or take any list out as a file.
                </p>

                <p className="section-title mb-2">Import orders</p>
                {/* 1.9.2 (section 8): shortened from a single dense paragraph
                    to just the 3 things marko asked to keep - the required
                    columns, the seats note, and the all-or-nothing note.
                    Import itself (Preview -> Validate -> Confirm -> Import,
                    still transactional/all-or-nothing) and Download template
                    below are unchanged - this is a text-only simplification. */}
                {/* 2.30.1: the sixteen column names moved into the template
                    file, which is where marko actually reads them - he opens
                    it to build the CSV. Kept on screen: that an import either
                    lands whole or not at all, which changes what he does if
                    it fails. */}
                <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
                  All-or-nothing. Download the template for the exact columns.
                </p>
                <div className="mb-4 flex flex-wrap gap-2">
                  <Button variant="primary" onClick={() => setImportOpen(true)}>
                    <IconUpload className="h-4 w-4" /> Choose CSV &amp; preview
                  </Button>
                  <Button variant="secondary" disabled={busyAction === "template"} onClick={doDownloadTemplate}>
                    {busyAction === "template" ? <Spinner className="h-4 w-4" /> : <IconDownload className="h-4 w-4" />}
                    Download template
                  </Button>
                </div>

                <p className="section-title mb-2">Export</p>
                <div className="flex flex-wrap gap-2">
                  {[
                    { label: "Events", key: "events", config: eventsExportConfig },
                    { label: "Orders", key: "orders", config: ordersExportConfig },
                    { label: "Tickets", key: "tickets", config: ticketsExportConfig },
                    { label: "Sales", key: "sales", config: salesExportConfig },
                    { label: "Inventory", key: "inventory", config: inventoryExportConfig },
                  ].map((x) => (
                    <Button key={x.key} variant="secondary" onClick={() => setExportConfig(x.config)}>
                      <IconDownload className="h-4 w-4" />
                      {x.label}
                    </Button>
                  ))}
                </div>
              </Card>
              )}

              {/* 2.73.0: marko's own pick. Two real problems this week were
                  only ever found by someone querying his database by hand - a
                  currency stored as "US $" (which is why Convert answered 404
                  for days) and three paid orders costing 0.00. Neither was
                  reachable from inside the app. This is those queries.

                  It reports and never fixes: deciding what a wrong value
                  SHOULD be is a judgement about his own money, not something
                  a button gets to guess. See commands/data_health.rs. */}
              <Card className="p-5">
                <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Check my data</h3>
                <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                  Looks for things that quietly make numbers wrong - a currency that isn&apos;t a real
                  code, a paid order with no cost on it, a ticket sold twice. Nothing is changed.
                </p>
                <Button variant="secondary" disabled={checksRunning} onClick={runDataChecks}>
                  {checksRunning ? <Spinner className="h-4 w-4" /> : <IconDatabase className="h-4 w-4" />}
                  Run checks
                </Button>
                {dataChecks && (
                  <div className="mt-4 space-y-2">
                    {dataChecks.every((c) => c.count === 0) ? (
                      // Said explicitly, not by showing an empty list: "I
                      // looked and found nothing" is the answer he gets most
                      // often, and a blank panel cannot give it.
                      <p className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:text-emerald-300">
                        All {dataChecks.length} checks passed - nothing to look at.
                      </p>
                    ) : (
                      dataChecks
                        .filter((c) => c.count > 0)
                        .map((c) => (
                          <div
                            key={c.id}
                            className={`rounded-lg px-3 py-2 text-xs ${
                              c.severity === "warn"
                                ? "bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"
                                : "bg-slate-100 text-slate-700 dark:bg-slate-800 dark:text-slate-300"
                            }`}
                          >
                            <div className="font-semibold">
                              {c.title} ({c.count})
                            </div>
                            <p className="mt-0.5 opacity-90">{c.detail}</p>
                            {c.examples.length > 0 && (
                              <p className="mt-1 font-mono text-[11px] opacity-80">
                                {c.examples.join(", ")}
                                {c.count > c.examples.length ? ` +${c.count - c.examples.length} more` : ""}
                              </p>
                            )}
                          </div>
                        ))
                    )}
                  </div>
                )}
              </Card>
              </SettingsGroup>

              {/* 2.118.0: a phone keeps its copy level through live sync alone - the
                  Drive backup and the restore points are the computer's. */}
              {IS_PHONE ? (
                <SettingsGroup title="Keeping your data safe" hint="This phone keeps its own copy of your data and stays level with your computers.">
                  <Card className="p-5">
                    <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Sync with your other devices</h3>
                    <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                      Live sync sends what you change here to your computers within seconds, and brings their changes here.
                      The full backup in Google Drive, and restoring from it, stay with TIQR on the computer.
                    </p>
                    <div className="rounded-xl bg-surface-muted px-4 py-3.5">
                      <LiveSyncCard embedded />
                    </div>
                  </Card>
                </SettingsGroup>
              ) : (
              <SettingsGroup
                title="Keeping your data safe"
                hint="Copies of this database, and the one action that can replace it. Read each button before pressing it."
              >
              {/* 2.113.0: ONE sync - "jedna synchronizacia". Live sync is how
                  the computers stay level; Google Drive keeps a full copy as
                  the backup and saves it by itself. The buttons that move a
                  whole copy one way or the other are still here, under
                  Advanced, for a computer that is not on live sync yet and for
                  putting things right. It sits above Backup/Restore for
                  2.12.0's reason: the same concern, and the very same
                  snapshot and restore machinery. */}
              <Card className="p-5">
                <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Sync between your computers</h3>
                <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                  Two parts, both automatic: live sync keeps your computers level within seconds, and Google Drive
                  keeps a full copy as the backup. A change made offline waits until it can be sent, and anything
                  that replaces your data takes a copy of it first - so nothing is lost on the way.
                </p>
                <div className="rounded-xl bg-surface-muted px-4 py-3.5">
                  <LiveSyncCard embedded />
                </div>

                <div className="mt-3 rounded-xl bg-surface-muted px-4 py-3.5">
                <p className="section-title mb-1">Backup in Google Drive</p>
                <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                  {liveOn
                    ? "A full copy of this computer's data, saved by itself when TIQR starts and closes. Google keeps the earlier versions too - see Backup & restore below."
                    : "One copy in your own Google Drive, kept level by itself - the way across for a computer that is not on live sync yet."}
                </p>

                {sync && !sync.signedIn ? (
                  <p className="text-xs text-amber-700 dark:text-amber-400">
                    Sign in with Google first (Settings &rarr; Integrations). The backup in Drive uses the same sign-in
                    as Google Sheets, and needs Drive access allowed.
                  </p>
                ) : (
                  <>
                    <label className="flex cursor-pointer items-center gap-2.5 text-sm text-slate-700 dark:text-slate-300">
                      <input
                        type="checkbox"
                        className={CHECKBOX_CLASS}
                        checked={sync?.enabled ?? false}
                        disabled={syncDisabled}
                        onChange={(e) => doSyncToggle(e.target.checked)}
                      />
                      Keep a copy in Google Drive
                    </label>

                    {sync?.enabled && (
                      <>
                        {/* 2.18.0: marko asked for a short state, not a Sync
                            Center. One line, in the card that already exists.
                            The word comes from the backend's summarize_state,
                            so this can never disagree with what the automatic
                            check decided. */}
                        <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
                          {/* 2.113.0: while live sync is on, Drive is a backup -
                              so its state is said in backup words. "Cloud
                              changes" or "Conflict" only mean the other
                              computer saved the last copy, which is fine. */}
                          {liveOn ? (
                            <Badge tone={BACKUP_STATE_TONE[sync.state] ?? "paid"}>{BACKUP_STATE_LABEL[sync.state] ?? "Kept"}</Badge>
                          ) : (
                            <Badge tone={SYNC_STATE_TONE[sync.state] ?? "available"}>{SYNC_STATE_LABEL[sync.state] ?? sync.state}</Badge>
                          )}
                          <span className="text-slate-500 dark:text-slate-400">
                            {liveOn
                              ? sync.remoteModifiedAt
                                ? `Backup saved ${formatDateTime(sync.remoteModifiedAt)}`
                                : "No backup saved yet"
                              : sync.lastSyncAt
                                ? `Last synced ${formatDateTime(sync.lastSyncAt)}`
                                : "Never synced from this computer"}
                          </span>
                        </div>
                        {sync.lastError && sync.state !== "syncing" && (
                          <p className="mt-2 text-xs text-red-600 dark:text-red-400">{sync.lastError}</p>
                        )}
                        {/* 2.48.0: what the five-minute timer has actually been
                            doing ON THIS COMPUTER. The line above is the last
                            sync of any kind, including ones marko pressed
                            himself - which is why it could read "synced an hour
                            ago" while the automatic one had been failing every
                            five minutes since. This is per-machine on purpose:
                            "is autosync alive here" is a question about here.
                            See lib/autoSyncLog.ts. */}
                        {liveOn && (
                          <button
                            type="button"
                            onClick={() => setShowDriveTools((v) => !v)}
                            className="mt-3 text-xs text-slate-500 underline-offset-2 hover:underline dark:text-slate-400"
                          >
                            {showDriveTools ? "Hide the advanced controls" : "Advanced - move a whole copy by hand"}
                          </button>
                        )}
                        {(!liveOn || showDriveTools) && (
                          <>
                        <AutoSyncHistory />
                        {/* 2.19.0: "Combine both" used to live only inside the
                            prompt that appears after a push is refused, so a
                            conflict recorded by a merge had no button at all -
                            the state said Conflict and nothing on screen
                            resolved it. */}
                        {sync.state === "conflict" && (
                          <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2.5 text-xs ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/25">
                            <p className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300">
                              <IconAlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              {/* 2.66.0: this said "nothing is replaced and nothing is deleted",
                                  which is not what the merge does. Since 2.20.0 it also removes rows
                                  the OTHER computer deleted, via migration 028's tombstones - that is
                                  what `MergeOutcome.totalDeleted` counts. Nothing you still have on
                                  both machines is touched, and that is the honest version. */}
                              Both computers hold changes the other hasn&apos;t seen. Combining brings the other
                              computer&apos;s records over and replaces nothing - but it does apply the deletions
                              you made there, so anything you deleted on the other computer goes here too.
                            </p>
                            <Button
                              variant="primary"
                              className="mt-2.5"
                              disabled={syncDisabled}
                              onClick={() => void doMergeBoth()}
                            >
                              {syncBusy === "merge" ? <Spinner className="h-4 w-4" /> : <IconRefresh className="h-4 w-4" />}
                              Combine both
                            </Button>
                          </div>
                        )}

                        {sync.remoteNewer && (
                          <p className="mt-3 flex items-start gap-1.5 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/25">
                            <IconAlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                            Your other computer has synced newer data. Sync down first, or anything you sync up from
                            here will replace it.
                          </p>
                        )}

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <Button
                            variant="primary"
                            disabled={syncDisabled}
                            onClick={() => {
                              // Remote unchanged since our last sync -> nothing of
                              // theirs to lose, so push. Remote moved -> ask.
                              if (sync.remoteNewer) setSyncChoice(true);
                              else void doSyncUp(false);
                            }}
                          >
                            {syncBusy !== null ? <Spinner className="h-4 w-4" /> : <IconRefresh className="h-4 w-4" />}
                            Sync
                          </Button>
                          <button
                            type="button"
                            onClick={() => setShowSyncAdvanced((v) => !v)}
                            className="text-xs text-slate-500 underline-offset-2 hover:underline dark:text-slate-400"
                          >
                            {showSyncAdvanced ? "Hide" : "Choose direction myself"}
                          </button>
                        </div>

                        {syncChoice && (
                          <div className="mt-3 rounded-lg bg-amber-50 px-3 py-2.5 text-xs ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:ring-amber-500/25">
                            <p className="flex items-start gap-1.5 text-amber-800 dark:text-amber-300">
                              <IconAlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                              Both sides may have changed. Combining keeps everything; the two below each throw one
                              side away.
                            </p>
                            <div className="mt-2.5 flex flex-wrap items-center gap-2">
                              <Button
                                variant="primary"
                                disabled={syncDisabled}
                                onClick={() => void doMergeBoth()}
                              >
                                {syncBusy === "merge" ? <Spinner className="h-4 w-4" /> : <IconRefresh className="h-4 w-4" />}
                                Combine both
                              </Button>
                              <Button
                                variant="secondary"
                                disabled={syncDisabled}
                                onClick={() => {
                                  setSyncChoice(false);
                                  void doSyncDown();
                                }}
                              >
                                <IconDownload className="h-4 w-4" />
                                Take theirs
                              </Button>
                              <Button
                                variant="secondary"
                                disabled={syncDisabled}
                                onClick={() => {
                                  setSyncChoice(false);
                                  void doSyncUp(false);
                                }}
                              >
                                <IconUpload className="h-4 w-4" />
                                Keep mine
                              </Button>
                              <button
                                type="button"
                                onClick={() => setSyncChoice(false)}
                                className="text-xs text-slate-500 hover:underline dark:text-slate-400"
                              >
                                Cancel
                              </button>
                            </div>
                          </div>
                        )}

                        {/* 2.16.0: what the last combine actually did. Kept on
                            screen rather than left in a toast, because the two
                            interesting numbers are the ones marko would
                            otherwise never see - records that arrived with a
                            code both computers had used, and records that
                            could not be added at all. */}
                        {mergeResult && (
                          <div className="mt-3 rounded-lg bg-slate-50 px-3 py-2.5 text-xs ring-1 ring-inset ring-slate-200 dark:bg-slate-800/60 dark:ring-slate-700">
                            <p className="font-medium text-slate-700 dark:text-slate-200">
                              Added {mergeResult.totalInserted} record{mergeResult.totalInserted === 1 ? "" : "s"} from
                              your other computer.
                            </p>
                            {/* 2.66.0: `totalDeleted` existed since 2.20.0 and was
                                rendered nowhere, so a merge could remove rows and the
                                result panel stayed quiet about it. */}
                            {mergeResult.totalDeleted > 0 && (
                              <p className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                                {mergeResult.totalDeleted} record{mergeResult.totalDeleted === 1 ? "" : "s"} removed
                                here because {mergeResult.totalDeleted === 1 ? "it was" : "they were"} deleted on your
                                other computer.
                              </p>
                            )}
                            {mergeResult.totalRenumbered > 0 && (
                              <p className="mt-1 text-slate-500 dark:text-slate-400">
                                {mergeResult.totalRenumbered} of them got a new code - both computers had already used
                                the one they arrived with. Their contents are unchanged.
                              </p>
                            )}
                            {mergeResult.totalIdentityClashes > 0 && (
                              <p className="mt-1.5 rounded bg-amber-50 px-2 py-1.5 text-amber-800 ring-1 ring-inset ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/25">
                                {mergeResult.totalIdentityClashes} record{mergeResult.totalIdentityClashes === 1 ? "" : "s"}{" "}
                                on your other computer could not be told apart from {mergeResult.totalIdentityClashes === 1 ? "one of" : "some of"}{" "}
                                yours, so {mergeResult.totalIdentityClashes === 1 ? "it" : "they"} did not come across.
                                Sync down on whichever computer is behind, then combine again.
                              </p>
                            )}
                            {mergeResult.totalSkipped > 0 && (
                              <>
                                <p className="mt-1 text-amber-700 dark:text-amber-400">
                                  {mergeResult.totalSkipped} could not be added:
                                </p>
                                <ul className="mt-1 list-disc pl-4 text-slate-500 dark:text-slate-400">
                                  {mergeResult.skipReasons.map((r) => (
                                    <li key={r}>{r}</li>
                                  ))}
                                </ul>
                              </>
                            )}
                            <p className="mt-1.5 break-all text-slate-500 dark:text-slate-400">
                              Your data from before this was saved to {mergeResult.safetyBackupPath} - it is also in
                              Restore points below.
                            </p>
                          </div>
                        )}

                        {/* 2.20.0: the merge already said what it did, but the
                            report left with the toast. Three entries is
                            enough to trust it without turning the card into a
                            log viewer. */}
                        {mergeHistory.length > 0 && (
                          <div className="mt-3 border-t border-slate-100 pt-3 dark:border-slate-800">
                            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                              What came from your other computer
                            </p>
                            <ul className="mt-1.5 space-y-1">
                              {mergeHistory.slice(0, 3).map((e) => (
                                <li key={e.at} className="text-xs text-slate-500 dark:text-slate-400">
                                  <span className="text-slate-500 dark:text-slate-400">{formatDateTime(e.at)}</span>
                                  {" - "}
                                  {e.changed.length === 0 && e.deleted === 0
                                    ? "nothing new"
                                    : e.changed
                                        .map((c) =>
                                          [
                                            c.inserted > 0 ? `${c.inserted} ${c.table.replace(/_/g, " ")}` : null,
                                            c.deleted > 0 ? `${c.deleted} ${c.table.replace(/_/g, " ")} removed` : null,
                                          ]
                                            .filter(Boolean)
                                            .join(", "),
                                        )
                                        .join(", ")}
                                  {e.renumbered > 0 ? ` (${e.renumbered} renumbered)` : ""}
                                  {e.skipped > 0 ? ` (${e.skipped} skipped)` : ""}
                                </li>
                              ))}
                            </ul>
                          </div>
                        )}

                        {showSyncAdvanced && (
                          <div className="mt-3 flex flex-wrap items-center gap-2">
                            <Button variant="secondary" disabled={syncDisabled} onClick={() => doSyncUp(false)}>
                              {syncBusy === "up" ? <Spinner className="h-4 w-4" /> : <IconUpload className="h-4 w-4" />}
                              Sync up
                            </Button>
                            <Button variant="secondary" disabled={syncDisabled} onClick={doSyncDown}>
                              {syncBusy === "down" ? <Spinner className="h-4 w-4" /> : <IconDownload className="h-4 w-4" />}
                              Sync down
                            </Button>
                          </div>
                        )}

                          </>
                        )}

                        {syncError && (
                          <div className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700 ring-1 ring-inset ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/25">
                            <p className="whitespace-pre-line">{syncError}</p>
                            {enableApiUrl(syncError) && (
                              <Button
                                variant="secondary"
                                size="sm"
                                className="mt-2"
                                onClick={() => openUrl(enableApiUrl(syncError)!)}
                              >
                                <IconLink className="h-3.5 w-3.5" /> Open Google settings
                              </Button>
                            )}
                          </div>
                        )}

                        <dl className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                          <div className="flex justify-between gap-3">
                            <dt className="text-slate-500 dark:text-slate-400">Last synced from this computer</dt>
                            <dd className="text-slate-800 dark:text-slate-200">
                              {sync.lastSyncAt ? formatDateTime(sync.lastSyncAt) : "Never"}
                            </dd>
                          </div>
                          <div className="flex justify-between gap-3">
                            <dt className="text-slate-500 dark:text-slate-400">Copy in Drive last changed</dt>
                            <dd className="text-slate-800 dark:text-slate-200">
                              {sync.remoteModifiedAt ? formatDateTime(sync.remoteModifiedAt) : "Nothing there yet"}
                            </dd>
                          </div>
                        </dl>

                        <p className="mt-3 text-[11px] text-slate-500 dark:text-slate-400">
                          {liveOn
                            ? "Taking a copy from Drive replaces this computer's data and pauses live sync here. A backup is taken first."
                            : "Replaces this computer's data. A backup is taken first."}
                        </p>
                      </>
                    )}
                  </>
                )}
                </div>
              </Card>

              <Card className="p-5">
                <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Backup &amp; restore</h3>
                <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                  This database lives only on this device.
                </p>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" disabled={busyAction === "backup"} onClick={doBackup}>
                    {busyAction === "backup" ? <Spinner className="h-4 w-4" /> : <IconDatabase className="h-4 w-4" />}
                    Backup database...
                  </Button>
                  <Button variant="secondary" disabled={busyAction === "restore"} onClick={pickRestoreFile}>
                    {busyAction === "restore" ? <Spinner className="h-4 w-4" /> : <IconUpload className="h-4 w-4" />}
                    Restore from backup...
                  </Button>
                </div>

                {/* 2.20.0: the only copy of this database that is NOT on this
                    machine is the file in Drive, and every sync overwrites it -
                    so a bad day that got pushed had nowhere to be undone from.
                    Drive has been keeping a revision of every upload all
                    along; this just asks for the list. Not loaded with the
                    section: it is a network call, and only wanted when marko
                    is actually looking for a version to go back to. */}
                <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                  <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    Earlier versions in Google Drive
                  </p>
                  <p className="mb-2 mt-1 text-xs text-slate-500 dark:text-slate-400">
                    Restoring replaces this computer&apos;s data. A backup is taken first.
                  </p>
                  {revisions.length === 0 ? (
                    <Button variant="secondary" size="sm" disabled={revisionsBusy} onClick={loadRevisions}>
                      {revisionsBusy ? <Spinner className="h-4 w-4" /> : <IconRefresh className="h-4 w-4" />}
                      Show versions in Drive
                    </Button>
                  ) : (
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                      {/* 2.25.0: same two-then-more rule the restore points
                          below already follow. Google can hold a lot of
                          revisions and every row looks identical, so the one
                          worth restoring - the most recent - was buried. */}
                      {(revisionsExpanded ? revisions : revisions.slice(0, RESTORE_POINTS_COLLAPSED)).map((r) => (
                        <li key={r.id} className="flex flex-wrap items-center gap-2 py-2">
                          <span className="text-sm text-slate-700 dark:text-slate-300">
                            {r.modifiedAt ? formatDateTime(r.modifiedAt) : r.id}
                          </span>
                          {r.isCurrent && <Badge tone="paid">in Drive now</Badge>}
                          {r.sizeBytes !== null && (
                            <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                              {(r.sizeBytes / 1024 / 1024).toFixed(1)} MB
                            </span>
                          )}
                          <Button
                            variant="secondary"
                            size="sm"
                            className="ml-auto"
                            disabled={busyAction === "restore" || syncDisabled}
                            onClick={() => setConfirmRestoreRevision(r)}
                          >
                            Restore this
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                  {revisions.length > 0 && (
                    <div className="mt-2 flex flex-wrap items-center gap-3">
                      {revisions.length > RESTORE_POINTS_COLLAPSED && (
                        <button
                          type="button"
                          onClick={() => setRevisionsExpanded((v) => !v)}
                          className="text-xs font-medium text-brand-600 underline-offset-2 hover:underline dark:text-brand-400"
                        >
                          {revisionsExpanded
                            ? "Show fewer"
                            : `Show ${revisions.length - RESTORE_POINTS_COLLAPSED} more`}
                        </button>
                      )}
                      {/* Puts the list away entirely, back to the button that
                          fetched it. Marko asked for this explicitly: "Show
                          fewer" still leaves two rows on screen forever. */}
                      <button
                        type="button"
                        onClick={() => {
                          setRevisions([]);
                          setRevisionsExpanded(false);
                        }}
                        className="text-xs font-medium text-slate-400 underline-offset-2 hover:underline dark:text-slate-500"
                      >
                        Hide
                      </button>
                    </div>
                  )}
                </div>

                {/* 2.14.0: the way back from a sync that turned out to be the
                    wrong one. These files are not new - every destructive
                    restore, cloud-sync downloads included, has always taken
                    one before overwriting anything. Until now the only place
                    their path appeared was a toast that disappears. Listing
                    them creates nothing and deletes nothing. */}
                {restorePoints.length > 0 && (
                  <div className="mt-4 border-t border-slate-100 pt-3 dark:border-slate-800">
                    <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                      Restore points
                    </p>
                    <p className="mb-1 mt-1 text-xs text-slate-500 dark:text-slate-400">
                      Taken before anything replaced your data. Newest first, and undoable.
                    </p>
                    <ul className="divide-y divide-slate-100 dark:divide-slate-800">
                      {(restoreExpanded ? restorePoints : restorePoints.slice(0, RESTORE_POINTS_COLLAPSED)).map((rp) => {
                        const note = changeNote(rp);
                        return (
                          <li key={rp.path} className="py-2">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm text-slate-700 dark:text-slate-300">
                                {rp.createdAt ? formatDateTime(rp.createdAt) : rp.fileName}
                              </span>
                              <Badge tone={rp.source === "sync" ? "listed" : "available"}>
                                {rp.source === "sync" ? "before sync down" : "before restore"}
                              </Badge>
                              <span className="text-xs tabular-nums text-slate-500 dark:text-slate-400">
                                {(rp.sizeBytes / 1024 / 1024).toFixed(1)} MB
                              </span>
                              <Button
                                variant="secondary"
                                size="sm"
                                className="ml-auto"
                                disabled={busyAction === "restore"}
                                onClick={() => restoreFromPoint(rp.path)}
                              >
                                Restore this
                              </Button>
                            </div>
                            {note && (
                              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{note}</p>
                            )}
                          </li>
                        );
                      })}
                    </ul>
                    {restorePoints.length > RESTORE_POINTS_COLLAPSED && (
                      <div className="mt-2 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => setRestoreExpanded((v) => !v)}
                          className="text-xs font-medium text-brand-600 underline-offset-2 hover:underline dark:text-brand-400"
                        >
                          {restoreExpanded
                            ? "Show fewer"
                            : `Show ${restorePoints.length - RESTORE_POINTS_COLLAPSED} more`}
                        </button>
                        {restoreExpanded && (
                          <button
                            type="button"
                            onClick={() => setRestoreExpanded(false)}
                            className="text-xs font-medium text-slate-400 underline-offset-2 hover:underline dark:text-slate-500"
                          >
                            Hide
                          </button>
                        )}
                      </div>
                    )}
                  </div>
                )}
                {appInfo && (
                  <p className="mt-4 break-all text-xs text-slate-500 dark:text-slate-400">
                    {/* 2.0.72: signed-in email shown alongside the path now
                        that different accounts can have entirely different
                        files - see lib/auth.tsx's `switchDatabaseFor`. */}
                    Database file ({user?.email}): <span className="font-mono">{appInfo.dbPath}</span>
                  </p>
                )}
              </Card>
              </SettingsGroup>
              )}
            </div>
          )}

          {sec === "support" && <SupportCards />}

          {sec === "integrations" && (
            <div className="grid grid-cols-1 gap-6 lg:max-w-6xl">
              {/* 2.84.0: two groups, not four loose cards. The sign-in card
                  and both sheet cards are ONE integration - a Google account
                  with two sheets under it - and each was showing its own
                  "Connected" badge, so the page read as three services. The
                  API key is genuinely a second, unrelated one. Only wrappers
                  were added; every card below is untouched. */}
              {/* 2.118.0: the Google account and the sheets are connected on the
                  computer, which syncs them. */}
              {IS_PHONE ? (
                <SettingsGroup title="Google Sheets" hint="One Google account, and the sheets it syncs with.">
                  <Card className="p-5">
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Google Sheets sync runs in TIQR on the computer. What it brings in reaches this phone through
                      live sync.
                    </p>
                  </Card>
                </SettingsGroup>
              ) : (
              <SettingsGroup
                title="Google Sheets"
                hint="One Google account, and the sheets it syncs with."
              >
              <GoogleSignInCard onChange={setGoogleStatus} />
              {/* 2.0.16: Pulls and Orders & Sales side by side (marko's own
                  request) now that Sign in with Google always sits above
                  both, full width - was a single stacked column. */}
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                <SheetsConnectionCard
                  dataSource="pulls"
                  label="Pulls"
                  googleStatus={googleStatus}
                  onSync={api.syncPulls}
                  syncDescription={`"Sync now" reads the sheet and creates/updates matching pulls in the app - it never writes your data back to the sheet yet, except its own row IDs.`}
                  onPush={api.pushPulls}
                  pushDescription={`"Push to sheet" is the other direction: brand-new pulls you added in the app become new rows, and changes to an already-synced pull are written back cell by cell - but only when the sheet itself hasn't changed that row since the last sync (if it has, the row is reported so you can "Sync now" first, then push again).`}
                  onSetup={api.setupPullsSheet}
                  setupDescription={`For a sheet you connected above that's still completely blank: writes the correct header row for you, exactly as "Create a new sheet for me" below would - use this instead when you already have the specific sheet/tab you want to keep using, just empty. Also (re-)applies the Platform/Transfer dropdowns below right away, same as Sync now/Push to sheet already do.`}
                  onCreate={api.createPullsSheet}
                />
                {/* 2.0.8: one row = one order (marko's own choice) - creates the
                    order and all its tickets from the sheet's first batch of
                    columns. 2.0.9: "Create a new sheet for me" added
                    (onCreate) - mirrors Pulls' own from-scratch setup, for
                    anyone who doesn't already have a real sheet like marko's.
                    2.0.10: "Sales sync" (secondarySync) reads the sheet's
                    SECOND batch of columns (same rows, same connection - marko
                    only ever connects this sheet once) and records a sale for
                    every ticket an already-synced row's order hasn't sold yet -
                    see commands/orders_sheet_sync.rs's module doc comment.
                    2.0.12: renamed from "Orders & Tickets" to "Orders & Sales"
                    (marko's own request) - purely the on-screen label; the
                    data_source key ("orders"), and every already-connected
                    sheet, are untouched. */}
                <SheetsConnectionCard
                  dataSource="orders"
                  label="Orders & Sales"
                  googleStatus={googleStatus}
                  onSync={api.syncOrders}
                  syncLabel="Order sync"
                  syncDescription={`"Order sync" reads the sheet and creates a new order (with its tickets) for every row it hasn't seen before - it never edits an order once created, and never writes your data back to the sheet except its own row IDs. Add new rows any time and sync again.`}
                  secondarySync={{
                    label: "Sales sync",
                    description:
                      "Reads the SAME sheet's second batch of columns and records a sale for every ticket that isn't sold yet on a row Order sync already created - creation-only, same as Order sync: once a ticket has an active sale, later syncs leave it completely alone.",
                    run: api.syncSales,
                  }}
                  onPush={api.pushOrders}
                  pushLabel="Push orders"
                  pushDescription="Adds brand-new orders you created in the app as new rows in the sheet - append-only, an order that's already in the sheet is never edited here again (its costs are already split across its tickets, so that stays a change you make by hand)."
                  secondaryPush={{
                    label: "Push sales",
                    description:
                      "Fills in the SAME row's Site Listed/Payout/Status/Payout status/paid-by columns (and pull/who pulled/how much pull, from a linked received pull) once every ticket on that order has sold the same way - but only into cells that are still completely blank, so it never overwrites anything already in the sheet. One exception: once every ticket on an order has been refunded in the app, this clears that same row's sale columns back to blank instead, since a refunded ticket is no longer an active sale - keeps the Summary block below from counting it forever.",
                    run: api.pushSales,
                  }}
                  forcePush={{
                    label: "Fix sync",
                    description:
                      'For a sale that should have pushed already (e.g. via "Push sales" above) but didn\'t. Unlike that button, this one CAN overwrite a cell that already has something in it, replacing it with what the app currently has for that order - but only cells whose current text actually disagrees with a value the app actually has; a cell the app has no data for (e.g. no platform recorded) is always left exactly as-is, never blanked, and an already-correct cell is left alone too - so clicking this again is always safe. Also clears a refunded order\'s stale row the same way "Push sales" does (see that button\'s own description). Never touches Total Purchase Price, currency, or the sheet\'s dropdowns/formulas - only "Push sales"\' own columns.',
                    confirmMessage:
                      'This can overwrite Site Listed / Payout / Status / Delivery status / Payout status / sale date / paid-by / pull cells that already have something in them, replacing it with what the app currently has for that order (blanking them if the order has since been fully refunded) - unlike "Push sales", which only ever fills in blank cells. It will never blank a cell the app itself has no data for, and never touches Total Purchase Price, currency, or the sheet\'s dropdowns/formulas. Use this when a sale (or received pull) you know is correct in the app didn\'t make it into the sheet. Continue?',
                    run: api.forcePushSales,
                  }}
                  onSetup={api.setupOrdersSheet}
                  setupDescription="For a sheet you connected above that's still completely blank: writes the correct header row for you, then immediately sets up its dropdowns and Revenue/Profit formulas - the same structure Order sync/Sales sync/Push orders/Push sales already keep up to date, applied right away instead of waiting for one of those."
                  onCreate={api.createOrdersSheet}
                />
              </div>
              </SettingsGroup>
              )}

              {/* 2.1.6: standalone - not a Google Sheets thing at all, but
                  "integrations" is the closest existing home (connecting an
                  optional external service) and a whole new top-level
                  section for one API-key field felt like more navigation
                  than marko needs. See AnthropicApiKeyCard's own doc
                  comment.
                  2.84.0: that reasoning is now said on the page itself
                  instead of only in this comment - its own group, so it
                  cannot be mistaken for part of the Google block above. */}
              <SettingsGroup title="AI" hint="Optional. Your own Anthropic key, used by the AI import.">
                <AnthropicApiKeyCard />
              </SettingsGroup>

              {/* 2.99.0: its own group - it is a separate service with its
                  own credentials, not part of the Google block or the key
                  above. See DiscordCard's own comment for why its settings
                  are stored with Notifications. */}
              <SettingsGroup title="Discord" hint="Optional. Post alerts into Discord channels.">
                <DiscordCard />
              </SettingsGroup>

              {/* 2.118.0: the mailboxes Scrape codes reads presale codes from. */}
              {!IS_PHONE && (
                <SettingsGroup title="Scrape codes" hint="Mailboxes TIQR reads presale codes from - read only, over IMAP.">
                  <ScrapeMailboxesCard />
                </SettingsGroup>
              )}

              {/* 2.117.0: this TIQR's screens in a browser - on for the
                  computer that stays on (the server), off everywhere else.
                  2.118.0: nothing to serve from a phone. */}
              {!IS_PHONE && (
                <SettingsGroup title="Web access" hint="Optional. Use TIQR in a browser, your iPhone too, through this computer.">
                  <WebAccessCard />
                </SettingsGroup>
              )}

              {/* 2.109.0: MOVED. marko: "tie nastavenia ktore si dal do
                  integrations ku mailu tak odstran a presun ich do tych
                  settings v maily samotnom v zlozke".
                  A pointer rather than nothing: a section that silently
                  disappears is indistinguishable from a feature that was
                  taken away, and he would look here first. */}
              <SettingsGroup title="Email" hint="Connect a mailbox and set up rules inside Mail.">
                <Card className="p-5">
                  <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Email</h3>
                  <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                    Everything about your mailbox - connecting it, the senders TIQR watches, your own rules and
                    filter - now lives in Mail, under <strong>Settings</strong> at the bottom of the folder list.
                  </p>
                  <Link to="/mail">
                    <Button variant="secondary">Open Mail</Button>
                  </Link>
                </Card>
              </SettingsGroup>
            </div>
          )}

          {sec === "notifications" && (
            <div className="lg:max-w-2xl">
              <NotificationsCard />
            </div>
          )}

          {/* 2.118.0: TIQR on a phone is the site itself - the newest version
              comes with it each time it opens. */}
          {sec === "software" && IS_PHONE && (
            <Card className="p-5 lg:max-w-xl">
              <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Software updates</h3>
              <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                TIQR on this phone updates itself: it opens with the newest version each time. Nothing to install.
              </p>
              <dl className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400">Current version</dt>
                  <dd className="font-medium tabular-nums text-slate-800 dark:text-slate-200">
                    {appInfo ? `v${appInfo.version}` : "-"}
                  </dd>
                </div>
              </dl>
            </Card>
          )}
          {sec === "software" && !IS_PHONE && (
            <Card className="p-5 lg:max-w-xl">
              <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Software updates</h3>
              <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                Checks GitHub for a newer signed release. Nothing downloads until you approve it, and everything
                still works fully offline either way.
              </p>

              {installing ? (
                // 2.0.39: full-screen branded takeover (marko asked for a
                // real "screen" here, not just this card's own progress bar)
                // - see UpdateOverlay.tsx. Still driven by the exact same
                // `installing`/`available`/`installProgress` state as before,
                // untouched - only the presentation moved out of this card.
                <UpdateOverlay version={available?.version} progress={installProgress} />
              ) : available ? (
                <div>
                  <p className="mb-1 text-sm font-medium text-slate-800 dark:text-slate-200">Version {available.version} is available</p>
                  {available.body && <p className="mb-3 whitespace-pre-line text-xs text-slate-500 dark:text-slate-400">{available.body}</p>}
                  <Button variant="primary" onClick={doInstallUpdate}>
                    <IconDownload className="h-4 w-4" /> Download &amp; install
                  </Button>
                </div>
              ) : (
                <div className="flex flex-wrap items-center gap-3">
                  <Button variant="secondary" disabled={updateChecking} onClick={doCheckForUpdate}>
                    {updateChecking ? <Spinner className="h-4 w-4" /> : null}
                    {updateChecking ? "Checking..." : "Check for updates"}
                  </Button>
                  {updateChecked && !updateError && <span className="text-xs text-slate-500 dark:text-slate-400">You're on the latest version.</span>}
                </div>
              )}
              {updateError && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{updateError}</p>}

              {/* 2.11.0: marko's "Update center" - current / latest / last
                  checked, all read from state that already exists. `latest`
                  is only ever a version this app really heard back from
                  GitHub: with no update available the latest version IS the
                  current one, and before any check has completed it is shown
                  as unknown rather than guessed. */}
              <dl className="mt-4 space-y-1.5 border-t border-slate-100 pt-3 text-xs dark:border-slate-800">
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400">Current version</dt>
                  <dd className="font-medium tabular-nums text-slate-800 dark:text-slate-200">
                    {appInfo ? `v${appInfo.version}` : "-"}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400">Latest version</dt>
                  <dd className="font-medium tabular-nums text-slate-800 dark:text-slate-200">
                    {available
                      ? `v${available.version}`
                      : updateChecked && appInfo
                        ? `v${appInfo.version}`
                        : "Not checked yet"}
                  </dd>
                </div>
                <div className="flex justify-between gap-3">
                  <dt className="text-slate-500 dark:text-slate-400">Last checked</dt>
                  <dd className="text-slate-800 dark:text-slate-200">
                    {lastCheckedLabel}
                  </dd>
                </div>
              </dl>
            </Card>
          )}

          {/* Real Firebase auth as of 2.0.45 (email/password) and 2.0.46
              (Google) - see lib/auth.tsx's own doc comment. (This comment
              used to say "placeholder auth, not real Firebase yet" - that
              was true back in 2.0.44 Phase 1 and went stale; caught while
              touching this section for 2.0.48.) */}
          {sec === "account" && (
            <Card className="p-5 lg:max-w-xl">
              <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Your profile</h3>
              {/* 2.0.48: this caption used to sit under the sidebar profile
                  widget (Layout.tsx) instead - marko wanted it off the
                  sidebar (shown on every page, all the time) and moved to
                  the one place someone would actually go looking for it. */}
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">Local-first &middot; your data stays on this device</p>
              <div className="space-y-3">
                <Field label="Name">
                  <Input value={accountName} onChange={(e) => setAccountName(e.target.value)} placeholder="Your name" />
                </Field>
                <Field
                  label="Email"
                  hint={user?.provider === "google" ? "Signed in with Google" : "Signed in with email and password"}
                >
                  <Input value={user?.email ?? ""} disabled />
                </Field>
                <Button
                  variant="primary"
                  disabled={!accountName.trim() || accountName.trim() === user?.name || savingName}
                  onClick={async () => {
                    setSavingName(true);
                    try {
                      await updateName(accountName.trim());
                      toast.success("Profile updated.");
                    } catch (err) {
                      toast.error(firebaseAuthErrorMessage(err));
                    } finally {
                      setSavingName(false);
                    }
                  }}
                >
                  {savingName ? <Spinner className="h-4 w-4" /> : "Save"}
                </Button>
              </div>

              <div className="mt-6 border-t border-slate-100 pt-4 dark:border-slate-800">
                <Button
                  variant="danger"
                  disabled={loggingOut}
                  onClick={async () => {
                    setLoggingOut(true);
                    try {
                      await logout();
                    } catch {
                      toast.error("Couldn't log out - try again.");
                      setLoggingOut(false);
                    }
                  }}
                >
                  {loggingOut ? <Spinner className="h-4 w-4" /> : <IconLogOut className="h-4 w-4" />} Log out
                </Button>
              </div>
            </Card>
          )}
        </div>
      </div>

      <CsvImportModal open={importOpen} onClose={() => setImportOpen(false)} onImported={reload} />

      <ExportPickerModal open={!!exportConfig} config={exportConfig} onClose={() => setExportConfig(null)} />

      <ConfirmDialog
        open={confirmOverwrite}
        title="Overwrite your other computer's data?"
        message={
          <>
            Your other computer has synced newer data than this one has seen. Syncing up now replaces it with what is
            on this computer, and that cannot be undone from here.
            <br />
            <br />
            If you are not sure, cancel and sync down instead.
          </>
        }
        confirmLabel="Overwrite anyway"
        danger
        busy={syncBusy === "up"}
        onConfirm={() => doSyncUp(true)}
        onCancel={() => setConfirmOverwrite(false)}
      />

      <ConfirmDialog
        open={!!confirmRestorePath}
        title="Restore this backup?"
        message={
          <>
            {/* 2.0.72: names the signed-in account explicitly, now that more
                than one account's data can exist on this computer - a second
                account restoring a backup file that happens to belong to a
                different account would otherwise be an easy mistake to make,
                since this dialog used to only ever mean "your one and only
                database." */}
            <b>{user?.email ?? "This account"}'s current data will be replaced</b> with the contents of{" "}
            <span className="break-all font-mono text-xs">{confirmRestorePath}</span>. The app will relaunch
            automatically. This cannot be undone — make sure this backup file actually belongs to{" "}
            {user?.email ?? "this account"} before continuing.
          </>
        }
        confirmLabel="Restore & relaunch"
        danger
        busy={busyAction === "restore"}
        onCancel={() => setConfirmRestorePath(null)}
        onConfirm={doRestore}
      />

      {/* 2.66.0: until now this path replaced the whole database and
          relaunched 900ms later off a single click, with nothing but a
          caption above the list to warn about it - while the file restore
          right beside it had always asked. Same consequence, same question. */}
      <ConfirmDialog
        open={!!confirmRestoreRevision}
        title="Restore this cloud version?"
        message={
          <>
            <b>Everything on this computer will be replaced</b> with the copy Drive held on{" "}
            {confirmRestoreRevision?.modifiedAt
              ? formatDateTime(confirmRestoreRevision.modifiedAt)
              : "that date"}
            . Anything you have done since then and not synced up survives only in the safety copy TIQR takes
            first - it shows up under Restore points. The app relaunches automatically.
          </>
        }
        confirmLabel="Restore & relaunch"
        danger
        busy={busyAction === "restore"}
        onCancel={() => setConfirmRestoreRevision(null)}
        onConfirm={() => {
          if (confirmRestoreRevision) void doRestoreRevision(confirmRestoreRevision);
        }}
      />

      <ConfirmDialog
        open={!!confirmDeletePlatform}
        title="Remove this platform?"
        message={
          <>
            Removes <b>{confirmDeletePlatform?.name}</b> from the platform list. Any existing orders/sales that
            used it keep their cost/revenue amounts - they just lose the platform label.
          </>
        }
        confirmLabel="Remove platform"
        danger
        busy={deletingLookup}
        onCancel={() => setConfirmDeletePlatform(null)}
        onConfirm={async () => {
          if (!confirmDeletePlatform) return;
          setDeletingLookup(true);
          try {
            await api.deletePlatform(confirmDeletePlatform.id);
            setConfirmDeletePlatform(null);
            reload();
          } catch (e) {
            toast.error(errMsg(e));
          } finally {
            setDeletingLookup(false);
          }
        }}
      />

      <ConfirmDialog
        open={!!confirmDeleteCategory}
        title="Remove this category?"
        message={
          <>
            Removes <b>{confirmDeleteCategory?.name}</b> from the category list. Any events tagged with it lose the
            category label - their orders, tickets, sales and money figures are completely unaffected.
          </>
        }
        confirmLabel="Remove category"
        danger
        busy={deletingLookup}
        onCancel={() => setConfirmDeleteCategory(null)}
        onConfirm={async () => {
          if (!confirmDeleteCategory) return;
          setDeletingLookup(true);
          try {
            await api.deleteEventCategory(confirmDeleteCategory.id);
            setConfirmDeleteCategory(null);
            reload();
          } catch (e) {
            toast.error(errMsg(e));
          } finally {
            setDeletingLookup(false);
          }
        }}
      />

      <ConfirmDialog
        open={!!confirmDeleteFinanceCategory}
        title="Remove this category?"
        message={
          <>
            Removes <b>{confirmDeleteFinanceCategory?.name}</b> from the Finance category list. Any entries using it
            keep their amount and date - they just lose the category label.
          </>
        }
        confirmLabel="Remove category"
        danger
        busy={deletingLookup}
        onCancel={() => setConfirmDeleteFinanceCategory(null)}
        onConfirm={async () => {
          if (!confirmDeleteFinanceCategory) return;
          setDeletingLookup(true);
          try {
            await api.deleteFinanceCategory(confirmDeleteFinanceCategory.id);
            setConfirmDeleteFinanceCategory(null);
            reload();
          } catch (e) {
            toast.error(errMsg(e));
          } finally {
            setDeletingLookup(false);
          }
        }}
      />

    </div>
  );
}

/** 1.9.3: one of the two platform lists (Purchase / Selling) on the Lookups
 * page - same list backs both, filtered by `kind` (a "both"-tagged platform
 * appears in both, by design). Owns its own "add" input state since the two
 * lists are otherwise independent of each other. The per-row Select lets an
 * existing platform be re-tagged after the fact (mainly useful right after
 * upgrading: every platform created before 1.9.3 defaulted to "both" and so
 * starts out in both lists, until re-tagged here). */
/** 2.0.73: a small "(i)" glyph that carries a longer explanation as a native
 * hover tooltip (plain `title` attribute - every browser/webview already
 * knows how to show this, no extra tooltip library needed for one line of
 * text). Lets a heading stay explained without a permanent paragraph of text
 * underneath it - see Settings -> Lookups for where this replaced one. */
/** 2.84.0: a titled group of Settings cards.
 *
 *  Settings' longest sections stack four or five full-width cards in one
 *  column with nothing saying which belong together. On Integrations that
 *  read as four separate services when it is really two - a Google account
 *  with two sheets under it, plus an unrelated API key. On Data it put the
 *  everyday tools and the things that can overwrite the database in one
 *  undifferentiated run.
 *
 *  This adds the sentence those columns were missing and nothing else: a
 *  heading, an optional line under it, and the cards unchanged beneath. No
 *  card's own markup, controls or behaviour is touched by it.
 */
function SettingsGroup({
  title,
  hint,
  children,
}: {
  title: string;
  hint?: string;
  children: ReactNode;
}) {
  return (
    <section className="grid grid-cols-1 gap-4">
      <div>
        <h2 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{title}</h2>
        {hint && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{hint}</p>}
      </div>
      {children}
    </section>
  );
}

function InfoHint({ text }: { text: string }) {
  return (
    <span title={text} className="inline-flex cursor-help text-slate-300 dark:text-slate-600">
      <IconInfo className="h-3.5 w-3.5" />
    </span>
  );
}

function PlatformList({
  heading,
  kind,
  platforms,
  onAdd,
  onDelete,
  onChangeKind,
}: {
  heading: string;
  kind: "purchase" | "sale";
  platforms: Platform[];
  onAdd: (name: string, kind: "purchase" | "sale") => void;
  onDelete: (platform: Platform) => void;
  onChangeKind: (platform: Platform, kind: "purchase" | "sale" | "both") => void;
}) {
  const [value, setValue] = useState("");
  const visible = platforms.filter((p) => p.kind === kind || p.kind === "both");

  const add = () => {
    if (!value.trim()) return;
    onAdd(value.trim(), kind);
    setValue("");
  };

  return (
    <div>
      <h4 className="mb-2 section-title">{heading}</h4>
      <div className="mb-2 flex gap-2">
        <Input
          placeholder="e.g. Ticketmaster"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <Button onClick={add}>Add</Button>
      </div>
      {/* 2.2.2: was max-h-56 (a fixed 224px, ~4-5 rows) regardless of the
          Modal's own much larger max-h-[75vh] cap - marko has 15+ platforms
          and had to scroll constantly. max-h-[60vh] scales with the window
          instead, same fix applied identically to all 3 lookup lists. */}
      <ul className="max-h-[60vh] divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto rounded-lg border border-slate-100 dark:border-slate-800">
        {visible.length === 0 && <li className="p-3 text-sm text-slate-500 dark:text-slate-400">No platforms yet</li>}
        {visible.map((p) => (
          <li key={p.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="truncate">{p.name}</span>
            <div className="flex shrink-0 items-center gap-2">
              <div className="w-[112px]">
                <Select value={p.kind} onChange={(e) => onChangeKind(p, e.target.value as "purchase" | "sale" | "both")}>
                  <option value="purchase">Purchase only</option>
                  <option value="sale">Selling only</option>
                  <option value="both">Both</option>
                </Select>
              </div>
              <button
                className="text-slate-300 dark:text-slate-600 hover:text-red-600 dark:hover:text-red-400"
                title="Remove"
                onClick={() => onDelete(p)}
              >
                <IconTrash className="h-4 w-4" />
              </button>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 2.0.27: Settings -> Lookups' Event Categories list - one list (unlike
 * PlatformList above, a category has no Purchase/Selling "kind" split).
 * Shows each category's already-assigned color as a small swatch next to
 * its name (a full EventCategoryBadge here would just repeat the name
 * that's already the row's own text, e.g. "Concert [Concert]") - see
 * EventCategorySwatch (EventCategoryBadge.tsx). */
function EventCategoryList({
  categories,
  onAdd,
  onDelete,
}: {
  categories: EventCategory[];
  onAdd: (name: string) => void;
  onDelete: (category: EventCategory) => void;
}) {
  const [value, setValue] = useState("");

  const add = () => {
    if (!value.trim()) return;
    onAdd(value.trim());
    setValue("");
  };

  return (
    <div>
      <div className="mb-2 flex gap-2">
        <Input
          placeholder="e.g. Football"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <Button onClick={add}>Add</Button>
      </div>
      {/* 2.2.2: was max-h-56 (a fixed 224px, ~4-5 rows) regardless of the
          Modal's own much larger max-h-[75vh] cap - marko has 15+ platforms
          and had to scroll constantly. max-h-[60vh] scales with the window
          instead, same fix applied identically to all 3 lookup lists. */}
      <ul className="max-h-[60vh] divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto rounded-lg border border-slate-100 dark:border-slate-800">
        {categories.length === 0 && <li className="p-3 text-sm text-slate-500 dark:text-slate-400">No categories yet</li>}
        {categories.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <EventCategorySwatch colorSlot={c.colorSlot} />
              <span className="truncate">{c.name}</span>
            </span>
            <button
              className="shrink-0 text-slate-300 dark:text-slate-600 hover:text-red-600 dark:hover:text-red-400"
              title="Remove"
              onClick={() => onDelete(c)}
            >
              <IconTrash className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

/** 2.0.83: one of the two Finance category lists (Expense/Income) - same
 * "one list filtered by kind, own add-input state" shape as `PlatformList`
 * above (kind = 'purchase'/'sale' there, 'expense'/'income' here), with
 * `EventCategoryList`'s swatch-next-to-name display (a category's color is
 * assigned automatically, nothing to pick here either). A category tagged
 * 'both' would appear in both lists, same as a 'both' platform does -
 * nothing in the starter set (migrations/015_finance.sql) uses it, and this
 * form itself only ever creates 'expense'/'income' (not 'both') to keep the
 * two-list UI simple - the 'both' kind stays fully supported by the schema
 * and backend either way. */
function FinanceCategoryList({
  heading,
  kind,
  categories,
  onAdd,
  onDelete,
}: {
  heading: string;
  kind: "expense" | "income";
  categories: FinanceCategory[];
  onAdd: (name: string, kind: "expense" | "income") => void;
  onDelete: (category: FinanceCategory) => void;
}) {
  const [value, setValue] = useState("");
  const visible = categories.filter((c) => c.kind === kind || c.kind === "both");

  const add = () => {
    if (!value.trim()) return;
    onAdd(value.trim(), kind);
    setValue("");
  };

  return (
    <div>
      <h4 className="mb-2 section-title">{heading}</h4>
      <div className="mb-2 flex gap-2">
        <Input
          placeholder="e.g. Transport"
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && add()}
        />
        <Button onClick={add}>Add</Button>
      </div>
      {/* 2.2.2: was max-h-56 (a fixed 224px, ~4-5 rows) regardless of the
          Modal's own much larger max-h-[75vh] cap - marko has 15+ platforms
          and had to scroll constantly. max-h-[60vh] scales with the window
          instead, same fix applied identically to all 3 lookup lists. */}
      <ul className="max-h-[60vh] divide-y divide-slate-100 dark:divide-slate-800 overflow-y-auto rounded-lg border border-slate-100 dark:border-slate-800">
        {visible.length === 0 && <li className="p-3 text-sm text-slate-500 dark:text-slate-400">No categories yet</li>}
        {visible.map((c) => (
          <li key={c.id} className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
            <span className="flex min-w-0 items-center gap-2">
              <FinanceCategorySwatch colorSlot={c.colorSlot} />
              <span className="truncate">{c.name}</span>
            </span>
            <button
              className="shrink-0 text-slate-300 dark:text-slate-600 hover:text-red-600 dark:hover:text-red-400"
              title="Remove"
              onClick={() => onDelete(c)}
            >
              <IconTrash className="h-4 w-4" />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}

// 2.0.2: Settings -> Integrations card for one data source ("pulls" today;
// "tickets" will reuse this same component once its row-sync logic exists -
// the connection commands underneath are already fully generic per data
// source, see sheets_sync.rs). Deliberately only sets up and tests the
// connection - no row import/export UI yet, see REDESIGN-2.0.2-REPORT.md for
// why that's a separate, later pass.
/// 2.0.5: installation-wide "Sign in with Google" - one signed-in account
/// per copy of the app (not per data source), sitting above the
/// per-data-source cards below. Purely additive: signing in changes *which*
/// credential SheetsConnectionCard's Connect/Create/Sync now/Test calls use
/// underneath (see commands::google_auth::resolve_google_credential's doc
/// comment) - the shared service account keeps working unchanged for
/// anyone who never signs in.
function GoogleSignInCard({ onChange }: { onChange: (status: GoogleSignInStatus) => void }) {
  const toast = useToast();
  const [status, setStatus] = useState<GoogleSignInStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"in" | "out" | null>(null);

  const reload = () => {
    setLoading(true);
    api
      .getGoogleSignInStatus()
      .then((s) => {
        setStatus(s);
        onChange(s);
      })
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setLoading(false));
  };

  useEffect(reload, []);

  const doSignIn = async () => {
    setBusy("in");
    try {
      const result = await api.startGoogleSignIn();
      setStatus(result);
      onChange(result);
      toast.success(`Signed in as ${result.signedInEmail}`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  // 2.0.12: marko's own report - closing the browser tab (or picking "use
  // another account" and never finishing there) left this card stuck reading
  // "Waiting for you to finish in your browser..." for the full 5-minute
  // timeout with no way back into the app, which read as a frozen app and
  // needing a restart. Does not itself clear `busy`/show a result - doSignIn's
  // own `finally` above does that once its now-interrupted promise actually
  // settles, moments after the backend notices the flag this sets (see
  // accept_one_redirect's doc comment) - so the button/spinner flips back to
  // normal exactly once.
  const doCancelSignIn = async () => {
    try {
      await api.cancelGoogleSignIn();
    } catch (e) {
      toast.error(errMsg(e));
    }
  };

  const doSignOut = async () => {
    setBusy("out");
    try {
      await api.googleSignOut();
      toast.success("Signed out");
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Spinner className="h-4 w-4" /> Loading...
        </div>
      </Card>
    );
  }

  const signedIn = !!status?.signedInEmail;

  return (
    <Card className="p-5">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Sign in with Google</h3>
        {signedIn && <Badge tone="sold">Signed in</Badge>}
      </div>

      {!status?.signInAvailable ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">Google sign-in isn&apos;t available in this build.</p>
      ) : signedIn ? (
        <>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
            Sheets below use your own account (
            <span className="break-all font-mono text-slate-500 dark:text-slate-400">{status.signedInEmail}</span>).
            A sheet you create needs no sharing step.
          </p>
          <Button variant="ghost" disabled={busy === "out"} onClick={doSignOut}>
            {busy === "out" ? <Spinner className="h-4 w-4" /> : null}
            Sign out
          </Button>
        </>
      ) : (
        <>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
            Optional. Use your own Google account for the Pulls sheet instead of the app&apos;s shared one. Opens in
            your browser.
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={busy === "in"} onClick={doSignIn}>
              {busy === "in" ? <Spinner className="h-4 w-4" /> : <IconLink className="h-4 w-4" />}
              {busy === "in" ? "Waiting for you to finish in your browser..." : "Sign in with Google"}
            </Button>
            {busy === "in" && (
              <Button variant="ghost" onClick={doCancelSignIn}>
                Cancel
              </Button>
            )}
          </div>
        </>
      )}
    </Card>
  );
}

// 2.1.6: optional Anthropic API key. Originally introduced for (and still
// used by) Price Checker's Auto-check AI-extraction fallback
// (commands/price_checker_auto.rs's try_ai_extraction_fallback) - used only
// as a LAST RESORT, when Auto-check's own free rule-based passes can't
// recognize a page's prices at all. 2.2.9: re-labeled from "AI-assisted
// price reading" to the general "AI features" - marko's own request, since
// this same stored key is meant to power AI features across the app over
// time, not just this one reading fallback; nothing about the storage/
// commands themselves changed, only the card's own copy (see
// commands::settings's "Anthropic API key" doc comment, which already
// described this same forward-looking intent). Nothing about Price Checker
// changes without a key saved here; every existing free pass keeps working
// exactly as before, and nothing is ever sent to Anthropic unless this is
// configured.
//
// Same "collapse once configured, secret never round-trips to the frontend"
// shape as NotificationsCard's ntfy topic (see that component's own doc
// comment) - `getAnthropicApiKeyConfigured` only ever returns a bool, never
// the key itself, and the field always starts blank. UNLIKE ntfy's topic
// field, though, `setAnthropicApiKey` takes a plain (not `Option<String>`)
// string where blank always means "clear" (settings.rs) - it has no way to
// mean "leave whatever's already saved alone". So this can't reuse ntfy's
// "leave the field blank on Save to keep the existing value" convention -
// blank+Save would delete it here, not skip it. Instead: a configured key
// collapses to a summary row with separate "Change key"/"Remove" actions,
// and only "Remove" ever submits a blank key - Save in the open form always
// sends whatever's actually typed, and is disabled/no-ops on blank input.
//
// 2.2.9: marko also asked for a small "how much is the balance" indicator
// near this card. Checked first (see REDESIGN-2.2.9-REPORT.md): Anthropic's
// API has no endpoint that returns a live remaining-credit balance at all,
// for any kind of key - the closest thing, the Usage & Cost API, only
// returns HISTORICAL token/cost figures, and even that requires an Admin API
// key (org-admin privileges) or an unscoped personal/service key - a
// workspace key like the one pasted into the field below explicitly does
// NOT work for it. Asking marko to also generate and paste a second,
// materially more sensitive key just to show a number would be a much bigger
// ask than "a small balance indicator" implies, and there is still no
// endpoint for the actual thing he wants (a current remaining balance)
// either way - so rather than fake a number or add that bigger ask, this
// just links straight to the real, authoritative place: the Anthropic
// Console's own Billing page. Same "never fabricate what can't be reliably
// computed" rule this app already follows elsewhere (see PROTECTED_AREAS.md
// 2.2.8's own attention-center categories).
/** 2.117.0: Web access (src-tauri/src/web_access.rs). Switched on in TIQR on
 *  the server only; a browser using it sees where it comes from. */
function WebAccessCard() {
  const toast = useToast();
  const [status, setStatus] = useState<WebAccessStatus | null>(null);
  const [port, setPort] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    api
      .getWebAccessStatus()
      .then((s) => {
        setStatus(s);
        setPort(String(s.port));
      })
      .catch((e) => toast.error(errMsg(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const apply = async (enabled: boolean) => {
    const wanted = Number(port);
    if (!Number.isInteger(wanted) || wanted < 1024 || wanted > 65535) {
      toast.error("Choose a port from 1024 to 65535.");
      return;
    }
    setSaving(true);
    try {
      const s = await api.setWebAccessOptions({ enabled, port: wanted });
      setStatus(s);
      if (s.error) toast.error(s.error);
      else toast.success(enabled ? "Web access is on." : "Web access is off.");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  if (IS_WEB) {
    return (
      <Card className="p-5">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Web access</h3>
        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          You are using TIQR on your server through Web access. It is switched on and off in TIQR on the server
          itself.
        </p>
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <label className="flex items-start gap-3">
        <input
          type="checkbox"
          className={CHECKBOX_CLASS}
          checked={status?.enabled ?? false}
          disabled={!status || saving}
          onChange={(e) => void apply(e.target.checked)}
        />
        <span>
          <span className="block text-sm font-medium text-slate-800 dark:text-slate-200">
            Serve TIQR to a browser from this computer
          </span>
          <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Turn this on only on the computer that stays on - your server. TIQR then answers on this computer
            alone, and Cloudflare Tunnel takes it to your address. Only the account signed in here can use it, and
            files, windows and sign-ins to Google stay on this computer.
          </span>
        </span>
      </label>
      {status && (
        <div className="mt-4 space-y-2 text-xs text-slate-600 dark:text-slate-300">
          <div className="flex flex-wrap items-center gap-2">
            <span className="w-14 shrink-0 text-slate-500 dark:text-slate-400">Port</span>
            <input
              className="w-24 rounded-md border border-slate-300 bg-white px-2 py-1 text-xs dark:border-slate-600 dark:bg-slate-900"
              inputMode="numeric"
              value={port}
              onChange={(e) => setPort(e.target.value.replace(/\D/g, ""))}
            />
            {status.enabled && String(status.port) !== port && (
              <Button variant="secondary" disabled={saving} onClick={() => void apply(true)}>
                Use this port
              </Button>
            )}
          </div>
          <p>
            {status.error ? (
              <span className="text-rose-600 dark:text-rose-400">{status.error}</span>
            ) : status.running && status.address ? (
              <>
                Answering at <code className="font-mono">{status.address}</code> - point Cloudflare Tunnel here.
              </>
            ) : (
              "Off."
            )}
          </p>
          {status.enabled && !status.signedIn && (
            <p className="text-amber-700 dark:text-amber-400">Sign in here first - until then nobody can use it.</p>
          )}
          {!status.screensIncluded && (
            <p className="text-amber-700 dark:text-amber-400">
              This build of TIQR has no web screens - install a release build to use Web access.
            </p>
          )}
        </div>
      )}
    </Card>
  );
}

function AnthropicApiKeyCard() {
  const toast = useToast();
  const [configured, setConfigured] = useState<boolean | null>(null);
  // 2.20.0: what THIS app has spent, which is a different question from the
  // one the comment above answers. That one is about a live account balance,
  // which no endpoint returns without an Admin key. This is measured: the
  // Messages API reports token usage on every response and the app was
  // throwing it away. Nothing is fabricated - the tokens are counted, and the
  // price is Opus 5's published list price.
  const [usage, setUsage] = useState<AiUsageMonth[]>([]);
  const [editing, setEditing] = useState(false);
  const [key, setKey] = useState("");
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);

  const load = () => {
    api.aiUsageSummary().then(setUsage).catch(() => setUsage([]));
    api
      .getAnthropicApiKeyConfigured()
      .then((c) => {
        setConfigured(c);
        setEditing(!c);
      })
      .catch((e) => toast.error(errMsg(e)));
  };
  useEffect(load, []);

  const doSave = async () => {
    if (!key.trim()) {
      toast.error("Paste your Anthropic API key first, or use Remove below to clear a saved one.");
      return;
    }
    setSaving(true);
    try {
      await api.setAnthropicApiKey(key.trim());
      setKey("");
      setConfigured(true);
      setEditing(false);
      toast.success("Anthropic API key saved");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const doRemove = async () => {
    setRemoving(true);
    try {
      await api.setAnthropicApiKey("");
      setKey("");
      setConfigured(false);
      setEditing(true);
      toast.success("Anthropic API key removed");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setRemoving(false);
    }
  };

  if (configured === null) {
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Spinner className="h-4 w-4" /> Loading...
        </div>
      </Card>
    );
  }

  return (
    <Card className="p-5">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">AI features</h3>
        <Badge tone={configured ? "sold" : "available"}>{configured ? "On" : "Off"}</Badge>
      </div>
      <p className="mb-2 text-xs text-slate-500 dark:text-slate-400">
        Optional. One key, used by every AI feature in the app - always as a last resort, and always marked as
        AI-derived so you can check it before saving.
      </p>
      <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
        {/* 2.2.9: see this component's own doc comment above for why this is
            a link to Anthropic's own Console rather than a number shown
            here - there's no API that can tell this app a live balance. */}
        <button
          type="button"
          className="font-medium text-brand-600 underline underline-offset-2 hover:text-brand-700 dark:text-brand-400 dark:hover:text-brand-300"
          onClick={() => {
            openUrl("https://console.anthropic.com/settings/billing").catch(() => undefined);
          }}
        >
          Check usage &amp; balance on the Anthropic Console ↗
        </button>
      </p>

      {usage.length > 0 && (
        <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2.5 dark:border-slate-800 dark:bg-slate-800/40">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
            What this app has used
          </p>
          <ul className="mt-1.5 space-y-1">
            {usage.slice(0, 3).map((m) => (
              <li key={m.month} className="flex flex-wrap items-baseline gap-2 text-xs">
                <span className="tabular-nums text-slate-600 dark:text-slate-300">{m.month}</span>
                <span className="text-slate-500 dark:text-slate-400">
                  {m.scans} scan{m.scans === 1 ? "" : "s"}
                </span>
                <span className="tabular-nums font-medium text-slate-700 dark:text-slate-200">
                  ~${(m.estimatedCostUsdCents / 100).toFixed(2)}
                </span>
                <span className="tabular-nums text-slate-500 dark:text-slate-400">
                  {(m.inputTokens / 1000).toFixed(1)}k in / {(m.outputTokens / 1000).toFixed(1)}k out
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
            Estimated from real token use at Claude Opus 5 list price. USD, as Anthropic bills.
          </p>
        </div>
      )}

      {configured && !editing ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
          <p className="text-xs text-slate-500 dark:text-slate-400">A key is saved.</p>
          <div className="flex items-center gap-2">
            <Button variant="ghost" onClick={() => setEditing(true)}>
              Change key
            </Button>
            <Button variant="ghost" disabled={removing} onClick={doRemove}>
              {removing ? <Spinner className="h-4 w-4" /> : null}
              Remove
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="max-w-sm">
            <Field label="Anthropic API key">
              <Input type="password" autoComplete="off" placeholder="sk-ant-..." value={key} onChange={(e) => setKey(e.target.value)} />
            </Field>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button variant="primary" disabled={saving} onClick={doSave}>
              {saving ? <Spinner className="h-4 w-4" /> : null}
              Save
            </Button>
            {configured && (
              <Button
                variant="ghost"
                onClick={() => {
                  setKey("");
                  setEditing(false);
                }}
              >
                Cancel
              </Button>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}

// 2.0.10: pulled out of SheetsConnectionCard so a card with two sync actions
// (Orders & Sales: Order sync / Sales sync) can render both results without
// duplicating this conflicts/errors markup twice.
function SyncResultView({ result }: { result: SheetSyncResult }) {
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3">
      <p className="text-xs text-slate-600 dark:text-slate-300">
        Created <b>{result.created}</b>, updated <b>{result.updated}</b>, unchanged <b>{result.unchanged}</b>.
      </p>
      {result.conflicts.length > 0 && (
        <div className="mt-2 max-h-40 overflow-y-auto">
          <p className="text-xs font-medium text-amber-700 dark:text-amber-400">
            {result.conflicts.length} row{result.conflicts.length === 1 ? "" : "s"} need
            {result.conflicts.length === 1 ? "s" : ""} your attention:
          </p>
          {result.conflicts.map((c, i) => (
            <p key={i} className="mt-0.5 text-xs text-amber-700 dark:text-amber-400">
              Row {c.rowNumber}: {c.message}
            </p>
          ))}
        </div>
      )}
      {result.errors.length > 0 && (
        <div className="mt-2 max-h-40 overflow-y-auto">
          <p className="text-xs font-medium text-red-600 dark:text-red-400">
            {result.errors.length} row{result.errors.length === 1 ? "" : "s"} skipped:
          </p>
          {result.errors.map((e, i) => (
            <p key={i} className="mt-0.5 text-xs text-red-600 dark:text-red-400">
              Row {e.rowNumber}: {e.message}
            </p>
          ))}
        </div>
      )}
      {result.corrected.length > 0 && (
        <div className="mt-2 max-h-40 overflow-y-auto">
          <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
            {result.corrected.length} row{result.corrected.length === 1 ? "" : "s"} auto-corrected - no action needed:
          </p>
          {result.corrected.map((c, i) => (
            <p key={i} className="mt-0.5 text-xs text-emerald-700 dark:text-emerald-400">
              Row {c.rowNumber}: {c.message}
            </p>
          ))}
        </div>
      )}
    </div>
  );
}

// 2.0.16: marko's own request - Currency is no longer a per-connection
// choice; it never really needed to be. Orders & Sales rows already carry
// and use their own currency column automatically (see orders_sheet_sync.rs
// - unaffected by this change); Pulls has no currency column at all, so this
// fixed value is now simply what the app assumes wherever a sheet doesn't
// say otherwise - Pulls always, Orders & Sales only for a row whose currency
// cell is left blank. Change this one constant (nowhere else) if that
// assumption ever needs to be anything other than EUR.
const FIXED_CONNECTION_CURRENCY = "EUR";

function SheetsConnectionCard({
  dataSource,
  label,
  onSync,
  syncLabel,
  syncDescription,
  secondarySync,
  onPush,
  pushLabel,
  pushDescription,
  secondaryPush,
  forcePush,
  onSetup,
  setupDescription,
  onCreate,
  googleStatus,
}: {
  dataSource: string;
  label: string;
  /** The "Sync now" call for this data source, e.g. api.syncPulls /
   * api.syncOrders. 2.0.3: only Pulls had this at first; 2.0.8 generalized it
   * to a prop (was a hardcoded api.syncPulls() call) so a second data source
   * could bring its own sync function without this component needing to
   * know which one it is. Omit for a data source with no sync logic yet
   * (connection-only) - the card still lets you connect/test but hides this
   * button entirely. */
  onSync?: () => Promise<SheetSyncResult>;
  /** Button text for `onSync` - defaults to "Sync now" (Pulls, and every
   * other single-action card, omits this). 2.0.10: Orders & Sales sets
   * this to "Order sync" now that it has a second action (`secondarySync`)
   * on the same card, so the two buttons read clearly side by side. */
  syncLabel?: string;
  /** Shown next to the sync button explaining exactly what it does for this
   * data source - each one behaves differently (Pulls creates+updates;
   * Orders v1 only ever creates, see commands/orders_sheet_sync.rs's module
   * doc comment) so one shared sentence would misdescribe at least one of
   * them. Required whenever `onSync` is set. */
  syncDescription?: string;
  /** 2.0.10: an optional SECOND sync action on the same card/connection -
   * marko's own request, so Orders & Sales (one physical sheet, two
   * batches of columns) never needs a second, separate connection just to
   * offer "Sales sync" alongside "Order sync" on the Orders & Sales card.
   * Fully independent of `onSync`/`syncLabel`/`syncDescription` - own
   * button, own description, own result block - so this stays a plain,
   * generic "up to two named sync actions" card rather than anything
   * Orders-specific. Omit entirely for a card with only one sync action
   * (e.g. Pulls). */
  secondarySync?: { label: string; description: string; run: () => Promise<SheetSyncResult> };
  /** 2.0.18: the app -> sheet direction, e.g. api.pushPulls / api.pushOrders -
   * a separate button next to `onSync`, never combined with it (marko's own
   * choice: "Dve tlačidlá" - two buttons - rather than one that does both
   * directions). Omit for a data source with no push logic yet. */
  onPush?: () => Promise<SheetSyncResult>;
  /** Button text for `onPush` - defaults to "Push to sheet". */
  pushLabel?: string;
  /** Shown next to the push button, same one-per-data-source rationale as
   * `syncDescription`. Required whenever `onPush` is set. */
  pushDescription?: string;
  /** 2.0.18: the push direction's own second action, mirroring
   * `secondarySync` exactly - Orders & Sales gets "Push sales" alongside
   * "Push orders" here, same as "Sales sync" sits alongside "Order sync"
   * above. */
  secondaryPush?: { label: string; description: string; run: () => Promise<SheetSyncResult> };
  /** 2.0.60 - marko's own request: a real sale made via the Dashboard's "New
   * sale" shortcut didn't make it into the sheet through "Push sales" above,
   * for a reason that couldn't be pinned down from the information available
   * (the order was already linked, every ticket sold at once at one
   * identical price, and the target cells were blank beforehand - by "Push
   * sales"' own "only if every cell is still blank" rule, it should already
   * have written). Rather than keep guessing against marko's real
   * spreadsheet, this is a third, separate action that drops that rule: it
   * corrects whichever of the same columns currently disagree with what the
   * app knows, cell by cell, so it can also repair a row "Push sales" missed
   * for any similar reason in the future. Unlike every other sync/push
   * action on this card, this ONE can overwrite something already in the
   * sheet, so the card gates it behind a confirmation dialog
   * (`confirmMessage`) before running it. Omit for a data source with no
   * such repair action (currently only Orders & Sales has one). */
  forcePush?: { label: string; description: string; confirmMessage: string; run: () => Promise<SheetSyncResult> };
  /** 2.0.20: "Update sheet" - e.g. api.setupPullsSheet / api.setupOrdersSheet.
   * For a sheet/tab that's already connected (pasted URL/ID, not "Create a
   * new sheet for me" below) but turns out to have no header row yet - marko
   * hit exactly this after a real bug (see google_sheets.rs's
   * SpreadsheetMetadata doc comment) and asked for a way to bring it up to
   * the correct shape without disconnecting and starting over. Writes the
   * header only when the sheet is currently empty; always a safe click
   * otherwise. Omit for a data source with nothing to set up beyond the
   * header itself (none currently - both Pulls and Orders & Sales pass
   * this). */
  onSetup?: () => Promise<SheetSyncResult>;
  /** Shown next to the "Update sheet" button, same one-per-data-source
   * rationale as `syncDescription`/`pushDescription`. Required whenever
   * `onSetup` is set. */
  setupDescription?: string;
  /** "Create a new sheet for me", e.g. api.createPullsSheet /
   * api.createOrdersSheet. 2.0.8: generalized to a prop alongside onSync,
   * but kept independent of it - not every data source necessarily gets an
   * auto-create-a-blank-sheet flow. Omit to hide that whole section. */
  onCreate?: (email: string, currency: string) => Promise<CreatedSheetResult>;
  /** 2.0.5: from GoogleSignInCard via the parent Settings component - see
   * that state's own comment for why it is fetched once up there rather
   * than a second time in here. */
  googleStatus: GoogleSignInStatus | null;
}) {
  const toast = useToast();
  const [status, setStatus] = useState<SheetsConnectionStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [spreadsheetInput, setSpreadsheetInput] = useState("");
  const [sheetTab, setSheetTab] = useState("");
  const [createEmail, setCreateEmail] = useState("");
  const [createdUrl, setCreatedUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState<
    "save" | "test" | "sync" | "sync2" | "push" | "push2" | "forcePush" | "setup" | "create" | "disconnect" | null
  >(null);
  const [testResult, setTestResult] = useState<SheetsConnectionTestResult | null>(null);
  const [syncResult, setSyncResult] = useState<SheetSyncResult | null>(null);
  // 2.0.10: result of `secondarySync`, kept fully separate from `syncResult`
  // above rather than one shared slot - so running both actions back to back
  // (e.g. Order sync then Sales sync) shows both outcomes at once instead of
  // the second overwriting the first.
  const [secondarySyncResult, setSecondarySyncResult] = useState<SheetSyncResult | null>(null);
  // 2.0.18: same "own slot per action" reasoning as secondarySyncResult
  // above, now for the push direction.
  const [pushResult, setPushResult] = useState<SheetSyncResult | null>(null);
  const [secondaryPushResult, setSecondaryPushResult] = useState<SheetSyncResult | null>(null);
  // 2.0.60: same "own slot per action" reasoning as secondaryPushResult
  // above, now for the "Fix sync" repair action - see `forcePush`'s own
  // comment.
  const [forcePushResult, setForcePushResult] = useState<SheetSyncResult | null>(null);
  // 2.0.20: same "own slot per action" reasoning as pushResult above, now for
  // the "Update sheet" button.
  const [setupResult, setSetupResult] = useState<SheetSyncResult | null>(null);
  const [confirmDisconnect, setConfirmDisconnect] = useState(false);
  // 2.0.60: gates `forcePush` behind a confirmation dialog, unlike every
  // other action on this card - see that prop's own comment for why.
  const [confirmForcePush, setConfirmForcePush] = useState(false);
  // 2.0.14: "Sheet/tab name" used to be free-text only, and marko's own
  // reports (twice) showed that typing the exact tab name by hand - even
  // once told what it should be - was itself the recurring failure, not just
  // a lack of explanation. `detectedTabs` holds the spreadsheet's real tab
  // names once known (null = not detected yet, or detection failed/isn't
  // possible right now - see `detectMessage`); when set and non-empty the
  // field below renders as a dropdown of real tabs instead of an <Input>.
  // `manualTabEntry` is an explicit escape hatch back to free text (e.g. the
  // tab doesn't exist yet, or the user just prefers typing it).
  const [detectedTabs, setDetectedTabs] = useState<string[] | null>(null);
  const [detecting, setDetecting] = useState(false);
  const [detectMessage, setDetectMessage] = useState<string | null>(null);
  // 2.0.15: the concrete next step (e.g. the exact e-mail to share with),
  // shown as its own line below `detectMessage` - see
  // SpreadsheetTabsResult's doc comment for why this is a separate field
  // rather than one long string.
  const [detectHint, setDetectHint] = useState<string | null>(null);
  const [manualTabEntry, setManualTabEntry] = useState(false);
  // 2.0.65: marko's own report - too many buttons visible at once, no way to
  // tell what they do without hovering each one, and the setup instructions/
  // input fields stayed on screen forever even once already connected and
  // working. Once connected, the connection itself (URL/tab fields, the
  // paste/share instructions, Save/Update sheet) collapses into one compact
  // summary line - `editingConnection` reopens it, e.g. to point this data
  // source at a different sheet. Not connected yet, there's nothing to
  // collapse, so the full form always shows regardless of this flag (see
  // `showConnectionForm` below). Every button this replaces still exists,
  // unchanged - see REDESIGN-2.0.65-REPORT.md.
  const [editingConnection, setEditingConnection] = useState(false);

  const oauthEmail = googleStatus?.signedInEmail ?? null;

  // 2.0.14: runs the spreadsheet through detect_spreadsheet_tabs - called on
  // blur of the URL/ID field below, and once on load whenever a connection
  // already exists (so reopening Settings on a sheet that was saved with the
  // wrong tab name shows the real options immediately, with no retyping of
  // the URL needed). Deliberately swallows network errors into
  // `detectMessage` rather than toasting - an incomplete paste or a
  // not-yet-shared sheet is the ordinary state of a half-filled form, not a
  // failure worth interrupting the user over.
  const detectTabs = async (spreadsheetUrlOrId: string) => {
    const trimmed = spreadsheetUrlOrId.trim();
    if (!trimmed) {
      setDetectedTabs(null);
      setDetectMessage(null);
      setDetectHint(null);
      return;
    }
    setDetecting(true);
    try {
      const result: SpreadsheetTabsResult = await api.detectSpreadsheetTabs(trimmed);
      if (result.ok) {
        setDetectedTabs(result.tabs);
        setDetectMessage(null);
        setDetectHint(null);
        setManualTabEntry(false);
        // Keep the current value if it's actually one of the real tabs;
        // otherwise default to the first real one - this is exactly what
        // auto-corrects marko's reported mistake (spreadsheet file name
        // typed into the tab field) without him retyping anything.
        setSheetTab((current) => (result.tabs.includes(current) ? current : result.tabs[0]));
      } else {
        setDetectedTabs(null);
        setDetectMessage(result.message);
        setDetectHint(result.hint ?? null);
      }
    } catch (e) {
      setDetectedTabs(null);
      setDetectMessage(errMsg(e));
      setDetectHint(null);
    } finally {
      setDetecting(false);
    }
  };

  const reload = () => {
    setLoading(true);
    api
      .getSheetsConnectionStatus(dataSource)
      .then((s) => {
        setStatus(s);
        setSpreadsheetInput(s.connection?.spreadsheetId ?? "");
        setSheetTab(s.connection?.sheetTab ?? "");
        if (s.connection?.spreadsheetId) {
          detectTabs(s.connection.spreadsheetId);
        } else {
          setDetectedTabs(null);
          setDetectMessage(null);
          setDetectHint(null);
          setManualTabEntry(false);
        }
      })
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setLoading(false));
  };

  useEffect(reload, [dataSource]);

  const doConnect = async () => {
    setBusy("save");
    setTestResult(null);
    setCreatedUrl(null);
    try {
      await api.setSheetsConnection(dataSource, spreadsheetInput, sheetTab, FIXED_CONNECTION_CURRENCY);
      reload();
      // 2.0.12: immediately run the same check "Test connection" always ran,
      // right here - marko's own report. Saving used to report success
      // purely because the input LOOKED valid (a well-formed URL/ID, a
      // non-empty tab name) with no network call at all, so a tab name that
      // does not actually exist in the spreadsheet (a very easy mistake -
      // "sheet" is ambiguous between the spreadsheet FILE's own name and the
      // specific TAB inside it Google actually means, see
      // google_sheets::describe_error_response's doc comment) only surfaced
      // later, confusingly, on the first Sync click. This closes that gap.
      const result = await api.testSheetsConnection(dataSource);
      setTestResult(result);
      if (result.ok) {
        toast.success("Sheet connected");
        // 2.0.65: collapse back to the compact summary now that the
        // connection actually works - stay open on a failed test (below) so
        // marko can see the fields and the error together and fix it.
        setEditingConnection(false);
      } else {
        toast.error(`Saved, but the connection test failed: ${result.message}`);
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  // 2.0.4: the alternative to pasting an existing sheet's URL above - creates
  // a brand-new sheet and connects it. 2.0.5: signed in with Google
  // (oauthEmail set), the new sheet is already the signed-in person's own -
  // no separate share step, no email field shown, so `email` here is just
  // `oauthEmail` itself (still a real address, trivially satisfies the
  // backend's validation, and is ignored server-side on that path anyway -
  // see create_pulls_sheet_impl's doc comment). Not signed in, this is
  // `createEmail` from the field below, exactly as in 2.0.4.
  const doCreate = async () => {
    if (!onCreate) return;
    setBusy("create");
    setCreatedUrl(null);
    try {
      const result = await onCreate(oauthEmail ?? createEmail, FIXED_CONNECTION_CURRENCY);
      setCreatedUrl(result.spreadsheetUrl);
      setCreateEmail("");
      toast.success(oauthEmail ? "New sheet created in your Google Drive" : "New sheet created and shared");
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const doTest = async () => {
    setBusy("test");
    setTestResult(null);
    try {
      setTestResult(await api.testSheetsConnection(dataSource));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const doSync = async () => {
    if (!onSync) return;
    setBusy("sync");
    setSyncResult(null);
    try {
      const result = await onSync();
      setSyncResult(result);
      toast.success(`Synced: ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged`);
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  // 2.0.10 - see `secondarySync` prop's own comment.
  const doSecondarySync = async () => {
    if (!secondarySync) return;
    setBusy("sync2");
    setSecondarySyncResult(null);
    try {
      const result = await secondarySync.run();
      setSecondarySyncResult(result);
      toast.success(
        `${secondarySync.label}: ${result.created} created, ${result.updated} updated, ${result.unchanged} unchanged`,
      );
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  // 2.0.18 - see `onPush` prop's own comment.
  const doPush = async () => {
    if (!onPush) return;
    setBusy("push");
    setPushResult(null);
    try {
      const result = await onPush();
      setPushResult(result);
      toast.success(`Pushed: ${result.created} added, ${result.updated} updated, ${result.unchanged} unchanged`);
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  // 2.0.18 - see `secondaryPush` prop's own comment.
  const doSecondaryPush = async () => {
    if (!secondaryPush) return;
    setBusy("push2");
    setSecondaryPushResult(null);
    try {
      const result = await secondaryPush.run();
      setSecondaryPushResult(result);
      toast.success(
        `${secondaryPush.label}: ${result.created} added, ${result.updated} updated, ${result.unchanged} unchanged`,
      );
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  // 2.0.60 - see `forcePush` prop's own comment. Unlike doPush/
  // doSecondaryPush, the button itself never calls this directly - it opens
  // the confirm dialog below first, and only that dialog's onConfirm calls
  // this, since this is the one action on this card that can overwrite a
  // cell that already has something in it.
  const doForcePush = async () => {
    if (!forcePush) return;
    setBusy("forcePush");
    setForcePushResult(null);
    try {
      const result = await forcePush.run();
      setForcePushResult(result);
      toast.success(
        `${forcePush.label}: ${result.created} added, ${result.updated} updated, ${result.unchanged} unchanged`,
      );
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  // 2.0.20 - see `onSetup` prop's own comment.
  const doSetup = async () => {
    if (!onSetup) return;
    setBusy("setup");
    setSetupResult(null);
    try {
      const result = await onSetup();
      setSetupResult(result);
      toast.success(result.created > 0 ? "Sheet header written - it's now set up correctly" : "Sheet already set up correctly");
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  const doDisconnect = async () => {
    setBusy("disconnect");
    try {
      await api.clearSheetsConnection(dataSource);
      setConfirmDisconnect(false);
      setTestResult(null);
      setSyncResult(null);
      setSecondarySyncResult(null);
      setPushResult(null);
      setSecondaryPushResult(null);
      setSetupResult(null);
      setCreatedUrl(null);
      toast.success("Sheet disconnected");
      reload();
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy(null);
    }
  };

  if (loading) {
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Spinner className="h-4 w-4" /> Loading...
        </div>
      </Card>
    );
  }

  const connected = !!status?.connection;

  return (
    <Card className="p-5">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">{label}</h3>
        <Badge tone={connected ? "sold" : "available"}>{connected ? "Connected" : "Not connected"}</Badge>
      </div>

      {!status?.syncAvailable ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">Google Sheets sync isn&apos;t available in this build.</p>
      ) : (
        <>
          {/* 2.0.65: once a connection already works, none of this setup
              chrome (instructions, the URL/tab fields, Save/Update sheet)
              needs to sit on screen permanently - marko's own report ("vela
              tlacitok...zbytocne vela textu"). Nothing here was removed, it
              just collapses into the compact summary bar below once
              `connected`, and "Change connection" reopens exactly this same
              block. Not yet connected, there's nothing to collapse, so this
              always shows. */}
          {(!connected || editingConnection) && (
            <>
              {/* 2.0.26: was up to 5 stacked paragraphs here (main + one per
                  action) - marko's own report ("zminimalizovať túto časť...
                  menej textu"). Nothing was deleted: every action's detailed
                  explanation (syncDescription/pushDescription/secondarySync.
                  description/secondaryPush.description/setupDescription) still
                  exists, word for word - it just moved onto that action's own
                  button as a native `title` tooltip (see the button row below)
                  instead of being force-displayed at all times. One short line
                  stays here since it's an instruction for the fields right
                  below, not a per-action explanation. */}
              <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
                Paste the sheet&apos;s URL (or just its ID) and the exact tab name, then connect.
                {!onSync && ` Sets up and tests the connection only - ${label.toLowerCase()} rows come later.`}
                {oauthEmail && " Uses your signed-in account."}
              </p>

              <div className="grid grid-cols-1 gap-3">
                <Field label="Spreadsheet URL or ID">
                  <Input
                    placeholder="https://docs.google.com/spreadsheets/d/..."
                    value={spreadsheetInput}
                    onChange={(e) => {
                      setSpreadsheetInput(e.target.value);
                      // A different spreadsheet invalidates any previously
                      // detected tab list - never leave a stale dropdown from
                      // the sheet that used to be pasted here.
                      setDetectedTabs(null);
                      setDetectMessage(null);
                      setDetectHint(null);
                    }}
                    onBlur={() => detectTabs(spreadsheetInput)}
                  />
                </Field>
                <Field
                  label="Sheet/tab name"
                  hint={
                    detectedTabs && detectedTabs.length > 0 && !manualTabEntry
                      ? "Detected directly from the spreadsheet - pick the tab this data source should use."
                      : "The tab at the bottom of the Google Sheet (Google calls this a 'sheet') - not the spreadsheet file's own name, which can look very similar. Must match exactly, including capitalization and spacing."
                  }
                >
                  {detecting ? (
                    <div className="input flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                      <Spinner className="h-4 w-4" /> Detecting tabs...
                    </div>
                  ) : detectedTabs && detectedTabs.length > 0 && !manualTabEntry ? (
                    <>
                      <Select value={sheetTab} onChange={(e) => setSheetTab(e.target.value)}>
                        {detectedTabs.map((t) => (
                          <option key={t} value={t}>
                            {t}
                          </option>
                        ))}
                      </Select>
                      <button
                        type="button"
                        className="mt-1 text-xs text-slate-500 underline decoration-dotted underline-offset-2 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                        onClick={() => setManualTabEntry(true)}
                      >
                        Type it in manually instead
                      </button>
                    </>
                  ) : (
                    <>
                      <Input
                        placeholder={`e.g. ${label}`}
                        value={sheetTab}
                        onChange={(e) => setSheetTab(e.target.value)}
                      />
                      {detectMessage && (
                        <div className="mt-1">
                          <p className="text-xs text-amber-600 dark:text-amber-400">{detectMessage}</p>
                          {detectHint && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{detectHint}</p>}
                        </div>
                      )}
                      {detectedTabs && detectedTabs.length > 0 && (
                        <button
                          type="button"
                          className="mt-1 text-xs text-slate-500 underline decoration-dotted underline-offset-2 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200"
                          onClick={() => setManualTabEntry(false)}
                        >
                          Pick from detected tabs instead
                        </button>
                      )}
                    </>
                  )}
                </Field>
              </div>

              {/* 2.0.26: marko's own report - buttons used to be one long
                  flex-wrap row that wrapped wherever width happened to run out,
                  mixing connection/sync/push together with no visual order. Now
                  3 short rows, grouped by what the button actually DOES (same
                  grouping he described): connect/verify/disconnect the sheet
                  itself, then read the sheet INTO the app, then send the app's
                  own data OUT to the sheet - each row only renders if this data
                  source actually has a button for that group (e.g. a
                  connection-only future data source with no onSync/onPush would
                  show just the first row). Every action's detailed explanation
                  lives in its own `title` (hover) now - see the comment above
                  this component's description paragraph. */}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button
                  variant="primary"
                  disabled={busy === "save" || !spreadsheetInput.trim() || !sheetTab.trim()}
                  onClick={doConnect}
                >
                  {busy === "save" ? <Spinner className="h-4 w-4" /> : <IconLink className="h-4 w-4" />}
                  {connected ? "Save" : "Connect"}
                </Button>
                {connected && (
                  <>
                    <Button variant="secondary" disabled={busy === "test"} onClick={doTest}>
                      {busy === "test" ? <Spinner className="h-4 w-4" /> : null}
                      Test connection
                    </Button>
                    {onSetup && (
                      <Button variant="secondary" disabled={busy === "setup"} onClick={doSetup} title={setupDescription}>
                        {busy === "setup" ? <Spinner className="h-4 w-4" /> : null}
                        {busy === "setup" ? "Updating..." : "Update sheet"}
                      </Button>
                    )}
                    <Button variant="ghost" onClick={() => setEditingConnection(false)}>
                      Done
                    </Button>
                    <Button
                      variant="ghost"
                      className="ml-auto"
                      disabled={busy === "disconnect"}
                      onClick={() => setConfirmDisconnect(true)}
                    >
                      Disconnect
                    </Button>
                  </>
                )}
              </div>
            </>
          )}

          {/* 2.0.65: the compact, default view once a connection already
              works - one line instead of the whole form above. Every
              action that isn't Sync/Push (Save, Test, Update sheet,
              Disconnect) is still one click away via "Change connection",
              not removed. */}
          {connected && !editingConnection && (
            <div className="mb-1 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
              <p className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">
                Tab <span className="font-medium text-slate-700 dark:text-slate-200">&quot;{sheetTab}&quot;</span>
              </p>
              <div className="flex shrink-0 items-center gap-2">
                <Button variant="ghost" onClick={() => setEditingConnection(true)}>
                  Change connection
                </Button>
                <Button variant="secondary" disabled={busy === "test"} onClick={doTest}>
                  {busy === "test" ? <Spinner className="h-4 w-4" /> : null}
                  Test connection
                </Button>
              </div>
            </div>
          )}

          {connected && (onSync || onPush) && (
            <div className="mt-3 space-y-3">
              {onSync && (
                <div>
                  {/* 2.0.65: short captions + a direction icon (unused
                      elsewhere on this card until now) so marko can tell
                      what a row does at a glance, not just on hover - his
                      own report ("aby si vedel naco sluzia..a nemusel to
                      hladat"). */}
                  <p className="mb-1 flex items-center gap-1.5 section-title">
                    <IconDownload className="h-3.5 w-3.5" /> Import from sheet
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" disabled={busy === "sync"} onClick={doSync} title={syncDescription}>
                      {busy === "sync" ? <Spinner className="h-4 w-4" /> : null}
                      {busy === "sync" ? "Syncing..." : (syncLabel ?? "Sync now")}
                    </Button>
                    {secondarySync && (
                      <Button
                        variant="secondary"
                        disabled={busy === "sync2"}
                        onClick={doSecondarySync}
                        title={secondarySync.description}
                      >
                        {busy === "sync2" ? <Spinner className="h-4 w-4" /> : null}
                        {busy === "sync2" ? "Syncing..." : secondarySync.label}
                      </Button>
                    )}
                  </div>
                </div>
              )}

              {onPush && (
                <div>
                  <p className="mb-1 flex items-center gap-1.5 section-title">
                    <IconUpload className="h-3.5 w-3.5" /> Send to sheet
                  </p>
                  <div className="flex flex-wrap items-center gap-2">
                    <Button variant="secondary" disabled={busy === "push"} onClick={doPush} title={pushDescription}>
                      {busy === "push" ? <Spinner className="h-4 w-4" /> : null}
                      {busy === "push" ? "Pushing..." : (pushLabel ?? "Push to sheet")}
                    </Button>
                    {secondaryPush && (
                      <Button
                        variant="secondary"
                        disabled={busy === "push2"}
                        onClick={doSecondaryPush}
                        title={secondaryPush.description}
                      >
                        {busy === "push2" ? <Spinner className="h-4 w-4" /> : null}
                        {busy === "push2" ? "Pushing..." : secondaryPush.label}
                      </Button>
                    )}
                    {forcePush && (
                      <Button
                        variant="ghost"
                        // 2.0.65: marko's own report asked every button to be
                        // understandable at a glance - this is the one action
                        // on the whole card that can overwrite something
                        // already in the sheet (see `forcePush`'s own prop
                        // comment), so it gets a visibly different treatment
                        // from its siblings, not just a hover tooltip. `!`
                        // (Tailwind's important-modifier) guarantees this
                        // wins over the ghost variant's own default text
                        // color regardless of utility class generation order.
                        className="!text-amber-700 hover:!bg-amber-50 dark:!text-amber-500 dark:hover:!bg-amber-500/10"
                        disabled={busy === "forcePush"}
                        onClick={() => setConfirmForcePush(true)}
                        title={forcePush.description}
                      >
                        {busy === "forcePush" ? (
                          <Spinner className="h-4 w-4" />
                        ) : (
                          <IconAlertTriangle className="h-4 w-4" />
                        )}
                        {busy === "forcePush" ? "Fixing..." : forcePush.label}
                      </Button>
                    )}
                  </div>
                </div>
              )}
            </div>
          )}

          {!connected && onCreate && (
            <>
              <div className="my-4 flex items-center gap-3">
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
                <span className="text-xs text-slate-500 dark:text-slate-400">or</span>
                <div className="h-px flex-1 bg-slate-200 dark:bg-slate-800" />
              </div>
              <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
                {oauthEmail
                  ? "Don't have a sheet yet? The app can create one for you - already set up with the right columns - directly in your own Google Drive."
                  : "Don't have a sheet yet? The app can create one for you - already set up with the right columns - and share it with your Google account. No Google sign-in window."}
              </p>
              <div className="flex flex-wrap items-end gap-3">
                {!oauthEmail && (
                  <div className="min-w-[240px] flex-1">
                    <Field label="Your email (to share the new sheet with)">
                      <Input
                        type="email"
                        placeholder="you@example.com"
                        value={createEmail}
                        onChange={(e) => setCreateEmail(e.target.value)}
                      />
                    </Field>
                  </div>
                )}
                <Button
                  variant="secondary"
                  disabled={busy === "create" || (!oauthEmail && !createEmail.trim())}
                  onClick={doCreate}
                >
                  {busy === "create" ? <Spinner className="h-4 w-4" /> : <IconPlus className="h-4 w-4" />}
                  {busy === "create" ? "Creating..." : "Create a new sheet for me"}
                </Button>
              </div>
            </>
          )}

          {testResult && (
            <div className="mt-3">
              <p className={`text-xs ${testResult.ok ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                {testResult.message}
              </p>
              {testResult.hint && <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">{testResult.hint}</p>}
            </div>
          )}

          {syncResult && (
            <div className="mt-3">
              {/* 2.0.10: only labeled when there's a second action to tell it
                  apart from - Pulls' single-action card looks exactly as it
                  always did. */}
              {secondarySync && (
                <p className="mb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {syncLabel ?? "Sync now"} result
                </p>
              )}
              <SyncResultView result={syncResult} />
            </div>
          )}

          {secondarySyncResult && (
            <div className="mt-3">
              <p className="mb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{secondarySync?.label} result</p>
              <SyncResultView result={secondarySyncResult} />
            </div>
          )}

          {pushResult && (
            <div className="mt-3">
              {secondaryPush && (
                <p className="mb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {pushLabel ?? "Push to sheet"} result
                </p>
              )}
              <SyncResultView result={pushResult} />
            </div>
          )}

          {secondaryPushResult && (
            <div className="mt-3">
              <p className="mb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{secondaryPush?.label} result</p>
              <SyncResultView result={secondaryPushResult} />
            </div>
          )}

          {forcePushResult && (
            <div className="mt-3">
              <p className="mb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{forcePush?.label} result</p>
              <SyncResultView result={forcePushResult} />
            </div>
          )}

          {setupResult && (
            <div className="rounded-lg border border-slate-200 p-3 dark:border-slate-800 mt-3">
              <p className="mb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">Update sheet result</p>
              <p className="text-xs text-slate-600 dark:text-slate-300">
                {setupResult.created > 0
                  ? "Header row was missing, so it was just written - the sheet is now set up correctly."
                  : "The header row was already there - nothing needed to change."}
              </p>
              {setupResult.errors.length > 0 && (
                <div className="mt-2 max-h-40 overflow-y-auto">
                  <p className="text-xs font-medium text-red-600 dark:text-red-400">
                    {setupResult.errors.length} thing{setupResult.errors.length === 1 ? "" : "s"} didn&apos;t go through:
                  </p>
                  {setupResult.errors.map((e, i) => (
                    <p key={i} className="mt-0.5 text-xs text-red-600 dark:text-red-400">
                      {e.message}
                    </p>
                  ))}
                </div>
              )}
            </div>
          )}

          {createdUrl && (
            <div className="mt-3 rounded-lg border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-900 dark:bg-emerald-950/40">
              <p className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                New sheet created and shared - tap to select the link, then copy it to open in your browser:
              </p>
              <p className="mt-1 select-all break-all font-mono text-xs text-emerald-800 dark:text-emerald-300">
                {createdUrl}
              </p>
            </div>
          )}

          {/* 2.0.65: same "collapse once connected" treatment as the setup
              form above - this is instructional text for CONNECTING, not
              information marko needs staring at a working connection.
              "Change connection" brings it back, same as the fields. */}
          {(!connected || editingConnection) &&
            (oauthEmail ? (
              <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                An existing sheet must be yours, or shared with{" "}
                <span className="break-all font-mono text-slate-500 dark:text-slate-400">{oauthEmail}</span> as Editor.
              </p>
            ) : (
              status?.serviceAccountEmail && (
                <p className="mt-4 text-xs text-slate-500 dark:text-slate-400">
                  Share the sheet with{" "}
                  <span className="break-all font-mono text-slate-500 dark:text-slate-400">{status.serviceAccountEmail}</span>{" "}
                  (Editor access) so the app can read and write it.
                </p>
              )
            ))}

          {status?.lastPushedAt && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Last pushed: {new Date(status.lastPushedAt).toLocaleString()}
            </p>
          )}

          {status?.lastSyncedAt && (
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Last synced: {new Date(status.lastSyncedAt).toLocaleString()}
            </p>
          )}
        </>
      )}

      {forcePush && (
        <ConfirmDialog
          open={confirmForcePush}
          title={`${forcePush.label}?`}
          message={<>{forcePush.confirmMessage}</>}
          confirmLabel={forcePush.label}
          danger
          busy={busy === "forcePush"}
          onCancel={() => setConfirmForcePush(false)}
          onConfirm={async () => {
            setConfirmForcePush(false);
            await doForcePush();
          }}
        />
      )}

      <ConfirmDialog
        open={confirmDisconnect}
        title={`Disconnect ${label}?`}
        message={
          <>
            The app forgets this sheet connection. Nothing in your {label.toLowerCase()} data is deleted - you can
            reconnect (even to the same sheet) any time.
          </>
        }
        confirmLabel="Disconnect"
        danger
        busy={busy === "disconnect"}
        onCancel={() => setConfirmDisconnect(false)}
        onConfirm={doDisconnect}
      />
    </Card>
  );
}

// 1.8.3 (section 9): a small clickable "count" chip for the import preview's
// summary row - Valid/Invalid, filtering the preview table below when
// clicked. Deliberately reuses the same tone convention as ui.tsx's Badge
// (emerald=good, red=problem) rather than inventing new colors.
function ImportSummaryChip({
  label,
  tone,
  active,
  onClick,
}: {
  label: string;
  tone: "neutral" | "valid" | "error";
  active: boolean;
  onClick: () => void;
}) {
  const toneCls =
    tone === "valid"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-400 dark:ring-emerald-500/30"
      : tone === "error"
        ? "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-400 dark:ring-red-500/30"
        : "bg-slate-100 text-slate-700 ring-slate-300 dark:bg-slate-800 dark:text-slate-300 dark:ring-slate-600";
  return (
    <button
      type="button"
      onClick={onClick}
      className={`rounded-full px-3 py-1 text-xs font-medium ring-1 ring-inset transition-opacity ${toneCls} ${active ? "" : "opacity-60 hover:opacity-100"}`}
    >
      {label}
    </button>
  );
}

function CsvImportModal({
  open: isOpen,
  onClose,
  onImported,
}: {
  open: boolean;
  onClose: () => void;
  onImported: () => void;
}) {
  const toast = useToast();
  const [path, setPath] = useState<string | null>(null);
  const [preview, setPreview] = useState<CsvPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [importing, setImporting] = useState(false);
  // 1.8.3 (section 9): which preview rows are shown - set by clicking a
  // summary chip below. Preview-only; the actual import always covers every
  // row regardless of this filter (see confirmImport, unaffected).
  const [filterMode, setFilterMode] = useState<"all" | "valid" | "errors">("all");

  useEffect(() => {
    if (!isOpen) {
      setPath(null);
      setPreview(null);
      setFilterMode("all");
    }
  }, [isOpen]);

  const pickFile = async () => {
    const p = await open({ multiple: false, filters: [{ name: "CSV", extensions: ["csv"] }] });
    if (!p || Array.isArray(p)) return;
    setPath(p);
    setLoading(true);
    setPreview(null);
    setFilterMode("all");
    try {
      const res = await api.previewOrdersCsv(p);
      setPreview(res);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setLoading(false);
    }
  };

  const visibleRows = preview
    ? preview.rows.filter((r) =>
        filterMode === "valid" ? r.errors.length === 0 : filterMode === "errors" ? r.errors.length > 0 : true,
      )
    : [];

  const confirmImport = async () => {
    if (!path) return;
    setImporting(true);
    try {
      const res = await api.importOrdersCsv(path);
      if (res.errors.length > 0) {
        toast.error(`Import failed: ${res.errors[0]}${res.errors.length > 1 ? ` (+${res.errors.length - 1} more)` : ""}`);
      } else {
        toast.success(`Imported ${res.importedOrders} orders (${res.importedTickets} tickets)`);
        onImported();
        onClose();
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setImporting(false);
    }
  };

  return (
    <Modal open={isOpen} onClose={onClose} title="Import orders from CSV" width="max-w-3xl">
      {!path && (
        <div className="flex flex-col items-center gap-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 py-10">
          <IconUpload className="h-8 w-8 text-slate-300 dark:text-slate-600" />
          <p className="text-sm text-slate-500 dark:text-slate-400">Choose a CSV file to preview before importing.</p>
          <Button variant="primary" onClick={pickFile}>
            Choose CSV file...
          </Button>
        </div>
      )}

      {loading && (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-slate-500 dark:text-slate-400">
          <Spinner className="h-4 w-4" /> Reading file...
        </div>
      )}

      {preview && !loading && (
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            <ImportSummaryChip
              label={`${preview.rows.length} row${preview.rows.length === 1 ? "" : "s"}`}
              tone="neutral"
              active={filterMode === "all"}
              onClick={() => setFilterMode("all")}
            />
            <ImportSummaryChip
              label={`✓ ${preview.validCount} valid`}
              tone="valid"
              active={filterMode === "valid"}
              onClick={() => setFilterMode("valid")}
            />
            {preview.errorCount > 0 && (
              <ImportSummaryChip
                label={`✕ ${preview.errorCount} error${preview.errorCount === 1 ? "" : "s"}`}
                tone="error"
                active={filterMode === "errors"}
                onClick={() => setFilterMode("errors")}
              />
            )}
            <button className="ml-auto text-xs font-medium text-brand-600 dark:text-brand-400 hover:underline" onClick={pickFile}>
              Choose a different file
            </button>
          </div>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
            Click a count above to filter the preview below.{" "}
            {/* 1.8.3 (section 9): the spec asked for a Duplicates count too, but
                this app has no reliable way to detect one - every imported row
                gets a freshly generated order/ticket code with nothing that ties
                it back to CSV content, so there's no signal to compare against.
                Saying so here rather than showing a count that would just be
                guessing. */}
            Duplicates aren&apos;t flagged - every imported order gets a fresh code, so check the file yourself if
            you&apos;re re-importing.
          </p>

          <div className="table-flush max-h-80 rounded-lg border border-slate-200 dark:border-slate-800">
            <table className="w-full min-w-[600px] border-collapse text-xs">
              <thead>
                <tr>
                  <th className="th">#</th>
                  {preview.headers.map((h) => (
                    <th key={h} className="th">
                      {h}
                    </th>
                  ))}
                  <th className="th">Issues</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {visibleRows.length === 0 ? (
                  <tr>
                    <td className="td text-center text-slate-500 dark:text-slate-400" colSpan={preview.headers.length + 2}>
                      No rows match this filter
                    </td>
                  </tr>
                ) : (
                  visibleRows.slice(0, 100).map((r) => (
                    <tr key={r.rowNumber} className={r.errors.length> 0 ? "bg-red-50 dark:bg-red-500/10" : ""}>
                      <td className="td">{r.rowNumber}</td>
                      {preview.headers.map((h) => (
                        <td key={h} className="td whitespace-nowrap">
                          {r.values[h] ?? ""}
                        </td>
                      ))}
                      <td className="td text-red-600 dark:text-red-400">{r.errors.join("; ")}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            {visibleRows.length > 100 && (
              <p className="border-t border-slate-100 dark:border-slate-800 p-2 text-center text-xs text-slate-500 dark:text-slate-400">
                Showing first 100 of {visibleRows.length} matching rows
              </p>
            )}
          </div>

          {preview.errorCount > 0 && (
            <p className="mt-3 text-sm text-red-600 dark:text-red-400">
              Fix the highlighted rows in your CSV and re-choose the file. Nothing is imported until every row is
              valid.
            </p>
          )}
        </div>
      )}

      <ModalFooter>
        <Button variant="secondary" onClick={onClose} disabled={importing}>
          Cancel
        </Button>
        <Button
          variant="primary"
          onClick={confirmImport}
          disabled={!preview || preview.errorCount > 0 || importing || preview.rows.length === 0}
        >
          {importing ? "Importing..." : `Import ${preview?.validCount ?? ""} orders`}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

// 2.99.0: Settings -> Integrations -> Discord.
//
// WHERE THIS LIVES, and the one hazard that comes with it. Marko asked for
// it under Integrations, and that is right for what it is - an optional
// outside service you connect, like Google Sheets and the Anthropic key
// beside it. But the webhooks are stored on the SAME `NotificationConfig`
// that Settings -> Notifications owns, because Discord is another delivery
// channel. Every field of NotificationConfigInput is optional and omitting
// one leaves it alone (2.100.0), so each save here sends only what it changes.
//
// The webhook URLs are never shown. A Discord webhook URL has its token in
// the path - the URL IS the credential - so `NotificationStatus` carries
// only `discord<Name>Set: boolean`. There is no value behind the dots to
// reveal, by design; the frontend never has it.
//
// 2.113.0: marko - "prvy krat ked to neni setuped sa ti ukaze cele a potom uz
// len webhooks a vies si to otvorit a pozriet co to obsahuje, usetri to
// miesto". So two faces:
//  - nothing set up yet: the whole setup, once - how to get a webhook, the
//    four channels and what each receives, one Save;
//  - set up: one line per channel. A line opens to what that channel
//    receives (with the switches for what posts by itself), a preview of its
//    newest message drawn the way Discord draws it, and Test / Replace /
//    Remove. Under the lines, the last messages TIQR sent and how each went.
const DISCORD_CHANNELS: {
  key: DiscordDestination;
  label: string;
  short: string;
  receives: string;
  auto: { key: keyof DiscordAutoConfig; label: string }[];
}[] = [
  {
    key: "sales",
    label: "Sales",
    short: "New sales · sale emails",
    receives: "Every new sale (one message for a whole batch), and the short summary of a sale email.",
    auto: [{ key: "sales", label: "Post every new sale" }],
  },
  {
    key: "inventory",
    label: "Inventory",
    short: "New events and purchases · order emails",
    receives: "Every new event and purchase, and the short summary of a purchase or delivery email.",
    auto: [
      { key: "events", label: "Post every new event" },
      { key: "orders", label: "Post every new purchase" },
    ],
  },
  {
    key: "finance",
    label: "Finance",
    short: "Income and expenses · payouts, refunds",
    receives: "Every new income and expense, and the short summary of a payout or refund email.",
    auto: [{ key: "finance", label: "Post every new income and expense" }],
  },
  {
    key: "mail",
    label: "Mail",
    short: "Cancellations, event changes",
    receives:
      "Cancellations and event changes - and any important email whose own channel is not set. A summary never carries a one-time code or the email's text.",
    auto: [{ key: "mail", label: "Summarise important emails as they arrive (in every channel)" }],
  },
];

const DISCORD_HOOK_PREFIXES = [
  "https://discord.com/api/webhooks/",
  "https://discordapp.com/api/webhooks/",
  "https://ptb.discord.com/api/webhooks/",
  "https://canary.discord.com/api/webhooks/",
];

function discordSet(s: NotificationStatus | null, d: DiscordDestination): boolean {
  if (!s) return false;
  return d === "sales"
    ? s.discordSalesSet
    : d === "finance"
      ? s.discordFinanceSet
      : d === "inventory"
        ? s.discordInventorySet
        : s.discordMailSet;
}

function hookInput(d: DiscordDestination, url: string): NotificationConfigInput {
  return d === "sales"
    ? { discordSales: url }
    : d === "finance"
      ? { discordFinance: url }
      : d === "inventory"
        ? { discordInventory: url }
        : { discordMail: url };
}

/** Said before saving, so a half-pasted URL is caught here. */
function hookProblem(url: string): string | null {
  const u = url.trim();
  if (!u) return null;
  if (!DISCORD_HOOK_PREFIXES.some((p) => u.startsWith(p))) return "That is not a Discord webhook URL - it starts with https://discord.com/api/webhooks/";
  return null;
}

function DiscordCard() {
  const toast = useToast();
  const [status, setStatus] = useState<NotificationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [open, setOpen] = useState<DiscordDestination | null>(null);
  const [deliveries, setDeliveries] = useState<DiscordDelivery[]>([]);
  const [showLog, setShowLog] = useState(false);
  const [busy, setBusy] = useState(false);

  const apply = (s: NotificationStatus) => {
    setStatus(s);
    rememberDiscordStatus(s);
  };
  const loadDeliveries = () => api.getDiscordDeliveries().then(setDeliveries).catch(quietly("Settings: getDiscordDeliveries"));

  useEffect(() => {
    setLoading(true);
    api
      .getNotificationStatus()
      .then(apply)
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setLoading(false));
    loadDeliveries();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /** One change, saved at once. Resolves false when it was refused. */
  const save = async (input: NotificationConfigInput, done?: string): Promise<boolean> => {
    setBusy(true);
    try {
      apply(await api.setNotificationConfig(input));
      if (done) toast.success(done);
      return true;
    } catch (e) {
      toast.error(errMsg(e));
      return false;
    } finally {
      setBusy(false);
    }
  };

  if (loading || !status) {
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Spinner className="h-4 w-4" /> Loading...
        </div>
      </Card>
    );
  }

  const anySet = DISCORD_CHANNELS.some((c) => discordSet(status, c.key));
  if (!anySet) return <DiscordFirstSetup busy={busy} onSave={save} />;

  const delivered = deliveries.filter((d) => d.status === "delivered").length;
  const failed = deliveries.filter((d) => d.status === "failed").length;

  return (
    <Card className="overflow-hidden p-0">
      <div className="flex flex-wrap items-center gap-3 px-5 py-4">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Discord</h3>
        <Badge tone={status.discordEnabled ? "sold" : "available"}>{status.discordEnabled ? "On" : "Paused"}</Badge>
        <label className="ml-auto flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300">
          <input
            type="checkbox"
            className={CHECKBOX_CLASS}
            checked={status.discordEnabled}
            disabled={busy}
            onChange={(e) =>
              save(
                { discordEnabled: e.target.checked },
                e.target.checked ? "Discord is on" : "Discord is paused - nothing is posted",
              )
            }
          />
          Post to Discord
        </label>
      </div>
      <ul className="divide-y divide-slate-200/70 border-t border-slate-200/70 dark:divide-slate-800 dark:border-slate-800">
        {DISCORD_CHANNELS.map((c) => (
          <DiscordChannelRow
            key={c.key}
            channel={c}
            status={status}
            open={open === c.key}
            busy={busy}
            onToggle={() => setOpen(open === c.key ? null : c.key)}
            onSave={save}
            onTested={loadDeliveries}
          />
        ))}
      </ul>
      <div className="border-t border-slate-200/70 px-5 py-3 dark:border-slate-800">
        <button
          type="button"
          className="flex w-full items-center gap-2 text-left text-xs font-medium text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-white"
          onClick={() => {
            if (!showLog) loadDeliveries();
            setShowLog(!showLog);
          }}
        >
          <span>Recent messages</span>
          <span className="font-normal text-slate-400 dark:text-slate-500">
            {deliveries.length === 0
              ? "none since TIQR started"
              : `${delivered} delivered${failed ? ` · ${failed} failed` : ""}`}
          </span>
          <IconChevronDown className={`ml-auto h-4 w-4 transition-transform ${showLog ? "rotate-180" : ""}`} />
        </button>
        {showLog && <DiscordDeliveryList deliveries={deliveries} />}
      </div>
    </Card>
  );
}

/** The whole setup, shown only while no channel has a webhook. */
function DiscordFirstSetup({
  busy,
  onSave,
}: {
  busy: boolean;
  onSave: (input: NotificationConfigInput, done?: string) => Promise<boolean>;
}) {
  const [drafts, setDrafts] = useState<Record<DiscordDestination, string>>({ sales: "", finance: "", inventory: "", mail: "" });
  const problems = DISCORD_CHANNELS.map((c) => hookProblem(drafts[c.key])).filter(Boolean);
  const typed = DISCORD_CHANNELS.filter((c) => drafts[c.key].trim());
  const submit = () => {
    const input: NotificationConfigInput = { discordEnabled: true };
    for (const c of typed) Object.assign(input, hookInput(c.key, drafts[c.key].trim()));
    onSave(input, "Discord is set up");
  };
  return (
    <Card className="p-5">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Discord</h3>
        <Badge tone="available">Not set up</Badge>
      </div>
      <p className="text-xs text-slate-500 dark:text-slate-400">
        TIQR posts a message to Discord for every new sale, purchase, event and finance entry, and a short
        summary when an important email arrives. Every record also gets a <strong>Send to Discord</strong>{" "}
        button.
      </p>
      <ol className="mt-3 list-decimal space-y-1 pl-5 text-xs text-slate-600 dark:text-slate-300">
        <li>In Discord, open the channel&apos;s settings &rarr; Integrations &rarr; Webhooks &rarr; New Webhook.</li>
        <li>Copy Webhook URL and paste it below. One channel for everything is fine - paste the same URL into each line.</li>
        <li>Save. Anyone with the URL can post to the channel, so treat it like a password.</li>
      </ol>
      <div className="mt-4 grid gap-4 sm:grid-cols-2">
        {DISCORD_CHANNELS.map((c) => (
          <Field key={c.key} label={c.label} hint={c.receives}>
            <Input
              type="password"
              autoComplete="off"
              placeholder="https://discord.com/api/webhooks/..."
              value={drafts[c.key]}
              onChange={(e) => setDrafts((v) => ({ ...v, [c.key]: e.target.value }))}
            />
          </Field>
        ))}
      </div>
      {problems.length > 0 && <p className="mt-3 text-xs text-red-600 dark:text-red-400">{problems[0]}</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="primary" disabled={busy || typed.length === 0 || problems.length > 0} onClick={submit}>
          {busy ? <Spinner className="h-4 w-4" /> : null}
          Save and turn on
        </Button>
        <span className="text-xs text-slate-500 dark:text-slate-400">The same webhooks reach your other computer through sync.</span>
      </div>
    </Card>
  );
}

function DiscordChannelRow({
  channel,
  status,
  open,
  busy,
  onToggle,
  onSave,
  onTested,
}: {
  channel: (typeof DISCORD_CHANNELS)[number];
  status: NotificationStatus;
  open: boolean;
  busy: boolean;
  onToggle: () => void;
  onSave: (input: NotificationConfigInput, done?: string) => Promise<boolean>;
  onTested: () => void;
}) {
  const toast = useToast();
  const set = discordSet(status, channel.key);
  const [draft, setDraft] = useState("");
  const [replacing, setReplacing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<DiscordTestResult | undefined>();
  const [preview, setPreview] = useState<DiscordEmbed | null | undefined>(undefined);
  const [confirmRemove, setConfirmRemove] = useState(false);

  useEffect(() => {
    if (!open) return;
    setPreview(undefined);
    api
      .previewDiscord(channel.key)
      .then(setPreview)
      .catch(() => setPreview(null));
  }, [open, channel.key]);

  const autoOn = channel.auto.filter((a) => status.discordAuto[a.key]).length;
  const problem = hookProblem(draft);

  const saveHook = async () => {
    if (await onSave(hookInput(channel.key, draft.trim()), `${channel.label} webhook saved`)) {
      setDraft("");
      setReplacing(false);
      setResult(undefined);
    }
  };
  const test = async () => {
    setTesting(true);
    try {
      const r = await api.testDiscordWebhook(channel.key);
      setResult(r);
      if (r.status === "failed") toast.error(r.message);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setTesting(false);
      onTested();
    }
  };

  return (
    <li>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-5 py-3 text-left hover:bg-slate-50 dark:hover:bg-white/[0.03]"
      >
        <span
          className={`h-2 w-2 shrink-0 rounded-full ${set ? (status.discordEnabled ? "bg-emerald-500" : "bg-amber-500") : "bg-slate-300 dark:bg-slate-600"}`}
          aria-hidden="true"
        />
        <span className="w-20 shrink-0 text-sm font-medium text-slate-800 dark:text-slate-200">{channel.label}</span>
        <span className="min-w-0 flex-1 truncate text-xs text-slate-500 dark:text-slate-400">
          {set ? channel.short : "Not set"}
          {set && autoOn < channel.auto.length && (
            <span className="text-amber-600 dark:text-amber-400"> · {autoOn === 0 ? "nothing posts by itself" : "partly by hand"}</span>
          )}
        </span>
        <IconChevronDown className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${open ? "rotate-180" : ""}`} />
      </button>
      {open && (
        <div className="space-y-4 bg-slate-50/70 px-5 pb-5 pt-2 dark:bg-white/[0.02]">
          <DiscordRowSection title="What it receives">
            <p className="text-xs text-slate-600 dark:text-slate-300">{channel.receives}</p>
            <div className="mt-2 space-y-1.5">
              {channel.auto.map((a) => (
                <label key={a.key} className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    className={CHECKBOX_CLASS}
                    checked={status.discordAuto[a.key]}
                    disabled={busy}
                    onChange={(e) => onSave({ discordAuto: { ...status.discordAuto, [a.key]: e.target.checked } })}
                  />
                  {a.label}
                </label>
              ))}
              {/* 2.115.1, marko: "ak pride new sale tak vo webhooku by malo
                  byt hide row a seats". */}
              {channel.key === "sales" && (
                <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    className={CHECKBOX_CLASS}
                    checked={status.discordSaleOptions?.hideSeats ?? true}
                    disabled={busy}
                    onChange={(e) => onSave({ discordSaleOptions: { hideSeats: e.target.checked } })}
                  />
                  Hide the row and seats - shown on a click in Discord, the section stays in sight
                </label>
              )}
            </div>
          </DiscordRowSection>

          <DiscordRowSection title="Preview">
            {preview === undefined ? (
              <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Spinner className="h-3.5 w-3.5" /> Building the newest message...
              </div>
            ) : preview === null ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Nothing to show yet - the first {channel.label.toLowerCase()} message appears here once there is a record for it.
              </p>
            ) : (
              <>
                <DiscordEmbedPreview embed={preview} />
                <p className="mt-1 text-[11px] text-slate-400 dark:text-slate-500">
                  Built from your newest record, exactly as it would be posted. Nothing was sent.
                </p>
              </>
            )}
          </DiscordRowSection>

          <DiscordRowSection title="Webhook">
            {set && !replacing ? (
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-mono text-xs text-slate-400 dark:text-slate-500" title="Saved. TIQR never shows it again, not even to you.">
                  &bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;&bull;
                </span>
                <Button size="sm" variant="secondary" disabled={testing} onClick={test}>
                  {testing ? <Spinner className="h-3.5 w-3.5" /> : null}
                  Send a test
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setReplacing(true)}>
                  Replace
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setConfirmRemove(true)}>
                  Remove
                </Button>
              </div>
            ) : (
              <div className="flex max-w-xl flex-wrap items-start gap-2">
                <div className="min-w-[16rem] flex-1">
                  <Input
                    type="password"
                    autoComplete="off"
                    placeholder="https://discord.com/api/webhooks/..."
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                  />
                  {problem && <p className="mt-1 text-xs text-red-600 dark:text-red-400">{problem}</p>}
                </div>
                <Button size="sm" variant="primary" disabled={busy || !draft.trim() || !!problem} onClick={saveHook}>
                  Save
                </Button>
                {replacing && (
                  <Button size="sm" variant="ghost" onClick={() => setReplacing(false)}>
                    Cancel
                  </Button>
                )}
              </div>
            )}
            <DiscordTestLine result={result} />
          </DiscordRowSection>
        </div>
      )}
      <ConfirmDialog
        open={confirmRemove}
        title={`Remove the ${channel.label} webhook?`}
        message={`TIQR stops posting to this channel. ${channel.label} messages go nowhere until a webhook is set again.`}
        confirmLabel="Remove"
        danger
        onConfirm={async () => {
          if (await onSave(hookInput(channel.key, ""), `${channel.label} webhook removed`)) setConfirmRemove(false);
        }}
        onCancel={() => setConfirmRemove(false)}
      />
    </li>
  );
}

/** What TIQR sent since it started, and how each one went. */
function DiscordDeliveryList({ deliveries }: { deliveries: DiscordDelivery[] }) {
  if (deliveries.length === 0) {
    return <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Nothing was sent yet. Messages appear here as TIQR posts them.</p>;
  }
  const label = (d: DiscordDestination) => DISCORD_CHANNELS.find((c) => c.key === d)?.label ?? d;
  return (
    <ul className="mt-2 space-y-1.5">
      {deliveries.map((d, i) => (
        <li key={i} className="flex items-start gap-2 text-xs">
          <span
            className={`mt-1 h-2 w-2 shrink-0 rounded-full ${
              d.status === "delivered" ? "bg-emerald-500" : d.status === "unknown" ? "bg-amber-500" : "bg-red-500"
            }`}
            aria-hidden="true"
          />
          <span className="min-w-0 flex-1">
            <span className="text-slate-700 dark:text-slate-200">{d.title}</span>
            <span className="text-slate-400 dark:text-slate-500">
              {" "}
              · {label(d.destination)}
              {d.manual ? " · sent by hand" : ""} · {formatDateTime(d.at)}
            </span>
            {d.status !== "delivered" && <span className="block text-slate-500 dark:text-slate-400">{d.message}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

// The result of one test, shown as the backend actually reported it.
//
// Three states, not two. "unknown" is its own case and is deliberately not
// coloured as a failure: the request did not come back, which is not the
// same as Discord refusing it, and telling marko it failed would be a guess.
// Nothing here is shown as delivered unless `status === "delivered"`, which
// only a 2xx from Discord produces.
function DiscordTestLine({ result }: { result?: DiscordTestResult }) {
  if (!result) return null;
  const tone =
    result.status === "delivered"
      ? "text-emerald-600 dark:text-emerald-400"
      : result.status === "unknown"
        ? "text-amber-600 dark:text-amber-400"
        : "text-red-600 dark:text-red-400";
  const heading =
    result.status === "delivered" ? "Delivered" : result.status === "unknown" ? "Not confirmed" : "Failed";
  let when = result.testedAt;
  try {
    when = new Date(result.testedAt).toLocaleTimeString();
  } catch {
    // Leave the raw timestamp - it is still true, just less pretty.
  }
  return (
    <div className="mt-2 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
      <p className={`text-xs font-semibold ${tone}`}>
        {heading}
        {result.errorCode ? ` (${result.errorCode})` : ""}
      </p>
      <p className="mt-0.5 text-xs text-slate-600 dark:text-slate-300">{result.message}</p>
      {typeof result.retryAfterSeconds === "number" && result.retryAfterSeconds > 0 && (
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
          Try again in {result.retryAfterSeconds}s.
        </p>
      )}
      <p className="mt-1 font-mono text-[11px] text-slate-400 dark:text-slate-500">
        {when} &middot; {result.testId}
      </p>
    </div>
  );
}

function NotificationsCard() {
  const toast = useToast();
  const [status, setStatus] = useState<NotificationStatus | null>(null);
  const [loading, setLoading] = useState(true);
  const [editing, setEditing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testBusy, setTestBusy] = useState<"desktop" | "ntfy" | null>(null);
  const [testResults, setTestResults] = useState<Partial<Record<"desktop" | "ntfy", NotificationTestResult>>>({});

  const [desktopEnabled, setDesktopEnabled] = useState(false);
  const [ntfyEnabled, setNtfyEnabled] = useState(false);
  const [ntfyTopic, setNtfyTopic] = useState("");

  // Applies a freshly loaded/saved status to the form - `desktopEnabled`/
  // `ntfyEnabled` mirror it exactly; the secret field always resets to
  // blank (see this component's own doc comment above for why).
  const applyStatus = (s: NotificationStatus) => {
    setStatus(s);
    setDesktopEnabled(s.desktopEnabled);
    setNtfyEnabled(s.ntfyEnabled);
    setNtfyTopic("");
  };

  useEffect(() => {
    setLoading(true);
    api
      .getNotificationStatus()
      .then(applyStatus)
      .catch((e) => toast.error(errMsg(e)))
      .finally(() => setLoading(false));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /**
   * 2.66.0 - this read `desktopEnabled || ntfyEnabled`, which are the FORM's
   * own draft checkboxes, and that silently lost the first save this card
   * ever made.
   *
   * On a fresh install nothing is configured, so the form branch renders.
   * Tick the first checkbox and the draft flips `configured` to true while
   * `editing` is still false (it starts false and the load never sets it),
   * so `configured && !editing` below became true and swapped the form for
   * the read-only summary - taking the Save button with it. The badge read
   * "Enabled" and nothing had been written. `AiFeaturesCard` above never had
   * this because it calls `setEditing(!c)` off the LOADED value.
   *
   * "Is this configured" is a fact about what is saved, not about what is
   * being typed, so it now reads `status`. All three uses want that: the
   * badge should show what is live, the form/summary switch should not move
   * under the user mid-edit, and Cancel should only appear when there is
   * something saved to cancel back to.
   */
  const configured = !!status && (status.desktopEnabled || status.ntfyEnabled);

  const doSave = async () => {
    setSaving(true);
    try {
      // Only this card's own fields - the Discord webhooks and flag are
      // omitted, so saving here cannot switch Discord off. This is the
      // failure CI caught: `discordEnabled` had become required, and there
      // was no honest value to put here.
      const input: NotificationConfigInput = {
        desktopEnabled,
        ntfyEnabled,
        ntfyTopic: ntfyTopic.trim() ? ntfyTopic : null,
      };
      const result = await api.setNotificationConfig(input);
      applyStatus(result);
      setTestResults({});
      toast.success("Notification settings saved");
      setEditing(false);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  // Every "Send test" button acts on whatever is currently SAVED, same as
  // SheetsConnectionCard's own "Test connection" - a click here never uses
  // unsaved edits still sitting in the form (see the hint text next to the
  // Save button below).
  const doTest = async (channel: "desktop" | "ntfy") => {
    setTestBusy(channel);
    try {
      const result = await (channel === "desktop" ? api.testDesktopNotification() : api.testNtfyNotification());
      setTestResults((r) => ({ ...r, [channel]: result }));
      if (!result.success) toast.error(result.message);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setTestBusy(null);
    }
  };

  if (loading) {
    return (
      <Card className="p-5">
        <div className="flex items-center gap-2 text-sm text-slate-500 dark:text-slate-400">
          <Spinner className="h-4 w-4" /> Loading...
        </div>
      </Card>
    );
  }

  const TestResultLine = ({ channel }: { channel: "desktop" | "ntfy" }) => {
    const result = testResults[channel];
    if (!result) return null;
    return (
      <span className={`text-xs ${result.success ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
        {result.message}
      </span>
    );
  };

  return (
    <Card className="p-5">
      <div className="mb-1 flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Notifications</h3>
        <Badge tone={configured ? "sold" : "available"}>{configured ? "Enabled" : "Off"}</Badge>
      </div>
      <p className="mb-4 text-xs text-slate-500 dark:text-slate-400">
        The same things the Dashboard&apos;s bell tracks. At most one per category per day, and only while TIQR
        Manager is running.
      </p>

      {configured && !editing ? (
        <div className="mb-1 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-800/40">
          <p className="min-w-0 truncate text-xs text-slate-500 dark:text-slate-400">
            {[desktopEnabled && "Desktop", ntfyEnabled && "ntfy"].filter(Boolean).join(", ")}
          </p>
          <Button variant="ghost" onClick={() => setEditing(true)}>
            Change settings
          </Button>
        </div>
      ) : (
        <div className="space-y-5">
          <div>
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                className={CHECKBOX_CLASS}
                checked={desktopEnabled}
                onChange={(e) => setDesktopEnabled(e.target.checked)}
              />
              Desktop notifications
            </label>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Shows a system notification while TIQR Manager is open. No setup needed.
            </p>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button variant="secondary" disabled={testBusy === "desktop"} onClick={() => doTest("desktop")}>
                {testBusy === "desktop" ? <Spinner className="h-4 w-4" /> : null}
                Send test
              </Button>
              <TestResultLine channel="desktop" />
            </div>
          </div>

          <div className="border-t border-slate-200 pt-4 dark:border-slate-800">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-700 dark:text-slate-200">
              <input
                type="checkbox"
                className={CHECKBOX_CLASS}
                checked={ntfyEnabled}
                onChange={(e) => setNtfyEnabled(e.target.checked)}
              />
              ntfy (mobile push)
            </label>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Needs the free ntfy app on your phone - no account. Pick a hard-to-guess topic below and subscribe to
              that exact phrase in the app; anyone who knows it can read your notifications.
            </p>
            <div className="mt-2 max-w-sm">
              <Field
                label="Topic"
                hint={status?.ntfyTopicSet ? "Already saved - leave blank to keep it." : undefined}
              >
                <Input
                  type="password"
                  autoComplete="off"
                  placeholder={status?.ntfyTopicSet ? "Leave blank to keep the current topic" : "e.g. tiqr-marko-8k2f"}
                  value={ntfyTopic}
                  onChange={(e) => setNtfyTopic(e.target.value)}
                />
              </Field>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-2">
              <Button variant="secondary" disabled={testBusy === "ntfy"} onClick={() => doTest("ntfy")}>
                {testBusy === "ntfy" ? <Spinner className="h-4 w-4" /> : null}
                Send test
              </Button>
              <TestResultLine channel="ntfy" />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-slate-200 pt-4 dark:border-slate-800">
            <Button variant="primary" disabled={saving} onClick={doSave}>
              {saving ? <Spinner className="h-4 w-4" /> : null}
              Save
            </Button>
            {configured && (
              <Button
                variant="ghost"
                onClick={() => {
                  if (status) applyStatus(status);
                  setEditing(false);
                }}
              >
                Cancel
              </Button>
            )}
            <span className="text-xs text-slate-500 dark:text-slate-400">
              &quot;Send test&quot; uses whatever is currently saved - save first if you just changed something.
            </span>
          </div>
        </div>
      )}
    </Card>
  );
}

/** 2.38.0: the three things a new TIQR user gets wrong first, in the order
 *  they hit them. Kept as data rather than prose so the Guide card can lay
 *  them out as a row - the same three facts the old paragraph carried. */
const GUIDE_ESSENTIALS = [
  {
    term: "The event comes first",
    detail: "Orders, tickets and sales all hang off an event, so it is the thing you create before anything else.",
  },
  {
    term: "An order creates its tickets",
    detail: "It splits the cost across them for you. A per-ticket price is never something you type in.",
  },
  {
    term: "A sale needs the fee",
    detail: "Leave the platform's cut out and the profit the app shows you is optimistic rather than real.",
  },
];

/** 2.116.0: what went wrong, in a form that is safe to send - built by the
 *  backend (src-tauri/src/diag.rs): counts and states, the last log lines and
 *  crash notes, with names, e-mail addresses, keys and record contents left
 *  out. */
function DiagnosticsCard() {
  const toast = useToast();
  const [busy, setBusy] = useState<"" | "copy" | "save">("");
  const copy = async () => {
    setBusy("copy");
    try {
      const text = await api.exportDiagnostics();
      if (await copyText(text)) toast.success("Diagnostic report copied - paste it into a message to marko.");
      else toast.error("The report could not be copied - use Save to a file instead.");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };
  const saveFile = async () => {
    setBusy("save");
    try {
      const stamp = new Date().toISOString().slice(0, 10);
      const path = await save({ defaultPath: `TIQR-diagnostics-${stamp}.txt`, filters: [{ name: "Text", extensions: ["txt"] }] });
      if (!path) return;
      await api.saveDiagnostics(path);
      toast.success("Diagnostic report saved.");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusy("");
    }
  };
  return (
    <Card className="p-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Diagnostic report</h3>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            When something goes wrong, this is what to send. It holds the version, how many records there are,
            the state of sync, and the last problems TIQR noted - never names, e-mail addresses, passwords, keys
            or what your records say.
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" disabled={busy !== ""} onClick={() => void copy()}>
            {busy === "copy" ? <Spinner className="h-4 w-4" /> : "Copy report"}
          </Button>
          <Button variant="secondary" disabled={busy !== ""} onClick={() => void saveFile()}>
            {busy === "save" ? <Spinner className="h-4 w-4" /> : "Save to a file"}
          </Button>
        </div>
      </div>
    </Card>
  );
}

/** 2.23.0: Settings -> Support. Two things marko asked for, in one card each.
 *
 * The guide is written for someone opening TIQR for the first time, in the
 * order the app actually wants to be used - it is not a feature list, and it
 * names the three things that are genuinely surprising (money is entered as a
 * decimal but stored to the cent, an order creates its tickets for you, and
 * sync is automatic once switched on).
 *
 * The suggestion box writes one document to Firestore and reads nothing back.
 * The rules (firestore.rules) let anyone signed in POST one and let nobody but
 * an admin read the collection, so a user can never see another user's note -
 * or even their own after sending it. That is deliberate: this is a postbox,
 * not a forum, and pretending otherwise would invite a reply that never comes.
 *
 * TWO MANUAL STEPS make this live, and nothing in the app can do either:
 * publish the rules in the Firebase Console, and set `admin: true` on marko's
 * own users/{uid} doc. Until then, sending fails with a permission error and
 * the inbox stays hidden - the safe way round, and the error below says so in
 * plain words rather than showing a raw Firebase code.
 */
function SupportCards() {
  const toast = useToast();
  const { user, isAdmin } = useAuth();
  const [version, setVersion] = useState("");
  const [text, setText] = useState("");
  const [kind, setKind] = useState<"idea" | "problem" | "question">("idea");
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState(false);
  const [inbox, setInbox] = useState<SuggestionDoc[] | null>(null);
  const [inboxBusy, setInboxBusy] = useState(false);
  // 2.25.0: marko asked for people to be able to add a photo. One picture,
  // optional, and never required for a suggestion to send.
  const [image, setImage] = useState<string | null>(null);
  const [imageBusy, setImageBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    api.getAppInfo().then((i) => setVersion(i.version)).catch(() => setVersion(""));
  }, []);

  const send = async () => {
    const trimmed = text.trim();
    if (!trimmed) {
      toast.error("Write what you'd like changed first.");
      return;
    }
    setSending(true);
    try {
      await addDoc(collection(db, "suggestions"), {
        uid: auth.currentUser?.uid ?? "",
        email: user?.email ?? "",
        name: user?.name ?? "",
        kind,
        text: trimmed.slice(0, 2000),
        // Always written, `null` when there is no picture, so the inbox and
        // the security rule both see one consistent shape.
        image,
        status: "new",
        appVersion: version,
        createdAt: serverTimestamp(),
      });
      setText("");
      setImage(null);
      if (fileRef.current) fileRef.current.value = "";
      setSent(true);
      toast.success("Sent. Thanks - it lands straight in marko's inbox.");
    } catch {
      // Deliberately not the raw Firebase message: "Missing or insufficient
      // permissions" tells the person who typed it nothing they can act on.
      toast.error("Couldn't send that - the suggestion box isn't switched on yet for this account.");
    } finally {
      setSending(false);
    }
  };

  const loadInbox = async () => {
    setInboxBusy(true);
    try {
      const snap = await getDocs(query(collection(db, "suggestions"), orderBy("createdAt", "desc"), limit(50)));
      setInbox(
        snap.docs.map((d) => {
          const v = d.data() as Record<string, unknown>;
          const created = v.createdAt as { toDate?: () => Date } | undefined;
          return {
            id: d.id,
            email: typeof v.email === "string" ? v.email : "",
            name: typeof v.name === "string" ? v.name : "",
            kind: typeof v.kind === "string" ? v.kind : "idea",
            text: typeof v.text === "string" ? v.text : "",
            appVersion: typeof v.appVersion === "string" ? v.appVersion : "",
            // Only a data URL is rendered. Anything else - a remote URL, a
            // stray string - is dropped rather than handed to an img element.
            image:
              typeof v.image === "string" && v.image.startsWith("data:image/") ? v.image : null,
            // serverTimestamp() is null for a beat on the writer's own device
            // until the server fills it in - shown as "just now" rather than
            // as a broken date.
            createdAt: created?.toDate ? created.toDate().toISOString() : null,
          };
        }),
      );
    } catch {
      toast.error("Couldn't read the inbox - check the Firestore rules are published.");
      setInbox([]);
    } finally {
      setInboxBusy(false);
    }
  };

  return (
    <div className="grid grid-cols-1 gap-4 lg:max-w-6xl">
      {/* 2.25.0: the guide is something that HAPPENS, not something you
          read. See components/Tour.tsx.
          2.38.0: marko asked for it to look better and more professional
          while staying simple, so the gradient hero is gone - it was the
          loudest thing in Settings and said the least. What is left is the
          same two pieces of information it always carried: the tour, and the
          three things people get wrong before they take it. The three are now
          a scannable row instead of one run-on sentence, and the step count
          comes from the tour itself rather than a number typed here. */}
      <Card className="p-5">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Guided tour</h3>
            <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {TOUR_STEP_COUNT} steps through the real screens, each one pointing at the thing it is
              talking about. About two minutes; Esc ends it at any point.
            </p>
          </div>
          <Button variant="primary" onClick={startTour}>
            Start the tour
          </Button>
        </div>

        <div className="mt-4 border-t border-line pt-4">
          <p className="section-title mb-2.5">Three things to know before you start</p>
          <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
            {GUIDE_ESSENTIALS.map((item) => (
              <div key={item.term} className="rounded-lg bg-surface-sunken p-3">
                <dt className="text-[12.5px] font-semibold text-slate-800 dark:text-slate-200">{item.term}</dt>
                <dd className="mt-1 text-[11.5px] leading-relaxed text-slate-500 dark:text-slate-400">
                  {item.detail}
                </dd>
              </div>
            ))}
          </dl>
        </div>
      </Card>

      <DiagnosticsCard />

      <Card className="p-5">
        <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Suggest a change</h3>
        <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
          Goes straight to marko. A postbox, not a chat - there is no reply thread.
        </p>
        <div className="mb-3 flex flex-wrap gap-2">
          {([
            ["idea", "Idea"],
            ["problem", "Something's wrong"],
            ["question", "Question"],
          ] as const).map(([k, label]) => (
            <button
              key={k}
              type="button"
              onClick={() => setKind(k)}
              aria-pressed={kind === k}
              className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                kind === k
                  ? "border-brand-500 bg-brand-50 text-brand-700 dark:bg-brand-500/10 dark:text-brand-300"
                  : "border-slate-200 text-slate-600 hover:bg-slate-50 dark:border-slate-800 dark:text-slate-400 dark:hover:bg-slate-800/60"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <textarea
          value={text}
          onChange={(e) => {
            setText(e.target.value);
            setSent(false);
          }}
          rows={4}
          maxLength={2000}
          placeholder="Tell us what you would change or add…"
          className="w-full rounded-lg border border-slate-200 bg-surface px-3 py-2 text-sm text-slate-800 placeholder:text-slate-400 focus:border-brand-500 focus:outline-none dark:border-slate-800 dark:text-slate-100 dark:placeholder:text-slate-600"
        />
        {/* 2.25.0: one optional picture. A screenshot says in one look what a
            paragraph gets wrong - and it is resized here before it is sent,
            so a 12 MP phone photo is not what leaves the machine. */}
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp,image/gif"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (!file) return;
              setImageBusy(true);
              shrinkImage(file)
                .then((url) => {
                  setImage(url);
                  setSent(false);
                })
                .catch(() =>
                  toast.error(
                    "That picture could not be used. Try a screenshot, or a smaller image - one photo has to fit in one message.",
                  ),
                )
                .finally(() => setImageBusy(false));
            }}
          />
          <Button variant="secondary" disabled={imageBusy} onClick={() => fileRef.current?.click()}>
            {imageBusy ? <Spinner className="h-4 w-4" /> : <IconUpload className="h-4 w-4" />}
            {image ? "Replace picture" : "Add a picture"}
          </Button>
          {image && (
            <span className="flex items-center gap-2">
              <img
                src={image}
                alt="Attached screenshot"
                className="h-10 w-16 rounded border border-slate-200 object-cover dark:border-slate-700"
              />
              <button
                type="button"
                onClick={() => {
                  setImage(null);
                  if (fileRef.current) fileRef.current.value = "";
                }}
                className="text-xs font-medium text-slate-400 underline-offset-2 hover:underline dark:text-slate-500"
              >
                Remove
              </button>
            </span>
          )}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-3">
          <Button variant="primary" disabled={sending || text.trim().length === 0} onClick={send}>
            {sending ? <Spinner className="h-4 w-4" /> : null}
            Send to marko
          </Button>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            {sent
              ? "Sent."
              : `${text.trim().length}/2000${image ? " · 1 picture" : ""} · sent with your email and app version`}
          </span>
        </div>
      </Card>

      {isAdmin && (
        <Card className="p-5">
          <div className="mb-1 flex items-center gap-2">
            <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Inbox</h3>
            <Badge tone="demo">admin</Badge>
          </div>
          <p className="mb-3 text-xs text-slate-500 dark:text-slate-400">
            Everything anyone has sent, newest first. Read-only here - marking one handled happens in the Firebase
            Console, the same place approvals do.
          </p>
          {inbox === null ? (
            <Button variant="secondary" disabled={inboxBusy} onClick={loadInbox}>
              {inboxBusy ? <Spinner className="h-4 w-4" /> : <IconRefresh className="h-4 w-4" />}
              Load suggestions
            </Button>
          ) : inbox.length === 0 ? (
            <EmptyState icon={<IconInfo className="h-5 w-5" />} title="Nothing sent yet" />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-slate-800">
              {inbox.map((s) => (
                <li key={s.id} className="py-3">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone={s.kind === "problem" ? "unpaid" : s.kind === "question" ? "listed" : "available"}>
                      {s.kind}
                    </Badge>
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      {s.name || s.email || "unknown"}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {s.createdAt ? formatDateTime(s.createdAt) : "just now"}
                      {s.appVersion ? ` · v${s.appVersion}` : ""}
                    </span>
                  </div>
                  <p className="mt-1.5 whitespace-pre-wrap text-sm text-slate-700 dark:text-slate-300">{s.text}</p>
                  {s.image && (
                    <img
                      src={s.image}
                      alt="Sent with this suggestion"
                      className="mt-2 max-h-72 rounded-lg border border-slate-200 object-contain dark:border-slate-700"
                    />
                  )}
                </li>
              ))}
            </ul>
          )}
        </Card>
      )}
    </div>
  );
}
