import type { RecordingSessionState } from '../shared/types/recording';
import { formatBadgeDuration } from '../shared/utils/format';

const COLOR_RECORDING = '#D93025';
const COLOR_MUTED = '#4B5563';
const COLOR_PAUSED = '#B45309';
const COLOR_COUNTDOWN = '#B45309';
const COLOR_SAVING = '#2563EB';

export async function updateBadge(state: RecordingSessionState): Promise<void> {
  try {
    switch (state.phase) {
      case 'idle':
        await chrome.action.setBadgeText({ text: '' });
        await chrome.action.setTitle({ title: 'قاب — ضبط صفحه مرورگر' });
        break;
      case 'countdown':
        await chrome.action.setBadgeBackgroundColor({ color: COLOR_COUNTDOWN });
        await chrome.action.setBadgeText({ text: String(state.countdownRemaining || 1) });
        await chrome.action.setTitle({ title: 'قاب — آماده شدن برای ضبط' });
        break;
      case 'recording': {
        const bg = state.isMuted ? COLOR_MUTED : COLOR_RECORDING;
        await chrome.action.setBadgeBackgroundColor({ color: bg });
        await chrome.action.setBadgeText({ text: formatBadgeDuration(state.elapsedMs) });
        await chrome.action.setTitle({
          title: state.isMuted ? 'قاب — در حال ضبط (بی‌صدا)' : 'قاب — در حال ضبط',
        });
        break;
      }
      case 'paused':
        await chrome.action.setBadgeBackgroundColor({ color: COLOR_PAUSED });
        await chrome.action.setBadgeText({ text: 'II' });
        await chrome.action.setTitle({ title: 'قاب — متوقف موقت' });
        break;
      case 'saving':
        await chrome.action.setBadgeBackgroundColor({ color: COLOR_SAVING });
        await chrome.action.setBadgeText({ text: '...' });
        await chrome.action.setTitle({ title: 'قاب — در حال ذخیره‌سازی' });
        break;
    }
  } catch {
    // Non-critical visual update
  }
}
