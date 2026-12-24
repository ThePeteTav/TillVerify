import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { queryClient } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Printer, Settings2, Vault } from "lucide-react";
import { isCompanyLevel } from "@shared/roles";
import { bigTotal, type SafeSettings } from "@shared/safe";
import type { SafeCount } from "@shared/schema";
import { SafeCountDialog, SafeNoteDialog, SafeSetupDialog, ChangeOrderDialog } from "./SafeDialogs";
import { money, withCompany } from "./shared";

export interface SafeStore {
  storeId: number;
  name: string;
  settings: SafeSettings;
  counts: (Omit<SafeCount, "createdAt"> & { createdAt: string })[];
  due: boolean;
}

export const safeKey = (companyId: number | null) => withCompany("/api/safe", companyId);

export const DAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

type Open = { kind: "count" | "order" | "setup"; storeId: number } | { kind: "note"; storeId: number; countId: number };

export default function SafeTab({ companyId }: { companyId: number | null }) {
  const { user } = useAuth();
  const key = safeKey(companyId);
  const { data: stores = [], isLoading } = useQuery<SafeStore[]>({ queryKey: [key] });
  const [open, setOpen] = useState<Open | null>(null);
  const canSetUp = isCompanyLevel(user?.role ?? "");
  const store = stores.find((s) => s.storeId === open?.storeId);

  const refresh = () => queryClient.invalidateQueries({ queryKey: [key] });
  const close = () => {
    setOpen(null);
    refresh();
  };

  return (
    <div className="space-y-4">
      {isLoading && <p className="text-muted-foreground">Loading...</p>}
      {!isLoading && stores.length === 0 && <p className="text-muted-foreground">There are no stores yet.</p>}
      {stores.map((s) => (
        <Card key={s.storeId} data-testid={`safe-${s.storeId}`}>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2">
                <Vault className="h-5 w-5" />
                {s.name}
                {s.due && <Badge className="bg-amber-500 hover:bg-amber-500">Count due</Badge>}
              </CardTitle>
              <p className="text-sm text-muted-foreground pt-1">
                The safe should hold {money(s.settings.amount)}. Count it every {DAYS[s.settings.countDay]}.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => setOpen({ kind: "count", storeId: s.storeId })} data-testid={`button-count-safe-${s.storeId}`}>
                Count the safe
              </Button>
              <Button variant="outline" disabled={!s.counts.length} title={s.counts.length ? undefined : "Count the safe first"}
                onClick={() => setOpen({ kind: "order", storeId: s.storeId })} data-testid={`button-change-order-${s.storeId}`}>
                <Printer className="h-4 w-4 mr-2" />
                Change order
              </Button>
              {canSetUp && (
                <Button variant="outline" onClick={() => setOpen({ kind: "setup", storeId: s.storeId })}
                  data-testid={`button-safe-setup-${s.storeId}`}>
                  <Settings2 className="h-4 w-4 mr-2" />
                  Change amount
                </Button>
              )}
            </div>
          </CardHeader>
          <CardContent className="space-y-2 text-sm">
            {!s.counts.length && <p className="text-muted-foreground">Not counted yet.</p>}
            {s.counts.map((c) => {
              const off = Number(c.total) - Number(c.expected);
              const mine = c.countedBy === user?.id;
              return (
                <div key={c.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t pt-2">
                  <span>{new Date(c.createdAt).toLocaleString()}</span>
                  <span className="text-muted-foreground">{c.countedByName}</span>
                  <span>{money(c.total)}</span>
                  {bigTotal(c.counts) > 0 && (
                    <span className="text-muted-foreground">({money(bigTotal(c.counts))} in $50s and $100s)</span>
                  )}
                  {Math.abs(off) < 0.005 ? (
                    <Badge className="bg-green-600 hover:bg-green-600">Matches</Badge>
                  ) : (
                    <Badge variant="destructive">{off < 0 ? "Short" : "Over"} {money(Math.abs(off))}</Badge>
                  )}
                  {c.note && <span className="break-words">{c.note}</span>}
                  {!c.note && Math.abs(off) >= 0.005 && (
                    <>
                      <span className="text-destructive">No reason given</span>
                      {(mine || canSetUp) && (
                        <Button variant="outline" size="sm" onClick={() => setOpen({ kind: "note", storeId: s.storeId, countId: c.id })}>
                          Add reason
                        </Button>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </CardContent>
        </Card>
      ))}

      {store && open?.kind === "count" && <SafeCountDialog store={store} onClose={close} />}
      {store && open?.kind === "order" && <ChangeOrderDialog store={store} onClose={close} />}
      {store && open?.kind === "setup" && <SafeSetupDialog store={store} onClose={close} />}
      {open?.kind === "note" && <SafeNoteDialog countId={open.countId} onClose={close} />}
    </div>
  );
}
