import type { GameEvent } from "./types";

export class GameAudio {
  private context: AudioContext | null = null;
  private enabled = true;
  private volume = 0.55;

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, Math.min(1, volume));
  }

  unlock(): void {
    if (!this.enabled) return;
    this.context ??= new AudioContext();
    if (this.context.state === "suspended") void this.context.resume();
  }

  ui(tone = 520): void {
    this.tone(tone, 0.045, "sine", 0.12);
  }

  consume(events: GameEvent[]): void {
    for (const event of events) {
      if (event.type === "hit") {
        this.tone(145 + Math.min(event.power, 12) * 8, 0.06 + Math.min(event.power, 10) * 0.006, "sawtooth", 0.16);
        this.noise(Math.min(0.13, 0.035 + event.power * 0.006), 0.1);
      } else if (event.type === "parry") {
        this.chord([660, 990, 1320], 0.13, "triangle", 0.13);
      } else if (event.type === "ko") {
        this.chord([110, 82, 55], 0.38, "sawtooth", 0.18);
      } else if (event.type === "powerup") {
        this.chord([440, 660, 880], 0.18, "sine", 0.1);
      } else if (event.type === "countdown") {
        this.tone(330 + event.value * 45, 0.08, "square", 0.1);
      } else if (event.type === "go") {
        this.chord([440, 660, 880], 0.2, "square", 0.12);
      } else if (event.type === "finish") {
        this.chord([262, 330, 392, 524], 0.6, "triangle", 0.1);
      }
    }
  }

  private chord(frequencies: number[], duration: number, wave: OscillatorType, gain: number): void {
    frequencies.forEach((frequency, index) => window.setTimeout(() => this.tone(frequency, duration, wave, gain), index * 35));
  }

  private tone(frequency: number, duration: number, wave: OscillatorType, gainValue: number): void {
    if (!this.enabled || this.volume <= 0) return;
    this.unlock();
    const context = this.context;
    if (!context) return;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = wave;
    oscillator.frequency.setValueAtTime(frequency, context.currentTime);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(40, frequency * 0.78), context.currentTime + duration);
    gain.gain.setValueAtTime(gainValue * this.volume, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
    oscillator.connect(gain).connect(context.destination);
    oscillator.start();
    oscillator.stop(context.currentTime + duration);
  }

  private noise(duration: number, gainValue: number): void {
    if (!this.enabled || this.volume <= 0) return;
    this.unlock();
    const context = this.context;
    if (!context) return;
    const length = Math.max(1, Math.floor(context.sampleRate * duration));
    const buffer = context.createBuffer(1, length, context.sampleRate);
    const data = buffer.getChannelData(0);
    for (let index = 0; index < length; index += 1) data[index] = Math.random() * 2 - 1;
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = buffer;
    gain.gain.setValueAtTime(gainValue * this.volume, context.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, context.currentTime + duration);
    source.connect(gain).connect(context.destination);
    source.start();
  }
}
