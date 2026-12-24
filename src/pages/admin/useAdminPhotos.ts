import { useEffect, useMemo, useState } from 'react';
import { auctionBackend } from '../../services/backend';
import { chunkItems } from '../../utils/batching';

export function useAdminPhotos<T extends { id: string; photoUrl?: string | null }>(
  kind: 'players' | 'registrations',
  rows: T[],
  visible: T[] = rows
): T[] {
  const [photos, setPhotos] = useState(new Map<string, string>());

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // Stop requesting off-screen batches when the admin switches tabs or filters.
      for (const batch of chunkItems(visible, 25)) {
        const ids = batch.map((row) => row.id);
        const urls = await auctionBackend.fetchAdminPhotos(kind, ids);
        if (cancelled) return;
        setPhotos((prev) => {
          if (ids.every((id) => prev.get(id) === urls.get(id))) return prev;
          const next = new Map(prev);
          for (const id of ids) {
            const url = urls.get(id);
            if (url) next.set(id, url);
            else next.delete(id);
          }
          return next;
        });
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [kind, visible]);

  return useMemo(() => rows.map((row) => {
    const photoUrl = photos.get(row.id);
    return photoUrl ? { ...row, photoUrl } : row;
  }), [rows, photos]);
}
