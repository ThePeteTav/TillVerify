import { useEffect } from "react";
import { Redirect } from "wouter";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import CompanyLogin from "@/pages/CompanyLogin";

// Where the link in a Teams/Slack message ("Verify this deposit", "Count the safe") lands for someone
// already signed in (someone signed out gets the company's login page at the same address first).
export default function ReviewLink({ slug, page = "review" }: { slug: string; page?: "review" | "safe" }) {
  const { user } = useAuth();
  const target = `/admin?${page}=${encodeURIComponent(slug)}`;
  const inThisCompany = user?.company?.slug === slug;
  const other = inThisCompany ? undefined : user?.companies?.find((c) => c.slug === slug);

  // A Company Admin with several companies, currently working in a different one: switch first.
  useEffect(() => {
    if (!other) return;
    apiRequest("POST", "/api/auth/switch-company", { companyId: other.id })
      .then(() => window.location.assign(target))
      .catch(() => window.location.assign("/"));
  }, [other?.id]);

  if (user?.role === "admin") return <Redirect to={target} />;
  if (inThisCompany) return <Redirect to={user?.role === "employee" ? "/" : target} />;
  if (other) return <div className="min-h-screen flex items-center justify-center text-muted-foreground">Loading...</div>;
  return <CompanyLogin slug={slug} signedInAs={user?.name} />;
}
