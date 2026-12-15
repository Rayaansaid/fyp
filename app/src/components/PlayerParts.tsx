/** Pieces shared by the web and native recording players (see RecordingPlayer.tsx / .web.tsx). */
import { Image } from 'expo-image';
import { useState, type ReactNode } from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';

import type { RecordingEmbed } from '@/lib/links';

import { Button, colors, Icon } from './ui';

/** 16:9 dark box the video or provider player sits in. */
export function PlayerFrame({ children }: { children: ReactNode }) {
  return (
    <View className="mt-4 overflow-hidden rounded-2xl border border-slate-200" style={styles.frame}>
      {children}
    </View>
  );
}

/**
 * Poster with a play button. The provider's player page (its scripts and cookies) only loads after the
 * user presses play; before that the only request to the provider is Fathom's thumbnail image.
 */
export function PlayerFacade({ embed, label, hint, onPress }: { embed: RecordingEmbed; label: string; hint: string; onPress: () => void }) {
  const [thumbnailFailed, setThumbnailFailed] = useState(false);
  const thumbnail = embed.kind === 'frame' && !thumbnailFailed ? embed.thumbnail : undefined;
  return (
    <Pressable onPress={onPress} accessibilityRole="button" accessibilityLabel={`${label}, ${hint}`} className="flex-1 items-center justify-center">
      {thumbnail && <Image source={{ uri: thumbnail }} contentFit="cover" onError={() => setThumbnailFailed(true)} style={StyleSheet.absoluteFill} />}
      <View style={[StyleSheet.absoluteFill, thumbnail ? styles.scrim : null]} />
      <View className="absolute left-3 top-3 flex-row items-center gap-1.5 rounded-full px-2.5 py-1" style={styles.badge}>
        <Icon name="videocam" size={13} color="#ffffff" />
        <Text className="text-xs font-semibold text-white">{embed.provider}</Text>
      </View>
      <View className="h-16 w-16 items-center justify-center rounded-full bg-white" style={styles.playButton}>
        <View style={styles.playIcon}>
          <Icon name="play" size={30} color={colors.brand} />
        </View>
      </View>
      <Text className="mt-3 text-base font-semibold text-white">{label}</Text>
      <Text className="mt-0.5 text-sm text-indigo-100">{hint}</Text>
    </Pressable>
  );
}

/** Shown when the browser can't play the file (unsupported format, link expired, host blocks streaming). */
export function PlayerUnavailable({ onOpen }: { onOpen: () => void }) {
  return (
    <View className="flex-1 items-center justify-center gap-1 px-6">
      <Icon name="alert-circle-outline" size={28} color="#c7d2fe" />
      <Text className="mt-1 text-center text-base font-semibold text-white">This recording can&apos;t play here</Text>
      <Text className="mb-3 text-center text-sm text-indigo-100">The file type or host doesn&apos;t allow playback in the app.</Text>
      <Button title="Open original" size="sm" variant="secondary" icon="open-outline" onPress={onOpen} />
    </View>
  );
}

const styles = StyleSheet.create({
  frame: { aspectRatio: 16 / 9, backgroundColor: '#1e1b4b' },
  scrim: { backgroundColor: 'rgba(15, 23, 42, 0.45)' },
  badge: { backgroundColor: 'rgba(15, 23, 42, 0.55)' },
  playButton: { shadowColor: '#000', shadowOpacity: 0.25, shadowRadius: 12, shadowOffset: { width: 0, height: 4 }, elevation: 6 },
  // The play triangle looks off-centre when its box is centred; nudge it right.
  playIcon: { marginLeft: 4 },
});
