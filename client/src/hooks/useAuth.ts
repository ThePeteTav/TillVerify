import { useQuery } from "@tanstack/react-query";
import { getQueryFn } from "@/lib/queryClient";

export interface AuthUser {
  id: string;
  loginId: string;
  name: string;
  role: "employee" | "manager" | "admin";
  storeId: number | null;
  storeName: string | null;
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
