// Walks a company through its setup, one question screen at a time. Every answer is saved
// straight into the same settings the Manage tabs use, so there is nothing extra to apply.
import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth, type Role } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Check, Plus, Printer, Send } from "lucide-react";
import { MAY_USE_PASSWORD, credentialProblem, isOwnerLevel, manageableRoles, seesWholeCompany } from "@shared/roles";
import { SETUP_STEPS, type SetupStep } from "@shared/setup";
import { EVENT_INFO, NOTIFICATION_EVENTS, type NotificationEvent } from "@shared/notificationTemplates";
import { printStaffHandout } from "@/lib/staffHandout";
import { type Company, type EmployeeRow, type StoreRow, ROLE_LABELS, cleanError, loginLink, money, withCompany } from "./shared";
import { DAYS, safeKey, type SafeStore } from "./SafeTab";
import { SafeSetupDialog } from "./SafeDialogs";
import ClosedDays from "./ClosedDays";
import ConnectHelp, { GoogleChatHelp } from "./ConnectHelp";
import LoginLinkButtons from "./LoginLinkButtons";

export interface SetupProgress {
  done: SetupStep[];
}
export const setupKey = (companyId: number | null) => withCompany("/api/setup", companyId);

type Screen = SetupStep | "finish";
const SCREENS: Screen[] = [...SETUP_STEPS, "finish"];
const TITLES: Record<Screen, string> = {
  stores: "Stores",
  safe: "Safe",
  people: "People",
  holidays: "Holidays",
  messages: "Messages",
  finish: "Finish",
};
const SHORT_DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

const toggle = <T,>(list: T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));

function useFail() {
  const { toast } = useToast();
  return (title: string) => (error: Error) => toast({ title, description: cleanError(error), variant: "destructive" });
}

// Anything saved here can change which steps count as done.
const refreshProgress = (companyId: number | null) => queryClient.invalidateQueries({ queryKey: [setupKey(companyId)] });

function Question({ label, hint, htmlFor, children }: { label: string; hint?: string; htmlFor?: string; children: React.ReactNode }) {
  return (
    <div className="space-y-2">
      <Label htmlFor={htmlFor} className="text-base">{label}</Label>
      {hint && <p className="text-sm text-muted-foreground">{hint}</p>}
      {children}
    </div>
  );
}

// ---------------- 1. Stores ----------------

interface StoreForm {
  name: string;
  startingCash: string;
  tolerance: string;
  openDays: number[];
  requireManagerApproval: boolean;
}
const NEW_STORE: StoreForm = { name: "", startingCash: "200", tolerance: "5", openDays: [1, 2, 3, 4, 5], requireManagerApproval: true };
const isAmount = (text: string) => /^\d+(\.\d{1,2})?$/.test(text);

