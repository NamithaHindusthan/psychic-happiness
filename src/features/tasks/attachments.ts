import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { dataErrorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const BUCKET = 'attachments';

/** Same list as the storage bucket; the database is the real gatekeeper. */
export const ALLOWED_MIME = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
  'image/heic',
  'image/heif',
  'application/pdf',
  'text/plain',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
];

export type Attachment = {
  id: string;
  task_id: string;
  uploaded_by: string | null;
  file_name: string;
  mime_type: string;
  size_bytes: number;
  storage_path: string;
  created_at: string;
};

export type PickedFile = { uri: string; name: string; size: number | null | undefined; mimeType: string | null | undefined };

export const isImageMime = (mime: string) => mime.startsWith('image/');

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** A safe file name: no folders, no odd characters, never empty, at most 120 characters. */
export function cleanFileName(name: string): string {
  const base = name.split(/[\\/]/).pop() ?? '';
  const cleaned = base.replace(/[^\w.\- ]+/g, '_').replace(/\s+/g, ' ').trim().slice(-120);
  return cleaned || 'file';
}

export function storagePathFor(taskId: string, name: string, unique: string): string {
  return `${taskId}/${unique}-${cleanFileName(name).replace(/ /g, '_')}`;
}

/** Returns a message for a file that must not be uploaded, or null when it is fine. */
export function validateAttachment(file: Pick<PickedFile, 'size' | 'mimeType' | 'name'>): string | null {
  if (!file.size || file.size <= 0) return 'That file looks empty.';
  if (file.size > MAX_ATTACHMENT_BYTES) return `That file is ${formatBytes(file.size)}. The limit is 10 MB.`;
  const mime = (file.mimeType ?? '').toLowerCase();
  if (!ALLOWED_MIME.includes(mime)) return 'Only images, PDFs, text, Word, Excel and PowerPoint files can be attached.';
  return null;
}

const key = (taskId: string) => ['attachments', taskId] as const;

export function useAttachments(taskId: string) {
  return useQuery({
    queryKey: key(taskId),
    queryFn: async () => {
      const { data, error } = await supabase
        .from('attachments')
        .select('*')
        .eq('task_id', taskId)
        .order('created_at', { ascending: true });
      if (error) throw new Error(dataErrorMessage(error));
      return (data ?? []) as Attachment[];
    },
  });
}

export function useUploadAttachment(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (file: PickedFile) => {
      const problem = validateAttachment(file);
      if (problem) throw new Error(problem);
      const { File } = await import('expo-file-system');
      const bytes = await new File(file.uri).arrayBuffer();
      if (bytes.byteLength > MAX_ATTACHMENT_BYTES) throw new Error('That file is over the 10 MB limit.');
      const path = storagePathFor(taskId, file.name, Math.random().toString(36).slice(2, 10) + Date.now().toString(36));
      const mime = (file.mimeType ?? '').toLowerCase();
      const up = await supabase.storage.from(BUCKET).upload(path, bytes, { contentType: mime, upsert: false });
      if (up.error) throw new Error(dataErrorMessage({ message: up.error.message }));
      const { error } = await supabase.from('attachments').insert({
        task_id: taskId,
        file_name: cleanFileName(file.name),
        mime_type: mime,
        size_bytes: bytes.byteLength,
        storage_path: path,
      });
      if (error) {
        await supabase.storage.from(BUCKET).remove([path]); // do not leave an orphan file behind
        throw new Error(dataErrorMessage(error));
      }
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key(taskId) });
      void qc.invalidateQueries({ queryKey: ['task', taskId] });
      void qc.invalidateQueries({ queryKey: ['tasks'] });
    },
  });
}

export function useDeleteAttachment(taskId: string) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (a: Attachment) => {
      // Delete the row first (it carries the permission check), then the file.
      const { data, error } = await supabase.from('attachments').delete().eq('id', a.id).select('id');
      if (error) throw new Error(dataErrorMessage(error));
      if (!data || data.length === 0) throw new Error('Only the person who added this file, or an admin, can delete it.');
      await supabase.storage.from(BUCKET).remove([a.storage_path]);
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: key(taskId) });
      void qc.invalidateQueries({ queryKey: ['task', taskId] });
    },
  });
}

/** A link that works for one hour, for viewing or downloading. */
export async function signedUrl(path: string): Promise<string> {
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrl(path, 3600);
  if (error || !data?.signedUrl) throw new Error('Could not open that file. Check your connection.');
  return data.signedUrl;
}
