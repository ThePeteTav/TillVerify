import { useEffect, useState } from "react";
import { useAuth, useLogout } from "@/hooks/useAuth";
import { useMutation, useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Calculator, LogOut, ShieldCheck, ArrowLeft, ClipboardCheck } from "lucide-react";
import { Link } from "wouter";
import SalesEntryForm, { type SalesData } from "@/components/SalesEntryForm";
import DenominationInput, { type DenominationCounts } from "@/components/DenominationInput";
import CheckEntry, { type CheckData, checkProblems } from "@/components/CheckEntry";
import VendorChecksEntry, {
  type VendorCheck,
  vendorCheckProblems,
  filledVendorChecks,
} from "@/components/VendorChecksEntry";
import ReconciliationResults from "@/components/ReconciliationResults";
import ChangeCredentialDialog from "@/components/ChangeCredentialDialog";
import CompanySwitcher from "@/components/CompanySwitcher";

type Step = 'sales' | 'counting' | 'results';

interface StoreRow {
  id: number;
  name: string;
  startingCash: string;
  tolerance: string;
}

const money = (n: number) => `$${n.toFixed(2)}`;

const NO_CHECKS: CheckData = {
  check1Date: "", check1Number: "", check1Name: "", check1Amount: 0,
  check2Date: "", check2Number: "", check2Name: "", check2Amount: 0,
  check3Date: "", check3Number: "", check3Name: "", check3Amount: 0,
};

function readableError(error: Error): string {
  const text = error.message.replace(/^\d+:\s*/, "");
  try {
    const parsed = JSON.parse(text);
    return parsed.error ?? parsed.message ?? text;
  } catch {
    return text;
  }
}

