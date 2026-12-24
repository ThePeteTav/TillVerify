import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { isOwnerLevel } from "@shared/roles";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Pencil, Plus, Send, Trash2 } from "lucide-react";
import { type StoreRow, cleanError, withCompany } from "./shared";
import MessageEditor from "./MessageEditor";
import ClosedDays from "./ClosedDays";
import {
  DEFAULT_TEMPLATES, EVENT_INFO, NOTIFICATION_EVENTS, unknownFields,
  type MessageTemplate, type MessageTemplates, type NotificationEvent,
} from "@shared/notificationTemplates";

type Kind = "teams" | "slack" | "person";

interface Recipient {
  id: number;
  name: string;
  kind: Kind;
  email: string | null;
  webhookHint: string | null;
  events: string[];
  storeIds: number[];
  enabled: boolean;
  isBookkeeper: boolean;
  lastSentAt: string | null;
  lastError: string | null;
}

interface Settings {
  dmService: "teams" | "slack";
  dmWebhookHint: string | null;
  slackTokenHint: string | null;
  timeZone: string;
  reminderTime: string;
  overdueTime: string;
  closeByTime: string;
  managerEvents: string[];
  templates: MessageTemplates;
  closedDays: { date: string; name: string }[];
  dmLastSentAt: string | null;
  dmLastError: string | null;
}

interface Notifications {
  owner: { name: string; email: string | null; active: boolean } | null;
  settings: Settings;
  recipients: Recipient[];
  storesWithoutManagerEmail: string[];
  managersByStore: { store: string; managers: { name: string; email: string | null }[] }[];
}

const KIND_LABEL: Record<Kind, string> = { person: "Person", teams: "Teams channel", slack: "Slack channel" };

const TIME_ZONES = [
  ["America/New_York", "Eastern"],
  ["America/Chicago", "Central"],
  ["America/Denver", "Mountain"],
  ["America/Phoenix", "Arizona"],
  ["America/Los_Angeles", "Pacific"],
  ["America/Anchorage", "Alaska"],
  ["Pacific/Honolulu", "Hawaii"],
];

const EMPTY = { name: "", kind: "person" as Kind, email: "", webhookUrl: "", storeIds: [] as number[], enabled: true, isBookkeeper: false };

const toggle = <T,>(list: T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));

