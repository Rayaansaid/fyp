/**
 * Meeting links → a ready-made transcript or a recording for Whisper.
 *
 * Supported links:
 *  - Fathom public share links (fathom.video/share/…). The transcript, with Fathom's speaker names
 *    and timestamps, is read from the public share page, so no Fathom account or API key is needed.
 *    The share page format is not a published API; if Fathom changes it, the user gets a clear error
 *    telling them to paste the transcript instead.
 *  - Direct links to audio/video files, including Google Drive and Dropbox share links (rewritten to
 *    their direct-download form). They are downloaded and transcribed like an upload.
 *
 * The worker fetches the link, not the browser. So a link cannot be used to reach services on the
 * worker's own network (Supabase, Whisper, a router's admin page…), every connection, including each
 * redirect hop, is refused unless the host resolves to a public IP address.
 */
import { lookup as dnsLookup, type LookupAddress } from 'node:dns';
import { BlockList, isIP } from 'node:net';
import { Agent, fetch, type Response } from 'undici';

import { mergeTurns, parseTimestamp, parseTranscript, type Segment } from './transcript.js';

export class LinkError extends Error {
  constructor(
    message: string,
    readonly retryable = false,
  ) {
    super(message);
    this.name = 'LinkError';
  }
}

export type LinkContent =
  | {
      kind: 'transcript';
      provider: 'fathom';
      segments: Segment[];
      text: string;
      title: string | null;
      date: string | null;
      duration: number | null;
    }
  | { kind: 'media'; provider: string; blob: Blob; filename: string };

export interface LinkOptions {
  /** Allow private/loopback hosts. Only for local testing; never enable on a shared server. */
  allowPrivate?: boolean;
  maxBytes?: number;
}

const MAX_BYTES = 500 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const USER_AGENT = 'Mozilla/5.0 (compatible; Minutely/1.0; meeting summariser)';

// ---------------------------------------------------------------------------
// Network guard
// ---------------------------------------------------------------------------

const blocked = new BlockList();
for (const [net, prefix] of [
  ['0.0.0.0', 8],
  ['10.0.0.0', 8],
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8],
  ['169.254.0.0', 16], // link-local, incl. cloud metadata endpoints
  ['172.16.0.0', 12],
  ['192.0.0.0', 24],
  ['192.168.0.0', 16],
  ['198.18.0.0', 15],
  ['224.0.0.0', 4],
  ['240.0.0.0', 4],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv4');
}
// IPv4-mapped IPv6 (::ffff:127.0.0.1) needs no rule of its own: BlockList checks it against the IPv4 rules.
for (const [net, prefix] of [
  ['::', 128],
  ['::1', 128],
  ['fc00::', 7],
  ['fe80::', 10],
  ['ff00::', 8],
] as const) {
  blocked.addSubnet(net, prefix, 'ipv6');
}

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !blocked.check(ip, 'ipv4');
  if (family === 6) return !blocked.check(ip, 'ipv6');
  return false;
}

/** DNS lookup that refuses to hand a private address to the socket (also defeats DNS rebinding). */
function guardedLookup(hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) {
  dnsLookup(hostname, { ...options, all: true }, (err, addresses) => {
    if (err) return callback(err);
    const list = addresses as LookupAddress[];
    if (!list.length) return callback(new LinkError(`Could not resolve ${hostname}`));
    if (list.some((a) => !isPublicAddress(a.address))) {
      return callback(new LinkError(`Refusing to fetch ${hostname}: it points to a private network address`));
    }
    if (options.all) return callback(null, list);
    return callback(null, list[0]!.address, list[0]!.family);
  });
}

const timeouts = { connectTimeout: 10_000, headersTimeout: 30_000, bodyTimeout: 60_000 };
const publicAgent = new Agent({ ...timeouts, connect: { lookup: guardedLookup as never } });
const openAgent = new Agent(timeouts);

function checkUrl(raw: string, allowPrivate: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    throw new LinkError('That is not a valid link');
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') throw new LinkError('Only http:// and https:// links are supported');
  // Sockets skip DNS for literal IPs, so the lookup guard never sees them: check here instead.
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (!allowPrivate && (host === 'localhost' || host.endsWith('.localhost') || (isIP(host) && !isPublicAddress(host)))) {
    throw new LinkError('Links to local or private network addresses are not allowed');
  }
  return url;
}

function rootCause(e: unknown): unknown {
  let cur = e;
  for (let i = 0; i < 5 && cur instanceof Error && cur.cause; i++) cur = cur.cause;
  return cur;
}

