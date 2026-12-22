// Sends a company's notifications to Teams (a Workflows webhook) and Slack (an incoming webhook).
// Messages go out in the background: a problem sending never blocks or fails an employee's close,
// and nothing here is ever shown to the employee.
import { storage } from "./storage";
import { encryptSecret, decryptSecret } from "./twoFactor";
import type { NotificationDestination, NotificationEvent, ReconciliationWithVendorChecks } from "@shared/schema";

type Kind = "teams" | "slack";

// Only real Teams/Slack webhook addresses are accepted, so this can't be pointed at anything else.
export function webhookProblem(kind: Kind, value: string): string | null {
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
  return host.endsWith(".logic.azure.com") || host.endsWith(".api.powerplatform.com")
    ? null
    : "That doesn't look like a Teams Workflows link. It should be on logic.azure.com or api.powerplatform.com.";
}

export function sealWebhook(value: string): { webhook: string; webhookHint: string } {
  return { webhook: encryptSecret(value), webhookHint: `${new URL(value).hostname} …${value.slice(-4)}` };
}

interface Message {
  title: string;
  lines: string[];
  link?: { label: string; url: string };
}

// Names typed by people are stripped of characters that could turn into links or mentions.
const clean = (value: string) => value.replace(/[\[\]()<>|`*_~]/g, "").replace(/\s+/g, " ").trim().slice(0, 80);
const money = (n: number) => `$${Math.abs(n).toFixed(2)}`;

function slackPayload(m: Message) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const parts = [`*${esc(m.title)}*`, ...m.lines.map(esc)];
  if (m.link) parts.push(`<${m.link.url}|${esc(m.link.label)}>`);
  return { text: parts.join("\n") };
}

function teamsPayload(m: Message) {
  return {
    type: "message",
    attachments: [
      {
        contentType: "application/vnd.microsoft.card.adaptive",
        contentUrl: null,
        content: {
          $schema: "http://adaptivecards.io/schemas/adaptive-card.json",
          type: "AdaptiveCard",
          version: "1.4",
          body: [
            { type: "TextBlock", text: m.title, weight: "Bolder", size: "Medium", wrap: true },
            ...m.lines.map((text) => ({ type: "TextBlock", text, wrap: true })),
          ],
          actions: m.link ? [{ type: "Action.OpenUrl", title: m.link.label, url: m.link.url }] : [],
        },
      },
    ],
  };
}

// The address of this app, for the link in a message. Taken from server settings, never from the
// incoming request, so nobody can slip a different web address into a manager's chat.
function appUrl(): string | null {
  const configured = process.env.PUBLIC_URL || process.env.RENDER_EXTERNAL_URL;
  if (configured) return configured.replace(/\/+$/, "");
  return process.env.NODE_ENV === "production" ? null : `http://localhost:${process.env.PORT || 5000}`;
}

/** Posts one message and records whether it worked. Returns null on success, otherwise what went wrong. */
async function deliver(dest: NotificationDestination, message: Message): Promise<string | null> {
  let problem: string | null = null;
  try {
    const url = decryptSecret(dest.webhook);
    const res = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(dest.kind === "slack" ? slackPayload(message) : teamsPayload(message)),
      redirect: "error",
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) problem = `${dest.kind === "slack" ? "Slack" : "Teams"} answered with error ${res.status}. Check the link.`;
  } catch (error: any) {
    // The error text can contain the secret link, so it is not stored or logged.
    problem = error?.name === "TimeoutError" ? "Timed out while sending." : "Couldn't reach the address. Check the link.";
  }
  await storage.updateNotificationDestination(dest.id, problem ? { lastError: problem } : { lastError: null, lastSentAt: new Date() });
  if (problem) console.error(`Notification ${dest.id} failed: ${problem}`);
  return problem;
}

