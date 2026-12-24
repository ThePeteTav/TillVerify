import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import NumericField from "@/components/NumericField";
import {
  SAFE_DENOMS, BIG_BILLS, emptyMix, mixTotal, bigTotal, countedTotal, suggestOrder,
  type BigKey, type SafeKey, type SafeMix,
} from "@shared/safe";
import { DAYS, type SafeStore } from "./SafeTab";
import { cleanError, money } from "./shared";

function useFail(title: string) {
  const { toast } = useToast();
  return (error: Error) => toast({ title, description: cleanError(error), variant: "destructive" });
}

function Shell({ title, description, children, onClose }: {
  title: string; description: string; children: React.ReactNode; onClose: () => void;
}) {
  return (
    <Dialog open onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className="max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>{description}</DialogDescription>
        </DialogHeader>
        {children}
      </DialogContent>
    </Dialog>
  );
}

/** One box per bill and roll. */
function MixFields({ mix, onChange, prefix }: { mix: SafeMix; onChange: (mix: SafeMix) => void; prefix: string }) {
  return (
    <div className="grid grid-cols-2 gap-3">
      {SAFE_DENOMS.map((d) => (
        <div key={d.key} className="space-y-1">
          <Label htmlFor={`${prefix}-${d.key}`}>{d.label}</Label>
          <NumericField id={`${prefix}-${d.key}`} integer value={mix[d.key]} data-testid={`${prefix}-${d.key}`}
            onValueChange={(v) => onChange({ ...mix, [d.key]: v })} />
        </div>
      ))}
    </div>
  );
}

function ReasonForm({ countId, onSaved, onClose }: { countId: number; onSaved: () => void; onClose: () => void }) {
  const [note, setNote] = useState("");
  const save = useMutation({
    mutationFn: async () => apiRequest("PUT", `/api/safe/counts/${countId}/note`, { note }),
    onSuccess: onSaved,
    onError: useFail("Couldn't save"),
  });
  return (
    <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (note.trim() && !save.isPending) save.mutate(); }}>
      <div className="space-y-2">
        <Label htmlFor="safe-note">Why is it off?</Label>
        <Textarea id="safe-note" value={note} onChange={(e) => setNote(e.target.value)} data-testid="input-safe-note" />
      </div>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={onClose}>Close</Button>
        <Button type="submit" disabled={!note.trim() || save.isPending} data-testid="button-save-safe-note">Save reason</Button>
      </DialogFooter>
    </form>
  );
}

export function SafeNoteDialog({ countId, onClose }: { countId: number; onClose: () => void }) {
  return (
    <Shell title="Explain the difference" description="This is kept with the count." onClose={onClose}>
      <ReasonForm countId={countId} onSaved={onClose} onClose={onClose} />
    </Shell>
  );
}

export function SafeCountDialog({ store, onClose }: { store: SafeStore; onClose: () => void }) {
  const [mix, setMix] = useState<SafeMix>(emptyMix);
  const [big, setBig] = useState<Record<BigKey, number>>({ hundreds: 0, fifties: 0 });
  const [loose, setLoose] = useState(0);
  const [saved, setSaved] = useState<{ id: number; total: string; expected: string } | null>(null);
  const counted = { ...mix, ...big, loose };
  const save = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", `/api/safe/${store.storeId}/counts`, { counts: counted })).json(),
    onSuccess: setSaved,
    onError: useFail("Couldn't save the count"),
  });
  const off = saved ? Number(saved.total) - Number(saved.expected) : 0;

  return (
    <Shell title={`Count the safe — ${store.name}`} onClose={onClose}
      description={saved ? "Your count is saved." : "Enter how many of each are in the safe. You'll see how it compares after you save."}>
      {!saved ? (
        <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!save.isPending) save.mutate(); }}>
          <div className="grid grid-cols-2 gap-3">
            {BIG_BILLS.map((d) => (
              <div key={d.key} className="space-y-1">
                <Label htmlFor={`count-${d.key}`}>{d.label}</Label>
                <NumericField id={`count-${d.key}`} integer value={big[d.key]} data-testid={`count-${d.key}`}
                  onValueChange={(v) => setBig({ ...big, [d.key]: v })} />
              </div>
            ))}
          </div>
          <MixFields mix={mix} onChange={setMix} prefix="count" />
          <div className="space-y-1">
            <Label htmlFor="count-loose">Loose coins, in dollars</Label>
            <NumericField id="count-loose" value={loose} onValueChange={setLoose} data-testid="count-loose" />
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={save.isPending || countedTotal(counted) === 0} data-testid="button-save-count">
              {save.isPending ? "Saving..." : "Save count"}
            </Button>
          </DialogFooter>
        </form>
      ) : (
        <div className="space-y-3" data-testid="safe-result">
          <p>You counted {money(saved.total)}. The safe should hold {money(saved.expected)}.</p>
          {Math.abs(off) < 0.005 ? (
            <>
              <p className="font-medium text-green-700">It matches.</p>
              <DialogFooter><Button onClick={onClose}>Done</Button></DialogFooter>
            </>
          ) : (
            <>
              <p className="font-medium text-destructive">{off < 0 ? "Short" : "Over"} by {money(Math.abs(off))}.</p>
              <ReasonForm countId={saved.id} onSaved={onClose} onClose={onClose} />
            </>
          )}
        </div>
      )}
    </Shell>
  );
}

