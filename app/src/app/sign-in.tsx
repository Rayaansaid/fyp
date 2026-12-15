import { useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { Button, colors, ErrorBanner, Field, Icon } from '@/components/ui';
import { supabase } from '@/lib/supabase';

export default function SignIn() {
  const [mode, setMode] = useState<'in' | 'up'>('in');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const submit = async () => {
    setError(null);
    setInfo(null);
    if (!/^\S+@\S+\.\S+$/.test(email.trim())) return setError('Enter a valid email address.');
    if (password.length < 6) return setError('Password must be at least 6 characters.');
    setBusy(true);
    const creds = { email: email.trim(), password };
    const { data, error: err } = mode === 'in' ? await supabase.auth.signInWithPassword(creds) : await supabase.auth.signUp(creds);
    setBusy(false);
    if (err) return setError(err.message);
    if (mode === 'up' && !data.session) setInfo('Account created — check your email to confirm it, then sign in.');
    // On success the auth listener swaps to the app automatically.
  };

  return (
    <SafeAreaView className="flex-1 bg-slate-50">
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1">
        <ScrollView contentContainerClassName="flex-grow justify-center px-5 py-10" keyboardShouldPersistTaps="handled">
          <View className="w-full max-w-md self-center">
            <View className="mb-8 items-center">
              <View className="mb-4 h-16 w-16 items-center justify-center rounded-2xl bg-brand-600">
                <Icon name="document-text" size={30} color={colors.white} />
              </View>
              <Text className="text-3xl font-bold tracking-tight text-slate-900">Minutely</Text>
              <Text className="mt-2 text-center text-base leading-6 text-slate-500">
                Turn any meeting recording or transcript into decisions and action items.
              </Text>
            </View>

            <View className="rounded-3xl border border-slate-200 bg-white p-6">
              <Text className="mb-5 text-xl font-semibold text-slate-900">{mode === 'in' ? 'Sign in' : 'Create your account'}</Text>
              <Field
                label="Email"
                value={email}
                onChangeText={setEmail}
                autoCapitalize="none"
                autoComplete="email"
                keyboardType="email-address"
                placeholder="you@example.com"
                className="mb-4"
              />
              <Field
                label="Password"
                value={password}
                onChangeText={setPassword}
                secureTextEntry
                autoComplete={mode === 'in' ? 'current-password' : 'new-password'}
                placeholder="At least 6 characters"
                onSubmitEditing={submit}
                className="mb-5"
              />
              {error && (
                <View className="mb-4">
                  <ErrorBanner message={error} />
                </View>
              )}
              {info && <Text className="mb-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-800">{info}</Text>}
              <Button title={mode === 'in' ? 'Sign in' : 'Create account'} onPress={submit} loading={busy} />
              <Pressable
                className="mt-4 items-center py-1"
                onPress={() => {
                  setMode(mode === 'in' ? 'up' : 'in');
                  setError(null);
                  setInfo(null);
                }}
              >
                <Text className="text-sm text-slate-500">
                  {mode === 'in' ? 'New to Minutely? ' : 'Already have an account? '}
                  <Text className="font-semibold text-brand-600">{mode === 'in' ? 'Create an account' : 'Sign in'}</Text>
                </Text>
              </Pressable>
            </View>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}
