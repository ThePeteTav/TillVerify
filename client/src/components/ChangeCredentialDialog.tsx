import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { KeyRound } from "lucide-react";
import TwoFactorSettings from "@/components/TwoFactorSettings";
import { MAY_USE_PASSWORD, credentialProblem } from "@shared/roles";


// Lets anyone change their own PIN (or, for admins, set a longer password).
// Other devices signed in as this person are signed out when it changes.
export default function ChangeCredentialDialog() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");

  const canUsePassword = !!user && MAY_USE_PASSWORD.includes(user.role);

  const reset = () => {
    setCurrent("");
    setNext("");
    setConfirm("");
  };

  const mutation = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/change-credential", { current, next })).json(),
    onSuccess: () => {
      setOpen(false);
      reset();
      toast({ title: "Saved", description: "Your new login is active. Other devices were signed out." });
    },
    onError: (error: Error) => {
      let message = error.message.replace(/^\d+:\s*/, "");
      try {
        message = JSON.parse(message).message ?? message;
      } catch {}
      toast({ title: "Couldn't change it", description: message, variant: "destructive" });
    },
  });

  const mismatch = confirm.length > 0 && confirm !== next;
  const isCompanyOwner = user?.role === "owner";
  const problem = credentialProblem(user?.role ?? "", next);
  const looksOk = problem === null;
  const canSave = current.length > 0 && looksOk && next === confirm && !mutation.isPending;

  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)} data-testid="button-change-credential">
        <KeyRound className="h-4 w-4 mr-2" />
        {canUsePassword ? "Security" : "Change PIN"}
      </Button>
      <Dialog open={open} onOpenChange={(o) => { setOpen(o); if (!o) reset(); }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{canUsePassword ? "Security" : "Change your PIN"}</DialogTitle>
            <DialogDescription>
              {isCompanyOwner
                ? "As the Owner you use a password of 12 or more characters."
                : canUsePassword
                ? "Use a 4-5 digit PIN, or a longer password (12 or more characters). A password is much harder to guess, so it is the safer choice for an admin."
                : "Use a 4-5 digit PIN."}
            </DialogDescription>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              if (canSave) mutation.mutate();
            }}
          >
            <div className="space-y-2">
              <Label htmlFor="cc-current">Current {canUsePassword ? "PIN or password" : "PIN"}</Label>
              <Input id="cc-current" type="password" autoComplete="current-password" maxLength={200} value={current} onChange={(e) => setCurrent(e.target.value)} data-testid="input-current-credential" />
            </div>
            <div className="space-y-2">
              <Label htmlFor="cc-new">New {canUsePassword ? "PIN or password" : "PIN"}</Label>
              <Input
                id="cc-new"
                type="password"
                autoComplete="new-password"
                maxLength={canUsePassword ? 72 : 5}
                inputMode={canUsePassword ? "text" : "numeric"}
                value={next}
                onChange={(e) => setNext(canUsePassword ? e.target.value : e.target.value.replace(/\D/g, ""))}
                data-testid="input-new-credential"
              />
              {next.length > 0 && !looksOk && (
                <p className="text-xs text-destructive">{problem}</p>
              )}
            </div>
            <div className="space-y-2">
              <Label htmlFor="cc-confirm">Type the new one again</Label>
              <Input
                id="cc-confirm"
                type="password"
                autoComplete="new-password"
                maxLength={canUsePassword ? 72 : 5}
                inputMode={canUsePassword ? "text" : "numeric"}
                value={confirm}
                onChange={(e) => setConfirm(canUsePassword ? e.target.value : e.target.value.replace(/\D/g, ""))}
                data-testid="input-confirm-credential"
              />
              {mismatch && <p className="text-xs text-destructive">These don't match.</p>}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
              <Button type="submit" disabled={!canSave} data-testid="button-save-credential">
                {mutation.isPending ? "Saving..." : "Save"}
              </Button>
            </DialogFooter>
          </form>
          {canUsePassword && <TwoFactorSettings />}
        </DialogContent>
      </Dialog>
    </>
  );
}
