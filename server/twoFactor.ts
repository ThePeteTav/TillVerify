import crypto from "node:crypto";
import * as OTPAuth from "otpauth";
import QRCode from "qrcode";
import { storage } from "./storage";
import type { Employee } from "@shared/schema";

// Two-step login with an authenticator app (Google/Microsoft Authenticator, Authy, 1Password...).
// Free standard (TOTP, RFC 6238): no third-party service is involved.

const PERIOD = 30;
const ISSUER = "TillVerify";

// The secret is encrypted before it goes in the database, using a key derived from SESSION_SECRET.
// (Keep SESSION_SECRET the same, or two-step logins stop working and need resetting.)
function key(): Buffer {
  const base = process.env.SESSION_SECRET;
  if (!base) throw new Error("SESSION_SECRET is not set");
  return crypto.createHash("sha256").update(`tillverify-totp-v1:${base}`).digest();
}

export function encryptSecret(plain: string): string {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), enc].map((b) => b.toString("base64")).join(".");
}

export function decryptSecret(stored: string): string {
  const [iv, tag, enc] = stored.split(".").map((p) => Buffer.from(p, "base64"));
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(enc), decipher.final()]).toString("utf8");
}

function makeTotp(secretBase32: string, label: string) {
  return new OTPAuth.TOTP({
    issuer: ISSUER,
    label,
    algorithm: "SHA1",
    digits: 6,
    period: PERIOD,
    secret: OTPAuth.Secret.fromBase32(secretBase32),
  });
}

/** A brand-new secret plus the QR code the person scans. */
export async function newEnrollment(employee: Employee) {
  const secret = new OTPAuth.Secret({ size: 20 });
  const totp = makeTotp(secret.base32, `${employee.name} (ID ${employee.loginId})`);
  const uri = totp.toString();
  return { secret: secret.base32, uri, qr: await QRCode.toDataURL(uri, { margin: 1, width: 220 }) };
}

/** Returns the 30-second step the code belongs to, or null if the code is wrong. */
export function checkCode(secretBase32: string, code: string): number | null {
  const token = code.replace(/\s+/g, "");
  if (!/^\d{6}$/.test(token)) return null;
  const delta = makeTotp(secretBase32, "check").validate({ token, window: 1 });
  if (delta === null) return null;
  return Math.floor(Date.now() / 1000 / PERIOD) + delta;
}

// ---- Recovery codes: ten one-time codes for when the phone is lost ----

const ALPHABET = "abcdefghjkmnpqrstuvwxyz23456789"; // no look-alike characters

function randomCode(): string {
  let out = "";
  for (let i = 0; i < 10; i++) out += ALPHABET[crypto.randomInt(ALPHABET.length)];
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

const normalizeRecovery = (code: string) => code.toLowerCase().replace(/[^a-z0-9]/g, "");
const hashRecovery = (code: string) => crypto.createHash("sha256").update(normalizeRecovery(code)).digest("hex");

export function newRecoveryCodes(): { plain: string[]; hashed: string[] } {
  const plain = Array.from({ length: 10 }, randomCode);
  return { plain, hashed: plain.map(hashRecovery) };
}

/**
 * Checks a sign-in code: either the 6-digit app code or an unused recovery code.
 * A used app code or recovery code can never be used again.
 */
export async function verifySecondStep(employee: Employee, code: string): Promise<boolean> {
  if (!employee.totpEnabled || !employee.totpSecret) return false;
  const trimmed = String(code ?? "").trim();

  if (/^[\d\s]{6,7}$/.test(trimmed)) {
    const step = checkCode(decryptSecret(employee.totpSecret), trimmed);
    if (step === null) return false;
    return storage.useTotpStep(employee.id, step);
  }

  const normalized = normalizeRecovery(trimmed);
  if (normalized.length !== 10) return false;
  const hashed = hashRecovery(trimmed);
  const remaining = employee.recoveryCodes ?? [];
  if (!remaining.includes(hashed)) return false;
  await storage.setRecoveryCodes(employee.id, remaining.filter((h) => h !== hashed));
  return true;
}
