// 2.118.0: Scrape codes - presale codes out of mailboxes, by rules and for free
// (src-tauri/src/commands/code_scrape.rs). What the subject says (and who sends
// it), how many mails and how old; every code those mails carry, newest first,
// each with the mail it came from. A code the rules are not sure of says so and
// shows the line it was on; a mail that matched with no code in it is listed
// too, so nothing is dropped without a word.
// 2.120.0: Spam is read too (on unless unticked); a code from Spam says so.
import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { listen } from "@tauri-apps/api/event";
import { api, errMsg } from "../lib/api";
import type { FoundCode, ScrapeMailbox, ScrapeMailboxReport, ScrapeOutcome, ScrapeProgress } from "../lib/types";
import { copyText } from "../lib/clipboard";
import { formatDateTime } from "../lib/format";
import { quietly } from "../lib/diagnostics";
import { IS_PHONE } from "../lib/platform";
import { useToast } from "../lib/toast";
import { Badge, Button, Card, CHECKBOX_CLASS, EmptyState, Field, Input, PageHeader, Select, Spinner } from "../components/ui";
import { IconCopy, IconSearch, IconSettings, IconX } from "../components/icons";
import { ScrapeMailboxesCard } from "../components/ScrapeMailboxes";

type Form = { subject: string; from: string; beforeCode: string; limit: number; days: number; includeSpam: boolean };

const FORM_KEY = "tiqr-scrape-codes-form";
// 2.120.0: Spam is read too unless unticked - a form saved before keeps it on.
const DEFAULT_FORM: Form = { subject: "", from: "", beforeCode: "", limit: 100, days: 7, includeSpam: true };

// 2.121.0: up to 5000 (code_scrape.rs MAX_LIMIT), "pridaj citanie do 5000 mailov".
const LIMITS = [25, 50, 100, 250, 500, 1000, 2500, 5000];
const AGES: [number, string][] = [
  [1, "1 day"],
  [3, "3 days"],
  [7, "7 days"],
  [14, "14 days"],
  [30, "30 days"],
  [90, "90 days"],
  [365, "1 year"],
  [0, "Any age"],
];

function readForm(): Form {
  try {
    const saved = JSON.parse(localStorage.getItem(FORM_KEY) ?? "null") as Partial<Form> | null;
    return { ...DEFAULT_FORM, ...(saved ?? {}) };
  } catch {
    return DEFAULT_FORM;
  }
}

function progressLine(p: ScrapeProgress): string {
  const where = p.spam ? `${p.mailbox} · Spam` : p.mailbox;
  switch (p.stage) {
    case "connecting":
      return `${p.mailbox}: connecting...`;
    case "searching":
      return `${where}: finding the mail...`;
    case "looking":
      return `${where}: looked at ${p.done.toLocaleString()} of ${p.total.toLocaleString()} mails...`;
    case "reading":
      return `${p.mailbox}: read ${p.done} of ${p.total} matching mails...`;
  }
}

/** One mailbox's line under the results: how many matched, and of those how
 *  many were in Spam. */
function reportLine(m: ScrapeMailboxReport): string {
  const line = `${m.mailbox}: ${m.read} of ${m.lookedAt.toLocaleString()} mails matched`;
  return m.spamFolder && m.spamRead > 0 ? `${line} (${m.spamRead} in Spam)` : line;
}

