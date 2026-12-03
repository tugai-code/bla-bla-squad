export interface VadOptions {
  sensitivity: number;
  attackMs?: number;
  releaseMs?: number;
}

export class VoiceActivityDetector {
  private noiseFloor = 0.004;
  private speaking = false;
  private candidateSince: number | null = null;
  private quietSince: number | null = null;
  private readonly attackMs: number;
  private releaseMs: number;
  private sensitivity: number;

  constructor(options: VadOptions) {
    this.sensitivity = options.sensitivity;
    this.attackMs = options.attackMs ?? 120;
    this.releaseMs = options.releaseMs ?? 450;
  }

  setSensitivity(sensitivity: number) {
    this.sensitivity = Math.min(1, Math.max(0, sensitivity));
  }

  setReleaseMs(releaseMs: number) {
    this.releaseMs = Math.min(5000, Math.max(0, releaseMs));
    this.quietSince = null;
  }

  update(level: number, timestamp: number): boolean {
    const safeLevel = Math.max(0, level);
    const threshold = Math.max(
      this.noiseFloor * (3.5 - this.sensitivity * 1.5),
      0.003 + (1 - this.sensitivity) * 0.02,
    );

    if (!this.speaking) {
      this.noiseFloor = this.noiseFloor * 0.985 + Math.min(safeLevel, threshold) * 0.015;
      if (safeLevel >= threshold) {
        this.candidateSince ??= timestamp;
        if (timestamp - this.candidateSince >= this.attackMs) {
          this.speaking = true;
          this.quietSince = null;
        }
      } else {
        this.candidateSince = null;
      }
    } else if (safeLevel < threshold * 0.62) {
      this.quietSince ??= timestamp;
      if (timestamp - this.quietSince >= this.releaseMs) {
        this.speaking = false;
        this.candidateSince = null;
      }
    } else {
      this.quietSince = null;
    }

    return this.speaking;
  }

  reset() {
    this.speaking = false;
    this.candidateSince = null;
    this.quietSince = null;
  }
}
