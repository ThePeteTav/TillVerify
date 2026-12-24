import { useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Copy, ShieldCheck, ShieldOff } from "lucide-react";
import Passkeys from "@/components/Passkeys";

type Stage = "idle" | "password" | "scan" | "codes" | "disable";

function messageOf(error: Error) {
  let message = error.message.replace(/^\d+:\s*/, "");
  try {
    message = JSON.parse(message).message ?? message;
  } catch {}
  return message;
}

// Two-step login with an authenticator app (free). Shown to admin-level accounts.
// refreshOnSaved: wait until the recovery codes are saved before reloading the person, so a screen
// that is only there until two-step login is on doesn't vanish while the codes are still showing.
export default function TwoFactorSettings({ refreshOnSaved = false }: { refreshOnSaved?: boolean }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [stage, setStage] = useState<Stage>("idle");
  const [current, setCurrent] = useState("");
  const [code, setCode] = useState("");
  const [qr, setQr] = useState("");
  const [secret, setSecret] = useState("");
  const [recovery, setRecovery] = useState<string[]>([]);

  const enabled = !!user?.twoFactorEnabled;
  const refreshUser = () => queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
  const fail = (title: string) => (e: Error) => toast({ title, description: messageOf(e), variant: "destructive" });

  const setup = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/2fa/setup", { current })).json(),
    onSuccess: (r: { secret: string; qr: string }) => {
      setQr(r.qr);
      setSecret(r.secret);
      setCurrent("");
      setCode("");
      setStage("scan");
    },
    onError: fail("Couldn't start setup"),
  });

  const enable = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/2fa/enable", { code })).json(),
    onSuccess: (r: { recoveryCodes: string[] }) => {
      setRecovery(r.recoveryCodes);
      setCode("");
      setStage("codes");
      if (!refreshOnSaved) refreshUser();
    },
    onError: fail("That didn't work"),
  });

  const disable = useMutation({
    mutationFn: async () => (await apiRequest("POST", "/api/auth/2fa/disable", { current, code })).json(),
    onSuccess: () => {
      setCurrent("");
      setCode("");
      setStage("idle");
      refreshUser();
      toast({ title: "Two-step login is off" });
    },
    onError: fail("Couldn't turn it off"),
  });

  const copyCodes = () => {
    navigator.clipboard?.writeText(recovery.join("\n"));
    toast({ title: "Copied", description: "Paste them somewhere safe, like a password manager." });
  };

  return (
    <div className="border-t pt-4 space-y-3" data-testid="two-factor-settings">
      <div className="flex items-center gap-2 font-medium">
        {enabled ? <ShieldCheck className="h-5 w-5 text-green-600" /> : <ShieldOff className="h-5 w-5 text-muted-foreground" />}
        Two-step login: {enabled ? "ON" : "off"}
      </div>

      {stage === "idle" && !enabled && (
        <>
          <p className="text-sm text-muted-foreground">
            After your PIN or password, you'll also enter a 6-digit code from an authenticator app on your phone
            (Google Authenticator, Microsoft Authenticator, Authy, 1Password...). It's free.
          </p>
          <Button type="button" onClick={() => setStage("password")} data-testid="button-2fa-start">Turn on two-step login</Button>
        </>
      )}

      {stage === "idle" && enabled && user?.role === "owner" && (
        <p className="text-sm text-muted-foreground">After your password you'll use a passkey or a code from your phone. The Owner keeps this on.</p>
      )}

      {stage === "idle" && enabled && user?.role !== "owner" && (
        <>
          <p className="text-sm text-muted-foreground">After your PIN or password you'll use a passkey or a code from your phone.</p>
          <Button type="button" variant="outline" onClick={() => setStage("disable")} data-testid="button-2fa-disable-start">Turn off</Button>
        </>
      )}

      {stage === "idle" && enabled && <Passkeys />}

      {stage === "password" && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (current && !setup.isPending) setup.mutate(); }}>
          <Label htmlFor="tf-current">Enter your current PIN or password to continue</Label>
          <Input id="tf-current" type="password" autoComplete="current-password" maxLength={200} value={current} onChange={(e) => setCurrent(e.target.value)} data-testid="input-2fa-current" />
          <div className="flex gap-2">
            <Button type="submit" disabled={!current || setup.isPending} data-testid="button-2fa-continue">Continue</Button>
            <Button type="button" variant="outline" onClick={() => { setStage("idle"); setCurrent(""); }}>Cancel</Button>
          </div>
        </form>
      )}

      {stage === "scan" && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (code.trim().length >= 6 && !enable.isPending) enable.mutate(); }}>
          <p className="text-sm">
            <strong>1.</strong> Open your authenticator app and scan this picture.
          </p>
          <img src={qr} alt="Scan with your authenticator app" className="mx-auto border rounded bg-white" width={220} height={220} />
          <p className="text-xs text-muted-foreground text-center break-all">
            Can't scan it? Enter this key by hand: <span className="font-mono select-all">{secret}</span>
          </p>
          <p className="text-sm"><strong>2.</strong> Type the 6-digit code the app shows to confirm it works.</p>
          <Input
            inputMode="numeric"
            autoComplete="one-time-code"
            maxLength={7}
            className="text-center text-lg tracking-widest"
            value={code}
            onChange={(e) => setCode(e.target.value)}
            data-testid="input-2fa-code"
          />
          <div className="flex gap-2">
            <Button type="submit" disabled={code.trim().length < 6 || enable.isPending} data-testid="button-2fa-confirm">
              {enable.isPending ? "Checking..." : "Turn on"}
            </Button>
            <Button type="button" variant="outline" onClick={() => setStage("idle")}>Cancel</Button>
          </div>
        </form>
      )}

      {stage === "codes" && (
        <div className="space-y-3" data-testid="recovery-codes">
          <p className="text-sm font-medium text-green-700">Two-step login is on.</p>
          <p className="text-sm">
            Save these recovery codes now. Each works <strong>once</strong> if you lose your phone, and they won't be shown again.
          </p>
          <div className="grid grid-cols-2 gap-2 font-mono text-sm bg-muted rounded p-3 select-all">
            {recovery.map((c) => <span key={c}>{c}</span>)}
          </div>
          <div className="flex gap-2">
            <Button type="button" variant="outline" onClick={copyCodes}><Copy className="h-4 w-4 mr-2" />Copy</Button>
            <Button type="button" onClick={() => { setRecovery([]); setStage("idle"); refreshUser(); }} data-testid="button-2fa-saved">I've saved them</Button>
          </div>
        </div>
      )}

      {stage === "disable" && (
        <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); if (current && code && !disable.isPending) disable.mutate(); }}>
          <Label htmlFor="tf-off-current">Current PIN or password</Label>
          <Input id="tf-off-current" type="password" autoComplete="current-password" maxLength={200} value={current} onChange={(e) => setCurrent(e.target.value)} />
          <Label htmlFor="tf-off-code">Code from your app (or a recovery code)</Label>
          <Input id="tf-off-code" maxLength={20} autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value)} data-testid="input-2fa-off-code" />
          <div className="flex gap-2">
            <Button type="submit" variant="destructive" disabled={!current || !code || disable.isPending} data-testid="button-2fa-disable">Turn off</Button>
            <Button type="button" variant="outline" onClick={() => { setStage("idle"); setCurrent(""); setCode(""); }}>Cancel</Button>
          </div>
        </form>
      )}
    </div>
  );
}