export default function ScrapeCodes() {
  const toast = useToast();
  const [boxes, setBoxes] = useState<ScrapeMailbox[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [form, setForm] = useState<Form>(readForm);
  const [running, setRunning] = useState(false);
  const [progress, setProgress] = useState<ScrapeProgress | null>(null);
  const [outcome, setOutcome] = useState<ScrapeOutcome | null>(null);
  const [eachOnce, setEachOnce] = useState(true);
  const [showMissed, setShowMissed] = useState(false);

  useEffect(() => {
    if (IS_PHONE) return;
    api
      .listScrapeMailboxes()
      .then((list) => {
        setBoxes(list);
        setChosen(new Set(list.filter((b) => b.hasPassword).map((b) => b.id)));
      })
      .catch(quietly("ScrapeCodes: mailboxes"));
  }, []);

  useEffect(() => {
    if (IS_PHONE) return;
    let off: (() => void) | undefined;
    listen<ScrapeProgress>("code-scrape-progress", (e) => setProgress(e.payload))
      .then((u) => (off = u))
      .catch(quietly("ScrapeCodes: progress"));
    return () => off?.();
  }, []);

  const set = (patch: Partial<Form>) => {
    const next = { ...form, ...patch };
    setForm(next);
    try {
      localStorage.setItem(FORM_KEY, JSON.stringify(next));
    } catch {
      // A browser that keeps nothing: the form starts empty next time.
    }
  };

  const scrape = async () => {
    setRunning(true);
    setOutcome(null);
    setProgress(null);
    setShowMissed(false);
    try {
      const r = await api.scrapeCodes({ mailboxIds: [...chosen], ...form });
      setOutcome(r);
      if (r.cancelled) toast.info("Stopped - what was read so far is below.");
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setRunning(false);
      setProgress(null);
    }
  };

  const stop = () => {
    api.cancelCodeScrape().catch(quietly("ScrapeCodes: stop"));
  };

  /** Each code once (its newest mail, and in how many mails it was), or every
   *  mail's code. */
  const rows: FoundCode[] = useMemo(() => {
    if (!outcome) return [];
    if (!eachOnce) return outcome.codes;
    const seen = new Set<string>();
    return outcome.codes.filter((c) => {
      const key = c.code.toUpperCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [outcome, eachOnce]);

  const copy = async (text: string, what: string) => {
    if (await copyText(text)) toast.success(`${what} copied.`);
    else toast.error("Could not copy - select the text and copy it by hand.");
  };

  const copyAll = () => copy(rows.map((c) => c.code).join("\n"), rows.length === 1 ? "1 code" : `${rows.length} codes`);
  const copyTable = () =>
    copy(
      ["Code\tTo\tReceived\tFrom\tSubject", ...rows.map((c) => [c.code, c.to, formatDateTime(c.receivedAt), c.from, c.subject].join("\t"))].join("\n"),
      "The table",
    );

  if (IS_PHONE) {
    return (
      <div>
        <PageHeader title="Scrape codes" />
        <EmptyState
          icon={<IconSearch className="h-5 w-5" />}
          title="Scrape codes is in TIQR on the computer"
          description="A phone's browser cannot connect to a mailbox. Scrape the codes on the computer."
        />
      </div>
    );
  }

  const ready = boxes !== null && boxes.length > 0;
  const toCheck = rows.filter((c) => !c.sure).length;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Scrape codes"
        subtitle="Presale codes out of your mailboxes - read only, found by rules, free."
        actions={
          ready && (
            <Link to="/settings/integrations">
              <Button>
                <IconSettings className="h-4 w-4" /> Mailboxes
              </Button>
            </Link>
          )
        }
      />

      {boxes === null ? (
        <Spinner className="h-5 w-5" />
      ) : !ready ? (
        <div className="lg:max-w-2xl">
          <ScrapeMailboxesCard
            onChange={(list) => {
              setBoxes(list);
              setChosen(new Set(list.filter((b) => b.hasPassword).map((b) => b.id)));
            }}
          />
        </div>
      ) : (
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap gap-x-5 gap-y-2">
            {boxes.map((b) => (
              <label key={b.id} className="flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  className={CHECKBOX_CLASS}
                  checked={chosen.has(b.id)}
                  disabled={!b.hasPassword || running}
                  onChange={(e) => {
                    const next = new Set(chosen);
                    if (e.target.checked) next.add(b.id);
                    else next.delete(b.id);
                    setChosen(next);
                  }}
                />
                {b.email}
              </label>
            ))}
          </div>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <Field label="Subject contains" hint="Every word has to be in the subject - presale, code, the artist...">
              <Input value={form.subject} onChange={(e) => set({ subject: e.target.value })} placeholder="presale code" />
            </Field>
            <Field label="From (optional)" hint="Who sends it - ticketmaster, livenation...">
              <Input value={form.from} onChange={(e) => set({ from: e.target.value })} placeholder="ticketmaster" />
            </Field>
            <Field
              label="Emails to read"
              hint={`In each mailbox, ${form.includeSpam ? "Spam included, " : ""}newest first.${
                form.limit > 1000 ? " This many takes a few minutes." : ""
              }`}
            >
              <Select value={form.limit} onChange={(e) => set({ limit: Number(e.target.value) })}>
                {LIMITS.map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Not older than">
              <Select value={form.days} onChange={(e) => set({ days: Number(e.target.value) })}>
                {AGES.map(([d, label]) => (
                  <option key={d} value={d}>
                    {label}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
            <Field
              label="Text right before the code (optional)"
              hint="Only when a code is missed or wrong - copy what the mail prints in front of it, e.g. Your code is"
            >
              <Input value={form.beforeCode} onChange={(e) => set({ beforeCode: e.target.value })} placeholder="Your presale code:" />
            </Field>
            <Field label="Spam" hint="Codes from Spam are marked Spam. Nothing is moved out of it.">
              {/* Field is a <label> already: a span here, not a label in a label. */}
              <span className="flex h-10 items-center gap-2 text-sm text-slate-700 dark:text-slate-300">
                <input
                  type="checkbox"
                  className={CHECKBOX_CLASS}
                  checked={form.includeSpam}
                  disabled={running}
                  onChange={(e) => set({ includeSpam: e.target.checked })}
                />
                Read Spam too
              </span>
            </Field>
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-3">
            {running ? (
              <Button onClick={stop}>
                <IconX className="h-4 w-4" /> Stop
              </Button>
            ) : (
              <Button
                variant="primary"
                disabled={chosen.size === 0 || (!form.subject.trim() && !form.from.trim())}
                onClick={scrape}
              >
                <IconSearch className="h-4 w-4" /> Scrape
              </Button>
            )}
            {running && (
              <span className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400">
                <Spinner className="h-3.5 w-3.5" />
                {progress ? progressLine(progress) : "Starting..."}
              </span>
            )}
          </div>
        </Card>
      )}

      {outcome && (
        <Card className="p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-semibold text-slate-800 dark:text-slate-200">
                {rows.length === 1 ? "1 code" : `${rows.length} codes`}
                {toCheck > 0 && <span className="font-normal text-amber-700 dark:text-amber-400"> · {toCheck} to check</span>}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                {outcome.mailboxes
                  .filter((m) => !m.error)
                  .map(reportLine)
                  .join(" · ")}
                {outcome.withoutCode.length > 0 && ` · ${outcome.withoutCode.length} without a code`}
              </p>
              {outcome.mailboxes
                .filter((m) => m.error)
                .map((m) => (
                  <p key={m.mailbox} className="mt-1 text-xs font-medium text-red-600 dark:text-red-400">
                    {m.error?.includes(m.mailbox) ? m.error : `${m.mailbox}: ${m.error}`}
                  </p>
                ))}
              {outcome.mailboxes
                .filter((m) => !m.error && m.spamNote)
                .map((m) => (
                  <p key={`${m.mailbox}-spam`} className="mt-1 text-xs text-amber-700 dark:text-amber-400">
                    {m.mailbox}: {m.spamNote}
                  </p>
                ))}
            </div>
            {rows.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                <label className="mr-2 flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <input type="checkbox" className={CHECKBOX_CLASS} checked={eachOnce} onChange={(e) => setEachOnce(e.target.checked)} />
                  Each code once
                </label>
                <Button size="sm" variant="primary" onClick={copyAll}>
                  <IconCopy className="h-3.5 w-3.5" /> Copy all codes
                </Button>
                <Button size="sm" onClick={copyTable}>
                  <IconCopy className="h-3.5 w-3.5" /> Copy as table
                </Button>
              </div>
            )}
          </div>

          {rows.length === 0 ? (
            <EmptyState
              bare
              icon={<IconSearch className="h-5 w-5" />}
              title="No codes in the mails read"
              description={
                outcome.withoutCode.length > 0
                  ? "Some mails matched - open the list below, and if the code is there, fill in the text right before it."
                  : "No mail matched. Try fewer words in the subject, or an older range."
              }
            />
          ) : (
            <div className="table-shell">
              <table className="w-full table-fixed border-collapse">
                <colgroup>
                  <col className="w-[22%]" />
                  <col className="w-[20%]" />
                  <col className="w-[16%]" />
                  <col className="w-[18%]" />
                  <col className="w-[24%]" />
                </colgroup>
                <thead>
                  <tr>
                    <th className="th-c">Code</th>
                    <th className="th-c">To</th>
                    <th className="th-c">Received</th>
                    <th className="th-c">From</th>
                    <th className="th-c">Subject</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((c, i) => (
                    <tr key={`${c.code}-${c.mailbox}-${c.receivedAt}-${i}`}>
                      <td className="td-c align-top">
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => copy(c.code, c.code)}
                            title="Copy"
                            className="min-w-0 truncate font-mono text-[13px] font-semibold text-slate-900 hover:text-brand-600 dark:text-slate-100 dark:hover:text-brand-300"
                          >
                            {c.code}
                          </button>
                          <IconCopy className="h-3.5 w-3.5 shrink-0 text-slate-400" />
                        </div>
                        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1">
                          {c.inSpam && (
                            <Badge tone="available" title="This mail was in Spam">
                              Spam
                            </Badge>
                          )}
                          {!c.sure && (
                            <Badge tone="pending" title={c.context}>
                              check
                            </Badge>
                          )}
                          {eachOnce && c.seenIn > 1 && (
                            <span className="text-[11px] text-slate-500 dark:text-slate-400">in {c.seenIn} mails</span>
                          )}
                        </div>
                        {!c.sure && <p className="mt-1 line-clamp-2 text-[11px] text-slate-500 dark:text-slate-400">{c.context}</p>}
                      </td>
                      <td className="td-c align-top truncate" title={c.to}>
                        {c.to || "-"}
                      </td>
                      {/* 2.120.0: wraps in a narrow window rather than run into From. */}
                      <td className="td-c align-top">{formatDateTime(c.receivedAt)}</td>
                      <td className="td-c align-top truncate" title={c.from}>
                        {c.from}
                      </td>
                      <td className="td-c align-top truncate" title={c.subject}>
                        {c.subject}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {outcome.withoutCode.length > 0 && (
            <div className="mt-4">
              <button
                type="button"
                onClick={() => setShowMissed(!showMissed)}
                className="text-xs font-medium text-brand-600 hover:underline dark:text-brand-300"
              >
                {showMissed ? "Hide" : "Show"} the {outcome.withoutCode.length} matching mails without a code
              </button>
              {showMissed && (
                <ul className="mt-2 divide-y divide-line rounded-xl border border-line">
                  {outcome.withoutCode.map((m, i) => (
                    <li key={`${m.mailbox}-${m.receivedAt}-${i}`} className="px-3.5 py-2 text-xs">
                      <p className="truncate font-medium text-slate-800 dark:text-slate-200">{m.subject || "(no subject)"}</p>
                      <p className="truncate text-slate-500 dark:text-slate-400">
                        {m.inSpam && "Spam · "}
                        {formatDateTime(m.receivedAt)} · {m.from} · to {m.to || m.mailbox}
                      </p>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </Card>
      )}
    </div>
  );
}
