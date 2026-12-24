// Sends a company's notifications: to Teams and Slack channels and Google Chat spaces (webhook links), and as direct
// messages to people (a Teams "Workflows" flow, or a Slack app's bot token).
// Messages go out in the background: a problem sending never blocks or fails an employee's close,
// and nothing here is ever shown to the employee.
import { storage } from "./storage";
import { encryptSecret, decryptSecret } from "./twoFactor";
import { businessDay, dayLabel } from "./localTime";
import type {
  NotificationDestination, NotificationSettings, ReconciliationWithVendorChecks, Store,
} from "@shared/schema";
import { DEFAULT_TEMPLATES, EVENT_INFO, renderTemplate, type NotificationEvent } from "@shared/notificationTemplates";
import { finalDeposit, reasonLabel, tmSales, versusTm } from "@shared/deposit";
import { companyUrl } from "@shared/domain";

type Service = "teams" | "slack" | "gchat";
const SERVICE_NAME: Record<Service, string> = { teams: "Teams", slack: "Slack", gchat: "Google Chat" };

// Only real Teams/Slack/Google Chat webhook addresses are accepted, so this can't be pointed at anything else.
export function webhookProblem(kind: Service, value: string): string | null {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return "Paste the whole link, starting with https://";
  }
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    return "The link must be a normal https:// link.";
  }
  const host = url.hostname.toLowerCase();
  if (kind === "slack") {
    return host === "hooks.slack.com" ? null : "A Slack webhook link starts with https://hooks.slack.com/";
  }
  if (kind === "gchat") {
    return host === "chat.googleapis.com" && /^\/v1\/spaces\/[^/]+\/messages$/.test(url.pathname) &&
      url.searchParams.has("key") && url.searchParams.has("token")
      ? null
      : "A Google Chat webhook link starts with https://chat.googleapis.com/v1/spaces/ and includes a key and a token.";
  }
  return host.endsWith(".logic.azure.com") || host.endsWith(".api.powerplatform.com")
    ? null
    : "That doesn't look like a Teams Workflows link. It should be on logic.azure.com or api.powerplatform.com.";
}

export function slackTokenProblem(value: string): string | null {
  return /^xoxb-[A-Za-z0-9-]{10,}$/.test(value) ? null : "Paste the Slack app's Bot User OAuth Token. It starts with xoxb-";
}

export function sealWebhook(value: string): { webhook: string; webhookHint: string } {
  return { webhook: encryptSecret(value), webhookHint: `${new URL(value).hostname} …${value.slice(-4)}` };
}

export const sealDmLink = (value: string) => {
  const { webhook, webhookHint } = sealWebhook(value);
  return { dmWebhook: webhook, dmWebhookHint: webhookHint };
};

export const sealSlackToken = (value: string) => ({ slackToken: encryptSecret(value), slackTokenHint: `xoxb …${value.slice(-4)}` });

interface Message {
  title: string;
  lines: string[];
  link?: { label: string; url: string };
}

