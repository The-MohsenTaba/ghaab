import { getDirectoryHandle, savePendingRecording } from '../shared/storage/idb-store';
import type { PendingReason } from '../shared/types/recording';
import type { ExtensionSettings } from '../shared/types/settings';
import {
  buildRelativeDownloadPath,
  extensionFromMimeType,
  sanitizeFilename,
} from '../shared/utils/filename';
import { remuxForSeekability } from './remux-service';

interface DirectoryHandleWithPermission extends FileSystemDirectoryHandle {
  queryPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
  requestPermission?(descriptor?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>;
}

export type SaveOutcome =
  | {
      outcome: 'download-blob';
      blobUrl: string;
      relativePath: string;
      filename: string;
      saveAs: boolean;
      sizeBytes: number;
    }
  | {
      outcome: 'saved-direct';
      filename: string;
      savedPath: string;
      sizeBytes: number;
    }
  | {
      outcome: 'needs-review';
      pendingId: string;
      reason: PendingReason;
      filename: string;
      sizeBytes: number;
    };

export interface FinalizeSaveInput {
  blob: Blob;
  mimeType: string;
  durationMs: number;
  filename: string;
  settings: ExtensionSettings;
}

function generateId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `rec-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

async function resolveUniqueFilename(
  dirHandle: FileSystemDirectoryHandle,
  desiredFilename: string,
): Promise<string> {
  const lastDot = desiredFilename.lastIndexOf('.');
  const base = lastDot > 0 ? desiredFilename.slice(0, lastDot) : desiredFilename;
  const ext = lastDot > 0 ? desiredFilename.slice(lastDot) : '';

  let candidate = desiredFilename;
  for (let i = 2; i <= 99; i++) {
    try {
      await dirHandle.getFileHandle(candidate, { create: false });
      candidate = `${base}-${i}${ext}`;
    } catch {
      return candidate;
    }
  }
  return `${base}-${Date.now()}${ext}`;
}

export async function writeBlobToDirectory(
  dirHandle: FileSystemDirectoryHandle,
  desiredFilename: string,
  blob: Blob,
): Promise<{ filename: string; savedPath: string }> {
  const uniqueName = await resolveUniqueFilename(dirHandle, desiredFilename);
  const fileHandle = await dirHandle.getFileHandle(uniqueName, { create: true });
  const writable = await fileHandle.createWritable();
  await writable.write(blob);
  await writable.close();

  return {
    filename: uniqueName,
    savedPath: `${dirHandle.name}/${uniqueName}`,
  };
}

export async function ensureDirectoryPermission(
  handle: FileSystemDirectoryHandle,
  interactive: boolean,
): Promise<boolean> {
  const permHandle = handle as DirectoryHandleWithPermission;
  if (typeof permHandle.queryPermission === 'function') {
    const state = await permHandle.queryPermission({ mode: 'readwrite' });
    if (state === 'granted') return true;
    if (!interactive) return false;
  }
  if (interactive && typeof permHandle.requestPermission === 'function') {
    const nextState = await permHandle.requestPermission({ mode: 'readwrite' });
    return nextState === 'granted';
  }
  return !permHandle.queryPermission;
}

export async function finalizeAndSaveRecording(input: FinalizeSaveInput): Promise<SaveOutcome> {
  const prepared = await remuxForSeekability(
    input.blob,
    input.mimeType,
    input.settings.outputFormat,
  );
  const ext = extensionFromMimeType(prepared.mimeType);
  const cleanFilename = sanitizeFilename(input.filename, 'ghab-recording', ext);
  const finalBlob = prepared.blob;
  const finalMimeType = prepared.mimeType;

  if (input.settings.reviewBeforeSave) {
    const pendingId = generateId();
    await savePendingRecording({
      id: pendingId,
      blob: finalBlob,
      filename: cleanFilename,
      mimeType: finalMimeType,
      durationMs: input.durationMs,
      sizeBytes: finalBlob.size,
      createdAt: Date.now(),
      reason: 'review',
    });
    return {
      outcome: 'needs-review',
      pendingId,
      reason: 'review',
      filename: cleanFilename,
      sizeBytes: finalBlob.size,
    };
  }

  if (input.settings.saveMode === 'custom-folder') {
    try {
      const handle = await getDirectoryHandle();
      if (handle && (await ensureDirectoryPermission(handle, false))) {
        const saved = await writeBlobToDirectory(handle, cleanFilename, finalBlob);
        return {
          outcome: 'saved-direct',
          filename: saved.filename,
          savedPath: saved.savedPath,
          sizeBytes: finalBlob.size,
        };
      }
    } catch {
      // Fall through cleanly to review page so user never loses a recording
    }

    const pendingId = generateId();
    await savePendingRecording({
      id: pendingId,
      blob: finalBlob,
      filename: cleanFilename,
      mimeType: finalMimeType,
      durationMs: input.durationMs,
      sizeBytes: finalBlob.size,
      createdAt: Date.now(),
      reason: 'folder-permission',
    });
    return {
      outcome: 'needs-review',
      pendingId,
      reason: 'folder-permission',
      filename: cleanFilename,
      sizeBytes: finalBlob.size,
    };
  }

  const blobUrl = URL.createObjectURL(finalBlob);
  const isSaveAs = input.settings.saveMode === 'save-as';
  const relativePath = isSaveAs
    ? cleanFilename
    : buildRelativeDownloadPath(input.settings.subfolderPath, cleanFilename);

  return {
    outcome: 'download-blob',
    blobUrl,
    relativePath,
    filename: cleanFilename,
    saveAs: isSaveAs,
    sizeBytes: finalBlob.size,
  };
}

export function stopStreamTracks(stream: MediaStream | null): void {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try {
      track.stop();
    } catch {
      // ignore
    }
  }
}
