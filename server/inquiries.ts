// Sends what a visitor typed into the public inquiry form to the site owner.
// INQUIRY_WEBHOOK_URL is a Power Automate flow that e-mails it on. The address it
// goes to is set in that flow, so no e-mail password is kept here.
import type { Express } from "express";
import rateLimit from "express-rate-limit";
import { inquirySchema, type Inquiry } from "@shared/inquiry";

const limiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: 5,
  // Only messages that went through count, so a typo or an outage doesn't lock anyone out.
  skipFailedRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  message: { error: "You've sent several messages already. Please try again in an hour." },
});

// The flow puts `body` into an HTML e-mail, so what visitors type must stay plain text.
const escapeHtml = (text: string) =>
  text.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function emailFor(inquiry: Inquiry) {
  const rows: [string, string][] = [
    ["Name", inquiry.name],
    ["Business", inquiry.company],
    ["E-mail", inquiry.email],
    ["Phone", inquiry.phone],
    ["Number of stores", inquiry.stores],
    ["Message", inquiry.message],
  ];
  return {
    subject: `New TillVerify inquiry: ${inquiry.company.replace(/\s+/g, " ")}`,
    body: rows
      .filter(([, value]) => value)
      .map(([label, value]) => `<p><b>${label}:</b> ${escapeHtml(value).replace(/\r?\n/g, "<br>")}</p>`)
      .join(""),
    replyTo: inquiry.email,
  };
}

export function registerInquiryRoute(app: Express) {
  app.post("/api/public/inquiry", limiter, async (req, res) => {
    const parsed = inquirySchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.issues[0].message });
    // Spam gets the same answer as a real message, so it learns nothing.
    if (parsed.data.website) return res.json({ ok: true });

    const url = process.env.INQUIRY_WEBHOOK_URL;
    const failed = { error: "We couldn't send your message just now. Please try again in a little while." };
    if (!url) {
      console.error("Inquiry not sent: INQUIRY_WEBHOOK_URL is not set.");
      return res.status(503).json(failed);
    }
    try {
      const sent = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(emailFor(parsed.data)),
        redirect: "error",
        signal: AbortSignal.timeout(10_000),
      });
      if (!sent.ok) throw new Error(`the flow answered ${sent.status}`);
      res.json({ ok: true });
    } catch (error: any) {
      // The URL is a secret, so only the reason is logged.
      console.error(`Inquiry not sent: ${error?.name === "TimeoutError" ? "timed out" : "request failed"}`);
      res.status(502).json(failed);
    }
  });
}
