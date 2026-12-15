import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';

import {
  decodeEntities,
  directDownloadUrl,
  fetchMeetingLink,
  isFathomShareUrl,
  isPublicAddress,
  LinkError,
  parseFathomPage,
  parseFathomTranscript,
} from '../src/links.js';

describe('Fathom share pages', () => {
  it('recognises share links only', () => {
    expect(isFathomShareUrl(new URL('https://fathom.video/share/AbC123xyz'))).toBe(true);
    expect(isFathomShareUrl(new URL('https://fathom.video/calls/610313346'))).toBe(false);
    expect(isFathomShareUrl(new URL('https://example.com/share/AbC123'))).toBe(false);
  });

  it('reads the Inertia data-page payload', () => {
    const props = { props: { call: { title: 'Weekly sync', started_at: '2026-12-10T09:00:00Z' }, copyTranscriptUrl: '/calls/1/copy_transcript?x=1&y=2' } };
    const attr = JSON.stringify(props).replace(/&/g, '&amp;').replace(/"/g, '&quot;');
    const page = parseFathomPage(`<html><body><div id="app" data-page="${attr}"></div></body></html>`);
    expect(page.props?.call?.title).toBe('Weekly sync');
    expect(page.props?.copyTranscriptUrl).toBe('/calls/1/copy_transcript?x=1&y=2');
  });

  it('rejects pages without a payload', () => {
    expect(() => parseFathomPage('<html>login</html>')).toThrow(LinkError);
  });

  it('parses transcript turns with speakers and timestamps, merging consecutive turns', () => {
    const html = `
      <p><a href="https://fathom.video/share/x?timestamp=3">@0:03</a> - <b>Rayaan Syed</b></p><p>Let&#39;s lock the launch date.</p>
      <p><a href="#">@0:09</a> - <b>Mustafa Othman</b></p><p>Agreed &amp; March 14 works.</p>
      <p><a href="#">@1:02:05</a> - <b>Mustafa Othman</b></p><p>I&#x27;ll send the survey.</p>`;
    const segs = parseFathomTranscript(html);
    expect(segs).toHaveLength(2);
    expect(segs[0]).toMatchObject({ start: 3, speaker: 'Rayaan Syed', text: "Let's lock the launch date." });
    expect(segs[1]?.speaker).toBe('Mustafa Othman');
    expect(segs[1]?.text).toContain('Agreed & March 14 works.');
    expect(segs[1]?.text).toContain("I'll send the survey.");
  });

  it('falls back to plain "Name: text" lines if the markup changes', () => {
    const segs = parseFathomTranscript('<div>Rayaan Syed: Hello team.</div><div>Mustafa: Hi.</div>'.replace(/<\/div>/g, '</p>'));
    expect(segs.map((s) => s.speaker)).toEqual(['Rayaan Syed', 'Mustafa']);
  });

  it('decodes HTML entities', () => {
    expect(decodeEntities('&lt;b&gt; &quot;x&quot; &#39;y&#39; &#x41; &amp;amp;')).toBe(`<b> "x" 'y' A &amp;`);
  });
});

describe('cloud storage links', () => {
  it('rewrites Google Drive and Dropbox share links to direct downloads', () => {
    expect(directDownloadUrl(new URL('https://drive.google.com/file/d/1AbC_d/view?usp=sharing')).toString()).toBe(
      'https://drive.usercontent.google.com/download?id=1AbC_d&export=download&confirm=t',
    );
    expect(directDownloadUrl(new URL('https://www.dropbox.com/s/abc/meeting.m4a?dl=0')).searchParams.get('dl')).toBe('1');
    expect(directDownloadUrl(new URL('https://cdn.example.com/a.mp3')).toString()).toBe('https://cdn.example.com/a.mp3');
  });
});

describe('network guard', () => {
  it('classifies addresses', () => {
    for (const ip of ['127.0.0.1', '10.1.2.3', '172.20.0.5', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1']) {
      expect(isPublicAddress(ip), ip).toBe(false);
    }
    for (const ip of ['8.8.8.8', '1.1.1.1', '2606:4700:4700::1111']) expect(isPublicAddress(ip), ip).toBe(true);
  });

  let server: Server;
  let port = 0;
  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.url === '/meeting.m4a') {
        res.writeHead(200, { 'content-type': 'audio/mp4' });
        res.end(Buffer.alloc(4096, 1));
      } else if (req.url === '/redirect') {
        res.writeHead(302, { location: '/meeting.m4a' });
        res.end();
      } else if (req.url === '/page') {
        res.writeHead(200, { 'content-type': 'text/html' });
        res.end('<html></html>');
      } else {
        res.writeHead(404);
        res.end();
      }
    });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    port = (server.address() as AddressInfo).port;
  });
  afterAll(() => new Promise<void>((r) => server.close(() => r())));

  it('refuses loopback and private hosts by default', async () => {
    await expect(fetchMeetingLink(`http://127.0.0.1:${port}/meeting.m4a`)).rejects.toThrow(/private/);
    await expect(fetchMeetingLink(`http://localhost:${port}/meeting.m4a`)).rejects.toThrow(/private/);
    await expect(fetchMeetingLink('http://169.254.169.254/latest/meta-data/')).rejects.toThrow(/private/);
  });

  it('refuses hostnames that only resolve to a private address (DNS-level check)', async () => {
    // "localhost." passes the hostname check, so this proves the socket-level lookup guard runs.
    await expect(fetchMeetingLink(`http://localhost.:${port}/meeting.m4a`)).rejects.toThrow(/private network address/);
  });

  it('downloads media when private hosts are allowed (local testing), following redirects', async () => {
    const got = await fetchMeetingLink(`http://127.0.0.1:${port}/redirect`, { allowPrivate: true });
    expect(got.kind).toBe('media');
    if (got.kind === 'media') {
      expect(got.filename).toBe('meeting.m4a');
      expect(got.blob.size).toBe(4096);
    }
  });

  it('explains web pages, missing files and oversize files', async () => {
    await expect(fetchMeetingLink(`http://127.0.0.1:${port}/page`, { allowPrivate: true })).rejects.toThrow(/web page, not a recording/);
    await expect(fetchMeetingLink(`http://127.0.0.1:${port}/nope`, { allowPrivate: true })).rejects.toThrow(/Nothing found/);
    await expect(fetchMeetingLink(`http://127.0.0.1:${port}/meeting.m4a`, { allowPrivate: true, maxBytes: 1000 })).rejects.toThrow(/too large/);
  });

  it('rejects non-http links and private Fathom call links', async () => {
    await expect(fetchMeetingLink('file:///etc/passwd')).rejects.toThrow(/http/);
    await expect(fetchMeetingLink('https://fathom.video/calls/610313346')).rejects.toThrow(/private Fathom call link/);
  });
});
