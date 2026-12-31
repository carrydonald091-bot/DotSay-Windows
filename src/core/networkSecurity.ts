import { URL } from 'url';

const SECRET_PATTERNS: Array<{ regex: RegExp; replacement: string }> = [
  { regex: /(bearer\s+)[A-Za-z0-9._\-~+/=]{8,}/gi, replacement: '$1***' },
  {
    regex: /((?:api[_-]?key|access[_-]?token|token|secret|authorization|x-api-key)\s*[:=]\s*["']?)[A-Za-z0-9._\-~+/=]{8,}/gi,
    replacement: '$1***',
  },
  { regex: /\b(?:sk|pk|rk|ak|gsk|xai|AIza)[A-Za-z0-9_\-]{12,}\b/g, replacement: '***' },
];

export function redactSecrets(text: string): string {
  let result = text;
  for (const { regex, replacement } of SECRET_PATTERNS) {
    result = result.replace(regex, replacement);
  }
  return result;
}

export function isSecureHTTPURL(url: URL): boolean {
  return url.protocol === 'https:' && Boolean(url.hostname);
}

export function isLocalLoopbackHTTPURL(url: URL): boolean {
  if (url.protocol !== 'http:' || !url.hostname) return false;
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  return host === 'localhost' || host === '127.0.0.1' || host === '::1';
}

export function isLocalLoopbackEndpoint(baseURL: string): boolean {
  const trimmed = baseURL.trim();
  if (!trimmed) return false;
  try {
    const url = new URL(trimmed);
    const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '');
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') &&
      (host === 'localhost' || host === '127.0.0.1' || host === '::1')
    );
  } catch {
    return false;
  }
}

export function validatedEndpointURL(
  baseURL: string,
  options: {
    appendSuffixIfNeeded?: string;
    stripSuffixesBeforeAppend?: string[];
    allowLocalLoopbackHTTP?: boolean;
  } = {}
): URL | null {
  let trimmed = baseURL.trim();
  while (trimmed.endsWith('/')) {
    trimmed = trimmed.slice(0, -1);
  }
  for (const stripSuffix of options.stripSuffixesBeforeAppend ?? []) {
    if (trimmed.endsWith(stripSuffix)) {
      trimmed = trimmed.slice(0, -stripSuffix.length);
      break;
    }
  }
  if (!trimmed) return null;

  const suffix = options.appendSuffixIfNeeded;
  const candidate = suffix && !trimmed.endsWith(suffix) ? `${trimmed}${suffix}` : trimmed;

  try {
    const url = new URL(candidate);
    if (isSecureHTTPURL(url)) return url;
    if (options.allowLocalLoopbackHTTP && isLocalLoopbackHTTPURL(url)) return url;
    return null;
  } catch {
    return null;
  }
}

export function validatedHTTPSURL(
  baseURL: string,
  appendSuffixIfNeeded?: string,
  stripSuffixesBeforeAppend?: string[]
): URL | null {
  return validatedEndpointURL(baseURL, {
    appendSuffixIfNeeded,
    stripSuffixesBeforeAppend,
    allowLocalLoopbackHTTP: false,
  });
}
