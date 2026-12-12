// Pure Web Crypto implementation of RFC 8292 (VAPID ES256) and RFC 8291 (aes128gcm)
// Compatible with Cloudflare Workers and Node.js 22+ with zero external dependencies.

const textEncoder = new TextEncoder();

export function base64UrlEncode(input) {
  const bytes = input instanceof Uint8Array ? input : new Uint8Array(input);
  let binary = "";
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, "");
}

export function base64UrlDecode(str) {
  if (typeof str !== "string" || !str) {
    throw new Error("Invalid base64url string");
  }
  const normalized = str.replace(/-/g, "+").replace(/_/g, "/");
  const pad = normalized.length % 4 === 0 ? "" : "=".repeat(4 - (normalized.length % 4));
  const binary = atob(normalized + pad);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function concatBytes(...arrays) {
  let total = 0;
  for (const arr of arrays) total += arr.length;
  const out = new Uint8Array(total);
  let offset = 0;
  for (const arr of arrays) {
    out.set(arr, offset);
    offset += arr.length;
  }
  return out;
}

async function hmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"]
  );
  const sig = await crypto.subtle.sign("HMAC", key, dataBytes);
  return new Uint8Array(sig);
}

/**
 * Generates a P-256 VAPID keypair in standard base64url raw format:
 * - publicKey: 65-byte uncompressed EC point (0x04 || x || y)
 * - privateKey: 32-byte raw scalar d
 */
export async function generateVapidKeys() {
  const keyPair = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" },
    true,
    ["sign", "verify"]
  );
  const pubRaw = new Uint8Array(await crypto.subtle.exportKey("raw", keyPair.publicKey));
  const privJwk = await crypto.subtle.exportKey("jwk", keyPair.privateKey);
  return {
    publicKey: base64UrlEncode(pubRaw),
    privateKey: privJwk.d,
  };
}

async function importVapidSigningKey(publicKey, privateKey) {
  const pubBytes = base64UrlDecode(publicKey);
  if (pubBytes.length !== 65 || pubBytes[0] !== 0x04) {
    throw new Error("VAPID publicKey must be a 65-byte uncompressed P-256 point");
  }
  const x = base64UrlEncode(pubBytes.subarray(1, 33));
  const y = base64UrlEncode(pubBytes.subarray(33, 65));

  return crypto.subtle.importKey(
    "jwk",
    {
      kty: "EC",
      crv: "P-256",
      x,
      y,
      d: privateKey,
      ext: false,
    },
    { name: "ECDSA", namedCurve: "P-256" },
    false,
    ["sign"]
  );
}

async function signVapidAuthHeader({
  origin,
  subject,
  publicKey,
  signingKey,
  expirationSeconds = 12 * 3600,
  nowMs = Date.now(),
}) {
  const header = { typ: "JWT", alg: "ES256" };
  const payload = {
    aud: origin,
    exp: Math.floor(nowMs / 1000) + expirationSeconds,
    sub: subject || "mailto:admin@amli.app",
  };

  const unsignedToken = `${base64UrlEncode(textEncoder.encode(JSON.stringify(header)))}.${base64UrlEncode(textEncoder.encode(JSON.stringify(payload)))}`;
  const sigBuffer = await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" },
    signingKey,
    textEncoder.encode(unsignedToken)
  );
  const jwt = `${unsignedToken}.${base64UrlEncode(new Uint8Array(sigBuffer))}`;

  return `vapid t=${jwt}, k=${publicKey}`;
}

/**
 * Creates a per-run VAPID signer context that imports the ECDSA P-256 JWK once
 * and caches signed ES256 Authorization headers by push endpoint origin.
 */
export function createVapidSigner({
  subject,
  publicKey,
  privateKey,
  expirationSeconds = 12 * 3600,
  nowMs = Date.now(),
}) {
  let signingKeyPromise = null;
  const authHeaderByOrigin = new Map();

  function getSigningKey() {
    if (!signingKeyPromise) {
      signingKeyPromise = importVapidSigningKey(publicKey, privateKey).catch((err) => {
        signingKeyPromise = null;
        throw err;
      });
    }
    return signingKeyPromise;
  }

  async function getAuthHeader(endpoint) {
    const origin = new URL(endpoint).origin;
    let headerPromise = authHeaderByOrigin.get(origin);
    if (!headerPromise) {
      headerPromise = (async () => {
        const signingKey = await getSigningKey();
        return signVapidAuthHeader({
          origin,
          subject,
          publicKey,
          signingKey,
          expirationSeconds,
          nowMs,
        });
      })().catch((err) => {
        authHeaderByOrigin.delete(origin);
        throw err;
      });
      authHeaderByOrigin.set(origin, headerPromise);
    }
    return headerPromise;
  }

  return {
    getAuthHeader,
  };
}

/**
 * Creates an RFC 8292 VAPID Authorization header using ES256 (ECDSA P-256 + SHA-256).
 */
