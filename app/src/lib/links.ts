/** What a pasted meeting link is, for hints in the UI. The worker does the real fetching and checks. */
import type { IconName } from '@/components/ui';
import type { Meeting } from './types';

export type LinkKind = 'fathom' | 'fathom-private' | 'drive' | 'dropbox' | 'media' | 'page' | 'invalid';

const MEDIA_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm|mp4|m4v|mov|mkv|mpga|mpeg|wma|amr|3gp)$/i;
const FATHOM_HOST = /(^|\.)fathom\.(video|ai)$/i;

export function parseLink(raw: string): URL | null {
  try {
    const url = new URL(raw.trim());
    return url.protocol === 'https:' || url.protocol === 'http:' ? url : null;
  } catch {
    return null;
  }
}

export function linkKind(raw: string): LinkKind {
  const url = parseLink(raw);
  if (!url) return 'invalid';
  const host = url.hostname.toLowerCase();
  if (FATHOM_HOST.test(host)) return /^\/share\/[^/]+\/?$/.test(url.pathname) ? 'fathom' : 'fathom-private';
  if (host === 'drive.google.com') return 'drive';
  if (host === 'dropbox.com' || host === 'www.dropbox.com') return 'dropbox';
  if (MEDIA_EXT.test(url.pathname)) return 'media';
  return 'page';
}

/** Title saved until the worker replaces it with the source's own (when the user left it blank). */
export function placeholderTitle(raw: string): string {
  const kind = linkKind(raw);
  if (kind === 'fathom') return 'Fathom meeting';
  const url = parseLink(raw);
  return url ? `Recording from ${url.hostname.replace(/^www\./, '')}` : 'Linked meeting';
}

export function sourceInfo(m: Pick<Meeting, 'source' | 'source_url'>): { icon: IconName; label: string } {
  if (m.source === 'audio') return { icon: 'mic-outline', label: 'Recording' };
  if (m.source === 'transcript') return { icon: 'document-text-outline', label: 'Transcript' };
  return { icon: 'link-outline', label: m.source_url && linkKind(m.source_url) === 'fathom' ? 'Fathom link' : 'Link' };
}
