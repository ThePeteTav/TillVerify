import { useState } from "react";
import { Building2 } from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

// For a Company Admin who was assigned to more than one company: pick which one to work in.
// Everyone else never sees this.
export default function CompanySwitcher() {
  const { user } = useAuth();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const companies = user?.companies ?? [];
  if (!user?.company || companies.length < 2) return null;

  const change = async (value: string) => {
    if (Number(value) === user.company?.id) return;
    setBusy(true);
    try {
      await apiRequest("POST", "/api/auth/switch-company", { companyId: Number(value) });
      // A full reload makes sure nothing from the other company is left on screen.
      window.location.assign("/");
    } catch (error: any) {
      setBusy(false);
      toast({ title: "Couldn't switch company", description: error?.message, variant: "destructive" });
    }
  };

  return (
    <div className="flex items-center gap-2" data-testid="company-switcher">
      <Building2 className="h-4 w-4 text-muted-foreground" />
      <Select value={String(user.company.id)} onValueChange={change} disabled={busy}>
        <SelectTrigger className="w-[190px]" aria-label="Company" data-testid="select-company">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {companies.map((c) => (
            <SelectItem key={c.id} value={String(c.id)} data-testid={`option-company-${c.slug}`}>
              {c.name}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
