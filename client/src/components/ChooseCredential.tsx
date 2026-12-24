import { useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth, useLogout } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { LogOut } from "lucide-react";
import { MAY_USE_PASSWORD, credentialProblem } from "@shared/roles";
import { cleanError } from "@/components/admin/shared";

// Shown after signing in with a temporary PIN/password, before anything else.
export default function ChooseCredential() {
  const { user } = useAuth();
  const logout = useLogout();
  const { toast } = useToast();
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");

  const password = !!user && MAY_USE_PASSWORD.includes(user.role);
  const word = user?.role === "owner" ? "password" : password ? "PIN or password" : "PIN";
  const problem = credentialProblem(user?.role ?? "", next);
  const clean = (value: string) => (password ? value : value.replace(/\D/g, ""));

  const save = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/change-credential", { next })).json(),
    onSuccess: () => {
      toast({ title: "Saved", description: `Use your new ${word} from now on.` });
      queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
    },
    onError: (error: Error) => toast({ title: "Couldn't save it", description: cleanError(error), variant: "destructive" }),
  });
  const ready = problem === null && next === confirm && !save.isPending;

  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <form
        className="w-full max-w-md border rounded-lg bg-card p-6 space-y-4"
        data-testid="choose-credential"
        onSubmit={(e) => {
          e.preventDefault();
          if (ready) save.mutate();
        }}
      >
        <h1 className="text-xl font-bold">Choose your own {word}</h1>
        <p className="text-sm text-muted-foreground">
          The one you just used was temporary. Pick one only you know; it is your signature on every close.
          {user?.role === "owner" ? " It needs 12 or more characters." : password ? " Use a 4-5 digit PIN, or a password of 12 or more characters." : " Use 4 or 5 digits."}
        </p>
        <div className="space-y-2">
          <Label htmlFor="first-new">New {word}</Label>
          <Input id="first-new" type="password" autoFocus autoComplete="new-password" maxLength={password ? 72 : 5}
            inputMode={password ? "text" : "numeric"} value={next} onChange={(e) => setNext(clean(e.target.value))}
            data-testid="input-first-credential" />
          {next.length > 0 && problem && <p className="text-xs text-destructive">{problem}</p>}
        </div>
        <div className="space-y-2">
          <Label htmlFor="first-confirm">Type it again</Label>
          <Input id="first-confirm" type="password" autoComplete="new-password" maxLength={password ? 72 : 5}
            inputMode={password ? "text" : "numeric"} value={confirm} onChange={(e) => setConfirm(clean(e.target.value))}
            data-testid="input-first-confirm" />
          {confirm.length > 0 && confirm !== next && <p className="text-xs text-destructive">These don't match.</p>}
        </div>
        <div className="flex justify-between gap-2">
          <Button type="button" variant="outline" onClick={logout}>
            <LogOut className="h-4 w-4 mr-2" />
            Logout
          </Button>
          <Button type="submit" disabled={!ready} data-testid="button-save-first">
            {save.isPending ? "Saving..." : "Save and continue"}
          </Button>
        </div>
      </form>
    </div>
  );
}
