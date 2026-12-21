import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useAuth } from "@/hooks/useAuth";
import { useToast } from "@/hooks/use-toast";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Settings as SettingsIcon, Users, Store as StoreIcon, FileText, Plus, Edit2, Trash2, Download } from "lucide-react";

type Role = "employee" | "manager" | "admin";

interface Employee {
  id: string;
  loginId: string;
  name: string;
  role: Role;
  active: boolean;
  storeId: number | null;
  storeName: string | null;
}

interface StoreRow {
  id: number;
  name: string;
  groupId: number | null;
  groupName: string | null;
  startingCash: string;
  tolerance: string;
  requireManagerApproval: boolean;
  googleSheetId: string | null;
}

interface Group {
  id: number;
  name: string;
}

interface Reconciliation {
  id: number;
  storeName: string | null;
  userName: string;
  createdAt: string;
  status: string;
  difference: string;
  isSubmitted: boolean;
}

const ROLE_BADGE: Record<Role, "destructive" | "default" | "secondary"> = {
  admin: "destructive",
  manager: "default",
  employee: "secondary",
};

function cleanError(error: Error): string {
  const text = error.message.replace(/^\d+:\s*/, "");
  try {
    const parsed = JSON.parse(text);
    return parsed.error ?? parsed.message ?? text;
  } catch {
    return text;
  }
}

