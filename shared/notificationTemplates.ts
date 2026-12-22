// The kinds of notification, and the wording of each. Used by the server to send them and by the
// Notifications screen to edit and preview them. No dependencies, so both can import it.

export const NOTIFICATION_EVENTS = [
  "verify_needed", "count_off", "reminder", "overdue", "deposit_off", "verified", "vendor_check", "no_close",
] as const;
export type NotificationEvent = (typeof NOTIFICATION_EVENTS)[number];

export interface MessageTemplate {
  title: string;
  body: string;
}
export type MessageTemplates = Partial<Record<NotificationEvent, MessageTemplate>>;

export const TITLE_MAX = 120;
export const BODY_MAX = 1000;

export const EVENT_INFO: Record<NotificationEvent, { label: string; help: string; button: string | null }> = {
  verify_needed: { label: "Deposit ready to verify", help: "Right after every close.", button: "Verify this deposit" },
  count_off: { label: "Count is off at close", help: "Sent instead of \u201cready to verify\u201d when the close is short or over.", button: "Verify this deposit" },
  reminder: { label: "Reminder: not verified yet", help: "The next open day, at the reminder time.", button: "Verify this deposit" },
  overdue: { label: "Not verified by end of day", help: "That same day, at the end-of-day time.", button: "Open TillVerify" },
  deposit_off: { label: "Deposit is off after recount", help: "The morning count still didn't match.", button: "Open TillVerify" },
  verified: { label: "Deposit verified", help: "The morning count matched.", button: null },
  vendor_check: { label: "Vendor check in deposit", help: "Lists the checks. No verify button.", button: null },
  no_close: { label: "No close submitted", help: "An open day with no close by the expected time.", button: null },
};

export const FIELD_HELP: Record<string, { label: string; sample: string }> = {
  store: { label: "Store name", sample: "Andover" },
  employee: { label: "Who closed", sample: "Andy D" },
  date: { label: "Date of the close", sample: "12/22/2026" },
  short_over: { label: "Short or over amount", sample: "SHORT by $10.00" },
  check_warning: { label: "Warning if a check total was overridden", sample: "Check sales didn't match the checks entered (submitted anyway)." },
  verifier: { label: "Who counted the bag", sample: "Sam M" },
  expected: { label: "Expected deposit", sample: "$1,240.00" },
  counted: { label: "Counted in the bag", sample: "$1,230.00" },
  difference: { label: "How far off the bag is", sample: "short $10.00" },
  note: { label: "Manager's note", sample: "Recounted twice, a ten is missing." },
  vendor_list: { label: "List of vendor checks", sample: "O'Reilly Auto Parts #5335181, $5,483.25\nNAPA #20481, $310.00" },
  vendor_total: { label: "Vendor check total", sample: "$5,793.25" },
};

// The expected deposit is only offered after the bag has been counted, so the count stays blind.
export const EVENT_FIELDS: Record<NotificationEvent, string[]> = {
  verify_needed: ["store", "employee", "date"],
  count_off: ["store", "employee", "date", "short_over", "check_warning"],
  reminder: ["store", "employee", "date"],
  overdue: ["store", "employee", "date"],
  deposit_off: ["store", "employee", "date", "verifier", "expected", "counted", "difference", "note"],
  verified: ["store", "employee", "date", "verifier"],
  vendor_check: ["store", "employee", "date", "vendor_list", "vendor_total"],
  no_close: ["store", "date"],
};

export const DEFAULT_TEMPLATES: Record<NotificationEvent, MessageTemplate> = {
  verify_needed: { title: "TillVerify | {store}: deposit ready to verify", body: "Submitted by {employee}." },
  count_off: { title: "TillVerify | {store}: deposit ready to verify", body: "Submitted by {employee}.\nCount is {short_over}.\n{check_warning}" },
  reminder: { title: "TillVerify | {store}: deposit still needs verifying", body: "The close from {date} by {employee} hasn't been verified yet." },
  overdue: { title: "TillVerify | {store}: deposit NOT verified", body: "The close from {date} by {employee} still wasn't verified by the end of the day." },
  deposit_off: {
    title: "TillVerify | {store}: deposit is OFF",
    body: "Verified by {verifier}. Close submitted by {employee}.\nExpected {expected}, counted {counted} ({difference}).\nNote: {note}",
  },
  verified: { title: "TillVerify | {store}: deposit verified", body: "{verifier} verified the close from {date}. The bag matched." },
  vendor_check: {
    title: "TillVerify | {store}: vendor check added to deposit",
    body: "{vendor_list}\nThis deposit includes {vendor_total} in vendor checks that won't be on the TM end-of-day.\nAdded by {employee}.",
  },
  no_close: { title: "TillVerify | {store}: no close submitted", body: "Nobody has submitted a close for {date}." },
};

const PLACEHOLDER = /\{([a-z_]+)\}/g;

/** Fields written in a template that this kind of message can't fill in. */
export function unknownFields(event: NotificationEvent, template: MessageTemplate): string[] {
  const used = Array.from(`${template.title}\n${template.body}`.matchAll(PLACEHOLDER), (m) => m[1]);
  return Array.from(new Set(used.filter((f) => !EVENT_FIELDS[event].includes(f))));
}

/** Fills in a template. Lines that end up empty are left out. */
export function renderTemplate(event: NotificationEvent, template: MessageTemplate, values: Record<string, string>) {
  // One pass, so text typed by an employee is never treated as a field itself.
  const fill = (text: string) =>
    text.replace(PLACEHOLDER, (whole, field) => (EVENT_FIELDS[event].includes(field) ? values[field] ?? "" : whole));
  return {
    title: fill(template.title).replace(/\s+/g, " ").trim(),
    lines: fill(template.body).split("\n").map((line) => line.trim()).filter(Boolean),
  };
}

export const sampleValues = (): Record<string, string> =>
  Object.fromEntries(Object.entries(FIELD_HELP).map(([key, f]) => [key, f.sample]));
