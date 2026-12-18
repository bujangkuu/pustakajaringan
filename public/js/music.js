// ============================================================================
// PUSTAKA JARINGAN — Global Background Music Player (Playlist + Shuffle + Zine UI)
// ============================================================================
import { api } from './api.js';
import { getLang } from './i18n.js';

const PAUSED_STORAGE_KEY = 'pj_music_user_paused';
const MUTED_STORAGE_KEY = 'pj_music_user_muted';
const MINIMIZED_STORAGE_KEY = 'pj_music_user_minimized';
const UNLOCK_EVENTS = ['click', 'pointerdown', 'touchend', 'keydown'];

let audioEl = null;
let currentTrackId = null;
let currentTrackSrc = '';
let lastServerActiveId = null;
let hasPickedInitial = false;
let musicEnabled = true;
let musicAutoplay = false;
let musicPlayMode = 'shuffle'; // 'shuffle' | 'sequential' | 'single'
let tracks = [];
let activeTrack = null;
let waitingInteraction = false;
let playAttemptInFlight = false;
let animCtx = null;

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getUserPausedPref() {
  try {
    return sessionStorage.getItem(PAUSED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function setUserPausedPref(val) {
  try {
    if (val) sessionStorage.setItem(PAUSED_STORAGE_KEY, '1');
    else sessionStorage.removeItem(PAUSED_STORAGE_KEY);
  } catch {}
}

function getUserMutedPref() {
  try {
    return sessionStorage.getItem(MUTED_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function setUserMutedPref(val) {
  try {
    if (val) sessionStorage.setItem(MUTED_STORAGE_KEY, '1');
    else sessionStorage.removeItem(MUTED_STORAGE_KEY);
  } catch {}
}

function getUserMinimizedPref() {
  try {
    const saved = sessionStorage.getItem(MINIMIZED_STORAGE_KEY);
    if (saved === '1') return true;
    if (saved === '0') return false;
    return typeof window !== 'undefined' && window.innerWidth < 768;
  } catch {
    return typeof window !== 'undefined' && window.innerWidth < 768;
  }
}

function setUserMinimizedPref(val) {
  try {
    sessionStorage.setItem(MINIMIZED_STORAGE_KEY, val ? '1' : '0');
  } catch {}
}

function pickNextTrack(mode = musicPlayMode) {
  if (!Array.isArray(tracks) || tracks.length === 0) return null;
  if (tracks.length === 1) return tracks[0];

  if (mode === 'shuffle') {
    const pool = tracks.filter((t) => t.id !== activeTrack?.id);
    const choices = pool.length > 0 ? pool : tracks;
    return choices[Math.floor(Math.random() * choices.length)];
  }

  const curIdx = tracks.findIndex((t) => t.id === activeTrack?.id);
  const nextIdx = curIdx >= 0 ? (curIdx + 1) % tracks.length : 0;
  return tracks[nextIdx];
}

function applyTrackSource(track) {
  if (!track || !track.file_path) return false;
  const audio = ensureAudio();
  activeTrack = track;
  const changed = currentTrackId !== track.id || currentTrackSrc !== track.file_path;
  if (changed) {
    currentTrackId = track.id;
    currentTrackSrc = track.file_path;
    audio.src = track.file_path;
    try {
      audio.load();
    } catch {}
  }
  audio.loop = musicPlayMode === 'single' || tracks.length <= 1;
  return changed;
}

function playSelectedTrack(track) {
  if (!musicEnabled || !track || !track.file_path) return;
  detachInteractionUnlock();
  setUserPausedPref(false);
  applyTrackSource(track);
  const audio = ensureAudio();
  audio.play().catch(() => {});
  renderWidget();
}

function detachInteractionUnlock() {
  if (!waitingInteraction) return;
  waitingInteraction = false;
  for (const ev of UNLOCK_EVENTS) {
    window.removeEventListener(ev, onFirstInteraction, true);
  }
}

function onFirstInteraction(e) {
  if (e?.target?.closest?.('#pj-music-widget')) return;
  if (!musicEnabled || !musicAutoplay || !activeTrack || getUserPausedPref()) {
    detachInteractionUnlock();
    return;
  }
  const audio = ensureAudio();
  if (!audio.paused) {
    detachInteractionUnlock();
    return;
  }
  try {
    const playPromise = audio.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => {
          detachInteractionUnlock();
          renderWidget();
        })
        .catch(() => {});
    } else {
      detachInteractionUnlock();
      renderWidget();
    }
  } catch {}
}

function attachInteractionUnlock() {
  if (!musicAutoplay || waitingInteraction) return;
  waitingInteraction = true;
  for (const ev of UNLOCK_EVENTS) {
    window.addEventListener(ev, onFirstInteraction, { capture: true, passive: true });
  }
}

async function tryStartPlayback() {
  if (playAttemptInFlight) return;
  if (!musicEnabled || !musicAutoplay || !activeTrack || !activeTrack.file_path || getUserPausedPref()) return;
  const audio = ensureAudio();
  if (!audio.paused) {
    detachInteractionUnlock();
    renderWidget();
    return;
  }

  playAttemptInFlight = true;
  try {
    await audio.play();
    detachInteractionUnlock();
  } catch {
    attachInteractionUnlock();
  } finally {
    playAttemptInFlight = false;
    renderWidget();
  }
}

function ensureAudio() {
  if (!audioEl) {
    audioEl = new Audio();
    audioEl.loop = false;
    audioEl.preload = 'metadata';
    audioEl.volume = 0.45;
    audioEl.muted = getUserMutedPref();
    audioEl.playsInline = true;
    audioEl.addEventListener('play', renderWidget);
    audioEl.addEventListener('pause', renderWidget);
    audioEl.addEventListener('ended', () => {
      if (!musicEnabled || !activeTrack) {
        renderWidget();
        return;
      }
      if (musicPlayMode === 'single' || tracks.length <= 1) {
        audioEl.currentTime = 0;
        audioEl.play().catch(() => {});
        return;
      }
      const next = pickNextTrack(musicPlayMode);
      if (next) playSelectedTrack(next);
      else renderWidget();
    });
    audioEl.addEventListener('canplay', () => {
      if (musicEnabled && musicAutoplay && activeTrack && !getUserPausedPref() && audioEl.paused && !waitingInteraction) {
        tryStartPlayback();
      }
    });
  }
  return audioEl;
}

function bindHostClick(host) {
  if (!host || host.dataset.musicBound === '1') return;
  host.dataset.musicBound = '1';
  host.style.cursor = 'pointer';
  host.addEventListener('click', (e) => {
    e.stopPropagation();
    if (!musicEnabled || !activeTrack || !activeTrack.file_path) return;

    const minBtn = e.target?.closest?.('#pj-music-min-btn');
    if (minBtn) {
      setUserMinimizedPref(!getUserMinimizedPref());
      renderWidget();
      return;
    }

    if (getUserMinimizedPref() && !e.target?.closest?.('#pj-music-toggle-btn')) {
      setUserMinimizedPref(false);
      renderWidget();
      return;
    }

    const muteBtn = e.target?.closest?.('#pj-music-mute-btn');
    if (muteBtn) {
      const audio = ensureAudio();
      const nextMuted = !audio.muted;
      audio.muted = nextMuted;
      setUserMutedPref(nextMuted);
      renderWidget();
      return;
    }

    const nextBtn = e.target?.closest?.('#pj-music-next-btn');
    if (nextBtn) {
      const next = pickNextTrack(musicPlayMode === 'single' ? 'sequential' : musicPlayMode);
      if (next) playSelectedTrack(next);
      return;
    }

    detachInteractionUnlock();
    const audio = ensureAudio();
    if (audio.paused) {
      setUserPausedPref(false);
      audio.play().catch(() => {});
    } else {
      setUserPausedPref(true);
      audio.pause();
    }
  });
}

function renderWidget() {
  const host = document.getElementById('pj-music-widget');
  if (!host) return;
  bindHostClick(host);

  if (!musicEnabled || !activeTrack || !activeTrack.file_path) {
    host.classList.add('hidden');
    host.innerHTML = '';
    document.body.classList.remove('pj-music-expanded');
    if (animCtx) {
      try {
        animCtx.revert();
      } catch {}
      animCtx = null;
    }
    return;
  }

  const isEn = getLang() === 'en';
  const audio = ensureAudio();
  const isPlaying = !audio.paused && !audio.ended;
  const isMinimized = getUserMinimizedPref();
  const wasHidden = host.classList.contains('hidden');
  host.classList.remove('hidden');
  host.classList.toggle('is-minimized', isMinimized);
  document.body.classList.toggle('pj-music-expanded', !isMinimized);

  let tagLabel;
  if (isPlaying) {
    tagLabel = isEn ? 'PLAYING' : 'DIPUTAR';
  } else if (musicAutoplay && waitingInteraction && !getUserPausedPref()) {
    tagLabel = isEn ? 'TAP TO PLAY' : 'KLIK UNTUK PUTAR';
  } else if (getUserPausedPref()) {
    tagLabel = isEn ? 'PAUSED' : 'DIJEDA';
  } else if (musicPlayMode === 'shuffle' && tracks.length > 1) {
    tagLabel = isEn ? 'SHUFFLE MUSIC' : 'ACAK MUSIK';
  } else {
    tagLabel = isEn ? 'PLAY MUSIC' : 'PUTAR MUSIK';
  }

  const btnLabel = isPlaying
    ? isEn
      ? 'Pause background music'
      : 'Jeda musik latar'
    : isEn
      ? 'Play background music'
      : 'Putar musik latar';

  const nextLabel =
    musicPlayMode === 'shuffle'
      ? isEn
        ? 'Shuffle next track'
        : 'Acak lagu berikutnya'
      : isEn
        ? 'Next track'
        : 'Lagu berikutnya';

  const showNextBtn = tracks.length > 1;
  const isMuted = Boolean(audio.muted);
  const muteLabel = isMuted
    ? isEn
      ? 'Unmute music'
      : 'Bunyikan musik'
    : isEn
      ? 'Mute music'
      : 'Bisukan musik';
  const muteIcon = isMuted
    ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><line x1="23" y1="9" x2="17" y2="15"/><line x1="17" y1="9" x2="23" y2="15"/></svg>`
    : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.54 8.46a5 5 0 0 1 0 7.07"/></svg>`;
  const nextIcon =
    musicPlayMode === 'shuffle'
      ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>`
      : `<svg width="13" height="13" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="5 4 15 12 5 20 5 4"/><rect x="17" y="4" width="2.5" height="16" rx="0.5"/></svg>`;

  const minLabel = isMinimized
    ? isEn
      ? 'Expand music player'
      : 'Perluas pemutar musik'
    : isEn
      ? 'Minimize music player'
      : 'Ciutkan pemutar musik';
  const minIcon = isMinimized
    ? `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="9 18 15 12 9 6"/></svg>`
    : `<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="15 18 9 12 15 6"/></svg>`;

  host.innerHTML = `
    <img src="/assets/favicon.png" alt="" class="pj-music-avatar" width="24" height="24" aria-hidden="true">
    <button
      type="button"
      class="pj-music-btn ${isPlaying ? 'is-playing' : ''}"
      id="pj-music-toggle-btn"
      aria-label="${btnLabel}"
      title="${btnLabel}"
    >
      ${
        isPlaying
          ? `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4" width="4" height="16" rx="1"/><rect x="14" y="4" width="4" height="16" rx="1"/></svg>`
          : `<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="6 4 20 12 6 20 6 4"/></svg>`
      }
    </button>
    <div class="pj-music-meta">
      <div class="pj-music-label-row">
        <span class="pj-music-eq ${isPlaying && !isMuted ? 'active' : ''}" aria-hidden="true">
          <span></span><span></span><span></span>
        </span>
        <span class="pj-music-tag">${tagLabel}</span>
      </div>
      <div class="pj-music-title" title="${esc(activeTrack.title)}${activeTrack.artist ? ` — ${esc(activeTrack.artist)}` : ''}">
        ${esc(activeTrack.title)}
      </div>
    </div>
    <button type="button" class="pj-music-mute-btn ${isMuted ? 'is-muted' : ''}" id="pj-music-mute-btn" aria-label="${muteLabel}" title="${muteLabel}">${muteIcon}</button>
    ${
      showNextBtn
        ? `<button type="button" class="pj-music-next-btn" id="pj-music-next-btn" aria-label="${nextLabel}" title="${nextLabel}">${nextIcon}</button>`
        : ''
    }
    <button type="button" class="pj-music-min-btn" id="pj-music-min-btn" aria-label="${minLabel}" title="${minLabel}">${minIcon}</button>
  `;

  if (wasHidden && window.gsap) {
    const reduce = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (!reduce) {
      if (animCtx) {
        try {
          animCtx.revert();
        } catch {}
      }
      animCtx = window.gsap.context(() => {
        window.gsap.fromTo(
          host,
          { y: 16, opacity: 0, scale: 0.94 },
          { y: 0, opacity: 1, scale: 1, duration: 0.42, ease: 'power3.out', clearProps: 'transform,opacity' }
        );
      }, host);
    }
  }
}

export async function refreshBackgroundMusic() {
  let serverActiveTrack = null;
  try {
    const data = await api.getCurrentMusic();
    musicEnabled = Boolean(data?.enabled);
    musicAutoplay = Boolean(data?.autoplay);
    musicPlayMode = ['shuffle', 'sequential', 'single'].includes(data?.play_mode) ? data.play_mode : 'shuffle';
    tracks = Array.isArray(data?.tracks) ? data.tracks.filter((t) => t && t.file_path) : [];
    serverActiveTrack = data?.track || tracks[0] || null;
  } catch {
    return;
  }

  const audio = ensureAudio();
  if (!musicEnabled || !serverActiveTrack || tracks.length === 0) {
    detachInteractionUnlock();
    try {
      audio.pause();
      audio.removeAttribute('src');
    } catch {}
    currentTrackId = null;
    currentTrackSrc = '';
    activeTrack = null;
    hasPickedInitial = false;
    renderWidget();
    return;
  }

  let targetTrack = activeTrack && tracks.find((t) => t.id === activeTrack.id);
  const serverActiveChanged = lastServerActiveId !== null && serverActiveTrack.id !== lastServerActiveId;
  lastServerActiveId = serverActiveTrack.id;

  if (!hasPickedInitial) {
    hasPickedInitial = true;
    targetTrack =
      musicPlayMode === 'shuffle' && tracks.length > 1
        ? tracks[Math.floor(Math.random() * tracks.length)]
        : serverActiveTrack;
  } else if (!targetTrack || serverActiveChanged) {
    targetTrack = serverActiveTrack;
  }

  const trackChanged = applyTrackSource(targetTrack);

  if (!musicAutoplay) {
    detachInteractionUnlock();
    renderWidget();
    return;
  }

  renderWidget();
  if (!getUserPausedPref() && (trackChanged || audio.paused)) {
    await tryStartPlayback();
  }
}

export function initBackgroundMusic() {
  window.pjRefreshMusic = refreshBackgroundMusic;
  refreshBackgroundMusic();
}
