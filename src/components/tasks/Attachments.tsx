import { Ionicons } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as ImagePicker from 'expo-image-picker';
import { useEffect, useState } from 'react';
import { Alert, Image, Linking, Pressable, Text, View } from 'react-native';

import { Banner } from '@/components/ui';
import {
  formatBytes,
  isImageMime,
  signedUrl,
  useAttachments,
  useDeleteAttachment,
  useUploadAttachment,
  type Attachment,
  type PickedFile,
} from '@/features/tasks/attachments';
import { formatTimestamp } from '@/lib/dates';
import { useTheme } from '@/providers/ThemeProvider';
import { radius, spacing } from '@/theme/colors';

function Thumb({ a }: { a: Attachment }) {
  const { colors } = useTheme();
  const [url, setUrl] = useState<string | null>(null);
  const image = isImageMime(a.mime_type);
  useEffect(() => {
    if (!image) return;
    let active = true;
    signedUrl(a.storage_path)
      .then((u) => active && setUrl(u))
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, [image, a.storage_path]);
  if (image && url) return <Image source={{ uri: url }} style={{ width: 44, height: 44, borderRadius: radius.sm }} />;
  return (
    <View style={{ width: 44, height: 44, borderRadius: radius.sm, backgroundColor: colors.surfaceAlt, alignItems: 'center', justifyContent: 'center' }}>
      <Ionicons name={image ? 'image-outline' : 'document-text-outline'} size={22} color={colors.textMuted} />
    </View>
  );
}

export function Attachments({
  taskId,
  me,
  isAdmin,
  nameOf,
}: {
  taskId: string;
  me: string;
  isAdmin: boolean;
  nameOf: (id: string | null) => string;
}) {
  const { colors } = useTheme();
  const list = useAttachments(taskId);
  const upload = useUploadAttachment(taskId);
  const remove = useDeleteAttachment(taskId);
  const [error, setError] = useState<string | null>(null);

  const send = (file: PickedFile) => {
    setError(null);
    upload.mutate(file, { onError: (e) => setError(e.message) });
  };

  const pickImage = async () => {
    const res = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.8 });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    send({
      uri: a.uri,
      name: a.fileName ?? `photo-${Date.now()}.jpg`,
      size: a.fileSize,
      mimeType: a.mimeType ?? 'image/jpeg',
    });
  };

  const pickFile = async () => {
    const res = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true, multiple: false });
    if (res.canceled || !res.assets[0]) return;
    const a = res.assets[0];
    send({ uri: a.uri, name: a.name, size: a.size, mimeType: a.mimeType });
  };

  const open = async (a: Attachment) => {
    try {
      await Linking.openURL(await signedUrl(a.storage_path));
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const confirmDelete = (a: Attachment) =>
    Alert.alert('Delete file?', `"${a.file_name}" will be removed for everyone.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => remove.mutate(a, { onError: (e) => setError(e.message) }) },
    ]);

  const items = list.data ?? [];
  return (
    <View>
      <Text style={{ color: colors.text, fontSize: 18, fontWeight: '700', marginTop: 24, marginBottom: 8 }}>
        Attachments{items.length ? `  ${items.length}` : ''}
      </Text>
      {error ? <Banner kind="error">{error}</Banner> : null}
      {list.isError ? <Text style={{ color: colors.textMuted, marginBottom: 8 }}>Could not load attachments.</Text> : null}
      {items.map((a) => {
        const canDelete = isAdmin || a.uploaded_by === me;
        return (
          <View
            key={a.id}
            style={{
              flexDirection: 'row',
              alignItems: 'center',
              gap: spacing.md,
              backgroundColor: colors.surface,
              borderColor: colors.border,
              borderWidth: 1,
              borderRadius: radius.lg,
              padding: spacing.sm + 2,
              marginBottom: spacing.sm,
            }}
          >
            <Pressable onPress={() => void open(a)} accessibilityRole="button" accessibilityLabel={`Open ${a.file_name}`} style={{ flexDirection: 'row', alignItems: 'center', gap: spacing.md, flex: 1 }}>
              <Thumb a={a} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={{ color: colors.text, fontWeight: '600', fontSize: 15 }}>{a.file_name}</Text>
                <Text numberOfLines={1} style={{ color: colors.textMuted, fontSize: 12, marginTop: 2 }}>
                  {formatBytes(a.size_bytes)} · {nameOf(a.uploaded_by) || 'Someone'} · {formatTimestamp(a.created_at)}
                </Text>
              </View>
            </Pressable>
            {canDelete ? (
              <Pressable onPress={() => confirmDelete(a)} hitSlop={10} accessibilityRole="button" accessibilityLabel={`Delete ${a.file_name}`}>
                <Ionicons name="trash-outline" size={20} color={colors.textMuted} />
              </Pressable>
            ) : null}
          </View>
        );
      })}
      {items.length === 0 && !list.isLoading ? <Text style={{ color: colors.textMuted, marginBottom: 8 }}>No files yet.</Text> : null}
      <View style={{ flexDirection: 'row', gap: spacing.sm }}>
        <AddButton icon="image-outline" label="Add photo" onPress={() => void pickImage()} disabled={upload.isPending} />
        <AddButton icon="document-attach-outline" label="Add file" onPress={() => void pickFile()} disabled={upload.isPending} />
      </View>
      {upload.isPending ? <Text style={{ color: colors.textMuted, marginTop: 8 }}>Uploading…</Text> : null}
      <Text style={{ color: colors.textMuted, fontSize: 12, marginTop: 6 }}>Up to 10 MB each: images, PDF, Word, Excel, PowerPoint, text.</Text>
    </View>
  );
}

function AddButton({ icon, label, onPress, disabled }: { icon: keyof typeof Ionicons.glyphMap; label: string; onPress: () => void; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      style={{
        flex: 1,
        flexDirection: 'row',
        alignItems: 'center',
        justifyContent: 'center',
        gap: 8,
        minHeight: 48,
        borderRadius: radius.md,
        borderWidth: 1,
        borderColor: colors.border,
        backgroundColor: colors.surface,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Ionicons name={icon} size={20} color={colors.link} />
      <Text style={{ color: colors.link, fontWeight: '700', fontSize: 15 }}>{label}</Text>
    </Pressable>
  );
}
