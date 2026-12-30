import type { RuntimeMessage } from '../shared/types/messages';
import {
  getSessionState,
  handleBackgroundMessage,
  handleCommand,
  handleDownloadChanged,
  handleTabRemoved,
} from './session-controller';
import { updateBadge } from './badge-controller';

// Restore badge cleanly when the service worker wakes up
void getSessionState().then((state) => updateBadge(state));

chrome.runtime.onInstalled.addListener(() => {
  void getSessionState().then((state) => updateBadge(state));
});

chrome.runtime.onMessage.addListener((message: RuntimeMessage, sender, sendResponse) => {
  if (!message || message.target !== 'background') {
    return false;
  }

  handleBackgroundMessage(message, sender)
    .then((result) => sendResponse(result))
    .catch((err) => {
      sendResponse({ ok: false, error: err instanceof Error ? err.message : String(err) });
    });

  return true;
});

chrome.downloads.onChanged.addListener((delta) => {
  void handleDownloadChanged(delta);
});

chrome.tabs.onRemoved.addListener((tabId) => {
  void handleTabRemoved(tabId);
});

chrome.commands.onCommand.addListener((command) => {
  void handleCommand(command);
});
