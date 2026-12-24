import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Pause, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { isCompanyLevel } from "@shared/roles";
import { type StoreRow, cleanError, money, withCompany } from "./shared";

const EMPTY = { name: "", startingCash: "", tolerance: "", requireManagerApproval: true, googleSheetId: "", openDays: [1, 2, 3, 4, 5] };
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function StoresTab({ companyId }: { companyId: number | null }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [editing, setEditing] = useState<StoreRow | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);

  // Stores are what a company pays for, so only the platform owner adds or removes them.
  const isOwner = user?.role === "admin";
  const canEdit = isCompanyLevel(user?.role ?? "");

  const storesKey = withCompany("/api/stores", companyId);
  const { data: stores = [], isLoading } = useQuery<StoreRow[]>({ queryKey: [storesKey] });
  const refresh = () => queryClient.invalidateQueries({ queryKey: [storesKey] });

  const startAdd = () => {
    setEditing(null);
    setForm({ ...EMPTY, startingCash: "200", tolerance: "5" });
    setOpen(true);
  };

  const startEdit = (s: StoreRow) => {
    setEditing(s);
    setForm({
      name: s.name,
      startingCash: s.startingCash,
      tolerance: s.tolerance,
      requireManagerApproval: s.requireManagerApproval,
      googleSheetId: s.googleSheetId ?? "",
      openDays: s.openDays,
    });
    setOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body = {
        name: form.name,
        startingCash: form.startingCash,
        tolerance: form.tolerance,
        requireManagerApproval: form.requireManagerApproval,
        googleSheetId: form.googleSheetId.trim() || null,
        openDays: form.openDays,
      };
      if (editing) return (await apiRequest("PUT", `/api/stores/${editing.id}`, body)).json();
      return (await apiRequest("POST", "/api/stores", { ...body, companyId })).json();
    },
    onSuccess: () => {
      refresh();
      queryClient.invalidateQueries({ queryKey: ["/api/my-stores"] });
      setOpen(false);
      toast({ title: editing ? "Store updated" : "Store added" });
    },
    onError: (error: Error) => toast({ title: "Couldn't save", description: cleanError(error), variant: "destructive" }),
  });

  const pauseMutation = useMutation({
    mutationFn: async (s: StoreRow) => apiRequest("PUT", `/api/stores/${s.id}/paused`, { paused: !s.pausedAt }),
    onSuccess: (_res, s) => {
      refresh();
      toast({ title: s.pausedAt ? `${s.name} is running again` : `${s.name} is paused` });
    },
    onError: (error: Error) => toast({ title: "Couldn't change it", description: cleanError(error), variant: "destructive" }),
  });

  const togglePause = (s: StoreRow) => {
    const question = s.pausedAt
      ? `Resume ${s.name}? Its staff can use it again right away.`
      : `Pause ${s.name}? Nobody at the company can count, view or export this store until you resume it. Nothing is deleted.`;
    if (confirm(question)) pauseMutation.mutate(s);
  };

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => apiRequest("DELETE", `/api/stores/${id}`),
    onSuccess: () => {
      refresh();
      toast({ title: "Store deleted" });
    },
    onError: (error: Error) => toast({ title: "Couldn't delete", description: cleanError(error), variant: "destructive" }),
  });

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <CardTitle>Stores</CardTitle>
        {isOwner && (
          <Button onClick={startAdd} disabled={!companyId} data-testid="button-add-store">
            <Plus className="h-4 w-4 mr-2" />
            Add Store
          </Button>
        )}
      </CardHeader>
      <CardContent className="space-y-4">
        {!isOwner && (
          <p className="text-sm text-muted-foreground">Need another store added? Contact TillVerify to add it to your plan.</p>
        )}
        {isLoading ? (
          <p className="text-muted-foreground">Loading...</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Store</TableHead>
                <TableHead>Starting Cash</TableHead>
                <TableHead>Flag if off by more than</TableHead>
                <TableHead>Google Sheet</TableHead>
                {canEdit && <TableHead className="text-right">Actions</TableHead>}
              </TableRow>
            </TableHeader>
            <TableBody>
              {stores.map((s) => (
                <TableRow key={s.id} data-testid={`row-store-${s.id}`}>
                  <TableCell className="font-medium">
                    {s.name}
                    {s.pausedAt && <Badge variant="destructive" className="ml-2">Paused</Badge>}
                  </TableCell>
                  <TableCell>{money(s.startingCash)}</TableCell>
                  <TableCell>{money(s.tolerance)}</TableCell>
                  <TableCell>{s.googleSheetId ? "Connected" : <span className="text-muted-foreground">Not set</span>}</TableCell>
                  {canEdit && (
                    <TableCell className="text-right space-x-1">
                      {(isOwner || !s.pausedAt) && (
                        <Button variant="ghost" size="icon" title="Edit" onClick={() => startEdit(s)} data-testid={`button-edit-store-${s.id}`}>
                          <Pencil className="h-4 w-4" />
                        </Button>
                      )}
                      {isOwner && (
                        <Button variant="ghost" size="icon" title={s.pausedAt ? "Resume" : "Pause"}
                          aria-label={s.pausedAt ? `Resume ${s.name}` : `Pause ${s.name}`}
                          disabled={pauseMutation.isPending} onClick={() => togglePause(s)} data-testid={`button-pause-store-${s.id}`}>
                          {s.pausedAt ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}
                        </Button>
                      )}
                      {isOwner && (
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => { if (confirm(`Delete ${s.name}? This can't be undone.`)) deleteMutation.mutate(s.id); }}
                          data-testid={`button-delete-store-${s.id}`}
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </TableCell>
                  )}
                </TableRow>
              ))}
              {stores.length === 0 && (
                <TableRow><TableCell colSpan={5} className="text-center text-muted-foreground">No stores yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Store" : "Add Store"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="store-name">Store name</Label>
              <Input id="store-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="input-store-name" />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="store-cash">Starting cash ($)</Label>
                <Input id="store-cash" inputMode="decimal" value={form.startingCash} onChange={(e) => setForm({ ...form, startingCash: e.target.value })} data-testid="input-store-starting-cash" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="store-tol">Flag for manager if off by more than ($)</Label>
                <Input id="store-tol" inputMode="decimal" value={form.tolerance} onChange={(e) => setForm({ ...form, tolerance: e.target.value })} data-testid="input-store-tolerance" />
              </div>
            </div>
            <div className="space-y-2">
              <Label>Open days (used for reminders and missing-close alerts)</Label>
              <div className="flex flex-wrap gap-3">
                {DAYS.map((day, i) => (
                  <label key={day} className="flex items-center gap-1 cursor-pointer">
                    <Checkbox
                      checked={form.openDays.includes(i)}
                      onCheckedChange={(v) => setForm({ ...form, openDays: v === true ? [...form.openDays, i].sort() : form.openDays.filter((d) => d !== i) })}
                      data-testid={`checkbox-day-${i}`}
                    />
                    <span className="text-sm">{day}</span>
                  </label>
                ))}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="store-sheet">Google Sheet ID (optional)</Label>
              <Input id="store-sheet" value={form.googleSheetId} onChange={(e) => setForm({ ...form, googleSheetId: e.target.value })} data-testid="input-store-sheet" />
            </div>
            <label className="flex items-center gap-3 cursor-pointer">
              <Checkbox
                checked={form.requireManagerApproval}
                onCheckedChange={(v) => setForm({ ...form, requireManagerApproval: v === true })}
              />
              <span className="text-sm">Require a manager to verify each deposit</span>
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => saveMutation.mutate()} disabled={!form.name.trim() || saveMutation.isPending} data-testid="button-save-store">
              {saveMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
