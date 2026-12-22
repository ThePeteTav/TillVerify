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
import Landing from "@/pages/Landing";
import CompanyLogin from "@/pages/CompanyLogin";
import Dashboard from "@/pages/Dashboard";
import NotFound from "@/pages/not-found";
import AdminPanel from "@/components/AdminPanel";
import ChangeCredentialDialog from "@/components/ChangeCredentialDialog";
import CompanySwitcher from "@/components/CompanySwitcher";
import ReviewLink from "@/components/ReviewLink";

function AdminRoute() {
  const { user } = useAuth();
  const logout = useLogout();
  const role = user?.role;
  const isElevated = role === "admin" || role === "company_admin" || role === "manager";

  if (!isElevated) {
    return <NotFound />;
  }

  return (
    <div className="min-h-screen bg-background">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-3">
            {user?.company?.logo && <img src={user.company.logo} alt="" className="h-10 max-w-[160px] object-contain" />}
            <h1 className="text-2xl font-bold">{role === "admin" ? "TillVerify Admin" : "Manage"}</h1>
          </div>
          <div className="flex items-center gap-3">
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

function Router() {
  const { user, isAuthenticated, isLoading } = useAuth();

  // Use the company's colors once someone is signed in to a company.
  useEffect(() => {
    applyBrand(user?.company?.primaryColor);
  }, [user?.company?.primaryColor]);

  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading...</div>;
  }

  // Company login pages live at /c/<link name>, signed in or not.
  // Signed out: the login page. Signed in: straight to their own home.
  if (!isAuthenticated) {
    return (
      <Switch>
        <Route path="/" component={Landing} />
        <Route path="/c/:slug">{(params) => <CompanyLogin slug={params.slug} />}</Route>
        <Route path="/c/:slug/review">{(params) => <CompanyLogin slug={params.slug} />}</Route>
        <Route component={NotFound} />
      </Switch>
    );
  }

  const isOwner = user?.role === "admin";
  return (
    <Switch>
      {/* The platform owner works in the admin area; there's no register for them to count. */}
      <Route path="/">{isOwner ? <Redirect to="/admin" /> : <Dashboard />}</Route>
      <Route path="/admin" component={AdminRoute} />
      <Route path="/c/:slug/review">{(params) => <ReviewLink slug={params.slug} />}</Route>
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
