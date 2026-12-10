export type TicketStatus = "available" | "listed" | "sold" | "cancelled";
export type EventStatus = "upcoming" | "completed" | "cancelled";
export type OrderPaymentStatus = "unpaid" | "partial" | "paid";
export type SalePaymentStatus = "pending" | "paid" | "refunded";

export interface FinanceSummary {
  purchasedTickets: number;
  availableTickets: number;
  listedTickets: number;
  soldTickets: number;
  cancelledTickets: number;
  totalCostCents: number;
  cogsCents: number;
  revenueCents: number;
  sellingFeesCents: number;
  profitCents: number;
  margin: number | null;
  roi: number | null;
  /** Set only when every contributing ticket/sale shares one currency. Null means mixed - do not show the totals above as a single money amount. */
  currency: string | null;
}

export interface EventRecord {
  id: number;
  name: string;
  artistTeam: string | null;
  venue: string | null;
  city: string | null;
  country: string | null;
  eventDate: string | null;
  /** 2.0.27: legacy free-text mirror of categoryId's own name - kept in sync
   * by the backend (see commands::events::resolve_category_name), still used
   * directly by CSV export. Prefer categoryId for anything new. */
  category: string | null;
  categoryId: number | null;
  /** 2.0.27: the resolved category's colorSlot, joined in server-side so
   * EventCategoryBadge.tsx can render without a second fetch - see Event's
   * matching doc comment (models.rs). Null exactly when categoryId is null. */
  categoryColorSlot: number | null;
  status: EventStatus;
  notes: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EventWithStats extends EventRecord {
  stats: FinanceSummary;
}

export interface EventInput {
  name: string;
  artistTeam?: string | null;
  venue?: string | null;
  city?: string | null;
  country?: string | null;
  eventDate?: string | null;
  categoryId?: number | null;
  status?: EventStatus | null;
  notes?: string | null;
}

/** 2.0.27: a managed event category (Settings -> Lookups, "like Platforms").
 * See EventCategoryBadge.tsx for how `colorSlot` becomes an actual color. */
export interface EventCategory {
  id: number;
  name: string;
  colorSlot: number;
  isDemo: boolean;
  createdAt: string;
}

/** 2.0.83: a managed Finance category (Settings -> Lookups). `kind` mirrors
 * `Platform.kind`'s own convention (which of the two lists - Expense/Income -
 * a category shows up in); `colorSlot` mirrors `EventCategory.colorSlot`
 * (a fixed palette index, see FinanceCategoryBadge.tsx). */
export interface FinanceCategory {
  id: number;
  name: string;
  kind: "expense" | "income" | "both";
  colorSlot: number;
  isDemo: boolean;
  createdAt: string;
}

/** 2.0.83: one row in marko's personal + business money ledger (Finance.tsx).
 * `scope` is just a label - see migrations/015_finance.sql's
 * `finance_entries.scope` comment for why this is never a link into
 * orders/tickets/sales. `categoryName`/`categoryColorSlot` are denormalized
 * from the backend's own join (null exactly when `categoryId` is null, or
 * points at a since-deleted category). */
export interface FinanceEntry {
  id: number;
  entryType: "income" | "expense";
  entryDate: string;
  amountCents: number;
  currency: string;
  scope: "personal" | "business";
  categoryId: number | null;
  categoryName: string | null;
  categoryColorSlot: number | null;
  /** 2.1.0: which `Account` this entry was recorded against - optional,
   * same convention as categoryId/categoryName (null exactly when unset or
   * pointing at a since-deleted account - accounts.ts's own ON DELETE SET
   * NULL is the whole story, see finance_entries.rs). */
  accountId: number | null;
  accountName: string | null;
  /** 2.2.1: which `Order` this entry represents the recorded cost of -
   * optional, same convention as accountId/accountName (null exactly when
   * unset or pointing at a since-deleted order). Deliberately NOT a
   * replacement for the order's own totalCostCents - this is just a
   * reference so Finance and Orders can be cross-checked, see
   * OrderDetail.tsx's "Record in Finance" button. */
  orderId: number | null;
  orderCode: string | null;
  place: string | null;
  note: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Input for both `createFinanceEntry` and `updateFinanceEntry` - mirrors the
 * backend's `FinanceEntryInput` (models.rs), same "one input type, not a
 * fistful of parameters" convention as `OrderInput`/`OrderEditInput`. */
export interface FinanceEntryInput {
  entryType: "income" | "expense";
  entryDate: string;
  amountCents: number;
  currency: string;
  scope: "personal" | "business";
  categoryId: number | null;
  /** 2.1.0: optional, same as categoryId - never required (an entry can be
   * logged with no specific account, exactly as before this version). */
  accountId: number | null;
  /** 2.2.1: optional, same as accountId - most entries still have no order
   * at all (personal spending, business income, anything not a ticket
   * purchase). */
  orderId: number | null;
  place: string | null;
  note: string | null;
}

// --- Finance 2.1 (Accounts / Transfers / Recurring / Forecast) -------------
// marko's own "FINANCE 2.1" spec - mirrors src-tauri/src/models.rs's own
// "Finance 2.1" section field-for-field; see that file's doc comments for
// the full design rationale (also in FINANCE-2.1.0-REPORT.md).

/** One of marko's own wallets (Bank/Revolut/PayPal/Cash/Credit card/Other,
 * or any custom name). `currentBalanceCents` is always computed fresh on
 * the backend from `openingBalanceCents` plus this account's own entries/
 * transfers - never edited directly. */
export interface Account {
  id: number;
  name: string;
  accountType: "bank" | "revolut" | "paypal" | "cash" | "credit_card" | "other";
  currency: string;
  openingBalanceCents: number;
  currentBalanceCents: number;
  isActive: boolean;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface AccountInput {
  name: string;
  accountType: "bank" | "revolut" | "paypal" | "cash" | "credit_card" | "other";
  currency: string;
  openingBalanceCents: number;
  isActive: boolean;
}

/** A movement of marko's own money between two of his own accounts - never
 * income or expense (see Overview/Reports, which never include transfers in
 * P&L). `currency` is always derived server-side from the two accounts
 * (which must already share one currency in v1 - no invented exchange
 * rate), never a free choice on create. */
export interface Transfer {
  id: number;
  transferDate: string;
  fromAccountId: number;
  fromAccountName: string | null;
  toAccountId: number;
  toAccountName: string | null;
  amountCents: number;
  currency: string;
  note: string | null;
  isDemo: boolean;
  createdAt: string;
}

/** No `currency` field - see the backend's own `TransferInput` doc comment
 * (models.rs): v1 disallows cross-currency transfers outright, so the
 * currency is never actually a client choice. */
export interface TransferInput {
  transferDate: string;
  fromAccountId: number;
  toAccountId: number;
  amountCents: number;
  note: string | null;
}

/** A scheduled TEMPLATE, not a transaction - the actual `FinanceEntry` is
 * only ever created by an explicit `createFromRecurring` call. `nextDate`
 * only ever advances via `createFromRecurring`/`skipRecurringExpense`;
 * `isActive` only ever changes via `pauseRecurringExpense`/
 * `resumeRecurringExpense` - never through `updateRecurringExpense`. */
export interface RecurringExpense {
  id: number;
  name: string;
  amountCents: number;
  currency: string;
  scope: "personal" | "business";
  categoryId: number | null;
  categoryName: string | null;
  categoryColorSlot: number | null;
  accountId: number | null;
  accountName: string | null;
  frequency: "weekly" | "monthly" | "quarterly" | "yearly";
  startDate: string;
  nextDate: string;
  isActive: boolean;
  note: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Deliberately excludes nextDate/isActive - see `RecurringExpense`'s own
 * doc comment above. */
export interface RecurringExpenseInput {
  name: string;
  amountCents: number;
  currency: string;
  scope: "personal" | "business";
  categoryId: number | null;
  accountId: number | null;
  frequency: "weekly" | "monthly" | "quarterly" | "yearly";
  startDate: string;
  note: string | null;
}

/** Result of `createFromRecurring` - both the newly-created entry and the
 * template's own advanced `nextDate` in one response. */
export interface CreateFromRecurringResult {
  recurring: RecurringExpense;
  entry: FinanceEntry;
}

/** A simple, non-AI cashflow projection - see finance_forecast.rs's own
 * module doc comment for exactly what each figure includes/excludes.
 * `available` false means "not enough data" (marko's own explicit
 * requirement) - the frontend shows a plain "Forecast unavailable" message
 * rather than a number built on nothing; every cents field is 0 and not
 * meaningful in that case. */
export interface CashflowForecast {
  available: boolean;
  currentBalanceCents: number;
  expectedIncomeCents: number;
  recurringExpensesCents: number;
  upcomingExpensesCents: number;
  forecastBalanceCents: number;
  windowDays: number;
  excludesNonEurData: boolean;
}

/** 2.0.28: shared result shape for every `bulkDelete*` call (pulls, pulls
 * received, orders, events, sale groups) - mirrors the backend's
 * `BulkDeleteResult`/`BulkDeleteSkip` (models.rs). Deletion is judged per
 * item, not all-or-nothing: `deletedIds` is everything that was actually
 * removed, `skipped` is everything that wasn't, each with a plain-English
 * reason (e.g. "This order has sold tickets and cannot be deleted.") to show
 * the user, not just log silently. See BulkDeleteBar (components/ui.tsx) for
 * the shared selection-mode toolbar this pairs with. */
export interface BulkDeleteResult {
  deletedIds: number[];
  skipped: { id: number; reason: string }[];
}

/** 2.0.63: result of one "Detect categories" run (models.rs' `CategoryDetectionResult`) -
 * the retroactive, one-click sibling of the automatic detection that already runs on every
 * brand-new event a sheet sync creates. Only ever touches events that had no category yet,
 * so running this again is always safe. `aiConfigured` says whether this build even has an
 * Anthropic key embedded - when false, `leftUncategorized` only ever reflects what the free
 * keyword rules couldn't recognize, not a failed AI attempt. */
export interface CategoryDetectionResult {
  checked: number;
  categorizedByRule: number;
  categorizedByAi: number;
  leftUncategorized: number;
  aiConfigured: boolean;
}

/** 2.0.38: one ticket's seat location, as returned in the new `seats` list on
 * OrderRecord/SaleGroup below (mirrors the backend's `SeatEntry`, models.rs).
 * Formatting a whole list of these into the compact "Seats" column string
 * (grouping same section/row, collapsing contiguous seat numbers into a
 * range) is `formatSeatsSummary` in format.ts. */
export interface SeatEntry {
  section: string | null;
  rowLabel: string | null;
  seat: string | null;
}

export interface OrderRecord {
  id: number;
  code: string;
  eventId: number;
  eventName: string;
  /** 2.60.0 */
  eventCity: string | null;
  /** 2.97.0: sits beside eventCity on Inventory's second line, so that row
   *  reads the same way an Events row does. */
  eventVenue: string | null;
  /** 2.2.10: the event's own date/status - Orders' Active/Completed tabs now
   * key off whether the EVENT is done (see Orders.tsx's `isOrderDone`/
   * ORDER_TABS doc comment), not just this order's own ticket counts. */
  eventDate: string | null;
  eventStatus: EventStatus;
  /** 2.0.27: the event's category, denormalized here the same way eventName
   * already is - lets the Orders list filter/badge by category without a
   * second round trip. All three are null together when the event has no
   * category set. */
  categoryId: number | null;
  categoryName: string | null;
  categoryColorSlot: number | null;
  supplierId: number | null;
  supplierName: string | null;
  platformId: number | null;
  platformName: string | null;
  purchaseDate: string;
  quantity: number;
  unitPriceCents: number;
  feesCents: number;
  otherCostsCents: number;
  totalCostCents: number;
  currency: string;
  paymentStatus: OrderPaymentStatus;
  notes: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  soldCount: number;
  availableCount: number;
  listedCount: number;
  cancelledCount: number;
  /** 2.0.66: how many of this order's SOLD tickets (out of soldCount) have
   * deliveryStatus "Delivered" - see the new "Completed" indicator
   * (completionStatus in lib/completion.ts). */
  deliveredCount: number;
  /** 2.0.66: how many of this order's SOLD tickets (out of soldCount) have a
   * current (non-refunded) sale with paymentStatus "paid". */
  paidCount: number;
  /** 2.0.38: every ticket in this order's own seat location (not filtered by
   * ticket status - includes cancelled tickets' seats too, same "true
   * complete count" convention soldCount/availableCount/etc. above follow). */
  seats: SeatEntry[];
}

/** Sales-side rollup for one order (Order Detail's "ORDER SUMMARY"), loaded
 * separately from OrderRecord - only when Order Detail is opened. Realized
 * numbers only: unsold and refunded tickets are excluded, same convention as
 * everywhere else in the app. */
export interface OrderSalesSummary {
  revenueCents: number;
  sellingFeesCents: number;
  cogsCents: number;
  profitCents: number;
  margin: number | null;
  roi: number | null;
}

export interface OrderInput {
  eventId: number;
  supplierId?: number | null;
  platformId?: number | null;
  purchaseDate: string;
  quantity: number;
  unitPriceCents: number;
  feesCents: number;
  otherCostsCents: number;
  currency: string;
  paymentStatus?: OrderPaymentStatus | null;
  notes?: string | null;
  ticketType?: string | null;
  section?: string | null;
  rowLabel?: string | null;
  /** 2.2.7: seating/pricing tier/level (e.g. "VIP", "Lower Bowl", "Level
   * 200") - free text, separate from `ticketType` above (a DELIVERY method,
   * not a price tier). Set once here, copied onto every ticket this order
   * generates - editable per-ticket afterwards via `TicketUpdateInput`. */
  tier?: string | null;
  /** One seat label per generated ticket, in order. Length must equal quantity if provided. */
  seats?: string[] | null;
  /** 2.67.0: restriction codes (see lib/restrictions.ts) stamped onto EVERY
   * ticket this order generates - the same "set once at creation, editable
   * per-ticket afterwards" convention as `tier` above. Stored only on the
   * tickets; nothing restriction-shaped is kept on the order row, because
   * migration 037 put them on the seat deliberately and a second copy a
   * filter could read would be the same shape of bug as the "€" rows. */
  restrictions?: string[] | null;
}

export interface OrderEditInput {
  /** 2.13.2: the purchase side is editable after creation. The backend
   * re-splits these across the order's tickets with the same allocation the
   * create path uses - see `update_order_impl`. Editing them changes the
   * profit already reported on this order's SOLD tickets, deliberately. */
  unitPriceCents: number;
  feesCents: number;
  otherCostsCents: number;
  supplierId?: number | null;
  platformId?: number | null;
  purchaseDate: string;
  currency: string;
  paymentStatus: OrderPaymentStatus;
  notes?: string | null;
}

/** 2.0.67: input for the Orders-list bulk "Mark Delivered/Not delivered"
 * action - `orderIds` are whole orders (from the list's own selection
 * checkboxes, the same ones bulk-delete already uses); the backend resolves
 * each order down to just its SOLD tickets before writing anything. See
 * `bulk_set_orders_delivery_status_impl` (orders.rs) for the exact contract. */
export interface BulkOrdersDeliveryStatusInput {
  orderIds: number[];
  deliveryStatus: "Delivered" | "Not delivered";
}

/** 2.0.67: input for the Orders-list bulk "Mark Paid/Pending" action -
 * `orderIds` are whole orders; the backend resolves each order down to its
 * current (non-refunded) sale per sold ticket before writing anything, the
 * same way `bulkUpdateSalePaymentStatus` already restricts to pending/paid
 * only. See `bulk_set_orders_payment_status_impl` (orders.rs). */
export interface BulkOrdersPaymentStatusInput {
  orderIds: number[];
  paymentStatus: "pending" | "paid";
}

export interface Ticket {
  id: number;
  code: string;
  eventId: number;
  eventName: string;
  /** 2.60.0: shown under the event name in Inventory. */
  eventCity: string | null;
  orderId: number;
  orderCode: string;
  section: string | null;
  rowLabel: string | null;
  /** 2.2.7: seating/pricing tier/level - separate from `ticketType` below
   * (a DELIVERY method, not a price tier). See migration 024's own doc
   * comment (backend) for the full reasoning. */
  tier: string | null;
  seat: string | null;
  ticketType: string | null;
  /** 2.60.0: short codes — see lib/restrictions.ts. */
  restrictions: string[];
  purchaseCostCents: number;
  purchaseFeesCents: number;
  otherCostsCents: number;
  totalCostCents: number;
  listingPriceCents: number | null;
  currency: string;
  status: TicketStatus;
  /** 2.0.10: marko's own free-text "Status"/"Delivery status" tracking from
   * his sheet (Sales sync) - distinct from `status` above, which the app
   * manages automatically. See migration 010's doc comment. */
  resaleStatus: string | null;
  deliveryStatus: string | null;
  notes: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  salePriceCents: number | null;
  /** 2.0.68: the ticket's ACTIVE (non-refunded) sale's paymentStatus, via the
   * same join salePriceCents already comes from - null for a never-sold
   * ticket or one whose only sale was refunded, same cases where
   * salePriceCents is already null. Powers Order Detail's Payout status
   * column without needing a separate Sale[] fetch. */
  salePaymentStatus: SalePaymentStatus | null;
  /** 2.0.69: the same active sale's own id - null in the same cases
   * salePaymentStatus is. Lets Order Detail's inline Payout-status edit call
   * `bulkUpdateSalePaymentStatus` (sale-id-based) directly. */
  saleId: number | null;
}

export interface TicketUpdateInput {
  section?: string | null;
  rowLabel?: string | null;
  /** 2.2.7 - see `Ticket.tier`'s own doc comment above. */
  tier?: string | null;
  seat?: string | null;
  ticketType?: string | null;
  /** Omitted means leave them alone; an empty array clears them. */
  restrictions?: string[];
  listingPriceCents?: number | null;
  status?: TicketStatus | null;
  resaleStatus?: string | null;
  deliveryStatus?: string | null;
  notes?: string | null;
}

/** Closed set of ticket fields `bulkUpdateTickets` can change - deliberately
 * excludes status. See `bulk_update_tickets_impl` (tickets.rs) and
 * `BulkTicketEditBar.tsx` for why.
 *
 * 1.9.1: "ticketType" was removed from this set - it's now a one-time choice
 * made when creating the order instead (see `OrderInput.ticketType`), still
 * editable per-ticket afterwards via `TicketUpdateInput` if needed.
 *
 * 2.4.3: "tier" added - see `BulkTicketField::Tier`'s own doc comment
 * (models.rs) for why this was left out on purpose until now. */
export type BulkTicketField = "section" | "rowLabel" | "tier" | "seat" | "listingPriceCents";

/** Input for `bulkUpdateTickets` (1.8.3) - set one field to one value across
 * many tickets in a single all-or-nothing transaction. `textValue` is used
 * for section/rowLabel/seat; `centsValue` is used for listingPriceCents. */
export interface BulkTicketUpdateInput {
  ticketIds: number[];
  field: BulkTicketField;
  textValue?: string | null;
  centsValue?: number | null;
}

/** Input for `bulkUpdateTicketStatus` (1.9.3): set many tickets' `status` in
 * one all-or-nothing transaction. Only "available" | "listed" | "cancelled"
 * are accepted - "sold" is deliberately unreachable here, both as a target
 * and as a starting point being moved away from, since it must always
 * correspond to an active sale. See `bulk_update_ticket_status_impl`
 * (tickets.rs) for the full reasoning. Replaces `BulkTicketUpdateInput` on
 * Order Detail, which now only offers this narrow status action. */
export interface BulkTicketStatusInput {
  ticketIds: number[];
  status: "available" | "listed" | "cancelled";
}

/** Input for `bulkUpdateTicketDeliveryStatus` (2.0.69) - a direct, raw-
 * ticket-id endpoint around the same write `bulkSetOrdersDeliveryStatus`/
 * `bulkSetSaleGroupsDeliveryStatus` already use internally, for Sale/Order
 * Detail's inline Delivery status edit (one row = one already-known ticket
 * id, nothing to resolve from an order/sale-group selection). `ticketIds`
 * still takes an array so a future bulk selection could reuse this same
 * endpoint - today's callers always pass exactly one id. */
export interface BulkTicketDeliveryStatusInput {
  ticketIds: number[];
  deliveryStatus: "Delivered" | "Not delivered";
}

/** Input for `bulkUpdateTicketResaleStatus` (2.0.69) - same shape/reasoning
 * as `BulkTicketDeliveryStatusInput` above, for marko's own manual Listed/
 * Unlisted/Sold tracking. Powers Sale Detail's inline Status edit. */
export interface BulkTicketResaleStatusInput {
  ticketIds: number[];
  resaleStatus: "Listed" | "Unlisted" | "Sold";
}

export interface Sale {
  id: number;
  code: string;
  ticketId: number;
  ticketCode: string;
  section: string | null;
  rowLabel: string | null;
  seat: string | null;
  /** 2.0.66: the ticket's own current status - almost always "sold" (a Sale
   * only exists for a sold ticket), EXCEPT after a refund, which reverts the
   * ticket to "available" while this historical Sale row stays as-is. Powers
   * the new "Completed" indicator's per-line breakdown on Sale Detail. */
  ticketStatus: TicketStatus;
  /** 2.0.66: the ticket's own deliveryStatus (see Ticket.deliveryStatus). */
  ticketDeliveryStatus: string | null;
  /** 2.0.68: the ticket's own manual resaleStatus (Listed/Unlisted/Sold -
   * see Ticket.resaleStatus). Deliberately separate from ticketStatus above:
   * that's the real system-managed enum, this is marko's own free-text sheet
   * mirror - Sale Detail shows both as distinct badges. */
  ticketResaleStatus: string | null;
  eventId: number;
  eventName: string;
  /** 2.60.0 */
  eventCity: string | null;
  /** 2.64.0: the event's own date, on the LINE. Sale Detail shows it
   *  between Ticket and Seat. Read per line rather than from the group
   *  header, because a mixed-event sale has a different date on every
   *  row and the header has none. */
  eventDate: string | null;
  /** The ticket's own order - every ticket belongs to exactly one order, so
   * this is never null/Mixed (unlike SaleGroup's fields below, which CAN be
   * Mixed once several lines are aggregated). Powers Sale Detail's
   * Ticket -> Order Detail link (1.8.0). */
  orderId: number;
  orderCode: string;
  platformId: number | null;
  platformName: string | null;
  saleDate: string;
  salePriceCents: number;
  sellingFeesCents: number;
  currency: string;
  /** 2.0.57: true when this sale's own currency differs from its own
   * ticket's purchase currency (only possible once a New Sale explicitly
   * overrides the currency - see SaleBatchInput.currency). When true,
   * `margin`/`roi` are already `null`, and `costCents`/`profitCents` should
   * be shown as "Mixed" (e.g. via formatMoneyOrMixed) rather than a real
   * number - they'd otherwise silently subtract two different currencies. */
  currencyMismatch: boolean;
  paymentStatus: SalePaymentStatus;
  buyerReference: string | null;
  notes: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
  costCents: number;
  profitCents: number;
  margin: number | null;
  roi: number | null;
  refundedAt: string | null;
  refundReason: string | null;
  /** NULL for an ordinary single-ticket sale; shared by every row submitted
   * together in one multi-ticket "New sale" action. Grouping only - never
   * changes what one `sales` row means. */
  batchId: string | null;
}

/** One row in the Sales screen's main (grouped) list - everything submitted
 * together in one sale action (a single ticket, or a multi-ticket batch)
 * collapsed into a summary row. `id`/`code` are the group's representative
 * sale, used to open Sale Detail (which loads the individual lines). */
export interface SaleGroup {
  id: number;
  code: string;
  batchId: string | null;
  ticketCount: number;
  /** Null means the group's tickets span more than one event ("Mixed events"). */
  eventId: number | null;
  eventName: string | null;
  /** 2.60.0: null on a mixed-event group, same rule as the name. */
  eventCity: string | null;
  /** 2.23.0: the shared event's own date, under the same "only when every
   *  line's event agrees" rule. null for a mixed-event group or a TBD event. */
  eventDate: string | null;
  /** 2.0.27: the group's shared event category - same "Some only when every
   * line's event agrees" rule as eventId/eventName above (null on a "Mixed
   * events" group, and also null when the one shared event has no category). */
  categoryId: number | null;
  categoryName: string | null;
  categoryColorSlot: number | null;
  saleDate: string;
  platformId: number | null;
  platformName: string | null;
  /** Null means the group's lines aren't all one currency - show "Mixed", never a blended amount. */
  currency: string | null;
  /** Revenue/fees/cost/profit exclude refunded lines - never "realized". */
  revenueCents: number;
  sellingFeesCents: number;
  costCents: number;
  profitCents: number;
  margin: number | null;
  roi: number | null;
  /** Null means the lines don't all share one payment status (e.g. one of
   * several tickets was refunded later) - show "Mixed", not a single badge. */
  paymentStatus: SalePaymentStatus | null;
  refundedCount: number;
  /** 2.0.66: how many of this group's ticketCount tickets currently have
   * status "sold". Normally equals ticketCount - lower only when a line was
   * refunded (its ticket reverts to "available"), the same case
   * refundedCount above already flags. Feeds the new "Completed" indicator
   * (completionStatus in lib/completion.ts). */
  soldCount: number;
  /** 2.0.66: how many of this group's ticketCount tickets have
   * deliveryStatus "Delivered". */
  deliveredCount: number;
  /** 2.0.66: how many of this group's OWN sale lines have paymentStatus
   * "paid" (each line's own status - paymentStatus above collapses to null
   * the moment lines disagree, which is too coarse for "3 of 5 paid"). */
  paidCount: number;
  isDemo: boolean;
  /** 2.0.38: the seat location of every ticket THIS SALE GROUP actually sold
   * (not filtered by refund status - a refunded line is still one of the
   * tickets this group covers, same convention ticketCount above follows). */
  seats: SeatEntry[];
  /** 2.118.0: the note its lines carry (New Sale writes one note on all of
   *  them), or null. `noteCount` above 1 means lines were given different
   *  notes since - this is one of them; Sale Detail shows them all. */
  notes: string | null;
  noteCount: number;
}

export interface SaleInput {
  ticketId: number;
  platformId?: number | null;
  saleDate: string;
  salePriceCents: number;
  sellingFeesCents: number;
  paymentStatus?: SalePaymentStatus | null;
  buyerReference?: string | null;
  notes?: string | null;
}

export interface SaleBatchLineInput {
  ticketId: number;
  salePriceCents: number;
  sellingFeesCents: number;
}

export interface SaleBatchInput {
  lines: SaleBatchLineInput[];
  platformId?: number | null;
  saleDate: string;
  paymentStatus?: SalePaymentStatus | null;
  buyerReference?: string | null;
  notes?: string | null;
  /** 2.0.57: the one currency this whole sale is recorded in, picked in the
   * New Sale form - independent of whatever currency the ticket(s) being
   * sold were themselves bought in. Backend accepts this as optional
   * (older/other callers like Sheets sync omit it and keep the original
   * per-ticket-derived behaviour), but the New Sale UI always sends it. */
  currency: string;
}

export interface SaleEditInput {
  platformId?: number | null;
  saleDate: string;
  salePriceCents: number;
  sellingFeesCents: number;
  paymentStatus: SalePaymentStatus;
  buyerReference?: string | null;
  notes?: string | null;
}

/** Input for `bulkUpdateSalePaymentStatus` (1.9.2) - sets many sales'
 * paymentStatus to "pending" or "paid" in one all-or-nothing transaction.
 * Powers Sale Detail's small "Mark as Paid" / "Mark as Pending" action,
 * which replaced the old general Bulk Ticket Edit bar there. Refunding stays
 * its own dedicated action (`refundSale`) - this never accepts "refunded" as
 * a target, and a batch containing an already-refunded sale is rejected
 * entirely rather than applied to the rest. See `bulk_update_sale_payment_
 * status_impl` (sales.rs) for the exact contract. */
export interface BulkSalePaymentStatusInput {
  saleIds: number[];
  paymentStatus: "pending" | "paid";
}

/** 2.0.67: input for the Sales-list bulk "Mark Delivered/Not delivered"
 * action - `groupIds` are the same SaleGroup anchor ids the list's own
 * selection checkboxes (and bulk-delete) already use. The backend expands
 * each group to every ticket across all its lines, INCLUDING a refunded
 * line's ticket (delivery status is a ticket-level fact, independent of
 * refund). See `bulk_set_sale_groups_delivery_status_impl` (sales.rs). */
export interface BulkSaleGroupsDeliveryStatusInput {
  groupIds: number[];
  deliveryStatus: "Delivered" | "Not delivered";
}

/** 2.0.67: input for the Sales-list bulk "Mark Paid/Pending" action - same
 * `groupIds` selection as `BulkSaleGroupsDeliveryStatusInput` above, but the
 * backend excludes any already-refunded line before writing, so a group with
 * one refunded line still gets its other lines marked paid. See
 * `bulk_set_sale_groups_payment_status_impl` (sales.rs). */
export interface BulkSaleGroupsPaymentStatusInput {
  groupIds: number[];
  paymentStatus: "pending" | "paid";
}

/** 1.9.3: "purchase" platforms populate Order forms, "sale" platforms
 * populate Sale forms, "both" populates either. Was already the schema's
 * design from the very first migration - this round just started exposing
 * it in the UI (Settings -> Lookups' split Purchase/Selling lists). */
export interface Platform {
  id: number;
  name: string;
  kind: "purchase" | "sale" | "both";
  isDemo: boolean;
  createdAt: string;
}

export interface Supplier {
  id: number;
  name: string;
  contact: string | null;
  isDemo: boolean;
  createdAt: string;
}

/** Dashboard "Inventory & Potential Profit" block - deliberately separate
 * from the realized `inventory`/`period` FinanceSummary blocks above. Scope
 * is tickets currently `available` or `listed` (not yet sold, not
 * cancelled) - a "current state" snapshot, not affected by the Dashboard's
 * period filter. Never call/show `potentialProfitCents` as if it were
 * realized profit. */
export interface InventoryPotential {
  /** Purchase cost (+fees +other costs) of every ticket still unsold. */
  inventoryCostCents: number;
  /** Sum of listing prices for unsold tickets that HAVE a listing price set
   * (tickets missing one contribute 0 here - see alerts.missingListingPriceCount). */
  listingValueCents: number;
  /** listingValueCents - inventoryCostCents. Potential, not realized. */
  potentialProfitCents: number;
  /** Null means the current available/listed tickets aren't all one
   * currency (or the dashboard overall is mixed) - show "Mixed", never a
   * blended amount. Same convention as FinanceSummary.currency. */
  currency: string | null;
}

/** One row in the Dashboard's "Upcoming Events" alert. */
export interface UpcomingEventAlert {
  id: number;
  name: string;
  eventDate: string;
  /** Tickets still available or listed for this event. */
  relevantInventory: number;
}

/** Dashboard "Attention" section - simple, transparent counts. Never
 * period-filtered (these are "right now" facts). */
export interface DashboardAlerts {
  /** Orders with payment_status 'unpaid' or 'partial' (purchase side - money
   * owed to a supplier). 2.0.79: no longer shown on the Dashboard's Activity
   * tab (marko's own request - replaced there by pullsNeedingTransferCount
   * below) - still computed and still used by the outbound-notifications
   * feature (commands/notifications.rs), which marko did not ask to change. */
  unpaidOrdersCount: number;
  /** Available/listed tickets with no listing price set. Ticket-scoped -
   * feeds the Overview "Potential Profit" sentence. For the Activity tab's
   * own alert card, see missingListingPriceOrdersCount below. */
  missingListingPriceCount: number;
  /** 2.0.48: same unpriced tickets as missingListingPriceCount, but counting
   * each order once no matter how many of its tickets are unpriced - what
   * the Activity tab's "Missing listing price" card actually shows. */
  missingListingPriceOrdersCount: number;
  /** Total 'upcoming' events within the alert window that still have available/listed inventory. */
  upcomingEventsCount: number;
  /** The soonest of the above, capped (same convention as Recent Events/Orders/Sales). */
  upcomingEvents: UpcomingEventAlert[];
  /** 1.8.3: sales with payment_status 'pending' - money not yet collected
   * from the buyer (sales-side mirror of unpaidOrdersCount). Not period-filtered. */
  pendingSalesCount: number;
  /** Sum of salePriceCents for the sales counted in pendingSalesCount, scoped to primaryCurrency. */
  pendingSalesAmountCents: number;
  /** Null means mixed currencies - same convention as InventoryPotential.currency. */
  pendingSalesCurrency: string | null;
  /** 2.0.79: pulls (Given) not yet marked transferred, whose eventDate is
   * already past or within Pulls.tsx's own WARNING_WINDOW_DAYS from now -
   * mirrors that page's existing "Deadline" column warning exactly, rather
   * than a new rule. Replaces unpaidOrdersCount on the Dashboard's Activity
   * tab (marko's own request). */
  pullsNeedingTransferCount: number;
}

/** Dashboard "Cashflow" section (1.9.0) - what was sold vs. what has
 * actually been collected from buyers vs. what they still owe, built
 * entirely from the existing sales payment status. Not period-filtered -
 * same "right now" convention as DashboardAlerts. `revenueCents` always
 * equals `paidCents + outstandingCents` for the same currency scope (every
 * non-refunded sale is exactly one or the other); refunded sales are
 * excluded from all four fields. */
export interface CashflowSummary {
  /** Same figure as DashboardData.inventory.revenueCents, repeated here so this section is self-contained. */
  revenueCents: number;
  /** Same figure as DashboardData.inventory.profitCents. */
  profitCents: number;
  /** Money actually collected from buyers (sales with paymentStatus 'paid'). */
  paidCents: number;
  /** Money sold but not yet collected (sales with paymentStatus 'pending') - same value as alerts.pendingSalesAmountCents. */
  outstandingCents: number;
  /** Null means mixed currencies - same convention as every other money block here. */
  currency: string | null;
}

/** One bucket of the Dashboard revenue/profit-over-time chart (1.6.0). Same
 * scope and realized-only/refund-excluded rule as DashboardData.period -
 * just broken out by date instead of collapsed into one total. */
export interface RevenueTimeSeriesPoint {
  /** The earliest real sale date in this bucket - always a concrete
   * calendar date, never one of the backend's "no bound" sentinel dates. */
  bucketStart: string;
  revenueCents: number;
  sellingFeesCents: number;
  cogsCents: number;
  /** COUNT(*) of (non-refunded) sales lines in this bucket - i.e. tickets
   * sold. Same definition as the "Tickets sold" StatCard, just broken out
   * per bucket - powers the Dashboard chart's "Sales" metric (1.7.5). */
  soldTickets: number;
  profitCents: number;
}

/** Which Dashboard tab is active (1.9.3) - replaces the 1.9.2 "Customize"
 * show/hide-per-section panel (that `DashboardWidgets` type is gone; nothing
 * on the dashboard can be hidden any more, only navigated to). Persisted
 * client-side only, via the existing generic app-settings key/value
 * mechanism (getAppSetting/setAppSetting) under the key "dashboardTab" as a
 * plain string - no new backend command, no migration. See Dashboard.tsx's
 * useDashboardTab for the load/persist logic. */
export type DashboardTab = "overview" | "financials" | "activity";

/** One row of the Dashboard's "Sales by platform" widget (2.0.47, DIR-001 -
 * see REDESIGN-2.0.47-REPORT.md). Same period/currency/event/platform scope
 * as `DashboardData.period`, just grouped by platform instead of collapsed
 * into one total. Mirrors src-tauri/src/models.rs's `PlatformSales`. */
export interface PlatformSales {
  platformId: number | null;
  /** null only when platformId is null (a sale with no platform set) - shown as "No platform". */
  platformName: string | null;
  soldTickets: number;
  revenueCents: number;
  profitCents: number;
}

export interface DashboardData {
  inventory: FinanceSummary;
  period: FinanceSummary;
  /** The equal-length window immediately preceding periodFrom..periodTo,
   * used for the Dashboard KPI cards' "vs previous period" trend (2.0.47,
   * DIR-001 - see computeTrend/computeTrendPoints in lib/format.ts). null
   * when there's no sensible previous period ("All time", or a Custom range
   * with no explicit start) - see previous_period_bounds in dashboard.rs. */
  previousPeriod: FinanceSummary | null;
  periodFrom: string;
  periodTo: string;
  recentOrders: OrderRecord[];
  /** 2.0.54: SaleGroup (one row per sale action - a single ticket, or a
   * multi-ticket batch), not Sale (one row per ticket) - a 4-ticket batch
   * used to show as 4 identical entries here. */
  recentSales: SaleGroup[];
  recentEvents: EventWithStats[];
  /** The single currency every total on this dashboard is computed in. */
  primaryCurrency: string;
  /** True when the database also has data in other currencies, excluded from the totals above. */
  mixedCurrencies: boolean;
  /** 2.0.51: every non-EUR currency actually present on an order, with its
   * order count - see CurrencyOrderCount. Empty whenever every order is
   * already EUR (including whenever mixedCurrencies above is false). Powers
   * the mixed-currency banner's per-currency/"Convert all" bulk action. */
  nonEurOrderCurrencies: CurrencyOrderCount[];
  /** Inventory Cost / Listing Value / Potential Profit - see InventoryPotential. */
  inventoryPotential: InventoryPotential;
  /** Attention/alerts - see DashboardAlerts. */
  alerts: DashboardAlerts;
  /** Cashflow snapshot (1.9.0) - see CashflowSummary. */
  cashflow: CashflowSummary;
  /** Revenue/profit chart data - see RevenueTimeSeriesPoint. Same period/
   * currency/event/platform scope as `period` above. */
  revenueTimeSeries: RevenueTimeSeriesPoint[];
  /** "day" | "week" | "month" - the bucket width revenueTimeSeries used. */
  timeSeriesGranularity: string;
  /** "Sales by platform" widget (2.0.47) - see PlatformSales. Ordered by revenueCents descending. */
  salesByPlatform: PlatformSales[];
}

export interface CsvPreviewRow {
  rowNumber: number;
  values: Record<string, string>;
  errors: string[];
}
export interface CsvPreview {
  headers: string[];
  rows: CsvPreviewRow[];
  validCount: number;
  errorCount: number;
}
export interface CsvImportResult {
  importedOrders: number;
  importedTickets: number;
  errors: string[];
}

export interface AppInfo {
  version: string;
  dbPath: string;
}

/** 2.117.0: Web access on this computer (src-tauri/src/web_access.rs). */
export interface WebAccessOptions {
  enabled: boolean;
  port: number;
}

export interface WebAccessStatus extends WebAccessOptions {
  running: boolean;
  /** Where the tunnel points: `http://127.0.0.1:<port>`. */
  address: string | null;
  /** An account is signed in here - only its sign-ins get in. */
  signedIn: boolean;
  /** False on a build made without the web screens. */
  screensIncluded: boolean;
  error: string | null;
}

/** 2.0.72: result of switching the live database connection to a specific
 * account's file - see api.ts's `switchActiveDatabase` and
 * src-tauri/src/commands/database.rs's own doc comment for the full design. */
export interface DatabaseSwitchOutcome {
  dbPath: string;
  /** True the first time this exact file is ever switched to - lets the
   * frontend know for certain it's showing a brand-new, empty workspace
   * rather than inferring that from an empty ticket list, which would also
   * be (mis)read as "the switch silently failed." */
  isNew: boolean;
}

export interface RestoreOutcome {
  safetyBackupPath: string;
}

// ---------------------------------------------------------------------------
// Pull (1.9.7) - buying tickets on someone else's behalf for a fee. See
// src-tauri/migrations/005_pulls.sql for the full feature rationale.
// Deliberately not linked to Event/Order/Ticket/Sale - see that file's
// comment for why. 1.9.8 (src-tauri/migrations/006_pulls_seat_fields.sql)
// reshaped the old single `seats` free-text field into `section`/`rowLabel`/
// `seat` (same shape as `Ticket`'s own fields - see formatSeatLocation in
// format.ts), and dropped the manual transfer-deadline input in favor of an
// automatic warning computed client-side from `eventDate` (see Pulls.tsx).
// ---------------------------------------------------------------------------

export interface Pull {
  id: number;
  code: string;
  buyerName: string;
  eventName: string;
  eventDate: string | null;
  quantity: number;
  platformId: number | null;
  platformName: string | null;
  section: string | null;
  rowLabel: string | null;
  seat: string | null;
  moreInfo: string | null;
  /** 2.118.0 (migration 049): marko's own note - apart from `moreInfo`, which says where the tickets go. */
  notes: string | null;
  /** marko's own fee for doing the pull - never the ticket price itself (paid by the other person's card, not marko's money). */
  priceCents: number;
  currency: string;
  /** 1.9.8: no longer settable from the UI - replaced by an automatic
   * "N days before the event" warning computed from `eventDate` (see
   * Pulls.tsx). Kept readable here only in case an older pull still has one. */
  transferDeadline: string | null;
  transferDone: boolean;
  transferDoneAt: string | null;
  /** 2.31.0: the pull's second obligation - has the buyer paid marko's fee
   * (`priceCents`)? Independent of `transferDone`: the two finish in either
   * order, and "transferred but not paid" is a state marko needs to see.
   * `paidAt` is auto-stamped by the backend, never sent from here. */
  paid: boolean;
  paidAt: string | null;
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

/** Input for `createPull`. `transferDone`/`transferDoneAt` deliberately
 * aren't here - a brand new pull always starts not-transferred; use
 * `setPullTransferDone` (or edit it afterwards) once it's actually done.
 * 2.31.0: `paid`/`paidAt` are absent for exactly the same reason.
 * No `transferDeadline` either as of 1.9.8 - see `Pull`'s comment above. */
export interface PullInput {
  buyerName: string;
  eventName: string;
  eventDate?: string | null;
  quantity: number;
  platformId?: number | null;
  section?: string | null;
  rowLabel?: string | null;
  seat?: string | null;
  moreInfo?: string | null;
  notes?: string | null;
  priceCents: number;
  currency: string;
}

/** Input for `updatePull` - the full edit form. Unlike `PullInput`, this DOES
 * include both checkboxes (so a mistaken click, or backfilling older data, can
 * be corrected here too). */
export interface PullEditInput {
  buyerName: string;
  eventName: string;
  eventDate?: string | null;
  quantity: number;
  platformId?: number | null;
  section?: string | null;
  rowLabel?: string | null;
  seat?: string | null;
  moreInfo?: string | null;
  notes?: string | null;
  priceCents: number;
  currency: string;
  transferDone: boolean;
  paid: boolean;
}

// ---------------------------------------------------------------------------
// Pull received (2.0.17) - the mirror direction of Pull above: someone ELSE
// pulls tickets FOR marko (marko pays them a fee) instead of marko pulling
// for someone else. See src-tauri/migrations/011_pulls_received.sql.
// ---------------------------------------------------------------------------

export interface PullReceived {
  id: number;
  code: string;
  pullerName: string;
  eventName: string;
  eventDate: string | null;
  quantity: number;
  /** marko's fee to the puller - informational only, never affects Profit/Revenue anywhere. */
  amountCents: number;
  currency: string;
  moreInfo: string | null;
  /** 2.118.0 (migration 049): marko's own note - apart from `moreInfo`, which says where the tickets go. */
  notes: string | null;
  /** Which Order these pulled tickets became, if any - null when this row is standalone. */
  orderId: number | null;
  /** The linked order's own code (e.g. "ORD-000042"), for display only - null whenever orderId is null. */
  orderCode: string | null;
  /** 2.114.1: what the linked order's tickets were sold for - its sales that
   * are not refunded, one total per currency (nearly always one), never
   * converted. Empty when there is no linked order or nothing is sold yet. */
  sold: SoldTotal[];
  /** How many of the linked order's tickets those sales cover. */
  soldQuantity: number;
  /** "manual" (typed in the app) or "sheet_sync" (auto-created by Orders & Sales sheet sync). */
  source: "manual" | "sheet_sync";
  isDemo: boolean;
  createdAt: string;
  updatedAt: string;
}

/** One currency's total in `PullReceived.sold`. */
export interface SoldTotal {
  currency: string;
  cents: number;
}

export interface PullReceivedInput {
  pullerName: string;
  eventName: string;
  eventDate?: string | null;
  quantity: number;
  amountCents: number;
  currency: string;
  moreInfo?: string | null;
  notes?: string | null;
  orderId?: number | null;
}

/** Input for `updatePullReceived` - the full edit form. Deliberately has no
 * `source` field - whether a row started out manual or sheet-sync-created is
 * provenance, not editable from the form. */
export interface PullReceivedEditInput {
  pullerName: string;
  eventName: string;
  eventDate?: string | null;
  quantity: number;
  amountCents: number;
  currency: string;
  moreInfo?: string | null;
  notes?: string | null;
  orderId?: number | null;
}

// ---------------------------------------------------------------------------
// Google Sheets sync (Settings -> Integrations, 2.0.2+). `dataSource` is
// always a plain string key ("pulls" today, "tickets" planned next) - see
// models.rs's matching Rust section for why.
// ---------------------------------------------------------------------------

export interface SheetsConnectionConfig {
  spreadsheetId: string;
  sheetTab: string;
  /** 2.0.3: one currency applies to every row synced from this sheet - see
   * models.rs's matching field doc comment for why. One of CURRENCY_OPTIONS. */
  currency: string;
}

/** 2.73.0: one row of Settings -> Data's "Check my data" panel. Read-only by
 *  construction - see commands/data_health.rs for why there is no "fix it"
 *  counterpart. A check that found nothing is still returned, with
 *  `count: 0`; "I looked and there is nothing wrong" is the answer marko
 *  needs most often. */
export type DataCheck = {
  id: string;
  title: string;
  detail: string;
  /** "warn" affects money or stops something working; "info" is an
   *  inconsistency worth knowing about but nothing is broken. */
  severity: string;
  count: number;
  /** Up to five record codes, so a hit is findable rather than just counted. */
  examples: string[];
};

export const CURRENCY_OPTIONS = ["EUR", "USD", "GBP"] as const;

export interface SheetsConnectionStatus {
  syncAvailable: boolean;
  serviceAccountEmail?: string | null;
  connection?: SheetsConnectionConfig | null;
  lastSyncedAt?: string | null;
  /** 2.0.18: the "Push to sheet" direction's own separate timestamp - see
   * SheetsConnectionStatus::last_pushed_at's doc comment (models.rs). */
  lastPushedAt?: string | null;
}

/** `message` is deliberately short and glanceable (2.0.15) - for a failure
 * the app recognizes (not shared, wrong tab name) it's a plain headline like
 * "Can't access this spreadsheet yet.", with `hint` carrying the concrete
 * next step (e.g. the exact e-mail to share it with) as its own line. `hint`
 * is `null`/absent both on success and for a failure the app doesn't
 * recognize - there, `message` itself keeps the full underlying detail, see
 * commands/sheets_sync.rs::test_sheets_connection_impl. */
export interface SheetsConnectionTestResult {
  ok: boolean;
  message: string;
  hint?: string | null;
}

/** Result of a best-effort attempt to detect a pasted spreadsheet's real tab
 * names (2.0.14), so Settings can offer them as a dropdown instead of
 * requiring the exact tab name to be typed by hand - see
 * commands/sheets_sync.rs::detect_spreadsheet_tabs_impl's doc comment for
 * why. `tabs` is always empty when `ok` is false; `message` is empty when
 * `ok` is true. Same short-`message`-plus-optional-`hint` split as
 * SheetsConnectionTestResult (2.0.15) and for the same reason. */
export interface SpreadsheetTabsResult {
  ok: boolean;
  tabs: string[];
  message: string;
  hint?: string | null;
}

/** Installation-wide "Sign in with Google" state (2.0.5) - one signed-in
 * account per copy of the app, orthogonal to which spreadsheet is connected
 * for any given data source. See commands/google_auth.rs's module doc
 * comment. */
export interface GoogleSignInStatus {
  /** Whether this build was compiled with an OAuth client embedded - same
   * convention as SheetsConnectionStatus.syncAvailable on the
   * service-account side. */
  signInAvailable: boolean;
  signedInEmail?: string | null;
}

/** 2.0.46: what `startFirebaseGoogleSignIn` hands back - the "Continue with
 * Google" APP sign-in button on the Welcome screen, a completely separate
 * flow from GoogleSignInStatus above (which is only about Sheets access -
 * see commands/firebase_google_auth.rs's module doc comment). Just enough
 * to finish the Firebase side of the sign-in (`lib/auth.tsx`'s
 * `loginWithGoogle`: `GoogleAuthProvider.credential(idToken)` +
 * `signInWithCredential`) - nothing about this flow is persisted anywhere
 * in this app's own database. */
export interface FirebaseGoogleSignInResult {
  idToken: string;
}

/** Result of "Create a new sheet for me" (2.0.4) - the auto-create-and-share
 * alternative to pasting an existing sheet's URL, no Google sign-in window.
 * `connection` is already persisted by the time this returns. `spreadsheetUrl`
 * is shown as selectable text, not a clickable link (no shell-opener
 * dependency in this app - see Settings.tsx). */
export interface CreatedSheetResult {
  connection: SheetsConnectionConfig;
  spreadsheetUrl: string;
}

// ---------------------------------------------------------------------------
// Sheet <-> app row sync (2.0.3, generalized 2.0.8). Sheet -> app only - see
// commands/pulls_sheet_sync.rs's and commands/orders_sheet_sync.rs's module
// doc comments.
// ---------------------------------------------------------------------------

export interface SheetSyncIssue {
  rowNumber: number;
  message: string;
}

/** Result of one "Sync now" run, shown as-is in Settings -> Integrations.
 * Named generically (not e.g. "PullsSyncResult") since 2.0.8 - this shape was
 * never actually specific to Pulls, and commands::orders_sheet_sync reuses it
 * verbatim for Orders/Tickets sync. */
export interface SheetSyncResult {
  created: number;
  updated: number;
  unchanged: number;
  conflicts: SheetSyncIssue[];
  errors: SheetSyncIssue[];
  /** 2.0.42: rows saved successfully after the app auto-corrected a small,
   * sensible pricing gap (Total Purchase Price vs Number of Tickets x Price
   * Per Ticket, or an over-precise Price Per Ticket) - never a row that was
   * skipped. Always empty outside Orders sync. */
  corrected: SheetSyncIssue[];
  syncedAt: string;
}

/** Result of converting a list of cents amounts from one currency to
 * another at today's live rate - see commands::currency::convert_currency
 * (Rust) / fx.rs for the actual Frankfurter API call this comes from.
 * 2.0.50: powers the "Convert to EUR" action on the New Order form.
 * `convertedCents` lines up with the `amountsCents` list sent to
 * `api.convertCurrency` by position (same length, same order) - callers
 * match results back to fields by index, not by name. */
export interface CurrencyConversion {
  rate: number;
  rateDate: string;
  convertedCents: number[];
}

/** One non-EUR currency actually present on an order, with how many orders
 * hold it (2.0.51) - mirrors the backend's `CurrencyOrderCount` (models.rs).
 * Powers the Dashboard mixed-currency banner's per-currency "Convert to EUR"
 * buttons. */
export interface CurrencyOrderCount {
  currency: string;
  orderCount: number;
}

/** Result of converting one EXISTING order's currency to EUR (2.0.51) - see
 * `api.convertOrderCurrency` / commands::orders::convert_order_currency_impl
 * (Rust). Unlike `CurrencyConversion` above (2.0.50's stateless "here's what
 * these numbers would become" preview for the New Order form, nothing saved
 * yet), this always describes a conversion that has ALREADY been committed
 * to the database - `ticketsConverted`/`salesConverted` are real counts of
 * rows actually rewritten, not an estimate. */
export interface OrderCurrencyConversion {
  orderId: number;
  orderCode: string;
  fromCurrency: string;
  toCurrency: string;
  rate: number;
  rateDate: string;
  ticketsConverted: number;
  salesConverted: number;
  /** 2.0.53: true when this order was ever linked to a Google Sheet (Order
   * sync or Order push) - false for the common case (manually entered,
   * CSV-imported, or Sheets never connected), in which case sheetPushError
   * is always null too, since nothing was attempted. */
  linkedToSheet: boolean;
  /** null when linkedToSheet is false, or when it's true and the push to
   * the sheet succeeded. A message means the conversion above is still
   * fully saved - only the follow-up update to the actual Google Sheet row
   * failed, so the sheet itself is out of sync with the app until this is
   * retried or fixed by hand there. */
  sheetPushError: string | null;
}

/** What `api.convertOrderCurrency` returns - the summary above, plus the
 * order's own freshly-refetched record, so Order Detail can update its
 * Currency/cost fields immediately without a second round trip. */
export interface OrderCurrencyConversionResult {
  order: OrderRecord;
  conversion: OrderCurrencyConversion;
}

/** Result of the bulk "Convert to EUR" action on the Dashboard's
 * mixed-currency banner (2.0.51) - every order actually converted, plus any
 * that were skipped and why (reuses the same `{id, reason}` shape as
 * BulkDeleteResult above). */
export interface BulkCurrencyConversionResult {
  converted: OrderCurrencyConversion[];
  skipped: { id: number; reason: string }[];
}

// ---------------------------------------------------------------------------
// Outbound notifications (2.0.76) - desktop + a mobile push channel.
// Settings -> Notifications; the periodic check itself runs from
// Layout.tsx. Mirrors src-tauri/src/models.rs's
// NotificationStatus/NotificationConfigInput/NotificationTestResult exactly
// (serde's rename_all = "camelCase") - see that file's own doc comments for
// the full design (never echoing a secret back, Option<String> = "leave
// unchanged" on the input side, etc).
//
// 2.0.78: the mobile-push channel is ntfy (https://ntfy.sh), not Pushover -
// see src-tauri/src/commands/notifications.rs's module doc comment for why
// (Pushover always needs both a user key AND a separate application token,
// with no way to derive one from the other; ntfy's public server needs
// neither - just one self-chosen "topic" string, so that's the only secret
// this shape has).
// ---------------------------------------------------------------------------

/** What Settings -> Notifications loads to show the current state. The
 * secret field (the ntfy topic) is never included - only whether one is
 * currently stored (`ntfyTopicSet`). Never pre-fill the secret input from
 * this - see NotificationConfigInput below. */
export interface NotificationStatus {
  desktopEnabled: boolean;
  ntfyEnabled: boolean;
  ntfyTopicSet: boolean;
  /** 2.99.0: Discord, as presence flags only. A webhook URL contains its own
   * token - it IS the credential - so the backend never sends one here, not
   * even partially masked. The dots the Settings screen draws are drawn from
   * these booleans; there is no value behind them to reveal. */
  discordEnabled: boolean;
  discordSalesSet: boolean;
  discordFinanceSet: boolean;
  discordInventorySet: boolean;
  /** 2.113.0: the fourth channel - important mail that is none of the three. */
  discordMailSet: boolean;
  /** 2.113.0: what posts by itself, per kind. */
  discordAuto: DiscordAutoConfig;
  /** 2.114.0: which mail is passed on, and what its message carries. */
  discordMailOptions: DiscordMailConfig;
  /** 2.115.1. */
  discordSaleOptions: DiscordSaleConfig;
}

/** 2.115.1: how a sale's message looks - "hide row a seats". */
export interface DiscordSaleConfig {
  /** The row and the seats as a spoiler, shown on a click; the section stays
   *  in sight. */
  hideSeats: boolean;
}

/** 2.114.0: "co posielat dalej, ako posielat" (commands/discord.rs). */
export interface DiscordMailConfig {
  sales: boolean;
  purchases: boolean;
  /** Payouts and refunds. */
  money: boolean;
  /** Cancellations and event changes. */
  changes: boolean;
  /** "Your tickets are ready", transfers, delivery updates. */
  orderUpdates: boolean;
  keyDetails: boolean;
  /** Names, e-mails, phones, addresses - always as spoilers. Off: never sent. */
  personal: boolean;
  /** The opening words, when nothing better is known. */
  preview: boolean;
}

/** 2.113.0: which records announce themselves on Discord when they are
 *  created (commands/discord.rs). All on unless switched off. */
export interface DiscordAutoConfig {
  events: boolean;
  orders: boolean;
  sales: boolean;
  finance: boolean;
  /** A short summary of an important email when it arrives. */
  mail: boolean;
}

/** What Settings -> Notifications submits to `setNotificationConfig`. The
 * secret field is optional/nullable: omit it (or send null) to leave
 * whatever is already stored untouched - exactly what leaving the input
 * blank means, since it's never pre-filled with a real value to begin with.
 * Send a real string only when the user actually typed a new one. */
export interface NotificationConfigInput {
  /** 2.100.0: EVERY field is optional and omitting one means "leave what is
   *  stored alone".
   *
   *  Two Settings cards write this one config - Notifications (desktop +
   *  ntfy) and Integrations -> Discord. While the flags were required
   *  booleans, every save from either card overwrote the other card's
   *  flags, so saving Discord silently switched desktop notifications off.
   *  Each card now sends only the fields it owns. */
  desktopEnabled?: boolean | null;
  ntfyEnabled?: boolean | null;
  ntfyTopic?: string | null;
  discordEnabled?: boolean | null;
  discordSales?: string | null;
  discordFinance?: string | null;
  discordInventory?: string | null;
  /** 2.113.0. An empty string removes the webhook. */
  discordMail?: string | null;
  discordAuto?: DiscordAutoConfig | null;
  /** 2.114.0. */
  discordMailOptions?: DiscordMailConfig | null;
  /** 2.115.1. */
  discordSaleOptions?: DiscordSaleConfig | null;
}

/** Result of one "Send test" click (one per channel) - unlike the silent
 * periodic check, a test click says plainly whether it worked. */
export interface NotificationTestResult {
  success: boolean;
  message: string;
}

/** Which Discord channel a test is aimed at. A NAME, never a URL: the
 * frontend has no webhook URL to send and `testDiscordWebhook` would not
 * accept one if it did - that is what stops the command being a
 * general-purpose HTTP POST on anything the frontend names. */
export type DiscordDestination = "sales" | "finance" | "inventory" | "mail";

/** 2.113.0: one message TIQR posted to Discord, or tried to - the last 20,
 *  newest first. Same three-valued `status` as a test. */
export interface DiscordDelivery {
  at: string;
  destination: DiscordDestination;
  title: string;
  status: "delivered" | "failed" | "unknown";
  message: string;
  manual: boolean;
}

/** 2.113.0: the answer to a "Send to Discord" click. */
export interface DiscordSendResult {
  success: boolean;
  status: "delivered" | "failed" | "unknown";
  destination: DiscordDestination | "";
  message: string;
}

/** 2.113.0: what can be sent to Discord with the button. */
export type DiscordSubjectKind = "event" | "order" | "sale" | "finance" | "mail";

/** 2.113.0: one embed exactly as TIQR would post it - Settings draws it as a
 *  preview of what a channel receives. Text is Discord Markdown. */
export interface DiscordEmbed {
  author?: { name: string };
  title?: string;
  url?: string;
  description?: string;
  color?: number;
  fields?: { name: string; value: string; inline?: boolean }[];
  footer?: { text: string };
  timestamp?: string;
}

/** The outcome of one real POST to Discord.
 *
 * `status` is three-valued ON PURPOSE and the UI must honour all three:
 *  - `"delivered"` - Discord answered 2xx. Only this may be shown as success.
 *  - `"failed"`    - Discord answered, and said no. `errorCode` says which.
 *  - `"unknown"`   - no answer came back (timeout, no connection). Discord
 *                    may already have taken the message, so this is NOT
 *                    shown as a failure and is never auto-retried.
 *
 * `errorCode` is a stable identifier for the cause; `message` is the human
 * sentence to show. Neither ever contains the webhook URL or its token. */
export interface DiscordTestResult {
  success: boolean;
  destination: DiscordDestination;
  status: "delivered" | "failed" | "unknown";
  errorCode?: string | null;
  message: string;
  /** RFC3339. */
  testedAt: string;
  /** Printed in the Discord message too, so a row here can be matched to a
   * message in the channel. */
  testId: string;
  /** Only set for a rate limit or a cooldown. */
  retryAfterSeconds?: number | null;
}

// ---------------------------------------------------------------------------
// Price Checker (2.0.81) - compare marko's own unsold inventory for one
// event against StubHub/Vivid Seats/Ticombo, via manually-entered checks (no
// live API/scraping - see src-tauri/src/commands/price_checker.rs's module
// doc comment for the full reasoning). Mirrors models.rs's own Price Checker
// section field-for-field (serde's rename_all = "camelCase").
// ---------------------------------------------------------------------------

/** A marketplace marko checks prices on - a plain managed list (same
 * Settings-style lookup shape as Platform/Supplier/EventCategory), seeded
 * with Vivid Seats/Ticombo/Viagogo. Marko can add more from Settings ->
 * Lookups later without any code change. */
export interface Marketplace {
  id: number;
  name: string;
  /** 2.1.6: whether marko can start something NEW here - a fresh link, a
   * fresh check. `false` only for StubHub, retired at his own request in
   * favor of Viagogo but kept exactly as-is (never deleted/renamed) so
   * every past check against it stays real, readable history. */
  active: boolean;
  isDemo: boolean;
  createdAt: string;
}

/** One saved listings-page URL for one (event, marketplace) pair. */
export interface EventMarketplaceLink {
  id: number;
  eventId: number;
  marketplaceId: number;
  url: string;
  createdAt: string;
  updatedAt: string;
}

/** 2.2.4: one real (ticket, marketplace) listing - a ticket can have several
 * of these at once, one per marketplace it's currently posted on. See
 * commands::ticket_listings's own module doc comment and migrations/
 * 022_ticket_listings.sql for the full design. */
export interface TicketListing {
  id: number;
  ticketId: number;
  /** Denormalized from the backend's own JOIN onto `tickets` - lets the
   * Listings tab render a row without a second fetch. */
  ticketCode: string;
  ticketSection: string | null;
  ticketRowLabel: string | null;
  ticketSeat: string | null;
  marketplaceId: number;
  marketplaceName: string;
  /** The marketplace's own id for this listing, if entered - optional,
   * since this is manual entry. */
  listingId: string | null;
  listingUrl: string | null;
  priceCents: number;
  currency: string;
  /** 'active' | 'sold' | 'removed' - the listing's OWN lifecycle,
   * deliberately separate from a Ticket's own `status`. */
  status: "active" | "sold" | "removed";
  isDemo: boolean;
  createdAt: string;
  /** Doubles as "last checked" for now - see the backend model's own doc
   * comment. */
  updatedAt: string;
}

/** Input for both `createTicketListing` and `updateTicketListing`. */
export interface TicketListingInput {
  ticketId: number;
  marketplaceId: number;
  listingId: string | null;
  listingUrl: string | null;
  priceCents: number;
  currency: string;
  status: "active" | "sold" | "removed";
}

/** 2.2.5: input for `bulkUpdateTicketListingsStatus` - the Listings tab's
 * "Edit status" bulk action. All-or-nothing on the backend - see
 * commands/ticket_listings.rs's own doc comment. */
export interface BulkTicketListingsStatusInput {
  ids: number[];
  status: "active" | "sold" | "removed";
}

/** 2.2.5: input for `bulkUpdateTicketListingsPrice` - the Listings tab's
 * "Edit price" bulk action. Currency is never part of this input - every
 * selected listing must already share one, or the backend rejects the whole
 * batch (see that command's own doc comment). */
export interface BulkTicketListingsPriceInput {
  ids: number[];
  priceCents: number;
}

/** 2.2.6: the Event Workspace Overview tab's "Inventory Intelligence" block
 * (`getInventoryIntelligence`). Every clickable field pairs a count/sum with
 * a `ticketIds` list - the caller filters its own already-fetched `Ticket[]`
 * by id membership to show "just these tickets" rather than re-deriving any
 * of these predicates a second time. See commands/inventory_intelligence.rs
 * for the full design and which existing definition each number reuses. */
export interface InventoryIntelligenceKpis {
  totalTickets: number;
  totalInvestedCents: number;
  currency: string | null;
  currentListedValueCents: number;
  currentListedValueCurrency: string | null;
  potentialProfitCents: number;
  potentialProfitCurrency: string | null;
  sellThroughPct: number | null;
  averageTicketCostCents: number | null;
}

/** One "days since purchased, still unsold" bucket - always exactly 4, in a
 * fixed order (0-7 / 8-30 / 31-60 / 61+). */
export interface AgingBucket {
  key: string;
  label: string;
  ticketCount: number;
  ticketIds: number[];
}

/** One attention row - always exactly 4, in a fixed order (event soon /
 * missing listing price / no active listing / outside market price), even
 * when `count` is 0, so the block can honestly show "all clear". */
export interface AttentionItem {
  key: "event_soon" | "missing_listing_price" | "no_active_listing" | "outside_market_price";
  count: number;
  ticketIds: number[];
  /** `false` only for "outside_market_price" when this event has no Price
   * Checker / Market Analysis data yet - render as "not available yet", not
   * as a misleading "0 problems". Always `true` for the other 3 keys. */
  available: boolean;
}

/** One row of a breakdown (by section, or by marketplace) - `totalCents`
 * means "total cost" for the section breakdown and "total active listing
 * value" for the marketplace breakdown. */
export interface InventoryBreakdownGroup {
  label: string;
  ticketCount: number;
  ticketIds: number[];
  totalCents: number;
  currency: string | null;
}

/** 2.2.7: now includes a "by tier" breakdown - `tickets.tier` (migration
 * 024) fixed the gap this doc comment used to describe here (no tier/level
 * column anywhere in this schema). Same shape/clickability as
 * `breakdownBySection`, grouping unsold tickets by their real, already-
 * stored `tier` value (blank/null -> "Unknown", deliberately a DIFFERENT
 * label from section's own "No section" - see commands/
 * inventory_intelligence.rs's own doc comment). */
export interface InventoryIntelligence {
  kpis: InventoryIntelligenceKpis;
  aging: AgingBucket[];
  attention: AttentionItem[];
  breakdownByTier: InventoryBreakdownGroup[];
  breakdownBySection: InventoryBreakdownGroup[];
  breakdownByMarketplace: InventoryBreakdownGroup[];
  unsoldTicketIds: number[];
  soldTicketIds: number[];
}

/** One row in the Dashboard's global "Attention Center" (2.2.8; reworked in
 * 2.2.9 to group by order) - see commands::attention_center's module doc
 * comment (Rust) for the full design. Unlike AttentionItem above (per-event,
 * always exactly 4 rows even at count 0), this is a flat list of INDIVIDUAL
 * things needing a look across EVERY event - only present when they
 * actually apply. An empty array means genuinely nothing needs attention
 * right now.
 *
 * 2.2.9: every ticket-level category now groups its tickets by order first -
 * one row per (event, category, order), not one row per ticket - so a bulk
 * order with e.g. 49 affected tickets shows as ONE row, not 49 (marko's own
 * "nedáva zmysel" feedback on the 2.2.8 shape). `event_soon` is unchanged -
 * it was already aggregated per EVENT, not per ticket, and can span more
 * than one order, so it has no single order to group under. */
export interface AttentionCenterItem {
  /** Stable dedup id - never reused across categories, so the same order (or
   * ticket) can legitimately appear more than once under DIFFERENT reasons,
   * but never twice under the SAME one. */
  key: string;
  category: "event_soon" | "missing_listing_price" | "no_active_listing" | "outside_market_price" | "sold_undelivered";
  priority: "critical" | "attention" | "info";
  eventId: number;
  eventName: string;
  eventDate: string | null;
  /** `null` only for "event_soon" - see this interface's own doc comment.
   * Real for the other 4 categories, which are always grouped under a
   * single order - clicking a grouped row goes straight to that order's own
   * page (`/orders/:id`), which already lists every one of `ticketIds`
   * below with its own status/listing price/delivery indicators. */
  orderId: number | null;
  orderCode: string | null;
  /** Every ticket this row represents - length 1 for an order with only one
   * affected ticket, more for a genuinely grouped row. Always empty for
   * "event_soon". */
  ticketIds: number[];
  ticketCodes: string[];
  /** Backend-owned human text describing the REASON, not the count - derive
   * "how many tickets" from `ticketIds.length` directly rather than parsing
   * it back out of this string (unlike AttentionItem.key, there's no fixed
   * per-category copy to select from here - the wording varies per row). */
  reason: string;
  /** Populated for a single-ticket "outside_market_price" row (that ticket's
   * own listing price) - `null` for every multi-ticket group, where "one
   * amount" wouldn't mean anything specific. `null` for every other
   * category. */
  amountCents: number | null;
  currency: string | null;
}

/** Input for `saveEventMarketplaceLink` - a blank/whitespace `url` clears
 * the link (deletes it) instead of erroring; a non-blank one upserts it, so
 * the same call saves a first-time link, edits an existing one, or removes
 * it, with no separate delete action needed. */
export interface EventMarketplaceLinkInput {
  eventId: number;
  marketplaceId: number;
  url: string;
}

/** One "Check Prices" entry, hand-typed off a marketplace's own listings
 * page - marko's own numbers, not fetched automatically (see this file's
 * section comment above for why). Append-only: a later check is always a
 * NEW row, never an overwrite of an earlier one, so the app can show
 * whether the market moved up or down since last time. */
export interface PriceCheck {
  id: number;
  eventId: number;
  marketplaceId: number;
  lowestPriceCents: number;
  averagePriceCents: number;
  highestPriceCents: number;
  listingCount: number;
  currency: string;
  /** 2.1.9 (migrations/018_price_checker_scanner.sql). `null` for every
   * check saved before this version, or for a fully hand-typed entry with
   * no underlying list of individual prices to compute a real median from -
   * never backfilled/guessed from lowest/average/highest, which would not
   * be a real median. */
  medianPriceCents: number | null;
  checkedAt: string;
  /** 2.2.0 (migrations/019_price_checker_market_analysis.sql): the optional
   * per-tier breakdown saved alongside this check, lowest price ascending -
   * empty for every check saved before this version, or a fully hand-typed
   * entry with no per-tier data to give. See `TierBreakdownRecord`'s own
   * doc comment. */
  tierBreakdown: TierBreakdownRecord[];
}

/** One saved tier row on a `PriceCheck` - marko's own spec, "## PRICE
 * HISTORY". Mirrors Rust's `TierBreakdownRecord` (models.rs) field-for-field. */
export interface TierBreakdownRecord {
  tier: string;
  lowestPriceCents: number;
  medianPriceCents: number;
  listingCount: number;
}

/** What `savePriceCheck` accepts to populate one tier row of
 * `TierBreakdownRecord` above - mirrors Rust's `TierBreakdownInput`
 * (models.rs) field-for-field. */
export interface TierBreakdownInput {
  tier: string;
  lowestPriceCents: number;
  medianPriceCents: number;
  listingCount: number;
}

/** Input for `savePriceCheck`. Backend rejects lowestPriceCents >
 * averagePriceCents > highestPriceCents, medianPriceCents outside
 * [lowest, highest] when present, or any negative amount/count (same
 * checks apply to each `tierBreakdown` row). */
export interface PriceCheckInput {
  eventId: number;
  marketplaceId: number;
  lowestPriceCents: number;
  averagePriceCents: number;
  highestPriceCents: number;
  listingCount: number;
  currency: string;
  /** See `PriceCheck.medianPriceCents` - optional for the same reason. */
  medianPriceCents: number | null;
  /** Optional per-tier breakdown - mirrors the Rust side's
   * `#[serde(default)]`, so omitting this field entirely (every call site
   * before 2.2.0, and the plain manual/pasted-entry save flow which has no
   * per-tier data to give) is equivalent to sending an empty array, not an
   * error. */
  tierBreakdown?: TierBreakdownInput[];
}

/** One marketplace's row on the Price Checker page for one event: its saved
 * link (if any) plus its FULL check history, newest first - history[0] is
 * the latest check, history[1] the one before it, so the page can derive
 * "price went up/down since last time" itself rather than the backend
 * baking in a single trend value. Present for every marketplace in
 * `listMarketplaces`, even one marko has never linked or checked for this
 * event (link is null, history is empty) - so the page is always a place to
 * add data, not just a report of what's already filled in. A RETIRED
 * marketplace (`marketplaceActive: false` - StubHub as of 2.1.6)
 * additionally appears whenever THIS event already has a link or history
 * against it, so past data is never hidden - see
 * commands::price_checker::get_price_checker_summary_impl's own doc
 * comment (Rust) for the exact rule. */
export interface MarketplacePriceView {
  marketplaceId: number;
  marketplaceName: string;
  /** 2.1.6: mirrors `Marketplace.active` for this marketplace - lets the
   * UI show a "retired" note (e.g. next to StubHub) without a separate
   * lookup. */
  marketplaceActive: boolean;
  link: EventMarketplaceLink | null;
  history: PriceCheck[];
}

/** 2.10.0: one row per event for Price Checker's event overview list, which
 * replaced the single "Select an event..." dropdown.
 *
 * Not a new event model - every field is either a column already on `events`
 * or a fact derived from the `event_marketplace_links`/`price_checks` rows
 * Price Checker already owns. One call fills the whole list. */
export interface PriceCheckerEventOverview {
  eventId: number;
  eventName: string;
  eventDate: string | null;
  venue: string | null;
  city: string | null;
  marketplaces: PriceCheckerMarketplaceStatus[];
  /** Newest check across every marketplace of this event, and the listing
   * count from that same check. `null` when never checked - never 0, which
   * would read as "checked, found nothing". */
  lastCheckedAt: string | null;
  lastListingCount: number | null;
  linkedCount: number;
  checkedCount: number;
}

/** One marketplace's state for one event.
 *
 * There is deliberately no "failed" variant: a failed scan is never persisted
 * anywhere in this app (`price_checks` has no status column, and a row only
 * gets there through the explicit review-then-save step). The three real
 * states are: no link, linked but never checked, and checked. */
export interface PriceCheckerMarketplaceStatus {
  marketplaceId: number;
  marketplaceName: string;
  linked: boolean;
  lastCheckedAt: string | null;
  lastListingCount: number | null;
}

/** The whole Price Checker page for one event, in a single round trip. See
 * commands::price_checker::get_price_checker_summary_impl's own doc comment
 * (Rust) for exactly how each field below is computed and why. */
export interface PriceCheckerSummary {
  eventId: number;
  eventName: string;
  eventDate: string | null;
  /** Every marketplace from `listMarketplaces`, not just ones with data. */
  marketplaces: MarketplacePriceView[];
  /** Null when marko's own unsold tickets for this event don't all share
   * one currency (or there are none at all) - same signal
   * FinanceSummary.currency/EventWithStats.stats.currency already use
   * elsewhere in this app. */
  myCurrency: string | null;
  unsoldTicketCount: number;
  /** Average of (purchase cost + fees + other costs) across
   * `unsoldTicketCount` tickets - null only when that count is 0. NOT
   * suppressed just because `myCurrency` is null: a real blended average
   * across mixed currencies is still returned here (same "always return the
   * figure, let the currency flag decide Mixed vs real" convention
   * `formatMoneyOrMixed` already uses everywhere else) - but note
   * `unsoldTicketCount === 0` is a DIFFERENT reason for `myCurrency` to be
   * null than an actual mixed-currency blend, so PriceChecker.tsx checks
   * that count first before deciding whether to show "-" or "Mixed". */
  myAvgPurchaseCostCents: number | null;
  /** Same shape as `myAvgPurchaseCostCents`, but only over the subset of
   * unsold tickets that actually have a listing price set - null when none
   * of them do (not the same thing as `myCurrency` being null). */
  myAvgListingPriceCents: number | null;
  missingListingPriceCount: number;
  /** The market-comparison fields below (and everything derived from them
   * further down) are the one place this summary DOES require a real,
   * single `myCurrency` - comparing against the market means picking
   * exactly one currency to match each marketplace's LATEST check against,
   * and this app never guesses that. Null whenever `myCurrency` is null, OR
   * when it's real but no marketplace's latest check happens to share it yet. */
  marketLowestPriceCents: number | null;
  marketAveragePriceCents: number | null;
  /** `marketLowestPriceCents` reduced by a small transparent percentage -
   * marko's own answer for how "recommended price" should work ("slightly
   * under the lowest market price"), a plain formula, not AI. */
  recommendedPriceCents: number | null;
  /** `recommendedPriceCents - myAvgPurchaseCostCents` - null unless both are
   * real (which already implies a real shared `myCurrency`). */
  expectedProfitCents: number | null;
  /** `expectedProfitCents / myAvgPurchaseCostCents` - null under the same
   * conditions as `expectedProfitCents`. */
  expectedRoi: number | null;
}

/** One listing found by the Visible Scanner (2.1.9) - mirrors Rust's
 * `NormalizedListing` (models.rs) field-for-field. Every field is exactly
 * what the page's own DOM/text/accessibility layer actually had, or `null` -
 * never guessed. `marketplace` is which reader produced it - "stubhub" |
 * "vividseats" | "ticombo" | "generic" - detected from the scanner window's
 * OWN current page (its `location.hostname`), not from which
 * MarketplaceCard the window was opened from (marko can navigate the
 * visible window anywhere, same as any normal browser window). */
export interface NormalizedListing {
  priceCents: number;
  currency: string | null;
  section: string | null;
  row: string | null;
  /** 2.2.0 (Market Analysis): the tier/level label exactly as the page
   * itself showed it ("Level 100", "Tier 1", ...) - best-effort, `null`
   * when nothing was confidently detected. See `TierBreakdown`'s own doc
   * comment for how a `null` tier is grouped ("Unclassified"), never
   * guessed further. */
  tier: string | null;
  quantity: number | null;
  listingId: string | null;
  /** 2.9.0: the scanner read a real on-screen price but could not establish
   * everything around it (no currency, or no confident listing container so
   * section/row/quantity came from a tight fallback scope). Never a reason to
   * drop the listing - the price was genuinely on the page - but it must
   * never be presented as a clean read either. Drives the Complete/Incomplete
   * filter. */
  incomplete: boolean;
  marketplace: string;
}

/** Every state a scanner card can show - marko's own spec, "## MARKETPLACE
 * STATUS": Ready, Scanning, Success, Partial, Unable to read, Blocked,
 * Error. "ready" and "scanning" are purely frontend-local (set the instant
 * a window opens / a scan is kicked off - see PriceChecker.tsx's own
 * `ScannerCardState`); the other five always come from the backend's
 * `ScanResultPayload.status` below. */
export type ScannerStatus = "ready" | "scanning" | "success" | "partial" | "unable_to_read" | "blocked" | "error";

/** Payload of the `price-scanner-scan-result` Tauri event (2.1.9) - fires
 * after every `scanVisiblePrices` call that actually got a response (never
 * for one `cancelPriceScan` successfully interrupted - see
 * commands::price_checker_scanner's own module doc comment, Rust). Reflects
 * the WHOLE session accumulated so far (every scan's deduplicated
 * listings), not just this one scan's own delta - `addedThisScan` is the
 * delta; `listings` and the stat fields are the running total, matching
 * marko's own spec example ("Scan 1 -> 20 listings, scroll, Scan 2 ->
 * ďalších 20 listings, výsledok: 40 unique listings"). */
export interface ScanResultPayload {
  requestId: number;
  status: ScannerStatus;
  addedThisScan: number;
  listings: NormalizedListing[];
  lowestPriceCents: number | null;
  medianPriceCents: number | null;
  averagePriceCents: number | null;
  highestPriceCents: number | null;
  /** 2.9.0: the currency of the LARGEST single-currency group among
   * `listings` - the group the stats above were actually computed from.
   * Before 2.9.0 this was "the first currency seen" while the stats were
   * blended across every currency, which could label a meaningless mixed
   * average as EUR. `null` only when no listing has a currency at all. */
  currency: string | null;
  scanCount: number;
  lastScanAt: string | null;
  /** 2.9.0 scan summary - these four describe the LAST scan only, while
   * `listings` stays the accumulated session total.
   * `found` = every money-shaped thing the page reader recognised before any
   * rejection rule ran; accepted + skipped always add back up to it. */
  lastScanFound: number;
  lastScanAccepted: number;
  lastScanSkipped: number;
  lastScanDuplicates: number;
  /** reason -> count, e.g. { crossed_out_price: 12, not_a_listing_price: 3 }. */
  lastScanSkipReasons: Record<string, number>;
  /** How many accumulated listings the headline stats were computed from, and
   * how many were excluded for being in another currency (or having none). */
  statsListingCount: number;
  statsExcludedCount: number;
  /** Human-readable detail for a non-"success" status - `null` exactly when
   * `status` is "success". */
  message: string | null;
}

/** Payload of `price-scanner-opened` - fires once the Visible Scanner
 * window has actually been created and is showing the page marko pasted a
 * link to. */
export interface ScannerOpenedPayload {
  requestId: number;
}

/** Payload of `price-scanner-error` - the WINDOW ITSELF failed to open
 * (e.g. the URL couldn't be loaded at all). Never fires for a failed SCAN -
 * that comes back as a `ScanResultPayload` with status "error" instead, see
 * that type's own doc comment. */
export interface ScannerErrorPayload {
  requestId: number;
  message: string;
}

/** Payload of `price-scanner-closed` - fires once, whichever happens first:
 * marko clicks "Close" in TIQR Manager, or he closes the real scanner
 * window himself (its native close button). Every listing this session ever
 * found already reached the frontend via earlier `ScanResultPayload`
 * events, so nothing is lost - this only tells the card to stop offering
 * Scan/Stop for a session that no longer has a window behind it. */
/** 2.27.0 - one automatic scan run ended. Fires ONCE per run, unlike
 *  `ScanResultPayload` which fires once per pass. `reason` is a sentence
 *  fragment written to be shown as-is; `stopped` is the one thing to branch
 *  on, separating "marko pressed Stop" from "it finished by itself". */
export interface ScanRunFinishedPayload {
  requestId: number;
  listingCount: number;
  passes: number;
  reason: string;
  stopped: boolean;
}

export interface ScannerClosedPayload {
  requestId: number;
}

// --- Price Checker Market Analysis (2.2.0) ----------------------------------
// Built entirely on top of the Visible Scanner above - reads a session's
// already-accumulated NormalizedListing[] (or a saved PriceCheck's tier
// breakdown), never touches the scanner's own commands/session/lifecycle.
// Mirrors commands/price_checker_analysis.rs + the matching models.rs types
// field-for-field. See PRICE-CHECKER-MARKET-ANALYSIS-2.2-REPORT.md for what's
// verified vs. derived-but-unverified vs. genuinely unavailable.

/** Lowest/median/average/highest/count over one group of listings that all
 * share one currency - marko's own spec, "## TIER PRICING" + "## MAP /
 * SECTION ANALYSIS". */
export interface PriceStats {
  lowestPriceCents: number;
  medianPriceCents: number;
  averagePriceCents: number;
  highestPriceCents: number;
  listingCount: number;
}

/** One section's stats within one tier - listings with no section at all
 * simply produce no `SectionBreakdown` row, but still count toward the
 * parent `TierBreakdown.stats`. */
export interface SectionBreakdown {
  section: string;
  stats: PriceStats;
}

/** One tier/level's full breakdown - `tier` is exactly what the page called
 * it ("Level 100", "Tier 1", ...), or the literal string `"Unclassified"`
 * for every listing with no confidently-detected tier - never guessed
 * beyond that one literal string. `sections` is sorted lowest-price-first. */
export interface TierBreakdown {
  tier: string;
  stats: PriceStats;
  sections: SectionBreakdown[];
}

/** "How much structured data does this ONE listing carry" - marko's own
 * spec, "## DATA QUALITY", checked strongest-first: section+row+quantity ->
 * strong_comparable; section+tier -> section_comparable; tier alone ->
 * tier_comparable; else partial. Independent of `ComparableLevel` below -
 * see `RankedComparable`'s own doc comment for why a listing can be
 * `partial` here while still `exact_comparable` there. */
export type DataQuality = "strong_comparable" | "section_comparable" | "tier_comparable" | "partial";

/** "How well does this ONE listing match a specific reference ticket" -
 * marko's own literal priority list for "## COMPARABLE MARKET": same
 * section, same tier (+ nearby section / same quantity / nearby row), same
 * tier alone, or nothing - in that order, first match wins. */
export type ComparableLevel = "exact_comparable" | "close_comparable" | "tier_comparable" | "general_market";

/** One listing ranked against a specific reference ticket - `level` and
 * `dataQuality` are two independent, honest facts about the same listing,
 * never one gating the other (a listing can be `exact_comparable` on a
 * matching section while its own `dataQuality` is still `partial` because
 * nothing else was confirmed). */
export interface RankedComparable {
  listing: NormalizedListing;
  level: ComparableLevel;
  dataQuality: DataQuality;
}

/** What to compare a scan session's listings against for
 * `computeComparableMarket` - marko's own spec example ("Section 112, Row
 * 8, Quantity 4"). Every seat-shape field is optional (the less marko
 * fills in, the less specific a match can honestly claim), but `currency`
 * is required - comparing across currencies would blend EUR/USD/GBP into
 * one figure, which marko's own "## CURRENCY" explicitly forbids; pick one
 * of `MarketAnalysisResult.byCurrency`'s currencies to compare against. */
export interface ComparableReferenceInput {
  requestId: number;
  section: string | null;
  tier: string | null;
  row: string | null;
  quantity: number | null;
  currency: string;
}

/** One transparent price recommendation - marko's own spec, "## PRICE
 * RECOMMENDATION": a plain calculation, never AI. `recommendedPriceCents`
 * is `comparableLowestPriceCents` undercut by a small fixed percentage (the
 * SAME formula the manual/history-based Price Checker summary already uses
 * - see `PriceCheckerSummary.recommendedPriceCents`). `basedOn` names which
 * comparable pool the lowest/median actually came from - "Same section" |
 * "Close match (same tier)" | "Same tier" | "General market", the
 * human-readable form of `ComparableLevel`'s 4 values in the same priority
 * order. `confidence` - "High" | "Medium" | "Low" - reflects both which
 * pool was used and how many listings are in it; marko's spec only pins
 * down "Low" for thin data, the rest is a reasoned judgment call (see the
 * report). */
export interface PriceRecommendation {
  comparableLowestPriceCents: number;
  comparableMedianPriceCents: number;
  marketAveragePriceCents: number;
  recommendedPriceCents: number;
  expectedProfitCents: number;
  expectedRoi: number | null;
  basedOn: string;
  confidence: string;
}

/** One group of marko's own unsold tickets for this event - marko's own
 * spec, "## YOUR TICKETS" + "## PRICE RECOMMENDATION". One row per
 * (section, row, currency) group of available/listed tickets, grouped
 * rather than one row per physical ticket, since several identical unsold
 * tickets in the same section/row are one real pricing decision, not
 * several. `tier` is always `null` today - the `tickets` table has no
 * tier/level column at all (checked before building this, never invented -
 * see the report's UNAVAILABLE DATA section). `recommendation` is `null`
 * exactly when the CURRENT scan session has no listings yet in this group's
 * own currency - never blended from a different currency's figures. */
export interface YourTicketGroup {
  tier: string | null;
  section: string | null;
  row: string | null;
  quantity: number;
  currency: string;
  avgCostCents: number;
  /** `null` when none of the tickets in this group have a listing price set yet. */
  avgListingPriceCents: number | null;
  recommendation: PriceRecommendation | null;
}

/** Everything derived from ONE currency's worth of a scan session's
 * listings, computed together in one pass (marko's own "## PERFORMANCE" -
 * normalize once, derive everything else locally, never re-read the page
 * per computation). `tiers` is sorted lowest-price-first. */
export interface CurrencyMarketAnalysis {
  currency: string;
  overall: PriceStats;
  tiers: TierBreakdown[];
}

/** `computeMarketAnalysis`'s whole result - one `CurrencyMarketAnalysis`
 * per currency actually present in the session's listings (marko's own "##
 * CURRENCY": EUR/USD/GBP are never summed together, always split). `
 * uncurrenciedListingCount` is how many listings have a price but no
 * detected currency at all - they contribute to NO `byCurrency` entry
 * (grouping them under a guessed currency would fabricate data), so this
 * count is how the UI stays honest about them instead of silently dropping
 * them. `yourTickets` lives at this top level, not inside one
 * `CurrencyMarketAnalysis`, since marko's own inventory has its own
 * currency independent of what's been scanned so far. */
export interface MarketAnalysisResult {
  requestId: number;
  byCurrency: CurrencyMarketAnalysis[];
  mixedCurrencies: boolean;
  uncurrenciedListingCount: number;
  yourTickets: YourTicketGroup[];
}

// ---------------------------------------------------------------------------
// Ticket Control Center (2.4.3) - one dense work view over EXISTING tickets
// data across every event, not a new parallel ticket system. See
// `commands::ticket_control_center`'s own module doc comment (Rust) for the
// full query design - every WRITE this view can trigger
// (`bulkUpdateTickets`, `bulkUpdateTicketListingsStatus`,
// `exportTicketsCsvSelected`) is a command that already existed before this
// feature.
// ---------------------------------------------------------------------------

/** Filters for `listControlCenterTickets` - every field optional, AND'd
 * together server-side. `ticketStatus`/`listingStatus`/`saleStatus`/
 * `paymentStatus`/`deliveryStatus` each accept a single value or a
 * comma-separated list, same convention `listTickets`'s own `status` param
 * already uses - TicketControlCenter.tsx's Quick Filters are presets that
 * set these same fields, not a second parallel filter system. */
export interface ControlCenterFilters {
  /** Matches ticket code, order code, event name, section, row label,
   * marketplace name, or listing id/URL. */
  search?: string;
  eventId?: number;
  /** Compared against the event's own date (`YYYY-MM-DD`, no time). */
  dateFrom?: string;
  dateTo?: string;
  /** Substring match, same as `search` above - tier/section/row have no
   * fixed vocabulary to match exactly against. */
  tier?: string;
  section?: string;
  rowLabel?: string;
  /** `Ticket.status` - marko's "Overall status". */
  ticketStatus?: string;
  /** `TicketListing.status` (active/sold/removed) - marko's "Listing
   * status". A ticket with no listing never matches a non-empty filter here. */
  listingStatus?: string;
  /** `Ticket.resaleStatus` - marko's "Sale status". */
  saleStatus?: string;
  /** The active sale's payment status - marko's "Payment status". Can never
   * itself be "refunded" for the row it's attached to - see `refundedOnly`. */
  paymentStatus?: string;
  deliveryStatus?: string;
  marketplaceId?: number;
  /** The "Refunded" quick filter - keeps only tickets with at least one
   * refunded sale in their history, regardless of whether they've since
   * been resold. See `ControlCenterTicket.isRefunded`'s own doc comment. */
  refundedOnly?: boolean;
}

/** One row of `listControlCenterTickets` - normally one ticket, but one
 * (ticket, marketplace listing) PAIR when a ticket is currently listed on
 * more than one marketplace at once (same fan-out `listTicketListingsForEvent`
 * already produces for its own, listings-only view - see the Rust module's
 * own doc comment for the exact join shape). A ticket with zero listings
 * still appears exactly once, with every `listing*`/`marketplace*` field
 * `null`. */
export interface ControlCenterTicket {
  id: number;
  code: string;
  eventId: number;
  eventName: string;
  eventDate: string | null;
  orderId: number;
  orderCode: string;
  section: string | null;
  rowLabel: string | null;
  tier: string | null;
  seat: string | null;
  /** "Purchase price" - same definition as `Ticket.totalCostCents` (purchase
   * cost + fees + other costs). */
  totalCostCents: number;
  /** "Listing price" - this row's own real per-marketplace
   * `TicketListing.priceCents` when it has a listing, else the ticket's
   * legacy `Ticket.listingPriceCents` - same "two listing-price systems,
   * both real" precedent as Inventory Intelligence's own Overview cards. */
  listingPriceCents: number | null;
  currency: string;
  /** "Overall status". Never bulk-changeable from this view - see
   * `BulkTicketEditBar`'s own doc comment for why. */
  status: TicketStatus;
  /** "Sale status". */
  resaleStatus: string | null;
  /** "Delivery status". */
  deliveryStatus: string | null;
  /** The active (non-refunded) sale's id, if any - lets a row click route
   * straight to Sale Detail when one exists. */
  saleId: number | null;
  /** "Payment status" - the active sale's own payment status. `null` for a
   * never-sold ticket AND for one whose only sale was refunded - see
   * `isRefunded` below for telling those two apart. */
  salePaymentStatus: SalePaymentStatus | null;
  /** `true` when this ticket has at least one refunded sale in its history,
   * independent of whether it's since been resold, listed again, or is
   * plain available. Powers the "Refunded" quick filter and the Payment
   * status column's own badge for this otherwise-invisible case. */
  isRefunded: boolean;
  /** This row's own `TicketListing.id`, when it represents a real listing -
   * the id `bulkUpdateTicketListingsStatus` needs (a LISTING id, never a
   * ticket id). `null` for a ticket with no listing. */
  listingRowId: number | null;
  marketplaceId: number | null;
  /** Shown alongside the Listing status badge - without it, a ticket listed
   * on 2 marketplaces would render as 2 visually identical rows. */
  marketplaceName: string | null;
  listingExternalId: string | null;
  listingUrl: string | null;
  /** `TicketListing.status` for THIS row's own listing - `null` for a
   * ticket with no listing. */
  listingStatus: "active" | "sold" | "removed" | null;
  isDemo: boolean;
}

// --- Calendar (2.5.0) -------------------------------------------------------
// "TIQR Operations Calendar" - one Month/Week view over every part of the
// app that has a real date. See commands::calendar's own module doc comment
// (Rust) for the full research behind why only 5 kinds exist here - marko's
// other 3 candidate categories (payouts/payments/fulfillment) have no real,
// reliably-existing date anywhere in this app and are never invented.

export interface CalendarFilters {
  /** Inclusive range, both required - always the exact span of days the
   * Month or Week grid currently has on screen. */
  dateFrom: string;
  dateTo: string;
}

// 2.8.0: "finance" (finance_entries.entry_date) and "recurring"
// (recurring_expenses.next_date) are the two date sources added this
// release. "payout"/"payment"/"fulfillment" are deliberately still absent -
// no such date exists in this schema; see commands/calendar.rs.
export type CalendarEntryKind =
  | "event"
  | "order"
  | "sale"
  | "pull"
  | "attention"
  | "finance"
  | "recurring";
export type CalendarSeverity = "critical" | "attention" | "info" | "neutral";
export type CalendarLinkKind = "event" | "order" | "sale" | "pulls" | "finance";

/** One card on the calendar grid (or one row in Day Detail). Every field
 * here already exists elsewhere in the app - this is a read-only repackaging
 * for display, never a new business computation. */
export interface CalendarEntry {
  /** Unique within one response - "{kind}:{id}". */
  key: string;
  kind: CalendarEntryKind;
  /** "YYYY-MM-DD" - always a real column value, never computed/invented. */
  date: string;
  title: string;
  /** Plain text only - never a formatted money string, see `amountCents`. */
  subtitle: string | null;
  severity: CalendarSeverity;
  /** Which existing page to open on click - never a new route. "pulls"
   * carries no `linkId` (there is no per-pull detail route today - see
   * commands::calendar's own doc comment) and always opens the Pulls list. */
  linkKind: CalendarLinkKind;
  linkId: number | null;
  /** A single already-safe-to-show amount, when this entry has one - `null`
   * for a mixed-currency sale batch (never blended) and always `null` for
   * `kind = "event"`. */
  amountCents: number | null;
  currency: string | null;
}


// ---------------------------------------------------------------------------
// AI Import Assistant (2.7.0)
//
// The wire shape of `commands/ai_import.rs`. Read that module's doc comment
// before changing anything here - the two halves are a matched pair, and the
// Rust side owns the strict JSON schema the model is actually held to.
//
// The invariant worth restating on this side of the boundary: NOTHING here
// is a database record, and nothing here has been through this app's own
// validation yet. Every value is a plain string exactly as it appeared on
// the image (or null), and it stays a string until it is typed into a real
// form field and saved through the app's existing create commands. Do not
// add a code path that turns one of these into an insert.
// ---------------------------------------------------------------------------

/** Which create form asked for the analysis. Matches `field_names_for_kind`
 * in ai_import.rs exactly - adding a fourth kind means changing both. */
export type AiImportKind = "event" | "order" | "sale" | "pull";

export type AiImportConfidence = "high" | "medium" | "low";

export interface AiImportField {
  /** One of this kind's known field names - see AI_IMPORT_FIELD_LABELS in
   * lib/aiImport.ts for the human label and which form input it fills. */
  field: string;
  /** `null` means "not visible on the image" - never a default, never a
   * guess. A field that comes back null must be left alone in the form, not
   * blanked. */
  value: string | null;
  confidence: AiImportConfidence;
}

/** One block of tickets sharing a tier/section/row/price. Always empty for
 * the "event" and "sale" kinds. Two groups are never merged - and, because
 * `OrderInput` carries one section/row/tier/price for a whole order, two
 * groups mean two orders, filled one at a time. */
export interface AiImportTicketGroup {
  quantity: string | null;
  tier: string | null;
  section: string | null;
  row: string | null;
  ticketType: string | null;
  /** Price of ONE ticket, matching OrderFormModal's own "Unit price" grain. */
  unitPrice: string | null;
  fees: string | null;
  /** Already expanded to one label per ticket ("21","22",...), or empty. */
  seats: string[];
}

export interface AiImportResult {
  /** false = the image was too poor to read. The panel then shows the
   * "Image quality too low" message and offers a retry instead of showing
   * half-read fields. */
  readable: boolean;
  fields: AiImportField[];
  ticketGroups: AiImportTicketGroup[];
}

/** 2.12.0 - TIQR Cloud Sync. One database file kept in the person's own
 * Google Drive so two machines can hand work back and forth.
 *
 * Whole-file, one direction at a time - it does NOT merge row-level changes.
 * See commands/cloud_sync.rs's module doc comment for why merging would need
 * globally-unique ids and a conflict policy for invariants that have no
 * automatic answer. */
/** One automatic safety backup found on disk (2.14.0). Every destructive
 *  restore - including every cloud-sync download - takes one of these BEFORE
 *  overwriting anything, so this is the way back from a sync that turned out
 *  to be the wrong one. Nothing here is created or deleted by listing it. */
export interface RestorePoint {
  /** Passed straight back to `restoreDatabase`. */
  path: string;
  fileName: string;
  /** The file's own modified time, RFC3339 - null when the filesystem
   *  wouldn't say, rather than a made-up date. Fall back to `fileName`,
   *  which carries the same stamp. */
  createdAt: string | null;
  sizeBytes: number;
  /** "sync" = taken by a cloud-sync download, "restore" = by a manual
   *  restore. The two write to different folders, which is why this can be
   *  said rather than guessed. */
  source: string;
}

/** One table's part of a past merge (2.20.0). */
export interface MergeLogTable {
  table: string;
  inserted: number;
  deleted: number;
}

/** What one past merge did (2.20.0). Kept so sync stops being magic - the
 *  report used to vanish with the toast. Newest first. */
export interface MergeLogEntry {
  at: string;
  inserted: number;
  deleted: number;
  renumbered: number;
  skipped: number;
  identityClashes: number;
  /** Only the tables that actually changed. */
  changed: MergeLogTable[];
}

/** An earlier version of the sync file, as Google Drive still holds it
 *  (2.20.0). Drive keeps revisions of every upload and prunes them on its own
 *  schedule - this shows what is still there, it does not pin anything. */
export interface CloudRevision {
  id: string;
  modifiedAt: string | null;
  sizeBytes: number | null;
  /** The version live in Drive right now - restoring it is an ordinary sync
   *  down, not a trip backwards. */
  isCurrent: boolean;
}

/** One month of Claude API usage from screenshot imports (2.20.0). */
export interface AiUsageMonth {
  /** YYYY-MM */
  month: string;
  scans: number;
  inputTokens: number;
  outputTokens: number;
  /** Estimated at Opus 5 list price ($5/$25 per million tokens). USD, because
   *  that is what Anthropic bills - converting it would make an estimate look
   *  like an invoice. */
  estimatedCostUsdCents: number;
}

/** One table's share of a merge (2.16.0). */
export interface MergeTableResult {
  table: string;
  inserted: number;
  /** Arrived carrying a code this machine had already issued to something
   *  else, and was given the next free one. The code is a label; the row's
   *  uid is its identity. */
  renumbered: number;
  /** Matched an existing local row by name (platforms, suppliers and the two
   *  category lists are UNIQUE by name) instead of being duplicated. */
  linked: number;
  skipped: number;
  /** 2.20.0: rows removed here because the other computer deleted them. */
  deleted: number;
  /** Records wearing the same identity as one of yours while plainly being a
   *  different record - the two machines drifted apart before migration 027.
   *  Counted, never guessed at. */
  identityClashes: number;
}

/** The result of adding the other machine's records to this one's (2.16.0).
 *  Nothing is replaced - see cloud_merge.rs.
 *
 *  2.66.0: this comment used to end "and nothing is deleted", directly above
 *  `totalDeleted` two fields down. That has been wrong since 2.20.0 added
 *  tombstone handling: a merge DOES remove rows the other machine deleted.
 *  Settings' own "Combine both" copy repeated the same claim and has been
 *  corrected too. */
export interface MergeOutcome {
  tables: MergeTableResult[];
  totalInserted: number;
  totalRenumbered: number;
  totalSkipped: number;
  /** 2.20.0: rows this merge removed because the other computer had deleted
   *  them - migration 028's tombstones. */
  totalDeleted: number;
  /** Non-zero means the one manual whole-file sync migration 027 asks for was
   *  never done, and records with a clashing identity did NOT arrive. */
  totalIdentityClashes: number;
  /** Where this machine's data was saved before the merge touched it - it
   *  also shows up in Settings -> Data as a restore point. */
  safetyBackupPath: string;
  /** Why rows were skipped, capped. Safe to show as-is. */
  skipReasons: string[];
}

/** What the automatic check decided should happen next (2.14.0).
 *
 * `off` sync is off or nobody is signed in - say nothing.
 * `offline` Drive couldn't be reached - normal here, try again later.
 * `idle` both sides already agree.
 * `push` this machine has unsent work; upload it (never with force).
 * `pull` the other machine is ahead and this one has nothing unsent.
 * `merge` both sides hold something the other has not seen (or this is this
 *          machine's first sync). They get added together - see
 *          `cloudMergePull`. Before 2.16.0 this was `ask`, because
 *          whole-file sync had to pick a winner and only marko could.
 */
export type CloudSyncAutoAction = "off" | "offline" | "idle" | "push" | "pull" | "merge";

/** The answer from one automatic check. The backend decides; the frontend
 *  performs the action by calling the same push/pull the buttons call. */
export interface CloudSyncAutoPlan {
  action: CloudSyncAutoAction;
  /** One plain sentence, safe to show as-is. */
  reason: string;
  localDirty: boolean;
  remoteNewer: boolean;
}

// --- Live sync (2.112.0) - commands/live_sync.rs ----------------------

/** 2.115.0: two computers, one Gmail reader (commands/mail_share.rs). What
 *  travels for one message - what Gmail gave the computer that read it. */
export interface SharedMail {
  id: string;
  thread?: string | null;
  fromRaw?: string | null;
  fromAddress: string;
  fromName?: string | null;
  to?: string | null;
  replyTo?: string | null;
  subject: string;
  snippet?: string | null;
  receivedAt: string;
  labels: string;
  unread: boolean;
  starred: boolean;
  labelsAt: string;
  text?: string | null;
}

/** How far a receiving computer has got with one sender: up to and
 *  including this (labels_at, row id) of the sender's. */
export interface ShareCursor {
  at: string;
  id: number;
}

export interface ShareBatch {
  account: string;
  rows: SharedMail[];
  upTo: ShareCursor;
  more: boolean;
}

export interface ShareImported {
  storedNew: number;
  updated: number;
  received: number;
}

/** 2.115.0: when an opened message counts as read - on opening, after a few
 *  seconds open, or only when marked. */
export type MailMarkRead = "open" | "delay" | "manual";
/** 2.115.0: what opens after the open message is moved or deleted. */
export type MailAfterMove = "list" | "older" | "newer";
/** 2.115.0: the folder Mail opens in - "last" is wherever it was left. */
export type MailStartFolder = "inbox" | "important" | "starred" | "last";

export interface MailScreenOptions {
  markRead?: MailMarkRead;
  afterMove?: MailAfterMove;
  listPreview?: boolean;
  listTags?: boolean;
  listCompact?: boolean;
  startFolder?: MailStartFolder;
  shortcuts?: boolean;
}

export interface ShareInfo {
  enabled: boolean;
  connected: boolean;
  account: string;
  device: string | null;
  /** Mail is paused on this computer - it neither reads for the other one
   *  nor gets mail from it. */
  paused: boolean;
}

export interface ShareProgress {
  upTo: ShareCursor;
  received: number;
}

export interface LiveSyncStatus {
  enabled: boolean;
  /** Whether on/off was ever decided for this database. */
  decided: boolean;
  deviceId: string;
  /** Firestore's commit time of the last change read, seconds + nanos. */
  cursorS: number | null;
  cursorNs: number | null;
  /** Changes made here, not sent yet. */
  outbox: number;
  /** Changes from the other computer waiting for a record they point at. */
  waiting: number;
  seededAt: string | null;
  lastPushAt: string | null;
  lastPullAt: string | null;
  lastError: string | null;
  lastErrorAt: string | null;
  /** Off because this database was just replaced from a saved copy. */
  pausedAfterRestore: boolean;
}

/** One record as it travels - `SyncDoc` in commands/live_sync.rs. */
export interface LiveSyncDoc {
  id: string;
  t: string;
  u: string;
  h: number;
  del: boolean;
  d: Record<string, unknown>;
  dev: string;
}

export interface LiveSyncOutItem {
  table: string;
  rowId: number;
  hlc: number;
  doc: LiveSyncDoc;
}

export interface LiveSyncSettingsDoc {
  group: string;
  stamp: string;
  keys: Record<string, string | null>;
  tables: Record<string, Record<string, unknown>[]>;
  dev: string;
}

export interface LiveSyncTake {
  items: LiveSyncOutItem[];
  settings: LiveSyncSettingsDoc[];
}

export interface LiveSyncAck {
  table: string;
  rowId: number;
  hlc: number;
  uid: string;
  /** False when Firestore already held a version at least as new. */
  written: boolean;
}

export interface LiveSyncApplyOutcome {
  applied: number;
  unchanged: number;
  older: number;
  deleted: number;
  pending: number;
  conflicts: number;
  changedTables: string[];
  reasons: string[];
}

export interface CloudSyncStatus {
  enabled: boolean;
  /** False when nobody is signed in with Google, or this build has no OAuth
   * client - the panel then asks for sign-in instead of showing controls
   * that cannot work. */
  signedIn: boolean;
  /** null until the first sync-up has created the file in Drive. */
  fileId: string | null;
  lastSyncAt: string | null;
  remoteModifiedAt: string | null;
  remoteSizeBytes: number | null;
  /** The other machine has synced newer data than this one has seen. The one
   * signal that means "sync down before you sync up". */
  remoteNewer: boolean;
  /** 2.18.0: the single word the panel shows, decided by the backend's
   *  `summarize_state` so the UI never re-derives it from the booleans below
   *  and drifts away from what the timer thinks. */
  state: "off" | "syncing" | "conflict" | "offline" | "failed" | "localChanges" | "cloudChanges" | "synced";
  /** This machine holds writes Drive has not seen. */
  localChanges: boolean;
  /** How the last sync failed, in one sentence - null when it worked. */
  lastError: string | null;
}

/** 2.51.0: Notes - sheets whose columns marko names himself. See
 *  commands/notes.rs and migration 031 for why cells are a positional list
 *  rather than a keyed object: the sheet's `columns` IS the key. */
export interface NoteSheet {
  id: number;
  name: string;
  columns: string[];
  position: number;
  rowCount: number;
  updatedAt: string;
  description: string;
  pinned: boolean;
  archived: boolean;
  /** 2.56.0: per-column widths in px, aligned with `columns`. 0 = default. */
  widths: number[];
  /** The sheet's default row height in px. */
  rowHeight: number;
  /** 2.57.0: how many rows stay stuck to the top while the rest scrolls. */
  frozenRows: number;
}

export interface NoteRow {
  id: number;
  sheetId: number;
  position: number;
  /** Always exactly as long as the sheet's `columns` - the backend pads and
   *  trims on the way out, so the UI never has to guard for a short row. */
  cells: string[];
  /** Flag strings aligned with `cells` - see migration 034. "" is plain,
   *  otherwise one colour letter (rogbpm) plus optional B/I. */
  formats: string[];
  /** Per-row height in px; 0 means "use the sheet's rowHeight". */
  height: number;
  /** 2.57.0: column spans aligned with `cells` - "" / "1" normal, "N" spans N,
   *  "0" covered by a merge to the left. */
  merges: string[];
  updatedAt: string;
}

/** One row that matched a search, and which of its cells did. */
export interface NoteHit {
  sheetId: number;
  sheetName: string;
  rowId: number;
  cells: string[];
  matchedColumn: number;
  columnName: string;
}

/** 2.52.0 Workspace - notes, records and tasks are one row wearing three
 *  hats, so a quick note can become a task later without being retyped.
 *  See commands/workspace.rs and migration 032. */
/** A reminder on a sheet, at a local wall-clock time (2.55.0, migration 033).
 *  `rowId`/`colIndex` are both optional: an alert can point at a cell, at a
 *  row, or at nothing but the sheet. */
/* ── Notepad (2.58.0, migration 036) ──────────────────────────────────
 * NOT the spreadsheet: `NoteSheet`/`NoteRow` above are that. These are notes,
 * their sub-tabs and what they are attached to. */

/** What a note can be attached to. Each maps to one real foreign key column
 *  on `note_links`, so ids survive a merge between the two machines. */
export type NoteLinkKind = "order" | "event" | "ticket" | "sale" | "pull" | "finance";

export interface NoteLink {
  id: number;
  kind: NoteLinkKind;
  refId: number;
  /** Resolved server-side so a list of notes needs no extra fetches. */
  label: string;
  /** Where the chip goes when you click it, built in Rust from the routes
   *  that really exist. A ticket opens its ORDER, a pull opens the pull list
   *  and a finance entry opens Finance, because those three have no detail
   *  page of their own - see `link_href` in commands/notepad.rs. */
  href: string;
}

export interface Note {
  id: number;
  title: string;
  tag: string;
  pinned: boolean;
  archived: boolean;
  noteDate: string | null;
  createdAt: string;
  updatedAt: string;
  pageCount: number;
  imageCount: number;
  preview: string;
  links: NoteLink[];
}

/** One piece of a page. `k` is the kind; everything else is per-block
 *  formatting, which is the whole point ("kde ten text ma byt vacsi, aka
 *  farba"). An unknown `k` is skipped rather than breaking the page. */
export type NoteBlock =
  | ({ k: "text" } & NoteTextish)
  | ({ k: "bullet" } & NoteTextish)
  | ({ k: "num" } & NoteTextish)
  | ({ k: "check"; d?: 1 } & NoteTextish)
  | { k: "image"; id: number; w?: NoteBlockWidth }
  | { k: "rule"; w?: NoteBlockWidth };

/** Everything a written line carries. `bullet` and `num` (2.62.0) are the same
 *  line with a marker drawn in front of it - the numbering is not stored,
 *  it is counted from the run of `num` blocks above, so inserting one in the
 *  middle renumbers the rest by itself. */
type NoteTextish = { t: string; s?: NoteTextSize; c?: NoteColour; b?: 1; i?: 1; w?: NoteBlockWidth };

/** A half-width block stands next to the next half-width one - marko:
 *  "2 riadky vedla seba". Absent means the whole column, which is every
 *  block written before 2.62.0. */
export type NoteBlockWidth = "half";

export type NoteTextSize = "h1" | "h2" | "p" | "small";
export type NoteColour = "r" | "o" | "g" | "b" | "p" | "m";

/** A sub-tab. `blocks` comes through as real JSON, not a string. */
export interface NotePage {
  id: number;
  noteId: number;
  position: number;
  name: string;
  blocks: NoteBlock[];
}

export interface NoteImage {
  id: number;
  noteId: number;
  dataUri: string;
  caption: string;
}

export interface NotepadHit {
  noteId: number;
  noteTitle: string;
  pageId: number;
  pageName: string;
  excerpt: string;
}

export interface SheetAlert {
  id: number;
  sheetId: number;
  sheetName: string;
  rowId: number | null;
  colIndex: number | null;
  title: string;
  note: string;
  /** Local wall-clock `YYYY-MM-DDTHH:MM` - exactly what a datetime-local input gives. */
  remindAt: string;
  done: boolean;
  notified: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SheetAlertInput {
  id?: number;
  sheetId: number;
  rowId: number | null;
  colIndex: number | null;
  title: string;
  note: string;
  remindAt: string;
}

export type WorkspaceKind = "note" | "record" | "task";

export interface WorkspaceField {
  name: string;
  value: string;
}

export interface ChecklistItem {
  text: string;
  done: boolean;
}

export interface WorkspaceItem {
  id: number;
  kind: WorkspaceKind;
  title: string;
  content: string;
  category: string | null;
  /** Lower-case, no leading '#' - the backend normalises them. */
  tags: string[];
  fields: WorkspaceField[];
  checklist: ChecklistItem[];
  /** "open" | "done", only on a task. */
  status: string | null;
  dueDate: string | null;
  pinned: boolean;
  archived: boolean;
  createdAt: string;
  updatedAt: string;
}

/** `id` absent = create. */
export interface WorkspaceItemInput {
  id?: number;
  kind: WorkspaceKind;
  title: string;
  content: string;
  category: string | null;
  tags: string[];
  fields: WorkspaceField[];
  checklist: ChecklistItem[];
  status: string | null;
  dueDate: string | null;
  pinned: boolean;
  archived: boolean;
}

/** One search result. `kind` is a WorkspaceKind or "table". */
export interface WorkspaceHit {
  kind: string;
  id: number;
  title: string;
  preview: string;
  whereFound: string;
}

// ---------------------------------------------------------------------------
// Mail Intelligence (2.100.0, phase 1) - mirrors models.rs's own Mail section
// field-for-field (serde's rename_all = "camelCase").
//
// The rule that shapes all of these, same as the Discord webhook's (2.99.0):
// a credential never crosses this boundary. `MailConnectionStatus` says
// WHETHER a mailbox is connected and which address it is - never the token.
// ---------------------------------------------------------------------------

/** What Settings -> Integrations -> Email and the Mail Intelligence header
 *  read. Contains no secret. */
export interface MailConnectionStatus {
  connected: boolean;
  /** marko's own address, so he can see which mailbox is connected. */
  accountEmail?: string | null;
  provider?: string | null;
  /** False on a local build with no Google client embedded - the UI says
   *  "not available in this build" rather than offering a dead button. */
  oauthAvailable: boolean;
  /** Google may grant a SUBSET of what was asked for, so this is checked
   *  rather than assumed. False means connected-but-cannot-read-mail. */
  gmailScopeGranted: boolean;
  paused: boolean;
  syncInProgress: boolean;
  lastSyncAt?: string | null;
  lastSyncCount: number;
  /** Already redacted on the Rust side - see commands/mail.rs::safe_detail. */
  lastError?: string | null;
  lastErrorAt?: string | null;
  retentionDays: number;
  /** 2.101.0: the sender domains this build watches. Shown so it is obvious
   *  why a message did or did not arrive. */
  knownSenders: string[];
  /** Extra domains marko added himself, raw as he typed them. */
  extraSenders: string;
  /** 2.104.0: `"all"` (the whole mailbox) or `"known"` (marketplace
   *  senders only). */
  scope: "all" | "known";
  unreadCount: number;
  /** 2.114.0: folders TIQR does not read at all. */
  skipFolders: ("promotions" | "spam" | "trash")[];
  /** 2.115.0: two computers share the reading - while both run, one reads
   *  Gmail and sends the other the mail. */
  shareReading: boolean;
  /** 2.115.0: how the Mail screen behaves - the same on both computers. */
  markRead: MailMarkRead;
  afterMove: MailAfterMove;
  listPreview: boolean;
  listTags: boolean;
  listCompact: boolean;
  startFolder: MailStartFolder;
  shortcuts: boolean;
  /** 2.115.0: how fast THIS computer reads Gmail. */
  readSpeed: "full" | "gentle";
  /** What the SYNC may do unattended, per record kind. `manual` is the
   *  default and the one marko described: the proposal waits for his
   *  button. `auto` only ever acts on a proposal that is already ready. */
  autoOrder: "off" | "manual" | "auto";
  autoSale: "off" | "manual" | "auto";
  autoFinance: "off" | "manual" | "auto";
  /** 2.113.0: whether THIS computer makes records from mail. */
  automationHere: boolean;
  /** 2.113.0: the language Translate writes in ("sk", "en", ...). */
  translateTo: string;
  /** 2.113.0: whether pictures on the web are copied into TIQR when a
   *  message is opened (TIQR downloads them, never the screen). */
  remoteImages: boolean;
  /** 2.113.0: what the AI helper used this month on this computer. */
  aiCallsThisMonth: number;
  aiTokensThisMonth: number;
  /** How often the app syncs by itself, in seconds. 0 is off.
   *
   *  This is POLLING, not push. Gmail's real push delivers to a public
   *  HTTPS endpoint and TIQR has no server - it talks to Google straight
   *  from this machine, so there is nowhere for Google to push to. */
  syncIntervalSeconds: number;
  /** 2.109.0: marko's own Gmail search terms, appended to the windowed
   *  query. Never applied to starred mail. */
  customQuery: string;
  /** 2.109.0: ids parked in the fetch queue - what is still to come. */
  queueDepth: number;
  /** 2.110.0: where the reading engine is. */
  progress: MailSyncProgress;
  /** 2.110.0: what the mail file takes on disk, in bytes. */
  storeBytes: number;
}

/** 2.110.0: the reading engine's progress (commands/mail_sync.rs). 2.111.0:
 *  it works in lanes - new mail, then every starred message, then every
 *  message in his labels, and only then the history, each folder newest to
 *  oldest. */
export interface MailSyncProgress {
  /** The folder being read now ("Starred", "OASIS"), or null once
   *  everything found is downloaded and every folder is read to the end. */
  reading?: string | null;
  /** Found and not downloaded yet, in every lane - including messages
   *  waiting to be tried again. */
  waiting: number;
  foldersDone: number;
  foldersTotal: number;
  /** Every message stored on this device. */
  storedTotal: number;
  /** 2.111.0: the lane being worked on. */
  phase: "new" | "starred" | "labels" | "backlog" | "idle";
  /** 2.111.0: the four lanes, in the order they are worked. */
  newMail: MailLaneProgress;
  starred: MailLaneProgress;
  labels: MailLaneProgress;
  backlog: MailLaneProgress;
  /** 2.111.0: queued messages that can be downloaded right now. */
  due: number;
  /** 2.111.0: messages that failed and wait for a later try. */
  retryLater: number;
  /** 2.111.0: when a run last finished without an error. */
  lastSuccessAt?: string | null;
  /** 2.114.3: how many messages Gmail itself says the mailbox holds (sent
   *  mail included), read every few minutes; null until Gmail was asked. */
  gmailTotal?: number | null;
}

/** 2.111.0: one lane of the queue. `waiting` is exact - what is queued;
 *  whether it can still grow is `discovery`, never a guessed total. */
export interface MailLaneProgress {
  waiting: number;
  /** "pending" - not looked for yet, an earlier lane goes first;
   *  "discovering" - being listed now, so `waiting` can still grow;
   *  "complete" - every message in the lane has been found;
   *  "watching" - new mail: Gmail's change history is being followed. */
  discovery: "pending" | "discovering" | "complete" | "watching";
}

/** 2.110.0: one folder's numbers, from the same SQL the folder lists with. */
export interface MailFolderCount {
  /** `inbox`, `starred`... or a label id such as `label_8`. */
  key: string;
  total: number;
  unread: number;
}

/** One of marko's mail rules. Order is meaning, not decoration: rules run
 *  top to bottom and the first match wins, which is what lets a narrow
 *  `keep` protect a message from a broad `trash` below it. */
export interface MailRule {
  /** Empty when creating; the backend mints it. */
  id: string;
  position: number;
  enabled: boolean;
  /** 2.114.0: `any` - the sender, the subject or the preview. */
  field: "from" | "subject" | "preview" | "any";
  matchKind: "contains" | "equals" | "starts" | "ends";
  needle: string;
  /** Every action is LOCAL to TIQR. The Gmail scope is read-only, so none
   *  of these touches the mailbox at Google. 2.113.0: `move:<place>` files
   *  the message in TIQR - `move:finances`, `move:label_8`, `move:tiqr_2`. */
  action: "trash" | "read" | "review" | "keep" | "star" | `move:${string}`;
  createdAt: string;
  hits: number;
  lastHitAt: string | null;
}

/** A sender domain TIQR watches. `builtin` says where the row came from and
 *  grants no privilege - a built-in row deletes like any other. */
export interface MailSender {
  domain: string;
  label: string;
  builtin: boolean;
  addedAt: string;
}

/** The categories the deterministic classifier can produce. `other` is where
 *  anything unrecognised goes - never a guess. */
export type MailCategory =
  | "sale_confirmation"
  | "purchase_confirmation"
  | "payout"
  | "refund"
  | "cancellation"
  | "event_update"
  | "order_status"
  | "account_notice"
  | "other";

/** Lifecycle. Phase 1 reaches `classified`, `review_required`, `reviewed`
 *  and `irrelevant`. `processed` and `failed` exist for the phases that
 *  actually process something, and nothing in 2.100.0 sets them. */
export type MailStatus =
  | "detected"
  | "classified"
  | "review_required"
  | "reviewed"
  | "irrelevant"
  | "processed"
  | "failed";

export interface MailCategoryCount {
  category: string;
  count: number;
}

/** One row in Inbox Activity.
 *
 *  `bodyExcerpt` is PLAIN TEXT - HTML was stripped in Rust before it was
 *  ever stored. Render it as text. There is deliberately no path in this app
 *  that passes it to `dangerouslySetInnerHTML`, and adding one would undo
 *  the whole reason it is stripped. */
export interface MailMessageSummary {
  id: number;
  provider: string;
  providerMessageId: string;
  fromAddress: string;
  fromName?: string | null;
  subject: string;
  snippet?: string | null;
  receivedAt: string;
  category: MailCategory;
  confidence: "high" | "medium" | "low";
  detectedPlatform?: string | null;
  status: MailStatus;
  reviewReason?: string | null;
  bodyExcerpt?: string | null;
  /** TIQR's own read state, NOT Gmail's. This app holds a read-only scope
   *  and cannot write a label, so opening a mail here never marks it read
   *  in Gmail. The UI says so rather than looking like a broken sync. */
  isUnread: boolean;
  isStarred: boolean;
  /** The `From` header verbatim - what actually arrived, not this app's
   *  reading of it. */
  fromRaw?: string | null;
  toAddress?: string | null;
  /** Where a reply would really go. On a phishing mail this disagrees with
   *  the sender, which is exactly why it is shown. */
  replyTo?: string | null;
  /** The one-time code, pulled out so it reads from the list. */
  otpCode?: string | null;
  /** What the message SAYS, read out of it. Integer cents plus a separate
   *  currency code - never a blended number. `null` is "not found", never
   *  zero and never a guess. */
  extractedAmountCents?: number | null;
  extractedCurrency?: string | null;
  extractedQuantity?: number | null;
  extractedReference?: string | null;
  /** Per ticket: the total divided by the quantity, fees already included.
   *  Never read as its own number - a quoted per-ticket price leaves the
   *  fees out, which is not what a ticket cost. */
  extractedUnitCents?: number | null;
  /** Which figure was chosen and why - "order total", "largest amount",
   *  "parts added together". */
  extractedBasis?: string | null;
  /** What this message already became. Both null for almost every message.
   *  This pair is what makes a second press a no-op. */
  createdKind?: string | null;
  createdId?: number | null;
  /** Set when the message is in TIQR's own trash. Gmail is untouched. */
  trashedAt?: string | null;
  /** Gmail's own labels, comma separated and lower-cased - `inbox`,
   *  `unread`, `category_promotions`, `category_social`... */
  labels: string;
  /** 2.113.0: where marko moved it in TIQR - `inbox`, `finances`,
   *  `promotions`, one of the Gmail labels or one of marko's own folders (`tiqr_3`).
   *  Null = where Gmail has it. Gmail itself is never changed. */
  movedTo?: string | null;
  /** 2.113.0: true once it was opened and seen to carry files. */
  hasAttachments: boolean;
}

/** 2.113.0: one opened message, ready to show (commands/mail_view.rs).
 *
 *  `html` was CLEANED in Rust - no script, no event handler, no form, no
 *  frame, links http/https/mailto only, pictures already inside it as data.
 *  It is still never put into the page itself: it is shown only inside an
 *  iframe that runs no script and loads nothing (components/MailReader.tsx).
 *  Two walls, so one mistake is not enough. */
export interface MailView {
  html?: string | null;
  text: string;
  attachments: MailAttachmentInfo[];
  imagesCopied: number;
  imagesLeftOut: number;
  /** True when it came from TIQR's own copy, not from Gmail just now. */
  fromCache: boolean;
  /** The language it is written in, when that is clear. */
  language?: string | null;
  /** 2.113.1: the few lines that matter, from the message's own text
   *  (commands/mail_facts.rs). Empty for Spam and Trash. */
  facts: MailFact[];
}

/** 2.113.1: one key detail of a message - "Total Proceeds: €720.78". A
 *  person's details (`private`) stay hidden until clicked. */
export interface MailFact {
  /** The mail's own label, tidied. */
  label: string;
  value: string;
  private: boolean;
  kind:
    | "sendTo"
    | "name"
    | "email"
    | "phone"
    | "address"
    | "deadline"
    | "money"
    | "event"
    | "when"
    | "venue"
    | "tickets"
    | "seats"
    | "reference";
}

/** 2.114.0: what one "Clean up with AI" click did (commands/mail_cleanup.rs). */
export interface PromoScan {
  scanned: number;
  junk: number;
  unsure: number;
  keep: number;
  /** Requests to the AI and what they used. */
  calls: number;
  inputTokens: number;
  outputTokens: number;
  /** Promotions never looked at yet - the next click goes on with them. */
  remaining: number;
}

/** 2.114.0: a promotion offered for the Trash - "junk" (sure) or "unsure". */
export interface PromoSuggestion {
  id: number;
  fromName?: string | null;
  fromAddress: string;
  subject: string;
  snippet?: string | null;
  receivedAt: string;
  verdict: "junk" | "unsure";
}

/** 2.113.1: a muted sender - its mail still arrives, hidden under Muted
 *  (commands/mail.rs, "MUTED SENDERS"). */
export interface MailMute {
  /** 2.115.0: what it hides by - absent on a mute from before, a sender. */
  kind?: "sender" | "subject";
  /** Sender: "news@shop.com" (that sender) or "shop.com" (everyone at it).
   *  Subject: the words, as typed. */
  who: string;
  since: string;
  /** When it ends; null until unmuted. */
  until?: string | null;
}

/** 2.113.1: what a link in a message gave when TIQR fetched it - a file,
 *  kept with the message like an attachment, or a web page for the browser. */
export interface MailLinkDownload {
  outcome: "file" | "page";
  partId?: string | null;
  filename?: string | null;
}

/** 2.113.0: one attachment of an opened message. */
export interface MailAttachmentInfo {
  partId: string;
  filename: string;
  mime: string;
  size: number;
  /** What the file really is, by its bytes, once downloaded. */
  kind?: "pdf" | "image" | "text" | "office" | "archive" | "program" | "other" | null;
  /** Already in TIQR's files folder. */
  saved: boolean;
  canPreview: boolean;
  /** Only a kind that cannot run anything opens in its own app. */
  canOpen: boolean;
  /** Said when a file is not what it claims to be, or cannot be opened. */
  warning?: string | null;
  /** A picture shown inside the message itself. */
  inline: boolean;
}

/** 2.113.0: what the AI helper made of a message, on marko's click. */
export interface MailAiResult {
  text: string;
  task: "translate" | "summary";
  language: string;
  /** Kept from an earlier click - cost nothing now. */
  cached: boolean;
  /** Only the first part of a long email was used. */
  partial: boolean;
}

/** 2.113.0: one of marko's own folders in TIQR. */
export interface MailLocalFolder {
  /** `tiqr_<n>` - never a Gmail label id. */
  id: string;
  name: string;
}

/** One of Gmail's own folders. */
export interface MailLabel {
  /** Gmail's label id, lower-cased - `inbox`, `starred`, `label_8`. */
  id: string;
  name: string;
  /** Gmail's own type: `system` or `user`. */
  kind: string;
  total: number;
  unread: number;
}

/** What a message could become, and whether it is ready to.
 *
 *  `ready` is false when something it needs could not be MATCHED - an event
 *  for an order, an order for a sale. Nothing is ever guessed into
 *  existence, so `blockers` says what is missing in plain words. */
export interface MailProposal {
  kind: "order" | "sale" | "finance";
  ready: boolean;
  blockers: string[];
  summary: string;
  amountCents?: number | null;
  currency?: string | null;
  quantity?: number | null;
  matchedEventId?: number | null;
  matchedEventName?: string | null;
  matchedOrderId?: number | null;
  matchedOrderCode?: string | null;
  createdKind?: string | null;
  createdId?: number | null;
  /** 2.113.0: the least sure thing the proposal rests on. */
  confidence: "high" | "medium" | "low";
  /** Each figure with the words it was read from, and how sure. */
  evidence: MailEvidence[];
  /** Records that already look like this one. */
  duplicates: MailDuplicate[];
  /** For a sale: exactly which tickets it would sell. */
  ticketIds: number[];
  ticketsLabel?: string | null;
  platformId?: number | null;
  platformName?: string | null;
  /** Finance: money in or out; null when it is not clear. */
  entryType?: "income" | "expense" | null;
  date: string;
  reference?: string | null;
  mode: "off" | "manual" | "auto";
  /** Whether Automatic would make it by itself, and if not, why not. */
  autoReady: boolean;
  autoReason: string;
  /** What Automatic did when it arrived. */
  decision?: "created" | "review" | null;
  decisionReason?: string | null;
  createdLabel?: string | null;
}

/** 2.113.0: one thing a proposal rests on. */
export interface MailEvidence {
  field: string;
  value: string;
  source: string;
  confidence: "high" | "medium" | "low";
}

/** 2.113.0: a record that already looks like the proposed one. */
export interface MailDuplicate {
  kind: "order" | "sale" | "finance";
  id: number;
  label: string;
  reason: string;
}

/** 2.113.0: marko's corrections before creating - anything left out keeps
 *  what was read from the message. */
export interface MailCreateOverrides {
  eventId?: number | null;
  quantity?: number | null;
  amountCents?: number | null;
  currency?: string | null;
  date?: string | null;
  platformId?: number | null;
  reference?: string | null;
  ticketIds?: number[] | null;
  entryType?: "income" | "expense" | null;
  allowDuplicate?: boolean;
}

/** 2.113.0: an unsold ticket a sale email could be about. */
export interface MailSaleCandidate {
  ticketId: number;
  orderCode: string;
  section: string;
  rowLabel: string;
  seat: string;
  status: string;
}

export interface MailLogEntry {
  id: number;
  at: string;
  step: string;
  outcome: string;
  detail?: string | null;
}

/** One message plus its whole audit trail. */
export interface MailMessageDetail {
  message: MailMessageSummary;
  history: MailLogEntry[];
}

/** Every field optional - an untouched control sends nothing, which means
 *  "no filter on this". */
export interface MailMessageFilter {
  category?: string | null;
  status?: string | null;
  /** Matched against sender address, sender name and subject. */
  search?: string | null;
  /** Inclusive, `YYYY-MM-DD`. */
  fromDate?: string | null;
  toDate?: string | null;
  limit?: number | null;
}

/** What one sync run did.
 *
 *  Read `status`, not just `success`: `"skipped"` is neither a success nor a
 *  failure (paused, not connected, or a run already going), and showing it
 *  as an error would be wrong. */
export interface MailSyncResult {
  success: boolean;
  status: "synced" | "skipped" | "failed";
  fetched: number;
  storedNew: number;
  /** Messages already present. The sync window overlaps on purpose, so this
   *  being non-zero is deduplication working, not a problem. */
  duplicatesIgnored: number;
  reviewRequired: number;
  message: string;
  syncedAt: string;
  /** True when this run filled its batch and more is waiting. The screen
   *  chains the next batch on this, so a long first sync arrives in waves. */
  moreWaiting: boolean;
  /** 2.110.0: Google asked to slow down. Nothing was lost; the app waits
   *  `nextDelayMs` and carries on by itself. */
  rateLimited: boolean;
  /** 2.110.0: how long to wait before the next run. */
  nextDelayMs: number;
  /** 2.110.0: something on screen may have changed (a star, a label), even
   *  when nothing new arrived. */
  changed: boolean;
  progress: MailSyncProgress;
}

/** The result of one real call to Gmail's profile endpoint. Reads no mail.
 *
 *  Same three-valued `status` as `DiscordTestResult`, for the same reason: a
 *  request that never came back is not the same as one that was refused. */
export interface MailTestResult {
  success: boolean;
  status: "ok" | "failed" | "unknown";
  accountEmail?: string | null;
  messagesTotal?: number | null;
  errorCode?: string | null;
  message: string;
  testedAt: string;
}

/** What marko can say about a reviewed message.
 *
 *  There is deliberately no value meaning "process it": phase 1 has nothing
 *  to process it with, and an option that did nothing would be a lie. */
export type MailReviewOutcome = "reviewed" | "irrelevant" | "needs_review";

export interface MailOverview {
  totalMessages: number;
  newSinceLastSync: number;
  recognisedCount: number;
  reviewRequiredCount: number;
  processedCount: number;
  failedCount: number;
  byCategory: MailCategoryCount[];
  recent: MailMessageSummary[];
}

// 2.118.0: Scrape codes - presale codes out of mailboxes over IMAP
// (src-tauri/src/commands/code_scrape.rs).
export interface ScrapeMailbox {
  id: string;
  email: string;
  host: string;
  port: number;
  hasPassword: boolean;
}

export interface ScrapeMailboxInput {
  id?: string | null;
  email: string;
  host?: string | null;
  port?: number | null;
  /** Empty: an existing mailbox keeps its password. */
  password?: string | null;
}

export interface ScrapeMailboxTest {
  folder: string;
  messages: number;
  /** 2.120.0. Null: the mailbox shows no Spam folder over IMAP. */
  spamFolder: string | null;
  spamMessages: number;
}

export interface ScrapeRequest {
  mailboxIds: string[];
  subject: string;
  from: string;
  beforeCode: string;
  limit: number;
  days: number;
  /** 2.120.0: read the Spam folder too. */
  includeSpam: boolean;
}

export interface FoundCode {
  code: string;
  /** The rules are sure; when not, `context` is there to check it by. */
  sure: boolean;
  context: string;
  mailbox: string;
  to: string;
  from: string;
  subject: string;
  receivedAt: string;
  /** How many of the mails read carry this same code. */
  seenIn: number;
  /** 2.120.0: the mail was in Spam. */
  inSpam: boolean;
}

export interface MailWithoutCode {
  mailbox: string;
  to: string;
  from: string;
  subject: string;
  receivedAt: string;
  inSpam: boolean;
}

export interface ScrapeMailboxReport {
  mailbox: string;
  /** Spam's mails included. */
  lookedAt: number;
  read: number;
  error: string | null;
  /** 2.120.0: Spam as read - its folder (null when it was not), and how many
   *  of lookedAt and read were in it. */
  spamFolder: string | null;
  spamLookedAt: number;
  spamRead: number;
  /** Why Spam was not read, or not all of it, when it was asked for. */
  spamNote: string | null;
}

export interface ScrapeOutcome {
  codes: FoundCode[];
  withoutCode: MailWithoutCode[];
  mailboxes: ScrapeMailboxReport[];
  cancelled: boolean;
}

export interface ScrapeProgress {
  mailbox: string;
  stage: "connecting" | "searching" | "looking" | "reading";
  /** 2.120.0: the stage is in Spam. */
  spam: boolean;
  done: number;
  total: number;
}
