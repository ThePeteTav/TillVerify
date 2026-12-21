import { useState } from "react";
import { useAuth } from "@/hooks/useAuth";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Calculator, LogOut, ShieldCheck, ArrowLeft } from "lucide-react";
import { Link } from "wouter";
import SalesEntryForm, { type SalesData } from "@/components/SalesEntryForm";
import DenominationInput, { type DenominationCounts } from "@/components/DenominationInput";
import CheckEntry, { type CheckData } from "@/components/CheckEntry";
import ReconciliationResults from "@/components/ReconciliationResults";

type Step = 'sales' | 'counting' | 'results';

export default function Dashboard() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [currentStep, setCurrentStep] = useState<Step>('sales');
  const [salesData, setSalesData] = useState<SalesData | null>(null);
  const [denominationCounts, setDenominationCounts] = useState<DenominationCounts | null>(null);
  const [cashCount, setCashCount] = useState(0);
  const [checkData, setCheckData] = useState<CheckData | null>(null);
  const [totalChecks, setTotalChecks] = useState(0);
  const [reconciliationId, setReconciliationId] = useState<number | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);

  // Starting cash and tolerance come from this employee's store.
  const { data: store, error: storeError } = useQuery<{ name: string; startingCash: string; tolerance: string }>({
    queryKey: ['/api/my-store'],
  });

  const createReconciliationMutation = useMutation({
    mutationFn: async (data: any) => {
      const res = await apiRequest('POST', '/api/reconciliations', data);
      return await res.json();
    },
    onSuccess: (data: any) => {
      setReconciliationId(data.id);
      setCurrentStep('results');
      toast({
        title: "Success",
        description: "Reconciliation completed successfully",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const queryClient = useQueryClient();

  const handleLogout = async () => {
    try {
      await apiRequest('POST', '/api/auth/logout');
    } catch {
      // Even if the request fails, drop the local session view.
    }
    // Mark as logged out first (this switches the screen to the login page),
    // then forget everything else cached for this person.
    queryClient.setQueryData(['/api/auth/user'], null);
    queryClient.removeQueries({ predicate: (q) => q.queryKey[0] !== '/api/auth/user' });
  };

  const handleSalesSubmit = () => {
    if (!salesData) return;
    setCurrentStep('counting');
  };

  const handleCashCountSubmit = () => {
    if (!denominationCounts || !salesData || !checkData) return;
    
    if (Math.abs(salesData.checkSales - totalChecks) > 0.01) {
      toast({
        title: "Check Mismatch",
        description: `Check sales ($${salesData.checkSales.toFixed(2)}) does not match total checks entered ($${totalChecks.toFixed(2)}). Please verify.`,
        variant: "destructive",
      });
      return;
    }
    
    createReconciliationMutation.mutate({
      cashSales: salesData.cashSales,
      checkSales: totalChecks,
      cashOut: salesData.cashOut,
      startingCash: salesData.startingCash,
      check1Date: checkData.check1Date || null,
      check1Number: checkData.check1Number || null,
      check1Name: checkData.check1Name || null,
      check1Amount: checkData.check1Amount || 0,
      check2Date: checkData.check2Date || null,
      check2Number: checkData.check2Number || null,
      check2Name: checkData.check2Name || null,
      check2Amount: checkData.check2Amount || 0,
      check3Date: checkData.check3Date || null,
      check3Number: checkData.check3Number || null,
      check3Name: checkData.check3Name || null,
      check3Amount: checkData.check3Amount || 0,
      hundreds: denominationCounts.hundreds,
      fifties: denominationCounts.fifties,
      twenties: denominationCounts.twenties,
      tens: denominationCounts.tens,
      fives: denominationCounts.fives,
      ones: denominationCounts.ones,
      quarters: denominationCounts.quarters,
      dimes: denominationCounts.dimes,
      nickels: denominationCounts.nickels,
      pennies: denominationCounts.pennies,
      cashCount: cashCount,
      notes: salesData.notes,
    });
  };

  const handlePrintReceipt = () => {
    window.print();
  };

  const submitToGoogleSheetsMutation = useMutation({
    mutationFn: async (id: number) => {
      const res = await apiRequest('POST', `/api/reconciliations/${id}/submit`, {});
      return await res.json();
    },
    onSuccess: (data: any) => {
      setIsSubmitted(true);
      toast({
        title: "Success",
        description: "Reconciliation submitted. You can now print the receipt.",
      });
    },
    onError: (error: Error) => {
      toast({
        title: "Error",
        description: error.message,
        variant: "destructive",
      });
    },
  });

  const handleFinalSubmit = () => {
    if (reconciliationId && !isSubmitted) {
      submitToGoogleSheetsMutation.mutate(reconciliationId);
    }
  };

  const resetReconciliation = () => {
    setCurrentStep('sales');
    setSalesData(null);
    setDenominationCounts(null);
    setCashCount(0);
    setCheckData(null);
    setTotalChecks(0);
    setReconciliationId(null);
    setIsSubmitted(false);
  };

  const getStepTitle = () => {
    switch (currentStep) {
      case 'sales': return 'Step 1: Enter Sales Data';
      case 'counting': return 'Step 2: Count Cash Drawer';
      case 'results': return 'Step 3: Reconciliation Results';
    }
  };

  const getUserInitials = () => {
    const name = (user as any)?.name || '';
    return name
      .split(' ')
      .map((part: string) => part.charAt(0))
      .join('')
      .slice(0, 2)
      .toUpperCase() || 'U';
  };

  const role = (user as any)?.role;
  const isElevated = role === 'admin' || role === 'manager';

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between">
          <div className="flex items-center gap-4">
            <Calculator className="h-8 w-8 text-primary" />
            <div>
              <h1 className="text-2xl font-bold">Cash Reconciliation</h1>
              <p className="text-sm text-muted-foreground">{getStepTitle()}</p>
            </div>
          </div>
          
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-3">
              <Avatar>
                <AvatarFallback>{getUserInitials()}</AvatarFallback>
              </Avatar>
              <div className="text-right">
                <p className="text-sm font-medium">
                  {(user as any)?.name || 'Employee'}
                </p>
                <p className="text-xs text-muted-foreground capitalize">
                  {role || 'employee'}{(user as any)?.storeName ? ` · ${(user as any).storeName}` : ''}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {isElevated && (
                <Link href="/admin">
                  <Button variant="outline" data-testid="button-admin-panel">
                    <ShieldCheck className="h-4 w-4 mr-2" />
                    Admin
                  </Button>
                </Link>
              )}
              <Button variant="outline" onClick={handleLogout} data-testid="button-logout">
                <LogOut className="h-4 w-4 mr-2" />
                Logout
              </Button>
            </div>
          </div>
        </div>
      </header>

      {/* Progress Steps */}
      <div className="border-b bg-muted/20">
        <div className="container mx-auto px-4 py-4">
          <div className="flex items-center justify-center space-x-8">
            <div className={`flex items-center gap-2 ${
              currentStep === 'sales' ? 'text-primary' : 
              ['counting', 'results'].includes(currentStep) ? 'text-chart-2' : 'text-muted-foreground'
            }`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                currentStep === 'sales' ? 'bg-primary text-primary-foreground' :
                ['counting', 'results'].includes(currentStep) ? 'bg-chart-2 text-white' : 'bg-muted'
              }`}>
                1
              </div>
              <span className="font-medium">Sales Data</span>
            </div>
            
            <div className={`h-0.5 w-16 ${
              ['counting', 'results'].includes(currentStep) ? 'bg-chart-2' : 'bg-muted'
            }`} />
            
            <div className={`flex items-center gap-2 ${
              currentStep === 'counting' ? 'text-primary' : 
              currentStep === 'results' ? 'text-chart-2' : 'text-muted-foreground'
            }`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                currentStep === 'counting' ? 'bg-primary text-primary-foreground' :
                currentStep === 'results' ? 'bg-chart-2 text-white' : 'bg-muted'
              }`}>
                2
              </div>
              <span className="font-medium">Cash Count</span>
            </div>
            
            <div className={`h-0.5 w-16 ${
              currentStep === 'results' ? 'bg-chart-2' : 'bg-muted'
            }`} />
            
            <div className={`flex items-center gap-2 ${
              currentStep === 'results' ? 'text-primary' : 'text-muted-foreground'
            }`}>
              <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                currentStep === 'results' ? 'bg-primary text-primary-foreground' : 'bg-muted'
              }`}>
                3
              </div>
              <span className="font-medium">Results</span>
            </div>
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="container mx-auto px-4 py-8">
        {storeError && (
          <Alert variant="destructive" className="max-w-4xl mx-auto mb-6">
            <AlertDescription>
              Your account isn't assigned to a store yet, so you can't submit a reconciliation. Ask an admin to assign you one.
            </AlertDescription>
          </Alert>
        )}
        {currentStep === 'sales' && (
          <div className="max-w-4xl mx-auto">
            <SalesEntryForm
              onSalesDataChange={setSalesData}
              onSubmit={handleSalesSubmit}
              isLoading={false}
              startingCash={store?.startingCash ? parseFloat(store.startingCash) : 0}
            />
          </div>
        )}

        {currentStep === 'counting' && (
          <div className="max-w-4xl mx-auto space-y-6">
            <Button
              variant="outline"
              onClick={() => setCurrentStep('sales')}
              data-testid="button-back-to-sales"
            >
              <ArrowLeft className="h-4 w-4 mr-2" />
              Back to Sales Entry
            </Button>
            <DenominationInput
              onCountsChange={(counts, total) => {
                setDenominationCounts(counts);
                setCashCount(total);
              }}
            />
            
            <CheckEntry
              onCheckDataChange={(data, total) => {
                setCheckData(data);
                setTotalChecks(total);
              }}
            />
            
            <div className="flex justify-center">
              <Button
                onClick={handleCashCountSubmit}
                size="lg"
                className="w-full max-w-md"
                disabled={createReconciliationMutation.isPending}
                data-testid="button-submit-cash-count"
              >
                {createReconciliationMutation.isPending ? "Processing..." : "Submit Cash & Check Count"}
              </Button>
            </div>
            
            {salesData && (
              <Card className="mt-6">
                <CardHeader>
                  <CardTitle>Totals: Cash & Check</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">Cash for Deposit:</span>
                    <span className="font-semibold" data-testid="text-cash-for-deposit">
                      ${(cashCount - salesData.startingCash).toFixed(2)}
                    </span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">Total Checks:</span>
                    <span className="font-semibold" data-testid="text-total-checks-summary">
                      ${totalChecks.toFixed(2)}
                    </span>
                  </div>
                  <div className="border-t pt-3 flex justify-between items-center">
                    <span className="text-base font-semibold">Total Deposit:</span>
                    <span className="text-2xl font-bold text-primary" data-testid="text-total-deposit-summary">
                      ${(cashCount - salesData.startingCash + totalChecks).toFixed(2)}
                    </span>
                  </div>
                </CardContent>
              </Card>
            )}
          </div>
        )}

        {currentStep === 'results' && salesData && denominationCounts && checkData && (
          <div className="max-w-4xl mx-auto space-y-6">
            {!isSubmitted && (
              <Button
                variant="outline"
                onClick={() => setCurrentStep('counting')}
                data-testid="button-back-to-counting"
              >
                <ArrowLeft className="h-4 w-4 mr-2" />
                Back to Cash Count
              </Button>
            )}
            {isSubmitted && (
              <Alert>
                <AlertDescription>
                  This reconciliation has been submitted and cannot be edited. Print the receipt to go with the deposit, or start a new reconciliation.
                </AlertDescription>
              </Alert>
            )}
            <ReconciliationResults
              salesData={salesData}
              cashCount={cashCount}
              totalChecks={totalChecks}
              denominationCounts={denominationCounts}
              checkData={checkData}
              storeName={store?.name}
              tolerance={store?.tolerance ? parseFloat(store.tolerance) : undefined}
              employeeName={(user as any)?.name}
              reconciliationId={reconciliationId || undefined}
              isSubmitted={isSubmitted}
              onPrintReceipt={handlePrintReceipt}
              onFinalSubmit={handleFinalSubmit}
              isSubmitting={submitToGoogleSheetsMutation.isPending}
            />
            
            <div className="flex justify-center mt-8">
              <Button 
                onClick={resetReconciliation}
                variant="outline"
                size="lg"
                disabled={!isSubmitted}
                data-testid="button-new-reconciliation"
              >
                Start New Reconciliation
              </Button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}