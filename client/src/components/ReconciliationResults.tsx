import { createPortal } from "react-dom";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { CheckCircle, Printer } from "lucide-react";
import { type CheckData } from "./CheckEntry";
import { type VendorCheck } from "./VendorChecksEntry";

interface ReconciliationResultsProps {
  cashForDeposit: number;
  checkData: CheckData;
  vendorChecks: VendorCheck[];
  employeeName: string;
  storeName: string;
  companyName?: string;
  reconciliationId: number;
  notes?: string;
  onPrintReceipt: () => void;
}

const money = (n: number) => `$${n.toFixed(2)}`;

// Shown after a reconciliation is submitted. It deliberately has no comparison to
// the POS; that is reviewed by a manager, not shown to the person at the register.
export default function ReconciliationResults({
  cashForDeposit,
  checkData,
  vendorChecks,
  employeeName,
  storeName,
  companyName,
  reconciliationId,
  notes,
  onPrintReceipt,
}: ReconciliationResultsProps) {
  const checkLines = ([1, 2, 3] as const)
    .map((n) => ({
      number: checkData[`check${n}Number`],
      name: checkData[`check${n}Name`],
      date: checkData[`check${n}Date`],
      amount: checkData[`check${n}Amount`],
    }))
    .filter((c) => c.amount > 0);
  const totalChecks = checkLines.reduce((sum, c) => sum + c.amount, 0);
  const totalDeposit = cashForDeposit + totalChecks;
  const vendorTotal = vendorChecks.reduce((sum, v) => sum + v.amount, 0);
  const bankDeposit = totalDeposit + vendorTotal;

  return (
    <div className="space-y-6">
      <Card className="border-chart-2/40">
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <CheckCircle className="h-5 w-5 text-chart-2" />
            Submitted
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <p className="text-muted-foreground">
            Your reconciliation has been submitted and can't be edited. Print the receipt and put it with the deposit.
          </p>
          <div className="space-y-2">
            <div className="flex justify-between"><span>Cash for deposit</span><span data-testid="text-actual-cash">{money(cashForDeposit)}</span></div>
            <div className="flex justify-between"><span>Checks</span><span data-testid="text-actual-checks">{money(totalChecks)}</span></div>
            {vendorChecks.length > 0 && (
              <div className="flex justify-between"><span>Vendor checks</span><span data-testid="text-vendor-total">{money(vendorTotal)}</span></div>
            )}
            <hr />
            <div className="flex justify-between text-xl font-bold text-primary">
              <span>Total deposit</span>
              <span data-testid="text-summary-total-deposit">{money(bankDeposit)}</span>
            </div>
          </div>
        </CardContent>
      </Card>

      <Button onClick={onPrintReceipt} size="lg" className="w-full" data-testid="button-print-receipt">
        <Printer className="h-4 w-4 mr-2" />
        Print Receipt
      </Button>

      {/* The receipt is placed outside the app's page so printing produces exactly one page. */}
      {createPortal(
        <div className="print-receipt" data-testid="print-receipt">
          {companyName && <p className="receipt-company">{companyName}</p>}
          <h1 className="receipt-title">Deposit Receipt</h1>
          <p className="receipt-center">{storeName}</p>
          <p className="receipt-center receipt-small">
            {new Date().toLocaleString()} &middot; #{reconciliationId}
          </p>
          <p className="receipt-line">
            Employee (digital signature): <strong>{employeeName}</strong>
          </p>
          <table className="receipt-table">
            <tbody>
              <tr><td>Cash for deposit</td><td>{money(cashForDeposit)}</td></tr>
              {checkLines.map((c, i) => (
                <tr key={`c${i}`}>
                  <td>Check #{c.number} &ndash; {c.name} ({c.date})</td>
                  <td>{money(c.amount)}</td>
                </tr>
              ))}
              <tr className="receipt-total"><td>Total deposit</td><td>{money(totalDeposit)}</td></tr>
              {vendorChecks.map((v, i) => (
                <tr key={`v${i}`}>
                  <td>Vendor check #{v.checkNumber} &ndash; {v.name} ({v.checkDate})</td>
                  <td>{money(v.amount)}</td>
                </tr>
              ))}
              {vendorChecks.length > 0 && (
                <tr className="receipt-total"><td>Total with vendor checks</td><td>{money(bankDeposit)}</td></tr>
              )}
            </tbody>
          </table>
          {notes && <p className="receipt-small">Notes: {notes}</p>}
        </div>,
        document.body,
      )}
    </div>
  );
}
