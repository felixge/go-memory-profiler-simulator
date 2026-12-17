import type { ParseResult, SimEvent } from './types';

const CALL_RE = /^([A-Za-z_][A-Za-z0-9_]*)\s*\(([^)]*)\)\s*$/;

export function parseProgram(source: string): ParseResult {
  const lines = source.split('\n');
  const events: SimEvent[] = [];

  for (let i = 0; i < lines.length; i++) {
    const lineNum = i + 1;
    const raw = stripComment(lines[i]).trim();
    if (!raw) continue;

    const parsed = parseLine(raw, lineNum);
    if ('message' in parsed) {
      return {
        events,
        error: { line: lineNum, eventIndex: null, message: parsed.message },
      };
    }
    events.push(parsed);
  }

  return { events, error: null };
}

function stripComment(line: string): string {
  const idx = line.indexOf('//');
  return idx === -1 ? line : line.slice(0, idx);
}

function parseLine(raw: string, line: number): SimEvent | { message: string } {
  const match = CALL_RE.exec(raw);
  if (!match) {
    return {
      message: `Syntax error: expected EventName(Key: Value, ...), got "${raw}"`,
    };
  }

  const name = match[1];
  const argsStr = match[2].trim();
  const argsResult = parseArgs(argsStr);
  if ('message' in argsResult) {
    return argsResult;
  }
  const args = argsResult;

  switch (name) {
    case 'Allocate': {
      const bytes = requirePositiveInt(args, 'bytes', 'Bytes');
      if (typeof bytes !== 'number') return bytes;
      const stack = requirePositiveInt(args, 'stack', 'Stack');
      if (typeof stack !== 'number') return stack;
      const extra = checkAllowedKeys(args, ['bytes', 'stack']);
      if (extra) return extra;
      return { kind: 'Allocate', bytes, stack, line };
    }

    case 'Free': {
      const bytes = requirePositiveInt(args, 'bytes', 'Bytes');
      if (typeof bytes !== 'number') return bytes;
      const stack = requirePositiveInt(args, 'stack', 'Stack');
      if (typeof stack !== 'number') return stack;
      const extra = checkAllowedKeys(args, ['bytes', 'stack']);
      if (extra) return extra;
      return { kind: 'Free', bytes, stack, line };
    }

    case 'SweepTermination': {
      const extra = checkAllowedKeys(args, []);
      if (extra) return extra;
      return { kind: 'SweepTermination', line };
    }

    case 'MarkTermination': {
      const rss = optionalNonNegInt(args, 'rss', 'Rss');
      if (rss !== null && typeof rss !== 'number') return rss;
      const extra = checkAllowedKeys(args, ['rss']);
      if (extra) return extra;
      return { kind: 'MarkTermination', rss, line };
    }

    case 'SweepComplete': {
      const extra = checkAllowedKeys(args, []);
      if (extra) return extra;
      return { kind: 'SweepComplete', line };
    }

    case 'RuntimeGC': {
      const rss = optionalNonNegInt(args, 'rss', 'Rss');
      if (rss !== null && typeof rss !== 'number') return rss;
      const extra = checkAllowedKeys(args, ['rss']);
      if (extra) return extra;
      return { kind: 'RuntimeGC', rss, line };
    }

    case 'ExportProfile': {
      const name = optionalString(args, 'name');
      const rss = optionalNonNegInt(args, 'rss', 'Rss');
      if (rss !== null && typeof rss !== 'number') return rss;
      const extra = checkAllowedKeys(args, ['name', 'rss']);
      if (extra) return extra;
      return { kind: 'ExportProfile', name, rss, line };
    }

    default:
      return {
        message: `Unknown event "${name}". Valid events: Allocate, Free, SweepTermination, MarkTermination, SweepComplete, RuntimeGC, ExportProfile.`,
      };
  }
}

function parseArgs(argsStr: string): Record<string, string> | { message: string } {
  const result: Record<string, string> = {};
  if (!argsStr) return result;

  const parts = argsStr.split(',');
  for (const part of parts) {
    const trimmed = part.trim();
    if (!trimmed) continue;
    const sepIdx = trimmed.search(/[:=]/);
    if (sepIdx === -1) {
      return { message: `Invalid argument "${trimmed}". Expected "Key: Value".` };
    }
    const key = trimmed.slice(0, sepIdx).trim().toLowerCase();
    const value = trimmed.slice(sepIdx + 1).trim();
    if (!key || !value) {
      return { message: `Invalid argument "${trimmed}". Expected "Key: Value".` };
    }
    if (key in result) {
      return { message: `Duplicate argument "${key}".` };
    }
    result[key] = value;
  }
  return result;
}

function requirePositiveInt(
  args: Record<string, string>,
  key: string,
  displayName: string
): number | { message: string } {
  if (!(key in args)) {
    return { message: `Missing required argument "${displayName}".` };
  }
  const n = Number(args[key]);
  if (!Number.isInteger(n) || n <= 0) {
    return { message: `Argument "${displayName}" must be a positive integer, got "${args[key]}".` };
  }
  return n;
}

function optionalString(args: Record<string, string>, key: string): string | null {
  if (!(key in args)) return null;
  const raw = args[key].trim();
  if (
    (raw.startsWith('"') && raw.endsWith('"') && raw.length >= 2) ||
    (raw.startsWith("'") && raw.endsWith("'") && raw.length >= 2)
  ) {
    return raw.slice(1, -1);
  }
  return raw;
}

function optionalNonNegInt(
  args: Record<string, string>,
  key: string,
  displayName: string
): number | null | { message: string } {
  if (!(key in args)) return null;
  const n = Number(args[key]);
  if (!Number.isInteger(n) || n < 0) {
    return { message: `Argument "${displayName}" must be a non-negative integer, got "${args[key]}".` };
  }
  return n;
}

function checkAllowedKeys(
  args: Record<string, string>,
  allowed: string[]
): { message: string } | null {
  for (const key of Object.keys(args)) {
    if (!allowed.includes(key)) {
      return {
        message: `Unexpected argument "${key}". Allowed: ${allowed.length ? allowed.join(', ') : 'none'}.`,
      };
    }
  }
  return null;
}
