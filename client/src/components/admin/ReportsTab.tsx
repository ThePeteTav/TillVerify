import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Download, Eye, Lock } from "lucide-react";
import ReportDialog from "./ReportDialog";
import VoidControls from "./VoidControls";
import { Checkbox } from "@/components/ui/checkbox";
import { selfChecked, versusTm } from "@shared/deposit";
import {
  type ReconciliationRow,
  type StoreRow,
  cleanError,
  downloadFile,
  money,
  withCompany,
} from "./shared";

export function VerificationBadge({ status }: { status: ReconciliationRow["verificationStatus"] }) {
  switch (status) {
    case "verified": return <Badge className="bg-green-600 hover:bg-green-600">Verified</Badge>;
    case "confirmed_off": return <Badge variant="destructive">Confirmed off</Badge>;
    case "awaiting_approval": return <Badge className="bg-amber-500 hover:bg-amber-500">Needs approval</Badge>;
    case "approved": return <Badge className="bg-green-600 hover:bg-green-600">Approved</Badge>;
    case "pending": return <Badge variant="outline">Waiting</Badge>;
    default: return <span className="text-muted-foreground">—</span>;
  }
}

export default function ReportsTab({ companyId, companyName }: { companyId: number | null; companyName?: string }) {
  const { toast } = useToast();
  const [storeId, setStoreId] = useState("all");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [downloading, setDownloading] = useState(false);
  const [viewing, setViewing] = useState<ReconciliationRow | null>(null);
  const [showVoided, setShowVoided] = useState(false);

  const { data: stores = [] } = useQuery<StoreRow[]>({ queryKey: [withCompany("/api/stores", companyId)] });

  const listParams = new URLSearchParams({ limit: "200" });
  if (companyId) listParams.set("companyId", String(companyId));
  if (storeId !== "all") listParams.set("storeId", storeId);
  if (showVoided) listParams.set("voided", "1");
  const listUrl = `/api/reconciliations?${listParams}`;
  const { data: rows = [], isLoading } = useQuery<ReconciliationRow[]>({ queryKey: [listUrl] });

  const exportExcel = async () => {
    const p = new URLSearchParams();
    if (companyId) p.set("companyId", String(companyId));
    if (storeId !== "all") p.set("storeId", storeId);
    if (from) p.set("from", from);
    if (to) p.set("to", to);
    if (showVoided) p.set("voided", "1");
    setDownloading(true);
    try {
      await downloadFile(`/api/export/excel?${p}`, "reconciliations.xlsx");
    } catch (e: any) {
      toast({ title: "Couldn't export", description: cleanError(e), variant: "destructive" });
    } finally {
      setDownloading(false);
    }
  };

  const downloadPdf = async (id: number) => {
    try {
      await downloadFile(`/api/reconciliations/${id}/pdf`, `reconciliation-${id}.pdf`);
    } catch (e: any) {
      toast({ title: "Couldn't download", description: cleanError(e), variant: "destructive" });
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle>Reports{companyName ? ` — ${companyName}` : ""}</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="flex flex-wrap items-end gap-4">
          <div className="space-y-2 min-w-[180px]">
            <Label>Store</Label>
            <Select value={storeId} onValueChange={setStoreId}>
              <SelectTrigger data-testid="select-report-store"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="all">All stores</SelectItem>
                {stores.map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-2">
            <Label htmlFor="rep-from">From</Label>
            <Input id="rep-from" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
          </div>
          <div className="space-y-2">
            <Label htmlFor="rep-to">To</Label>
            <Input id="rep-to" type="date" value={to} onChange={(e) => setTo(e.target.value)} />
          </div>
          <Button onClick={exportExcel} disabled={downloading} data-testid="button-export-excel">
            <Download className="h-4 w-4 mr-2" />
            {downloading ? "Preparing..." : "Export to Excel"}
          </Button>
          <label className="flex items-center gap-2 text-sm cursor-pointer h-10">
            <Checkbox checked={showVoided} onCheckedChange={(v) => setShowVoided(v === true)} data-testid="checkbox-show-voided" />
            Show voided
          </label>
        </div>
        <p className="text-xs text-muted-foreground">
          The Excel file has one tab for each store.
          {rows.some((r) => r.locked) && " Deposits still waiting to be verified are locked and left out of your export."}
        </p>

        {isLoading ? (
          <p className="text-muted-foreground">Loading...</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Date</TableHead>
                <TableHead>Store</TableHead>
                <TableHead>Employee</TableHead>
                <TableHead>Cash Deposit</TableHead>
                <TableHead>Off vs POS</TableHead>
                <TableHead>Vendor Checks</TableHead>
                <TableHead>Morning Check</TableHead>
                <TableHead className="text-right">Report</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((r) => {
                // Once approved, compare the approved amount rather than the closer's count
                const approved = !!r.approvedAmount && !r.locked;
                const diff = approved ? versusTm(r) : Number(r.difference) || 0;
                return (
                  <TableRow key={r.id} className={r.voidStatus === "voided" ? "opacity-60" : ""} data-testid={`row-reconciliation-${r.id}`}>
                    <TableCell>{new Date(r.createdAt).toLocaleDateString()}</TableCell>
                    <TableCell>{r.storeName ?? "—"}</TableCell>
                    <TableCell>{r.userName}</TableCell>
                    <TableCell>{r.locked ? <span className="text-muted-foreground">Locked</span> : money(Number(r.cashCount) - Number(r.startingCash))}</TableCell>
                    <TableCell>
                      {(approved ? diff !== 0 : r.needsReview) ? <Badge variant="destructive">{diff === 0 ? "Check override" : money(diff)}</Badge> : <span className="text-muted-foreground">OK</span>}
                    </TableCell>
                    <TableCell>{r.vendorChecks.length > 0 ? `${money(r.vendorCheckTotal)} (${r.vendorChecks.length})` : "—"}</TableCell>
                    <TableCell>
                      {r.voidStatus === "voided" ? <Badge variant="destructive">Voided</Badge>
                        : r.voidStatus === "requested" ? <Badge variant="destructive">Void requested</Badge>
                        : <VerificationBadge status={r.verificationStatus} />}
                      {selfChecked(r) && <div className="text-xs text-muted-foreground">Self-checked</div>}
                    </TableCell>
                    <TableCell className="text-right whitespace-nowrap">
                      {/* A locked report can't be opened, so voiding it starts here */}
                      {r.locked && <VoidControls record={r} />}
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setViewing(r)}
                        disabled={r.locked}
                        title={r.locked ? "Unlocks once the deposit has been verified" : undefined}
                        data-testid={`button-view-${r.id}`}
                      >
                        {r.locked ? <Lock className="h-4 w-4 mr-2" /> : <Eye className="h-4 w-4 mr-2" />}
                        {r.locked ? "Locked" : "View"}
                      </Button>
                    </TableCell>
                  </TableRow>
                );
              })}
              {rows.length === 0 && (
                <TableRow><TableCell colSpan={8} className="text-center text-muted-foreground">No reconciliations yet.</TableCell></TableRow>
              )}
            </TableBody>
          </Table>
        )}
      </CardContent>
      <ReportDialog report={viewing} onClose={() => setViewing(null)} onDownload={downloadPdf} />
    </Card>
  );
}
