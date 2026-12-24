import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Trash2 } from "lucide-react";

interface ClosedDay {
  date: string;
  name: string;
}

interface Props {
  days: ClosedDay[];
  saving: boolean;
  onSave: (days: ClosedDay[], done: () => void) => void;
}

const label = (date: string) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString("en-US", {
    timeZone: "UTC", weekday: "long", month: "long", day: "numeric", year: "numeric",
  });

// Holidays: dates when nothing is sent to anyone.
export default function ClosedDays({ days, saving, onSave }: Props) {
  const [date, setDate] = useState("");
  const [name, setName] = useState("");
  const today = new Date().toLocaleDateString("en-CA"); // 2026-12-25
  const upcoming = days.filter((d) => d.date >= today);

  const add = () =>
    onSave(
      [...days.filter((d) => d.date !== date), { date, name: name.trim() }].sort((a, b) => a.date.localeCompare(b.date)),
      () => { setDate(""); setName(""); },
    );

  return (
    <Card>
      <CardHeader>
        <CardTitle>Closed days (holidays)</CardTitle>
        <p className="text-sm text-muted-foreground">
          No reminders or alerts go out on these days, and anything due then waits for the next open day. They apply to
          every store in this company.
        </p>
      </CardHeader>
      <CardContent className="space-y-3" data-testid="closed-days">
        {upcoming.length === 0 && <p className="text-sm text-muted-foreground">No closed days coming up.</p>}
        {upcoming.map((d) => (
          <div key={d.date} className="flex items-center justify-between gap-2 border-b pb-2 text-sm">
            <span>{label(d.date)}{d.name ? `: ${d.name}` : ""}</span>
            <Button type="button" variant="ghost" size="icon" aria-label={`Remove ${label(d.date)}`} title="Remove"
              disabled={saving} onClick={() => onSave(days.filter((x) => x.date !== d.date), () => {})}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <form className="flex flex-wrap items-end gap-3" onSubmit={(e) => { e.preventDefault(); if (date && !saving) add(); }}>
          <div className="space-y-2">
            <Label htmlFor="closed-date">Date</Label>
            <Input id="closed-date" type="date" min={today} value={date} onChange={(e) => setDate(e.target.value)} data-testid="input-closed-date" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="closed-name">Name (optional)</Label>
            <Input id="closed-name" maxLength={60} placeholder="Christmas" value={name} onChange={(e) => setName(e.target.value)} data-testid="input-closed-name" />
          </div>
          <Button type="submit" disabled={!date || saving} data-testid="button-add-closed-day">Add closed day</Button>
        </form>
      </CardContent>
    </Card>
  );
}
