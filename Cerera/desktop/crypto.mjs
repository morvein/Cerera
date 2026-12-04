import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto';
import { Algorithm, hashRaw } from '@node-rs/argon2';

export async function passwordKey(password, salt) {
  const message = Buffer.from(password, 'utf8');
  try {
    return await hashRaw(message, {
      algorithm: Algorithm.Argon2id, salt: Buffer.from(salt),
      memoryCost: 65536, timeCost: 3, parallelism: 1, outputLen: 32,
    });
  } finally {
    message.fill(0);
  }
}

export function seal(key, context, value) {
  const nonce = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, nonce);
  cipher.setAAD(Buffer.from(context, 'utf8'));
  const data = Buffer.concat([cipher.update(value), cipher.final()]);
  return Buffer.concat([nonce, cipher.getAuthTag(), data]);
}

export function unseal(key, context, payload) {
  const decipher = createDecipheriv('aes-256-gcm', key, payload.subarray(0, 12));
  decipher.setAAD(Buffer.from(context, 'utf8'));
  decipher.setAuthTag(payload.subarray(12, 28));
  return Buffer.concat([decipher.update(payload.subarray(28)), decipher.final()]);
}
