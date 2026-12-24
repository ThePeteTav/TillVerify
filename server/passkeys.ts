// Passkeys (Face ID, Touch ID, Windows Hello, fingerprint) as the second sign-in step.
// The browser hands over the public key and authenticator data ready to use (WebAuthn level 2),
// so Node's own crypto is all that's needed to check them.
import { createHash, createPublicKey, randomBytes, verify, type KeyObject } from "node:crypto";
import { APP_DOMAIN } from "@shared/domain";

export const newChallenge = () => randomBytes(32).toString("base64url");

/** What a passkey is tied to: one passkey works on tillverify.com and every company address. */
export const rpIdFor = (hostname: string) =>
  hostname === APP_DOMAIN || hostname.endsWith(`.${APP_DOMAIN}`) ? APP_DOMAIN : hostname;

const sha256 = (data: Buffer | string) => createHash("sha256").update(data).digest();

const USER_PRESENT = 0x01;
const USER_VERIFIED = 0x04;
const HAS_CREDENTIAL = 0x40;

interface Expected {
  challenge: string;
  rpId: string;
}

/** A base64url field from the browser, or an error if it isn't a sensible one. */
function bytes(value: unknown): Buffer {
  if (typeof value !== "string" || !value || value.length > 4000 || !/^[A-Za-z0-9_-]+$/.test(value)) {
    throw new Error("Bad passkey data");
  }
  return Buffer.from(value, "base64url");
}

/** The checks every passkey response must pass. Returns the authenticator's flags and counter. */
function checkResponse(type: "webauthn.create" | "webauthn.get", clientData: Buffer, authData: Buffer, expected: Expected) {
  const client = JSON.parse(clientData.toString("utf8"));
  if (client.type !== type || client.challenge !== expected.challenge || client.crossOrigin === true) return null;
  const { hostname, protocol } = new URL(client.origin);
  if (hostname !== expected.rpId && !hostname.endsWith(`.${expected.rpId}`)) return null;
  if (protocol !== "https:" && hostname !== "localhost") return null;
  if (authData.length < 37 || !authData.subarray(0, 32).equals(sha256(expected.rpId))) return null;
  // The person was there and proved it was them (face, finger or device PIN).
  const needed = USER_PRESENT | USER_VERIFIED;
  if ((authData[32] & needed) !== needed) return null;
  return { flags: authData[32], counter: authData.readUInt32BE(33) };
}

function readKey(publicKey: Buffer, algorithm: number): KeyObject | null {
  const key = createPublicKey({ key: publicKey, format: "der", type: "spki" });
  if (algorithm === -7) return key.asymmetricKeyType === "ec" && key.asymmetricKeyDetails?.namedCurve === "prime256v1" ? key : null;
  if (algorithm === -257) return key.asymmetricKeyType === "rsa" ? key : null;
  return null;
}

/** A new passkey from the browser. Returns what to keep, or null if anything doesn't add up. */
export function checkRegistration(body: any, expected: Expected) {
  try {
    const authData = bytes(body?.authenticatorData);
    const seen = checkResponse("webauthn.create", bytes(body.clientDataJSON), authData, expected);
    if (!seen || !(seen.flags & HAS_CREDENTIAL)) return null;
    // The credential's ID is inside the signed data: 16 bytes of model ID, a length, then the ID.
    const id = bytes(body.id);
    if (authData.length < 55 || !authData.subarray(55, 55 + authData.readUInt16BE(53)).equals(id)) return null;
    const publicKey = bytes(body.publicKey);
    if (!readKey(publicKey, body.algorithm)) return null;
    return {
      credentialId: id.toString("base64url"),
      publicKey: publicKey.toString("base64url"),
      algorithm: body.algorithm as number,
      counter: seen.counter,
    };
  } catch {
    return null;
  }
}

/** A sign-in with a saved passkey. Returns the new counter, or null if it isn't genuine. */
export function checkSignIn(
  body: any,
  saved: { publicKey: string; algorithm: number; counter: number },
  expected: Expected,
): number | null {
  try {
    const authData = bytes(body?.authenticatorData);
    const clientData = bytes(body.clientDataJSON);
    const seen = checkResponse("webauthn.get", clientData, authData, expected);
    const key = readKey(Buffer.from(saved.publicKey, "base64url"), saved.algorithm);
    if (!seen || !key) return null;
    if (!verify("sha256", Buffer.concat([authData, sha256(clientData)]), key, bytes(body.signature))) return null;
    // A counter that goes backwards means the key has been copied. Synced passkeys always send 0.
    if ((seen.counter || saved.counter) && seen.counter <= saved.counter) return null;
    return seen.counter;
  } catch {
    return null;
  }
}
