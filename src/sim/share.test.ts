import { describe, expect, it } from 'vitest';
import { formatShareMarkdown, isLocalhostUrl } from './share';

describe('share helpers', () => {
  it('formats program and URL into a markdown snippet', () => {
    const md = formatShareMarkdown('Alloc(s1, 100)\nGC()\n', 'https://example.com/#pc=2&p=abc');
    expect(md).toBe('```\nAlloc(s1, 100)\nGC()\n```\n[Try in Simulation](https://example.com/#pc=2&p=abc)');
  });

  it('detects localhost hostnames', () => {
    expect(isLocalhostUrl('http://localhost:3007/#pc=0')).toBe(true);
    expect(isLocalhostUrl('http://127.0.0.1:3007/#pc=0')).toBe(true);
    expect(isLocalhostUrl('http://[::1]:3007/#pc=0')).toBe(true);
    expect(isLocalhostUrl('http://0.0.0.0:3007/#pc=0')).toBe(true);
    expect(isLocalhostUrl('https://felixge.github.io/go-memory-profiler-simulator/#pc=0')).toBe(false);
    expect(isLocalhostUrl('not-a-url')).toBe(false);
  });
});
