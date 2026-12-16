export const SITES_KEY = 'enabledSites';

export function websiteHost(address?: string): string | undefined {
  try {
    const url = new URL(address ?? '');
    if (['http:', 'https:'].includes(url.protocol) && url.hostname) return url.hostname;
  } catch { /* Browser pages can have no usable website URL. */ }
  return undefined;
}

export function websitePattern(host: string): string {
  // Accept only a canonical hostname. Never pass user-provided wildcards to Chrome.
  if (!host || /[*/?#@\\%\s]/.test(host) || websiteHost(`https://${host}/`) !== host) {
    throw new Error('This website address is not supported.');
  }
  return `*://${host}/*`;
}

export async function enabledSites(): Promise<string[]> {
  const data = (await chrome.storage.local.get(SITES_KEY))[SITES_KEY];
  return Array.isArray(data) ? data.filter((value): value is string => typeof value === 'string') : [];
}