function StoreQuestions({ store, companyId, onSaved }: { store: StoreRow | null; companyId: number | null; onSaved: () => void }) {
  const { toast } = useToast();
  const fail = useFail();
  const [form, setForm] = useState<StoreForm>(() => store ? {
    name: store.name, startingCash: String(Number(store.startingCash)), tolerance: String(Number(store.tolerance)),
    openDays: store.openDays, requireManagerApproval: store.requireManagerApproval,
  } : NEW_STORE);
  const id = store?.id ?? "new";

  const save = useMutation({
    mutationFn: async () => {
      const body = { ...form, name: form.name.trim(), googleSheetId: store?.googleSheetId ?? null };
      if (store) return apiRequest("PUT", `/api/stores/${store.id}`, body);
      return apiRequest("POST", "/api/stores", { ...body, companyId });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [withCompany("/api/stores", companyId)] });
      queryClient.invalidateQueries({ queryKey: [safeKey(companyId)] });
      queryClient.invalidateQueries({ queryKey: ["/api/my-stores"] });
      toast({ title: `${form.name.trim()} saved` });
      onSaved();
    },
    onError: fail("Couldn't save the store"),
  });
  const ready = !!form.name.trim() && isAmount(form.startingCash) && isAmount(form.tolerance);

  return (
    <form className="border rounded-md p-4 space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready && !save.isPending) save.mutate(); }}
      data-testid={`setup-store-${id}`}>
      <Question label="What do you call this store?" htmlFor={`name-${id}`}>
        <Input id={`name-${id}`} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid={`setup-store-name-${id}`} />
      </Question>
      <Question label="How much cash stays in the drawer overnight?" htmlFor={`cash-${id}`}>
        <Input id={`cash-${id}`} inputMode="decimal" className="max-w-[160px]" value={form.startingCash}
          onChange={(e) => setForm({ ...form, startingCash: e.target.value })} data-testid={`setup-store-cash-${id}`} />
      </Question>
      <Question label="How far off can a count be before a manager is told?" hint="In dollars. Employees are never told." htmlFor={`tol-${id}`}>
        <Input id={`tol-${id}`} inputMode="decimal" className="max-w-[160px]" value={form.tolerance}
          onChange={(e) => setForm({ ...form, tolerance: e.target.value })} />
      </Question>
      <Question label="Which days are you open?">
        <div className="flex flex-wrap gap-3">
          {SHORT_DAYS.map((day, i) => (
            <label key={day} className="flex items-center gap-1 cursor-pointer">
              <Checkbox checked={form.openDays.includes(i)}
                onCheckedChange={(v) => setForm({ ...form, openDays: toggle(form.openDays, i, v === true).sort() })} />
              <span className="text-sm">{day}</span>
            </label>
          ))}
        </div>
      </Question>
      <label className="flex items-center gap-3 cursor-pointer">
        <Checkbox checked={form.requireManagerApproval} onCheckedChange={(v) => setForm({ ...form, requireManagerApproval: v === true })} />
        <span className="text-sm">A manager counts each deposit again to check it (recommended)</span>
      </label>
      <Button type="submit" disabled={!ready || save.isPending} data-testid={`setup-save-store-${id}`}>
        {store ? "Save this store" : "Add this store"}
      </Button>
    </form>
  );
}

function StoresStep({ companyId, stores }: { companyId: number | null; stores: StoreRow[] }) {
  const { user } = useAuth();
  // Stores are what a company pays for, so only the platform owner adds them.
  const canAdd = user?.role === "admin";
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-4">
      {stores.length === 0 && !canAdd && (
        <p className="text-sm" data-testid="setup-no-stores">
          You don't have any stores yet. Contact TillVerify to have them added to your plan, then come back here.
        </p>
      )}
      {stores.filter((s) => !s.pausedAt).map((s) => (
        <StoreQuestions key={s.id} store={s} companyId={companyId} onSaved={() => refreshProgress(companyId)} />
      ))}
      {canAdd && (adding || stores.length === 0 ? (
        <StoreQuestions key={`new-${stores.length}`} store={null} companyId={companyId}
          onSaved={() => { setAdding(false); refreshProgress(companyId); }} />
      ) : (
        <Button variant="outline" onClick={() => setAdding(true)} data-testid="setup-add-store">
          <Plus className="h-4 w-4 mr-2" />
          Add another store
        </Button>
      ))}
    </div>
  );
}

// ---------------- 2. Safe ----------------

function SafeStep({ companyId }: { companyId: number | null }) {
  const [editing, setEditing] = useState<SafeStore | null>(null);
  const { data: safes = [] } = useQuery<SafeStore[]>({ queryKey: [safeKey(companyId)] });
  return (
    <div className="space-y-3">
      <p className="text-sm text-muted-foreground">
        If a store keeps a change fund in a safe, check the amount and the day it gets counted. If it's right, just carry on.
      </p>
      {safes.length === 0 && <p className="text-sm">Add a store first.</p>}
      {safes.map((s) => (
        <div key={s.storeId} className="border rounded-md p-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="font-medium">{s.name}</p>
            <p className="text-sm text-muted-foreground">Keeps {money(s.settings.amount)}, counted every {DAYS[s.settings.countDay]}.</p>
          </div>
          <Button variant="outline" onClick={() => setEditing(s)} data-testid={`setup-safe-${s.storeId}`}>Change</Button>
        </div>
      ))}
      {editing && (
        <SafeSetupDialog store={editing} onClose={() => {
          setEditing(null);
          queryClient.invalidateQueries({ queryKey: [safeKey(companyId)] });
          refreshProgress(companyId);
        }} />
      )}
    </div>
  );
}

