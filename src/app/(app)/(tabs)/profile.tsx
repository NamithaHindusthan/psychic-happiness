import Constants from 'expo-constants';
import { useState } from 'react';
import { Text, View } from 'react-native';

import { Banner, Body, Button, Card, Pill, Screen, Segmented, TextField, Title } from '@/components/ui';
import { changePassword } from '@/features/auth/api';
import { useUpdateMyName } from '@/features/people/api';
import { validateConfirmPassword, validateFullName, validatePassword } from '@/lib/validation';
import { useAuth } from '@/providers/AuthProvider';
import { useTheme } from '@/providers/ThemeProvider';

export default function ProfileScreen() {
  const { profile, setProfile, signOut, isAdmin } = useAuth();
  const { colors, mode, setMode } = useTheme();
  const update = useUpdateMyName();
  const [name, setName] = useState(profile?.full_name ?? '');
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const [signingOut, setSigningOut] = useState(false);
  const [pw, setPw] = useState({ current: '', next: '', confirm: '' });
  const [pwErrors, setPwErrors] = useState<Record<string, string | null>>({});
  const [pwMessage, setPwMessage] = useState<{ kind: 'error' | 'success'; text: string } | null>(null);
  const [pwLoading, setPwLoading] = useState(false);

  if (!profile) return null;

  const onSave = () => {
    setSaved(false);
    const problem = validateFullName(name);
    setError(problem);
    if (problem) return;
    update.mutate(
      { id: profile.id, fullName: name },
      {
        onSuccess: (next) => {
          setProfile(next);
          setSaved(true);
        },
        onError: (e) => setError(e.message),
      },
    );
  };

  const onChangePassword = async () => {
    setPwMessage(null);
    const errs = {
      current: pw.current ? null : 'Enter your current password.',
      next: validatePassword(pw.next),
      confirm: validateConfirmPassword(pw.next, pw.confirm),
    };
    setPwErrors(errs);
    if (errs.current || errs.next || errs.confirm) return;
    setPwLoading(true);
    const result = await changePassword(profile.email, pw.current, pw.next);
    setPwLoading(false);
    if (!result.ok) {
      setPwMessage({ kind: 'error', text: result.message });
      return;
    }
    setPw({ current: '', next: '', confirm: '' });
    setPwMessage({ kind: 'success', text: 'Password changed.' });
  };

  return (
    <Screen>
      <Title>Profile</Title>
      <Body>Signed in as {profile.email}</Body>

      <Card>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16 }}>Role</Text>
          <Pill label={isAdmin ? 'Admin' : 'Member'} tone="accent" />
        </View>
      </Card>

      <Card>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16, marginBottom: 10 }}>Appearance</Text>
        <Segmented
          value={mode}
          onChange={setMode}
          options={[
            { value: 'light', label: 'Light' },
            { value: 'dark', label: 'Dark' },
            { value: 'system', label: 'System' },
          ]}
        />
        <Text style={{ color: colors.textMuted, fontSize: 13, marginTop: 8 }}>
          {mode === 'system' ? 'Follows your phone setting.' : `Always ${mode}.`}
        </Text>
      </Card>

      {saved ? <Banner kind="success">Name saved.</Banner> : null}
      <TextField
        label="Full name"
        value={name}
        onChangeText={(v) => {
          setName(v);
          setSaved(false);
        }}
        error={error}
        autoCapitalize="words"
        autoComplete="name"
      />
      <Button
        title="Save name"
        onPress={onSave}
        loading={update.isPending}
        disabled={name.trim() === profile.full_name}
      />

      <Card>
        <Text style={{ color: colors.text, fontWeight: '700', fontSize: 16, marginBottom: 10 }}>Change password</Text>
        {pwMessage ? <Banner kind={pwMessage.kind}>{pwMessage.text}</Banner> : null}
        <TextField label="Current password" value={pw.current} onChangeText={(v) => setPw((p) => ({ ...p, current: v }))} error={pwErrors.current} secure autoCapitalize="none" autoComplete="current-password" />
        <TextField label="New password" value={pw.next} onChangeText={(v) => setPw((p) => ({ ...p, next: v }))} error={pwErrors.next} secure autoCapitalize="none" autoComplete="new-password" />
        <TextField label="Confirm new password" value={pw.confirm} onChangeText={(v) => setPw((p) => ({ ...p, confirm: v }))} error={pwErrors.confirm} secure autoCapitalize="none" autoComplete="new-password" />
        <Button title="Change password" onPress={() => void onChangePassword()} loading={pwLoading} />
        <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 8 }}>
          Signed up with Google and have no password? Use Forgot password on the sign-in screen to create one.
        </Text>
      </Card>

      <View style={{ height: 24 }} />
      <Button
        title="Sign out"
        variant="secondary"
        loading={signingOut}
        onPress={() => {
          setSigningOut(true);
          void signOut();
        }}
      />
      <Text style={{ color: colors.textMuted, textAlign: 'center', marginTop: 20, fontSize: 12 }}>
        TaskNest {Constants.expoConfig?.version ?? ''}
      </Text>
    </Screen>
  );
}
