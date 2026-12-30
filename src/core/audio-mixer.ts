export interface AudioMixerOptions {
  displayStream: MediaStream | null;
  micStream: MediaStream | null;
  monitorDisplayAudio: boolean;
  initialMuted: boolean;
}

/**
 * Mixes tab/system audio and optional microphone audio into a single recordable
 * track with click-free gain-based muting. When monitorDisplayAudio is enabled
 * (used for tabCapture), display audio is routed back to the user's speakers so
 * the tab never goes silent while recording.
 */
export class AudioMixer {
  private readonly context: AudioContext;
  private readonly destination: MediaStreamAudioDestinationNode;
  private readonly masterGain: GainNode;
  private readonly sources: MediaStreamAudioSourceNode[] = [];
  private readonly gains: GainNode[] = [];
  private muted: boolean;
  private readonly _hasAudio: boolean;

  constructor(options: AudioMixerOptions) {
    this.context = new AudioContext();
    this.destination = this.context.createMediaStreamDestination();
    this.masterGain = this.context.createGain();
    this.muted = options.initialMuted;
    this.masterGain.gain.value = options.initialMuted ? 0 : 1;
    this.masterGain.connect(this.destination);

    let audioCount = 0;

    if (options.displayStream && options.displayStream.getAudioTracks().length > 0) {
      const displayAudioOnly = new MediaStream(options.displayStream.getAudioTracks());
      const displaySource = this.context.createMediaStreamSource(displayAudioOnly);
      const displayGain = this.context.createGain();
      displayGain.gain.value = 1;

      displaySource.connect(displayGain);
      displayGain.connect(this.masterGain);

      if (options.monitorDisplayAudio) {
        // Keep local playback audible independently of recording mute state
        displaySource.connect(this.context.destination);
      }

      this.sources.push(displaySource);
      this.gains.push(displayGain);
      audioCount += 1;
    }

    if (options.micStream && options.micStream.getAudioTracks().length > 0) {
      const micSource = this.context.createMediaStreamSource(options.micStream);
      const micGain = this.context.createGain();
      micGain.gain.value = 1;

      micSource.connect(micGain);
      micGain.connect(this.masterGain);

      this.sources.push(micSource);
      this.gains.push(micGain);
      audioCount += 1;
    }

    this._hasAudio = audioCount > 0;
  }

  get hasAudio(): boolean {
    return this._hasAudio;
  }

  get isMuted(): boolean {
    return this.muted;
  }

  async ensureRunning(): Promise<void> {
    if (this.context.state === 'suspended') {
      await this.context.resume().catch(() => {});
    }
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    const target = muted ? 0 : 1;
    const now = this.context.currentTime;
    try {
      this.masterGain.gain.cancelScheduledValues(now);
      this.masterGain.gain.setTargetAtTime(target, now, 0.015);
    } catch {
      this.masterGain.gain.value = target;
    }
  }

  getOutputTrack(): MediaStreamTrack | null {
    if (!this._hasAudio) return null;
    return this.destination.stream.getAudioTracks()[0] ?? null;
  }

  async dispose(): Promise<void> {
    for (const source of this.sources) {
      try {
        source.disconnect();
      } catch {
        // ignore already disconnected nodes
      }
    }
    for (const gain of this.gains) {
      try {
        gain.disconnect();
      } catch {
        // ignore already disconnected nodes
      }
    }
    try {
      this.masterGain.disconnect();
    } catch {
      // ignore
    }
    try {
      await this.context.close();
    } catch {
      // ignore close errors
    }
  }
}
