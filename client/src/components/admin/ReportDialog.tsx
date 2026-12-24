import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Download } from "lucide-react";
import { type ReconciliationRow, money } from "./shared";
import ApprovalForm from "./ApprovalForm";
import VoidControls, { VoidHistory } from "./VoidControls";
import { isCompanyLevel } from "@shared/roles";
import { useAuth } from "@/hooks/useAuth";
import { selfChecked, finalDeposit, reasonLabel, versusTm } from "@shared/deposit";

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
  const { user } = useAuth();
  const [correcting, setCorrecting] = useState(false);
  if (!report) return null;
  // Only a Company Admin or the platform owner can change a deposit after it's signed off
  const canCorrect =
    isCompanyLevel(user?.role ?? "") && report.voidStatus === "none" &&
    !["pending", "not_required"].includes(report.verificationStatus);
  const approved = report.approvedAmount !== null;
  const close = () => {
    setCorrecting(false);
    onClose();
  };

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
    <Dialog open onOpenChange={(open) => !open && close()}>
      <DialogContent className="max-w-lg max-h-[90vh] overflow-y-auto" data-testid="dialog-report">
        <DialogHeader>
          <DialogTitle>{report.storeName ?? "Store"} — Cash Reconciliation</DialogTitle>
          <DialogDescription>
            #{report.id} · counted by {report.userName} · {when(report.createdAt)}
            {!report.submittedAt && " · not submitted"}
          </DialogDescription>
        </DialogHeader>

        {correcting ? (
          <ApprovalForm
            record={report}
            bagCount={finalDeposit(report)}
            correction={report.verificationStatus !== "awaiting_approval"}
            onCancel={() => setCorrecting(false)}
            onApproved={close}
          />
        ) : (
        <>
        <div className="space-y-4 text-sm">
          {report.voidStatus === "voided" && <p className="text-lg font-bold text-destructive">VOIDED</p>}
          {report.voidLog?.length > 0 && (
            <Section title="Void">
              <VoidHistory record={report} />
            </Section>
          )}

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
                  {report.verificationStatus === "confirmed_off" ? "Confirmed off" : "Counted"} by {report.verifiedByName ?? "—"} · {when(report.verifiedAt)}
                </p>
                {selfChecked(report) && <p className="font-medium">{selfChecked(report)}.</p>}
                {report.verificationStatus === "awaiting_approval" && <p className="text-destructive">Waiting for approval.</p>}
                {report.verifyCount1 !== null && <Line label="First count" value={money(report.verifyCount1)} />}
                {report.verifyCount2 !== null && <Line label="Second count" value={money(report.verifyCount2)} />}
                {report.verificationNote && <p>Note: {report.verificationNote}</p>}
              </>
            )}
          </Section>

          {approved && (
            <Section title="Approved">
              <Line label="Approved deposit" value={money(report.approvedAmount)} strong />
              <Line label="Short or over vs TM" value={money(versusTm(report))} />
              {report.approvedByName && (
                <p>
                  Approved by {report.approvedByName} · {when(report.approvedAt)}
                </p>
              )}
              {report.approvalReason && (
                <p>
                  Reason: {reasonLabel(report.approvalReason)}
                  {report.approvalNote ? ` — ${report.approvalNote}` : ""}
                </p>
              )}
              {/* History: only entries that add something to the lines above */}
              {(report.changeLog ?? []).filter((e) => e.kind === "correction" || e.changes.length > 0).map((entry, i) => (
                <div key={i} className="border-t pt-1 text-muted-foreground">
                  <p>
                    {entry.kind === "correction" ? "Corrected" : "Approved"} by {entry.byName} · {when(entry.at)} · {reasonLabel(entry.reason)}
                    {entry.note ? ` — ${entry.note}` : ""}
                  </p>
                  {entry.changes.map((c, j) => (
                    <Line key={j} label={c.field} value={`${money(c.from)} → ${money(c.to)}`} />
                  ))}
                </div>
              ))}
            </Section>
          )}

          {report.notes && (
            <Section title="Employee notes">
              <p className="whitespace-pre-wrap">{report.notes}</p>
            </Section>
          )}
        </div>

        <DialogFooter>
          <VoidControls record={report} onDone={close} />
          {canCorrect && (
            <Button variant="outline" onClick={() => setCorrecting(true)} data-testid="button-correct">
              {report.verificationStatus === "awaiting_approval" ? "Review and approve" : "Reopen and correct"}
            </Button>
          )}
          <Button variant="outline" onClick={() => onDownload(report.id)}>
            <Download className="h-4 w-4 mr-2" />
            Download PDF
          </Button>
          <Button onClick={close}>Close</Button>
        </DialogFooter>
        </>
        )}
      </DialogContent>
    </Dialog>
  );
}
