// Voix : lecture à voix haute et transcription du micro (reconnaissance vocale).
// Lecture : d'abord les enregistrements faits avec une voix Google réaliste (dossier audio/,
// créés par tools/make_audio.py), sinon la synthèse vocale de l'appareil. Tout est gratuit.

import { S, saveSettings } from './store.js';
import { button, icon, plainEx } from './util.js';

export const tts = { ok: typeof window !== 'undefined' && 'speechSynthesis' in window, voices: [] };

// Enregistrements disponibles : audio/index.json liste leurs identifiants.
export const rec = { ids: new Set(), voice: '', voiceB: '' };
const AU = typeof Audio !== 'undefined' ? new Audio() : null;
if (AU) AU.preload = 'auto';
const blobs = {};
let tok = 0;
// Un court silence joué tout de suite garde l'autorisation de son sur iPhone pendant le téléchargement.
const SIL = 'data:audio/mpeg;base64,SUQzBAAAAAAAI1RTU0UAAAAPAAADTGF2ZjYwLjE2LjEwMAAAAAAAAAAAAAAA//NwwAAAAAAAAAAAAEluZm8AAAAPAAAABgAAAykAWlpaWlpaWlpaWlpaWlpaWnt7e3t7e3t7e3t7e3t7e3t7nJycnJycnJycnJycnJycnL29vb29vb29vb29vb29vb293t7e3t7e3t7e3t7e3t7e3t7/////////////////////AAAAAExhdmM2MC4zMQAAAAAAAAAAAAAAACQCowAAAAAAAAMpso+sIAAAAAAAAAAAAAAAAAD/80DEAAAAA0gAAAAATEFNRTMuMTAwVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQsRbAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVVUxBTUUzLjEwMFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVf/zQMSkAAADSAAAAABVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NCxKMAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVTEFNRTMuMTAwVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVV//NAxKQAAANIAAAAAFVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVX/80LEowAAA0gAAAAAVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVVU=';

// Texte réellement prononcé (même transformation que clean() dans tools/make_audio.py).
const spoken = (t) => plainEx(String(t)).replace(/…/g, ', ').trim();
// Identifiant d'un enregistrement : FNV-1a 32 bits du texte (même calcul que fnv() dans tools/make_audio.py).
export function audioId(t) {
  let h = 0x811c9dc5;
  for (let i = 0; i < t.length; i++) { h ^= t.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16).padStart(8, '0');
}

export async function loadRecordings() {
  try {
    const r = await fetch('audio/index.json', { cache: 'no-cache' });
    if (!r.ok) return;
    const j = await r.json();
    rec.ids = new Set(j.ids || []);
    rec.voice = j.voice || '';
    rec.voiceB = j.voiceB || '';
    // Première fois que des enregistrements existent : on passe à la voix enregistrée, une seule fois.
    if (rec.ids.size && !S.settings.recInit) saveSettings({ voice: '', recInit: 1 });
  } catch (e) { /* pas d'enregistrements : voix de l'appareil */ }
}

// Réglage « voice » : '' = voix enregistrée (sinon automatique), 'auto' = voix de l'appareil, ou un voiceURI.
export const useRecordings = () => !S.settings.voice && rec.ids.size > 0;
export const canSpeak = () => tts.ok || rec.ids.size > 0;

export function initVoices(onReady) {
  if (!tts.ok) return;
  const load = () => {
    tts.voices = speechSynthesis.getVoices().filter((v) => /^en[-_]/i.test(v.lang));
    if (onReady) onReady();
  };
  load();
  speechSynthesis.addEventListener('voiceschanged', load);
}

function pickVoice() {
  const want = S.settings.voice;
  return tts.voices.find((v) => v.voiceURI === want)
    || tts.voices.find((v) => /en[-_]US/i.test(v.lang))
    || tts.voices[0] || null;
}

const rate = () => Number(S.settings.rate) || 0.95;

function playUrl(url, r) {
  AU.src = url;
  AU.defaultPlaybackRate = r;
  AU.playbackRate = r;
  return AU.play();
}

// Fin de la lecture en cours : true si elle est allée au bout, false si une autre l'a interrompue.
let finish = null;
function settle(v) { const f = finish; finish = null; if (f) f(v); }
if (AU) {
  AU.addEventListener('ended', () => { if (AU.src.startsWith('blob:')) settle(true); });
  AU.addEventListener('error', () => { if (AU.src.startsWith('blob:')) settle(true); });
}

