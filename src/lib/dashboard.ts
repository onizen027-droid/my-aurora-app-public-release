import { storageMode } from './appData';

export type NoticeState = { tone: 'info' | 'error'; text: string } | null;

export function getDefaultStorageNotice(localText: string): NoticeState {
  return storageMode === 'local'
    ? {
        tone: 'info',
        text: localText,
      }
    : null;
}

export function getErrorMessage(error: unknown, fallbackMessage: string) {
  if (error instanceof Error && error.message) {
    return `${fallbackMessage} ${error.message}`;
  }

  return fallbackMessage;
}
