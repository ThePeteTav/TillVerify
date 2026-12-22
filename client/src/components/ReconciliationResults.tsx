import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CheckCircle } from "lucide-react";
import { type CheckData } from "./CheckEntry";
import { type VendorCheck } from "./VendorChecksEntry";

interface ReconciliationResultsProps {
  cashForDeposit: number;
  checkData: CheckData;
  vendorChecks: VendorCheck[];
}

const money = (n: number) => `$${n.toFixed(2)}`;

// Shown after a reconciliation is submitted. It deliberately has no comparison to
// the POS; that is reviewed by a manager, not shown to the person at the register.
export default function ReconciliationResults({ cashForDeposit, checkData, vendorChecks }: ReconciliationResultsProps) {
  const totalChecks = ([1, 2, 3] as const).reduce((sum, n) => sum + checkData[`check${n}Amount`], 0);
  const vendorTotal = vendorChecks.reduce((sum, v) => sum + v.amount, 0);
  const bankDeposit = cashForDeposit + totalChecks + vendorTotal;

  return (
    <Card className="border-chart-2/40">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <CheckCircle className="h-5 w-5 text-chart-2" />
          Submitted
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-muted-foreground">Your reconciliation has been submitted and can't be edited.</p>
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
  );
}
