const LOCALHOST_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0']);

export function formatShareMarkdown(program: string, url: string): string {
  const body = program.trimEnd();
  return `\`\`\`\n${body}\n\`\`\`\n[Try in Simulation](${url})`;
}

export function isLocalhostUrl(url: string): boolean {
  try {
    const { hostname } = new URL(url);
    const normalized = hostname.replace(/^\[|\]$/g, '').toLowerCase();
    return LOCALHOST_HOSTS.has(normalized);
  } catch {
    return false;
  }
}
