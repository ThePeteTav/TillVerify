import { useRef } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  BODY_MAX, DEFAULT_TEMPLATES, EVENT_FIELDS, EVENT_INFO, FIELD_HELP, TITLE_MAX,
  renderTemplate, sampleValues, unknownFields,
  type MessageTemplate, type NotificationEvent,
} from "@shared/notificationTemplates";

// Edits one message: its title and text, with buttons that drop in the fields, and a preview.
export default function MessageEditor({
  event,
  template,
  onChange,
  onReset,
}: {
  event: NotificationEvent;
  template: MessageTemplate;
  onChange: (next: MessageTemplate) => void;
  onReset: () => void;
}) {
  const body = useRef<HTMLTextAreaElement>(null);
  const clicked = useRef(false); // until someone clicks into the text, a field goes at the end
  const preview = renderTemplate(event, template, sampleValues());
  const unknown = unknownFields(event, template);
  const button = EVENT_INFO[event].button;
  const changed = JSON.stringify(template) !== JSON.stringify(DEFAULT_TEMPLATES[event]);

  // Puts the field where the cursor was last left in the message.
  const insert = (field: string) => {
    const box = body.current;
    const start = clicked.current && box ? box.selectionStart : template.body.length;
    const end = clicked.current && box ? box.selectionEnd : template.body.length;
    const text = `{${field}}`;
    onChange({ ...template, body: template.body.slice(0, start) + text + template.body.slice(end) });
    requestAnimationFrame(() => {
      box?.focus();
      box?.setSelectionRange(start + text.length, start + text.length);
    });
  };

  return (
    <div className="space-y-3 rounded-md bg-muted/40 p-3">
      <div className="space-y-1">
        <Label htmlFor={`t-title-${event}`}>Title</Label>
        <Input id={`t-title-${event}`} value={template.title} maxLength={TITLE_MAX}
          onChange={(e) => onChange({ ...template, title: e.target.value })} data-testid={`input-title-${event}`} />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`t-body-${event}`}>Message</Label>
        <Textarea ref={body} id={`t-body-${event}`} rows={4} value={template.body} maxLength={BODY_MAX}
          onFocus={() => { clicked.current = true; }}
          onChange={(e) => onChange({ ...template, body: e.target.value })} data-testid={`input-body-${event}`} />
      </div>
      <div className="flex flex-wrap items-center gap-1">
        <span className="text-xs text-muted-foreground mr-1">Insert:</span>
        {EVENT_FIELDS[event].map((field) => (
          <Button key={field} type="button" variant="outline" size="sm" onClick={() => insert(field)}>
            {FIELD_HELP[field].label}
          </Button>
        ))}
      </div>
      {unknown.length > 0 && (
        <p className="text-xs text-destructive">{`{${unknown[0]}}`} can't be used in this message.</p>
      )}
      <div className="space-y-1">
        <span className="text-xs text-muted-foreground">Preview (made-up figures)</span>
        <div className="rounded-md border bg-background p-3 text-sm space-y-1" data-testid={`preview-${event}`}>
          <p className="font-semibold">{preview.title}</p>
          {preview.lines.map((line, i) => <p key={i}>{line}</p>)}
          {button && <span className="inline-block mt-1 rounded border px-2 py-1 text-xs">{button}</span>}
        </div>
      </div>
      {changed && (
        <Button type="button" variant="ghost" size="sm" onClick={onReset}>Reset to default</Button>
      )}
    </div>
  );
}
