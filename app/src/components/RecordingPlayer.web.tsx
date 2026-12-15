/**
 * Recording player for meetings added from a link (web / PWA).
 *
 * - Fathom and Google Drive: the provider's own player in an iframe, loaded when the user presses play.
 * - Dropbox and direct audio/video links: the browser's <video> / <audio> element, streaming from the
 *   original host. Minutely never stores a copy of linked recordings.
 *
 * `seek` (from a chapter) moves the browser's <video>/<audio> player to that moment and plays it. The
 * providers' iframes cannot be controlled from outside, so seeking does not apply to them.
 *
 * Give it `key={url}` so a different link starts from a fresh state.
 */
import { useEffect, useMemo, useRef, useState } from 'react';
import { Linking, Text, View } from 'react-native';

import { recordingEmbed } from '@/lib/links';
import type { SeekRequest } from '@/lib/types';

import { PlayerFacade, PlayerFrame, PlayerUnavailable } from './PlayerParts';
import { Card, colors, Icon } from './ui';

const fill = { width: '100%', height: '100%', border: 0, display: 'block' } as const;

export function RecordingPlayer({ url, seek }: { url: string; seek?: SeekRequest | null }) {
  const embed = useMemo(() => recordingEmbed(url), [url]);
  const [playing, setPlaying] = useState(false);
  const [failed, setFailed] = useState(false);
  const media = useRef<HTMLMediaElement | null>(null);
  const setMedia = (el: HTMLMediaElement | null) => {
    media.current = el;
  };

  useEffect(() => {
    const el = media.current;
    if (!seek || !el) return;
    el.currentTime = seek.at;
    el.play().catch(() => {});
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }, [seek]);

  if (!embed) return null;

  const openOriginal = () => Linking.openURL(url);

  if (embed.kind === 'audio') {
    return (
      <Card className="mt-4">
        <View className="mb-3 flex-row items-center gap-2">
          <Icon name="musical-notes-outline" size={16} color={colors.brand} />
          <Text className="text-sm font-semibold text-slate-900">Recording</Text>
          <Text className="text-sm text-slate-500">· {embed.provider}</Text>
        </View>
        {failed ? (
          <Text className="text-sm text-slate-600">
            This audio can&apos;t play in the browser.{' '}
            <Text className="font-medium text-brand-600" onPress={openOriginal}>
              Open original
            </Text>
          </Text>
        ) : (
          <audio ref={setMedia} controls preload="metadata" src={embed.src} onError={() => setFailed(true)} style={{ width: '100%' }} aria-label="Meeting recording" />
        )}
      </Card>
    );
  }

  return (
    <PlayerFrame>
      {failed ? (
        <PlayerUnavailable onOpen={openOriginal} />
      ) : embed.kind === 'video' ? (
        <video
          ref={setMedia}
          controls
          playsInline
          preload="metadata"
          src={embed.src}
          onError={() => setFailed(true)}
          style={{ ...fill, objectFit: 'contain', backgroundColor: '#000' }}
          aria-label="Meeting recording"
        />
      ) : playing ? (
        <iframe
          src={embed.src}
          title={`${embed.provider} recording`}
          allow="autoplay; fullscreen; picture-in-picture; encrypted-media"
          allowFullScreen
          style={fill}
        />
      ) : (
        <PlayerFacade embed={embed} label="Play recording" hint={`${embed.provider} player`} onPress={() => setPlaying(true)} />
      )}
    </PlayerFrame>
  );
}
