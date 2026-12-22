import { LinkItem } from '../types';

export interface PrivateVaultPayload {
  links: LinkItem[];
}

export type PrivateVaultVersion = 'v1' | 'v2';

export interface DecryptedPrivateVaultResult {
  payload: PrivateVaultPayload;
  version: PrivateVaultVersion;
  needsUpgrade: boolean;
}

export const VAULT_VERSION_V1: PrivateVaultVersion = 'v1';
export const VAULT_VERSION_V2: PrivateVaultVersion = 'v2';
export const PBKDF2_ITERATIONS_V1 = 100_000;
export const PBKDF2_ITERATIONS_V2 = 600_000;
const SALT_LENGTH = 16;
const IV_LENGTH = 12;

const encoder = new TextEncoder();
const decoder = new TextDecoder();

const toBase64 = (buffer: ArrayBuffer) => {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.length; i += 1) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
};

const fromBase64 = (value: string) => {
  const binary = atob(value);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
};

const getIterationsForVersion = (version: PrivateVaultVersion): number => (
  version === VAULT_VERSION_V2 ? PBKDF2_ITERATIONS_V2 : PBKDF2_ITERATIONS_V1
);

const deriveKey = async (password: string, salt: Uint8Array, iterations: number) => {
  const keyMaterial = await crypto.subtle.importKey(
    'raw',
    encoder.encode(password),
    'PBKDF2',
    false,
    ['deriveKey']
  );
  return crypto.subtle.deriveKey(
    {
      name: 'PBKDF2',
      salt,
      iterations,
      hash: 'SHA-256'
    },
    keyMaterial,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']
  );
};

export const encryptPrivateVault = async (
  password: string,
  payload: PrivateVaultPayload,
  version: PrivateVaultVersion = VAULT_VERSION_V2
) => {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_LENGTH));
  const iv = crypto.getRandomValues(new Uint8Array(IV_LENGTH));
  const key = await deriveKey(password, salt, getIterationsForVersion(version));
  const encoded = encoder.encode(JSON.stringify(payload));
  const encrypted = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return `${version}.${toBase64(salt)}.${toBase64(iv)}.${toBase64(encrypted)}`;
};

export const decryptPrivateVaultWithMeta = async (
  password: string,
  cipherText: string
): Promise<DecryptedPrivateVaultResult> => {
  const [rawVersion, saltB64, ivB64, dataB64] = cipherText.split('.');
  if (
    (rawVersion !== VAULT_VERSION_V1 && rawVersion !== VAULT_VERSION_V2)
    || !saltB64
    || !ivB64
    || !dataB64
  ) {
    throw new Error('Invalid vault payload');
  }
  const version: PrivateVaultVersion = rawVersion;
  const salt = fromBase64(saltB64);
  const iv = fromBase64(ivB64);
  const data = fromBase64(dataB64);
  const key = await deriveKey(password, salt, getIterationsForVersion(version));
  const decrypted = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  const parsed = JSON.parse(decoder.decode(decrypted)) as PrivateVaultPayload;
  const payload: PrivateVaultPayload = !parsed || !Array.isArray(parsed.links)
    ? { links: [] }
    : parsed;
  return {
    payload,
    version,
    needsUpgrade: version === VAULT_VERSION_V1
  };
};

export const decryptPrivateVault = async (password: string, cipherText: string): Promise<PrivateVaultPayload> => {
  const result = await decryptPrivateVaultWithMeta(password, cipherText);
  return result.payload;
};
