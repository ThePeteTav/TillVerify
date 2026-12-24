import { useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth, type Role } from "@/hooks/useAuth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { MAY_USE_PASSWORD, credentialProblem, isOwnerLevel, manageableRoles, seesWholeCompany } from "@shared/roles";
import { type Company, type EmployeeRow, type StoreRow, ROLE_LABELS, cleanError, withCompany } from "./shared";

const EMPTY = { loginId: "", name: "", email: "", role: "employee" as Role, storeIds: [] as number[], extraCompanyIds: [] as number[], pin: "", active: true };

export default function EmployeesTab({ companyId }: { companyId: number | null }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const [editing, setEditing] = useState<EmployeeRow | null>(null);
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(EMPTY);

  const employeesKey = withCompany("/api/employees", companyId);
  const { data: employees = [], isLoading } = useQuery<EmployeeRow[]>({ queryKey: [employeesKey] });
  const { data: stores = [] } = useQuery<StoreRow[]>({ queryKey: [withCompany("/api/stores", companyId)] });

  const isPlatform = user?.role === "admin";
  // Only the platform owner can send a Company Admin into other companies, so only they need the list.
  const { data: allCompanies = [] } = useQuery<Company[]>({ queryKey: ["/api/companies"], enabled: isPlatform });
  // Company Admins from another company who were assigned here show up too, but belong to their own company.
  const viewCompanyId = companyId ?? user?.company?.id ?? null;
  const isVisiting = (e: EmployeeRow) => e.companyId !== null && viewCompanyId !== null && e.companyId !== viewCompanyId;
  const isManager = user?.role === "manager";
  // Each level can only hand out the roles below it (the server enforces the same list).
  const allowedRoles = manageableRoles(user?.role ?? "");
  const roleChoices: Role[] = editing && !allowedRoles.includes(editing.role) ? [editing.role, ...allowedRoles] : allowedRoles;
  // Someone based in another company (even yourself) is edited there, or by the platform owner.
  const canChange = (e: EmployeeRow) =>
    isPlatform || (!isVisiting(e) && (e.id === user?.id || (allowedRoles.includes(e.role) && !e.extraCompanyIds?.length)));

  const refresh = () => queryClient.invalidateQueries({ queryKey: [employeesKey] });

  const startAdd = () => {
    setEditing(null);
    setForm({ ...EMPTY, storeIds: stores.length === 1 ? [stores[0].id] : [] });
    setOpen(true);
  };

  const startEdit = (e: EmployeeRow) => {
    setEditing(e);
    setForm({
      loginId: e.loginId, name: e.name, email: e.email ?? "", role: e.role, storeIds: e.stores.map((s) => s.id),
      extraCompanyIds: e.extraCompanyIds ?? [], pin: "", active: e.active,
    });
    setOpen(true);
  };

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = {
        loginId: form.loginId,
        name: form.name,
        role: form.role,
        storeIds: seesWholeCompany(form.role) ? [] : form.storeIds,
        active: form.active,
      };
      if (form.pin) body.pin = form.pin;
      // Work emails decide who receives messages, so only Company Admins and the owner set them.
      if (!isManager) body.email = form.email.trim();
      if (isPlatform) body.extraCompanyIds = seesWholeCompany(form.role) ? form.extraCompanyIds : [];
      if (editing) return (await apiRequest("PUT", `/api/employees/${editing.id}`, body)).json();
      if (companyId) body.companyId = companyId;
      return (await apiRequest("POST", "/api/employees", body)).json();
    },
    onSuccess: () => {
      refresh();
      setOpen(false);
      toast({ title: editing ? "Employee updated" : "Employee added" });
    },
    onError: (error: Error) => toast({ title: "Couldn't save", description: cleanError(error), variant: "destructive" }),
  });

  const resetTwoFactor = useMutation({
    mutationFn: async () => (await apiRequest("PUT", `/api/employees/${editing!.id}`, { resetTwoFactor: true })).json(),
    onSuccess: () => {
      refresh();
      setOpen(false);
      toast({ title: "Two-step login turned off for this person" });
    },
    onError: (error: Error) => toast({ title: "Couldn't reset", description: cleanError(error), variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => apiRequest("DELETE", `/api/employees/${id}`),
    onSuccess: () => {
      refresh();
      toast({ title: "Employee deleted" });
    },
    onError: (error: Error) => toast({ title: "Couldn't delete", description: cleanError(error), variant: "destructive" }),
  });

  const toggleStore = (id: number, on: boolean) =>
    setForm((f) => ({ ...f, storeIds: on ? [...f.storeIds, id] : f.storeIds.filter((s) => s !== id) }));

  const toggleCompany = (id: number, on: boolean) =>
    setForm((f) => ({ ...f, extraCompanyIds: on ? [...f.extraCompanyIds, id] : f.extraCompanyIds.filter((c) => c !== id) }));
  // The company this person belongs to; they can be given others, never their own twice.
  const homeCompanyId = editing ? editing.companyId : companyId;

  const editingSelf = editing?.id === user?.id;
  const editingOwner = editing?.role === "admin";
  // A PIN/password chosen for someone else is temporary.
  const temporary = !editingSelf;
  // Admins may use a password instead of a PIN, a company Owner must, everyone else uses a PIN.
  const passwordAllowed = MAY_USE_PASSWORD.includes(form.role);
  const passwordRequired = form.role === "owner";
  // Making someone the Owner means giving them a password now; their old PIN isn't enough.
  const becomingOwner = passwordRequired && editing?.role !== "owner";
  const secretOk = credentialProblem(form.role, form.pin) === null;
  const canSave =
    form.loginId.trim() &&
    form.name.trim() &&
    (editing && form.pin === "" && !becomingOwner ? true : secretOk) &&
    (seesWholeCompany(form.role) || editingOwner || form.storeIds.length > 0);

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <CardTitle>Employees</CardTitle>
        <Button onClick={startAdd} disabled={stores.length === 0 && !isPlatform} data-testid="button-add-employee">
          <Plus className="h-4 w-4 mr-2" />
          Add Employee
        </Button>
      </CardHeader>
      <CardContent>
        {stores.length === 0 && (
          <p className="text-sm text-muted-foreground mb-4">There are no stores yet, so there's nowhere to put an employee.</p>
        )}
        {isLoading ? (
          <p className="text-muted-foreground">Loading...</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>ID</TableHead>
                <TableHead>Name</TableHead>
                <TableHead>Role</TableHead>
                <TableHead>Stores</TableHead>
                <TableHead>Status</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {employees.map((e) => (
                <TableRow key={e.id} data-testid={`row-employee-${e.loginId}`}>
                  <TableCell className="font-mono">{e.loginId}</TableCell>
                  <TableCell>
                    {e.name}
                    {!isManager && (e.role === "manager" || e.role === "owner") && !e.email && <div className="text-xs text-destructive">No work email (gets no messages)</div>}
                    {isVisiting(e) && (
                      <div className="text-xs text-muted-foreground">
                        {e.role === "owner" ? "Based in" : "Visiting from"} {e.companyName ?? "another company"}
                      </div>
                    )}
                  </TableCell>
                  <TableCell><Badge variant="secondary">{ROLE_LABELS[e.role]}</Badge></TableCell>
                  <TableCell>
                    {seesWholeCompany(e.role) || e.role === "admin"
                      ? <span className="text-muted-foreground">
                          {e.role === "admin" ? "—" : "All stores"}
                          {(e.extraCompanyIds?.length ?? 0) > 0 && ` · also in ${e.extraCompanyIds.length} other ${e.extraCompanyIds.length === 1 ? "company" : "companies"}`}
                        </span>
                      : e.stores.map((s) => s.name).join(", ") || <span className="text-destructive">None</span>}
                  </TableCell>
                  <TableCell>
                    {e.active ? "Active" : <span className="text-muted-foreground">Inactive</span>}
                    {e.active && e.mustChangePin && <div className="text-xs text-muted-foreground">Temporary PIN/password</div>}
                  </TableCell>
                  <TableCell className="text-right space-x-1">
                    {canChange(e) && (
                      <Button variant="ghost" size="icon" onClick={() => startEdit(e)} data-testid={`button-edit-employee-${e.loginId}`}>
                        <Pencil className="h-4 w-4" />
                      </Button>
                    )}
                    {e.id !== user?.id && e.role !== "admin" && !isVisiting(e) && canChange(e) && (
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => { if (confirm(`Delete ${e.name}? This can't be undone.`)) deleteMutation.mutate(e.id); }}
                        data-testid={`button-delete-employee-${e.loginId}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </TableCell>
                </TableRow>
              ))}
              {employees.length === 0 && (
                <TableRow><TableCell colSpan={6} className="text-center text-muted-foreground">No employees yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>{editing ? "Edit Employee" : "Add Employee"}</DialogTitle>
          </DialogHeader>
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label htmlFor="emp-id">Employee ID</Label>
                <Input
                  id="emp-id"
                  inputMode="numeric"
                  maxLength={8}
                  value={form.loginId}
                  onChange={(e) => setForm({ ...form, loginId: e.target.value.replace(/\D/g, "") })}
                  data-testid="input-employee-id"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="emp-pin">
                  {temporary ? (editing ? "New temporary " : "Temporary ") : "New "}
                  {passwordRequired ? (temporary ? "password" : "Password") : passwordAllowed ? "PIN or password" : "PIN (4-5 digits)"}
                  {editing && !becomingOwner ? " (leave blank to keep)" : ""}
                </Label>
                <Input
                  id="emp-pin"
                  inputMode={passwordAllowed ? "text" : "numeric"}
                  maxLength={passwordAllowed ? 72 : 5}
                  autoComplete="new-password"
                  type={passwordAllowed ? "password" : "text"}
                  value={form.pin}
                  onChange={(e) => setForm({ ...form, pin: passwordAllowed ? e.target.value : e.target.value.replace(/\D/g, "") })}
                  data-testid="input-employee-pin"
                />
                {passwordAllowed && (
                  <p className="text-xs text-muted-foreground">
                    {passwordRequired ? "12 or more characters." : "A 4-5 digit PIN, or a password of 12+ characters (safer)."}
                  </p>
                )}
                {temporary && (
                  <p className="text-xs text-muted-foreground">They choose their own the first time they sign in.</p>
                )}
              </div>
            </div>
            <div className="space-y-2">
              <Label htmlFor="emp-name">Name</Label>
              <Input id="emp-name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} data-testid="input-employee-name" />
            </div>
            {!isManager && ["manager", "company_admin", "owner"].includes(form.role) && (
              <div className="space-y-2">
                <Label htmlFor="emp-email">Work email (for Teams or Slack messages)</Label>
                <Input id="emp-email" type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} data-testid="input-employee-email" />
              </div>
            )}
            {!editingOwner && (
              <div className="space-y-2">
                <Label>Role</Label>
                <Select
                  value={form.role}
                  onValueChange={(v) => setForm({ ...form, role: v as Role })}
                  disabled={editingSelf || (isManager && !!editing)}
                >
                  <SelectTrigger data-testid="select-employee-role"><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {roleChoices.map((r) => <SelectItem key={r} value={r}>{ROLE_LABELS[r]}</SelectItem>)}
                  </SelectContent>
                </Select>
                {form.role === "company_admin" && (
                  <p className="text-xs text-muted-foreground">Company admins can see and manage every store in the company.</p>
                )}
                {form.role === "owner" && (
                  <p className="text-xs text-muted-foreground">
                    Each company has one. Controls everything in it except adding or removing stores, and has to turn on
                    two-step login at first sign-in.
                  </p>
                )}
              </div>
            )}
            {!editingOwner && !seesWholeCompany(form.role) && (
              <div className="space-y-2">
                <Label>Works at (pick one or more)</Label>
                <div className="border rounded-md divide-y max-h-48 overflow-y-auto">
                  {stores.map((s) => (
                    <label key={s.id} className="flex items-center gap-3 p-2 cursor-pointer">
                      <Checkbox
                        checked={form.storeIds.includes(s.id)}
                        onCheckedChange={(v) => toggleStore(s.id, v === true)}
                        data-testid={`checkbox-store-${s.id}`}
                      />
                      <span>{s.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {isPlatform && seesWholeCompany(form.role) && !editingOwner && allCompanies.filter((c) => c.id !== homeCompanyId).length > 0 && (
              <div className="space-y-2">
                <Label>{form.role === "owner" ? "Also owns these companies" : "Also works in these companies"}</Label>
                <p className="text-xs text-muted-foreground">
                  They sign in with the same ID and PIN/password on each company's login page, and can switch between them.
                  The ID must not already be used by someone in those companies.
                </p>
                <div className="border rounded-md divide-y max-h-40 overflow-y-auto">
                  {allCompanies.filter((c) => c.id !== homeCompanyId).map((c) => (
                    <label key={c.id} className="flex items-center gap-3 p-2 cursor-pointer">
                      <Checkbox
                        checked={form.extraCompanyIds.includes(c.id)}
                        onCheckedChange={(v) => toggleCompany(c.id, v === true)}
                        data-testid={`checkbox-company-${c.slug}`}
                      />
                      <span>{c.name}</span>
                    </label>
                  ))}
                </div>
              </div>
            )}
            {editing?.totpEnabled && isOwnerLevel(user?.role ?? "") && !editingSelf && (
              <div className="rounded-md border p-3 space-y-2">
                <p className="text-sm">Two-step login is on for this person. If they lost their phone and recovery codes, you can turn it off so they can set it up again.</p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => { if (confirm(`Turn off two-step login for ${editing.name}?`)) resetTwoFactor.mutate(); }}
                  data-testid="button-reset-2fa"
                >
                  Reset two-step login
                </Button>
              </div>
            )}
            {editing && !editingSelf && !editingOwner && (
              <label className="flex items-center gap-3 cursor-pointer">
                <Checkbox checked={form.active} onCheckedChange={(v) => setForm({ ...form, active: v === true })} />
                <span className="text-sm">Active (can log in)</span>
              </label>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => saveMutation.mutate()} disabled={!canSave || saveMutation.isPending} data-testid="button-save-employee">
              {saveMutation.isPending ? "Saving..." : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}
