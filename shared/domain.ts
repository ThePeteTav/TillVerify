// The app's own domain. On it, each company's login page is <link name>.tillverify.com.
// Anywhere else (tillverify.onrender.com, a test machine) it stays at /c/<link name>.
export const APP_DOMAIN = "tillverify.com";

/** Names that are never a company's address. */
export const RESERVED_SLUGS = ["www", "app", "admin", "api", "mail", "email", "support", "help"];

/** The company an address belongs to: "journeyauto" for journeyauto.tillverify.com. */
export function companyFromHost(hostname: string): string | null {
  const host = hostname.toLowerCase();
  if (!host.endsWith(`.${APP_DOMAIN}`)) return null;
  const name = host.slice(0, -(APP_DOMAIN.length + 1));
  return name && !name.includes(".") && !RESERVED_SLUGS.includes(name) ? name : null;
}

/**
 * The address of a company's login page, or of its review or safe screen.
 * `base` is the address the app is being used from.
 */
export function companyUrl(base: string, slug: string, page: "" | "review" | "safe" = ""): string {
  const { hostname, port } = new URL(base);
  const root = base.replace(/\/+$/, "");
  const tail = page ? `/${page}` : "";
  if (hostname !== APP_DOMAIN && !hostname.endsWith(`.${APP_DOMAIN}`)) return `${root}/c/${slug}${tail}`;
  return `https://${slug}.${APP_DOMAIN}${port ? `:${port}` : ""}${tail}`;
}
