import { useEffect, useRef, useState } from "react";
import { Input } from "@/components/ui/input";

interface NumericFieldProps
  extends Omit<React.ComponentProps<typeof Input>, "value" | "onChange" | "type" | "inputMode"> {
  value: number;
  onValueChange: (value: number) => void;
  /** Whole numbers only (for counting coins and bills). Default is dollars with up to 2 decimals. */
  integer?: boolean;
}

// A number box that starts blank (shows a faint 0), selects its contents when
// clicked into, and treats blank as 0.
export default function NumericField({ value, onValueChange, integer, ...rest }: NumericFieldProps) {
  const [text, setText] = useState(value ? String(value) : "");
  const justFocused = useRef(false);

  // If the parent changes the value (for example a new store's starting cash), follow it.
  useEffect(() => {
    if ((parseFloat(text) || 0) !== value) setText(value ? String(value) : "");
  }, [value]);

  const allowed = integer ? /^\d*$/ : /^\d*\.?\d{0,2}$/;

  return (
    <Input
      {...rest}
      type="text"
      inputMode={integer ? "numeric" : "decimal"}
      placeholder="0"
      autoComplete="off"
      value={text}
      onFocus={(e) => {
        e.target.select();
        justFocused.current = true;
      }}
      // Without this, the browser clears the selection when the mouse button is released.
      onMouseUp={(e) => {
        if (justFocused.current) e.preventDefault();
        justFocused.current = false;
      }}
      onChange={(e) => {
        const next = e.target.value;
        if (!allowed.test(next)) return;
        setText(next);
        onValueChange(integer ? parseInt(next, 10) || 0 : parseFloat(next) || 0);
      }}
    />
  );
}
