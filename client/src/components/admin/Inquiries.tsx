import { useQuery } from "@tanstack/react-query";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { SavedInquiry } from "@shared/schema";

// Everything sent through the public website's form. Only the platform owner sees this.
export default function Inquiries() {
  const { data: rows = [], isLoading } = useQuery<SavedInquiry[]>({ queryKey: ["/api/inquiries"] });

  return (
    <Card>
      <CardHeader>
        <CardTitle>Website inquiries</CardTitle>
        <p className="text-sm text-muted-foreground">Sent through the contact form on the website. Newest first.</p>
      </CardHeader>
      <CardContent className="space-y-3">
        {isLoading && <p className="text-muted-foreground">Loading...</p>}
        {!isLoading && rows.length === 0 && <p className="text-muted-foreground">None yet.</p>}
        {rows.map((r) => (
          <div key={r.id} className="border rounded-md p-4 space-y-1 text-sm" data-testid={`inquiry-${r.id}`}>
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-medium">{r.company}</span>
              <span className="text-muted-foreground">{new Date(r.createdAt).toLocaleString()}</span>
              {!r.emailed && <Badge variant="destructive">E-mail not sent</Badge>}
            </div>
            <div>
              {r.name} &middot; <a className="text-primary underline break-all" href={`mailto:${r.email}`}>{r.email}</a>
              {r.phone && <> &middot; {r.phone}</>}
              {r.stores && <> &middot; Stores: {r.stores}</>}
            </div>
            {r.message && <p className="whitespace-pre-wrap break-words">{r.message}</p>}
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
