// Timed messages: reminders for unverified deposits and uncounted safes, and stores that never submitted a close.
// The app checks every few minutes; what has already gone out is remembered in the database.
import { storage } from "./storage";
import { notifyFollowUp, notifyNoClose, notifySafeCount } from "./notifications";
import { businessDay, countWindow, dateKey, localTime, minutesOfDay, nextOpenDay, openCheck, weekday } from "./localTime";
import { DEFAULT_SAFE } from "@shared/safe";

// A message missed while the app was restarting still goes out; anything older is left alone,
// so switching this on never floods people with old deposits.
const CATCH_UP_MINUTES = 12 * 60;
const DAY_MINUTES = 24 * 60;

async function followUpCompany(companyId: number, now: Date) {
  const settings = await storage.getNotificationSettings(companyId);
  const destinations = await storage.getNotificationDestinations(companyId);
  const wanted = (event: string) =>
    settings.managerEvents.includes(event) || destinations.some((d) => d.enabled && d.events.includes(event));
  if (!["reminder", "overdue", "no_close", "safe_due", "safe_overdue"].some(wanted)) return;

  const zone = settings.timeZone;
  const local = localTime(now, zone);
  // Nothing at all goes out on a day the company is closed.
  const closed = settings.closedDays;
  if (closed.some((c) => c.date === dateKey(local.day))) return;
  const nowAt = local.day * DAY_MINUTES + local.minutes;
  const isDue = (day: number, clock: string) => {
    const late = nowAt - (day * DAY_MINUTES + minutesOfDay(clock));
    return late >= 0 && late < CATCH_UP_MINUTES;
  };
  // A paused store gets nothing.
  const stores = (await storage.getStores({ companyId })).filter((s) => !s.pausedAt);

  if (wanted("reminder") || wanted("overdue")) {
    const pending = await storage.getReconciliations({ companyId, pendingReview: true, limit: 1000 });
    for (const rec of pending) {
      // Nothing to chase once it's counted, or while a void is being decided.
      if (rec.voidStatus !== "none" || !["pending", "awaiting_approval"].includes(rec.verificationStatus)) continue;
      const store = stores.find((s) => s.id === rec.storeId);
      if (!store?.requireManagerApproval) continue;
      const due = nextOpenDay(businessDay(rec.submittedAt ?? rec.createdAt, zone), openCheck(store.openDays, closed));
      if (due === null) continue;
      for (const [event, clock] of [["reminder", settings.reminderTime], ["overdue", settings.overdueTime]] as const) {
        if (wanted(event) && isDue(due, clock) && (await storage.claimNotification(`${event}:${rec.id}`))) {
          await notifyFollowUp(event, rec);
        }
      }
    }
  }

  if (wanted("safe_due") || wanted("safe_overdue")) {
    for (const store of stores) {
      const { countDay } = store.safeSettings ?? DEFAULT_SAFE;
      // This week's counting day: today, or the last one before it.
      const day = local.day - ((weekday(local.day) - countDay + 7) % 7);
      const isOpen = openCheck(store.openDays, closed);
      const { due, since } = countWindow(day, isOpen);
      if (due === null) continue;
      // A store added after that day's reminder has nothing to answer for yet.
      if (store.createdAt) {
        const added = localTime(store.createdAt, zone);
        if (added.day * DAY_MINUTES + added.minutes >= due * DAY_MINUTES + minutesOfDay(settings.reminderTime)) continue;
      }
      const first = nextOpenDay(due, isOpen);
      const late = first === null ? null : nextOpenDay(first, isOpen);
      for (const [event, on, clock] of [["safe_due", due, settings.reminderTime], ["safe_overdue", late, settings.overdueTime]] as const) {
        if (on === null || !wanted(event) || !isDue(on, clock)) continue;
        const [last] = await storage.getSafeCounts(store.id, 1);
        if (last && businessDay(last.createdAt, zone) >= since) continue;
        if (await storage.claimNotification(`${event}:${store.id}:${day}`)) await notifySafeCount(event, store, due);
      }
    }
  }

  if (!wanted("no_close")) return;
  for (const store of stores) {
    // Yesterday too, for a check that runs after midnight.
    for (const day of [local.day - 1, local.day]) {
      if (!openCheck(store.openDays, closed)(day) || !isDue(day, settings.closeByTime)) continue;
      // A store added after that day's deadline has nothing to answer for yet.
      if (store.createdAt) {
        const added = localTime(store.createdAt, zone);
        if (added.day * DAY_MINUTES + added.minutes >= day * DAY_MINUTES + minutesOfDay(settings.closeByTime)) continue;
      }
      const closes = await storage.getReconciliations({ storeIds: [store.id], limit: 100 });
      if (closes.some((r) => r.isSubmitted && businessDay(r.submittedAt ?? r.createdAt, zone) === day)) continue;
      if (await storage.claimNotification(`no_close:${store.id}:${day}`)) await notifyNoClose(store, day);
    }
  }
}

export async function sendDueFollowUps(now = new Date()) {
  for (const company of await storage.getCompanies()) {
    if (company.pausedAt) continue;
    try {
      await followUpCompany(company.id, now);
    } catch (error: any) {
      console.error(`Follow-up messages failed for company ${company.id}:`, error?.message);
    }
  }
}

export function startFollowUps() {
  let running = false;
  const run = async () => {
    if (running) return;
    running = true;
    try {
      await sendDueFollowUps();
    } catch (error: any) {
      console.error("Follow-up check failed:", error?.message);
    } finally {
      running = false;
    }
  };
  setTimeout(run, 30_000).unref();
  setInterval(run, 5 * 60_000).unref();
}
