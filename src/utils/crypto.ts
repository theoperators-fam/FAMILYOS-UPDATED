// Browser Web Crypto AES-GCM sealing for private vault documents.
// The recovery key is generated solely in the browser and never transmitted to the server.

export interface SealedPayload {
  ciphertextBase64: string;
  ivBase64: string;
  saltBase64: string;
  recoveryKeyDisplay: string;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}

export function base64ToBytes(base64: string): Uint8Array {
  const binary = atob(base64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function formatRecoveryKey(rawBytes: Uint8Array): string {
  const hex = Array.from(rawBytes)
    .map((b) => b.toString(16).padStart(2, '0').toUpperCase())
    .join('');
  return `FMOS-${hex.match(/.{1,4}/g)?.join('-') || hex}`;
}

function parseRecoveryKey(display: string): Uint8Array {
  const cleaned = display.replace(/^FMOS-/i, '').replace(/[^a-fA-F0-9]/g, '');
  if (cleaned.length !== 64) {
    throw new Error('Invalid recovery key format. Expected a 32-byte FMOS recovery key.');
  }
  const out = new Uint8Array(32);
  for (let i = 0; i < 32; i++) {
    out[i] = Number.parseInt(cleaned.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export async function sealFileBytes(plainBytes: Uint8Array): Promise<SealedPayload> {
  const keyBytes = crypto.getRandomValues(new Uint8Array(32));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const salt = crypto.getRandomValues(new Uint8Array(16));

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'AES-GCM' },
    false,
    ['encrypt']
  );

  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
    cryptoKey,
    plainBytes.buffer.slice(
      plainBytes.byteOffset,
      plainBytes.byteOffset + plainBytes.byteLength
    ) as ArrayBuffer
  );

  return {
    ciphertextBase64: bytesToBase64(new Uint8Array(encrypted)),
    ivBase64: bytesToBase64(iv),
    saltBase64: bytesToBase64(salt),
    recoveryKeyDisplay: formatRecoveryKey(keyBytes),
  };
}

export async function unsealFileBytes(
  ciphertextBase64: string,
  ivBase64: string,
  recoveryKeyDisplay: string
): Promise<Uint8Array> {
  const keyBytes = parseRecoveryKey(recoveryKeyDisplay);
  const iv = base64ToBytes(ivBase64);
  const cipher = base64ToBytes(ciphertextBase64);

  const cryptoKey = await crypto.subtle.importKey(
    'raw',
    keyBytes.buffer as ArrayBuffer,
    { name: 'AES-GCM' },
    false,
    ['decrypt']
  );

  try {
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: iv.buffer as ArrayBuffer },
      cryptoKey,
      cipher.buffer as ArrayBuffer
    );
    return new Uint8Array(plain);
  } catch {
    throw new Error('Decryption failed. Verify your recovery key matches this sealed document.');
  }
}

export function readFileAsBase64AndText(file: File): Promise<{
  bytes: Uint8Array;
  base64: string;
  extractedText: string;
  pageCount: number;
}> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const buf = new Uint8Array(reader.result as ArrayBuffer);
      const base64 = bytesToBase64(buf);
      let extractedText = '';
      let pageCount = 1;

      if (
        file.type.startsWith('text/') ||
        /\.(txt|csv|tsv|md|json)$/i.test(file.name)
      ) {
        try {
          extractedText = new TextDecoder('utf-8').decode(buf).slice(0, 40000);
          pageCount = Math.max(1, Math.ceil(extractedText.length / 2200));
        } catch {
          extractedText = '';
        }
      } else if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        // Extract ASCII text operators cleanly for server AI grounding when PDF isn't sealed
        const raw = new TextDecoder('latin1').decode(buf);
        const pageMarkers = raw.match(/\/Type\s*\/Page\b/g);
        pageCount = Math.max(1, pageMarkers ? pageMarkers.length : 1);
        const literals = raw.match(/\(([^()\\]{3,160})\)/g) || [];
        extractedText = literals
          .map((s) => s.slice(1, -1))
          .filter((s) => /[a-zA-Z]{2,}/.test(s))
          .slice(0, 400)
          .join(' ')
          .slice(0, 30000);
      }

      resolve({ bytes: buf, base64, extractedText, pageCount });
    };
    reader.onerror = () => reject(reader.error || new Error('Failed to read file'));
    reader.readAsArrayBuffer(file);
  });
}
