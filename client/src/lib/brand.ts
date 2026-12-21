// Applies a company's brand color to the app's theme (the "primary" color that
// buttons, links and highlights use). Pass null to go back to the default.

function hexToHsl(hex: string): { h: number; s: number; l: number } | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;
  let h = 0;
  let s = 0;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
    else if (max === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
    h *= 60;
  }
  return { h: Math.round(h), s: Math.round(s * 100), l: Math.round(l * 100) };
}

const VARS = ["--primary", "--primary-foreground", "--ring", "--sidebar-primary", "--sidebar-ring", "--chart-1"];

export function applyBrand(color: string | null | undefined) {
  const root = document.documentElement;
  const hsl = color ? hexToHsl(color) : null;
  if (!hsl) {
    VARS.forEach((v) => root.style.removeProperty(v));
    return;
  }
  const value = `${hsl.h} ${hsl.s}% ${hsl.l}%`;
  // Light brand colors need dark text on buttons.
  const foreground = hsl.l > 62 ? "0 0% 10%" : "0 0% 98%";
  root.style.setProperty("--primary", value);
  root.style.setProperty("--ring", value);
  root.style.setProperty("--sidebar-primary", value);
  root.style.setProperty("--sidebar-ring", value);
  root.style.setProperty("--chart-1", value);
  root.style.setProperty("--primary-foreground", foreground);
}
