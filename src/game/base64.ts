export function toBase64(bytes: Uint8Array) {
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function fromBase64(text: string): Uint8Array | null {
  try { return Uint8Array.from(atob(text), c => c.charCodeAt(0)); }
  catch { return null; }
}
