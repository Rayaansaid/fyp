import Ionicons from '@expo/vector-icons/Ionicons';
import { Image } from 'expo-image';
import type { ComponentProps, ReactNode } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View, type TextInputProps } from 'react-native';

import type { MeetingStatus } from '@/lib/types';

export type IconName = ComponentProps<typeof Ionicons>['name'];

export const colors = {
  brand: '#4f46e5',
  brandSoft: '#eef2ff',
  ink: '#0f172a',
  muted: '#64748b',
  faint: '#94a3b8',
  border: '#e2e8f0',
  success: '#059669',
  warning: '#d97706',
  danger: '#e11d48',
  bg: '#f8fafc',
  white: '#ffffff',
};

export function Icon({ name, size = 18, color = colors.muted }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

const APP_ICON = require('../../assets/images/icon.png');

/** The Minutely mark (the app icon, rounded like a launcher icon). */
export function Logo({ size = 40 }: { size?: number }) {
  return <Image source={APP_ICON} style={{ width: size, height: size, borderRadius: size * 0.26 }} accessibilityLabel="Minutely" />;
}

/** Centred, width-capped column so the web build reads well on desktop. */
export function Container({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <View className={`w-full max-w-3xl self-center px-4 ${className}`}>{children}</View>;
}

export function Card({ children, className = '' }: { children: ReactNode; className?: string }) {
  return <View className={`rounded-2xl border border-slate-200 bg-white p-4 ${className}`}>{children}</View>;
}

export function SectionTitle({ children, right, icon }: { children: ReactNode; right?: ReactNode; icon?: IconName }) {
  return (
    <View className="mb-2 mt-6 flex-row items-center justify-between">
      <View className="flex-row items-center gap-2">
        {icon && <Icon name={icon} size={16} color={colors.brand} />}
        <Text className="text-xs font-semibold uppercase tracking-wider text-slate-500">{children}</Text>
      </View>
      {right}
    </View>
  );
}

type Variant = 'primary' | 'secondary' | 'ghost' | 'danger';
const BTN: Record<Variant, { box: string; text: string; icon: string }> = {
  primary: { box: 'bg-brand-600 active:bg-brand-700', text: 'text-white', icon: colors.white },
  secondary: { box: 'border border-slate-200 bg-white active:bg-slate-50', text: 'text-slate-800', icon: colors.ink },
  ghost: { box: 'active:bg-slate-100', text: 'text-brand-600', icon: colors.brand },
  danger: { box: 'border border-rose-200 bg-white active:bg-rose-50', text: 'text-rose-600', icon: colors.danger },
};

export function Button({
  title,
  onPress,
  variant = 'primary',
  icon,
  loading,
  disabled,
  size = 'md',
  className = '',
}: {
  title: string;
  onPress?: () => void;
  variant?: Variant;
  icon?: IconName;
  loading?: boolean;
  disabled?: boolean;
  size?: 'sm' | 'md';
  className?: string;
}) {
  const s = BTN[variant];
  const pad = size === 'sm' ? 'px-3 py-2' : 'px-4 py-3';
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled || loading}
      className={`flex-row items-center justify-center gap-2 rounded-xl ${pad} ${s.box} ${disabled || loading ? 'opacity-50' : ''} ${className}`}
    >
      {loading ? <ActivityIndicator size="small" color={s.icon} /> : icon ? <Icon name={icon} size={size === 'sm' ? 15 : 18} color={s.icon} /> : null}
      <Text className={`font-semibold ${size === 'sm' ? 'text-sm' : 'text-base'} ${s.text}`}>{title}</Text>
    </Pressable>
  );
}

export function Field({ label, hint, className = '', ...props }: TextInputProps & { label?: string; hint?: string; className?: string }) {
  return (
    <View className={className}>
      {label && <Text className="mb-1.5 text-sm font-medium text-slate-700">{label}</Text>}
      <TextInput
        placeholderTextColor={colors.faint}
        className="rounded-xl border border-slate-200 bg-white px-3.5 py-3 text-base text-slate-900 focus:border-brand-500"
        {...props}
      />
      {hint && <Text className="mt-1 text-xs text-slate-500">{hint}</Text>}
    </View>
  );
}

