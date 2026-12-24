import { useEffect } from "react";
import { Switch, Route, Redirect, Link } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { Button } from "@/components/ui/button";
import { LogOut } from "lucide-react";
import { useAuth, useLogout } from "@/hooks/useAuth";
import { applyBrand } from "@/lib/brand";
import { setPageTitle } from "@/lib/pageTitle";
import { setHomeScreenPage } from "@/lib/webApp";
import { companyFromHost } from "@shared/domain";
import Landing from "@/pages/Landing";
import Inquiry from "@/pages/Inquiry";
import CompanyLogin from "@/pages/CompanyLogin";
import Dashboard from "@/pages/Dashboard";
import NotFound from "@/pages/not-found";
import AdminPanel from "@/components/AdminPanel";
import ChangeCredentialDialog from "@/components/ChangeCredentialDialog";
import ChooseCredential from "@/components/ChooseCredential";
import CompanySwitcher from "@/components/CompanySwitcher";
import ReviewLink from "@/components/ReviewLink";
import TwoFactorSettings from "@/components/TwoFactorSettings";

function AdminRoute() {
  const { user } = useAuth();
  const logout = useLogout();
  const role = user?.role;
  const isElevated = role === "admin" || role === "owner" || role === "company_admin" || role === "manager";

  if (!isElevated) {
    return <NotFound />;
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            {user?.company?.logo && <img src={user.company.logo} alt="" className="h-10 max-w-[160px] object-contain" />}
            <h1 className="text-2xl font-bold">{role === "admin" ? "TillVerify Admin" : "Manage"}</h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            {role !== "admin" && (
              <Link href="/" className="text-primary hover:underline" data-testid="link-back-to-dashboard">
                Back to Reconciliation
              </Link>
            )}
            <CompanySwitcher />
            <ChangeCredentialDialog />
            <Button variant="outline" onClick={logout} data-testid="button-logout">
              <LogOut className="h-4 w-4 mr-2" />
              Logout
            </Button>
          </div>
        </div>
      </header>
      <main className="container mx-auto px-4 py-8">
        <AdminPanel />
      </main>
    </div>
  );
}

// A company Owner can change everything in the company, so two-step login is set up before anything else.
function OwnerSetup() {
  const logout = useLogout();
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md border rounded-lg bg-card p-6 space-y-4" data-testid="owner-two-step">
        <h1 className="text-xl font-bold">One more step</h1>
        <p className="text-sm text-muted-foreground">
          As the Owner, turn on two-step login before you continue.
        </p>
        <TwoFactorSettings refreshOnSaved />
        <Button variant="outline" onClick={logout}>
          <LogOut className="h-4 w-4 mr-2" />
          Logout
        </Button>
      </div>
    </div>
  );
}

// The company's service is suspended. Only the platform owner can switch it back on.
function ServicePaused() {
  const { user } = useAuth();
  const logout = useLogout();
  return (
    <div className="min-h-screen bg-background flex items-center justify-center p-4">
      <div className="w-full max-w-md border rounded-lg bg-card p-6 space-y-4 text-center" data-testid="service-paused">
        <h1 className="text-xl font-bold">TillVerify is paused for {user?.company?.name}</h1>
        <p className="text-sm text-muted-foreground">
          Nothing has been deleted. Please ask your company's owner to contact TillVerify.
        </p>
        <div className="flex flex-wrap items-center justify-center gap-3">
          <CompanySwitcher />
          <Button variant="outline" onClick={logout} data-testid="button-logout">
            <LogOut className="h-4 w-4 mr-2" />
            Logout
          </Button>
        </div>
      </div>
    </div>
  );
}

function Router() {
  const { user, isAuthenticated, isLoading } = useAuth();

  // Use the company's colors once someone is signed in to a company.
  useEffect(() => {
    applyBrand(user?.company?.primaryColor);
  }, [user?.company?.primaryColor]);

  // The company's name in the browser tab once someone is signed in to it.
  useEffect(() => {
    if (user?.company) setPageTitle(user.company.name);
  }, [user?.company?.name]);

  // Signed in to a company on the main address, a home screen icon added now still opens their page.
  useEffect(() => {
    const slug = user?.company?.slug;
    if (slug && !companyFromHost(window.location.hostname)) setHomeScreenPage(slug);
  }, [user?.company?.slug]);

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading...</div>;
  }

  // On <link name>.tillverify.com the company comes from the address itself.
  const hostSlug = companyFromHost(window.location.hostname);

  // Company login pages also live at /c/<link name>, signed in or not.
  // Signed out: the login page. Signed in: straight to their own home.
  if (!isAuthenticated) {
    return (
      <Switch>
        <Route path="/">{hostSlug ? <CompanyLogin slug={hostSlug} /> : <Landing />}</Route>
        {hostSlug && <Route path="/review">{() => <CompanyLogin slug={hostSlug} />}</Route>}
        {hostSlug && <Route path="/safe">{() => <CompanyLogin slug={hostSlug} />}</Route>}
        {!hostSlug && <Route path="/contact" component={Inquiry} />}
        <Route path="/c/:slug">{(params) => <CompanyLogin slug={params.slug} />}</Route>
        <Route path="/c/:slug/review">{(params) => <CompanyLogin slug={params.slug} />}</Route>
        <Route path="/c/:slug/safe">{(params) => <CompanyLogin slug={params.slug} />}</Route>
        <Route component={NotFound} />
      </Switch>
    );
  }

  if (user?.role !== "admin" && user?.company?.paused) return <ServicePaused />;
  if (user?.mustChangePin) return <ChooseCredential />;
  if (user?.role === "owner" && !user.twoFactorEnabled) return <OwnerSetup />;

  const isOwner = user?.role === "admin";
  return (
    <Switch>
      {/* The platform owner works in the admin area; there's no register for them to count. */}
      <Route path="/">{isOwner ? <Redirect to="/admin" /> : <Dashboard />}</Route>
      <Route path="/admin" component={AdminRoute} />
      {hostSlug && <Route path="/review">{() => <ReviewLink slug={hostSlug} />}</Route>}
      {hostSlug && <Route path="/safe">{() => <ReviewLink slug={hostSlug} page="safe" />}</Route>}
      {!hostSlug && <Route path="/contact" component={Inquiry} />}
      <Route path="/c/:slug/review">{(params) => <ReviewLink slug={params.slug} />}</Route>
      <Route path="/c/:slug/safe">{(params) => <ReviewLink slug={params.slug} page="safe" />}</Route>
      {/* Someone already signed in to this company goes straight home. The owner (or anyone
          signed in elsewhere) still sees the company's login page, so "Open login page" works. */}
      <Route path="/c/:slug">
        {(params) =>
          user?.company?.slug === params.slug ? (
            <Redirect to="/" />
          ) : (
            <CompanyLogin slug={params.slug} signedInAs={user?.name} />
          )
        }
      </Route>
      <Route component={NotFound} />
    </Switch>
  );
}

function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <TooltipProvider>
        <Toaster />
        <Router />
      </TooltipProvider>
    </QueryClientProvider>
  );
}

export default App;
