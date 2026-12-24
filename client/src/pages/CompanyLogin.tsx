import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";
import { applyBrand } from "@/lib/brand";
import { setPageTitle } from "@/lib/pageTitle";
import { Calculator } from "lucide-react";
import PinLogin from "@/components/PinLogin";
import NotFound from "@/pages/not-found";
import type { CompanyBrand } from "@/hooks/useAuth";

// Each company's own login page (bookmarkable): their logo and colors, nothing else.
export default function CompanyLogin({ slug, signedInAs }: { slug: string; signedInAs?: string }) {
  const { data: company, isLoading, isError } = useQuery<CompanyBrand | null>({
    queryKey: [`/api/public/company/${slug}`],
    queryFn: getQueryFn<CompanyBrand | null>({ on401: "returnNull" }),
    retry: false,
  });

  useEffect(() => {
    applyBrand(company?.primaryColor);
    return () => applyBrand(null);
  }, [company?.primaryColor]);

  useEffect(() => {
    if (!company) return;
    setPageTitle(company.name);
    return () => setPageTitle();
  }, [company]);

  if (isLoading) return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading...</div>;
  if (isError || !company) return <NotFound />;

  return (
    <div className="min-h-screen bg-gradient-to-br from-background to-muted/30 flex flex-col">
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex items-center gap-3">
          {company.logo ? (
            <img src={company.logo} alt={company.name} className="h-12 max-w-[220px] object-contain" />
          ) : (
            <Calculator className="h-8 w-8 text-primary" />
          )}
          <h1 className="text-2xl font-bold">{company.name}</h1>
        </div>
      </header>
      <main className="flex-1 flex flex-col items-center justify-center gap-6 px-4 py-12">
        {company.paused ? (
          <div className="max-w-sm text-center space-y-2" data-testid="service-paused">
            <h2 className="text-2xl font-bold">TillVerify is paused</h2>
            <p className="text-muted-foreground">
              Nothing has been deleted. Please ask your company's owner to contact TillVerify.
            </p>
          </div>
        ) : (
        <>
        <div className="text-center">
          <h2 className="text-3xl font-bold">Cash Reconciliation</h2>
          <p className="text-muted-foreground mt-1">Sign in with your Employee ID and PIN</p>
        </div>
        {signedInAs && (
          <p className="text-xs text-muted-foreground max-w-sm text-center" data-testid="text-signed-in-notice">
            You are currently signed in as {signedInAs}. This is what this company's staff see. Signing in here switches
            to that account.
          </p>
        )}
        <PinLogin companySlug={slug} />
        </>
        )}
      </main>
      <footer className="py-4 text-center text-xs text-muted-foreground">Powered by TillVerify</footer>
    </div>
  );
}
