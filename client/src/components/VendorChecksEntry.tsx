import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { Truck, Plus, Trash2 } from "lucide-react";
import NumericField from "@/components/NumericField";

export interface VendorCheck {
  checkDate: string;
  checkNumber: string;
  name: string;
  amount: number;
}

interface Row extends VendorCheck {
  id: number;
}

interface VendorChecksEntryProps {
  onChange: (checks: VendorCheck[]) => void;
}

const blank = (id: number): Row => ({ id, checkDate: "", checkNumber: "", name: "", amount: 0 });

/** Rows left completely empty are ignored. A row with anything filled in must be complete. */
export function vendorCheckProblems(rows: VendorCheck[]): string | null {
  for (let i = 0; i < rows.length; i++) {
    const r = rows[i];
    const touched = r.checkDate || r.checkNumber.trim() || r.name.trim() || r.amount > 0;
    if (touched && (!r.checkDate || !r.checkNumber.trim() || !r.name.trim() || !(r.amount > 0))) {
      return `Vendor check #${i + 1} needs a date, check number, vendor name and amount.`;
    }
  }
  return null;
}

export function filledVendorChecks(rows: VendorCheck[]): VendorCheck[] {
  return rows.filter((r) => r.checkDate || r.checkNumber.trim() || r.name.trim() || r.amount > 0);
}

export default function VendorChecksEntry({ onChange }: VendorChecksEntryProps) {
  const [rows, setRows] = useState<Row[]>([]);
  const [nextId, setNextId] = useState(1);

  const update = (next: Row[]) => {
    setRows(next);
    onChange(next.map(({ id, ...rest }) => rest));
  };

  const add = () => {
    update([...rows, blank(nextId)]);
    setNextId(nextId + 1);
  };

  const change = (id: number, patch: Partial<VendorCheck>) =>
    update(rows.map((r) => (r.id === id ? { ...r, ...patch } : r)));

  const total = rows.reduce((sum, r) => sum + r.amount, 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Truck className="h-5 w-5" />
          Vendor Checks
        </CardTitle>
        <p className="text-sm text-muted-foreground">
          Checks from vendors that go in the deposit but aren't in the POS. They don't count for or against your reconciliation.
        </p>
      </CardHeader>
      <CardContent className="space-y-4">
        {rows.map((row, index) => (
          <div key={row.id} className="space-y-3 p-4 border rounded-md">
            <div className="flex items-center justify-between">
              <h4 className="text-sm font-medium">Vendor Check #{index + 1}</h4>
              <Button
                variant="ghost"
                size="icon"
                onClick={() => update(rows.filter((r) => r.id !== row.id))}
                data-testid={`button-remove-vendor-check-${index + 1}`}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-2">
                <Label htmlFor={`vc${row.id}Date`}>Check Date <span className="text-destructive">*</span></Label>
                <Input
                  id={`vc${row.id}Date`}
                  type="date"
                  value={row.checkDate}
                  onChange={(e) => change(row.id, { checkDate: e.target.value })}
                  data-testid={`input-vendor-check${index + 1}-date`}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`vc${row.id}Number`}>Check # <span className="text-destructive">*</span></Label>
                <Input
                  id={`vc${row.id}Number`}
                  value={row.checkNumber}
                  placeholder="Check number"
                  onChange={(e) => change(row.id, { checkNumber: e.target.value })}
                  data-testid={`input-vendor-check${index + 1}-number`}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`vc${row.id}Name`}>Vendor Name <span className="text-destructive">*</span></Label>
                <Input
                  id={`vc${row.id}Name`}
                  value={row.name}
                  placeholder="Who is it from?"
                  onChange={(e) => change(row.id, { name: e.target.value })}
                  data-testid={`input-vendor-check${index + 1}-name`}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor={`vc${row.id}Amount`}>Amount <span className="text-destructive">*</span></Label>
                <NumericField
                  id={`vc${row.id}Amount`}
                  value={row.amount}
                  onValueChange={(n) => change(row.id, { amount: n })}
                  data-testid={`input-vendor-check${index + 1}-amount`}
                />
              </div>
            </div>
          </div>
        ))}

        <Button variant="outline" onClick={add} className="w-full" data-testid="button-add-vendor-check">
          <Plus className="h-4 w-4 mr-2" />
          {rows.length === 0 ? "Add a Vendor Check" : "Add Another Vendor Check"}
        </Button>

        {rows.length > 0 && (
          <div className="pt-4 border-t flex justify-between items-center">
            <span className="text-lg font-medium">Total Vendor Checks:</span>
            <span className="text-2xl font-bold" data-testid="text-total-vendor-checks">${total.toFixed(2)}</span>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