function synth(t, who, my) {
  if (!tts.ok) { settle(false); return false; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(t);
  const v = pickVoice();
  if (v) u.voice = v;
  u.lang = v ? v.lang : 'en-US';
  u.rate = rate();
  if (who === 'B') u.pitch = 0.75; // second personnage des dialogues : voix plus grave
  u.onend = u.onerror = () => { if (my === tok) settle(true); };
  speechSynthesis.speak(u);
  return true;
}

// Lit un texte. who : 'A' (voix principale, féminine) ou 'B' (second rôle des dialogues, masculine).
// Renvoie une promesse : true quand la lecture est finie, false si elle a été interrompue.
export function say(text, who = 'A') {
  settle(false);
  const done = new Promise((res) => { finish = res; });
  const t = spoken(text);
  const id = audioId(who === 'A' ? t : '[' + who + '] ' + t);
  const my = ++tok;
  if (AU) { try { AU.pause(); } catch (e) { /* rien */ } }
  if (useRecordings() && AU && rec.ids.has(id)) {
    if (tts.ok) speechSynthesis.cancel();
    // Vitesse : 0,95 (le réglage par défaut) correspond à la vitesse normale de l'enregistrement.
    const r = rate() / 0.95;
    if (blobs[id]) { playUrl(blobs[id], r).catch(() => synth(t, who, my)); return done; }
    playUrl(SIL, 1).catch(() => {});
    // Le fichier passe par le service worker, qui le garde pour l'usage hors connexion.
    // ?v= : la voix, pour ne jamais rejouer un ancien enregistrement gardé en cache.
    fetch('audio/' + id + '.mp3?v=' + encodeURIComponent(who === 'A' ? rec.voice : rec.voiceB))
      .then((x) => { if (!x.ok) throw new Error(x.status); return x.blob(); })
      .then((b) => { blobs[id] = URL.createObjectURL(b); if (my === tok) return playUrl(blobs[id], r); })
      .catch(() => { if (my === tok) synth(t, who, my); });
    return done;
  }
  synth(t, who, my);
  return done;
}

export function stopSpeaking() {
  settle(false);
  tok++;
  if (AU) { try { AU.pause(); } catch (e) { /* rien */ } }
  if (tts.ok) speechSynthesis.cancel();
}

export function speak(text) {
  say(text);
  return canSpeak();
}

export function speakBtn(text, label = 'Écouter') {
  const b = button('', 'icon-btn speak');
  b.append(icon('speaker'));
  b.setAttribute('aria-label', label + ' : ' + plainEx(text));
  b.title = label;
  b.hidden = !canSpeak();
  b.addEventListener('click', (e) => { e.stopPropagation(); speak(text); });
  return b;
}

const SR = typeof window !== 'undefined' && (window.SpeechRecognition || window.webkitSpeechRecognition);
export const canListen = !!SR;

// Transcription continue : redémarre seule après un silence, jusqu'à ce qu'on l'arrête.
export function createRecognizer({ onText, onState, onError }) {
  const r = new SR();
  r.lang = 'en-US';
  r.continuous = true;
  r.interimResults = true;
  let finalText = '', wanted = false;
  r.onresult = (e) => {
    let interim = '';
    for (let i = e.resultIndex; i < e.results.length; i++) {
      const res = e.results[i];
      if (res.isFinal) finalText += res[0].transcript.trim() + ' ';
      else interim += res[0].transcript;
    }
    onText(finalText, interim);
  };
  r.onerror = (e) => {
    if (e.error === 'no-speech' || e.error === 'aborted') return;
    wanted = false;
    if (onError) onError(e.error);
  };
  r.onend = () => {
    if (wanted) { try { r.start(); return; } catch (x) { wanted = false; } }
    if (onState) onState(false);
  };
  return {
    start(base = '') {
      finalText = base.trim() ? base.trim() + ' ' : '';
      wanted = true;
      try { r.start(); if (onState) onState(true); } catch (x) { /* déjà en cours */ }
    },
    stop() { wanted = false; try { r.stop(); } catch (x) { /* rien */ } },
    get on() { return wanted; },
  };
}
