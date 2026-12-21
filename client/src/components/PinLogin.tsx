import { useState, useRef } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

const MAX_PIN_LENGTH = 5;

// Plain form fields so the keyboard, number pad, and phone keypads all work.
export default function PinLogin() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [loginId, setLoginId] = useState("");
  const [pin, setPin] = useState("");
  const pinRef = useRef<HTMLInputElement>(null);

  const loginMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("POST", "/api/auth/login", { loginId, pin });
      return await res.json();
    },
    onSuccess: (user) => {
      queryClient.setQueryData(["/api/auth/user"], user);
    },
    onError: (error: Error) => {
      let message = error.message.replace(/^\d+:\s*/, "");
      try {
        message = JSON.parse(message).message ?? message;
      } catch {}
      toast({ title: "Login failed", description: message, variant: "destructive" });
      setPin("");
      pinRef.current?.focus();
    },
  });

  const canSubmit = loginId.length > 0 && pin.length >= 4 && !loginMutation.isPending;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (canSubmit) loginMutation.mutate();
  };

  return (
    <Card className="w-full max-w-sm">
      <CardHeader>
        <CardTitle className="text-center">Employee Login</CardTitle>
      </CardHeader>
      <CardContent>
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
                  pinRef.current?.focus();
                }
              }}
              data-testid="input-login-id"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="login-pin">PIN</Label>
            <Input
              id="login-pin"
              ref={pinRef}
              type="password"
              autoComplete="off"
              inputMode="numeric"
              maxLength={MAX_PIN_LENGTH}
              className="h-12 text-lg text-center tracking-widest"
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              data-testid="input-login-pin"
            />
          </div>
          <Button type="submit" size="lg" className="w-full" disabled={!canSubmit} data-testid="button-login">
            {loginMutation.isPending ? "Signing in..." : "Sign In"}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