/** fetch that re-checks every redirect hop against the network guard. */
async function guardedFetch(raw: string, accept: string, opts: LinkOptions): Promise<{ res: Response; url: URL }> {
  const allowPrivate = !!opts.allowPrivate;
  let current = raw;
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    const url = checkUrl(current, allowPrivate);
    let res: Response;
    try {
      res = await fetch(url, {
        dispatcher: allowPrivate ? openAgent : publicAgent,
        redirect: 'manual',
        headers: { 'user-agent': USER_AGENT, accept },
      });
    } catch (e) {
      const cause = rootCause(e);
      if (cause instanceof LinkError) throw cause;
      throw new LinkError(`Could not reach ${url.hostname}: ${cause instanceof Error ? cause.message : String(cause)}`, true);
    }
    if (res.status >= 300 && res.status < 400 && res.headers.get('location')) {
      await res.body?.cancel();
      current = new URL(res.headers.get('location')!, url).toString();
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel();
      if (res.status === 401 || res.status === 403) {
        throw new LinkError(`${url.hostname} refused access (${res.status}). Make sure the link is shared publicly ("anyone with the link").`);
      }
      if (res.status === 404 || res.status === 410) throw new LinkError(`Nothing found at that link (${res.status}). Check it was copied in full.`);
      throw new LinkError(`${url.hostname} returned an error (${res.status})`, res.status === 429 || res.status >= 500);
    }
    return { res, url };
  }
  throw new LinkError('The link redirected too many times');
}

const mb = (n: number) => `${Math.max(1, Math.round(n / 1024 / 1024))} MB`;

async function readCapped(res: Response, max: number): Promise<Uint8Array[]> {
  const declared = Number(res.headers.get('content-length') ?? 0);
  if (declared > max) {
    await res.body?.cancel();
    throw new LinkError(`The file is too large (${mb(declared)}; the limit is ${mb(max)})`);
  }
  const chunks: Uint8Array[] = [];
  let total = 0;
  if (!res.body) return chunks;
  for await (const chunk of res.body as AsyncIterable<Uint8Array>) {
    total += chunk.byteLength;
    if (total > max) throw new LinkError(`The file is too large (over the ${mb(max)} limit)`);
    chunks.push(chunk);
  }
  return chunks;
}

// ---------------------------------------------------------------------------
// Link types
// ---------------------------------------------------------------------------

const FATHOM_HOST = /(^|\.)fathom\.(video|ai)$/i;

export function isFathomShareUrl(url: URL): boolean {
  return FATHOM_HOST.test(url.hostname) && /^\/share\/[^/]+\/?$/.test(url.pathname);
}

function isFathomPrivateUrl(url: URL): boolean {
  return FATHOM_HOST.test(url.hostname) && /^\/calls\/\d+/.test(url.pathname);
}

/** Rewrite cloud-storage "view" links to direct downloads. */
export function directDownloadUrl(url: URL): URL {
  const host = url.hostname.toLowerCase();
  if (host === 'drive.google.com') {
    const id = url.pathname.match(/\/file\/d\/([^/]+)/)?.[1] ?? url.searchParams.get('id');
    if (id) return new URL(`https://drive.usercontent.google.com/download?id=${encodeURIComponent(id)}&export=download&confirm=t`);
  }
  if (host === 'www.dropbox.com' || host === 'dropbox.com') {
    const u = new URL(url);
    u.searchParams.set('dl', '1');
    return u;
  }
  return url;
}

// ---------------------------------------------------------------------------
// Fathom share pages
// ---------------------------------------------------------------------------

export function decodeEntities(s: string): string {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&');
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n')
    .trim();
}

interface FathomPage {
  props?: {
    head?: { title?: string | null } | null;
    call?: { title?: string | null; topic?: string | null; started_at?: string | null; duration_minutes?: number | null } | null;
    duration?: number | null;
    copyTranscriptUrl?: string | null;
  } | null;
}

/** The share page is an Inertia app: its props are JSON in the root element's data-page attribute. */
export function parseFathomPage(html: string): FathomPage {
  const attr = html.match(/data-page="([^"]+)"/)?.[1];
  if (!attr) throw new LinkError('Could not read this Fathom page. Make sure it is a public share link (Share → Copy link).');
  try {
    return JSON.parse(decodeEntities(attr)) as FathomPage;
  } catch {
    throw new LinkError('Could not read this Fathom page (unexpected format). Paste the transcript instead.');
  }
}

/** Fathom's copy-transcript HTML: `<p><a …>@0:03</a> - <b>Speaker</b></p><p>text</p>` per turn. */
export function parseFathomTranscript(html: string): Segment[] {
  const turn = /<p>\s*<a[^>]*>\s*@?([^<]+?)\s*<\/a>\s*-\s*<b>([\s\S]*?)<\/b>\s*<\/p>\s*<p[^>]*>([\s\S]*?)<\/p>/gi;
  const segments: Segment[] = [];
  for (const m of html.matchAll(turn)) {
    const speaker = stripTags(m[2] ?? '');
    const text = stripTags(m[3] ?? '').replace(/\s+/g, ' ');
    if (!text) continue;
    segments.push({ start: parseTimestamp(stripTags(m[1] ?? '')), speaker: speaker || undefined, text });
  }
  if (segments.length) return mergeTurns(segments);
  // Format changed? Fall back to the generic parser on the plain text ("Name: text" lines etc.).
  return parseTranscript(stripTags(html.replace(/<\/p>/gi, '\n')));
}