// ---------------- 3. People ----------------

const NEW_PERSON = { name: "", loginId: "", email: "", role: "employee" as Role, storeIds: [] as number[], pin: "" };

function PeopleStep({ companyId, stores }: { companyId: number | null; stores: StoreRow[] }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const fail = useFail();
  const key = withCompany("/api/employees", companyId);
  const { data: people = [] } = useQuery<EmployeeRow[]>({ queryKey: [key] });
  const [form, setForm] = useState(NEW_PERSON);
  // A company has one Owner, added with the company, so the guide offers the other roles.
  const roles = manageableRoles(user?.role ?? "").filter((r) => r !== "owner");
  const whole = seesWholeCompany(form.role);
  const storeIds = stores.length === 1 ? [stores[0].id] : form.storeIds;
  const passwordAllowed = MAY_USE_PASSWORD.includes(form.role);

  const add = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/employees", {
      name: form.name.trim(), loginId: form.loginId, role: form.role, storeIds: whole ? [] : storeIds, pin: form.pin,
      ...(form.role !== "employee" ? { email: form.email.trim() } : {}),
      ...(companyId ? { companyId } : {}),
    }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [key] });
      refreshProgress(companyId);
      toast({ title: `${form.name.trim()} added`, description: "Give them their ID and temporary PIN." });
      setForm({ ...NEW_PERSON, role: form.role, storeIds: form.storeIds });
    },
    onError: fail("Couldn't add them"),
  });
  const ready = !!form.name.trim() && !!form.loginId && credentialProblem(form.role, form.pin) === null && (whole || storeIds.length > 0);

  return (
    <div className="space-y-4">
      {people.length > 0 && (
        <ul className="border rounded-md divide-y text-sm" data-testid="setup-people">
          {people.filter((p) => p.active && p.role !== "admin").map((p) => (
            <li key={p.id} className="p-2 flex flex-wrap justify-between gap-2">
              <span><span className="font-mono">{p.loginId}</span> {p.name}</span>
              <span className="text-muted-foreground">
                {ROLE_LABELS[p.role]}{p.stores.length > 0 && `, ${p.stores.map((s) => s.name).join(", ")}`}
              </span>
            </li>
          ))}
        </ul>
      )}
      {stores.length === 0 ? (
        <p className="text-sm">Add a store first, so there's somewhere to put people.</p>
      ) : (
        <form className="border rounded-md p-4 space-y-4" onSubmit={(e) => { e.preventDefault(); if (ready && !add.isPending) add.mutate(); }}>
          <p className="font-medium">Add a person</p>
          <Question label="What is their name?" htmlFor="person-name">
            <Input id="person-name" autoComplete="off" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="setup-person-name" />
          </Question>
          <Question label="What do they do?" hint="Employees count the drawer. Managers also check deposits. Company admins manage every store.">
            <Select value={form.role} onValueChange={(v) => setForm({ ...form, role: v as Role, pin: "" })}>
              <SelectTrigger className="max-w-[240px]" data-testid="setup-person-role"><SelectValue /></SelectTrigger>
              <SelectContent>
                {roles.map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
              </SelectContent>
            </Select>
          </Question>
          {!whole && stores.length > 1 && (
            <Question label="Which stores do they work at?">
              <div className="flex flex-wrap gap-3">
                {stores.map((s) => (
                  <label key={s.id} className="flex items-center gap-1 cursor-pointer">
                    <Checkbox checked={form.storeIds.includes(s.id)}
                      onCheckedChange={(v) => setForm({ ...form, storeIds: toggle(form.storeIds, s.id, v === true) })}
                      data-testid={`setup-person-store-${s.id}`} />
                    <span className="text-sm">{s.name}</span>
                  </label>
                ))}
              </div>
            </Question>
          )}
          <div className="grid gap-4 sm:grid-cols-2">
            <Question label="Employee ID" hint="Any number you like, up to 8 digits." htmlFor="person-id">
              <Input id="person-id" inputMode="numeric" maxLength={8} autoComplete="off" value={form.loginId}
                onChange={(e) => setForm({ ...form, loginId: e.target.value.replace(/\D/g, "") })} data-testid="setup-person-id" />
            </Question>
            <Question label={passwordAllowed ? "Temporary PIN or password" : "Temporary PIN"}
              hint="4 or 5 digits. They choose their own at first sign-in." htmlFor="person-pin">
              <Input id="person-pin" autoComplete="off" inputMode={passwordAllowed ? "text" : "numeric"} maxLength={passwordAllowed ? 72 : 5}
                value={form.pin} onChange={(e) => setForm({ ...form, pin: passwordAllowed ? e.target.value : e.target.value.replace(/\D/g, "") })}
                data-testid="setup-person-pin" />
            </Question>
          </div>
          {form.role !== "employee" && (
            <Question label="Their work email" hint="Used to send them Teams or Slack messages." htmlFor="person-email">
              <Input id="person-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} data-testid="setup-person-email" />
            </Question>
          )}
          <Button type="submit" disabled={!ready || add.isPending} data-testid="setup-add-person">Add person</Button>
        </form>
      )}
      <p className="text-sm text-muted-foreground">To change or remove someone, use the Employees tab.</p>
    </div>
  );
}

