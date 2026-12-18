import crypto from "node:crypto";

// Creates an HMAC-SHA256 hex signature for a webhook payload
export function signWebhookPayload(
  payload: string | Buffer,
  secret: string
): string {
  return crypto.createHmac("sha256", secret).update(payload).digest("hex");
}

// Checks that the incoming webhook signature matches our secret without leaking timing info
export function verifyWebhookSignature(
  payload: string | Buffer,
  signatureHeader: string | undefined,
  secret: string
): boolean {
  if (!signatureHeader || !secret) {
    return false;
  }

  const normalized = signatureHeader.startsWith("sha256=")
    ? signatureHeader.slice("sha256=".length)
    : signatureHeader;

  if (!/^[0-9a-fA-F]+$/.test(normalized) || normalized.length % 2 !== 0) {
    return false;
  }

  const expectedHex = signWebhookPayload(payload, secret);
  const providedBuf = Buffer.from(normalized, "hex");
  const expectedBuf = Buffer.from(expectedHex, "hex");

  if (providedBuf.length !== expectedBuf.length) {
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}
