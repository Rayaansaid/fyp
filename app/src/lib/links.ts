/** What a pasted meeting link is, for hints in the UI. The worker does the real fetching and checks. */
import type { IconName } from '@/components/ui';
import type { Meeting } from './types';

export type LinkKind = 'fathom' | 'fathom-private' | 'drive' | 'dropbox' | 'media' | 'page' | 'invalid';

const MEDIA_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm|mp4|m4v|mov|mkv|mpga|mpeg|wma|amr|3gp)$/i;
const AUDIO_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|mpga|wma|amr)$/i;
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

/** How a linked meeting's recording is played inside the app. */
export type RecordingEmbed =
  /** A provider's own player page, shown in an iframe on web. */
  | { kind: 'frame'; provider: string; src: string; thumbnail?: string }
  /** A media file the browser can play itself. */
  | { kind: 'video' | 'audio'; provider: string; src: string };

/** The player for a meeting link, or null when the link has no playable recording (e.g. a web page). */
/**
 * A link that opens the original recording at `seconds`, where the provider supports it: Fathom share
 * pages (`?timestamp=`; Fathom's embedded player ignores start times) and direct media files (`#t=`).
 */
export function recordingAt(raw: string, seconds: number): string | null {
  const url = parseLink(raw);
  if (!url) return null;
  const t = String(Math.max(0, Math.floor(seconds)));
  switch (linkKind(raw)) {
    case 'fathom': {
      const share = new URL(url.pathname, url.origin);
      share.searchParams.set('timestamp', t);
      return share.toString();
    }
    case 'dropbox':
    case 'media': {
      const embed = recordingEmbed(raw);
      return embed ? `${embed.src.split('#')[0]}#t=${t}` : null;
    }
    default:
      return null;
  }
}

export function recordingEmbed(raw: string): RecordingEmbed | null {
  const url = parseLink(raw);
  if (!url) return null;
  switch (linkKind(raw)) {
    case 'fathom': {
      // Fathom's share page refuses to load in a frame; /embed/<token> is the player its oEmbed endpoint hands out.
      const token = encodeURIComponent(url.pathname.split('/')[2]);
      return {
        kind: 'frame',
        provider: 'Fathom',
        src: `https://fathom.video/embed/${token}?autoplay=1`,
        thumbnail: `https://fathom.video/share/${token}/thumbnail`,
      };
    }
    case 'drive': {
      const id = url.pathname.match(/\/file\/d\/([^/]+)/)?.[1] ?? url.searchParams.get('id');
      return id ? { kind: 'frame', provider: 'Google Drive', src: `https://drive.google.com/file/d/${encodeURIComponent(id)}/preview` } : null;
    }
    case 'dropbox': {
      // raw=1 makes Dropbox return the file itself instead of its preview page.
      const file = new URL(url);
      file.searchParams.delete('dl');
      file.searchParams.set('raw', '1');
      return { kind: AUDIO_EXT.test(url.pathname) ? 'audio' : 'video', provider: 'Dropbox', src: file.toString() };
    }
    case 'media':
      return { kind: AUDIO_EXT.test(url.pathname) ? 'audio' : 'video', provider: url.hostname.replace(/^www\./, ''), src: url.toString() };
    default:
      return null;
  }
}
