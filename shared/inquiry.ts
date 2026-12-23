import { z } from "zod";

// The "get in touch" form on the public site.
export const inquirySchema = z.object({
  name: z.string().trim().min(1, "Please enter your name").max(100),
  company: z.string().trim().min(1, "Please enter your business name").max(100),
  email: z.string().trim().email("Please enter a valid e-mail address").max(200),
  phone: z.string().trim().max(40).default(""),
  stores: z.string().trim().max(20).default(""),
  message: z.string().trim().max(2000, "Please keep the message under 2,000 characters").default(""),
  // Hidden from people; only automated spam fills it in.
  website: z.string().max(200).default(""),
});

export type Inquiry = z.infer<typeof inquirySchema>;
