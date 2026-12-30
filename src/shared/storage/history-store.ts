import { MAX_RECENT_RECORDINGS, STORAGE_KEYS } from '../constants/defaults';
import type { RecentRecording } from '../types/recording';

export async function getRecentRecordings(): Promise<RecentRecording[]> {
  const result = await chrome.storage.local.get(STORAGE_KEYS.history);
  const raw = result[STORAGE_KEYS.history];
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (item): item is RecentRecording =>
      Boolean(item) &&
      typeof item === 'object' &&
      typeof item.id === 'string' &&
      typeof item.filename === 'string',
  );
}

export async function addRecentRecording(entry: RecentRecording): Promise<RecentRecording[]> {
  const current = await getRecentRecordings();
  const deduped = current.filter((item) => item.id !== entry.id);
  const next = [entry, ...deduped].slice(0, MAX_RECENT_RECORDINGS);
  await chrome.storage.local.set({ [STORAGE_KEYS.history]: next });
  return next;
}

export async function clearRecentRecordings(): Promise<void> {
  await chrome.storage.local.set({ [STORAGE_KEYS.history]: [] });
}
