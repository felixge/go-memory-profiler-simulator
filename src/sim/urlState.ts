export interface UrlSimState {
  line: number;
  program: string;
}

export function encodeUrlState(state: UrlSimState): string {
  const params = new URLSearchParams();
  params.set('line', String(state.line));
  params.set('p', toBase64Url(state.program));
  return `#${params.toString()}`;
}

export function decodeUrlState(hash: string): UrlSimState | null {
  const raw = hash.startsWith('#') ? hash.slice(1) : hash;
  if (!raw) return null;

  const params = new URLSearchParams(raw);
  const p = params.get('p');
  if (p === null) return null;

  try {
    const program = fromBase64Url(p);
    const rawLine = params.get('line') ?? params.get('pc') ?? '1';
    const lineNum = Number(rawLine);
    const line = Number.isInteger(lineNum) && lineNum >= 1 ? lineNum : 1;
    return { line, program };
  } catch {
    return null;
  }
}

function toBase64Url(str: string): string {
  const bytes = new TextEncoder().encode(str);
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(b64: string): string {
  const padded = b64.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((b64.length + 3) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}
