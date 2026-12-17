import type { ProfilerMode } from './types';

export interface UrlSimState {
  mode: ProfilerMode;
  pc: number;
  program: string;
}

export function encodeUrlState(state: UrlSimState): string {
  const params = new URLSearchParams();
  params.set('m', state.mode === 'cl870304' ? 'cl' : 'cur');
  params.set('pc', String(state.pc));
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
    const mode: ProfilerMode = params.get('m') === 'cur' ? 'current' : 'cl870304';
    const pcNum = Number(params.get('pc') ?? '0');
    const pc = Number.isInteger(pcNum) && pcNum >= 0 ? pcNum : 0;
    return { mode, pc, program };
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
