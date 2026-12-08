/**
 * Realistic Paper-Flip Sound Synthesizer using Web Audio API
 * Self-contained (zero external audio URLs), subtle & tactile paper rustle.
 */

const MUTE_KEY = 'abt_flip_sound_muted';

let audioCtx = null;
let noiseBuffer = null;

export function isFlipSoundMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

export function setFlipSoundMuted(muted) {
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {}
  return Boolean(muted);
}

export function toggleFlipSoundMute() {
  return setFlipSoundMuted(!isFlipSoundMuted());
}

function getAudioContext() {
  const Ctx = window.AudioContext || window.webkitAudioContext;
  if (!Ctx) return null;
  if (!audioCtx) {
    audioCtx = new Ctx();
  }
  if (audioCtx.state === 'suspended') {
    audioCtx.resume().catch(() => {});
  }
  return audioCtx;
}

function getPinkishNoiseBuffer(ctx) {
  if (noiseBuffer && noiseBuffer.sampleRate === ctx.sampleRate) {
    return noiseBuffer;
  }
  const duration = 0.45;
  const length = Math.floor(ctx.sampleRate * duration);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);

  // Voss-like subtle pink noise approximation so paper rustle sounds organic, not harsh hiss
  let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0, b5 = 0, b6 = 0;
  for (let i = 0; i < length; i++) {
    const white = Math.random() * 2 - 1;
    b0 = 0.99886 * b0 + white * 0.0555179;
    b1 = 0.99332 * b1 + white * 0.0750759;
    b2 = 0.96900 * b2 + white * 0.1538520;
    b3 = 0.86650 * b3 + white * 0.3104856;
    b4 = 0.55000 * b4 + white * 0.5329522;
    b5 = -0.7616 * b5 - white * 0.0168980;
    const pink = (b0 + b1 + b2 + b3 + b4 + b5 + b6 + white * 0.5362) * 0.09;
    b6 = white * 0.115926;
    data[i] = Math.max(-1, Math.min(1, pink));
  }
  noiseBuffer = buffer;
  return buffer;
}

/**
 * Plays a realistic, subtle multi-stage paper page-turning sound:
 * 1) Brief finger-lift friction
 * 2) Sweeping paper air-slide rustle
 * 3) Soft low-end paper settle on the opposite page
 */
export function playPageFlipSound() {
  if (isFlipSoundMuted()) return;
  try {
    const ctx = getAudioContext();
    if (!ctx) return;

    const now = ctx.currentTime;
    const src = ctx.createBufferSource();
    src.buffer = getPinkishNoiseBuffer(ctx);

    // Slight pitch/timbre randomization so repeated flips feel natural
    const jitter = 0.92 + Math.random() * 0.16;

    // Primary bandpass filter for crisp paper swoosh
    const bandpass = ctx.createBiquadFilter();
    bandpass.type = 'bandpass';
    bandpass.Q.setValueAtTime(1.35, now);
    bandpass.frequency.setValueAtTime(1350 * jitter, now);
    bandpass.frequency.exponentialRampToValueAtTime(3200 * jitter, now + 0.09);
    bandpass.frequency.exponentialRampToValueAtTime(980 * jitter, now + 0.25);

    // Gentle highpass to remove rumble
    const highpass = ctx.createBiquadFilter();
    highpass.type = 'highpass';
    highpass.frequency.setValueAtTime(320, now);

    // Envelope for realistic rustle curve
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.linearRampToValueAtTime(0.24, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.14, now + 0.11);
    gain.gain.linearRampToValueAtTime(0.20, now + 0.165);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 0.30);

    src.connect(highpass);
    highpass.connect(bandpass);
    bandpass.connect(gain);
    gain.connect(ctx.destination);

    src.start(now);
    src.stop(now + 0.32);

    // Subtle soft paper-settle thump near the end of the turn
    const settleSrc = ctx.createBufferSource();
    settleSrc.buffer = getPinkishNoiseBuffer(ctx);
    const lowpass = ctx.createBiquadFilter();
    lowpass.type = 'lowpass';
    lowpass.frequency.setValueAtTime(520 * jitter, now + 0.15);

    const settleGain = ctx.createGain();
    settleGain.gain.setValueAtTime(0.0001, now + 0.14);
    settleGain.gain.linearRampToValueAtTime(0.12, now + 0.175);
    settleGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);

    settleSrc.connect(lowpass);
    lowpass.connect(settleGain);
    settleGain.connect(ctx.destination);

    settleSrc.start(now + 0.14);
    settleSrc.stop(now + 0.30);
  } catch {
    // Ignore audio errors when autoplay is blocked before user gesture
  }
}