export function SafeSetupDialog({ store, onClose }: { store: SafeStore; onClose: () => void }) {
  const [amount, setAmount] = useState(store.settings.amount);
  const [countDay, setCountDay] = useState(store.settings.countDay);
  const [mix, setMix] = useState<SafeMix>(store.settings.mix);
  const total = mixTotal(mix);
  const gap = Math.round((amount - total) * 100) / 100;
  const save = useMutation({
    mutationFn: async () => apiRequest("PUT", `/api/safe/${store.storeId}/settings`, { amount, countDay, mix }),
    onSuccess: onClose,
    onError: useFail("Couldn't save"),
  });

  return (
    <Shell title={`Safe amount — ${store.name}`} onClose={onClose}
      description="Set what the safe should hold, and the bills and rolls that make it up. Nothing over a $20 bill.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (!gap && !save.isPending) save.mutate(); }}>
        <div className="grid grid-cols-2 gap-3">
          <div className="space-y-1">
            <Label htmlFor="safe-amount">Safe amount ($)</Label>
            <NumericField id="safe-amount" value={amount} onValueChange={setAmount} data-testid="input-safe-amount" />
          </div>
          <div className="space-y-1">
            <Label>Count it every</Label>
            <Select value={String(countDay)} onValueChange={(v) => setCountDay(Number(v))}>
              <SelectTrigger data-testid="select-count-day"><SelectValue /></SelectTrigger>
              <SelectContent>
                {DAYS.map((day, i) => <SelectItem key={day} value={String(i)}>{day}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
        </div>
        <MixFields mix={mix} onChange={setMix} prefix="target" />
        <p className={`text-sm ${gap ? "text-destructive" : "text-muted-foreground"}`} data-testid="safe-mix-total">
          These add up to {money(total)}.
          {gap > 0 && ` Add ${money(gap)} more to reach ${money(amount)}.`}
          {gap < 0 && ` That is ${money(-gap)} over ${money(amount)}.`}
        </p>
        <DialogFooter>
          <Button type="button" variant="outline" onClick={onClose}>Cancel</Button>
          <Button type="submit" disabled={!!gap || save.isPending} data-testid="button-save-safe-setup">Save</Button>
        </DialogFooter>
      </form>
    </Shell>
  );
}

// A plain sheet to take to the bank, built with text only so names can't inject anything.
function printOrder(storeName: string, rows: { label: string; count: number; value: number }[], total: number, bringing: string) {
  const sheet = window.open("", "_blank");
  if (!sheet) return false;
  const doc = sheet.document;
  const add = (parent: HTMLElement, tag: string, text = "", style = "") => {
    const el = doc.createElement(tag);
    el.textContent = text;
    el.setAttribute("style", style);
    parent.appendChild(el);
    return el;
  };
  const today = new Date();
  doc.title = `Change order - ${storeName} - ${today.toLocaleDateString("en-CA")}`;
  doc.body.setAttribute("style", "font-family: Arial, sans-serif; margin: 32px; color: #000");
  add(doc.body, "h1", "Change order", "margin: 0 0 4px; font-size: 24px");
  add(doc.body, "p", `${storeName} - ${today.toLocaleDateString()}`, "margin: 0 0 20px");
  add(doc.body, "p", bringing, "margin: 0 0 12px; font-weight: 700");
  const table = add(doc.body, "table", "", "border-collapse: collapse; width: 100%; max-width: 520px");
  const line = (cells: string[], bold = false) => {
    const tr = add(table, "tr");
    cells.forEach((text, i) =>
      add(tr, "td", text, `border: 1px solid #000; padding: 8px; text-align: ${i ? "right" : "left"}; font-weight: ${bold ? 700 : 400}`));
  };
  line(["What we need", "How many", "Amount"], true);
  rows.forEach((r) => line([r.label, String(r.count), money(r.count * r.value)]));
  line(["Total", "", money(total)], true);
  for (const label of ["Taken to the bank by", "Change received and counted by"]) {
    add(doc.body, "p", `${label}: ______________________   Date: __________`, "margin-top: 32px");
  }
  doc.close();
  sheet.focus();
  sheet.print();
  return true;
}

export function ChangeOrderDialog({ store, onClose }: { store: SafeStore; onClose: () => void }) {
  const { toast } = useToast();
  const latest = store.counts[0];
  const have = latest.counts;
  const target = store.settings.mix;
  // The $50s and $100s in the last count are what goes to the bank, so start with those.
  const big = bigTotal(have);
  const [amount, setAmount] = useState(big);
  const [order, setOrder] = useState<SafeMix>(() => suggestOrder(have, target, big).order);
  const total = mixTotal(order);
  const bigList = BIG_BILLS.filter((d) => have[d.key]).map((d) => `${have[d.key]} x $${d.value}`).join(", ");
  const bringing = `Bringing to the bank: ${money(amount)}${big && amount === big ? ` (${bigList})` : ""}`;
  const gap = Math.round((amount - total) * 100) / 100;
  const rows = SAFE_DENOMS.filter((d) => order[d.key] > 0).map((d) => ({ label: d.label, count: order[d.key], value: d.value }));

  const changeAmount = (value: number) => {
    setAmount(value);
    setOrder(suggestOrder(have, target, value).order);
  };
  const changeCount = (key: SafeKey, value: number) => setOrder({ ...order, [key]: value });

  return (
    <Shell title={`Change order — ${store.name}`} onClose={onClose}
      description={`Based on the count by ${latest.countedByName} on ${new Date(latest.createdAt).toLocaleDateString()}. It fills what the safe is short of first.`}>
      <div className="space-y-4">
        <div className="space-y-1">
          <Label htmlFor="order-amount">How much are you taking to the bank? ($)</Label>
          <NumericField id="order-amount" autoFocus value={amount} onValueChange={changeAmount} data-testid="input-order-amount" />
          {big > 0 && (
            <p className="text-sm text-muted-foreground" data-testid="order-big-bills">
              That count had {money(big)} in large bills ({bigList}).
            </p>
          )}
        </div>
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b text-left">
              <th className="py-1 font-medium">Bill or roll</th>
              <th className="py-1 font-medium text-right">In safe / should be</th>
              <th className="py-1 font-medium text-right w-24">Order</th>
            </tr>
          </thead>
          <tbody>
            {SAFE_DENOMS.map((d) => (
              <tr key={d.key} className="border-b">
                <td className="py-1">{d.label}</td>
                <td className="py-1 text-right text-muted-foreground">{have[d.key] || 0} / {target[d.key]}</td>
                <td className="py-1 text-right">
                  <NumericField integer className="h-8 w-20 ml-auto text-right" aria-label={`Order: ${d.label}`}
                    value={order[d.key]} onValueChange={(v) => changeCount(d.key, v)} data-testid={`order-${d.key}`} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className={`text-sm ${gap ? "text-destructive" : "text-muted-foreground"}`} data-testid="order-total">
          Order total {money(total)}.
          {gap > 0 && ` ${money(gap)} of what you're taking isn't in the order yet.`}
          {gap < 0 && ` That is ${money(-gap)} more than you're taking.`}
        </p>
        <DialogFooter>
          <Button variant="outline" onClick={onClose}>Close</Button>
          <Button disabled={!rows.length} data-testid="button-print-order"
            onClick={() => {
              if (!printOrder(store.name, rows, total, bringing)) {
                toast({ title: "Couldn't open the print page", description: "Allow pop-ups for this site and try again.", variant: "destructive" });
              }
            }}>
            Print
          </Button>
        </DialogFooter>
      </div>
    </Shell>
  );
}
