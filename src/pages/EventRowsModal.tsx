import { useEffect, useMemo, useState } from "react";
import { api, errMsg } from "../lib/api";
import { isIsoDate, matchByName } from "../lib/aiImport";
import type { EventCategory, EventInput, EventRecord, EventStatus } from "../lib/types";
import {
  cellError,
  Input,
  Modal,
  RowFormFooter,
  RowFormTable,
  RowNumber,
  RowRemove,
  Select,
  visibleProblems,
  type RowProblem,
} from "../components/ui";
import AiImportPanel from "../components/AiImportPanel";
import { reportError } from "../lib/diagnostics";
import { useToast } from "../lib/toast";

/**
 * New Event, as ROWS inside a modal over the Events list.
 *
 * 2.45.0: the fourth of the four forms marko asked to make the same -
 * "vsade events, inventory, sales a pulls budu podobne tie vyplnovace
 * udajov". One row is one event, which is exactly how events actually
 * arrive: a tour is one artist and six cities, typed in one pass instead of
 * six trips through the same modal.
 *
 * A new row inherits the category and the country from the one above it -
 * what a tour's nights have in common; the name, venue, city and date are
 * what differ, so they start empty.
 *
 * Same columns as the old form had. Notes were left out at first ("per-event
 * prose rather than a column", 2.45.0); 2.118.0 brings them in - marko:
 * "pridat notes naviac" for events, tickets, sales and pulls alike - as the
 * last column, so a short note is typed with the event and a long one is
 * still finished on the event's own edit form (`EventFormModal`). Category is a plain Select here
 * (as platform is in the other three row forms) - creating a new category
 * stays where it was, on that edit form's LookupSelect.
 *
 * Each row is one ordinary `api.createEvent` call.
 */

const STATUSES: EventStatus[] = ["upcoming", "completed", "cancelled"];
const STATUS_LABELS: Record<EventStatus, string> = {
  upcoming: "Upcoming",
  completed: "Completed",
  cancelled: "Cancelled",
};

type Row = {
  name: string;
  eventDate: string;
  venue: string;
  city: string;
  country: string;
  categoryId: number | "";
  status: EventStatus;
  notes: string;
};

function blankRow(prev?: Row): Row {
  return {
    name: "",
    eventDate: "",
    venue: "",
    city: "",
    // A tour keeps its category and usually its country; the city, the venue
    // and the night are what change from row to row.
    country: prev?.country ?? "",
    categoryId: prev?.categoryId ?? "",
    status: "upcoming",
    notes: "",
  };
}

/** Every problem with every row, not just the first. `missing` stays quiet
 *  until Create is pressed; `invalid` shows the moment it is true. */
function validate(rows: Row[]): RowProblem[] {
  const out: RowProblem[] = [];
  rows.forEach((r, i) => {
    if (!r.name.trim()) out.push({ row: i, field: "name", message: "name is missing", kind: "missing" });
    // An event whose date is not settled yet is a real state here - empty is
    // allowed, a half-typed date is not.
    if (r.eventDate && !isIsoDate(r.eventDate))
      out.push({ row: i, field: "eventDate", message: "date is not valid", kind: "invalid" });
  });
  return out;
}