export function Chip({
  label,
  icon,
  onPress,
  onRemove,
  tone = 'neutral',
  selected,
}: {
  label: string;
  icon?: IconName;
  onPress?: () => void;
  onRemove?: () => void;
  tone?: 'neutral' | 'brand' | 'success' | 'warning';
  selected?: boolean;
}) {
  const tones = {
    neutral: selected ? 'bg-slate-800 border-slate-800' : 'bg-slate-100 border-slate-100',
    brand: selected ? 'bg-brand-600 border-brand-600' : 'bg-brand-50 border-brand-100',
    success: 'bg-emerald-50 border-emerald-100',
    warning: 'bg-amber-50 border-amber-100',
  };
  const textTone = {
    neutral: selected ? 'text-white' : 'text-slate-700',
    brand: selected ? 'text-white' : 'text-brand-700',
    success: 'text-emerald-700',
    warning: 'text-amber-800',
  };
  const iconColor = selected ? colors.white : tone === 'brand' ? colors.brand : tone === 'success' ? colors.success : tone === 'warning' ? '#b45309' : colors.muted;
  const body = (
    <View className={`flex-row items-center gap-1 rounded-full border px-2.5 py-1 ${tones[tone]}`}>
      {icon && <Icon name={icon} size={13} color={iconColor} />}
      <Text className={`text-xs font-medium ${textTone[tone]}`} numberOfLines={1}>
        {label}
      </Text>
      {onRemove && (
        <Pressable hitSlop={8} onPress={onRemove} accessibilityLabel={`Remove ${label}`}>
          <Icon name="close" size={13} color={iconColor} />
        </Pressable>
      )}
    </View>
  );
  return onPress ? <Pressable onPress={onPress}>{body}</Pressable> : body;
}

const STATUS: Record<MeetingStatus, { label: string; box: string; text: string; icon: IconName; color: string }> = {
  // The steps of processing are not shown to the user: all three read "Processing".
  queued: { label: 'Processing', box: 'bg-brand-50', text: 'text-brand-700', icon: 'sync-outline', color: colors.brand },
  transcribing: { label: 'Processing', box: 'bg-brand-50', text: 'text-brand-700', icon: 'sync-outline', color: colors.brand },
  summarising: { label: 'Processing', box: 'bg-brand-50', text: 'text-brand-700', icon: 'sync-outline', color: colors.brand },
  ready: { label: 'Ready', box: 'bg-emerald-50', text: 'text-emerald-700', icon: 'checkmark-circle-outline', color: colors.success },
  failed: { label: 'Failed', box: 'bg-rose-50', text: 'text-rose-700', icon: 'alert-circle-outline', color: colors.danger },
};

export function StatusBadge({ status }: { status: MeetingStatus }) {
  const s = STATUS[status];
  return (
    <View className={`flex-row items-center gap-1 rounded-full px-2 py-0.5 ${s.box}`}>
      <Icon name={s.icon} size={12} color={s.color} />
      <Text className={`text-xs font-medium ${s.text}`}>{s.label}</Text>
    </View>
  );
}

export function Checkbox({ checked, onPress, label }: { checked: boolean; onPress: () => void; label: string }) {
  return (
    <Pressable
      accessibilityRole="checkbox"
      accessibilityState={{ checked }}
      accessibilityLabel={label}
      hitSlop={8}
      onPress={onPress}
      className={`h-6 w-6 items-center justify-center rounded-lg border-2 ${checked ? 'border-emerald-600 bg-emerald-600' : 'border-slate-300 bg-white'}`}
    >
      {checked && <Icon name="checkmark" size={15} color={colors.white} />}
    </Pressable>
  );
}

export function Segmented<T extends string>({
  options,
  value,
  onChange,
}: {
  options: { value: T; label: string }[];
  value: T;
  onChange: (v: T) => void;
}) {
  return (
    <View className="flex-row rounded-xl bg-slate-100 p-1">
      {options.map((o) => (
        <Pressable
          key={o.value}
          onPress={() => onChange(o.value)}
          accessibilityRole="tab"
          accessibilityState={{ selected: o.value === value }}
          className={`flex-1 items-center rounded-lg py-2 ${o.value === value ? 'bg-white shadow-sm' : ''}`}
        >
          <Text className={`text-sm font-semibold ${o.value === value ? 'text-slate-900' : 'text-slate-500'}`}>{o.label}</Text>
        </Pressable>
      ))}
    </View>
  );
}

export function EmptyState({ icon, title, body, action }: { icon: IconName; title: string; body?: string; action?: ReactNode }) {
  return (
    <View className="items-center px-6 py-16">
      <View className="mb-4 h-16 w-16 items-center justify-center rounded-2xl bg-brand-50">
        <Icon name={icon} size={30} color={colors.brand} />
      </View>
      <Text className="text-center text-lg font-semibold text-slate-900">{title}</Text>
      {body && <Text className="mt-1 max-w-sm text-center text-sm leading-5 text-slate-500">{body}</Text>}
      {action && <View className="mt-5">{action}</View>}
    </View>
  );
}

export function Loading({ label }: { label?: string }) {
  return (
    <View className="flex-1 items-center justify-center gap-3 py-20">
      <ActivityIndicator color={colors.brand} />
      {label && <Text className="text-sm text-slate-500">{label}</Text>}
    </View>
  );
}

export function ErrorBanner({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <View className="flex-row items-start gap-3 rounded-2xl border border-rose-200 bg-rose-50 p-4">
      <Icon name="alert-circle" size={20} color={colors.danger} />
      <View className="flex-1">
        <Text className="text-sm leading-5 text-rose-800">{message}</Text>
        {onRetry && (
          <Pressable onPress={onRetry} className="mt-2">
            <Text className="text-sm font-semibold text-rose-700">Try again</Text>
          </Pressable>
        )}
      </View>
    </View>
  );
}
