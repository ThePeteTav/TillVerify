import { useEffect, useState } from "react";
import { useMutation } from "@tanstack/react-query";
import { Link } from "wouter";
import { ArrowLeft, CheckCircle } from "lucide-react";
import { apiRequest } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { cleanError } from "@/components/admin/shared";

const EMPTY = { name: "", company: "", email: "", phone: "", stores: "", message: "", website: "" };

export default function Inquiry() {
  const [form, setForm] = useState(EMPTY);
  const [problem, setProblem] = useState("");
  // Buttons low on the front page would otherwise open this part-way down.
  useEffect(() => { window.scrollTo(0, 0); }, []);
  const send = useMutation({
    mutationFn: async () => { await apiRequest("POST", "/api/public/inquiry", form); },
    onError: (error: Error) => setProblem(cleanError(error)),
  });

  const field = (key: keyof typeof EMPTY) => ({
    id: `inquiry-${key}`,
    "data-testid": `input-inquiry-${key}`,
    value: form[key],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
      setForm((current) => ({ ...current, [key]: e.target.value })),
  });

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setProblem("");
    send.mutate();
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-background to-muted/20">
      <header className="border-b bg-background">
        <div className="container mx-auto px-4 py-4 flex items-center justify-between gap-4">
          <Link href="/">
            <img src="/tillverify-logo.png" alt="TillVerify home" className="h-9 sm:h-10 w-auto dark:bg-white dark:rounded dark:p-1" />
          </Link>
          <Link href="/" className="flex items-center gap-1 text-primary hover:underline">
            <ArrowLeft className="h-4 w-4" />
            Back
          </Link>
        </div>
      </header>

      <main className="container mx-auto px-4 py-12 max-w-xl">
        {send.isSuccess ? (
          <Card data-testid="inquiry-sent">
            <CardContent className="p-8 text-center space-y-4">
              <CheckCircle className="h-12 w-12 text-primary mx-auto" />
              <h1 className="text-2xl font-bold">Thanks, {form.name.trim()}!</h1>
              <p className="text-muted-foreground">We got your message and will be in touch at {form.email.trim()}.</p>
              <Button asChild variant="outline"><Link href="/">Back to the home page</Link></Button>
            </CardContent>
          </Card>
        ) : (
          <Card>
            <CardHeader>
              <CardTitle className="text-2xl">Get started with TillVerify</CardTitle>
              <p className="text-muted-foreground">Tell us about your business and we'll be in touch.</p>
            </CardHeader>
            <CardContent>
              <form onSubmit={submit} className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="inquiry-name">Your name</Label>
                  <Input {...field("name")} required autoComplete="name" maxLength={100} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="inquiry-company">Business name</Label>
                  <Input {...field("company")} required autoComplete="organization" maxLength={100} />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="inquiry-email">E-mail</Label>
                  <Input {...field("email")} required type="email" autoComplete="email" maxLength={200} />
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label htmlFor="inquiry-phone">Phone (optional)</Label>
                    <Input {...field("phone")} type="tel" autoComplete="tel" maxLength={40} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="inquiry-stores">Number of stores (optional)</Label>
                    <Input {...field("stores")} inputMode="numeric" maxLength={20} />
                  </div>
                </div>
                <div className="space-y-2">
                  <Label htmlFor="inquiry-message">Anything else? (optional)</Label>
                  <Textarea {...field("message")} rows={4} maxLength={2000} />
                </div>
                {/* A trap for spam programs: people never see or reach it. */}
                <input {...field("website")} name="website" tabIndex={-1} autoComplete="off" aria-hidden="true" className="hidden" />
                {problem && <p role="alert" className="text-sm text-destructive" data-testid="text-inquiry-problem">{problem}</p>}
                <Button type="submit" size="lg" className="w-full" disabled={send.isPending} data-testid="button-send-inquiry">
                  {send.isPending ? "Sending..." : "Send"}
                </Button>
              </form>
            </CardContent>
          </Card>
        )}
      </main>
    </div>
  );
}
