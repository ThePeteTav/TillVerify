import { useState, useRef } from "react";
import { ScanFace } from "lucide-react";
import { signInWithPasskey, passkeysSupported, type SignInOptions } from "@/lib/passkey";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const MAX_PIN_LENGTH = 5;
const MAX_PASSWORD_LENGTH = 72;

// Plain form fields so the keyboard, number pad, and phone keypads all work.
// Employees use a PIN. Admins can switch to a password (the owner's main-page login
// starts in password mode, and also accepts a PIN).
export default function PinLogin({ companySlug }: { companySlug?: string }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [loginId, setLoginId] = useState("");
  const [secret, setSecret] = useState("");
  const [passwordMode, setPasswordMode] = useState(!companySlug);
  const secretRef = useRef<HTMLInputElement>(null);
  // After the PIN/password: admins with two-step login on also enter a code from their phone.
  const [needsCode, setNeedsCode] = useState(false);
  const [code, setCode] = useState("");
  const codeRef = useRef<HTMLInputElement>(null);
  // Offered when this account has a passkey for this address.
  const [passkey, setPasskey] = useState<SignInOptions | null>(null);

  const readMessage = (error: Error) => {
    let message = error.message.replace(/^\d+:\s*/, "");
    try {
      message = JSON.parse(message).message ?? message;
    } catch {}
    return message;
  };

  const loginMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/login", { loginId, pin: secret, companySlug });
      return await res.json();
    },
    onSuccess: (user) => {
      if (user?.twoFactorRequired) {
        setNeedsCode(true);
        setTimeout(() => codeRef.current?.focus(), 0);
        const offer: SignInOptions | null = user.passkey && passkeysSupported() ? user.passkey : null;
        setPasskey(offer);
        // Ask for it straight away. Some browsers want a tap first, which the button covers.
        if (offer) passkeyMutation.mutate(offer);
        return;
      }
      queryClient.setQueryData(["/api/auth/user"], user);
    },
    onError: (error: Error) => {
      toast({ title: "Login failed", description: readMessage(error), variant: "destructive" });
      setSecret("");
      secretRef.current?.focus();
    },
  });

  const codeMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/login/2fa", { code });
      return await res.json();
    },
    onSuccess: (user) => {
      queryClient.setQueryData(["/api/auth/user"], user);
    },
    onError: (error: Error) => {
      const message = readMessage(error);
      toast({ title: "Couldn't sign in", description: message, variant: "destructive" });
      setCode("");
      if (/timed out/i.test(message)) {
        setNeedsCode(false);
        setSecret("");
      } else {
        codeRef.current?.focus();
      }
    },
  });

  const passkeyMutation = useMutation({
    mutationFn: async (options: SignInOptions) => {
      const signed = await signInWithPasskey(options);
      if (!signed) return null; // cancelled, or the browser is waiting for a tap
      return await (await apiRequest("POST", "/api/auth/login/passkey", signed)).json();
    },
    onSuccess: (user) => {
      if (user) queryClient.setQueryData(["/api/auth/user"], user);
    },
    onError: (error: Error) => {
      toast({ title: "Couldn't sign in", description: readMessage(error), variant: "destructive" });
      setPasskey(null); // that challenge is used up
      codeRef.current?.focus();
    },
  });

  const canSubmit = loginId.length > 0 && secret.length >= 4 && !loginMutation.isPending;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (canSubmit) loginMutation.mutate();
  };

  const backToPassword = () => {
    setPasskey(null);
    setNeedsCode(false);
    setCode("");
    setSecret("");
  };

  const switchMode = () => {
    setPasswordMode(!passwordMode);
    setSecret("");
    setTimeout(() => secretRef.current?.focus(), 0);
  };

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="text-center">{companySlug ? "Employee Login" : "Owner Login"}</CardTitle>
      </CardHeader>
      <CardContent>
        {needsCode ? (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (code.trim().length >= 6 && !codeMutation.isPending) codeMutation.mutate();
            }}
            className="space-y-4"
          >
            {passkey && (
              <>
                <Button type="button" size="lg" className="w-full" disabled={passkeyMutation.isPending}
                  onClick={() => passkeyMutation.mutate(passkey)} data-testid="button-login-passkey">
                  <ScanFace className="h-5 w-5 mr-2" />
                  Use Face ID or passkey
                </Button>
                <p className="text-xs text-muted-foreground text-center">or use your code instead</p>
              </>
            )}
            <div className="space-y-2">
              <Label htmlFor="login-code">Code from your authenticator app</Label>
              <Input
                id="login-code"
                ref={codeRef}
                autoComplete="one-time-code"
                inputMode="text"
                maxLength={20}
                className="h-12 text-lg text-center tracking-widest"
                value={code}
                onChange={(e) => setCode(e.target.value)}
                data-testid="input-login-code"
              />
              <p className="text-xs text-muted-foreground text-center">
                Enter the 6-digit code, or one of your saved recovery codes if you don't have your phone.
              </p>
            </div>
            <Button type="submit" size="lg" className="w-full" disabled={code.trim().length < 6 || codeMutation.isPending} data-testid="button-login-code">
              {codeMutation.isPending ? "Checking..." : "Verify"}
            </Button>
            <button type="button" onClick={backToPassword} className="block mx-auto text-sm text-muted-foreground hover:text-primary hover:underline">
              Start over
            </button>
          </form>
        ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="login-id">Employee ID</Label>
            <Input
              id="login-id"
              autoFocus
              autoComplete="off"
              inputMode="numeric"
              maxLength={8}
              className="h-12 text-lg text-center tracking-widest"
              value={loginId}
              onChange={(e) => setLoginId(e.target.value.replace(/\D/g, ""))}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  secretRef.current?.focus();
                }
              }}
              data-testid="input-login-id"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="login-pin">{companySlug ? (passwordMode ? "Password" : "PIN") : "PIN or password"}</Label>
            <Input
              id="login-pin"
              ref={secretRef}
              type="password"
              autoComplete={passwordMode ? "current-password" : "off"}
              inputMode={passwordMode ? "text" : "numeric"}
              maxLength={passwordMode ? MAX_PASSWORD_LENGTH : MAX_PIN_LENGTH}
              className={passwordMode ? "h-12 text-lg" : "h-12 text-lg text-center tracking-widest"}
              value={secret}
              onChange={(e) => setSecret(passwordMode ? e.target.value : e.target.value.replace(/\D/g, ""))}
              data-testid="input-login-pin"
            />
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={!canSubmit} data-testid="button-login">
            {loginMutation.isPending ? "Signing in..." : "Sign In"}
          </Button>
          {companySlug && (
            <button
              type="button"
              onClick={switchMode}
              className="block mx-auto text-sm text-muted-foreground hover:text-primary hover:underline"
              data-testid="button-switch-login-mode"
            >
              {passwordMode ? "Use my PIN instead" : "Admin? Use a password instead"}
            </button>
          )}
        </form>
        )}
      </CardContent>
    </Card>
  );
}
