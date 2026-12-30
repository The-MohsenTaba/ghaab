export type SaveMode = 'downloads-subfolder' | 'save-as' | 'custom-folder';

export type CaptureSource = 'tab' | 'screen';

export type QualityPreset = 'standard' | 'compact' | 'high';

export type OutputFormat = 'mp4' | 'webm';

export type FrameRateOption = 30 | 60;

export type ThemeMode = 'system' | 'light' | 'dark';

export type LocaleCode = 'fa' | 'en';

export type CountdownSeconds = 0 | 3;

export interface ExtensionSettings {
  schemaVersion: number;
  defaultSource: CaptureSource;
  saveMode: SaveMode;
  subfolderPath: string;
  customFolderName: string;
  filenameTemplate: string;
  reviewBeforeSave: boolean;
  includeTabAudio: boolean;
  includeMic: boolean;
  startMuted: boolean;
  monitorTabAudio: boolean;
  quality: QualityPreset;
  outputFormat: OutputFormat;
  frameRate: FrameRateOption;
  countdownSeconds: CountdownSeconds;
  theme: ThemeMode;
  locale: LocaleCode;
}