async function fetchFathom(url: URL, opts: LinkOptions): Promise<LinkContent> {
  const { res } = await guardedFetch(url.toString(), 'text/html', opts);
  const page = parseFathomPage(new TextDecoder().decode(Buffer.concat(await readCapped(res, 10 * 1024 * 1024))));
  const props = page.props ?? {};
  if (!props.copyTranscriptUrl) {
    throw new LinkError('This Fathom recording does not share its transcript publicly. Open it in Fathom, copy the transcript, and use "Paste transcript".');
  }
  const t = await guardedFetch(new URL(props.copyTranscriptUrl, url).toString(), 'application/json', opts);
  let body: { html?: string | null };
  try {
    body = JSON.parse(new TextDecoder().decode(Buffer.concat(await readCapped(t.res, 20 * 1024 * 1024)))) as { html?: string | null };
  } catch {
    throw new LinkError('Fathom returned the transcript in an unexpected format. Paste the transcript instead.');
  }
  const segments = parseFathomTranscript(body.html ?? '');
  if (!segments.length) throw new LinkError('This Fathom recording has no transcript yet. Try again once Fathom has finished processing it.', true);

  const call = props.call ?? {};
  const duration = Number.isFinite(props.duration)
    ? Number(props.duration)
    : call.duration_minutes
      ? call.duration_minutes * 60
      : (segments.at(-1)?.start ?? null);
  return {
    kind: 'transcript',
    provider: 'fathom',
    segments,
    text: segments.map((s) => (s.speaker ? `${s.speaker}: ${s.text}` : s.text)).join('\n'),
    title: (call.title || call.topic || props.head?.title || '').trim() || null,
    date: call.started_at ?? null,
    duration,
  };
}

// ---------------------------------------------------------------------------
// Direct media
// ---------------------------------------------------------------------------

const MEDIA_EXT = /\.(mp3|m4a|aac|wav|ogg|oga|opus|flac|webm|mp4|m4v|mov|mkv|mpga|mpeg|wma|amr|3gp)$/i;

function filenameFrom(res: Response, url: URL): string {
  const cd = res.headers.get('content-disposition') ?? '';
  const star = cd.match(/filename\*\s*=\s*(?:UTF-8'')?([^;]+)/i)?.[1];
  const plain = cd.match(/filename\s*=\s*"?([^";]+)"?/i)?.[1];
  let name = star ? decodeURIComponent(star.trim().replace(/^"|"$/g, '')) : plain?.trim();
  if (!name) name = decodeURIComponent(url.pathname.split('/').filter(Boolean).at(-1) ?? '');
  return name.replace(/[^\w.\- ]+/g, '_').slice(0, 120) || 'recording';
}

async function fetchMedia(url: URL, opts: LinkOptions): Promise<LinkContent> {
  const target = directDownloadUrl(url);
  const { res, url: finalUrl } = await guardedFetch(target.toString(), 'audio/*, video/*, application/octet-stream;q=0.9, */*;q=0.1', opts);
  const type = (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase();
  const filename = filenameFrom(res, finalUrl);

  if (type === 'text/html' || type === 'application/xhtml+xml') {
    await res.body?.cancel();
    if (/google\.com$/.test(finalUrl.hostname)) {
      throw new LinkError('Google Drive did not hand over the file. Set sharing to "Anyone with the link" and try again, or download it and use Upload.');
    }
    throw new LinkError(
      'This link opens a web page, not a recording. Paste a Fathom share link or a direct link to an audio/video file, or download the recording and use Upload.',
    );
  }
  const isMedia = type.startsWith('audio/') || type.startsWith('video/');
  const isBinary = !type || type === 'application/octet-stream' || type === 'binary/octet-stream';
  if (!isMedia && !(isBinary && (MEDIA_EXT.test(filename) || MEDIA_EXT.test(finalUrl.pathname) || !type))) {
    await res.body?.cancel();
    throw new LinkError(`That link is a ${type} file, not audio or video`);
  }

  const chunks = await readCapped(res, opts.maxBytes ?? MAX_BYTES);
  const size = chunks.reduce((n, c) => n + c.byteLength, 0);
  if (size < 1024) throw new LinkError('The file at that link is empty');
  return {
    kind: 'media',
    provider: finalUrl.hostname.replace(/^www\./, ''),
    blob: new Blob(chunks as unknown as ConstructorParameters<typeof Blob>[0], { type: isMedia ? type : 'application/octet-stream' }),
    filename,
  };
}

// ---------------------------------------------------------------------------

export async function fetchMeetingLink(raw: string, opts: LinkOptions = {}): Promise<LinkContent> {
  const url = checkUrl(raw, !!opts.allowPrivate);
  if (isFathomPrivateUrl(url)) {
    throw new LinkError('That is a private Fathom call link. In Fathom, press Share and copy the public link (fathom.video/share/…).');
  }
  if (isFathomShareUrl(url)) return fetchFathom(url, opts);
  return fetchMedia(url, opts);
}
