import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { CheckCircle, XCircle, Printer, AlertTriangle, Send } from "lucide-react";
import { type SalesData } from "./SalesEntryForm";
import { type CheckData } from "./CheckEntry";
import { type DenominationCounts } from "./DenominationInput";

interface ReconciliationResultsProps {
  salesData: SalesData;
  cashCount: number;
  totalChecks: number;
  denominationCounts: DenominationCounts;
  checkData?: CheckData | null;
  employeeName?: string;
  storeName?: string;
  tolerance?: number;
  reconciliationId?: number;
  isSubmitted?: boolean;
  onPrintReceipt: () => void;
  onFinalSubmit?: () => void;
  isSubmitting?: boolean;
}

export default function ReconciliationResults({ 
  salesData, 
  cashCount, 
  totalChecks,
  denominationCounts,
  checkData,
  employeeName = "",
  storeName = "",
  tolerance = 5.0,
  reconciliationId,
  isSubmitted = false,
  onPrintReceipt,
  onFinalSubmit,
  isSubmitting = false
}: ReconciliationResultsProps) {
  const checkLines = checkData
    ? [
        { number: checkData.check1Number, name: checkData.check1Name, amount: checkData.check1Amount },
        { number: checkData.check2Number, name: checkData.check2Name, amount: checkData.check2Amount },
        { number: checkData.check3Number, name: checkData.check3Name, amount: checkData.check3Amount },
      ].filter((c) => c.amount > 0)
    : [];
  const cashForDeposit = cashCount - salesData.startingCash;
  const expectedDeposit = salesData.cashSales + salesData.checkSales - salesData.cashOut;
  const actualDeposit = cashForDeposit + totalChecks;
  const difference = actualDeposit - expectedDeposit;
  const isMatching = Math.abs(difference) < 0.01; // Account for floating point precision
  const isWithinTolerance = Math.abs(difference) <= tolerance;

  const getStatusIcon = () => {
    if (isMatching) return <CheckCircle className="h-5 w-5 text-chart-2" />;
    if (isWithinTolerance) return <AlertTriangle className="h-5 w-5 text-chart-3" />;
    return <XCircle className="h-5 w-5 text-destructive" />;
  };

  const getStatusBadge = () => {
    if (isMatching) return <Badge variant="secondary" className="bg-chart-2/10 text-chart-2">Perfect Match</Badge>;
    if (isWithinTolerance) return <Badge variant="secondary" className="bg-chart-3/10 text-chart-3">Within Tolerance</Badge>;
    return <Badge variant="destructive">Discrepancy</Badge>;
  };

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            {getStatusIcon()}
            Reconciliation Results
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center justify-between">
            <span className="text-lg">Status:</span>
            {getStatusBadge()}
          </div>
          
          {!isMatching && (
            <Alert variant={isWithinTolerance ? "default" : "destructive"}>
              <AlertTriangle className="h-4 w-4" />
              <AlertDescription>
                {isWithinTolerance 
                  ? `Discrepancy of $${Math.abs(difference).toFixed(2)} is within acceptable tolerance of $${tolerance.toFixed(2)}.`
                  : `Significant discrepancy of $${Math.abs(difference).toFixed(2)} detected. Please review cash count and sales data.`
                }
              </AlertDescription>
            </Alert>
          )}
        </CardContent>
      </Card>

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Expected Deposit</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span>Cash Sales:</span>
                <span data-testid="text-cash-sales">+${salesData.cashSales.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Check Sales:</span>
                <span data-testid="text-check-sales">+${salesData.checkSales.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Cash Out:</span>
                <span data-testid="text-cash-out">-${salesData.cashOut.toFixed(2)}</span>
              </div>
              <hr />
              <div className="flex justify-between font-semibold text-lg">
                <span>Expected Total:</span>
                <span data-testid="text-expected-total">${expectedDeposit.toFixed(2)}</span>
              </div>
            </div>
          </CardContent>
        </Card>

        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Actual Deposit</CardTitle>
          </CardHeader>
          <CardContent>
            <div className="space-y-2">
              <div className="flex justify-between">
                <span>Cash for Deposit:</span>
                <span data-testid="text-actual-cash">${cashForDeposit.toFixed(2)}</span>
              </div>
              <div className="flex justify-between">
                <span>Total Checks:</span>
                <span data-testid="text-actual-checks">${totalChecks.toFixed(2)}</span>
              </div>
              <hr />
              <div className="text-2xl font-bold text-primary" data-testid="text-actual-deposit">
                ${actualDeposit.toFixed(2)}
              </div>
              <div className="text-sm text-muted-foreground">
                Cash + Checks
              </div>
              <hr />
              <div className={`flex justify-between font-semibold text-lg ${
                difference > 0 ? 'text-chart-2' : difference < 0 ? 'text-destructive' : 'text-foreground'
              }`}>
                <span>Difference:</span>
                <span data-testid="text-difference">
                  {difference > 0 ? '+' : ''}${difference.toFixed(2)}
                </span>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Summary</CardTitle>
        </CardHeader>
        <CardContent>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-center">
            <div>
              <div className="text-sm text-muted-foreground">Total Cash</div>
              <div className="text-lg font-semibold" data-testid="text-summary-total-cash">${cashForDeposit.toFixed(2)}</div>
            </div>
            <div>
              <div className="text-sm text-muted-foreground">Total Checks</div>
              <div className="text-lg font-semibold" data-testid="text-summary-total-checks">${totalChecks.toFixed(2)}</div>
            </div>
            <div className="border-l pl-4">
              <div className="text-sm text-muted-foreground">Total Deposit</div>
              <div className="text-2xl font-bold text-primary" data-testid="text-summary-total-deposit">${actualDeposit.toFixed(2)}</div>
            </div>
          </div>
        </CardContent>
      </Card>

      {onFinalSubmit && reconciliationId && (
        <Card className="bg-primary/5 border-primary/20">
          <CardContent className="pt-6">
            <div className="space-y-4">
              <div className="space-y-2">
                <h3 className="text-lg font-semibold">Final Submission (required)</h3>
                <p className="text-sm text-muted-foreground">
                  {isSubmitted
                    ? "This reconciliation has been submitted and cannot be edited. Print the receipt to go with the deposit."
                    : "You must submit this reconciliation to finish. Once submitted, it cannot be edited."}
                </p>
              </div>
              <Button
                onClick={onFinalSubmit}
                size="lg"
                className="w-full"
                disabled={isSubmitted || isSubmitting}
                variant={isSubmitted ? "secondary" : "default"}
                data-testid="button-final-submit"
              >
                {isSubmitted ? (
                  <>
                    <CheckCircle className="h-4 w-4 mr-2" />
                    Submitted
                  </>
                ) : (
                  <>
                    <Send className="h-4 w-4 mr-2" />
                    {isSubmitting ? "Submitting..." : "Submit Reconciliation"}
                  </>
                )}
              </Button>
            </div>
          </CardContent>
        </Card>
      )}

      <Button
        onClick={onPrintReceipt}
        variant="outline"
        className="w-full"
        size="lg"
        disabled={!isSubmitted}
        data-testid="button-print-receipt"
      >
        <Printer className="h-4 w-4 mr-2" />
        {isSubmitted ? "Print Receipt" : "Print Receipt (available after submitting)"}
      </Button>

      <div className="print-receipt hidden" data-testid="print-receipt">
        <h1 style={{ fontSize: "20px", fontWeight: 700, textAlign: "center" }}>Deposit Receipt</h1>
        <p style={{ textAlign: "center", fontSize: "12px" }}>
          {new Date().toLocaleString()} &middot; Reconciliation #{reconciliationId}
        </p>
        {storeName && (
          <p style={{ textAlign: "center", fontSize: "14px", fontWeight: 600 }}>{storeName}</p>
        )}
        <p style={{ fontSize: "14px", margin: "12px 0" }}>
          Employee (digital signature): <strong>{employeeName}</strong>
        </p>
        <table style={{ width: "100%", fontSize: "14px", borderCollapse: "collapse" }}>
          <tbody>
            <tr><td>Cash for deposit</td><td style={{ textAlign: "right" }}>${cashForDeposit.toFixed(2)}</td></tr>
            {checkLines.map((c, i) => (
              <tr key={i}>
                <td>Check #{c.number || "N/A"} {c.name ? `(${c.name})` : ""}</td>
                <td style={{ textAlign: "right" }}>${c.amount.toFixed(2)}</td>
              </tr>
            ))}
            <tr><td><strong>Total deposit</strong></td><td style={{ textAlign: "right" }}><strong>${actualDeposit.toFixed(2)}</strong></td></tr>
            <tr><td>Expected deposit</td><td style={{ textAlign: "right" }}>${expectedDeposit.toFixed(2)}</td></tr>
            <tr><td>Difference</td><td style={{ textAlign: "right" }}>{difference > 0 ? "+" : ""}${difference.toFixed(2)}</td></tr>
          </tbody>
        </table>
        {salesData.notes && <p style={{ fontSize: "12px", marginTop: "12px" }}>Notes: {salesData.notes}</p>}
      </div>

      {salesData.notes && (
        <Card>
          <CardHeader>
            <CardTitle className="text-lg">Notes</CardTitle>
          </CardHeader>
          <CardContent>
            <p className="text-muted-foreground">{salesData.notes}</p>
          </CardContent>
        </Card>
      )}
    </div>
  );
}