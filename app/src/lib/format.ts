import { Alert, Platform } from 'react-native';

export function formatDate(iso: string, opts: Intl.DateTimeFormatOptions = { day: 'numeric', month: 'short', year: 'numeric' }) {
  return new Date(iso).toLocaleDateString(undefined, opts);
}

export function formatRelativeDay(iso: string): string {
  const d = new Date(iso);
  const today = new Date();
  const days = Math.round((startOfDay(today).getTime() - startOfDay(d).getTime()) / 86_400_000);
  if (days === 0) return 'Today';
  if (days === 1) return 'Yesterday';
  if (days > 1 && days < 7) return d.toLocaleDateString(undefined, { weekday: 'long' });
  return formatDate(iso);
}

function startOfDay(d: Date) {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function formatTimestamp(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const ss = String(s % 60).padStart(2, '0');
  return h ? `${h}:${String(m).padStart(2, '0')}:${ss}` : `${m}:${ss}`;
}

export function formatDuration(secs: number | null | undefined): string | null {
  if (!secs || secs <= 0) return null;
  const m = Math.round(secs / 60);
  if (m < 1) return `${Math.round(secs)} sec`;
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)} h ${m % 60} min`;
}

export function toDateInput(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function parseDateInput(s: string): Date | null {
  const m = s.trim().match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12);
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Cross-platform confirm dialog (Alert.alert is a no-op on web). */
export function confirmAsync(title: string, message: string, confirmLabel = 'OK', destructive = false): Promise<boolean> {
  if (Platform.OS === 'web') return Promise.resolve(window.confirm(`${title}\n\n${message}`));
  return new Promise((resolve) =>
    Alert.alert(title, message, [
      { text: 'Cancel', style: 'cancel', onPress: () => resolve(false) },
      { text: confirmLabel, style: destructive ? 'destructive' : 'default', onPress: () => resolve(true) },
    ]),
  );
}

export function notify(title: string, message?: string) {
  if (Platform.OS === 'web') window.alert(message ? `${title}\n\n${message}` : title);
  else Alert.alert(title, message);
}

/** Speaker labels in a pasted transcript ("Rayaan Syed: …", "Rayaan Syed  0:03") — used to pre-fill attendees. */
export function detectSpeakers(text: string): string[] {
  const NOT = new Set(['note', 'notes', 'action', 'actions', 'decision', 'agenda', 'summary', 'subject', 'date', 'time', 'attendees', 'location', 're', 'fyi', 'todo', 'http', 'https', 'q', 'a']);
  const GENERIC = /^(speaker|spk|participant|unknown|guest|s)[\s_-]*\d*$/i;
  const found = new Map<string, number>();
  const name = String.raw`[A-Z][\w.'’-]*(?:\s+[A-Z][\w.'’-]*){0,3}`;
  const patterns = [
    new RegExp(String.raw`^\s*(?:\[?\d{1,2}:\d{2}(?::\d{2})?(?:[.,]\d+)?\]?\s*[-–]?\s*)?(${name})\s*:\s+\S`, 'gm'),
    new RegExp(String.raw`^\s*(${name})\s{2,}\d{1,2}:\d{2}(?::\d{2})?\s*$`, 'gm'),
    /<v\s+([^>]+)>/g,
  ];
  for (const re of patterns) {
    for (const m of text.matchAll(re)) {
      const label = m[1]!.trim();
      if (label.length > 40 || NOT.has(label.toLowerCase()) || GENERIC.test(label)) continue;
      found.set(label, (found.get(label) ?? 0) + 1);
    }
  }
  return [...found].filter(([, n]) => n >= 1).sort((a, b) => b[1] - a[1]).map(([l]) => l).slice(0, 20);
}

/** Tidy a name typed by the user: single spaces, no surrounding whitespace. */
export function cleanName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

/** "Sui, Su Wei" -> ["Sui", "Su Wei"]: trimmed, de-duplicated (ignoring case), without the name itself. */
export function parseAliases(raw: string, name: string): string[] {
  const own = cleanName(name).toLowerCase();
  const seen = new Set<string>();
  const out: string[] = [];
  for (const piece of raw.split(/[,;\n]/)) {
    const alias = cleanName(piece).slice(0, 60);
    const key = alias.toLowerCase();
    if (!alias || key === own || seen.has(key)) continue;
    seen.add(key);
    out.push(alias);
  }
  return out.slice(0, 20);
}