// Names typed by people are stripped of characters that could turn into links or mentions.
const clean = (value: string, max = 80) => value.replace(/[\[\]()<>|`*_~]/g, "").replace(/\s+/g, " ").trim().slice(0, max);
const money = (n: number) => `$${Math.abs(n).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

function slackText(m: Message): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const parts = [`*${esc(m.title)}*`, ...m.lines.map(esc)];
  if (m.link) parts.push(`<${m.link.url}|${esc(m.link.label)}>`);
  return parts.join("\n");
}

// Google Chat reads <...> as mentions and links, so those characters are dropped from the wording.
function googleChatText(m: Message): string {
  const plain = (s: string) => s.replace(/[<>]/g, "");
  const parts = [`*${plain(m.title)}*`, ...m.lines.map(plain)];
  if (m.link) parts.push(`<${m.link.url}|${plain(m.link.label)}>`);
  return parts.join("\n");
}

const channelPayload = (service: Service, m: Message) =>
  service === "slack" ? { text: slackText(m) } : service === "gchat" ? { text: googleChatText(m) } : teamsChannelPayload(m);

function teamsCard(m: Message) {
  return {
    $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
    type: "AdaptiveCard",
    version: "1.4",
    body: [
      { type: "TextBlock", text: m.title, weight: "Bolder", size: "Medium", wrap: true },
      ...m.lines.map((text) => ({ type: "TextBlock", text, wrap: true })),
    ],
    actions: m.link ? [{ type: "Action.OpenUrl", title: m.link.label, url: m.link.url }] : [],
  };
}

const teamsChannelPayload = (m: Message) => ({
  type: "message",
  attachments: [{ contentType: "application/vnd.microsoft.card.adaptive", contentUrl: null, content: teamsCard(m) }],
});

// The address of this app, for the link in a message. Taken from server settings, never from the
// incoming request, so nobody can slip a different web address into a manager's chat.
function appUrl(): string | null {
  const configured = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
  if (configured) return configured.replace(/\/+$/, "");
  return process.env.NODE_ENV === "production" ? null : `http://localhost:${process.env.PORT || 5000}`;
}

function request(url: string, body: string, contentType: string, token?: string) {
  return fetch(url, {
    method: "POST",
    headers: { "Content-Type": contentType, ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body,
    redirect: "error",
    signal: AbortSignal.timeout(10_000),
  });
}

// The error text can contain the secret link, so it is never stored or logged.
const unreachable = (error: any) =>
  error?.name === "TimeoutError" ? "Timed out while sending." : "Couldn't reach the address. Check the link.";

async function postWebhook(service: Service, url: string, payload: unknown): Promise<string | null> {
  try {
    const res = await request(url, JSON.stringify(payload), "application/json");
    return res.ok ? null : `${SERVICE_NAME[service]} answered with error ${res.status}. Check the link.`;
  } catch (error: any) {
    return unreachable(error);
  }
}

function slackError(code: string, email: string): string {
  if (code === "users_not_found") return `No Slack user was found for ${email}.`;
  if (["invalid_auth", "not_authed", "token_revoked", "account_inactive"].includes(code)) {
    return "Slack didn't accept the token. Paste a current one.";
  }
  if (code === "missing_scope") return "The Slack app is missing a permission. It needs chat:write, users:read and users:read.email.";
  return `Slack answered: ${code}`;
}

async function slackDirect(token: string, email: string, m: Message): Promise<string | null> {
  try {
    const found = await (await request(
      "https://slack.com/api/users.lookupByEmail",
      new URLSearchParams({ email }).toString(),
      "application/x-www-form-urlencoded",
      token,
    )).json();
    if (!found.ok) return slackError(found.error, email);
    // Posting to a person's user ID opens the direct message with them.
    const sent = await (await request(
      "https://slack.com/api/chat.postMessage",
      JSON.stringify({ channel: found.user.id, text: slackText(m) }),
      "application/json; charset=utf-8",
      token,
    )).json();
    return sent.ok ? null : slackError(sent.error, email);
  } catch (error: any) {
    return unreachable(error);
  }
}

/** A direct message to one person. Returns null on success, otherwise what went wrong. */
async function sendDirect(settings: NotificationSettings, email: string, m: Message): Promise<string | null> {
  if (settings.dmService === "slack") {
    if (!settings.slackToken) return "No Slack token is set up for direct messages yet.";
    return slackDirect(decryptSecret(settings.slackToken), email, m);
  }
  if (!settings.dmWebhook) return "No Teams direct-message link is set up yet.";
  // The flow reads who to message and what to show from these two fields.
  return postWebhook("teams", decryptSecret(settings.dmWebhook), { recipient: email, card: teamsCard(m) });
}

const outcome = (problem: string | null) => (problem ? { lastError: problem } : { lastError: null, lastSentAt: new Date() });

async function sendChannel(dest: NotificationDestination, m: Message): Promise<string | null> {
  const service: Service = dest.kind === "slack" || dest.kind === "gchat" ? dest.kind : "teams";
  const problem = dest.webhook
    ? await postWebhook(service, decryptSecret(dest.webhook), channelPayload(service, m))
    : "No webhook link is set up.";
  await storage.updateNotificationDestination(dest.id, outcome(problem));
  if (problem) console.error(`Notification ${dest.id} failed: ${problem}`);
  return problem;
}

async function recordDirect(companyId: number, problem: string | null) {
  await storage.updateNotificationSettings(
    companyId,
    problem ? { dmLastError: problem } : { dmLastError: null, dmLastSentAt: new Date() },
  );
  if (problem) console.error(`Direct message for company ${companyId} failed: ${problem}`);
}

async function testMessage(companyId: number): Promise<Message> {
  const company = await storage.getCompany(companyId);
  const base = appUrl();
  return {
    title: `Test from TillVerify: ${clean(company?.name ?? "")}`,
    lines: ["If you can read this, notifications are set up correctly."],
    link: base && company ? { label: "Open TillVerify", url: companyUrl(base, company.slug) } : undefined,
  };
}

export async function sendTest(dest: NotificationDestination): Promise<string | null> {
  const message = await testMessage(dest.companyId);
  if (dest.kind !== "person") return sendChannel(dest, message);
  const problem = await sendDirect(await storage.getNotificationSettings(dest.companyId), dest.email ?? "", message);
  await storage.updateNotificationDestination(dest.id, outcome(problem));
  return problem;
}

export async function sendTestDirect(companyId: number, email: string): Promise<string | null> {
  const problem = await sendDirect(await storage.getNotificationSettings(companyId), email, await testMessage(companyId));
  await recordDirect(companyId, problem);
  return problem;
}

interface Subject {
  companyId: number;
  storeId: number | null;
  storeName: string | null;
  day: (timeZone: string) => number;
}

/** Which message a recipient gets for this, or nothing if they aren't ticked for it. */
type Choose = (ticked: string[]) => NotificationEvent | undefined;

const only = (event: NotificationEvent): Choose => (ticked) => (ticked.includes(event) ? event : undefined);

/** Sends each recipient ticked for this one message: the store's managers, people, then channels. */
async function broadcast(subject: Subject, choose: Choose, values: Record<string, string> = {}, updated = false) {
  const company = await storage.getCompany(subject.companyId);
  if (!company) return;
  const settings = await storage.getNotificationSettings(company.id);
  const base = appUrl();
  const all = {
    store: clean(subject.storeName ?? "A store"),
    date: dayLabel(subject.day(settings.timeZone)),
    ...values,
  };
  const compose = (event: NotificationEvent): Message => {
    const label = EVENT_INFO[event].button;
    const message = renderTemplate(event, settings.templates[event] ?? DEFAULT_TEMPLATES[event], all);
    // Added here so that custom wording can't lose it
    if (updated) message.lines.unshift("UPDATED: this replaces the earlier message.");
    return {
      ...message,
      link: base && label ? { label, url: companyUrl(base, company.slug, event.startsWith("safe_") ? "safe" : "review") } : undefined,
    };
  };

  // Keyed by address and message, so someone who is both a manager and a named person hears it once.
  const direct = new Map<string, { email: string; event: NotificationEvent; people: number[] }>();
  const addDirect = (email: string, event: NotificationEvent, personId?: number) => {
    const key = `${email.toLowerCase()}|${event}`;
    const entry = direct.get(key) ?? { email, event, people: [] };
    if (personId) entry.people.push(personId);
    direct.set(key, entry);
  };

  const managerEvent = choose(settings.managerEvents);
  if (managerEvent && subject.storeId) {
    for (const manager of await storage.getStoreManagers(subject.storeId)) {
      if (manager.email) addDirect(manager.email, managerEvent);
    }
  }

  const channels: Promise<unknown>[] = [];
  for (const dest of await storage.getNotificationDestinations(company.id)) {
    if (!dest.enabled) continue;
    if (dest.storeIds.length && !(subject.storeId && dest.storeIds.includes(subject.storeId))) continue;
    const event = choose(dest.events);
    if (!event) continue;
    if (dest.kind !== "person") channels.push(sendChannel(dest, compose(event)));
    else if (dest.email) addDirect(dest.email, event, dest.id);
  }

  const problems = await Promise.all(
    Array.from(direct.values(), async ({ email, event, people }) => {
      const problem = await sendDirect(settings, email, compose(event));
      for (const id of people) await storage.updateNotificationDestination(id, outcome(problem));
      return problem;
    }),
  );
  if (problems.length) await recordDirect(company.id, problems.find((p) => p !== null) ?? null);
  await Promise.all(channels);
}

const aboutDeposit = (rec: ReconciliationWithVendorChecks): Subject => ({
  companyId: rec.companyId!,
  storeId: rec.storeId,
  storeName: rec.storeName,
  day: (zone) => businessDay(rec.submittedAt ?? rec.createdAt, zone),
});

const employeeOf = (rec: ReconciliationWithVendorChecks) => clean(rec.userName ?? "unknown");

async function loadDeposit(id: number) {
  const rec = await storage.getReconciliation(id);
  return rec?.companyId ? rec : undefined;
}

/** An employee submitted their end-of-day close. */
export async function notifyCloseSubmitted(reconciliationId: number): Promise<void> {
  const rec = await loadDeposit(reconciliationId);
  if (!rec) return;
  const difference = parseFloat(String(rec.difference ?? 0));

  // One message per close: "count is off" takes the place of "ready to verify" when it applies.
  // Neither is offered the expected or deposit totals: the morning bag count has to stay blind.
  await broadcast(
    aboutDeposit(rec),
    (ticked) => {
      if (rec.needsReview && ticked.includes("count_off")) return "count_off";
      return ticked.includes("verify_needed") ? "verify_needed" : undefined;
    },
    {
      employee: employeeOf(rec),
      short_over:
        Math.abs(difference) >= 0.005
          ? `${difference < 0 ? "SHORT" : "OVER"} by ${money(difference)}`
          : "matching, but flagged for review",
      check_warning: rec.checkMismatchOverride ? "Check sales didn't match the checks entered (submitted anyway)." : "",
    },
  );

  // Vendor checks are normally reported once the deposit is approved, so the amounts are final.
  // A store that doesn't require a manager's count has no approval to wait for.
  const store = rec.storeId ? await storage.getStore(rec.storeId) : undefined;
  if (store && !store.requireManagerApproval) await sendVendorChecks(rec);
}

/** "SHORT $10.00" against TM, or nothing when it matches. */
function againstTm(rec: ReconciliationWithVendorChecks) {
  const off = versusTm(rec);
  return Math.abs(off) < 0.005 ? "" : `Short or over vs TM: ${off < 0 ? "SHORT" : "OVER"} ${money(off)}`;
}

/** A heads-up (for a bookkeeper, say) that the deposit holds money the shop system doesn't know about. */
async function sendVendorChecks(rec: ReconciliationWithVendorChecks, updated = false) {
  if (!rec.vendorChecks.length) return;
  const list = rec.vendorChecks
    .slice(0, 10)
    .map((v) => `${clean(v.name)} #${clean(v.checkNumber)}: ${money(parseFloat(String(v.amount)))}`);
  if (rec.vendorChecks.length > 10) list.push(`…and ${rec.vendorChecks.length - 10} more.`);
  const cashOut = parseFloat(String(rec.cashOut)) || 0;
  await broadcast(
    aboutDeposit(rec),
    only("vendor_check"),
    {
      employee: employeeOf(rec),
      tm_cash: money(parseFloat(String(rec.cashSales))),
      tm_checks: money(parseFloat(String(rec.checkSales))),
      cash_out_line: cashOut ? `Cash paid out: -${money(cashOut)}` : "",
      tm_subtotal: money(tmSales(rec)),
      vendor_list: list.join("\n"),
      vendor_total: money(rec.vendorCheckTotal),
      difference_line: againstTm(rec),
      total_deposit: money(finalDeposit(rec)),
    },
    updated,
  );
}

/**
 * A deposit was signed off: by a count that matched, by approval, or by a later correction.
 * previousTotal is what was reported before this, for stores that heard about vendor checks at close.
 */
export async function notifyApproved(
  reconciliationId: number,
  { correction = false, previousTotal }: { correction?: boolean; previousTotal?: number } = {},
): Promise<void> {
  const rec = await loadDeposit(reconciliationId);
  if (!rec) return;
  const reason = reasonLabel(rec.approvalReason);
  await broadcast(
    aboutDeposit(rec),
    only("verified"),
    {
      employee: employeeOf(rec),
      verifier: clean(rec.approvedByName ?? rec.verifiedByName ?? "A manager"),
      approved_amount: money(finalDeposit(rec)),
      difference_line: againstTm(rec),
      reason_line: reason ? `Reason: ${reason}${rec.approvalNote ? ` (${clean(rec.approvalNote, 300)})` : ""}` : "",
    },
    correction,
  );

  const store = rec.storeId ? await storage.getStore(rec.storeId) : undefined;
  if (store && !store.requireManagerApproval) {
    // Already sent at close; only send again if the amount has changed
    if (correction || (previousTotal !== undefined && previousTotal !== finalDeposit(rec))) await sendVendorChecks(rec, true);
    return;
  }
  await sendVendorChecks(rec, correction);
}

/** A manager counted the deposit bag twice and it still didn't match. */
export async function notifyDepositOff(reconciliationId: number, expected: number, counted: number, verifiedBy: string, note: string) {
  const rec = await loadDeposit(reconciliationId);
  if (!rec) return;
  const difference = counted - expected;
  await broadcast(aboutDeposit(rec), only("deposit_off"), {
    employee: employeeOf(rec),
    verifier: clean(verifiedBy),
    expected: money(expected),
    counted: money(counted),
    difference: `${difference < 0 ? "short" : "over"} ${money(difference)}`,
    note: clean(note, 300),
  });
}

/**
 * A void was asked for, or done. The wording and recipients are fixed on purpose: nobody can
 * edit or untick them. Asked for: the Owner and Company Admins. Done: the Owner and the bookkeeper.
 */
export async function notifyVoid(reconciliationId: number): Promise<void> {
  const rec = await loadDeposit(reconciliationId);
  if (!rec || rec.voidStatus === "none") return;
  const company = await storage.getCompany(rec.companyId!);
  if (!company) return;
  const settings = await storage.getNotificationSettings(company.id);
  const owner = await storage.getCompanyOwner(company.id);
  const done = rec.voidStatus === "voided";

  const asked = [...rec.voidLog].reverse().find((e) => e.action === "requested" || (e.action === "voided" && e.reason));
  const last = rec.voidLog[rec.voidLog.length - 1];
  const date = dayLabel(businessDay(rec.submittedAt ?? rec.createdAt, settings.timeZone));
  const base = appUrl();
  const message: Message = {
    title: `TillVerify | ${clean(rec.storeName ?? "A store")}: ${done ? "deposit VOIDED" : "void requested"}`,
    lines: [
      done
        ? `The close from ${date} by ${employeeOf(rec)} was voided.`
        : `${clean(asked?.byName ?? "Someone")} asked to void the close from ${date} by ${employeeOf(rec)}.`,
      `Deposit: ${money(finalDeposit(rec))}`,
      ...(rec.vendorChecks.length ? [`Includes vendor checks: ${money(rec.vendorCheckTotal)}`] : []),
      `Reason: ${clean(asked?.reason ?? "not given", 300)}`,
      !done
        ? "A Company Admin or the Owner needs to approve or decline it."
        : last.reason
          ? `Voided by ${clean(last.byName)}.`
          : `Requested by ${clean(asked?.byName ?? "someone")}, approved by ${clean(last.byName)}.`,
    ],
    link: base ? { label: "Open TillVerify", url: companyUrl(base, company.slug, "review") } : undefined,
  };

  const people = new Map<string, string>(); // lower case -> as typed, so nobody is told twice
  const add = (email: string | null | undefined) => email && people.set(email.toLowerCase(), email);
  if (owner?.active) add(owner.email);
  const channels: Promise<unknown>[] = [];
  const bookkeepers: number[] = [];
  if (done) {
    // Paused or limited to other stores doesn't matter here.
    for (const dest of await storage.getNotificationDestinations(company.id)) {
      if (!dest.isBookkeeper) continue;
      if (dest.kind !== "person") channels.push(sendChannel(dest, message));
      else { add(dest.email); bookkeepers.push(dest.id); }
    }
  } else {
    (await storage.getVoidApproverEmails(company.id)).forEach(add);
  }

  const problems = await Promise.all(Array.from(people.values(), (email) => sendDirect(settings, email, message)));
  if (problems.length) await recordDirect(company.id, problems.find((p) => p !== null) ?? null);
  await Promise.all(channels);
}

/** A deposit is still waiting at one of the follow-up times. */
export async function notifyFollowUp(event: "reminder" | "overdue", rec: ReconciliationWithVendorChecks): Promise<void> {
  await broadcast(aboutDeposit(rec), only(event), { employee: employeeOf(rec) });
}

/** A store was open and nobody submitted a close. */
export async function notifyNoClose(store: Store, day: number): Promise<void> {
  if (!store.companyId) return;
  await broadcast({ companyId: store.companyId, storeId: store.id, storeName: store.name, day: () => day }, only("no_close"));
}

/** A store's safe is due to be counted, or is overdue. `day` is the counting day. */
export async function notifySafeCount(event: "safe_due" | "safe_overdue", store: Store, day: number): Promise<void> {
  if (!store.companyId) return;
  await broadcast({ companyId: store.companyId, storeId: store.id, storeName: store.name, day: () => day }, only(event));
}

/** Runs a notification in the background; a failure is logged and never reaches the person using the app. */
export function inBackground(work: Promise<unknown>) {
  work.catch((error) => console.error("Notification error:", error?.message));
}
