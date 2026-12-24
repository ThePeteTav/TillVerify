import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { CheckCircle2, ClipboardCheck, Truck } from "lucide-react";
import NumericField from "@/components/NumericField";
import ApprovalForm from "./ApprovalForm";
import BagBreakdown from "./BagBreakdown";
import VoidControls, { VoidHistory } from "./VoidControls";
import { type ReconciliationRow, cleanError, money, withCompany } from "./shared";
import { closerTotal, selfChecked } from "@shared/deposit";

type Stage = "first" | "recount" | "note" | "approve" | "done";

interface VerifyResult {
  result: "verified" | "recount_needed" | "note_needed" | "approval_needed" | "approved";
  bagMatched?: boolean;
  record?: ReconciliationRow;
}

export function reviewKey(companyId: number | null) {
  return withCompany("/api/reconciliations?review=1&limit=100", companyId);
}

export default function ReviewTab({ companyId }: { companyId: number | null }) {
  const { toast } = useToast();
  const { user } = useAuth();
  const key = reviewKey(companyId);
  const { data: rows = [], isLoading } = useQuery<ReconciliationRow[]>({ queryKey: [key] });

  const [target, setTarget] = useState<ReconciliationRow | null>(null);
  const [stage, setStage] = useState<Stage>("first");
  const [count1, setCount1] = useState(0);
  const [count2, setCount2] = useState(0);
  const [note, setNote] = useState("");
  const [result, setResult] = useState<VerifyResult | null>(null);
  // Both counts were off: the deposit with its figures, so a reason can be given
  const [offRecord, setOffRecord] = useState<ReconciliationRow | null>(null);
  // Once counted, the full figures are shown so the deposit can be approved
  const [approval, setApproval] = useState<{ record: ReconciliationRow; bag: number; bagMatched: boolean } | null>(null);

  const open = (r: ReconciliationRow) => {
    setTarget(r);
    setOffRecord(null);
    const needsReason = r.verificationStatus === "pending" && (!!r.countsLocked || r.verifyCount2 != null);
    if (r.verificationStatus === "awaiting_approval") {
      const bag = Number(r.verifyCount2 ?? r.verifyCount1) || 0;
      setApproval({ record: r, bag, bagMatched: Math.abs(bag - closerTotal(r)) < 0.005 });
      setStage("approve");
    } else {
      setApproval(null);
      setStage(needsReason ? "note" : "first");
    }
    setCount1(0);
    setCount2(0);
    setNote("");
    setResult(null);
    // Counted earlier but closed without a reason: fetch the figures again. The saved counts are used.
    if (needsReason) verifyMutation.mutate({ id: r.id, body: { count1: 0 } });
  };

  const close = () => {
    setTarget(null);
    queryClient.invalidateQueries({ queryKey: [key] });
    queryClient.invalidateQueries({
      predicate: (q) => String(q.queryKey[0]).startsWith("/api/reconciliations"),
    });
  };

  const verifyMutation = useMutation({
    mutationFn: async ({ id, body }: { id: number; body: Record<string, unknown> }) =>
      (await (await apiRequest("POST", `/api/reconciliations/${id}/verify`, body)).json()) as VerifyResult,
    onSuccess: (r) => {
      if (r.result === "recount_needed") {
        setStage("recount");
        return;
      }
      if (r.result === "note_needed" && r.record) {
        setOffRecord(r.record);
        setStage("note");
        return;
      }
      if (r.result === "approval_needed" && r.record) {
        const bag = Number(r.record.verifyCount2 ?? r.record.verifyCount1) || 0;
        setApproval({ record: r.record, bag, bagMatched: !!r.bagMatched });
        setStage("approve");
        return;
      }
      setResult(r);
      setStage("done");
    },
    onError: (error: Error) => toast({ title: "Couldn't verify", description: cleanError(error), variant: "destructive" }),
  });

  const submit = () => {
    if (!target || stage === "done" || verifyMutation.isPending) return;
    if (stage === "note" && !note.trim()) return;
    const body: Record<string, unknown> = { count1 };
    if (stage !== "first") body.count2 = count2;
    if (stage === "note") body.note = note;
    verifyMutation.mutate({ id: target.id, body });
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <ClipboardCheck className="h-5 w-5" />
          Morning Review
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Count what is in the deposit bag, then enter the total. You'll find out if it matches what was submitted.
          {rows.some((r) => r.voidStatus === "requested") && " Void requests are listed here until someone decides."}
        </p>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading && <p className="text-muted-foreground">Loading...</p>}
        {!isLoading && rows.length === 0 && (
          <div className="flex items-center gap-2 text-muted-foreground py-6 justify-center">
            <CheckCircle2 className="h-5 w-5 text-green-600" />
            Nothing waiting. All deposits are verified.
          </div>
        )}
        {rows.map((r) => {
          const diff = Number(r.difference) || 0;
          return (
            <div key={r.id} className="border rounded-md p-4 flex flex-wrap items-center justify-between gap-3" data-testid={`review-${r.id}`}>
              <div className="space-y-1">
                <div className="font-medium">
                  {r.storeName ?? "Store"} &middot; {new Date(r.submittedAt ?? r.createdAt).toLocaleString()}
                </div>
                <div className="text-sm text-muted-foreground">Submitted by {r.userName}</div>
                <div className="flex flex-wrap gap-2 pt-1">
                  {r.voidStatus === "requested" && <Badge variant="destructive">Void requested</Badge>}
                  {r.verificationStatus === "pending" && (r.countsLocked || r.verifyCount2 != null) && (
                    <Badge className="bg-amber-500 hover:bg-amber-500">Counted, needs a reason</Badge>
                  )}
                  {selfChecked(r) && <Badge variant="outline">{selfChecked(r)}</Badge>}
                  {r.verificationStatus === "awaiting_approval" && (
                    <Badge className="bg-amber-500 hover:bg-amber-500">Counted, needs approval</Badge>
                  )}
                  {r.needsReview && diff !== 0 && <Badge variant="destructive">Store count off vs POS: {money(diff)}</Badge>}
                  {r.checkMismatchOverride && <Badge variant="destructive">Check amount overridden</Badge>}
                  {r.vendorChecks.length > 0 && (
                    <Badge variant="secondary" className="gap-1">
                      <Truck className="h-3 w-3" />
                      {r.vendorChecks.length} vendor check{r.vendorChecks.length === 1 ? "" : "s"} · {money(r.vendorCheckTotal)}
                    </Badge>
                  )}
                </div>
                {r.vendorChecks.length > 0 && (
                  <ul className="text-xs text-muted-foreground pt-1">
                    {r.vendorChecks.map((v) => (
                      <li key={v.id}>#{v.checkNumber} · {v.name} · {money(v.amount)}</li>
                    ))}
                  </ul>
                )}
                {r.voidStatus === "requested" && <VoidHistory record={r} />}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <VoidControls record={r} />
                {r.voidStatus === "none" && (
                  <Button onClick={() => open(r)} data-testid={`button-verify-${r.id}`}>
                    {r.verificationStatus === "awaiting_approval" ? "Review and approve" : "Verify deposit"}
                  </Button>
                )}
              </div>
            </div>
          );
        })}
      </CardContent>

      <Dialog open={!!target} onOpenChange={(o) => { if (!o) close(); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{stage === "approve" || result?.result === "approved" ? "Approve" : "Verify"} deposit &mdash; {target?.storeName}</DialogTitle>
            <DialogDescription>
              {stage === "first" && "Count everything in the deposit bag (cash, checks, and vendor checks) and enter the total."}
              {stage === "recount" && "That doesn't match what was submitted. Please count the bag again and enter the new total."}
              {stage === "note" && "It still doesn't match. Both counts are saved. Here is what should be in the bag: check it against what you have, then write what you found."}
              {stage === "approve" &&
                (approval?.bagMatched
                  ? "The bag matches what was submitted, but that doesn't match TM."
                  : "The bag doesn't match what was submitted.")}
            </DialogDescription>
          </DialogHeader>

          {stage === "approve" && approval ? (
            <ApprovalForm
              record={approval.record}
              bagCount={approval.bag}
              onCancel={close}
              onApproved={() => {
                setResult({ result: "approved" });
                setStage("done");
              }}
            />
          ) : (
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
          >
          {stage === "first" && target?.userId === user?.id && !!user && (
            <p className="text-sm text-muted-foreground">
              You closed this one. You can verify it, and it will be marked as checked by the same person.
            </p>
          )}
          {stage === "first" && (
            <div className="space-y-2">
              <Label htmlFor="bag1">Total in the bag ($)</Label>
              <NumericField id="bag1" autoFocus value={count1} onValueChange={setCount1} data-testid="input-bag-count" />
            </div>
          )}
          {stage === "recount" && (
            <div className="space-y-2">
              <Label htmlFor="bag2">Total after counting again ($)</Label>
              <NumericField id="bag2" autoFocus value={count2} onValueChange={setCount2} data-testid="input-bag-recount" />
            </div>
          )}
          {stage === "note" && !offRecord && <p className="text-sm text-muted-foreground">Loading...</p>}
          {stage === "note" && offRecord && <BagBreakdown record={offRecord} />}
          {stage === "note" && (
            <div className="space-y-2">
              <Label htmlFor="bag-note">Why is it off?</Label>
              <Textarea id="bag-note" value={note} onChange={(e) => setNote(e.target.value)} data-testid="input-verify-note" />
            </div>
          )}
          {stage === "done" && result && (
            <div className="space-y-2" data-testid="verify-result">
              <div className="flex items-center gap-2 text-green-700 font-medium">
                <CheckCircle2 className="h-5 w-5" />
                {result.result === "approved" ? "Approved." : "Verified. The bag matches what was submitted."}
              </div>
            </div>
          )}

          <DialogFooter>
            {stage === "done" ? (
              <Button type="button" onClick={close} data-testid="button-verify-done">Done</Button>
            ) : (
              <>
                <Button type="button" variant="outline" onClick={close}>Cancel</Button>
                <Button
                  type="submit"
                  disabled={verifyMutation.isPending || (stage === "note" && !note.trim())}
                  data-testid="button-verify-submit"
                >
                  {verifyMutation.isPending ? "Checking..." : "Check"}
                </Button>
              </>
            )}
          </DialogFooter>
          </form>
          )}
        </DialogContent>
      </Dialog>
    </Card>
  );
}
