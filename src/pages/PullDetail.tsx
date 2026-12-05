import { useCallback, useEffect, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { api, errMsg } from "../lib/api";
import { useDataChanged } from "../lib/dataChanged";
import type { Platform, Pull, PullEditInput } from "../lib/types";
import {
  centsToDecimalString,
  daysUntil,
  decimalStringToCents,
  formatDate,
  formatDateNumeric,
  formatDateTimeNumeric,
  formatMoney,
  formatSeatLocation,
} from "../lib/format";
import {
  Badge,
  Button,
  CHECKBOX_CLASS,
  Card,
  ConfirmDialog,
  EmptyState,
  Field,
  Input,
  LoadingBlock,
  Modal,
  ModalFooter,
  NotesBlock,
  Select,
  StatCard,
  Textarea,
} from "../components/ui";
import { LookupSelect } from "../components/LookupSelect";
import {
  IconAlertTriangle,
  IconArrowLeft,
  IconCalendarDays,
  IconPencil,
  IconTicket,
  IconTrash,
  IconUsers,
  IconWallet,
} from "../components/icons";
import { useToast } from "../lib/toast";
import { completionStatus } from "../lib/completion";
import { quietly } from "../lib/diagnostics";
import { CURRENCIES } from "./Orders";
import { pullCompletionChecks, PULL_WARNING_WINDOW_DAYS, pullWarningLabel } from "../lib/pullStatus";

/**
 * Pull Detail (2.118.0) - `/pulls/:id`.
 *
 * marko: "ked si to preklikes, vyzera to takto, chcel by som to zmenit tak ako
 * je napriklad v tickets alebo events". Until now a click on a pull opened
 * one tall modal holding every field, its hints and three section headings -
 * the structural gap CURRENT_STATE named in 2.98.0: Events, Orders and Sales
 * each have a page of their own, and Pulls had none. This is that page, shaped
 * like Order Detail: back link, the code with its badge, Edit and Delete, the
 * figures in a summary bar, then the facts in one card.
 *
 * The two things a pull is waiting for - paid, transferred - are ticked right
 * here, the same calls as the list's dots, so a detail visit never needs the
 * edit form just for that. Editing is a compact form (PullEditModal below):
 * the same fields as before, three to a row, without the hints.
 */
export default function PullDetail() {
  const { id } = useParams();
  const pullId = Number(id);
  const navigate = useNavigate();
  const toast = useToast();

  const [pull, setPull] = useState<Pull | null>(null);
  const [missing, setMissing] = useState(false);
  const [editOpen, setEditOpen] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [busyFlag, setBusyFlag] = useState<"paid" | "transfer" | null>(null);

  const load = useCallback(() => {
    api
      .getPull(pullId)
      .then((p) => {
        setPull(p);
        setMissing(false);
      })
      .catch(() => setMissing(true));
  }, [pullId]);

  useEffect(() => {
    load();
  }, [load]);

  // 2.112.0 convention: a change from the other computer shows without a
  // click - including this pull being deleted over there.
  useDataChanged(load);

  if (missing) {
    return (
      <div>
        <BackToPulls />
        <EmptyState
          icon={<IconUsers className="h-8 w-8" />}
          title="This pull no longer exists"
          description="It may have been deleted, here or on your other computer."
          action={
            <Button variant="secondary" onClick={() => navigate("/pulls")}>
              Back to pulls
            </Button>
          }
        />
      </div>
    );
  }
  if (!pull) return <LoadingBlock />;

  const status = completionStatus(pullCompletionChecks(pull));
  const daysLeft = pull.eventDate ? daysUntil(pull.eventDate) : null;
  const showWarning = !pull.transferDone && daysLeft !== null && daysLeft <= PULL_WARNING_WINDOW_DAYS;

  const setFlag = async (flag: "paid" | "transfer", value: boolean) => {
    setBusyFlag(flag);
    try {
      const updated =
        flag === "paid" ? await api.setPullPaid(pull.id, value) : await api.setPullTransferDone(pull.id, value);
      setPull(updated);
    } catch (e) {
      toast.error(errMsg(e));
    } finally {
      setBusyFlag(null);
    }
  };

  const remove = async () => {
    setDeleting(true);
    try {
      await api.deletePull(pull.id);
      toast.success(`Pull ${pull.code} deleted`);
      navigate("/pulls");
    } catch (e) {
      toast.error(errMsg(e));
      setDeleting(false);
    }
  };

  return (
    <div>
      <BackToPulls />

      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium uppercase text-slate-500 dark:text-slate-400">Pull detail</p>
          <div className="flex items-center gap-2">
            <h1 className="text-xl font-semibold text-slate-900 dark:text-slate-100">{pull.code}</h1>
            <Badge tone={status.tone} title={status.title}>
              {status.label}
            </Badge>
          </div>
          <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
            For {pull.buyerName} · {pull.eventName}
            {pull.eventDate ? ` · ${formatDate(pull.eventDate)}` : ""}
          </p>
        </div>
        <div className="flex gap-2">
          <Button variant="secondary" onClick={() => setEditOpen(true)}>
            <IconPencil className="h-4 w-4" /> Edit
          </Button>
          <Button variant="danger" onClick={() => setConfirmDelete(true)}>
            <IconTrash className="h-4 w-4" /> Delete
          </Button>
        </div>
      </div>

      <div className="summary-bar mb-6">
        <StatCard label="Quantity" value={String(pull.quantity)} icon={<IconTicket className="h-4 w-4" />} accent="violet" />
        <StatCard
          label="Your fee"
          value={formatMoney(pull.priceCents, pull.currency)}
          sub={pull.paid ? "Paid" : "Not paid yet"}
          icon={<IconWallet className="h-4 w-4" />}
          accent="emerald"
        />
        <StatCard
          label="Event date"
          value={pull.eventDate ? formatDateNumeric(pull.eventDate) : "-"}
          sub={showWarning && daysLeft !== null ? `Transfer: ${pullWarningLabel(daysLeft)}` : undefined}
          tone={showWarning ? "warning" : "default"}
          icon={<IconCalendarDays className="h-4 w-4" />}
          accent="blue"
        />
      </div>

      <Card className="mb-6 p-4">
        {/* 2.119.0: Created joins the facts - the date the pull was saved,
            stamped by the database, with the time. */}
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-5">
          <Fact label="Created">{formatDateTimeNumeric(pull.createdAt)}</Fact>
          <Fact label="For">{pull.buyerName}</Fact>
          <Fact label="Seats">{formatSeatLocation(pull.section, pull.rowLabel, pull.seat)}</Fact>
          <Fact label="Platform">{pull.platformName ?? "-"}</Fact>
          <Fact label="More info">
            <span className="whitespace-pre-wrap break-words">{pull.moreInfo || "-"}</span>
          </Fact>
        </div>
        <div className="mt-4 border-t border-slate-100 pt-4 dark:border-slate-800">
          <NotesBlock notes={pull.notes} />
        </div>
      </Card>

      <Card className="mb-6 p-4">
        <p className="section-title">Progress</p>
        <div className="mt-2 flex flex-wrap gap-x-10 gap-y-3">
          <FlagToggle
            label="Paid"
            done={pull.paid}
            at={pull.paidAt}
            busy={busyFlag === "paid"}
            onChange={(v) => setFlag("paid", v)}
          />
          <FlagToggle
            label="Transferred"
            done={pull.transferDone}
            at={pull.transferDoneAt}
            busy={busyFlag === "transfer"}
            onChange={(v) => setFlag("transfer", v)}
          />
          {showWarning && daysLeft !== null && (
            <span
              className={`inline-flex items-center gap-1 self-center text-xs font-medium ${
                daysLeft <= 0 ? "text-red-600 dark:text-red-400" : "text-amber-600 dark:text-amber-400"
              }`}
            >
              <IconAlertTriangle className="h-3.5 w-3.5 shrink-0" />
              Transfer {pullWarningLabel(daysLeft)}
            </span>
          )}
        </div>
      </Card>

      {pull.updatedAt !== pull.createdAt && (
        <p className="text-xs text-slate-500 dark:text-slate-400">Last changed {formatDateTimeNumeric(pull.updatedAt)}</p>
      )}

      <PullEditModal
        open={editOpen}
        pull={pull}
        onClose={() => setEditOpen(false)}
        onSaved={(p) => {
          setPull(p);
          setEditOpen(false);
        }}
      />

      <ConfirmDialog
        open={confirmDelete}
        title="Delete this pull?"
        message={
          <>
            This removes <strong>{pull.code}</strong> ({pull.buyerName} - {pull.eventName}) permanently. This can't be
            undone.
          </>
        }
        confirmLabel="Delete"
        danger
        busy={deleting}
        onConfirm={remove}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}

function BackToPulls() {
  return (
    <Link
      to="/pulls"
      className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
    >
      <IconArrowLeft className="h-4 w-4" /> Back to pulls
    </Link>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="min-w-0">
      <p className="section-title">{label}</p>
      <div className="mt-1 text-sm text-slate-700 dark:text-slate-300">{children}</div>
    </div>
  );
}

/** One of a pull's two obligations, tickable in place - the same backend
 *  calls as the list's dots, so the timestamp rule lives in one spot. */
function FlagToggle({
  label,
  done,
  at,
  busy,
  onChange,
}: {
  label: string;
  done: boolean;
  at: string | null;
  busy: boolean;
  onChange: (value: boolean) => void;
}) {
  return (
    <label className="flex items-center gap-2">
      <input
        type="checkbox"
        className={CHECKBOX_CLASS}
        checked={done}
        disabled={busy}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="text-sm text-slate-700 dark:text-slate-300">
        {label}
        {done && at ? <span className="text-slate-500 dark:text-slate-400"> · {formatDateNumeric(at)}</span> : null}
      </span>
    </label>
  );
}

/**
 * Edit a pull (2.118.0). The fields of the old PullFormModal, without its
 * three section headings and six hints - the reason it ran off the screen -
 * and laid out three to a row. Notes sit apart from More info, and both
 * checkboxes stay correctable here (a mistaken click, an older pull).
 */
export function PullEditModal({
  open,
  pull,
  onClose,
  onSaved,
}: {
  open: boolean;
  pull: Pull;
  onClose: () => void;
  onSaved: (pull: Pull) => void;
}) {
  const toast = useToast();
  const [platforms, setPlatforms] = useState<Platform[]>([]);
  const [buyerName, setBuyerName] = useState("");
  const [eventName, setEventName] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [quantity, setQuantity] = useState("1");
  const [platformId, setPlatformId] = useState<number | null>(null);
  const [section, setSection] = useState("");
  const [rowLabel, setRowLabel] = useState("");
  const [seat, setSeat] = useState("");
  const [moreInfo, setMoreInfo] = useState("");
  const [notes, setNotes] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("EUR");
  const [customCurrency, setCustomCurrency] = useState(false);
  const [transferDone, setTransferDone] = useState(false);
  const [paid, setPaid] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    api.listPlatforms().then(setPlatforms).catch(quietly("PullEditModal: listPlatforms"));
    setBuyerName(pull.buyerName);
    setEventName(pull.eventName);
    setEventDate(pull.eventDate ?? "");
    setQuantity(String(pull.quantity));
    setPlatformId(pull.platformId);
    setSection(pull.section ?? "");
    setRowLabel(pull.rowLabel ?? "");
    setSeat(pull.seat ?? "");
    setMoreInfo(pull.moreInfo ?? "");
    setNotes(pull.notes ?? "");
    setPrice(centsToDecimalString(pull.priceCents));
    setCurrency(pull.currency);
    setCustomCurrency(!CURRENCIES.includes(pull.currency));
    setTransferDone(pull.transferDone);
    setPaid(pull.paid);
    setError(null);
    // Only when it opens - a live-sync refresh of `pull` must not wipe typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const submit = async () => {
    setError(null);
    const q = parseInt(quantity, 10);
    const priceCents = decimalStringToCents(price);
    if (!buyerName.trim()) return setError("Who it is for is required");
    if (!eventName.trim()) return setError("Event name is required");
    if (!Number.isFinite(q) || q < 1) return setError("Quantity must be at least 1");
    if (priceCents === null) return setError("Fee is not a valid amount");
    if (!currency.trim()) return setError("Currency is required");

    const input: PullEditInput = {
      buyerName: buyerName.trim(),
      eventName: eventName.trim(),
      eventDate: eventDate || null,
      quantity: q,
      platformId,
      section: section.trim() || null,
      rowLabel: rowLabel.trim() || null,
      seat: seat.trim() || null,
      moreInfo: moreInfo.trim() || null,
      notes: notes.trim() ? notes.trimEnd() : null,
      priceCents,
      currency,
      transferDone,
      paid,
    };
    setSaving(true);
    try {
      const updated = await api.updatePull(pull.id, input);
      toast.success(`Pull ${updated.code} updated`);
      onSaved(updated);
    } catch (e) {
      setError(errMsg(e));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal open={open} onClose={onClose} title={`Edit ${pull.code}`} width="max-w-3xl">
      <div className="grid grid-cols-3 gap-x-4 gap-y-3">
        <Field label="For (buyer)" required>
          <Input value={buyerName} onChange={(e) => setBuyerName(e.target.value)} />
        </Field>
        <div className="col-span-2">
          <Field label="Event" required>
            <Input value={eventName} onChange={(e) => setEventName(e.target.value)} />
          </Field>
        </div>

        <Field label="Event date">
          <Input type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
        </Field>
        <Field label="Quantity" required>
          <Input
            inputMode="numeric"
            value={quantity}
            onChange={(e) => setQuantity(e.target.value.replace(/[^\d]/g, ""))}
          />
        </Field>
        <LookupSelect
          label="Platform"
          options={platforms.filter((p) => p.kind === "purchase" || p.kind === "both")}
          value={platformId}
          onChange={setPlatformId}
          onCreate={async (name) => {
            const p = await api.createPlatform(name, "purchase");
            setPlatforms((prev) => [...prev, p]);
            return p;
          }}
        />

        <Field label="Section">
          <Input value={section} onChange={(e) => setSection(e.target.value)} placeholder="General admission" />
        </Field>
        <Field label="Row">
          <Input value={rowLabel} onChange={(e) => setRowLabel(e.target.value)} />
        </Field>
        <Field label="Seats">
          <Input value={seat} onChange={(e) => setSeat(e.target.value)} />
        </Field>

        <Field label={`Your fee (${currency || "-"})`} required>
          <Input inputMode="decimal" placeholder="0.00" value={price} onChange={(e) => setPrice(e.target.value)} />
        </Field>
        <div>
          <div className="flex items-center justify-between">
            <span className="label mb-1">Currency</span>
            <button
              type="button"
              className="mb-1 text-xs font-medium text-brand-600 hover:underline dark:text-brand-400"
              onClick={() => setCustomCurrency((c) => !c)}
            >
              {customCurrency ? "Choose from list" : "Other..."}
            </button>
          </div>
          {customCurrency ? (
            <Input placeholder="e.g. AED" value={currency} onChange={(e) => setCurrency(e.target.value.toUpperCase())} />
          ) : (
            <Select value={currency} onChange={(e) => setCurrency(e.target.value)}>
              {(CURRENCIES.includes(currency) ? CURRENCIES : [currency, ...CURRENCIES]).map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </Select>
          )}
        </div>
        <div className="flex flex-col justify-end gap-2 pb-2">
          <label className="flex items-center gap-2">
            <input type="checkbox" className={CHECKBOX_CLASS} checked={paid} onChange={(e) => setPaid(e.target.checked)} />
            <span className="text-sm text-slate-700 dark:text-slate-300">Paid</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              className={CHECKBOX_CLASS}
              checked={transferDone}
              onChange={(e) => setTransferDone(e.target.checked)}
            />
            <span className="text-sm text-slate-700 dark:text-slate-300">Transfer done</span>
          </label>
        </div>

        <div className="col-span-3">
          <Field label="More info">
            <Input
              value={moreInfo}
              onChange={(e) => setMoreInfo(e.target.value)}
              placeholder="e.g. the email the tickets arrive on"
            />
          </Field>
        </div>
        <div className="col-span-3">
          <Field label="Notes">
            <Textarea rows={3} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything to remember about this pull" />
          </Field>
        </div>
      </div>

      {error && <p className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
      <ModalFooter>
        <Button variant="secondary" onClick={onClose} disabled={saving}>
          Cancel
        </Button>
        <Button variant="primary" onClick={submit} disabled={saving}>
          {saving ? "Saving..." : "Save changes"}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
