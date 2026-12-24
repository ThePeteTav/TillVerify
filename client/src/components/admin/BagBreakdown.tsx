import { closerTotal } from "@shared/deposit";
import { type ReconciliationRow, money } from "./shared";

const PIECES = [
  ["hundreds", "$100"], ["fifties", "$50"], ["twenties", "$20"], ["tens", "$10"], ["fives", "$5"], ["ones", "$1"],
  ["quarters", "quarters"], ["dimes", "dimes"], ["nickels", "nickels"], ["pennies", "pennies"],
] as const;

function Line({ label, value, strong, bad }: { label: string; value: string; strong?: boolean; bad?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? "font-semibold" : ""} ${bad ? "text-destructive" : ""}`}>
      <span>{label}</span>
      <span className="whitespace-nowrap">{value}</span>
    </div>
  );
}

/** What should be in the bag and why, shown once both counts are saved and can't change. */
export default function BagBreakdown({ record }: { record: ReconciliationRow }) {
  const n = (v: string | number | null | undefined) => Number(v) || 0;
  const expected = closerTotal(record);
  const counted = n(record.verifyCount2);
  const off = counted - expected;
  const checks = ([1, 2, 3] as const)
    .map((i) => ({ number: record[`check${i}Number`], name: record[`check${i}Name`], amount: n(record[`check${i}Amount`]) }))
    .filter((c) => c.amount > 0);
  const pieces = PIECES.filter(([key]) => n(record[key]) > 0).map(([key, label]) => `${record[key]} x ${label}`);

  return (
    <div className="rounded-md border p-3 space-y-1 text-sm" data-testid="bag-breakdown">
      <p className="font-medium">
        What {record.userName} entered at closing, {new Date(record.submittedAt ?? record.createdAt).toLocaleString()}
      </p>
      <Line label="Cash counted in the drawer" value={money(record.cashCount)} />
      <Line label="Less starting cash that stays in the drawer" value={money(-n(record.startingCash))} />
      {checks.map((c, i) => (
        <Line key={i} label={`Check #${c.number ?? ""} ${c.name ?? ""}`} value={money(c.amount)} />
      ))}
      {record.vendorChecks.map((v) => (
        <Line key={v.id} label={`Vendor check #${v.checkNumber} ${v.name}`} value={money(v.amount)} />
      ))}
      <div className="border-t pt-1 space-y-1">
        <Line label="Should be in the bag" value={money(expected)} strong />
        <Line label="You counted" value={money(counted)} />
        <Line label={off < 0 ? "The bag is short" : "The bag is over"} value={money(Math.abs(off))} strong bad />
      </div>
      {pieces.length > 0 && <p className="text-xs text-muted-foreground pt-1">Closing drawer count: {pieces.join(", ")}</p>}
      {record.notes && <p className="text-xs text-muted-foreground">Closing note: {record.notes}</p>}
    </div>
  );
}