// ---------------- 4 and 5. Holidays and messages ----------------

interface Notifications {
  settings: {
    dmService: "teams" | "slack";
    dmWebhookHint: string | null;
    slackTokenHint: string | null;
    managerEvents: string[];
    closedDays: { date: string; name: string }[];
  };
  storesWithoutManagerEmail: string[];
  recipients: { id: number; kind: string; name: string; storeIds: number[]; webhookHint: string | null }[];
}

function useNotifications(companyId: number | null) {
  const fail = useFail();
  const key = withCompany("/api/notifications", companyId);
  const { data } = useQuery<Notifications>({ queryKey: [key] });
  const save = useMutation({
    mutationFn: async (patch: Record<string, unknown>) =>
      apiRequest("PUT", "/api/notifications/settings", companyId ? { ...patch, companyId } : patch),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [key] });
      refreshProgress(companyId);
    },
    onError: fail("Couldn't save"),
  });
  return { data, save, reload: () => queryClient.invalidateQueries({ queryKey: [key] }) };
}

function HolidaysStep({ companyId }: { companyId: number | null }) {
  const { data, save } = useNotifications(companyId);
  if (!data) return <p className="text-muted-foreground">Loading...</p>;
  return (
    <ClosedDays days={data.settings.closedDays} saving={save.isPending}
      onSave={(closedDays, done) => save.mutate({ closedDays }, { onSuccess: done })} />
  );
}

// What most managers want; the vendor check notice is mainly for a bookkeeper.
const USUAL: NotificationEvent[] = ["verify_needed", "count_off", "reminder", "overdue", "deposit_off", "no_close", "safe_due", "safe_overdue"];