export default function NotificationsTab({ companyId }: { companyId: number | null }) {
  const { toast } = useToast();
  const { user } = useAuth();
  // Void notices use the connection and the bookkeeper, so only an Owner changes those.
  const ownerLevel = isOwnerLevel(user?.role ?? "");
  const key = withCompany("/api/notifications", companyId);
  const { data, isLoading, isFetching } = useQuery<Notifications>({ queryKey: [key] });
  const { data: stores = [] } = useQuery<StoreRow[]>({ queryKey: [withCompany("/api/stores", companyId)] });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [key] });
  const fail = (title: string) => (error: Error) => toast({ title, description: cleanError(error), variant: "destructive" });
  const withId = (body: Record<string, unknown>) => (companyId ? { ...body, companyId } : body);

  // Direct messages
  const [link, setLink] = useState("");
  const [testEmail, setTestEmail] = useState("");
  // Recipients
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Recipient | null>(null);
  const [form, setForm] = useState(EMPTY);
  // Wording
  const [wording, setWording] = useState<NotificationEvent | null>(null);
  const [draft, setDraft] = useState<MessageTemplate>(DEFAULT_TEMPLATES.verify_needed);
  // Timing
  const [times, setTimes] = useState<Partial<Settings>>({});

  const saveSettings = useMutation({
    mutationFn: async (patch: Record<string, unknown>) => apiRequest("PUT", "/api/notifications/settings", withId(patch)),
    onSuccess: refresh,
    onError: fail("Couldn't save"),
  });

  const testDirect = useMutation({
    mutationFn: async () => apiRequest("POST", "/api/notifications/test-dm", withId({ email: testEmail })),
    onSuccess: () => toast({ title: "Test sent", description: "Check that it arrived." }),
    onError: fail("Test didn't go through"),
    onSettled: refresh,
  });

  const saveRecipient = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        name: form.name,
        kind: form.kind,
        storeIds: form.storeIds,
        enabled: form.enabled,
        ...(ownerLevel ? { isBookkeeper: form.isBookkeeper } : {}),
        ...(form.kind === "person" ? { email: form.email } : { webhookUrl: form.webhookUrl || undefined }),
      };
      if (editing) return apiRequest("PUT", `/api/notifications/${editing.id}`, body);
      return apiRequest("POST", "/api/notifications", withId(body));
    },
    onSuccess: () => {
      refresh();
      setOpen(false);
      toast({ title: "Saved", description: editing ? undefined : "Now tick the messages they should get." });
    },
    onError: fail("Couldn't save"),
  });

  const tickRecipient = useMutation({
    mutationFn: async ({ r, events }: { r: Recipient; events: string[] }) =>
      apiRequest("PUT", `/api/notifications/${r.id}`, {
        name: r.name, kind: r.kind, email: r.email ?? undefined, storeIds: r.storeIds, enabled: r.enabled, events,
      }),
    onSuccess: refresh,
    onError: fail("Couldn't save"),
  });

  const test = useMutation({
    mutationFn: async (id: number) => apiRequest("POST", `/api/notifications/${id}/test`),
    onSuccess: () => toast({ title: "Test sent", description: "Check that it arrived." }),
    onError: fail("Test didn't go through"),
    onSettled: refresh,
  });

  const remove = useMutation({
    mutationFn: async (id: number) => apiRequest("DELETE", `/api/notifications/${id}`),
    onSuccess: () => { refresh(); toast({ title: "Removed" }); },
    onError: fail("Couldn't remove"),
  });

  if (isLoading || !data) {
    return <Card><CardContent className="py-6 text-muted-foreground">Loading...</CardContent></Card>;
  }
  const { owner, settings, recipients, storesWithoutManagerEmail } = data;
  const bookkeepers = recipients.filter((r) => r.isBookkeeper);
  const saving = saveSettings.isPending || tickRecipient.isPending || isFetching;
  const slack = settings.dmService === "slack";
  const linkHint = slack ? settings.slackTokenHint : settings.dmWebhookHint;

  const startAdd = () => { setEditing(null); setForm(EMPTY); setOpen(true); };
  const startEdit = (r: Recipient) => {
    setEditing(r);
    setForm({
      name: r.name, kind: r.kind, email: r.email ?? "", webhookUrl: "", storeIds: r.storeIds, enabled: r.enabled,
      isBookkeeper: r.isBookkeeper,
    });
    setOpen(true);
  };
  const needsLink = form.kind !== "person" && (!editing || editing.kind !== form.kind);
  // The bookkeeper's address is the Owner's to change.
  const fixedAddress = !ownerLevel && !!editing?.isBookkeeper;
  const canSave =
    form.name.trim() && (form.kind === "person" ? form.email.trim() : !needsLink || form.webhookUrl.trim());

  const openWording = (event: NotificationEvent) => {
    setDraft(settings.templates[event] ?? DEFAULT_TEMPLATES[event]);
    setWording(event);
  };
  const saveWording = () => {
    const event = wording!;
    const templates = { ...settings.templates };
    if (JSON.stringify(draft) === JSON.stringify(DEFAULT_TEMPLATES[event])) delete templates[event];
    else templates[event] = draft;
    saveSettings.mutate({ templates }, { onSuccess: () => setWording(null) });
  };

  const timing = { ...settings, ...times };
  const zones = TIME_ZONES.some(([z]) => z === timing.timeZone) ? TIME_ZONES : [...TIME_ZONES, [timing.timeZone, timing.timeZone]];
  const managersTicked = settings.managerEvents.length > 0;

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Direct messages</CardTitle>
          <p className="text-sm text-muted-foreground">
            One setup covers every person: store managers, and anyone you add as a person below.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          {!ownerLevel && <p className="text-sm text-muted-foreground">Only the Owner can change this setup.</p>}
          <div className="space-y-2 max-w-xs">
            <Label>Send direct messages with</Label>
            <Select disabled={!ownerLevel} value={settings.dmService} onValueChange={(v) => { setLink(""); saveSettings.mutate({ dmService: v }); }}>
              <SelectTrigger data-testid="select-dm-service"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="teams">Microsoft Teams</SelectItem>
                <SelectItem value="slack">Slack</SelectItem>
              </SelectContent>
            </Select>
          </div>

          <div className="space-y-2">
            <Label htmlFor="dm-link">
              {slack ? "Slack bot token" : "Teams flow link"}
              {linkHint ? " (saved; paste a new one to replace it)" : " (not set up yet)"}
            </Label>
            <div className="flex gap-2">
              <Input id="dm-link" type="password" autoComplete="off" value={link} placeholder={linkHint ?? ""} disabled={!ownerLevel}
                onChange={(e) => setLink(e.target.value)} data-testid="input-dm-link" />
              <Button disabled={!link.trim() || saveSettings.isPending}
                onClick={() => saveSettings.mutate(slack ? { slackToken: link } : { dmWebhookUrl: link }, { onSuccess: () => setLink("") })}
                data-testid="button-save-dm">
                Save
              </Button>
            </div>
            <details className="text-sm text-muted-foreground">
              <summary className="cursor-pointer">How do I get this?</summary>
              {slack ? (
                <ol className="list-decimal pl-5 pt-2 space-y-1">
                  <li>Go to api.slack.com/apps, choose Create New App, then From scratch. Name it TillVerify (messages show that name) and pick your workspace.</li>
                  <li>Under OAuth &amp; Permissions, add the Bot Token Scopes chat:write, users:read and users:read.email.</li>
                  <li>Press Install to Workspace and approve it.</li>
                  <li>Copy the Bot User OAuth Token (starts with xoxb-) and paste it here.</li>
                </ol>
              ) : (
                <ol className="list-decimal pl-5 pt-2 space-y-1">
                  <li>In Teams, open the Workflows app and create a flow from blank.</li>
                  <li>Trigger: <b>When a Teams webhook request is received</b>. Set who can trigger it to <b>Anyone</b>.</li>
                  <li>Add the action <b>Post card in a chat or channel</b>. Post as: Flow bot. Post in: Chat with Flow bot.</li>
                  <li>Recipient (as an expression): <code>triggerBody()?['recipient']</code></li>
                  <li>Adaptive Card (as an expression): <code>triggerBody()?['card']</code></li>
                  <li>Save, copy the link from the trigger and paste it here. Add a second owner to the flow.</li>
                </ol>
              )}
            </details>
          </div>

          <div className="space-y-2">
            <Label htmlFor="dm-test">Send a test message to</Label>
            <div className="flex gap-2">
              <Input id="dm-test" type="email" placeholder="you@yourcompany.com" value={testEmail}
                onChange={(e) => setTestEmail(e.target.value)} data-testid="input-dm-test" />
              <Button variant="outline" disabled={!testEmail.trim() || !linkHint || testDirect.isPending}
                onClick={() => testDirect.mutate()} data-testid="button-test-dm">
                <Send className="h-4 w-4 mr-2" />
                Send test
              </Button>
            </div>
          </div>

          {settings.dmLastError ? (
            <p className="text-sm text-destructive">Last attempt failed: {settings.dmLastError}</p>
          ) : settings.dmLastSentAt ? (
            <p className="text-xs text-muted-foreground">
              Last sent {new Date(settings.dmLastSentAt).toLocaleString()}.
              {!slack && " If someone didn't get it, check the flow's run history in Teams."}
            </p>
          ) : null}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="flex flex-row items-center justify-between gap-4">
          <div>
            <CardTitle>Who gets what</CardTitle>
            <p className="text-sm text-muted-foreground pt-1">
              Tick who receives each message. Ticks save right away. Employees are never told a count is off, so only add
              managers' places.
            </p>
          </div>
          <Button onClick={startAdd} data-testid="button-add-recipient">
            <Plus className="h-4 w-4 mr-2" />
            Add recipient
          </Button>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="overflow-x-auto">
            <table className="w-full text-sm border-collapse">
              <thead>
                <tr className="border-b align-bottom">
                  <th className="text-left font-medium p-2 min-w-[220px]">Message</th>
                  <th className="p-2 min-w-[120px] font-medium">
                    Store managers
                    <div className="text-xs font-normal text-muted-foreground">Direct, their own store</div>
                  </th>
                  {recipients.map((r) => (
                    <th key={r.id} className="p-2 min-w-[140px] font-medium" data-testid={`recipient-${r.id}`}>
                      {r.name}
                      <div className="text-xs font-normal text-muted-foreground">
                        <Badge variant="secondary">{KIND_LABEL[r.kind]}</Badge>
                        {!r.enabled && <Badge variant="outline" className="ml-1">Paused</Badge>}
                        {r.isBookkeeper && <Badge variant="outline" className="ml-1">Bookkeeper</Badge>}
                      </div>
                      <div className="flex justify-center">
                        <Button variant="ghost" size="icon" aria-label={`Send a test to ${r.name}`} title="Send test"
                          disabled={test.isPending} onClick={() => test.mutate(r.id)}>
                          <Send className="h-4 w-4" />
                        </Button>
                        <Button variant="ghost" size="icon" aria-label={`Edit ${r.name}`} title="Edit" onClick={() => startEdit(r)}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                        {(ownerLevel || !r.isBookkeeper) && (
                          <Button variant="ghost" size="icon" aria-label={`Delete ${r.name}`} title="Remove"
                            onClick={() => { if (confirm(`Stop sending to ${r.name} and remove them?`)) remove.mutate(r.id); }}>
                            <Trash2 className="h-4 w-4" />
                          </Button>
                        )}
                      </div>
                      {r.lastError && <div className="text-xs font-normal text-destructive">{r.lastError}</div>}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {NOTIFICATION_EVENTS.map((event) => (
                  <tr key={event} className="border-b">
                    <td className="p-2">
                      <div className="font-medium">{EVENT_INFO[event].label}</div>
                      <div className="text-xs text-muted-foreground">{EVENT_INFO[event].help}</div>
                      <button type="button" className="text-xs text-primary underline" onClick={() => openWording(event)}
                        data-testid={`button-wording-${event}`}>
                        Edit wording{settings.templates[event] ? " (custom)" : ""}
                      </button>
                    </td>
                    <td className="p-2 text-center">
                      <Checkbox aria-label={`${EVENT_INFO[event].label}: store managers`} disabled={saving}
                        checked={settings.managerEvents.includes(event)} data-testid={`tick-managers-${event}`}
                        onCheckedChange={(v) => saveSettings.mutate({ managerEvents: toggle(settings.managerEvents, event, v === true) })} />
                    </td>
                    {recipients.map((r) => (
                      <td key={r.id} className="p-2 text-center">
                        <Checkbox aria-label={`${EVENT_INFO[event].label}: ${r.name}`} disabled={saving}
                          checked={r.events.includes(event)} data-testid={`tick-${r.id}-${event}`}
                          onCheckedChange={(v) => tickRecipient.mutate({ r, events: toggle(r.events, event, v === true) })} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="rounded-md border p-3 text-sm space-y-1" data-testid="manager-list">
            <p className="font-medium">Who "Store managers" means right now</p>
            {(data.managersByStore ?? []).map((s) => (
              <p key={s.store}>
                {s.store}:{" "}
                {s.managers.length
                  ? s.managers.map((m) => `${m.name} (${m.email ?? "no work email"})`).join(", ")
                  : "nobody"}
              </p>
            ))}
            <p className="text-muted-foreground">
              These are the active employees with the Manager role at each store. Anyone else who gets a message is in one of
              the other columns.
            </p>
          </div>
          {managersTicked && storesWithoutManagerEmail.length > 0 && (
            <p className="text-sm text-destructive" data-testid="warning-no-manager-email">
              No manager with a work email at: {storesWithoutManagerEmail.join(", ")}. Add it on the Employees tab, or those
              stores' manager messages reach nobody.
            </p>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Voided deposits</CardTitle>
          <p className="text-sm text-muted-foreground">
            The Owner and the bookkeeper are always told. This message can't be edited or switched off.
          </p>
        </CardHeader>
        <CardContent className="space-y-1 text-sm" data-testid="void-recipients">
          <p className={owner?.active && owner.email ? "" : "text-destructive"}>
            Owner: {!owner ? "none set for this company, so they can't be told"
              : !owner.email ? `${owner.name} has no work email, so they can't be told`
              : !owner.active ? `${owner.name} is inactive, so they aren't told`
              : `${owner.name} (${owner.email})`}
          </p>
          <p className={bookkeepers.length ? "" : "text-destructive"}>
            Bookkeeper: {bookkeepers.length ? bookkeepers.map((b) => b.name).join(", ")
              : "not chosen. Edit a recipient and tick \"This is the bookkeeper\""}
          </p>
          {!linkHint && (
            <p className="text-destructive">Direct messages aren't set up, so nobody can be messaged directly yet.</p>
          )}
        </CardContent>
      </Card>

      <ClosedDays days={settings.closedDays} saving={saveSettings.isPending}
        onSave={(closedDays, done) => saveSettings.mutate({ closedDays }, { onSuccess: () => { done(); toast({ title: "Closed days saved" }); } })} />

      <Card>
        <CardHeader>
          <CardTitle>Timing</CardTitle>
          <p className="text-sm text-muted-foreground">
            Deposit reminders go out on the store's next open day. Safe messages use the same two times. Set each store's open days on the Stores tab, and holidays under Closed
            days above.
          </p>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-4">
            <div className="space-y-2">
              <Label>Time zone</Label>
              <Select value={timing.timeZone} onValueChange={(v) => setTimes({ ...times, timeZone: v })}>
                <SelectTrigger data-testid="select-time-zone"><SelectValue /></SelectTrigger>
                <SelectContent>
                  {zones.map(([value, label]) => <SelectItem key={value} value={value}>{label}</SelectItem>)}
                </SelectContent>
              </Select>
            </div>
            {([["reminderTime", "Reminder"], ["overdueTime", "End of day"], ["closeByTime", "Close expected by"]] as const).map(
              ([field, label]) => (
                <div key={field} className="space-y-2">
                  <Label htmlFor={field}>{label}</Label>
                  <Input id={field} type="time" value={timing[field]} data-testid={`input-${field}`}
                    onChange={(e) => setTimes({ ...times, [field]: e.target.value })} />
                </div>
              ),
            )}
          </div>
          <Button disabled={!Object.keys(times).length || saveSettings.isPending} data-testid="button-save-timing"
            onClick={() => saveSettings.mutate(times as Record<string, unknown>, {
              onSuccess: () => { setTimes({}); toast({ title: "Timing saved" }); },
            })}>
            Save timing
          </Button>
        </CardContent>
      </Card>

      <Dialog open={!!wording} onOpenChange={(o) => { if (!o) setWording(null); }}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{wording ? EVENT_INFO[wording].label : ""}</DialogTitle>
          </DialogHeader>
          {wording && (
            <MessageEditor event={wording} template={draft} onChange={setDraft}
              onReset={() => setDraft(DEFAULT_TEMPLATES[wording])} />
          )}
          <DialogFooter>
            <Button variant="outline" onClick={() => setWording(null)}>Cancel</Button>
            <Button onClick={saveWording} data-testid="button-save-wording"
              disabled={!wording || !draft.title.trim() || unknownFields(wording, draft).length > 0 || saveSettings.isPending}>
              Save wording
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit recipient" : "Add recipient"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="n-name">Name</Label>
                <Input id="n-name" placeholder="e.g. Bookkeeper, Audit team" value={form.name} maxLength={60}
                  onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="input-recipient-name" />
              </div>
              <div className="space-y-2">
                <Label>Type</Label>
                <Select disabled={fixedAddress} value={form.kind} onValueChange={(v) => setForm({ ...form, kind: v as Kind })}>
                  <SelectTrigger data-testid="select-recipient-kind"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="person">Person (direct message)</SelectItem>
                    <SelectItem value="teams">Teams channel or chat</SelectItem>
                    <SelectItem value="slack">Slack channel</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            {form.kind === "person" ? (
              <div className="space-y-2">
                <Label htmlFor="n-email">Work email</Label>
                <Input id="n-email" type="email" value={form.email} disabled={fixedAddress}
                  onChange={(e) => setForm({ ...form, email: e.target.value })} data-testid="input-recipient-email" />
                <p className="text-xs text-muted-foreground">
                  The email on their {slack ? "Slack" : "Microsoft"} account. Uses the direct-message setup above.
                </p>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="n-url">Webhook link{needsLink ? "" : " (leave blank to keep)"}</Label>
                <Input id="n-url" type="password" autoComplete="off" value={form.webhookUrl} disabled={fixedAddress}
                  onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })} data-testid="input-recipient-url" />
                <p className="text-xs text-muted-foreground">
                  {form.kind === "teams"
                    ? "In Teams, open the channel or chat, choose ⋯ then Workflows, pick the webhook template, finish the steps and copy the link."
                    : "At api.slack.com/apps, turn on Incoming Webhooks for your app, add one to the channel and copy the link."}
                </p>
              </div>
            )}
            {stores.length > 1 && (
              <div className="space-y-2">
                <Label>Stores (none ticked means all of them)</Label>
                <div className="border rounded-md divide-y max-h-40 overflow-y-auto">
                  {stores.map((s) => (
                    <label key={s.id} className="flex items-center gap-3 p-2 cursor-pointer">
                      <Checkbox checked={form.storeIds.includes(s.id)}
                        onCheckedChange={(v) => setForm({ ...form, storeIds: toggle(form.storeIds, s.id, v === true) })} />
                      <span className="text-sm">{s.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {ownerLevel && (
              <label className="flex items-center gap-3 cursor-pointer">
                <Checkbox checked={form.isBookkeeper} onCheckedChange={(v) => setForm({ ...form, isBookkeeper: v === true })}
                  data-testid="checkbox-bookkeeper" />
                <span className="text-sm">This is the bookkeeper (always told about voided deposits)</span>
              </label>
            )}
            <label className="flex items-center gap-3 cursor-pointer">
              <Checkbox checked={form.enabled} onCheckedChange={(v) => setForm({ ...form, enabled: v === true })} />
              <span className="text-sm">On (untick to pause)</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => saveRecipient.mutate()} disabled={!canSave || saveRecipient.isPending} data-testid="button-save-recipient">
              {saveRecipient.isPending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
