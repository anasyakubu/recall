import type { Passage } from '@recall/shared';
import { useQuery } from '@tanstack/react-query';
import { api, isOffline } from '../lib/api';
import { db } from './db';

/** The text of a material. Once opened it is kept on this device, so its citations also open offline. */
export function usePassages(materialId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: ['passages', materialId], enabled: Boolean(materialId) && enabled, staleTime: 60_000,
    queryFn: async (): Promise<Passage[]> => {
      const local = () => db().passage.where('materialId').equals(materialId!).sortBy('index');
      try {
        const { passages } = await api<{ passages: Passage[] }>(`/materials/${materialId}/passages`);
        await db().passage.bulkPut(passages.map((p) => ({ ...p, materialId: materialId! })));
        return passages;
      } catch (e) { const kept = await local(); if (kept.length && isOffline(e)) return kept; throw e; }
    },
  });
}
/** Finds a quote even when spacing and punctuation differ slightly. Returns start and end, or null. */
export function findQuote(text: string, quote: string): [number, number] | null {
  const q = quote.trim(); if (!q) return null;
  const exact = text.indexOf(q); if (exact >= 0) return [exact, exact + q.length];
  const words = q.match(/[\p{L}\p{N}]+/gu); if (!words?.length) return null;
  const m = new RegExp(words.slice(0, 60).join('[^\\p{L}\\p{N}]+'), 'iu').exec(text);
  return m ? [m.index, m.index + m[0].length] : null;
}
