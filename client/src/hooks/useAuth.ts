import { useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest, getQueryFn } from "@/lib/queryClient";
import type { Role } from "@shared/roles";
import { companyFromHost, companyUrl } from "@shared/domain";
import { isInstalledApp } from "@/lib/webApp";

export type { Role };

export interface CompanyBrand {
  id: number;
  name: string;
  slug: string;
  logo: string | null;
  primaryColor: string;
  paused?: boolean; // service suspended by TillVerify
}

export interface AuthUser {
  id: string;
  loginId: string;
  name: string;
  role: Role;
  twoFactorEnabled: boolean;
  // Signed in with a temporary PIN/password that someone else chose.
  mustChangePin: boolean;
  companyId: number | null;
  company: CompanyBrand | null;
  // Every company a Company Admin can work in (only filled when there is more than one).
  companies: CompanyBrand[];
  stores: { id: number; name: string }[];
  pausedStores: string[]; // their stores that are suspended
}

export function useAuth() {
  // A 401 means "not logged in" (user = null), not an error. This also makes
  // the screen update right after logout instead of keeping stale data.
  const { data: user, isLoading } = useQuery<AuthUser | null>({
    queryKey: ["/api/auth/user"],
    queryFn: getQueryFn<AuthUser | null>({ on401: "returnNull" }),
    retry: false,
  });

  return {
    user: user ?? undefined,
    isLoading,
    isAuthenticated: !!user,
  };
}

export function useLogout() {
  const queryClient = useQueryClient();
  return async () => {
    const slug = queryClient.getQueryData<AuthUser | null>(["/api/auth/user"])?.company?.slug;
    try {
      await apiRequest("POST", "/api/auth/logout");
    } catch {
      // Even if the request fails, drop the local session view.
    }
    // Mark as logged out first (this switches the screen to the login page),
    // then forget everything else cached for this person.
    queryClient.setQueryData(["/api/auth/user"], null);
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== "/api/auth/user" });
    // Back to the company's own login page, so they can sign in again right away.
    // A full page load also guarantees nothing from the old session is left on screen.
    // On a company's own address that is simply the front page.
    const onCompanyAddress = !!companyFromHost(window.location.hostname);
    // An installed app stays on the address it was added from: any other one opens outside the app.
    const companyPage = slug && (isInstalledApp() ? `/c/${slug}` : companyUrl(window.location.origin, slug));
    window.location.assign(!onCompanyAddress && companyPage ? companyPage : "/");
  };
}