function MessagesStep({ companyId, stores, openNotifications }: {
  companyId: number | null;
  stores: StoreRow[];
  openNotifications: () => void;
}) {
  const { user } = useAuth();
  const { toast } = useToast();
  const fail = useFail();
  const { data, save, reload } = useNotifications(companyId);
  const [link, setLink] = useState("");
  const [email, setEmail] = useState("");
  const [picked, setPicked] = useState<"teams" | "slack" | "gchat" | null>(null);
  const test = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/notifications/test-dm", companyId ? { email, companyId } : { email }),
    onSuccess: () => toast({ title: "Test sent", description: "Check that it arrived." }),
    onError: fail("Test didn't go through"),
    onSettled: reload,
  });
  if (!data) return <p className="text-muted-foreground">Loading...</p>;
  const { settings, storesWithoutManagerEmail } = data;
  // Google Chat isn't a direct-message service, so it's recognised from the spaces already added.
  const usesGoogle = !settings.dmWebhookHint && !settings.slackTokenHint && data.recipients.some((r) => r.kind === "gchat");
  const service = picked ?? (usesGoogle ? "gchat" : settings.dmService);
  const google = service === "gchat";
  const slack = service === "slack";
  const saved = slack ? settings.slackTokenHint : settings.dmWebhookHint;
  const ownerLevel = isOwnerLevel(user?.role ?? "");

  return (
    <div className="space-y-5">
      <p className="text-sm text-muted-foreground">
        TillVerify can remind your managers in Teams, Slack or Google Chat. This step is optional, and you can come back to it.
      </p>
      <Question label="Which do you use?">
        <Select value={service} disabled={save.isPending}
          onValueChange={(v) => {
            setLink("");
            setPicked(v as "teams" | "slack" | "gchat");
            if (v !== "gchat" && ownerLevel && v !== settings.dmService) save.mutate({ dmService: v });
          }}>
          <SelectTrigger className="max-w-[240px]" data-testid="setup-service"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="teams">Microsoft Teams</SelectItem>
            <SelectItem value="slack">Slack</SelectItem>
            <SelectItem value="gchat">Google Chat</SelectItem>
          </SelectContent>
        </Select>
      </Question>

      {google ? (
        <>
          <GoogleChatSpaces companyId={companyId} stores={stores} recipients={data.recipients} onSaved={() => { reload(); refreshProgress(companyId); }} />
          <p className="text-sm text-muted-foreground">
            Each new space gets the usual reminders. To change what it's told, or to add a bookkeeper's space, use the Notifications tab.
          </p>
        </>
      ) : (
      <>

      <Question label={slack ? "Paste your Slack bot token" : "Paste your Teams flow link"} htmlFor="setup-link"
        hint={!ownerLevel ? "Only the Owner can connect this." : saved ? "Already connected. Paste a new one only to replace it." : undefined}>
        <div className="flex gap-2">
          <Input id="setup-link" type="password" autoComplete="off" value={link} placeholder={saved ?? ""} disabled={!ownerLevel}
            onChange={(e) => setLink(e.target.value)} data-testid="setup-link" />
          <Button disabled={!link.trim() || save.isPending} data-testid="setup-save-link"
            onClick={() => save.mutate(slack ? { slackToken: link } : { dmWebhookUrl: link }, { onSuccess: () => setLink("") })}>
            Save
          </Button>
        </div>
        <ConnectHelp service={settings.dmService} />
      </Question>

      <Question label="Send yourself a test" htmlFor="setup-test">
        <div className="flex gap-2">
          <Input id="setup-test" type="email" placeholder="you@yourcompany.com" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Button variant="outline" disabled={!saved || !email.trim() || test.isPending} onClick={() => test.mutate()}>
            <Send className="h-4 w-4 mr-2" />
            Send test
          </Button>
        </div>
      </Question>

      <Question label="What should store managers be told?" hint="Each tick saves right away. Employees are never sent anything about a count being off.">
        {settings.managerEvents.length === 0 && (
          <Button variant="outline" disabled={save.isPending} onClick={() => save.mutate({ managerEvents: USUAL })} data-testid="setup-usual">
            Tick the usual ones
          </Button>
        )}
        <div className="space-y-2">
          {NOTIFICATION_EVENTS.map((event) => (
            <label key={event} className="flex items-start gap-3 cursor-pointer">
              <Checkbox className="mt-0.5" checked={settings.managerEvents.includes(event)} disabled={save.isPending}
                onCheckedChange={(v) => save.mutate({ managerEvents: toggle(settings.managerEvents, event, v === true) })} />
              <span className="text-sm">
                <span className="font-medium">{EVENT_INFO[event].label}.</span>{" "}
                <span className="text-muted-foreground">{EVENT_INFO[event].help}</span>
              </span>
            </label>
          ))}
        </div>
        {settings.managerEvents.length > 0 && storesWithoutManagerEmail.length > 0 && (
          <p className="text-sm text-destructive">
            No manager with a work email at: {storesWithoutManagerEmail.join(", ")}. Those stores' messages reach nobody until you add one.
          </p>
        )}
      </Question>

      </>
      )}

      <p className="text-sm">
        For a bookkeeper, a group chat or your own wording, open the{" "}
        <button type="button" className="text-primary underline" onClick={openNotifications}>Notifications tab</button>.
      </p>
    </div>
  );
}

