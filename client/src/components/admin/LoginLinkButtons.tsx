import { useToast } from "@/hooks/use-toast";
import { Button } from "@/components/ui/button";
import { Copy, ExternalLink } from "lucide-react";
import { loginLink } from "./shared";

// "Open" shows the company's login page in a new tab; "Copy" puts the link on the clipboard.
export default function LoginLinkButtons({ slug }: { slug: string }) {
  const { toast } = useToast();
  const link = loginLink(slug);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      toast({ title: "Link copied", description: link });
    } catch {
      // Clipboard can be blocked by the browser; show the link so it can be copied by hand.
      window.prompt("Copy this link:", link);
    }
  };

  return (
    <div className="flex items-center gap-2">
      <Button variant="outline" size="sm" asChild data-testid={`button-open-login-${slug}`}>
        <a href={link} target="_blank" rel="noopener noreferrer">
          <ExternalLink className="h-4 w-4 mr-2" />
          Open login page
        </a>
      </Button>
      <Button variant="outline" size="sm" onClick={copy} data-testid={`button-copy-login-${slug}`}>
        <Copy className="h-4 w-4 mr-2" />
        Copy link
      </Button>
    </div>
  );
}
