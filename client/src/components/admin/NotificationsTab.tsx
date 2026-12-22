import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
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

interface Destination {
  id: number;
  name: string;
  kind: "teams" | "slack";
  webhookHint: string;
  events: string[];
  storeIds: number[];
  includeAmounts: boolean;
  enabled: boolean;
  lastSentAt: string | null;
  lastError: string | null;
}

const EVENTS = [
  { key: "verify_needed", label: "Deposit ready to verify", help: "Every submitted close, with a link for the manager." },
  { key: "count_off", label: "Count is off at close", help: "Short, over, or a check total was overridden." },
  { key: "deposit_off", label: "Morning deposit is off", help: "The recount still didn't match." },
  { key: "vendor_check", label: "Vendor check in deposit", help: "A vendor check was added." },
];

const EMPTY = {
  name: "", kind: "teams" as "teams" | "slack", webhookUrl: "",
  events: ["verify_needed"] as string[], storeIds: [] as number[], includeAmounts: false, enabled: true,
};

export default function NotificationsTab({ companyId }: { companyId: number | null }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState<Destination | null>(null);
  const [form, setForm] = useState(EMPTY);

  const key = withCompany("/api/notifications", companyId);
  const { data: destinations = [], isLoading } = useQuery<Destination[]>({ queryKey: [key] });
  const { data: stores = [] } = useQuery<StoreRow[]>({ queryKey: [withCompany("/api/stores", companyId)] });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [key] });
  const fail = (title: string) => (error: Error) => toast({ title, description: cleanError(error), variant: "destructive" });

  const save = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = { ...form, webhookUrl: form.webhookUrl || undefined };
      if (editing) return apiRequest("PUT", `/api/notifications/${editing.id}`, body);
      if (companyId) body.companyId = companyId;
      return apiRequest("POST", "/api/notifications", body);
    },
    onSuccess: () => {
      refresh();
      setOpen(false);
      toast({ title: "Saved", description: editing ? undefined : "Press Send test to make sure it arrives." });
    },
    onError: fail("Couldn't save"),
  });

  const test = useMutation({
    mutationFn: async (id: number) => apiRequest("POST", `/api/notifications/${id}/test`),
    onSuccess: () => toast({ title: "Test sent", description: "Check the chat or channel." }),
    onError: fail("Test didn't go through"),
    onSettled: refresh,
  });

  const remove = useMutation({
    mutationFn: async (id: number) => apiRequest("DELETE", `/api/notifications/${id}`),
    onSuccess: () => { refresh(); toast({ title: "Removed" }); },
    onError: fail("Couldn't remove"),
  });

  const startAdd = () => { setEditing(null); setForm(EMPTY); setOpen(true); };
  const startEdit = (d: Destination) => {
    setEditing(d);
    setForm({ name: d.name, kind: d.kind, webhookUrl: "", events: d.events, storeIds: d.storeIds, includeAmounts: d.includeAmounts, enabled: d.enabled });
    setOpen(true);
  };

  const toggle = <T,>(list: T[], item: T, on: boolean) => (on ? [...list, item] : list.filter((x) => x !== item));
  const needsLink = !editing || editing.kind !== form.kind;
  const canSave = form.name.trim() && form.events.length > 0 && (!needsLink || form.webhookUrl.trim());
  const storeNames = (ids: number[]) =>
    ids.length === 0 ? "All stores" : stores.filter((s) => ids.includes(s.id)).map((s) => s.name).join(", ");

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <CardTitle>Notifications</CardTitle>
        <Button onClick={startAdd} data-testid="button-add-notification">
          <Plus className="h-4 w-4 mr-2" />
          Add destination
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        <p className="text-sm text-muted-foreground">
          Send alerts to a Microsoft Teams chat or channel, or a Slack channel. Employees are never told a count is off, so
          only use places that managers can see.
        </p>
        {isLoading && <p className="text-muted-foreground">Loading...</p>}
        {!isLoading && destinations.length === 0 && <p className="text-muted-foreground">Nothing set up yet.</p>}
        {destinations.map((d) => (
          <div key={d.id} className="border rounded-md p-4 space-y-2" data-testid={`notification-${d.id}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{d.name}</span>
              <Badge variant="secondary">{d.kind === "teams" ? "Teams" : "Slack"}</Badge>
              {!d.enabled && <Badge variant="outline">Paused</Badge>}
              <div className="ml-auto flex items-center gap-1">
                <Button variant="outline" size="sm" onClick={() => test.mutate(d.id)} disabled={test.isPending}>
                  <Send className="h-4 w-4 mr-2" />
                  Send test
                </Button>
                <Button variant="ghost" size="icon" onClick={() => startEdit(d)} aria-label={`Edit ${d.name}`}>
                  <Pencil className="h-4 w-4" />
                </Button>
                <Button variant="ghost" size="icon" aria-label={`Delete ${d.name}`}
                  onClick={() => { if (confirm(`Stop sending to ${d.name} and remove it?`)) remove.mutate(d.id); }}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <p className="text-sm">{EVENTS.filter((e) => d.events.includes(e.key)).map((e) => e.label).join(" · ")}</p>
            <p className="text-xs text-muted-foreground">
              {storeNames(d.storeIds)} · {d.includeAmounts ? "Full detail" : "No amounts"} · {d.webhookHint}
            </p>
            {d.lastError ? (
              <p className="text-xs text-destructive">Last attempt failed: {d.lastError}</p>
            ) : d.lastSentAt ? (
              <p className="text-xs text-muted-foreground">Last sent {new Date(d.lastSentAt).toLocaleString()}</p>
            ) : null}
          </div>
        ))}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit destination" : "Add destination"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="n-name">Name</Label>
                <Input id="n-name" placeholder="e.g. Managers chat" value={form.name} maxLength={60}
                  onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="input-notification-name" />
              </div>
              <div className="space-y-2">
                <Label>Send to</Label>
                <Select value={form.kind} onValueChange={(v) => setForm({ ...form, kind: v as "teams" | "slack" })}>
                  <SelectTrigger data-testid="select-notification-kind"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    <SelectItem value="teams">Microsoft Teams</SelectItem>
                    <SelectItem value="slack">Slack</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="n-url">Webhook link{needsLink ? "" : " (leave blank to keep)"}</Label>
              <Input id="n-url" type="password" autoComplete="off" value={form.webhookUrl}
                onChange={(e) => setForm({ ...form, webhookUrl: e.target.value })} data-testid="input-notification-url" />
              <p className="text-xs text-muted-foreground">
                {form.kind === "teams"
                  ? "In Teams, open the chat or channel, choose ⋯ then Workflows, pick the webhook template, finish the steps and copy the link it gives you."
                  : "At api.slack.com/apps, create an app, turn on Incoming Webhooks, add one to your channel and copy the link."}
              </p>
            </div>
            <div className="space-y-2">
              <Label>Notify about</Label>
              <div className="border rounded-md divide-y">
                {EVENTS.map((e) => (
                  <label key={e.key} className="flex items-start gap-3 p-2 cursor-pointer">
                    <Checkbox className="mt-1" checked={form.events.includes(e.key)}
                      onCheckedChange={(v) => setForm({ ...form, events: toggle(form.events, e.key, v === true) })}
                      data-testid={`checkbox-event-${e.key}`} />
                    <span>
                      <span className="block text-sm">{e.label}</span>
                      <span className="block text-xs text-muted-foreground">{e.help}</span>
                    </span>
                  </label>
                ))}
              </div>
            </div>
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
            <label className="flex items-start gap-3 cursor-pointer">
              <Checkbox className="mt-1" checked={form.includeAmounts}
                onCheckedChange={(v) => setForm({ ...form, includeAmounts: v === true })} data-testid="checkbox-include-amounts" />
              <span>
                <span className="block text-sm">Show full detail</span>
                <span className="block text-xs text-muted-foreground">
                  Who counted and how much it's off. Leave unticked to say only that a store has a close to review.
                </span>
              </span>
            </label>
            <label className="flex items-center gap-3 cursor-pointer">
              <Checkbox checked={form.enabled} onCheckedChange={(v) => setForm({ ...form, enabled: v === true })} />
              <span className="text-sm">On (untick to pause)</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => save.mutate()} disabled={!canSave || save.isPending} data-testid="button-save-notification">
              {save.isPending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
