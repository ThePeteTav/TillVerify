import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { ScanFace, Trash2 } from "lucide-react";
import { createPasskey, deviceName, passkeysSupported, type SetupOptions } from "@/lib/passkey";
import { cleanError } from "@/components/admin/shared";

interface SavedPasskey {
  id: number;
  name: string;
  createdAt: string;
  lastUsedAt: string | null;
  worksHere: boolean;
}

const KEY = "/api/auth/passkeys";

// Shown under two-step login: the passkeys that can be used instead of the code.
export default function Passkeys() {
  const { toast } = useToast();
  const { data: saved = [] } = useQuery<SavedPasskey[]>({ queryKey: [KEY] });
  const [asking, setAsking] = useState(false);
  const [current, setCurrent] = useState("");
  const [options, setOptions] = useState<SetupOptions | null>(null);

  const refresh = () => queryClient.invalidateQueries({ queryKey: [KEY] });
  const fail = (title: string) => (e: Error) => toast({ title, description: cleanError(e), variant: "destructive" });
  const stop = () => {
    setAsking(false);
    setCurrent("");
    setOptions(null);
  };

  const start = useMutation({
    mutationFn: async () => (await apiRequest("POST", `${KEY}/options`, { current })).json(),
    onSuccess: (o: SetupOptions) => {
      setCurrent("");
      setOptions(o);
    },
    onError: fail("Couldn't start"),
  });

  // Its own button press: browsers only show the Face ID prompt right after a tap.
  const create = useMutation({
    mutationFn: async () => {
      const passkey = await createPasskey(options!);
      if (!passkey) return false;
      await apiRequest("POST", KEY, { ...passkey, name: deviceName() });
      return true;
    },
    onSuccess: (added) => {
      if (!added) return; // cancelled; they can press the button again
      stop();
      refresh();
      toast({ title: "Passkey added", description: "Next time, use it instead of the code." });
    },
    onError: (e: Error) => {
      stop();
      fail("Couldn't add the passkey")(e);
    },
  });

  const remove = useMutation({
    mutationFn: async (id: number) => apiRequest("DELETE", `${KEY}/${id}`),
    onSuccess: refresh,
    onError: fail("Couldn't remove it"),
  });

  return (
    <div className="space-y-2 rounded-md border p-3" data-testid="passkeys">
      <div className="flex items-center gap-2 text-sm font-medium">
        <ScanFace className="h-4 w-4" />
        Face ID or passkey
      </div>
      <p className="text-sm text-muted-foreground">
        Use your face, fingerprint or device PIN instead of typing the code. Add one on each device you sign in from.
      </p>

      {saved.map((k) => (
        <div key={k.id} className="flex items-center justify-between gap-2 border-t pt-2 text-sm">
          <div>
            <div>{k.name}</div>
            <div className="text-xs text-muted-foreground">
              Added {new Date(k.createdAt).toLocaleDateString()}
              {k.lastUsedAt ? `, last used ${new Date(k.lastUsedAt).toLocaleDateString()}` : ""}
              {!k.worksHere && ". Made for a different web address."}
            </div>
          </div>
          <Button type="button" variant="ghost" size="icon" aria-label={`Remove passkey ${k.name}`} title="Remove"
            disabled={remove.isPending}
            onClick={() => { if (confirm(`Remove the passkey "${k.name}"?`)) remove.mutate(k.id); }}>
            <Trash2 className="h-4 w-4" />
          </Button>
        </div>
      ))}

      {!passkeysSupported() ? (
        <p className="text-sm text-muted-foreground">This browser can't use passkeys.</p>
      ) : options ? (
        <div className="flex gap-2">
          <Button type="button" onClick={() => create.mutate()} disabled={create.isPending} data-testid="button-passkey-create">
            {create.isPending ? "Waiting for your device..." : "Create passkey now"}
          </Button>
          <Button type="button" variant="outline" onClick={stop}>Cancel</Button>
        </div>
      ) : asking ? (
        <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); if (current && !start.isPending) start.mutate(); }}>
          <Label htmlFor="pk-current">Enter your current PIN or password to continue</Label>
          <Input id="pk-current" type="password" autoComplete="current-password" autoFocus maxLength={200} value={current}
            onChange={(e) => setCurrent(e.target.value)} data-testid="input-passkey-current" />
          <div className="flex gap-2">
            <Button type="submit" disabled={!current || start.isPending} data-testid="button-passkey-continue">Continue</Button>
            <Button type="button" variant="outline" onClick={stop}>Cancel</Button>
          </div>
        </form>
      ) : (
        <Button type="button" variant="outline" onClick={() => setAsking(true)} data-testid="button-passkey-add">
          Add a passkey on this device
        </Button>
      )}
    </div>
  );
}