export async function sendTest(dest: NotificationDestination): Promise<string | null> {
  const company = await storage.getCompany(dest.companyId);
  const base = appUrl();
  return deliver(dest, {
    title: `Test from TillVerify: ${clean(company?.name ?? "")}`,
    lines: ["If you can read this, notifications are set up correctly."],
    link: base && company ? { label: "Open TillVerify", url: `${base}/c/${company.slug}` } : undefined,
  });
}

/** Sends to every destination that asked for at least one of these events for this store. */
async function broadcast(
  rec: ReconciliationWithVendorChecks,
  happened: NotificationEvent[],
  build: (events: NotificationEvent[]) => Pick<Message, "title" | "lines">,
) {
  if (!rec.companyId) return;
  const company = await storage.getCompany(rec.companyId);
  if (!company) return;
  const base = appUrl();
  const link = base ? { label: "Verify this deposit", url: `${base}/c/${company.slug}/review` } : undefined;
  const store = clean(rec.storeName ?? "A store");

  const destinations = await storage.getNotificationDestinations(rec.companyId);
  await Promise.all(
    destinations.map((dest) => {
      if (!dest.enabled) return null;
      if (dest.storeIds.length && !(rec.storeId && dest.storeIds.includes(rec.storeId))) return null;
      const wanted = happened.filter((e) => dest.events.includes(e));
      if (!wanted.length) return null;
      // "No amounts" destinations learn only that something is waiting, not what.
      const content = dest.includeAmounts ? build(wanted) : { title: `${store} has a close that needs review`, lines: [] };
      return deliver(dest, { ...content, link });
    }),
  );
}

/** An employee submitted their end-of-day close. */
export async function notifyCloseSubmitted(reconciliationId: number): Promise<void> {
  const rec = await storage.getReconciliation(reconciliationId);
  if (!rec) return;
  const difference = parseFloat(String(rec.difference ?? 0));

  const happened: NotificationEvent[] = ["verify_needed"];
  if (rec.needsReview) happened.push("count_off");
  if (rec.vendorChecks.length) happened.push("vendor_check");

  const store = clean(rec.storeName ?? "A store");
  await broadcast(rec, happened, (events) => {
    const lines = [`Submitted by ${clean(rec.userName ?? "unknown")}.`];
    // Deliberately no expected or deposit totals: the morning bag count has to stay blind.
    if (events.includes("count_off")) {
      lines.push(
        Math.abs(difference) >= 0.005
          ? `Count is ${difference < 0 ? "SHORT" : "OVER"} by ${money(difference)}.`
          : "The close was flagged for review.",
      );
      if (rec.checkMismatchOverride) lines.push("Check sales didn't match the checks entered (submitted anyway).");
    }
    if (events.includes("vendor_check")) {
      for (const v of rec.vendorChecks.slice(0, 10)) {
        lines.push(`Vendor check: ${clean(v.name)} #${clean(v.checkNumber)}, ${money(parseFloat(String(v.amount)))}`);
      }
      if (rec.vendorChecks.length > 10) lines.push(`…and ${rec.vendorChecks.length - 10} more vendor checks.`);
    }
    return { title: `${store}: deposit ready to verify`, lines };
  });
}

/** A manager counted the deposit bag twice and it still didn't match. */
export async function notifyDepositOff(reconciliationId: number, expected: number, counted: number, verifiedBy: string, note: string) {
  const rec = await storage.getReconciliation(reconciliationId);
  if (!rec) return;
  const store = clean(rec.storeName ?? "A store");
  const difference = counted - expected;
  await broadcast(rec, ["deposit_off"], () => ({
    title: `${store}: deposit is OFF`,
    lines: [
      `Verified by ${clean(verifiedBy)}. Close submitted by ${clean(rec.userName ?? "unknown")}.`,
      `Expected ${money(expected)}, counted ${money(counted)} (${difference < 0 ? "short" : "over"} ${money(difference)}).`,
      `Note: ${clean(note)}`,
    ],
  }));
}

/** Runs a notification in the background; a failure is logged and never reaches the person using the app. */
export function inBackground(work: Promise<unknown>) {
  work.catch((error) => console.error("Notification error:", error?.message));
}
