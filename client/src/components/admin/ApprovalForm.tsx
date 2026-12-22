import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import NumericField from "@/components/NumericField";
import { APPROVAL_REASONS, closerTotal, finalDeposit, tmSales, toCents } from "@shared/deposit";
import { type ReconciliationRow, cleanError, money } from "./shared";

type AmountKey = "cashSales" | "checkSales" | "cashOut" | "check1Amount" | "check2Amount" | "check3Amount";

function Figure({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "font-semibold" : ""}`}>
      <span>{label}</span>
      <span className="whitespace-nowrap">{value}</span>
    </div>
  );
}

/** Sign off a deposit that was off (or, for a Company Admin, correct one already signed off). */
export default function ApprovalForm({
  record,
  bagCount,
  correction,
  onApproved,
  onCancel,
}: {
  record: ReconciliationRow;
  bagCount: number;
  correction?: boolean;
  onApproved: () => void;
  onCancel: () => void;
}) {
  const { toast } = useToast();
  const n = (v: string | null | undefined) => Number(v) || 0;

  const [amounts, setAmounts] = useState<Record<AmountKey, number>>({
    cashSales: n(record.cashSales),
    checkSales: n(record.checkSales),
    cashOut: n(record.cashOut),
    check1Amount: n(record.check1Amount),
    check2Amount: n(record.check2Amount),
    check3Amount: n(record.check3Amount),
  });
  const [vendor, setVendor] = useState(record.vendorChecks.map((v) => ({ id: v.id, amount: Number(v.amount) || 0 })));
  const [approved, setApproved] = useState(bagCount);
  const [reason, setReason] = useState(correction ? record.approvalReason ?? "" : "");
  const [note, setNote] = useState("");

  // The figures as they would be after any typos fixed here
  const vendorTotal = toCents(vendor.reduce((sum, v) => sum + v.amount, 0));
  const fixed = { ...record, ...amounts, vendorCheckTotal: vendorTotal, approvedAmount: approved };
  const tm = tmSales(fixed);
  const off = toCents(approved - vendorTotal - tm);
  const ready = !!reason && (reason !== "other" || !!note.trim());

  const save = useMutation({
    mutationFn: async () => {
      await apiRequest("POST", `/api/reconciliations/${record.id}/approve`, {
        amount: approved,
        reason,
        note: note.trim() || undefined,
        ...amounts,
        vendorChecks: vendor,
      });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/reconciliations") });
      onApproved();
    },
    onError: (error: Error) => toast({ title: "Couldn't approve", description: cleanError(error), variant: "destructive" }),
  });

  const field = (key: AmountKey, label: string) => (
    <div className="space-y-1" key={key}>
      <Label htmlFor={`fix-${key}`}>{label}</Label>
      <NumericField id={`fix-${key}`} value={amounts[key]} onValueChange={(v: number) => setAmounts({ ...amounts, [key]: v })} />
    </div>
  );

  return (
    <form
      className="space-y-4 text-sm"
      data-testid="form-approval"
      onSubmit={(e) => {
        e.preventDefault();
        if (ready && !save.isPending) save.mutate();
      }}
    >
      <div className="rounded-md border p-3 space-y-1">
        <Figure label="TM sales (cash + checks − cash out)" value={money(tm)} />
        {record.vendorChecks.length > 0 && <Figure label="Vendor checks (not in TM)" value={money(vendorTotal)} />}
        <Figure label="Should be in the bag, per TM" value={money(toCents(tm + vendorTotal))} strong />
        <Figure label={`${record.userName} counted`} value={money(closerTotal(fixed))} />
        <Figure label={correction ? "Approved now" : "Your bag count"} value={money(correction ? finalDeposit(record) : bagCount)} />
      </div>

      <details>
        <summary className="cursor-pointer text-primary">Fix a mistyped amount</summary>
        <div className="grid grid-cols-2 gap-3 pt-3">
          {field("cashSales", "TM cash sales")}
          {field("checkSales", "TM check sales")}
          {field("cashOut", "Cash out / withdrawals")}
          {([1, 2, 3] as const).map((i) =>
            n(record[`check${i}Amount`]) > 0 ? field(`check${i}Amount`, `Check #${record[`check${i}Number`] ?? i}`) : null,
          )}
          {record.vendorChecks.map((v, i) => (
            <div className="space-y-1" key={v.id}>
              <Label htmlFor={`fix-vendor-${v.id}`}>Vendor check #{v.checkNumber}</Label>
              <NumericField
                id={`fix-vendor-${v.id}`}
                value={vendor[i].amount}
                onValueChange={(amount: number) => setVendor(vendor.map((x) => (x.id === v.id ? { ...x, amount } : x)))}
              />
            </div>
          ))}
        </div>
      </details>

      <div className="space-y-1">
        <Label htmlFor="approved-amount">Amount actually in the bag ($)</Label>
        <NumericField id="approved-amount" value={approved} onValueChange={setApproved} data-testid="input-approved-amount" />
        <p className={off === 0 ? "text-muted-foreground" : "text-destructive font-medium"} data-testid="text-approval-difference">
          {off === 0 ? "Matches TM." : `${off < 0 ? "SHORT" : "OVER"} ${money(Math.abs(off))} against TM.`}
        </p>
      </div>

      <div className="space-y-1">
        <Label>Reason</Label>
        <Select value={reason} onValueChange={setReason}>
          <SelectTrigger data-testid="select-approval-reason">
            <SelectValue placeholder="Pick a reason" />
          </SelectTrigger>
          <SelectContent>
            {Object.entries(APPROVAL_REASONS).map(([value, label]) => (
              <SelectItem key={value} value={value}>{label}</SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="space-y-1">
        <Label htmlFor="approval-note">Note{reason === "other" ? "" : " (optional)"}</Label>
        <Textarea id="approval-note" value={note} onChange={(e) => setNote(e.target.value)} data-testid="input-approval-note" />
      </div>

      <div className="flex justify-end gap-2">
        <Button type="button" variant="outline" onClick={onCancel}>Cancel</Button>
        <Button type="submit" disabled={!ready || save.isPending} data-testid="button-approve">
          {save.isPending ? "Saving..." : correction ? "Save correction" : "Approve deposit"}
        </Button>
      </div>
    </form>
  );
}
