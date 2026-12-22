import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { apiRequest, queryClient } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import { useAuth } from "@/hooks/useAuth";
import { applyBrand } from "@/lib/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Copy } from "lucide-react";
import { isOwnerLevel } from "@shared/roles";
import { type Company, cleanError, loginLink } from "./shared";

export default function CompanyTab({ company }: { company: Company }) {
  const { user } = useAuth();
  const { toast } = useToast();
  const isPlatform = user?.role === "admin";
  const canRename = isOwnerLevel(user?.role ?? "");
  const [name, setName] = useState(company.name);
  const [slug, setSlug] = useState(company.slug);
  const [color, setColor] = useState(company.primaryColor);
  const [logo, setLogo] = useState(company.logo ?? "");

  useEffect(() => {
    setName(company.name);
    setSlug(company.slug);
    setColor(company.primaryColor);
    setLogo(company.logo ?? "");
  }, [company.id, company.name, company.slug, company.primaryColor, company.logo]);

  const saveMutation = useMutation({
    mutationFn: async () => {
      const body: Record<string, unknown> = { primaryColor: color, logo: logo || null };
      if (canRename) {
        body.name = name;
        body.slug = slug;
      }
      return (await apiRequest("PUT", `/api/companies/${company.id}`, body)).json();
    },
    onSuccess: (updated: Company) => {
      queryClient.invalidateQueries({ queryKey: ["/api/companies"] });
      // A company admin changing their own colors sees them right away.
      if (!isPlatform) {
        queryClient.invalidateQueries({ queryKey: ["/api/auth/user"] });
        applyBrand(updated.primaryColor);
      }
      toast({ title: "Saved" });
    },
    onError: (error: Error) => toast({ title: "Couldn't save", description: cleanError(error), variant: "destructive" }),
  });

  const handleLogo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp|gif)$/.test(file.type)) {
      toast({ title: "Wrong file type", description: "Please use a PNG, JPG, WEBP or GIF image.", variant: "destructive" });
      return;
    }
    if (file.size > 2 * 1024 * 1024) {
      toast({ title: "File too large", description: "Please pick an image under 2MB.", variant: "destructive" });
      return;
    }
    const reader = new FileReader();
    reader.onloadend = () => setLogo(reader.result as string);
    reader.readAsDataURL(file);
  };

  const link = loginLink(slug);

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle>Login Link</CardTitle>
          <p className="text-sm text-muted-foreground">
            Employees bookmark this link. It shows {company.name}'s logo and colors, and only {company.name}'s employee IDs work on it.
          </p>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="flex gap-2">
            <Input readOnly value={link} className="font-mono text-sm" data-testid="text-login-link" />
            <Button
              variant="outline"
              onClick={() => { navigator.clipboard?.writeText(link); toast({ title: "Link copied" }); }}
              data-testid="button-copy-link"
            >
              <Copy className="h-4 w-4 mr-2" />
              Copy
            </Button>
          </div>
          {canRename && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
              <div className="space-y-2">
                <Label htmlFor="co-name">Company name</Label>
                <Input id="co-name" value={name} onChange={(e) => setName(e.target.value)} data-testid="input-company-name" />
              </div>
              <div className="space-y-2">
                <Label htmlFor="co-slug">Link name</Label>
                <Input
                  id="co-slug"
                  value={slug}
                  onChange={(e) => setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ""))}
                  data-testid="input-company-slug"
                />
                <p className="text-xs text-muted-foreground">Changing this changes the link, so employees would need a new bookmark.</p>
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Branding</CardTitle>
        </CardHeader>
        <CardContent className="space-y-6">
          <div className="space-y-2">
            <Label>Logo (PNG, JPG, WEBP or GIF, max 2MB)</Label>
            {logo ? (
              <div className="space-y-2">
                <img src={logo} alt="Company logo" className="max-h-24 object-contain border rounded p-2 bg-white" />
                <Button type="button" variant="outline" size="sm" onClick={() => setLogo("")}>Remove Logo</Button>
              </div>
            ) : (
              <Input type="file" accept="image/png,image/jpeg,image/webp,image/gif" onChange={handleLogo} data-testid="input-company-logo" />
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="co-color">Main color</Label>
            <div className="flex items-center gap-3">
              <input
                id="co-color"
                type="color"
                value={color}
                onChange={(e) => setColor(e.target.value)}
                className="h-10 w-16 rounded border cursor-pointer"
                data-testid="input-company-color"
              />
              <span className="font-mono text-sm">{color}</span>
              <span className="inline-block rounded px-3 py-1 text-sm" style={{ backgroundColor: color, color: "#fff" }}>Preview</span>
            </div>
          </div>
          <Button onClick={() => saveMutation.mutate()} disabled={saveMutation.isPending} data-testid="button-save-company">
            {saveMutation.isPending ? "Saving..." : "Save"}
          </Button>
        </CardContent>
      </Card>
    </div>
  );
}
