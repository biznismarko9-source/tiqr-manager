// 2.118.0: the mailboxes Scrape codes reads (commands/code_scrape.rs) - in
// Settings -> Integrations, and on the Scrape codes screen until there is one.
// A password goes to this computer's own store and never comes back to the
// screen; a mailbox only says whether it has one.
import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, errMsg } from "../lib/api";
import type { ScrapeMailbox } from "../lib/types";
import { quietly } from "../lib/diagnostics";
import { useToast } from "../lib/toast";
import { Button, Card, ConfirmDialog, Field, Input, Spinner } from "./ui";
import { IconCheck, IconExternalLink, IconPlus, IconTrash } from "./icons";

const APP_PASSWORDS = "https://myaccount.google.com/apppasswords";

const isGmail = (email: string) => /@(gmail|googlemail)\.com$/i.test(email.trim());

export function ScrapeMailboxesCard({ onChange }: { onChange?: (boxes: ScrapeMailbox[]) => void }) {
  const toast = useToast();
  const [boxes, setBoxes] = useState<ScrapeMailbox[] | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [host, setHost] = useState("");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState<string | null>(null);
  const [newPassword, setNewPassword] = useState<{ id: string; value: string } | null>(null);
  const [removing, setRemoving] = useState<ScrapeMailbox | null>(null);

  const show = (list: ScrapeMailbox[]) => {
    setBoxes(list);
    onChange?.(list);
  };

  useEffect(() => {
    api.listScrapeMailboxes().then(show).catch(quietly("ScrapeMailboxes: list"));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const gmail = isGmail(email);

  const add = async () => {
    setSaving(true);
    try {
      const saved = await api.saveScrapeMailbox({ email, password, host: gmail ? null : host });
      show([...(boxes ?? []), saved]);
      setEmail("");
      setPassword("");
      setHost("");
      toast.success(`${saved.email} added. Try it with Test.`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const test = async (box: ScrapeMailbox) => {
    setTesting(box.id);
    try {
      const r = await api.testScrapeMailbox(box.id);
      const spam = r.spamFolder ? ` and ${r.spamMessages.toLocaleString()} in ${r.spamFolder}` : "";
      toast.success(`${box.email}: connected, ${r.messages.toLocaleString()} mails in ${r.folder}${spam}.`);
      // 2.120.0: Scrape codes reads Spam too - say when it cannot.
      if (!r.spamFolder) {
        toast.info(
          isGmail(box.email)
            ? `${box.email} shows no Spam folder over IMAP. In Gmail: Settings, See all settings, Labels, and tick Show in IMAP next to Spam.`
            : `${box.email} shows no Spam folder over IMAP, so Scrape codes reads only its inbox.`,
        );
      }
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setTesting(null);
    }
  };

  const savePassword = async () => {
    if (!newPassword || !boxes) return;
    const box = boxes.find((b) => b.id === newPassword.id);
    if (!box) return;
    setSaving(true);
    try {
      const saved = await api.saveScrapeMailbox({ id: box.id, email: box.email, host: box.host, port: box.port, password: newPassword.value });
      show(boxes.map((b) => (b.id === saved.id ? saved : b)));
      setNewPassword(null);
      toast.success(`New password saved for ${saved.email}.`);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  const remove = async () => {
    if (!removing || !boxes) return;
    try {
      await api.deleteScrapeMailbox(removing.id);
      show(boxes.filter((b) => b.id !== removing.id));
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setRemoving(null);
    }
  };

  return (
    <Card className="p-5">
      <h3 className="mb-1 text-sm font-semibold text-slate-800 dark:text-slate-200">Mailboxes for Scrape codes</h3>
      <p className="mb-4 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
        TIQR only reads them: nothing is marked as read, moved or deleted. The password stays on this computer - not in
        backups, sync or logs.
      </p>

      {boxes === null ? (
        <Spinner className="h-4 w-4" />
      ) : (
        boxes.length > 0 && (
          <ul className="mb-5 divide-y divide-line rounded-xl border border-line">
            {boxes.map((box) => (
              <li key={box.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3.5 py-2.5">
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800 dark:text-slate-200">{box.email}</p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {box.host}
                    {!box.hasPassword && <span className="text-amber-700 dark:text-amber-400"> · no password on this computer</span>}
                  </p>
                </div>
                {newPassword?.id === box.id ? (
                  <div className="flex w-full items-center gap-2 sm:w-auto">
                    <Input
                      type="password"
                      autoComplete="off"
                      value={newPassword.value}
                      onChange={(e) => setNewPassword({ id: box.id, value: e.target.value })}
                      placeholder="New app password"
                    />
                    <Button size="sm" variant="primary" disabled={saving || !newPassword.value.trim()} onClick={savePassword}>
                      Save
                    </Button>
                    <Button size="sm" onClick={() => setNewPassword(null)}>
                      Cancel
                    </Button>
                  </div>
                ) : (
                  <div className="flex gap-2">
                    <Button size="sm" disabled={testing === box.id || !box.hasPassword} onClick={() => test(box)}>
                      {testing === box.id ? <Spinner className="h-3.5 w-3.5" /> : <IconCheck className="h-3.5 w-3.5" />}
                      Test
                    </Button>
                    <Button size="sm" onClick={() => setNewPassword({ id: box.id, value: "" })}>
                      Password
                    </Button>
                    <Button size="sm" onClick={() => setRemoving(box)} aria-label={`Remove ${box.email}`}>
                      <IconTrash className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )
      )}

      <p className="section-title mb-2">Add a mailbox</p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Email address">
          <Input value={email} onChange={(e) => setEmail(e.target.value)} placeholder="name@gmail.com" autoComplete="off" />
        </Field>
        <Field label={gmail || !email ? "App password" : "Password"}>
          <Input
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder={gmail || !email ? "abcd efgh ijkl mnop" : ""}
            autoComplete="off"
          />
        </Field>
        {!gmail && email.includes("@") && (
          <Field label="IMAP server" hint="Your mail provider names it - imap.seznam.cz, imap.mail.yahoo.com, ...">
            <Input value={host} onChange={(e) => setHost(e.target.value)} placeholder="imap.example.com" autoComplete="off" />
          </Field>
        )}
      </div>
      <div className="mt-3 rounded-xl bg-surface-muted px-4 py-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
        <p className="font-semibold">Gmail needs an app password, not your normal one</p>
        <p className="mt-1">
          Turn on 2-Step Verification in your Google Account, then open App passwords, create one named TIQR and paste the
          16 letters here.
        </p>
        <button
          type="button"
          onClick={() => openUrl(APP_PASSWORDS).catch(quietly("ScrapeMailboxes: open app passwords"))}
          className="mt-1.5 inline-flex items-center gap-1 font-medium text-brand-600 hover:underline dark:text-brand-300"
        >
          Open App passwords <IconExternalLink className="h-3.5 w-3.5" />
        </button>
      </div>
      <Button className="mt-4" variant="primary" disabled={saving || !email.trim() || !password.trim()} onClick={add}>
        {saving ? <Spinner className="h-4 w-4" /> : <IconPlus className="h-4 w-4" />}
        Add mailbox
      </Button>

      <ConfirmDialog
        open={removing !== null}
        title="Remove this mailbox?"
        message={`TIQR forgets ${removing?.email ?? ""} and its password. Nothing in the mailbox itself changes.`}
        confirmLabel="Remove"
        danger
        onConfirm={remove}
        onCancel={() => setRemoving(null)}
      />
    </Card>
  );
}
