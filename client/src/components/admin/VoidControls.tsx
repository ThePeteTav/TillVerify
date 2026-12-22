import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Ban } from "lucide-react";
import { isCompanyLevel, isOwnerLevel } from "@shared/roles";
import { type ReconciliationRow, cleanError } from "./shared";

const WHAT = { requested: "Void requested", declined: "Void declined", withdrawn: "Request cancelled", voided: "Voided" };

/** Who asked for a void, who decided, and why. Nothing is shown for a close nobody has tried to void. */
export function VoidHistory({ record }: { record: ReconciliationRow }) {
  if (!record.voidLog?.length) return null;
  return (
    <ul className="text-sm space-y-1" data-testid={`void-history-${record.id}`}>
      {record.voidLog.map((e, i) => (
        <li key={i} className={record.voidStatus === "none" ? "text-muted-foreground" : "text-destructive"}>
          {WHAT[e.action]} by {e.byName} · {new Date(e.at).toLocaleString()}
          {e.reason ? ` — ${e.reason}` : ""}
        </li>
      ))}
    </ul>
  );
}

/** The void buttons that apply to this close, for the person looking at it. */
export default function VoidControls({ record, onDone }: { record: ReconciliationRow; onDone?: () => void }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [reason, setReason] = useState("");
  const role = user?.role ?? "";

  const finish = (title: string) => {
    queryClient.invalidateQueries({ predicate: (q) => String(q.queryKey[0]).startsWith("/api/reconciliations") });
    setOpen(false);
    setReason("");
    toast({ title });
    onDone?.();
  };
  const fail = (error: Error) => toast({ title: "Couldn't void", description: cleanError(error), variant: "destructive" });

  const request = useMutation({
    mutationFn: async () => (await apiRequest("POST", `/api/reconciliations/${record.id}/void`, { reason })).json(),
    onSuccess: (r: { result: string }) => finish(r.result === "voided" ? "Voided" : "Void requested. It needs approval."),
    onError: fail,
  });
  const decide = useMutation({
    mutationFn: async (approve: boolean) =>
      (await apiRequest("POST", `/api/reconciliations/${record.id}/void/decision`, { approve })).json(),
    onSuccess: (r: { result: string }) => finish(r.result === "voided" ? "Voided" : "Void request cancelled"),
    onError: fail,
  });

  if (record.voidStatus === "voided") return null;

  if (record.voidStatus === "requested") {
    const mine = record.voidRequestedBy === user?.id;
    return (
      <>
        {isCompanyLevel(role) && !mine && (
          <Button variant="destructive" size="sm" disabled={decide.isPending} onClick={() => decide.mutate(true)}
            data-testid={`button-approve-void-${record.id}`}>
            Approve void
          </Button>
        )}
        {(isCompanyLevel(role) || mine) && (
          <Button variant="outline" size="sm" disabled={decide.isPending} onClick={() => decide.mutate(false)}
            data-testid={`button-decline-void-${record.id}`}>
            {mine ? "Cancel request" : "Decline"}
          </Button>
        )}
      </>
    );
  }

  const direct = isOwnerLevel(role);
  return (
    <>
      <Button variant="ghost" size="sm" className="text-muted-foreground" onClick={() => setOpen(true)}
        data-testid={`button-void-${record.id}`}>
        <Ban className="h-4 w-4 mr-2" />
        Void
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              {direct ? "Void" : "Ask to void"} the close for {record.storeName} on{" "}
              {new Date(record.createdAt).toLocaleDateString()}?
            </DialogTitle>
            <DialogDescription>
              {direct
                ? "It leaves reports and follow-ups but stays on file, marked VOIDED. This can't be undone."
                : "A Company Admin or the Owner has to approve it. Until then it can't be counted or changed."}
              {" "}The Owner is told, and the bookkeeper once it's voided.
            </DialogDescription>
          </DialogHeader>
          <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); if (reason.trim().length >= 3 && !request.isPending) request.mutate(); }}>
            <div className="space-y-2">
              <Label htmlFor="void-reason">Why?</Label>
              <Textarea id="void-reason" value={reason} maxLength={500} autoFocus onChange={(e) => setReason(e.target.value)}
                data-testid="input-void-reason" />
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" variant="destructive" disabled={reason.trim().length < 3 || request.isPending}
                data-testid="button-confirm-void">
                {direct ? "Void it" : "Send request"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
