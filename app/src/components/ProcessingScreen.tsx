import { useEffect, useState } from 'react';
import { Animated, Easing, Platform, StyleSheet, Text, View } from 'react-native';

import { processingPhase, type ProgressSource } from '@/lib/progress';
import { colors } from './ui';

const DOTS = 5;
const SIZE = 64;
const DOT = 9;
/** One lap of the circle. */
const LAP_MS = 1900;
/** How far (as a fraction of a lap in time) each dot trails the one ahead of it. */
const PHASE = 0.075;
/** Ease-in-out: dots slow down and bunch up at the top, then speed up and fan out at the bottom. */
const EASE = Easing.bezier(0.5, 0.05, 0.5, 0.95);
const SAMPLES = 36;

/**
 * Rotation of a dot over one lap of the shared clock (0 -> 1). A dot that trails by `phase` is still
 * finishing its previous lap at the start of the clock, so its angle runs from just below 0 up to
 * just below 360 degrees with no jump, and every lap joins smoothly onto the next.
 */
function lap(phase: number) {
  const times = [...new Set([phase, ...Array.from({ length: SAMPLES + 1 }, (_, k) => k / SAMPLES)])].sort((a, b) => a - b);
  return {
    inputRange: times,
    outputRange: times.map((t) => `${t >= phase ? 360 * EASE(t - phase) : 360 * EASE(t - phase + 1) - 360}deg`),
  };
}
const LAPS = Array.from({ length: DOTS }, (_, i) => lap(i * PHASE));

/** Dots chasing each other round a circle, in the style of a system-update screen. */
function OrbitSpinner() {
  // One clock for all the dots, created once (lazy state initialiser).
  const [clock] = useState(() => new Animated.Value(0));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.timing(clock, { toValue: 1, duration: LAP_MS, easing: Easing.linear, useNativeDriver: Platform.OS !== 'web' }),
    );
    loop.start();
    return () => loop.stop();
  }, [clock]);

  return (
    <View style={{ width: SIZE, height: SIZE }}>
      {LAPS.map((range, i) => (
        <Animated.View key={i} style={[StyleSheet.absoluteFill, { transform: [{ rotate: clock.interpolate(range) }] }]}>
          <View style={{ alignSelf: 'center', width: DOT, height: DOT, borderRadius: DOT / 2, backgroundColor: colors.brand }} />
        </Animated.View>
      ))}
    </View>
  );
}

/** Text that fades and rises into place when it first appears (re-keyed to animate each change). */
function FadeIn({ children }: { children: string }) {
  const [shown] = useState(() => new Animated.Value(0));
  useEffect(() => {
    Animated.timing(shown, { toValue: 1, duration: 350, easing: Easing.out(Easing.quad), useNativeDriver: Platform.OS !== 'web' }).start();
  }, [shown]);
  return (
    <Animated.View style={{ opacity: shown, transform: [{ translateY: shown.interpolate({ inputRange: [0, 1], outputRange: [6, 0] }) }] }}>
      <Text className="text-center text-base leading-6 text-slate-500">{children}</Text>
    </Animated.View>
  );
}

/**
 * Shown instead of the meeting while it is being processed: a spinner, a headline and one line that
 * follows the worker's progress in plain language. The page swaps to the result by itself (Realtime)
 * as soon as the meeting is ready.
 */
export function ProcessingScreen({ meeting }: { meeting: ProgressSource }) {
  const phase = processingPhase(meeting);
  const { key } = phase;
  const laterAfter = phase.later?.after;
  // Key of the step that has been running long enough to show its follow-up line.
  const [slowKey, setSlowKey] = useState<string | null>(null);
  useEffect(() => {
    if (laterAfter === undefined) return;
    const t = setTimeout(() => setSlowKey(key), laterAfter * 1000);
    return () => clearTimeout(t);
  }, [key, laterAfter]);
  const text = phase.later && slowKey === key ? phase.later.text : phase.text;

  return (
    <View className="flex-1 items-center justify-center px-8 pb-24" accessibilityRole="progressbar" accessibilityLabel={`Getting your meeting ready. ${text}`}>
      <OrbitSpinner />
      <Text className="mt-10 text-center text-xl font-semibold text-slate-900">Getting your meeting ready</Text>
      <View className="mt-2 min-h-12 max-w-xs" accessibilityLiveRegion="polite">
        <FadeIn key={text}>{text}</FadeIn>
      </View>
    </View>
  );
}
