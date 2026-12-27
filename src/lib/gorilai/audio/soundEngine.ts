/**
 * Browser-safe Web Audio API synthesizer for Gorilai.
 * Generates realistic ocean wave surf for page transitions and tropical
 * celebration music/chimes for dance & click interactions without external files.
 */

let sharedCtx: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedCtx || sharedCtx.state === "closed") {
    sharedCtx = new AudioCtx();
  }
  if (sharedCtx.state === "suspended") {
    void sharedCtx.resume().catch(() => {});
  }
  return sharedCtx;
}

/**
 * Synthesizes a realistic rolling ocean wave surf + sea-foam splash (~1.25s).
 */
export function playOceanWaveSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const duration = 1.28;
    const sampleRate = ctx.sampleRate;
    const length = Math.floor(sampleRate * duration);

    // Warm pink/brown-tinted noise buffer for deep ocean body + surf hiss
    const buffer = ctx.createBuffer(1, length, sampleRate);
    const data = buffer.getChannelData(0);
    let lastOut = 0;
    for (let i = 0; i < length; i += 1) {
      const white = Math.random() * 2 - 1;
      lastOut = (lastOut + 0.045 * white) / 1.045;
      data[i] = lastOut * 2.8 + white * 0.18;
    }

    const source = ctx.createBufferSource();
    source.buffer = buffer;

    // Sweeping lowpass filter simulates wave rolling in, cresting, then receding
    const surfFilter = ctx.createBiquadFilter();
    surfFilter.type = "lowpass";
    surfFilter.Q.setValueAtTime(1.4, now);
    surfFilter.frequency.setValueAtTime(160, now);
    surfFilter.frequency.exponentialRampToValueAtTime(1150, now + 0.42);
    surfFilter.frequency.exponentialRampToValueAtTime(220, now + duration);

    const surfGain = ctx.createGain();
    surfGain.gain.setValueAtTime(0.001, now);
    surfGain.gain.linearRampToValueAtTime(0.28, now + 0.34);
    surfGain.gain.linearRampToValueAtTime(0.22, now + 0.56);
    surfGain.gain.exponentialRampToValueAtTime(0.001, now + duration);

    source.connect(surfFilter);
    surfFilter.connect(surfGain);
    surfGain.connect(ctx.destination);

    // Secondary airy sea-foam crest hiss around the midpoint splash
    const foamBuffer = ctx.createBuffer(1, length, sampleRate);
    const foamData = foamBuffer.getChannelData(0);
    for (let i = 0; i < length; i += 1) {
      foamData[i] = Math.random() * 2 - 1;
    }
    const foamSource = ctx.createBufferSource();
    foamSource.buffer = foamBuffer;

    const foamFilter = ctx.createBiquadFilter();
    foamFilter.type = "bandpass";
    foamFilter.frequency.setValueAtTime(2200, now);
    foamFilter.Q.setValueAtTime(0.9, now);

    const foamGain = ctx.createGain();
    foamGain.gain.setValueAtTime(0.0001, now);
    foamGain.gain.linearRampToValueAtTime(0.08, now + 0.44);
    foamGain.gain.exponentialRampToValueAtTime(0.0001, now + 1.05);

    foamSource.connect(foamFilter);
    foamFilter.connect(foamGain);
    foamGain.connect(ctx.destination);

    source.start(now);
    source.stop(now + duration);
    foamSource.start(now);
    foamSource.stop(now + duration);
  } catch {
    // Audio playback can be restricted prior to user interaction; fail silently.
  }
}

/**
 * Synthesizes an upbeat tropical marimba/steel-drum celebration groove (~2.2s)
 * when clicking the dance button or clicking the Gorilla.
 */
export function playDanceCelebrationSound(): void {
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;

    // Bouncy tropical island melody (Hz): C5, E5, G5, A5, C6, G5, A5, C6, E6
    const melody: Array<{ time: number; freq: number; dur: number; vol: number }> = [
      { time: 0.0, freq: 523.25, dur: 0.2, vol: 0.16 },
      { time: 0.14, freq: 659.25, dur: 0.2, vol: 0.15 },
      { time: 0.28, freq: 783.99, dur: 0.22, vol: 0.17 },
      { time: 0.44, freq: 880.0, dur: 0.22, vol: 0.15 },
      { time: 0.62, freq: 1046.5, dur: 0.34, vol: 0.18 },
      { time: 0.88, freq: 783.99, dur: 0.18, vol: 0.14 },
      { time: 1.04, freq: 880.0, dur: 0.2, vol: 0.15 },
      { time: 1.22, freq: 1046.5, dur: 0.24, vol: 0.17 },
      { time: 1.44, freq: 1318.51, dur: 0.48, vol: 0.18 },
    ];

    // Warm island marimba bass groove
    const bass: Array<{ time: number; freq: number; dur: number }> = [
      { time: 0.0, freq: 130.81, dur: 0.28 },
      { time: 0.32, freq: 196.0, dur: 0.24 },
      { time: 0.62, freq: 174.61, dur: 0.28 },
      { time: 0.96, freq: 196.0, dur: 0.26 },
      { time: 1.28, freq: 130.81, dur: 0.45 },
    ];

    for (const note of melody) {
      const start = now + note.time;
      const osc = ctx.createOscillator();
      const harmonic = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "triangle";
      osc.frequency.setValueAtTime(note.freq, start);

      harmonic.type = "sine";
      harmonic.frequency.setValueAtTime(note.freq * 2, start);

      const harmonicGain = ctx.createGain();
      harmonicGain.gain.setValueAtTime(0.28, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(note.vol, start + 0.015);
      gain.gain.exponentialRampToValueAtTime(0.001, start + note.dur);

      osc.connect(gain);
      harmonic.connect(harmonicGain);
      harmonicGain.connect(gain);
      gain.connect(ctx.destination);

      osc.start(start);
      harmonic.start(start);
      osc.stop(start + note.dur + 0.02);
      harmonic.stop(start + note.dur + 0.02);
    }

    for (const beat of bass) {
      const start = now + beat.time;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(beat.freq, start);

      gain.gain.setValueAtTime(0.001, start);
      gain.gain.linearRampToValueAtTime(0.14, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, start + beat.dur);

      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + beat.dur + 0.02);
    }
  } catch {
    // Ignore autoplay blocks gracefully
  }
}
