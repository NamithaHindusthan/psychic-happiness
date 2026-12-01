import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';

import { dataErrorMessage } from '@/lib/errors';
import { supabase } from '@/lib/supabase';

export type AppNotification = {
  id: string;
  user_id: string;
  task_id: string | null;
  kind: string;
  title: string;
  body: string;
  created_at: string;
  read_at: string | null;
};

const KEY = ['notifications'] as const;

export function useNotifications(enabled = true) {
  return useQuery({
    queryKey: KEY,
    enabled,
    queryFn: async () => {
      const { data, error } = await supabase
        .from('notifications')
        .select('id,user_id,task_id,kind,title,body,created_at,read_at')
        .order('created_at', { ascending: false })
        .limit(100);
      if (error) throw new Error(dataErrorMessage(error));
      return (data ?? []) as AppNotification[];
    },
  });
}

export const unreadCount = (list: AppNotification[] | undefined) => (list ?? []).filter((n) => !n.read_at).length;

export function useMarkRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[] | 'all') => {
      let query = supabase.from('notifications').update({ read_at: new Date().toISOString() }).is('read_at', null);
      if (ids !== 'all') query = query.in('id', ids);
      const { error } = await query;
      if (error) throw new Error(dataErrorMessage(error));
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: KEY }),
  });
}