export async function createVapidAuthHeader({
  endpoint,
  subject,
  publicKey,
  privateKey,
  expirationSeconds = 12 * 3600,
  nowMs = Date.now(),
  signer = null,
}) {
  if (signer && typeof signer.getAuthHeader === "function") {
    return signer.getAuthHeader(endpoint);
  }
  const origin = new URL(endpoint).origin;
  const signingKey = await importVapidSigningKey(publicKey, privateKey);
  return signVapidAuthHeader({
    origin,
    subject,
    publicKey,
    signingKey,
    expirationSeconds,
    nowMs,
  });
}

/**
 * Encrypts a UTF-8 string or Uint8Array payload according to RFC 8291 (aes128gcm).
 */
export async function encryptWebPushPayload(payload, p256dhBase64Url, authBase64Url) {
  const uaPublicBytes = base64UrlDecode(p256dhBase64Url);
  const authSecret = base64UrlDecode(authBase64Url);
  if (uaPublicBytes.length !== 65 || uaPublicBytes[0] !== 0x04) {
    throw new Error("Subscriber p256dh key must be a 65-byte uncompressed P-256 point");
  }
  if (authSecret.length !== 16) {
    throw new Error("Subscriber auth secret must be 16 bytes");
  }

  const uaPublicKey = await crypto.subtle.importKey(
    "raw",
    uaPublicBytes,
    { name: "ECDH", namedCurve: "P-256" },
    false,
    []
  );

  const asKeyPair = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" },
    true,
    ["deriveBits"]
  );
  const asPublicBytes = new Uint8Array(await crypto.subtle.exportKey("raw", asKeyPair.publicKey));

  const sharedSecretBits = await crypto.subtle.deriveBits(
    { name: "ECDH", public: uaPublicKey },
    asKeyPair.privateKey,
    256
  );
  const sharedSecret = new Uint8Array(sharedSecretBits);

  const salt = crypto.getRandomValues(new Uint8Array(16));

  // RFC 8291 Section 3.3 key schedule
  const prkKey = await hmacSha256(authSecret, sharedSecret);
  const keyInfo = concatBytes(
    textEncoder.encode("WebPush: info\0"),
    uaPublicBytes,
    asPublicBytes,
    new Uint8Array([0x01])
  );
  const ikm = await hmacSha256(prkKey, keyInfo);

  // RFC 8188 Section 2.2 CEK and NONCE derivation
  const prk = await hmacSha256(salt, ikm);
  const cekFull = await hmacSha256(
    prk,
    concatBytes(textEncoder.encode("Content-Encoding: aes128gcm\0"), new Uint8Array([0x01]))
  );
  const cek = cekFull.subarray(0, 16);

  const nonceFull = await hmacSha256(
    prk,
    concatBytes(textEncoder.encode("Content-Encoding: nonce\0"), new Uint8Array([0x01]))
  );
  const nonce = nonceFull.subarray(0, 12);

  const aesKey = await crypto.subtle.importKey(
    "raw",
    cek,
    { name: "AES-GCM" },
    false,
    ["encrypt"]
  );

  const plaintextBytes = typeof payload === "string" ? textEncoder.encode(payload) : new Uint8Array(payload);
  // RFC 8188 final record delimiter 0x02
  const paddedPlaintext = concatBytes(plaintextBytes, new Uint8Array([0x02]));

  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt(
      { name: "AES-GCM", iv: nonce, tagLength: 128 },
      aesKey,
      paddedPlaintext
    )
  );

  // Content-coding header: salt(16) || rs(4, 4096) || idlen(1, 65) || keyid(65)
  const header = new Uint8Array(16 + 4 + 1 + asPublicBytes.length);
  header.set(salt, 0);
  const view = new DataView(header.buffer);
  view.setUint32(16, 4096, false);
  header[20] = asPublicBytes.length;
  header.set(asPublicBytes, 21);

  return concatBytes(header, ciphertext);
}

/**
 * Sends a VAPID-signed, aes128gcm-encrypted Web Push message to a push subscription.
 */
export async function sendWebPush(subscription, payloadObj, vapidConfig, fetchImpl = fetch) {
  const payloadStr = typeof payloadObj === "string" ? payloadObj : JSON.stringify(payloadObj);
  const body = await encryptWebPushPayload(
    payloadStr,
    subscription.keys.p256dh,
    subscription.keys.auth
  );
  const authHeader = await createVapidAuthHeader({
    endpoint: subscription.endpoint,
    subject: vapidConfig.subject,
    publicKey: vapidConfig.publicKey,
    privateKey: vapidConfig.privateKey,
    signer: vapidConfig.signer,
  });

  const res = await fetchImpl(subscription.endpoint, {
    method: "POST",
    headers: {
      Authorization: authHeader,
      "Content-Encoding": "aes128gcm",
      "Content-Type": "application/octet-stream",
      TTL: String(vapidConfig.ttl ?? 300),
      Urgency: "high",
    },
    body,
  });

  return {
    ok: res.ok,
    status: res.status,
    expired: res.status === 404 || res.status === 410,
  };
}
