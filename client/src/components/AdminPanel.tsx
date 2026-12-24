import { useEffect, useState } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { applyBrand } from "@/lib/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { ArrowLeft, Building2, ListChecks, Pause, Play, Plus, Trash2 } from "lucide-react";
import { SETUP_STEPS } from "@shared/setup";
import SetupGuide, { setupKey, type SetupProgress } from "./admin/SetupGuide";
import { credentialProblem, isCompanyLevel } from "@shared/roles";
import EmployeesTab from "./admin/EmployeesTab";
import StoresTab from "./admin/StoresTab";
import ReportsTab from "./admin/ReportsTab";
import SafeTab, { safeKey, type SafeStore } from "./admin/SafeTab";
import CompanyTab from "./admin/CompanyTab";
import NotificationsTab from "./admin/NotificationsTab";
import ReviewTab, { reviewKey } from "./admin/ReviewTab";
import LoginLinkButtons from "./admin/LoginLinkButtons";
import Inquiries from "./admin/Inquiries";
import { type Company, cleanError, loginLink } from "./admin/shared";

// The platform owner (you) first picks which company to work on, then digs in.
// Company admins and managers go straight into their own company.

function CompanyPicker({ onPick }: { onPick: (c: Company) => void }) {
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [slugTouched, setSlugTouched] = useState(false);
  const NO_OWNER = { name: "", loginId: "", email: "", pin: "" };
  const [owner, setOwner] = useState(NO_OWNER);
  // Leave the Owner blank to add one later; once any box is filled, all but the email are needed.
  const addingOwner = Object.values(owner).some((v) => v.trim());
  const ownerReady =
    !addingOwner || (!!owner.name.trim() && !!owner.loginId && credentialProblem("owner", owner.pin) === null);

  const { data: companies = [], isLoading } = useQuery<Company[]>({ queryKey: ["/api/companies"] });

  const createMutation = useMutation({
    mutationFn: async () =>
      (await apiRequest("POST", "/api/companies", { name, slug, ...(addingOwner ? { owner } : {}) })).json() as Promise<Company>,
    onSuccess: (c) => {
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      setOpen(false);
      setName("");
      setSlug("");
      setSlugTouched(false);
      setOwner(NO_OWNER);
      toast({ title: "Company added" });
      onPick(c);
    },
    onError: (error: Error) => toast({ title: "Couldn't add company", description: cleanError(error), variant: "destructive" }),
  });

  const deleteMutation = useMutation({
    mutationFn: async (id: number) => apiRequest("DELETE", `/api/companies/${id}`),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      toast({ title: "Company deleted" });
    },
    onError: (error: Error) => toast({ title: "Couldn't delete", description: cleanError(error), variant: "destructive" }),
  });

  const pauseMutation = useMutation({
    mutationFn: async (c: Company) => apiRequest("PUT", `/api/companies/${c.id}/paused`, { paused: !c.paused }),
    onSuccess: (_res, c) => {
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      toast({ title: c.paused ? `${c.name} is running again` : `${c.name} is paused` });
    },
    onError: (error: Error) => toast({ title: "Couldn't change it", description: cleanError(error), variant: "destructive" }),
  });

  const togglePause = (c: Company) => {
    const question = c.paused
      ? `Resume ${c.name}? Everyone there can sign in again right away.`
      : `Pause ${c.name}? Nobody there can sign in or use TillVerify, and their messages stop, until you resume it. Nothing is deleted.`;
    if (confirm(question)) pauseMutation.mutate(c);
  };

  const slugify = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "");

  return (
    <Card>
      <CardHeader className="flex flex-row items-center justify-between gap-4">
        <CardTitle>Companies</CardTitle>
        <Button onClick={() => setOpen(true)} data-testid="button-add-company">
          <Plus className="h-4 w-4 mr-2" />
          Add Company
        </Button>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading && <p className="text-muted-foreground">Loading...</p>}
        {!isLoading && companies.length === 0 && (
          <p className="text-muted-foreground">No companies yet. Add your first one to get started.</p>
        )}
        {companies.map((c) => (
          <div key={c.id} className="border rounded-md p-4 space-y-3" data-testid={`company-${c.slug}`}>
            <div className="flex flex-wrap items-center justify-between gap-4">
              <button className="flex items-center gap-3 text-left flex-1" onClick={() => onPick(c)} data-testid={`button-open-company-${c.slug}`}>
                {c.logo ? (
                  <img src={c.logo} alt="" className="h-10 w-10 object-contain" />
                ) : (
                  <Building2 className="h-10 w-10 p-2 text-muted-foreground" />
                )}
                <div className="font-medium">{c.name}</div>
                {c.paused && <Badge variant="destructive">Paused</Badge>}
              </button>
              <Button onClick={() => onPick(c)}>Manage</Button>
              <Button variant="outline" disabled={pauseMutation.isPending} onClick={() => togglePause(c)}
                data-testid={`button-pause-company-${c.slug}`}>
                {c.paused ? <Play className="h-4 w-4 mr-2" /> : <Pause className="h-4 w-4 mr-2" />}
                {c.paused ? "Resume" : "Pause"}
              </Button>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => { if (confirm(`Delete ${c.name}? It must have no stores or employees.`)) deleteMutation.mutate(c.id); }}
                data-testid={`button-delete-company-${c.slug}`}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs text-muted-foreground font-mono select-all break-all">{loginLink(c.slug)}</span>
              <LoginLinkButtons slug={c.slug} />
            </div>
          </div>
        ))}
      </CardContent>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle>Add Company</DialogTitle>
            <DialogDescription>Each company gets its own login page, logo and colors.</DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="new-co-name">Company name</Label>
              <Input
                id="new-co-name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (!slugTouched) setSlug(slugify(e.target.value));
                }}
                data-testid="input-new-company-name"
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="new-co-slug">Link name</Label>
              <Input
                id="new-co-slug"
                value={slug}
                onChange={(e) => { setSlugTouched(true); setSlug(slugify(e.target.value)); }}
                data-testid="input-new-company-slug"
              />
              <p className="text-xs text-muted-foreground font-mono">{loginLink(slug || "…")}</p>
            </div>
            <div className="border-t pt-4 space-y-3">
              <div>
                <p className="font-medium">Owner</p>
                <p className="text-xs text-muted-foreground">
                  Runs everything in the company except adding or removing stores. You can leave this blank and add one later.
                  If they already own another company here, leave it blank and tick this company on their employee record.
                </p>
              </div>
              <div className="space-y-2">
                <Label htmlFor="owner-name">Name</Label>
                <Input id="owner-name" value={owner.name} onChange={(e) => setOwner({ ...owner, name: e.target.value })}
                  data-testid="input-owner-name" />
              </div>
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="owner-id">Employee ID</Label>
                  <Input id="owner-id" inputMode="numeric" maxLength={8} value={owner.loginId}
                    onChange={(e) => setOwner({ ...owner, loginId: e.target.value.replace(/\D/g, "") })} data-testid="input-owner-id" />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="owner-password">Temporary password (12+ characters)</Label>
                  <Input id="owner-password" type="password" autoComplete="new-password" maxLength={72} value={owner.pin}
                    onChange={(e) => setOwner({ ...owner, pin: e.target.value })} data-testid="input-owner-password" />
                </div>
              </div>
              <div className="space-y-2">
                <Label htmlFor="owner-email">Work email (for void notices)</Label>
                <Input id="owner-email" type="email" value={owner.email}
                  onChange={(e) => setOwner({ ...owner, email: e.target.value })} data-testid="input-owner-email" />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setOpen(false)}>Cancel</Button>
            <Button onClick={() => createMutation.mutate()} disabled={!name.trim() || !slug || !ownerReady || createMutation.isPending} data-testid="button-save-company-new">
              {createMutation.isPending ? "Adding..." : "Add Company"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

function CompanyWorkspace({ company, backToList, startTab }: { company: Company; backToList?: () => void; startTab?: "review" | "safe" }) {
  const { user } = useAuth();
  const role = user?.role;
  const isOwner = role === "admin";
  const canSeeCompanyTab = isCompanyLevel(role ?? "");
  // The owner browses any company; everyone else is already scoped to theirs on the server.
  const companyId = isOwner ? company.id : null;

  // Preview the company's colors while the platform owner is inside it.
  useEffect(() => {
    if (!isOwner) return;
    applyBrand(company.primaryColor);
    return () => applyBrand(null);
  }, [isOwner, company.primaryColor]);

  const { data: pending = [] } = useQuery<unknown[]>({ queryKey: [reviewKey(companyId)] });
  const [tab, setTab] = useState<string>(startTab ?? (isOwner ? "employees" : "review"));
  const { data: safes = [] } = useQuery<SafeStore[]>({ queryKey: [safeKey(companyId)] });
  const safesDue = safes.filter((s) => s.due).length;
  const [guide, setGuide] = useState(false);
  const { data: setup } = useQuery<SetupProgress>({ queryKey: [setupKey(companyId)], enabled: canSeeCompanyTab });

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center gap-4">
        {backToList && (
          <Button variant="outline" onClick={backToList} data-testid="button-back-to-companies">
            <ArrowLeft className="h-4 w-4 mr-2" />
            All companies
          </Button>
        )}
        <div className="flex items-center gap-3">
          {company.logo && <img src={company.logo} alt="" className="h-10 max-w-[140px] object-contain" />}
          <h2 className="text-2xl font-bold" data-testid="text-company-name">{company.name}</h2>
        </div>
        <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
          {canSeeCompanyTab && !guide && (
            <Button size="sm" onClick={() => setGuide(true)} data-testid="button-setup-guide">
              <ListChecks className="h-4 w-4 mr-2" />
              Setup guide
              {setup && setup.done.length < SETUP_STEPS.length && ` (${setup.done.length} of ${SETUP_STEPS.length})`}
            </Button>
          )}
          <LoginLinkButtons slug={company.slug} />
        </div>
      </div>

      {guide ? (
        <SetupGuide company={company} companyId={companyId} onClose={(toTab) => { setGuide(false); if (toTab) setTab(toTab); }} />
      ) : (
      <Tabs value={tab} onValueChange={setTab}>
        {/* On a phone the tabs wrap onto more rows instead of running off the screen. */}
        <TabsList className="h-auto flex-wrap justify-start">
          <TabsTrigger value="review" data-testid="tab-review">
            Morning Review
            {pending.length > 0 && <Badge className="ml-2" variant="destructive">{pending.length}</Badge>}
          </TabsTrigger>
          <TabsTrigger value="safe" data-testid="tab-safe">
            Safe
            {safesDue > 0 && <Badge className="ml-2 bg-amber-500 hover:bg-amber-500">{safesDue} due</Badge>}
          </TabsTrigger>
          <TabsTrigger value="employees" data-testid="tab-employees">Employees</TabsTrigger>
          <TabsTrigger value="stores" data-testid="tab-stores">Stores</TabsTrigger>
          <TabsTrigger value="reports" data-testid="tab-reports">Reports</TabsTrigger>
          {canSeeCompanyTab && <TabsTrigger value="notifications" data-testid="tab-notifications">Notifications</TabsTrigger>}
          {canSeeCompanyTab && <TabsTrigger value="company" data-testid="tab-company">Company</TabsTrigger>}
        </TabsList>
        <TabsContent value="review"><ReviewTab companyId={companyId} /></TabsContent>
        <TabsContent value="safe"><SafeTab companyId={companyId} /></TabsContent>
        <TabsContent value="employees"><EmployeesTab companyId={companyId} /></TabsContent>
        <TabsContent value="stores"><StoresTab companyId={companyId} /></TabsContent>
        <TabsContent value="reports"><ReportsTab companyId={companyId} companyName={isOwner ? company.name : undefined} /></TabsContent>
        {canSeeCompanyTab && <TabsContent value="notifications"><NotificationsTab companyId={companyId} /></TabsContent>}
        {canSeeCompanyTab && <TabsContent value="company"><CompanyTab company={company} /></TabsContent>}
      </Tabs>
      )}
    </div>
  );
}

