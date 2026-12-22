import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Download } from "lucide-react";
import { type ReconciliationRow, money } from "./shared";

const DENOMINATIONS = [
  { key: "hundreds", label: "$100", value: 100 },
  { key: "fifties", label: "$50", value: 50 },
  { key: "twenties", label: "$20", value: 20 },
  { key: "tens", label: "$10", value: 10 },
  { key: "fives", label: "$5", value: 5 },
  { key: "ones", label: "$1", value: 1 },
  { key: "quarters", label: "Quarters", value: 0.25 },
  { key: "dimes", label: "Dimes", value: 0.1 },
  { key: "nickels", label: "Nickels", value: 0.05 },
  { key: "pennies", label: "Pennies", value: 0.01 },
] as const;

const when = (value: string | null) => (value ? new Date(value).toLocaleString() : "—");

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "font-semibold border-t pt-1" : ""}`}>
      <span>{label}</span>
      <span className="text-right whitespace-nowrap">{value}</span>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1">
      <h3 className="font-semibold text-muted-foreground uppercase text-xs tracking-wide">{title}</h3>
      {children}
    </section>
  );
}

// The whole reconciliation on screen, so nobody has to download a file just to look at it.
export default function ReportDialog({
  report,
  onClose,
  onDownload,
}: {
  report: ReconciliationRow | null;
  onClose: () => void;
  onDownload: (id: number) => void;
}) {
  if (!report) return null;

  const n = (v: string | number | null | undefined) => Number(v) || 0;
  const checks = ([1, 2, 3] as const)
    .map((i) => ({
      number: report[`check${i}Number`],
      name: report[`check${i}Name`],
      date: report[`check${i}Date`],
      amount: n(report[`check${i}Amount`]),
    }))
    .filter((c) => c.amount > 0);
  const checkTotal = checks.reduce((sum, c) => sum + c.amount, 0);
  const cashDeposit = n(report.cashCount) - n(report.startingCash);
  const counted = DENOMINATIONS.filter((d) => n(report[d.key]) > 0);
  const difference = n(report.difference);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" data-testid="dialog-report">
        <DialogHeader>
          <DialogTitle>{report.storeName ?? "Store"} — Cash Reconciliation</DialogTitle>
          <DialogDescription>
            #{report.id} · counted by {report.userName} · {when(report.createdAt)}
            {!report.submittedAt && " · not submitted"}
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-4 text-sm">
          <Section title="Sales entered">
            <Line label="Cash sales" value={money(report.cashSales)} />
            <Line label="Check sales" value={money(report.checkSales)} />
            <Line label="Cash out / withdrawals" value={money(report.cashOut)} />
          </Section>

          <Section title="Cash count">
            {counted.map((d) => (
              <Line key={d.key} label={`${d.label} × ${n(report[d.key])}`} value={money(n(report[d.key]) * d.value)} />
            ))}
            <Line label="Total in drawer" value={money(report.cashCount)} strong />
            <Line label="Less starting cash" value={money(-n(report.startingCash))} />
            <Line label="Cash for deposit" value={money(cashDeposit)} strong />
          </Section>

          <Section title="Deposit">
            <Line label="Cash" value={money(cashDeposit)} />
            {checks.map((c, i) => (
              <Line key={i} label={`Check #${c.number} – ${c.name} (${c.date})`} value={money(c.amount)} />
            ))}
            {report.vendorChecks.map((v) => (
              <Line key={v.id} label={`Vendor check #${v.checkNumber} – ${v.name} (${v.checkDate})`} value={money(v.amount)} />
            ))}
            <Line label="Total deposit" value={money(cashDeposit + checkTotal + n(report.vendorCheckTotal))} strong />
          </Section>

          <Section title="Compared to the POS">
            <div className="flex items-center justify-between gap-4">
              <span>Difference (vendor checks not counted)</span>
              {report.needsReview ? (
                <Badge variant="destructive">{difference === 0 ? "Check override" : money(difference)}</Badge>
              ) : (
                <span>{money(difference)} · OK</span>
              )}
            </div>
            {report.checkMismatchOverride && <p className="text-destructive">Check sales didn't match the checks entered (submitted anyway).</p>}
          </Section>

          <Section title="Morning check">
            {report.verificationStatus === "pending" ? (
              <p>Waiting for a manager to verify.</p>
            ) : report.verificationStatus === "not_required" ? (
              <p>Not required.</p>
            ) : (
              <>
                <p>
                  {report.verificationStatus === "verified" ? "Verified" : "Confirmed off"} by {report.verifiedByName ?? "—"} · {when(report.verifiedAt)}
                </p>
                {report.verifyCount1 !== null && <Line label="First count" value={money(report.verifyCount1)} />}
                {report.verifyCount2 !== null && <Line label="Second count" value={money(report.verifyCount2)} />}
                {report.verificationNote && <p>Note: {report.verificationNote}</p>}
              </>
            )}
          </Section>

          {report.notes && (
            <Section title="Employee notes">
              <p className="whitespace-pre-wrap">{report.notes}</p>
            </Section>
          )}
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={() => onDownload(report.id)}>
            <Download className="h-4 w-4 mr-2" />
            Download PDF
          </Button>
          <Button onClick={onClose}>Close</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