// Downloads through the same logged-in request the rest of the app uses,
// so it works the same as the lists on screen.
async function downloadFile(url: string, fallbackName: string) {
  const res = await fetch(url, { credentials: "include" });
  if (!res.ok) {
    const text = await res.text();
    let message = text;
    try {
      const parsed = JSON.parse(text);
      message = parsed.error ?? parsed.message ?? text;
    } catch {}
    throw new Error(message || `Download failed (${res.status})`);
  }
  const disposition = res.headers.get("Content-Disposition") ?? "";
  const match = /filename=([^;]+)/.exec(disposition);
  const filename = match ? match[1].replace(/"/g, "") : fallbackName;
  const blob = await res.blob();
  const href = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = href;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(href);
}

// ---------------------------------------------------------------- Employees

const EMPTY_EMPLOYEE_FORM = {
  loginId: "",
  name: "",
  role: "employee" as Role,
  storeId: "none",
  pin: "",
  confirmPin: "",
  active: true,
};

function EmployeesTab({ isAdmin, myStoreId }: { isAdmin: boolean; myStoreId: number | null }) {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Employee | null>(null);
  const [form, setForm] = useState(EMPTY_EMPLOYEE_FORM);
  const [deleteTarget, setDeleteTarget] = useState<Employee | null>(null);

  const { data: employees, isLoading } = useQuery<Employee[]>({ queryKey: ["/api/employees"] });
  const { data: stores } = useQuery<StoreRow[]>({ queryKey: ["/api/stores"] });

  const invalidate = () => queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
  const onError = (error: Error) =>
    toast({ title: "Error", description: cleanError(error), variant: "destructive" });

  const toPayload = (data: typeof form) => ({
    loginId: data.loginId,
    name: data.name,
    role: data.role,
    storeId: isAdmin ? (data.storeId === "none" ? null : parseInt(data.storeId)) : myStoreId,
    ...(editing ? { active: data.active } : {}),
    ...(data.pin ? { pin: data.pin } : {}),
  });

  const saveMutation = useMutation({
    mutationFn: async (data: typeof form) => {
      const res = editing
        ? await apiRequest("PUT", `/api/employees/${editing.id}`, toPayload(data))
        : await apiRequest("POST", "/api/employees", toPayload(data));
      return await res.json();
    },
    onSuccess: () => {
      invalidate();
      toast({ title: editing ? "Employee updated" : "Employee added" });
      setFormOpen(false);
    },
    onError,
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: string) => {
      await apiRequest("DELETE", `/api/employees/${id}`);
    },
    onSuccess: () => {
      invalidate();
      toast({ title: "Employee removed" });
      setDeleteTarget(null);
    },
    onError,
  });

  const openAdd = () => {
    setEditing(null);
    setForm({ ...EMPTY_EMPLOYEE_FORM, storeId: myStoreId ? String(myStoreId) : "none" });
    setFormOpen(true);
  };

  const openEdit = (employee: Employee) => {
    setEditing(employee);
    setForm({
      loginId: employee.loginId,
      name: employee.name,
      role: employee.role,
      storeId: employee.storeId ? String(employee.storeId) : "none",
      pin: "",
      confirmPin: "",
      active: employee.active,
    });
    setFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\d{1,8}$/.test(form.loginId)) {
      toast({ title: "Employee ID must be 1-8 digits", variant: "destructive" });
      return;
    }
    if (!form.name.trim()) {
      toast({ title: "Name is required", variant: "destructive" });
      return;
    }
    if ((!editing || form.pin) && !/^\d{4,5}$/.test(form.pin)) {
      toast({ title: "PIN must be 4-5 digits", variant: "destructive" });
      return;
    }
    if (form.pin && form.pin !== form.confirmPin) {
      toast({ title: "PINs do not match", variant: "destructive" });
      return;
    }
    saveMutation.mutate(form);
  };

  // Managers can only manage regular employees at their own store.
  const canManage = (employee: Employee) => isAdmin || employee.role === "employee";

  return (
    <Card>
      <CardHeader>
        <div className="flex items-center justify-between">
          <CardTitle className="flex items-center gap-2">
            <Users className="h-5 w-5" />
            Employees
          </CardTitle>
          <Button onClick={openAdd} data-testid="button-add-employee">
            <Plus className="h-4 w-4 mr-2" />
            Add Employee
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        {isLoading && <p className="text-muted-foreground">Loading...</p>}
        <div className="space-y-3">
          {employees?.map((employee) => (
            <div key={employee.id} className="flex items-center justify-between p-4 border rounded-lg gap-4">
              <div className="flex items-center gap-4 min-w-0">
                <Avatar>
                  <AvatarFallback>
                    {employee.name.split(" ").map((n) => n[0]).join("").slice(0, 2).toUpperCase()}
                  </AvatarFallback>
                </Avatar>
                <div className="min-w-0">
                  <p className="font-medium truncate">{employee.name}</p>
                  <p className="text-sm text-muted-foreground">
                    ID {employee.loginId} · {employee.storeName ?? "No store"}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <Badge variant={ROLE_BADGE[employee.role]}>{employee.role}</Badge>
                <Badge variant={employee.active ? "secondary" : "outline"}>
                  {employee.active ? "active" : "inactive"}
                </Badge>
                {canManage(employee) && (
                  <>
                    <Button variant="outline" size="icon" onClick={() => openEdit(employee)} data-testid={`button-edit-${employee.id}`}>
                      <Edit2 className="h-4 w-4" />
                    </Button>
                    <Button variant="outline" size="icon" onClick={() => setDeleteTarget(employee)} data-testid={`button-delete-${employee.id}`}>
                      <Trash2 className="h-4 w-4" />
                    </Button>
                  </>
                )}
              </div>
            </div>
          ))}
          {employees?.length === 0 && (
            <p className="text-muted-foreground text-center py-4">No employees yet.</p>
          )}
        </div>
      </CardContent>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{editing ? "Edit Employee" : "Add Employee"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="grid grid-cols-3 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="employee-login-id">Employee ID</Label>
                  <Input
                    id="employee-login-id"
                    inputMode="numeric"
                    maxLength={8}
                    value={form.loginId}
                    onChange={(e) => setForm({ ...form, loginId: e.target.value.replace(/\D/g, "") })}
                    data-testid="input-employee-login-id"
                  />
                </div>
                <div className="space-y-2 col-span-2">
                  <Label htmlFor="employee-name">Name</Label>
                  <Input
                    id="employee-name"
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    data-testid="input-employee-name"
                  />
                </div>
              </div>
              {isAdmin && (
                <>
                  <div className="space-y-2">
                    <Label>Store</Label>
                    <Select value={form.storeId} onValueChange={(value) => setForm({ ...form, storeId: value })}>
                      <SelectTrigger data-testid="select-employee-store">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="none">No store</SelectItem>
                        {stores?.map((s) => (
                          <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label>Role</Label>
                    <Select value={form.role} onValueChange={(value: Role) => setForm({ ...form, role: value })}>
                      <SelectTrigger data-testid="select-employee-role">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="employee">Employee</SelectItem>
                        <SelectItem value="manager">Manager (sees their store's reports)</SelectItem>
                        <SelectItem value="admin">Admin (all stores)</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </>
              )}
              <div className="space-y-2">
                <Label htmlFor="employee-pin">
                  {editing ? "New PIN (leave blank to keep current)" : "PIN (4-5 digits)"}
                </Label>
                <Input
                  id="employee-pin"
                  type="password"
                  inputMode="numeric"
                  maxLength={5}
                  autoComplete="new-password"
                  value={form.pin}
                  onChange={(e) => setForm({ ...form, pin: e.target.value.replace(/\D/g, "") })}
                  data-testid="input-employee-pin"
                />
              </div>
              {form.pin && (
                <div className="space-y-2">
                  <Label htmlFor="employee-pin-confirm">Confirm PIN</Label>
                  <Input
                    id="employee-pin-confirm"
                    type="password"
                    inputMode="numeric"
                    maxLength={5}
                    autoComplete="new-password"
                    value={form.confirmPin}
                    onChange={(e) => setForm({ ...form, confirmPin: e.target.value.replace(/\D/g, "") })}
                    data-testid="input-employee-pin-confirm"
                  />
                </div>
              )}
              {editing && (
                <div className="flex items-center justify-between">
                  <Label htmlFor="employee-active">Active</Label>
                  <Switch
                    id="employee-active"
                    checked={form.active}
                    onCheckedChange={(checked) => setForm({ ...form, active: checked })}
                    data-testid="switch-employee-active"
                  />
                </div>
              )}
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending}>
                {editing ? "Save Changes" : "Add Employee"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {deleteTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              This permanently deletes their login. Past reconciliations they submitted are kept.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

// ------------------------------------------------------------------- Stores

const EMPTY_STORE_FORM = {
  name: "",
  groupId: "none",
  startingCash: "200.00",
  tolerance: "5.00",
  requireManagerApproval: true,
  googleSheetId: "",
};

function StoresTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<StoreRow | null>(null);
  const [form, setForm] = useState(EMPTY_STORE_FORM);
  const [deleteTarget, setDeleteTarget] = useState<StoreRow | null>(null);
  const [newGroup, setNewGroup] = useState("");

  const { data: stores, isLoading } = useQuery<StoreRow[]>({ queryKey: ["/api/stores"] });
  const { data: groups } = useQuery<Group[]>({ queryKey: ["/api/store-groups"] });

  const refresh = () => {
    queryClient.invalidateQueries({ queryKey: ["/api/stores"] });
    queryClient.invalidateQueries({ queryKey: ["/api/store-groups"] });
    queryClient.invalidateQueries({ queryKey: ["/api/employees"] });
  };
  const onError = (error: Error) =>
    toast({ title: "Error", description: cleanError(error), variant: "destructive" });

  const saveMutation = useMutation({
    mutationFn: async (data: typeof form) => {
      const payload = {
        name: data.name.trim(),
        groupId: data.groupId === "none" ? null : parseInt(data.groupId),
        startingCash: data.startingCash,
        tolerance: data.tolerance,
        requireManagerApproval: data.requireManagerApproval,
        googleSheetId: data.googleSheetId.trim() || null,
      };
      const res = editing
        ? await apiRequest("PUT", `/api/stores/${editing.id}`, payload)
        : await apiRequest("POST", "/api/stores", payload);
      return await res.json();
    },
    onSuccess: () => {
      refresh();
      toast({ title: editing ? "Store updated" : "Store added" });
      setFormOpen(false);
    },
    onError,
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/stores/${id}`);
    },
    onSuccess: () => {
      refresh();
      toast({ title: "Store removed" });
      setDeleteTarget(null);
    },
    onError: (error: Error) => {
      setDeleteTarget(null);
      onError(error);
    },
  });

  const addGroupMutation = useMutation({
    mutationFn: async (name: string) => {
      const res = await apiRequest("POST", "/api/store-groups", { name });
      return await res.json();
    },
    onSuccess: () => {
      refresh();
      setNewGroup("");
    },
    onError,
  });

  const deleteGroupMutation = useMutation({
    mutationFn: async (id: number) => {
      await apiRequest("DELETE", `/api/store-groups/${id}`);
    },
    onSuccess: refresh,
    onError,
  });

  const openAdd = () => {
    setEditing(null);
    setForm(EMPTY_STORE_FORM);
    setFormOpen(true);
  };

  const openEdit = (store: StoreRow) => {
    setEditing(store);
    setForm({
      name: store.name,
      groupId: store.groupId ? String(store.groupId) : "none",
      startingCash: store.startingCash,
      tolerance: store.tolerance,
      requireManagerApproval: store.requireManagerApproval,
      googleSheetId: store.googleSheetId ?? "",
    });
    setFormOpen(true);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast({ title: "Store name is required", variant: "destructive" });
      return;
    }
    saveMutation.mutate(form);
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <div className="flex items-center justify-between">
            <CardTitle className="flex items-center gap-2">
              <StoreIcon className="h-5 w-5" />
              Stores
            </CardTitle>
            <Button onClick={openAdd} data-testid="button-add-store">
              <Plus className="h-4 w-4 mr-2" />
              Add Store
            </Button>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          {isLoading && <p className="text-muted-foreground">Loading...</p>}
          {stores?.map((store) => (
            <div key={store.id} className="flex items-center justify-between p-4 border rounded-lg gap-4">
              <div className="min-w-0">
                <p className="font-medium">{store.name}</p>
                <p className="text-sm text-muted-foreground">
                  {store.groupName ? `Group: ${store.groupName} · ` : ""}
                  Starting cash ${parseFloat(store.startingCash).toFixed(2)} · Tolerance ${parseFloat(store.tolerance).toFixed(2)}
                  {store.googleSheetId ? " · Google Sheet linked" : ""}
                </p>
              </div>
              <div className="flex gap-2 shrink-0">
                <Button variant="outline" size="icon" onClick={() => openEdit(store)} data-testid={`button-edit-store-${store.id}`}>
                  <Edit2 className="h-4 w-4" />
                </Button>
                <Button variant="outline" size="icon" onClick={() => setDeleteTarget(store)} data-testid={`button-delete-store-${store.id}`}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ))}
          {stores?.length === 0 && <p className="text-muted-foreground text-center py-4">No stores yet.</p>}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Store Groups</CardTitle>
          <p className="text-sm text-muted-foreground">
            A group lets you export one Excel file with a tab for every store in it.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex flex-wrap gap-2">
            {groups?.map((group) => (
              <Badge key={group.id} variant="secondary" className="gap-2 py-1.5">
                {group.name}
                <button
                  type="button"
                  aria-label={`Delete group ${group.name}`}
                  className="hover:text-destructive"
                  onClick={() => deleteGroupMutation.mutate(group.id)}
                >
                  <Trash2 className="h-3 w-3" />
                </button>
              </Badge>
            ))}
            {groups?.length === 0 && <p className="text-sm text-muted-foreground">No groups yet.</p>}
          </div>
          <form
            className="flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              if (newGroup.trim()) addGroupMutation.mutate(newGroup.trim());
            }}
          >
            <Input
              placeholder="New group name"
              value={newGroup}
              onChange={(e) => setNewGroup(e.target.value)}
              data-testid="input-new-group"
            />
            <Button type="submit" variant="outline" disabled={addGroupMutation.isPending}>
              Add Group
            </Button>
          </form>
        </CardContent>
      </Card>

      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent>
          <form onSubmit={handleSubmit}>
            <DialogHeader>
              <DialogTitle>{editing ? "Edit Store" : "Add Store"}</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 py-4">
              <div className="space-y-2">
                <Label htmlFor="store-name">Store name</Label>
                <Input
                  id="store-name"
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  data-testid="input-store-name"
                />
              </div>
              <div className="space-y-2">
                <Label>Store group</Label>
                <Select value={form.groupId} onValueChange={(value) => setForm({ ...form, groupId: value })}>
                  <SelectTrigger data-testid="select-store-group">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No group</SelectItem>
                    {groups?.map((g) => (
                      <SelectItem key={g.id} value={String(g.id)}>{g.name}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="store-starting-cash">Starting cash ($)</Label>
                  <Input
                    id="store-starting-cash"
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.startingCash}
                    onChange={(e) => setForm({ ...form, startingCash: e.target.value })}
                    data-testid="input-store-starting-cash"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="store-tolerance">Tolerance ($)</Label>
                  <Input
                    id="store-tolerance"
                    type="number"
                    step="0.01"
                    min="0"
                    value={form.tolerance}
                    onChange={(e) => setForm({ ...form, tolerance: e.target.value })}
                    data-testid="input-store-tolerance"
                  />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="store-sheet">Google Sheet ID (optional)</Label>
                <Input
                  id="store-sheet"
                  value={form.googleSheetId}
                  onChange={(e) => setForm({ ...form, googleSheetId: e.target.value })}
                  data-testid="input-store-sheet"
                />
              </div>
              <div className="flex items-center justify-between">
                <Label htmlFor="store-approval">Require manager approval</Label>
                <Switch
                  id="store-approval"
                  checked={form.requireManagerApproval}
                  onCheckedChange={(checked) => setForm({ ...form, requireManagerApproval: checked })}
                />
              </div>
            </div>
            <DialogFooter>
              <Button type="button" variant="outline" onClick={() => setFormOpen(false)}>
                Cancel
              </Button>
              <Button type="submit" disabled={saveMutation.isPending} data-testid="button-save-store">
                {editing ? "Save Changes" : "Add Store"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <AlertDialog open={!!deleteTarget} onOpenChange={(open) => !open && setDeleteTarget(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove {deleteTarget?.name}?</AlertDialogTitle>
            <AlertDialogDescription>
              Past reconciliations keep this store's name. A store with employees assigned can't be removed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction onClick={() => deleteTarget && deleteMutation.mutate(deleteTarget.id)}>
              Delete
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

// --------------------------------------------------------- Company settings

function CompanyTab() {
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const { data: settings, isLoading } = useQuery<{ companyLogo?: string | null }>({ queryKey: ["/api/settings"] });
  const [logo, setLogo] = useState("");

  useEffect(() => {
    if (settings) setLogo(settings.companyLogo || "");
  }, [settings]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const res = await apiRequest("PUT", "/api/settings", { companyLogo: logo });
      return await res.json();
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/settings"] });
      toast({ title: "Saved" });
    },
    onError: (error: Error) => toast({ title: "Error", description: cleanError(error), variant: "destructive" }),
  });

  const handleLogoChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 2 * 1024 * 1024) {
      toast({ title: "File too large", description: "Please select an image under 2MB", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => setLogo(reader.result as string);
    reader.readAsDataURL(file);
  };

  if (isLoading) return <p className="text-muted-foreground">Loading...</p>;

  return (
    <Card>
      <CardHeader>
        <CardTitle>Company Logo</CardTitle>
        <p className="text-sm text-muted-foreground">Appears on PDF reports (max 2MB).</p>
      </CardHeader>
      <CardContent className="space-y-4">
        {logo ? (
          <div className="space-y-2">
            <img src={logo} alt="Company logo" className="max-h-24 object-contain border rounded p-2" />
            <Button type="button" variant="outline" size="sm" onClick={() => setLogo("")}>
              Remove Logo
            </Button>
          </div>
        ) : (
          <Input type="file" accept="image/*" onChange={handleLogoChange} data-testid="input-company-logo" />
        )}
        <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} data-testid="button-save-settings">
          {saveMutation.isPending ? "Saving..." : "Save"}
        </Button>
      </CardContent>
    </Card>
  );
}

// ------------------------------------------------------------------ Reports

function ReportsTab({ isAdmin }: { isAdmin: boolean }) {
  const { toast } = useToast();
  const [scope, setScope] = useState("all"); // "all" | "s:<storeId>" | "g:<groupId>"
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [downloading, setDownloading] = useState(false);

  const { data: stores } = useQuery<StoreRow[]>({ queryKey: ["/api/stores"] });
  const { data: groups } = useQuery<Group[]>({ queryKey: ["/api/store-groups"], enabled: isAdmin });

  const listUrl = scope.startsWith("s:")
    ? `/api/reconciliations?storeId=${scope.slice(2)}`
    : "/api/reconciliations";
  const { data: reconciliations, isLoading } = useQuery<Reconciliation[]>({ queryKey: [listUrl] });

  const run = async (url: string, fallback: string) => {
    setDownloading(true);
    try {
      await downloadFile(url, fallback);
    } catch (error: any) {
      toast({ title: "Download failed", description: cleanError(error), variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };

  const exportExcel = () => {
    const params = new URLSearchParams();
    if (scope.startsWith("s:")) params.set("storeId", scope.slice(2));
    if (scope.startsWith("g:")) params.set("groupId", scope.slice(2));
    if (from) params.set("from", from);
    if (to) params.set("to", to);
    run(`/api/export/excel?${params.toString()}`, "TillVerify-log.xlsx");
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <FileText className="h-5 w-5" />
          Reconciliation Reports
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-end gap-4 p-4 border rounded-lg bg-muted/30">
          {isAdmin && (
            <div className="space-y-2">
              <Label>Stores</Label>
              <Select value={scope} onValueChange={setScope}>
                <SelectTrigger className="w-56" data-testid="select-report-scope">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="all">All stores</SelectItem>
                  {groups?.map((g) => (
                    <SelectItem key={`g${g.id}`} value={`g:${g.id}`}>Group: {g.name}</SelectItem>
                  ))}
                  {stores?.map((s) => (
                    <SelectItem key={`s${s.id}`} value={`s:${s.id}`}>{s.name}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          )}
          <div className="space-y-2">
            <Label htmlFor="report-from">From</Label>
            <Input id="report-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="report-to">To</Label>
            <Input id="report-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <Button onClick={exportExcel} disabled={downloading} data-testid="button-export-all">
            <Download className="h-4 w-4 mr-2" />
            {downloading ? "Preparing..." : "Export to Excel (tab per store)"}
          </Button>
        </div>

        {isLoading && <p className="text-muted-foreground">Loading...</p>}
        {!isLoading && (!reconciliations || reconciliations.length === 0) && (
          <p className="text-muted-foreground text-center py-8">No reconciliations yet.</p>
        )}
        {reconciliations && reconciliations.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Store</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Difference</TableHead>
                <TableHead>Submitted</TableHead>
                <TableHead></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {reconciliations.map((r) => (
                <TableRow key={r.id}>
                  <TableCell>{new Date(r.createdAt).toLocaleString()}</TableCell>
                  <TableCell>{r.storeName ?? "-"}</TableCell>
                  <TableCell>{r.userName}</TableCell>
                  <TableCell className="capitalize">{r.status.replace("_", " ")}</TableCell>
                  <TableCell>${parseFloat(r.difference).toFixed(2)}</TableCell>
                  <TableCell>{r.isSubmitted ? "Yes" : "No"}</TableCell>
                  <TableCell>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() => run(`/api/reconciliations/${r.id}/pdf`, `reconciliation-${r.id}.pdf`)}
                    >
                      PDF
                    </Button>
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </CardContent>
    </Card>
  );
}

export default function AdminPanel() {
  const { user } = useAuth();
  const isAdmin = user?.role === "admin";

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <SettingsIcon className="h-5 w-5" />
            {isAdmin ? "Administration Panel" : `Manager Panel${user?.storeName ? ` · ${user.storeName}` : ""}`}
          </CardTitle>
        </CardHeader>
      </Card>

      <Tabs defaultValue="employees" className="space-y-4">
        <TabsList className={`grid w-full ${isAdmin ? "grid-cols-4" : "grid-cols-2"}`}>
          <TabsTrigger value="employees">Employees</TabsTrigger>
          {isAdmin && <TabsTrigger value="stores">Stores</TabsTrigger>}
          <TabsTrigger value="reports">Reports</TabsTrigger>
          {isAdmin && <TabsTrigger value="company">Company</TabsTrigger>}
        </TabsList>

        <TabsContent value="employees" className="space-y-4">
          <EmployeesTab isAdmin={isAdmin} myStoreId={user?.storeId ?? null} />
        </TabsContent>

        {isAdmin && (
          <TabsContent value="stores" className="space-y-4">
            <StoresTab />
          </TabsContent>
        )}

        <TabsContent value="reports" className="space-y-4">
          <ReportsTab isAdmin={isAdmin} />
        </TabsContent>

        {isAdmin && (
          <TabsContent value="company" className="space-y-4">
            <CompanyTab />
          </TabsContent>
        )}
      </Tabs>
    </div>
  );
}
