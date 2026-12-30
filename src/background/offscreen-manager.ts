const OFFSCREEN_DOCUMENT_PATH = 'offscreen.html';

let creatingPromise: Promise<void> | null = null;

export async function hasOffscreenDocument(): Promise<boolean> {
  if (typeof chrome.runtime.getContexts !== 'function') {
    return false;
  }
  const url = chrome.runtime.getURL(OFFSCREEN_DOCUMENT_PATH);
  const contexts = await chrome.runtime.getContexts({
    contextTypes: [chrome.runtime.ContextType.OFFSCREEN_DOCUMENT],
    documentUrls: [url],
  });
  return contexts.length > 0;
}

export async function ensureOffscreenDocument(): Promise<void> {
  if (await hasOffscreenDocument()) {
    return;
  }

  if (creatingPromise) {
    await creatingPromise;
    return;
  }

  creatingPromise = chrome.offscreen.createDocument({
    url: OFFSCREEN_DOCUMENT_PATH,
    reasons: [
      chrome.offscreen.Reason.USER_MEDIA,
      chrome.offscreen.Reason.AUDIO_PLAYBACK,
      chrome.offscreen.Reason.BLOBS,
    ],
    justification:
      'Capture and encode active tab video and audio via MediaRecorder, keep tab audio audible locally, and create Blob URLs for downloads.',
  });

  try {
    await creatingPromise;
  } finally {
    creatingPromise = null;
  }
}

export async function closeOffscreenDocument(): Promise<void> {
  if (!(await hasOffscreenDocument())) {
    return;
  }
  try {
    await chrome.offscreen.closeDocument();
  } catch {
    // ignore if Chrome already closed it
  }
}
