import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";
import { HTTP_STATUS } from "../../constants/http-status.js";
import { AppError } from "../../middleware/error.middleware.js";

/**
 * Provider API keys are stored encrypted (AES-256-GCM) and never returned by
 * any API: the dashboard only ever sees a masked form.
 * Format: v1:<iv b64>:<tag b64>:<ciphertext b64>
 */

const VERSION = "v1";

function resolveKey(secret: string = env.CHATBOT_SECRETS_KEY): Buffer {
  let material = secret.trim();
  if (material.length < 32) {
    if (env.NODE_ENV === "production") {
      throw new AppError(
        "CHATBOT_SECRETS_KEY (32+ characters) must be set on the server before provider keys can be saved.",
        HTTP_STATUS.SERVICE_UNAVAILABLE,
      );
    }
    material = `chatbot-dev:${env.JWT_ACCESS_SECRET}`;
  }
  return createHash("sha256").update(material).digest();
}

export function encryptSecret(plain: string, secret?: string): string {
  const key = resolveKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ciphertext = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [VERSION, iv.toString("base64"), tag.toString("base64"), ciphertext.toString("base64")].join(":");
}

/** Returns "" when the value is empty or can no longer be decrypted (key rotated). */
export function decryptSecret(stored: string, secret?: string): string {
  if (!stored) return "";
  const [version, iv, tag, data] = stored.split(":");
  if (version !== VERSION || !iv || !tag || !data) return "";
  try {
    const decipher = createDecipheriv("aes-256-gcm", resolveKey(secret), Buffer.from(iv, "base64"));
    decipher.setAuthTag(Buffer.from(tag, "base64"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64")), decipher.final()]).toString("utf8");
  } catch {
    return "";
  }
}

/** "gsk_abcdef…9f2a" style hint; short keys show only the last 2 characters. */
export function maskSecret(plain: string): string {
  if (!plain) return "";
  if (plain.length <= 8) return `••••${plain.slice(-2)}`;
  return `${plain.slice(0, 4)}…${plain.slice(-4)}`;
}
