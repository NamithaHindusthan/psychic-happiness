import Constants from 'expo-constants';
import { useQuery } from '@tanstack/react-query';

import { LATEST_RELEASE_API, RELEASES_URL } from '@/lib/config';

/** "build-12" -> 12 (null for anything else). */
export function parseBuildNumber(tag: string | null | undefined): number | null {
  const m = /^build-(\d+)$/.exec(tag ?? '');
  return m ? Number(m[1]) : null;
}

export function currentBuild(): number | null {
  const v = Constants.expoConfig?.android?.versionCode;
  return typeof v === 'number' && v > 0 ? v : null;
}

export type UpdateInfo = { build: number; url: string } | null;

/** Is a newer build published than the one running? Fails quietly (private repo, offline, rate limit). */
export function newerBuild(latestTag: string | null | undefined, current: number | null, url?: string): UpdateInfo {
  const latest = parseBuildNumber(latestTag);
  if (latest === null || current === null || latest <= current) return null;
  return { build: latest, url: url || RELEASES_URL };
}

export function useUpdateCheck() {
  return useQuery({
    queryKey: ['update-check'] as const,
    staleTime: 6 * 60 * 60 * 1000,
    retry: false,
    queryFn: async (): Promise<UpdateInfo> => {
      try {
        const res = await fetch(LATEST_RELEASE_API, { headers: { Accept: 'application/vnd.github+json' } });
        if (!res.ok) return null;
        const json = (await res.json()) as { tag_name?: string; html_url?: string };
        return newerBuild(json.tag_name, currentBuild(), json.html_url);
      } catch {
        return null;
      }
    },
  });
}