// Google Chat has no one-to-one messages here: each store's managers get a space, connected by a link.
function GoogleChatSpaces({ companyId, stores, recipients, onSaved }: {
  companyId: number | null;
  stores: StoreRow[];
  recipients: Notifications["recipients"];
  onSaved: () => void;
}) {
  const { toast } = useToast();
  const fail = useFail();
  const [links, setLinks] = useState<Record<number, string>>({});
  const spaceFor = (storeId: number) => recipients.find((r) => r.kind === "gchat" && r.storeIds.length === 1 && r.storeIds[0] === storeId);
  const connect = useMutation({
    mutationFn: async (store: StoreRow) => {
      const existing = spaceFor(store.id);
      const body = { name: existing?.name ?? `${store.name} managers`, kind: "gchat", storeIds: [store.id], webhookUrl: links[store.id] };
      if (existing) return apiRequest("PUT", `/api/notifications/${existing.id}`, body);
      return apiRequest("POST", "/api/notifications", { ...body, events: USUAL, ...(companyId ? { companyId } : {}) });
    },
    onSuccess: (_res, store) => {
      setLinks((all) => ({ ...all, [store.id]: "" }));
      onSaved();
      toast({ title: `${store.name} is connected`, description: "Send a test to check it arrives." });
    },
    onError: fail("Couldn't connect"),
  });
  const test = useMutation({
    mutationFn: async (id: number) => apiRequest("POST", `/api/notifications/${id}/test`),
    onSuccess: () => toast({ title: "Test sent", description: "Check that it arrived." }),
    onError: fail("Test didn't go through"),
  });

  return (
    <Question label="Paste the link for each store's managers space"
      hint="Make a space in Google Chat for each store's managers. Employees shouldn't be in it: these messages can say a count is off.">
      <GoogleChatHelp />
      {stores.map((store) => {
        const space = spaceFor(store.id);
        return (
          <div key={store.id} className="space-y-1">
            <Label htmlFor={`space-${store.id}`}>{store.name}{space ? " (connected)" : ""}</Label>
            <div className="flex flex-wrap gap-2">
              <Input id={`space-${store.id}`} type="password" autoComplete="off" className="flex-1 min-w-[180px]"
                placeholder={space?.webhookHint ?? ""} value={links[store.id] ?? ""}
                onChange={(e) => setLinks({ ...links, [store.id]: e.target.value })} data-testid={`setup-space-${store.id}`} />
              <Button disabled={!links[store.id]?.trim() || connect.isPending} onClick={() => connect.mutate(store)}
                data-testid={`setup-save-space-${store.id}`}>
                Save
              </Button>
              {space && (
                <Button variant="outline" disabled={test.isPending} onClick={() => test.mutate(space.id)}>
                  <Send className="h-4 w-4 mr-2" />
                  Send test
                </Button>
              )}
            </div>
          </div>
        );
      })}
    </Question>
  );
}

// ---------------- 6. Finish ----------------