export default function EventRowsModal({
  open,
  onClose,
  onCreated,
}: {
  open: boolean;
  onClose: () => void;
  onCreated: (created: EventRecord[]) => void;
}) {
  const toast = useToast();
  const [categories, setCategories] = useState<EventCategory[]>([]);
  const [rows, setRows] = useState<Row[]>([blankRow()]);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    if (!open) return;
    api.listEventCategories().then(setCategories).catch((e) => reportError("new event: categories", e, { severity: "warning" }));
  }, [open]);

  // Every open starts clean - the list keeps this component mounted and only
  // the inner Modal comes and goes.
  useEffect(() => {
    if (!open) return;
    setRows([blankRow()]);
    setError(null);
    setSubmitted(false);
  }, [open]);

  const dated = useMemo(() => rows.filter((r) => r.eventDate).length, [rows]);
  const problems = useMemo(() => validate(rows), [rows]);
  const shown = visibleProblems(problems, submitted);

  function patch(i: number, change: Partial<Row>) {
    setRows((rs) => rs.map((r, k) => (k === i ? { ...r, ...change } : r)));
  }

  async function submit() {
    setError(null);
    setSubmitted(true);
    // Every bad cell is already outlined and the footer counts them - nothing
    // to say here that the form is not already saying.
    if (problems.length > 0) return;

    setSaving(true);
    const made: EventRecord[] = [];
    try {
      for (const r of rows) {
        const input: EventInput = {
          name: r.name.trim(),
          artistTeam: null,
          venue: r.venue.trim() || null,
          city: r.city.trim() || null,
          country: r.country.trim() || null,
          eventDate: r.eventDate || null,
          categoryId: r.categoryId === "" ? null : Number(r.categoryId),
          status: r.status,
          notes: r.notes.trim() ? r.notes.trimEnd() : null,
        };
        made.push(await api.createEvent(input));
      }
      toast.success(
        made.length === 1 ? `Event ${made[0].name} created` : `${made.length} events created`,
      );
      onCreated(made);
    } catch (e) {
      // Whatever already went in stays in - name it rather than implying a
      // rollback the backend does not offer.
      setError(
        made.length > 0
          ? `${errMsg(e)} — already created and kept: ${made.map((m) => m.name).join(", ")}`
          : errMsg(e),
      );
    } finally {
      setSaving(false);
    }
  }

  return (
    <Modal open={open} onClose={onClose} title="New event" width="max-w-[min(1560px,94vw)]">
      <AiImportPanel
        kind="event"
        className="mb-4"
        onApply={({ fields }) => {
          const cat = matchByName(categories, fields.category);
          setRows((rs) => {
            const first = { ...rs[0] };
            if (fields.name) first.name = fields.name;
            // A date only lands if it really is YYYY-MM-DD, and a status only
            // if it is one of the app's own three - the same two guards the
            // edit form applies.
            if (isIsoDate(fields.eventDate)) first.eventDate = fields.eventDate;
            if (fields.venue) first.venue = fields.venue;
            if (fields.city) first.city = fields.city;
            if (fields.country) first.country = fields.country;
            if (cat) first.categoryId = cat.id;
            if (STATUSES.includes((fields.status ?? "") as EventStatus)) {
              first.status = fields.status as EventStatus;
            }
            return [first, ...rs.slice(1)];
          });
          toast.info("First row filled in from the image - check it, then create.");
        }}
      />

      <RowFormTable
        head={["Name", "Date", "Venue", "City", "Country", "Category", "Status", "Notes"]}
        onAdd={() => setRows((rs) => [...rs, blankRow(rs[rs.length - 1])])}
        addLabel="Add event"
      >
        {rows.map((r, i) => (
          <tr key={i}>
            <RowNumber n={i + 1} />
            <td className="td-c w-[290px]">
              <Input
                value={r.name}
                onChange={(e) => patch(i, { name: e.target.value })}
                className={cellError(shown, i, "name")}
                aria-label={`Name, row ${i + 1}`}
              />
            </td>
            <td className="td-c w-[160px]">
              <Input
                type="date"
                value={r.eventDate}
                onChange={(e) => patch(i, { eventDate: e.target.value })}
                className={cellError(shown, i, "eventDate")}
                aria-label="Date"
              />
            </td>
            <td className="td-c w-[210px]">
              <Input value={r.venue} onChange={(e) => patch(i, { venue: e.target.value })} aria-label="Venue" />
            </td>
            <td className="td-c w-[170px]">
              <Input value={r.city} onChange={(e) => patch(i, { city: e.target.value })} aria-label="City" />
            </td>
            <td className="td-c w-[130px]">
              <Input value={r.country} onChange={(e) => patch(i, { country: e.target.value })} aria-label="Country" />
            </td>
            <td className="td-c w-[200px]">
              <Select
                value={r.categoryId}
                onChange={(e) => patch(i, { categoryId: e.target.value ? Number(e.target.value) : "" })}
                aria-label="Category"
              >
                <option value="">—</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </Select>
            </td>
            <td className="td-c w-[158px]">
              <Select
                value={r.status}
                onChange={(e) => patch(i, { status: e.target.value as EventStatus })}
                aria-label="Status"
              >
                {STATUSES.map((st) => (
                  <option key={st} value={st}>
                    {STATUS_LABELS[st]}
                  </option>
                ))}
              </Select>
            </td>
            <td className="td-c w-[220px]">
              <Input value={r.notes} onChange={(e) => patch(i, { notes: e.target.value })} aria-label="Notes" />
            </td>
            <RowRemove
              show={rows.length > 1}
              onRemove={() => setRows((rs) => rs.filter((_, k) => k !== i))}
              label={`Delete row ${i + 1}`}
              onDuplicate={() => setRows((rs) => [...rs.slice(0, i + 1), { ...rs[i], name: "", notes: "" }, ...rs.slice(i + 1)])}
              duplicateLabel={`Duplicate row ${i + 1}`}
            />
          </tr>
        ))}
      </RowFormTable>

      <RowFormFooter
        error={error}
        problems={shown}
        saving={saving}
        onCancel={onClose}
        onSubmit={submit}
        submitLabel={
          rows.length > 1 ? `Create ${rows.length} events` : "Create event"
        }
        summary={
          <>
            {rows.length} {rows.length === 1 ? "event" : "events"}
            {dated < rows.length ? ` · ${rows.length - dated} without a date` : ""}
          </>
        }
      />
    </Modal>
  );
}