export default function AdminPanel() {
  const { user } = useAuth();
  const isOwner = user?.role === "admin";
  const [pickedId, setPickedId] = useState<number | null>(null);
  // Set when arriving from a link in a message: open that company's Morning Review or Safe.
  const [params] = useState(() => new URLSearchParams(window.location.search));
  const linkTab = params.has("safe") ? "safe" : params.has("review") ? "review" : undefined;
  const [linkSlug, setLinkSlug] = useState(() => (linkTab ? params.get(linkTab) : null));

  const { data: companies = [], isLoading } = useQuery<Company[]>({ queryKey: ["/api/companies"] });

  if (isOwner) {
    const picked = companies.find((c) => (pickedId !== null ? c.id === pickedId : c.slug === linkSlug));
    return picked
      ? <CompanyWorkspace key={picked.id} company={picked} startTab={picked.slug === linkSlug ? linkTab : undefined} backToList={() => { setPickedId(null); setLinkSlug(null); }} />
      : (
        <div className="space-y-6">
          <CompanyPicker onPick={(c) => { setLinkSlug(null); setPickedId(c.id); }} />
          <Inquiries />
        </div>
      );
  }

  if (isLoading) return <p className="text-muted-foreground">Loading...</p>;
  const own = companies[0];
  if (!own) return <p className="text-muted-foreground">Your account isn't linked to a company yet.</p>;
  return <CompanyWorkspace company={own} startTab={linkTab} />;
}
