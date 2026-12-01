import crypto from 'node:crypto';

const DEFAULT_ITERATIONS = 120000;

/**
 * 使用 PBKDF2-SHA256 + AES-256-GCM 加密数据快照（与浏览器 Web Crypto API 完全兼容）
 */
export function encryptSnapshot(data, passcode) {
  const salt = crypto.randomBytes(16);
  const iv = crypto.randomBytes(12);
  const key = crypto.pbkdf2Sync(passcode, salt, DEFAULT_ITERATIONS, 32, 'sha256');
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = Buffer.from(JSON.stringify(data), 'utf8');
  const encrypted = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  // Web Crypto API AES-GCM 要求密文末尾附带 16 字节 authTag
  const combined = Buffer.concat([encrypted, authTag]);

  return {
    encrypted: true,
    version: 1,
    alg: 'AES-GCM',
    kdf: 'PBKDF2-SHA256',
    iterations: DEFAULT_ITERATIONS,
    salt: salt.toString('base64'),
    iv: iv.toString('base64'),
    ciphertext: combined.toString('base64')
  };
}

/**
 * 解密加密快照（用于单元测试和本地核验）
 */
export function decryptSnapshot(payload, passcode) {
  if (!payload || !payload.encrypted) {
    throw new Error('输入数据不是有效的加密快照');
  }
  const salt = Buffer.from(payload.salt, 'base64');
  const iv = Buffer.from(payload.iv, 'base64');
  const combined = Buffer.from(payload.ciphertext, 'base64');
  const authTag = combined.subarray(combined.length - 16);
  const ciphertext = combined.subarray(0, combined.length - 16);
  const key = crypto.pbkdf2Sync(
    passcode,
    salt,
    payload.iterations || DEFAULT_ITERATIONS,
    32,
    'sha256'
  );
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString('utf8'));
}
