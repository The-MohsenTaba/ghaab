export function escapeHtml(input: string): string {
  return input
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export async function queryMicrophonePermissionState(): Promise<'granted' | 'denied' | 'prompt'> {
  try {
    if (!navigator.permissions?.query) return 'prompt';
    const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
    return status.state;
  } catch {
    return 'prompt';
  }
}

export function openExtensionPage(path: string): void {
  const url = chrome.runtime.getURL(path);
  void chrome.tabs.create({ url, active: true });
}
