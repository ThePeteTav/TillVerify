// Talking to the device's passkey prompt (Face ID, Touch ID, Windows Hello, fingerprint).

export interface SignInOptions {
  challenge: string;
  rpId: string;
  allow: string[];
}

export interface SetupOptions {
  challenge: string;
  rpId: string;
  user: { id: string; name: string; displayName: string };
  exclude: string[];
}

export const passkeysSupported = () => !!window.PublicKeyCredential && !!navigator.credentials;

const toBytes = (text: string) =>
  Uint8Array.from(atob(text.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));

const toText = (buffer: ArrayBuffer) =>
  btoa(String.fromCharCode(...Array.from(new Uint8Array(buffer))))
    .replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/** Null when the person cancels or the browser won't ask without a tap. */
const orNull = (error: any) => {
  if (error?.name === "NotAllowedError" || error?.name === "AbortError") return null;
  throw error;
};

export async function createPasskey(o: SetupOptions) {
  const made = await navigator.credentials.create({
    publicKey: {
      challenge: toBytes(o.challenge),
      rp: { id: o.rpId, name: "TillVerify" },
      user: { id: toBytes(o.user.id), name: o.user.name, displayName: o.user.displayName },
      pubKeyCredParams: [{ type: "public-key", alg: -7 }, { type: "public-key", alg: -257 }],
      authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
      excludeCredentials: o.exclude.map((id) => ({ type: "public-key" as const, id: toBytes(id) })),
      attestation: "none",
      timeout: 60_000,
    },
  }).catch((error) => {
    if (error?.name === "InvalidStateError") throw new Error("This device already has a passkey for your account.");
    return orNull(error);
  }) as PublicKeyCredential | null;
  if (!made) return null;
  const response = made.response as AuthenticatorAttestationResponse;
  const key = response.getPublicKey?.();
  if (!key) throw new Error("This browser is too old to set up a passkey. Update it and try again.");
  return {
    id: made.id,
    publicKey: toText(key),
    algorithm: response.getPublicKeyAlgorithm(),
    authenticatorData: toText(response.getAuthenticatorData()),
    clientDataJSON: toText(response.clientDataJSON),
  };
}

export async function signInWithPasskey(o: SignInOptions) {
  const used = await navigator.credentials.get({
    publicKey: {
      challenge: toBytes(o.challenge),
      rpId: o.rpId,
      allowCredentials: o.allow.map((id) => ({ type: "public-key" as const, id: toBytes(id) })),
      userVerification: "required",
      timeout: 60_000,
    },
  }).catch(orNull) as PublicKeyCredential | null;
  if (!used) return null;
  const response = used.response as AuthenticatorAssertionResponse;
  return {
    id: used.id,
    authenticatorData: toText(response.authenticatorData),
    clientDataJSON: toText(response.clientDataJSON),
    signature: toText(response.signature),
  };
}

/** A name for the list, so it's clear which device each passkey is on. */
export function deviceName() {
  const agent = navigator.userAgent;
  if (/iPhone/.test(agent)) return "iPhone";
  if (/iPad/.test(agent)) return "iPad";
  if (/Android/.test(agent)) return "Android device";
  if (/Windows/.test(agent)) return "Windows computer";
  if (/Mac/.test(agent)) return "Mac";
  return "This device";
}
