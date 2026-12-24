import type { DepositChange, VoidEntry } from "@shared/schema";
import type { Role } from "@/hooks/useAuth";
import { companyUrl } from "@shared/domain";

export interface Company {
  id: number;
  name: string;
  slug: string;
  logo: string | null;
  primaryColor: string;
  paused?: boolean;
}

export interface StoreRow {
  id: number;
  name: string;
  companyId: number;
  companyName: string | null;
  startingCash: string;
  tolerance: string;
  requireManagerApproval: boolean;
  googleSheetId: string | null;
  openDays: number[]; // 0 = Sunday
  pausedAt: string | null;
}

export interface EmployeeRow {
  id: string;
  loginId: string;
  name: string;
  email: string | null;
  role: Role;
  active: boolean;
  totpEnabled: boolean;
  mustChangePin: boolean;
  companyId: number | null;
  companyName: string | null; // the company they belong to
  stores: { id: number; name: string }[];
  // Other companies a Company Admin was assigned to (besides their own).
  extraCompanyIds: number[];
}

export interface VendorCheckRow {
  id: number;
  checkDate: string;
  checkNumber: string;
  name: string;
  amount: string;
}

export interface ReconciliationRow {
  id: number;
  storeId: number | null;
  storeName: string | null;
  companyId: number | null;
  userId?: string;
  verifiedBy?: string | null;
  approvedBy?: string | null;
  userName: string;
  createdAt: string;
  submittedAt: string | null;
  cashCount: string;
  startingCash: string;
  checkSales: string;
  cashSales: string;
  difference: string | null;
  needsReview: boolean;
  checkMismatchOverride: boolean;
  verificationStatus: "pending" | "verified" | "awaiting_approval" | "approved" | "confirmed_off" | "not_required";
  verifiedByName: string | null;
  verifiedAt: string | null;
  vendorChecks: VendorCheckRow[];
  vendorCheckTotal: number;
  check1Amount: string | null;
  check2Amount: string | null;
  check3Amount: string | null;
  check1Date: string | null;
  check1Number: string | null;
  check1Name: string | null;
  check2Date: string | null;
  check2Number: string | null;
  check2Name: string | null;
  check3Date: string | null;
  check3Number: string | null;
  check3Name: string | null;
  cashOut: string;
  notes: string | null;
  hundreds: number | null;
  fifties: number | null;
  twenties: number | null;
  tens: number | null;
  fives: number | null;
  ones: number | null;
  quarters: number | null;
  dimes: number | null;
  nickels: number | null;
  pennies: number | null;
  verifyCount1: string | null;
  verifyCount2: string | null;
  verificationNote: string | null;
  approvedAt: string | null;
  approvedByName: string | null;
  approvedAmount: string | null;
  approvalReason: string | null;
  approvalNote: string | null;
  changeLog: DepositChange[];
  voidStatus: "none" | "requested" | "voided";
  voidRequestedBy: string | null;
  voidLog: VoidEntry[];
  /** Set for managers until the deposit is verified; the money fields are then left out. */
  locked?: boolean;
  /** Both bag counts were off and are saved; only the reason is still missing. */
  countsLocked?: boolean;
}

export const ROLE_LABELS: Record<Role, string> = {
  employee: "Employee",
  manager: "Manager",
  company_admin: "Company Admin",
  owner: "Owner",
  admin: "Platform Owner",
};

export const money = (n: number | string | null | undefined) => {
  const v = Number(n) || 0;
  return `${v < 0 ? "-" : ""}$${Math.abs(v).toFixed(2)}`;
};

export function cleanError(error: Error): string {
  const text = error.message.replace(/^\d+:\s*/, "");
  try {
    const parsed = JSON.parse(text);
    return parsed.error ?? parsed.message ?? text;
  } catch {
    return text;
  }
}

// Downloads through the same logged-in request the rest of the app uses.
export async function downloadFile(url: string, fallbackName: string) {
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

/** Adds ?companyId= when the platform owner is browsing a company. */
export function withCompany(url: string, companyId: number | null | undefined) {
  if (!companyId) return url;
  return `${url}${url.includes("?") ? "&" : "?"}companyId=${companyId}`;
}

export const loginLink = (slug: string) => companyUrl(window.location.origin, slug);