export default function Dashboard() {
  const { user } = useAuth();
  const logout = useLogout();
  const { toast } = useToast();
  const [currentStep, setCurrentStep] = useState<Step>('sales');
  const [salesData, setSalesData] = useState<SalesData | null>(null);
  const [denominationCounts, setDenominationCounts] = useState<DenominationCounts | null>(null);
  const [cashCount, setCashCount] = useState(0);
  const [checkData, setCheckData] = useState<CheckData>(NO_CHECKS);
  const [totalChecks, setTotalChecks] = useState(0);
  const [vendorChecks, setVendorChecks] = useState<VendorCheck[]>([]);
  const [storeId, setStoreId] = useState<number | null>(null);
  const [reconciliationId, setReconciliationId] = useState<number | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const [checkOverride, setCheckOverride] = useState(false);
  const [mismatchOpen, setMismatchOpen] = useState(false);
  const [confirmOpen, setConfirmOpen] = useState(false);

  const { data: stores = [] } = useQuery<StoreRow[]>({ queryKey: ['/api/my-stores'] });

  // One store: use it. Several: the person picks which one they're counting for.
  useEffect(() => {
    if (stores.length === 1) setStoreId(stores[0].id);
  }, [stores]);
  const store = stores.find((s) => s.id === storeId);

  const role = user?.role;
  const isElevated = role === 'manager' || role === 'company_admin' || role === 'owner';

  // Managers and company admins get a heads-up about deposits waiting for them to verify.
  const { data: pending } = useQuery<unknown[]>({
    queryKey: ['/api/reconciliations?review=1&limit=100'],
    enabled: isElevated,
  });
  const pendingCount = pending?.length ?? 0;

  const submitMutation = useMutation({
    mutationFn: async () => {
      if (!salesData || !denominationCounts || !store) throw new Error("Missing information");
      let id = reconciliationId;
      if (!id) {
        const res = await apiRequest('POST', '/api/reconciliations', {
          storeId: store.id,
          cashSales: salesData.cashSales,
          checkSales: salesData.checkSales,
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
          vendorChecks: filledVendorChecks(vendorChecks),
          checkMismatchOverride: checkOverride,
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
          cashCount,
          notes: salesData.notes,
        });
        id = (await res.json()).id as number;
        setReconciliationId(id);
      }
      // Submitting is required, and is the final step.
      await apiRequest('POST', `/api/reconciliations/${id}/submit`, {});
      return id;
    },
    onSuccess: () => {
      setIsSubmitted(true);
      setConfirmOpen(false);
      setCurrentStep('results');
    },
    onError: (error: Error) => {
      toast({ title: "Couldn't submit", description: readableError(error), variant: "destructive" });
    },
  });

  const handleSalesSubmit = () => {
    if (!salesData || !store) return;
    setCurrentStep('counting');
  };

  const handleBackToSales = () => {
    setDenominationCounts(null);
    setCashCount(0);
    setCheckData(NO_CHECKS);
    setTotalChecks(0);
    setVendorChecks([]);
    setCurrentStep('sales');
  };

  const handleReview = () => {
    if (!salesData) return;
    if (!denominationCounts) {
      toast({ title: "Almost there", description: "Count the cash in the drawer first.", variant: "destructive" });
      return;
    }

    const problem = checkProblems(checkData) || vendorCheckProblems(vendorChecks);
    if (problem) {
      toast({ title: "Almost there", description: problem, variant: "destructive" });
      return;
    }

    setCheckOverride(false);
    if (Math.abs(salesData.checkSales - totalChecks) > 0.01) {
      setMismatchOpen(true);
      return;
    }
    setConfirmOpen(true);
  };

  const resetReconciliation = () => {
    setCurrentStep('sales');
    setSalesData(null);
    setDenominationCounts(null);
    setCashCount(0);
    setCheckData(NO_CHECKS);
    setTotalChecks(0);
    setVendorChecks([]);
    setReconciliationId(null);
    setIsSubmitted(false);
    setCheckOverride(false);
    if (stores.length > 1) setStoreId(null);
  };

  const getStepTitle = () => {
    switch (currentStep) {
      case 'sales': return 'Step 1: Enter Sales Data';
      case 'counting': return 'Step 2: Count Cash Drawer';
      case 'results': return 'Step 3: Done';
    }
  };

  const userInitials = (user?.name || '')
    .split(' ')
    .map((part) => part.charAt(0))
    .join('')
    .slice(0, 2)
    .toUpperCase() || 'U';

  const cashForDeposit = salesData ? cashCount - salesData.startingCash : 0;
  const vendorTotal = vendorChecks.reduce((sum, v) => sum + v.amount, 0);
  const company = user?.company;

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b bg-card">
        <div className="container mx-auto px-4 py-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-4">
            {company?.logo ? (
              <img src={company.logo} alt={company.name} className="h-10 max-w-[160px] object-contain" />
            ) : (
              <Calculator className="h-8 w-8 text-primary" />
            )}
            <div>
              <h1 className="text-xl sm:text-2xl font-bold">Cash Reconciliation</h1>
              <p className="text-sm text-muted-foreground">{getStepTitle()}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex items-center gap-3">
              <Avatar>
                <AvatarFallback>{userInitials}</AvatarFallback>
              </Avatar>
              <div className="sm:text-right">
                <p className="text-sm font-medium">{user?.name || 'Employee'}</p>
                <p className="text-xs text-muted-foreground">
                  {company?.name}{store ? ` · ${store.name}` : ''}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {isElevated ? (
                <Link href="/admin">
                  <Button variant="outline" data-testid="button-admin-panel">
                    <ShieldCheck className="h-4 w-4 mr-2" />
                    Manage
                  </Button>
                </Link>
              ) : null}
              <CompanySwitcher />
              <ChangeCredentialDialog />
              <Button variant="outline" onClick={logout} data-testid="button-logout">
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
          <div className="flex items-center justify-center gap-2 sm:gap-8">
            {[
              { n: 1, label: 'Sales Data', step: 'sales' as Step },
              { n: 2, label: 'Cash Count', step: 'counting' as Step },
              { n: 3, label: 'Done', step: 'results' as Step },
            ].map(({ n, label, step }, i) => {
              const order: Step[] = ['sales', 'counting', 'results'];
              const done = order.indexOf(currentStep) > i;
              const active = currentStep === step;
              return (
                <div key={step} className="flex items-center gap-2 sm:gap-8">
                  {i > 0 && <div className={`h-0.5 w-3 sm:w-16 ${done || active ? 'bg-chart-2' : 'bg-muted'}`} />}
                  <div className={`flex items-center gap-2 ${active ? 'text-primary' : done ? 'text-chart-2' : 'text-muted-foreground'}`}>
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center ${
                      active ? 'bg-primary text-primary-foreground' : done ? 'bg-chart-2 text-white' : 'bg-muted'
                    }`}>
                      {n}
                    </div>
                    <span className="text-sm sm:text-base font-medium whitespace-nowrap">{label}</span>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* Main Content */}
      <main className="container mx-auto px-4 py-8">
        {(user?.pausedStores?.length ?? 0) > 0 && (
          <Alert className="max-w-2xl mx-auto mb-6" data-testid="alert-store-paused">
            <AlertDescription>
              {user!.pausedStores.join(", ")} {user!.pausedStores.length === 1 ? "is" : "are"} paused. Nothing has been
              deleted. Please ask your company's owner to contact TillVerify.
            </AlertDescription>
          </Alert>
        )}
        {stores.length === 0 && !user?.pausedStores?.length && (
          <Alert variant="destructive" className="max-w-4xl mx-auto mb-6">
            <AlertDescription>
              Your account isn't assigned to a store yet, so you can't submit a reconciliation. Ask your manager to assign you one.
            </AlertDescription>
          </Alert>
        )}

        {isElevated && pendingCount > 0 && currentStep === 'sales' && (
          <Alert className="max-w-4xl mx-auto mb-6">
            <ClipboardCheck className="h-4 w-4" />
            <AlertDescription className="flex items-center justify-between gap-4">
              <span>
                {pendingCount} deposit{pendingCount === 1 ? '' : 's'} waiting for you to verify.
              </span>
              <Link href="/admin">
                <Button size="sm" data-testid="button-go-review">Review now</Button>
              </Link>
            </AlertDescription>
          </Alert>
        )}

        {currentStep === 'sales' && (
          <div className="max-w-4xl mx-auto space-y-6">
            {stores.length > 1 && (
              <Card>
                <CardContent className="pt-6 space-y-2">
                  <Label>Which store are you counting for?</Label>
                  <Select value={storeId ? String(storeId) : ''} onValueChange={(v) => setStoreId(parseInt(v))}>
                    <SelectTrigger data-testid="select-store">
                      <SelectValue placeholder="Choose a store" />
                    </SelectTrigger>
                    <SelectContent>
                      {stores.map((s) => (
                        <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </CardContent>
              </Card>
            )}
            <SalesEntryForm
              key={store?.id ?? 'none'}
              onSalesDataChange={setSalesData}
              onSubmit={handleSalesSubmit}
              isLoading={false}
              disabled={!store}
              startingCash={store?.startingCash ? parseFloat(store.startingCash) : 0}
            />
          </div>
        )}

        {currentStep === 'counting' && (
          <div className="max-w-4xl mx-auto space-y-6">
            <Button
              variant="outline"
              onClick={handleBackToSales}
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

            <VendorChecksEntry onChange={setVendorChecks} />

            {salesData && (
              <Card>
                <CardHeader>
                  <CardTitle>Totals: Cash & Check</CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">Cash for Deposit:</span>
                    <span className="font-semibold" data-testid="text-cash-for-deposit">{money(cashForDeposit)}</span>
                  </div>
                  <div className="flex justify-between items-center">
                    <span className="text-sm text-muted-foreground">Total Checks:</span>
                    <span className="font-semibold" data-testid="text-total-checks-summary">{money(totalChecks)}</span>
                  </div>
                  {vendorTotal > 0 && (
                    <div className="flex justify-between items-center">
                      <span className="text-sm text-muted-foreground">Vendor Checks:</span>
                      <span className="font-semibold">{money(vendorTotal)}</span>
                    </div>
                  )}
                  <div className="border-t pt-3 flex justify-between items-center">
                    <span className="text-base font-semibold">Total Deposit:</span>
                    <span className="text-2xl font-bold text-primary" data-testid="text-total-deposit-summary">
                      {money(cashForDeposit + totalChecks + vendorTotal)}
                    </span>
                  </div>
                </CardContent>
              </Card>
            )}

            <div className="flex justify-center">
              <Button
                onClick={handleReview}
                size="lg"
                className="w-full max-w-md"
                disabled={submitMutation.isPending}
                data-testid="button-submit-cash-count"
              >
                Review &amp; Submit
              </Button>
            </div>
          </div>
        )}

        {currentStep === 'results' && salesData && reconciliationId && (
          <div className="max-w-4xl mx-auto space-y-6">
            <ReconciliationResults
              cashForDeposit={cashForDeposit}
              checkData={checkData}
              vendorChecks={filledVendorChecks(vendorChecks)}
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

      {/* The entered checks don't add up to the check sales: let them fix a typo, or go ahead if the check really is for that amount. */}
      <AlertDialog open={mismatchOpen} onOpenChange={setMismatchOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Check Mismatch</AlertDialogTitle>
            <AlertDialogDescription>
              Check sales ({money(salesData?.checkSales ?? 0)}) does not match the total of the checks you entered ({money(totalChecks)}).
              If you typed a check amount wrong, go back and fix it. If the check really is written for that amount, you can submit anyway.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel data-testid="button-mismatch-fix">Go back and fix</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                setCheckOverride(true);
                setMismatchOpen(false);
                setConfirmOpen(true);
              }}
              data-testid="button-mismatch-submit-anyway"
            >
              Submit anyway, the amount matches the check
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Final confirmation. Submitting can't be undone. */}
      <AlertDialog open={confirmOpen} onOpenChange={(open) => { if (!submitMutation.isPending && !reconciliationId) setConfirmOpen(open); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Submit this reconciliation?</AlertDialogTitle>
            <AlertDialogDescription>
              Once you submit, it can't be changed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between"><span>Cash for deposit</span><span>{money(cashForDeposit)}</span></div>
            <div className="flex justify-between"><span>Checks</span><span>{money(totalChecks)}</span></div>
            {vendorTotal > 0 && <div className="flex justify-between"><span>Vendor checks</span><span>{money(vendorTotal)}</span></div>}
            <div className="flex justify-between border-t pt-2 text-base font-semibold">
              <span>Total deposit</span><span>{money(cashForDeposit + totalChecks + vendorTotal)}</span>
            </div>
          </div>
          <AlertDialogFooter>
            {!reconciliationId && (
              <AlertDialogCancel disabled={submitMutation.isPending} data-testid="button-confirm-cancel">Go back</AlertDialogCancel>
            )}
            <Button
              onClick={() => submitMutation.mutate()}
              disabled={submitMutation.isPending}
              data-testid="button-final-submit"
            >
              {submitMutation.isPending ? "Submitting..." : reconciliationId ? "Try submitting again" : "Submit"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
