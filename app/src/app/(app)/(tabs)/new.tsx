import * as DocumentPicker from 'expo-document-picker';
import { router } from 'expo-router';
import { useCallback, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { AttendeeInput } from '@/components/AttendeeInput';
import { Button, Card, Chip, colors, Container, ErrorBanner, Field, Icon, Segmented, type IconName } from '@/components/ui';
import { createAudioMeeting, createLinkMeeting, createTranscriptMeeting, knownAttendees, readTextFile, type PickedFile } from '@/lib/api';
import { detectSpeakers, parseDateInput, toDateInput } from '@/lib/format';
import { useLoadOnFocus } from '@/lib/hooks';
import { linkKind, type LinkKind } from '@/lib/links';

type Mode = 'audio' | 'transcript' | 'link';

const LINK_HINTS: Record<Exclude<LinkKind, 'invalid'>, { icon: IconName; tone: 'ok' | 'warn'; text: string }> = {
  fathom: {
    icon: 'checkmark-circle',
    tone: 'ok',
    text: 'Fathom recording. Fathom’s transcript and speaker names are used directly, so there’s nothing to re-transcribe.',
  },
  'fathom-private': {
    icon: 'alert-circle',
    tone: 'warn',
    text: 'This is a private Fathom call link. In Fathom, press Share and copy the public link (fathom.video/share/…).',
  },
  drive: {
    icon: 'logo-google',
    tone: 'ok',
    text: 'Google Drive file. Sharing must be set to “Anyone with the link”. It will be downloaded and transcribed with Whisper.',
  },
  dropbox: { icon: 'cloud-download-outline', tone: 'ok', text: 'Dropbox file. It will be downloaded and transcribed with Whisper.' },
  media: { icon: 'musical-notes', tone: 'ok', text: 'Audio/video file. It will be downloaded and transcribed with Whisper.' },
  page: {
    icon: 'help-circle',
    tone: 'warn',
    text: 'This will be downloaded as an audio/video file. Video pages (YouTube, Zoom or Teams viewers) don’t work: download the recording and use Upload instead.',
  },
};

const AUDIO_TYPES = ['audio/*', 'video/mp4', 'video/webm', 'video/quicktime', 'video/x-matroska'];
const TEXT_TYPES = ['text/plain', 'text/vtt', 'application/x-subrip', 'text/*', '.vtt', '.srt'];

function titleFromFilename(name: string) {
  return name
    .replace(/\.[^.]+$/, '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 120);
}

function formatBytes(n?: number | null) {
  if (!n) return '';
  return n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.round(n / 1024)} KB`;
}

export default function NewMeetingScreen() {
  const [mode, setMode] = useState<Mode>('audio');
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(toDateInput(new Date()));
  const [attendees, setAttendees] = useState<string[]>([]);
  const [file, setFile] = useState<PickedFile | null>(null);
  const [text, setText] = useState('');
  const [link, setLink] = useState('');
  const [suggestions, setSuggestions] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const loadSuggestions = useCallback(() => {
    knownAttendees().then(setSuggestions).catch(() => {});
  }, []);
  useLoadOnFocus(loadSuggestions);

  const detected = useMemo(() => (mode === 'transcript' ? detectSpeakers(text) : []), [mode, text]);
  const kind = useMemo(() => linkKind(link), [link]);
  const isFathom = mode === 'link' && kind === 'fathom';
  // Link mode: a blank title/date is taken from the link (Fathom title and date, or the file name).
  const optionalMeta = mode === 'link';

  const switchMode = (m: Mode) => {
    setMode(m);
    setError(null);
    const today = toDateInput(new Date());
    if (m === 'link' && date === today) setDate('');
    if (m !== 'link' && !date) setDate(today);
  };

  const pick = async () => {
    setError(null);
    const res = await DocumentPicker.getDocumentAsync({
      type: mode === 'audio' ? AUDIO_TYPES : TEXT_TYPES,
      copyToCacheDirectory: true,
      multiple: false,
    });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    const picked: PickedFile = { name: a.name, mimeType: a.mimeType, size: a.size, uri: a.uri, file: a.file };
    if (!title.trim()) setTitle(titleFromFilename(a.name));
    if (mode === 'audio') {
      setFile(picked);
    } else {
      try {
        setText(await readTextFile(picked));
      } catch (e) {
        setError(`Could not read that file: ${(e as Error).message}`);
      }
    }
  };

  const reset = () => {
    setTitle('');
    setDate(toDateInput(new Date()));
    setAttendees([]);
    setFile(null);
    setText('');
    setLink('');
    setError(null);
  };

  const submit = async () => {
    setError(null);
    const meetingDate = date.trim() ? parseDateInput(date) : null;
    if (!title.trim() && !optionalMeta) return setError('Give the meeting a title.');
    if (date.trim() ? !meetingDate : !optionalMeta) return setError('Date must look like 2026-12-12.');
    if (mode === 'audio' && !file) return setError('Choose a recording to upload.');
    if (mode === 'transcript' && text.trim().length < 20) return setError('Paste the transcript (at least a few sentences).');
    if (mode === 'link') {
      if (kind === 'invalid') return setError('Paste a full link, starting with https://');
      if (kind === 'fathom-private') return setError(LINK_HINTS['fathom-private'].text);
    }

    // Attendee list empty but the paste has named speakers → use them (the worker does the same).
    const people = attendees.length ? attendees : detected;
    setBusy(true);
    try {
      const m =
        mode === 'link'
          ? await createLinkMeeting({ url: link, title: title.trim(), meetingDate, attendees: people })
          : mode === 'audio'
            ? await createAudioMeeting({ title: title.trim(), meetingDate: meetingDate!, attendees: people, file: file! })
            : await createTranscriptMeeting({ title: title.trim(), meetingDate: meetingDate!, attendees: people, text });
      reset();
      router.push(`/meeting/${m.id}`);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
      <ScrollView contentContainerClassName="pb-16 pt-2" keyboardShouldPersistTaps="handled">
        <Container>
          <Segmented
            value={mode}
            onChange={switchMode}
            options={[
              { value: 'audio', label: 'Upload' },
              { value: 'transcript', label: 'Paste text' },
              { value: 'link', label: 'Link' },
            ]}
          />

          {mode === 'link' ? (
            <View className="mt-4">
              <Field
                label="Meeting link"
                value={link}
                onChangeText={setLink}
                placeholder="https://fathom.video/share/…"
                autoCapitalize="none"
                autoCorrect={false}
                keyboardType="url"
                inputMode="url"
                maxLength={2048}
              />
              {kind !== 'invalid' ? (
                <View className={`mt-2 flex-row gap-2 rounded-xl p-3 ${LINK_HINTS[kind].tone === 'ok' ? 'bg-emerald-50' : 'bg-amber-50'}`}>
                  <Icon name={LINK_HINTS[kind].icon} size={16} color={LINK_HINTS[kind].tone === 'ok' ? colors.success : colors.warning} />
                  <Text className={`flex-1 text-xs leading-5 ${LINK_HINTS[kind].tone === 'ok' ? 'text-emerald-900' : 'text-amber-900'}`}>
                    {LINK_HINTS[kind].text}
                  </Text>
                </View>
              ) : (
                <Text className="mt-2 text-xs leading-5 text-slate-500">
                  Works with Fathom share links and direct links to audio or video files, including Google Drive and Dropbox.
                </Text>
              )}
            </View>
          ) : mode === 'audio' ? (
            <Pressable
              onPress={pick}
              className={`mt-4 items-center rounded-2xl border-2 border-dashed px-6 py-8 ${file ? 'border-brand-300 bg-brand-50' : 'border-slate-300 bg-white active:bg-slate-50'}`}
              accessibilityRole="button"
              accessibilityLabel="Choose a recording"
            >
              <View className="mb-3 h-12 w-12 items-center justify-center rounded-full bg-brand-100">
                <Icon name={file ? 'musical-notes' : 'cloud-upload-outline'} size={24} color={colors.brand} />
              </View>
              {file ? (
                <>
                  <Text className="text-center text-base font-semibold text-slate-900" numberOfLines={2}>
                    {file.name}
                  </Text>
                  <Text className="mt-1 text-sm text-slate-500">{formatBytes(file.size)} · tap to change</Text>
                </>
              ) : (
                <>
                  <Text className="text-base font-semibold text-slate-900">Choose a recording</Text>
                  <Text className="mt-1 text-center text-sm text-slate-500">MP3, M4A, WAV, OGG, WebM or MP4 — from any platform, up to 500 MB</Text>
                </>
              )}
            </Pressable>
          ) : (
            <View className="mt-4">
              <View className="mb-1.5 flex-row items-center justify-between">
                <Text className="text-sm font-medium text-slate-700">Transcript</Text>
                <Pressable onPress={pick} className="flex-row items-center gap-1" hitSlop={8}>
                  <Icon name="document-attach-outline" size={15} color={colors.brand} />
                  <Text className="text-sm font-semibold text-brand-600">Import .txt / .vtt / .srt</Text>
                </Pressable>
              </View>
              <TextInput
                value={text}
                onChangeText={setText}
                multiline
                textAlignVertical="top"
                placeholder={'Paste from Zoom, Teams, Meet, Otter…\n\nRayaan Syed: Let’s lock the launch date.\nMustafa: Agreed, March 14. Can you update the plan?'}
                placeholderTextColor={colors.faint}
                className="min-h-[220px] rounded-xl border border-slate-200 bg-white p-3.5 text-[15px] leading-6 text-slate-900"
                accessibilityLabel="Transcript text"
              />
              {!!text && <Text className="mt-1 text-xs text-slate-500">{text.trim().split(/\s+/).length.toLocaleString()} words</Text>}
            </View>
          )}

          <Card className="mt-4 gap-4">
            <Field
              label={optionalMeta ? 'Title (optional)' : 'Title'}
              value={title}
              onChangeText={setTitle}
              placeholder={optionalMeta ? (isFathom ? 'Leave blank to use the title from Fathom' : 'Leave blank to use the file name') : 'Weekly project sync'}
              maxLength={200}
            />
            <View>
              <Field
                label={optionalMeta ? 'Date (optional)' : 'Date'}
                value={date}
                onChangeText={setDate}
                placeholder={optionalMeta ? (isFathom ? 'Leave blank to use the date from Fathom' : 'YYYY-MM-DD, or blank for today') : 'YYYY-MM-DD'}
                autoCapitalize="none"
              />
              <View className="mt-2 flex-row gap-2">
                <Chip label="Today" onPress={() => setDate(toDateInput(new Date()))} />
                <Chip label="Yesterday" onPress={() => setDate(toDateInput(new Date(Date.now() - 86_400_000)))} />
              </View>
            </View>
            <View>
              <Text className="mb-1.5 text-sm font-medium text-slate-700">Attendees{isFathom ? ' (optional)' : ''}</Text>
              {isFathom && (
                <Text className="mb-2 text-xs leading-5 text-slate-500">Leave empty to use the speaker names Fathom recorded.</Text>
              )}
              <AttendeeInput value={attendees} onChange={setAttendees} suggestions={suggestions} detected={detected} />
              <View className="mt-2 flex-row gap-2 rounded-xl bg-brand-50 p-3">
                <Icon name="sparkles-outline" size={15} color={colors.brand} />
                <Text className="flex-1 text-xs leading-5 text-brand-900">
                  Names are matched automatically: if the recording sounds like “Ryan” but the attendee list says “Rayaan”, the transcript,
                  speakers and action-item owners all use “Rayaan”.
                </Text>
              </View>
            </View>
          </Card>

          {error && (
            <View className="mt-4">
              <ErrorBanner message={error} />
            </View>
          )}

          <Button
            title={busy ? (mode === 'audio' ? 'Uploading…' : 'Saving…') : 'Generate summary'}
            icon="sparkles"
            onPress={submit}
            loading={busy}
            className="mt-5"
          />
        </Container>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