function FinishStep({ company, done, go }: { company: Company; done: SetupStep[]; go: (screen: Screen) => void }) {
  const { toast } = useToast();
  return (
    <div className="space-y-5">
      <ul className="border rounded-md divide-y" data-testid="setup-checklist">
        {SETUP_STEPS.map((step) => (
          <li key={step} className="p-3 flex items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              {done.includes(step)
                ? <Check className="h-4 w-4 text-green-600" />
                : <span className="inline-block h-4 w-4 rounded-full border" />}
              {TITLES[step]}
              <span className="text-sm text-muted-foreground">{done.includes(step) ? "done" : "not done yet"}</span>
            </span>
            <Button variant="ghost" size="sm" onClick={() => go(step)}>Open</Button>
          </li>
        ))}
      </ul>
      <Question label="Your staff sign in here">
        <p className="font-mono text-sm break-all">{loginLink(company.slug)}</p>
        <LoginLinkButtons slug={company.slug} />
      </Question>
      <Question label="Something to hand your staff" hint="One page: how to sign in the first time and how to count at close.">
        <Button variant="outline" data-testid="setup-print"
          onClick={() => {
            if (!printStaffHandout(company.name, loginLink(company.slug))) {
              toast({ title: "Couldn't open the page to print", description: "Allow pop-ups for this site and try again.", variant: "destructive" });
            }
          }}>
          <Printer className="h-4 w-4 mr-2" />
          Print staff instructions
        </Button>
      </Question>
    </div>
  );
}

// ---------------- The guide itself ----------------

export default function SetupGuide({ company, companyId, onClose }: {
  company: Company;
  companyId: number | null;
  onClose: (tab?: string) => void;
}) {
  const fail = useFail();
  const { data: progress } = useQuery<SetupProgress>({ queryKey: [setupKey(companyId)] });
  const { data: stores = [] } = useQuery<StoreRow[]>({ queryKey: [withCompany("/api/stores", companyId)] });
  const done = progress?.done ?? [];
  // Start where they left off.
  const [chosen, setChosen] = useState<Screen | null>(null);
  const screen: Screen = chosen ?? SETUP_STEPS.find((s) => !done.includes(s)) ?? "finish";
  const index = SCREENS.indexOf(screen);

  const mark = useMutation({
    mutationFn: async (step: SetupStep) =>
      apiRequest("PUT", "/api/setup", { step, done: true, ...(companyId ? { companyId } : {}) }),
    onSuccess: () => refreshProgress(companyId),
    onError: fail("Couldn't save your place"),
  });

  if (!progress) return <p className="text-muted-foreground">Loading...</p>;

  const next = () => setChosen(SCREENS[index + 1]);
  const finishStep = () => {
    mark.mutate(screen as SetupStep);
    next();
  };

  return (
    <Card data-testid="setup-guide">
      <CardHeader className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle>Set up {company.name}</CardTitle>
          <Button variant="outline" size="sm" onClick={() => onClose()} data-testid="setup-close">Close guide</Button>
        </div>
        <div className="flex flex-wrap gap-2">
          {SCREENS.map((s, i) => (
            <Button key={s} size="sm" variant={s === screen ? "default" : "outline"} onClick={() => setChosen(s)} data-testid={`setup-step-${s}`}>
              {s !== "finish" && done.includes(s) ? <Check className="h-4 w-4 mr-1" /> : <span className="mr-1">{i + 1}.</span>}
              {TITLES[s]}
            </Button>
          ))}
        </div>
      </CardHeader>
      <CardContent className="space-y-6 max-w-2xl">
        {screen === "stores" && <StoresStep companyId={companyId} stores={stores} />}
        {screen === "safe" && <SafeStep companyId={companyId} />}
        {screen === "people" && <PeopleStep companyId={companyId} stores={stores.filter((s) => !s.pausedAt)} />}
        {screen === "holidays" && <HolidaysStep companyId={companyId} />}
        {screen === "messages" && <MessagesStep companyId={companyId} stores={stores.filter((s) => !s.pausedAt)} openNotifications={() => onClose("notifications")} />}
        {screen === "finish" && <FinishStep company={company} done={done} go={setChosen} />}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
          <Button variant="outline" disabled={index === 0} onClick={() => setChosen(SCREENS[index - 1])}>Back</Button>
          {screen === "finish" ? (
            <Button onClick={() => onClose()} data-testid="setup-finish">Done</Button>
          ) : (
            <div className="flex flex-wrap gap-2">
              <Button variant="ghost" onClick={next} data-testid="setup-skip">Skip for now</Button>
              <Button onClick={finishStep} data-testid="setup-next">This step is done, next</Button>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
