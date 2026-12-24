// The money math for a deposit, shared by the server and the screens. No dependencies.

export const APPROVAL_REASONS = {
  counting_error: "Counting error",
  tm_entry_error: "TM entry error",
  money_missing: "Money missing",
  other: "Other",
} as const;
export type ApprovalReason = keyof typeof APPROVAL_REASONS;

export const reasonLabel = (reason: string | null | undefined) =>
  reason ? APPROVAL_REASONS[reason as ApprovalReason] ?? reason : "";

type Amount = string | number | null | undefined;

export interface DepositFigures {
  cashSales: Amount;
  checkSales: Amount;
  cashOut: Amount;
  cashCount: Amount;
  startingCash: Amount;
  check1Amount: Amount;
  check2Amount: Amount;
  check3Amount: Amount;
  vendorCheckTotal: number;
  approvedAmount?: Amount;
}

export const toCents = (n: number) => Math.round(n * 100) / 100;
const n = (v: Amount) => Number(v) || 0;

/** What TM says should be deposited from sales. Vendor checks aren't in TM. */
export const tmSales = (d: Pick<DepositFigures, "cashSales" | "checkSales" | "cashOut">) =>
  toCents(n(d.cashSales) + n(d.checkSales) - n(d.cashOut));

/** What the person closing put in the bag, by their own count. */
export const closerTotal = (d: DepositFigures) =>
  toCents(n(d.cashCount) - n(d.startingCash) + n(d.check1Amount) + n(d.check2Amount) + n(d.check3Amount) + d.vendorCheckTotal);

/** The amount a manager approved, or the closer's count while nothing has been approved. */
export const finalDeposit = (d: DepositFigures) =>
  d.approvedAmount === null || d.approvedAmount === undefined ? closerTotal(d) : n(d.approvedAmount);

/** Short (negative) or over (positive) against TM, leaving vendor checks out. */
export const versusTm = (d: DepositFigures) => toCents(finalDeposit(d) - d.vendorCheckTotal - tmSales(d));

/** A manager working alone may check their own close. It is always marked, so admins can see it. */
export function selfChecked(rec: { userId?: string | null; verifiedBy?: string | null; approvedBy?: string | null }): string | null {
  const counted = !!rec.userId && rec.verifiedBy === rec.userId;
  const approved = !!rec.userId && rec.approvedBy === rec.userId;
  if (counted && approved) return "Closed, counted and approved by the same person";
  if (counted) return "Closed and counted by the same person";
  if (approved) return "Closed and approved by the same person";
  return null;
}
