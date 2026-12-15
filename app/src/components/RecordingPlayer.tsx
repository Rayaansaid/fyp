/**
 * Recording player for meetings added from a link (Android / iOS).
 *
 * The app has no WebView or video module on native, so the poster opens the recording in the
 * provider's app or the browser. The web build (RecordingPlayer.web.tsx) plays it in the page.
 */
import { useMemo } from 'react';
import { Linking } from 'react-native';

import { recordingEmbed } from '@/lib/links';
import type { SeekRequest } from '@/lib/types';

import { PlayerFacade, PlayerFrame } from './PlayerParts';

/** `seek` is handled by the web player only; on native, chapters open the transcript instead. */
export function RecordingPlayer({ url }: { url: string; seek?: SeekRequest | null }) {
  const embed = useMemo(() => recordingEmbed(url), [url]);
  if (!embed) return null;
  return (
    <PlayerFrame>
      <PlayerFacade embed={embed} label="Watch recording" hint={`Opens in ${embed.provider}`} onPress={() => Linking.openURL(url)} />
    </PlayerFrame>
  );
}
