// Speech Synthesis (TTS) & Web Speech Recognition (STT) Service
import { useEffect, useState } from 'react';

/* ------------------------------------------------------------------ */
/* Speaking state (so the speaker button can toggle start / stop)       */
/* ------------------------------------------------------------------ */

type SpeechListener = (speaking: boolean, text: string) => void;

/** Speech-synthesis language codes for each supported UI language. */
export const SPEECH_LANG: Record<string, string> = {
  English: 'en-IN',
  Hindi: 'hi-IN',
  Kannada: 'kn-IN',
  Tamil: 'ta-IN',
  Telugu: 'te-IN',
  Marathi: 'mr-IN',
  Gujarati: 'gu-IN',
};

let speaking = false;
let currentText = '';
let currentUtterance: SpeechSynthesisUtterance | null = null;
const listeners = new Set<SpeechListener>();

const emit = () => {
  listeners.forEach(l => l(speaking, currentText));
};

const setSpeaking = (next: boolean, text: string) => {
  speaking = next;
  currentText = next ? text : '';
  emit();
};

export const isSpeaking = () => speaking;

/** React hook: re-renders the speaker button while audio plays / stops. */
export const useSpeechState = () => {
  const [state, setState] = useState({ speaking, text: currentText });
  useEffect(() => {
    const listener: SpeechListener = (s, t) => setState({ speaking: s, text: t });
    listeners.add(listener);
    // Sync in case audio started before this component mounted
    setState({ speaking, text: currentText });
    return () => {
      listeners.delete(listener);
    };
  }, []);
  return state;
};

/* ------------------------------------------------------------------ */
/* Voice selection - prefer a feminine voice for the same language     */
/* ------------------------------------------------------------------ */

// Names that are (almost always) feminine voices across platforms.
const FEMALE_VOICE_HINTS = [
  'female', 'woman', 'zira', 'aria', 'jenny', 'michelle', 'samantha', 'victoria',
  'karen', 'moira', 'tessa', 'fiona', 'serena', 'susan', 'hazel', 'sonia', 'natasha',
  'neerja', 'swara', 'heera', 'kalpana', 'lekha', 'aditi', 'veena', 'raveena',
  'google uk english female', 'google हिन्दी', 'google हिंदी', 'google ಕನ್ನಡ',
  'google தமிழ்', 'google తెలుగు', 'google मराठी', 'google ગુજરાતી',
];

// Names that are (almost always) masculine - skipped when a female voice exists.
const MALE_VOICE_HINTS = [
  'male', 'man', 'ravi', 'hemant', 'madhur', 'prabhat', 'rishi', 'david', 'mark',
  'daniel', 'alex', 'fred', 'george', 'guy', 'james', 'oliver', 'thomas', 'aaron',
];

const matchesAny = (haystack: string, needles: string[]) =>
  needles.some(n => haystack.includes(n));

const baseLang = (lang?: string) => (lang || '').split('-')[0].toLowerCase();

/**
 * Picks the best available feminine voice for the requested language.
 * Falls back to any voice of that language, then to the browser default.
 */
export const pickVoice = (speechLang?: string): SpeechSynthesisVoice | null => {
  if (!('speechSynthesis' in window)) return null;
  const voices = window.speechSynthesis.getVoices() || [];
  if (voices.length === 0) return null;

  const want = baseLang(speechLang);

  const sameLang = want
    ? voices.filter(v => baseLang(v.lang) === want)
    : voices;
  const pool = sameLang.length > 0 ? sameLang : voices;

  const nameOf = (v: SpeechSynthesisVoice) => `${v.name} ${v.voiceURI}`.toLowerCase();

  const female = pool.find(v => matchesAny(nameOf(v), FEMALE_VOICE_HINTS));
  if (female) return female;

  const notMale = pool.find(v => !matchesAny(nameOf(v), MALE_VOICE_HINTS));
  if (notMale) return notMale;

  return pool[0] || null;
};

/* ------------------------------------------------------------------ */
/* Speak / stop                                                       */
/* ------------------------------------------------------------------ */

/**
 * Speaks the given text. Calling it again with the same text while it is
 * already playing stops the audio instead (toggle behaviour).
 */
export const speakText = (text: string, speechLang?: string) => {
  if (!('speechSynthesis' in window)) {
    console.warn('Speech synthesis not supported on this browser.');
    return;
  }

  const cleanText = (text || '').replace(/[*#_`]/g, '').trim();
  if (!cleanText) return;

  const synth = window.speechSynthesis;
  const alreadyPlayingThis = speaking && currentText === cleanText;

  // Always clear the queue first (stop / restart cleanly)
  synth.cancel();

  if (alreadyPlayingThis) {
    currentUtterance = null;
    setSpeaking(false, cleanText);
    return;
  }

  const utterance = new SpeechSynthesisUtterance(cleanText);
  utterance.lang = speechLang || 'en-IN';
  utterance.rate = 1.0;
  utterance.pitch = 1.15; // slightly higher for a softer, feminine tone

  const voice = pickVoice(speechLang);
  if (voice) {
    try {
      utterance.voice = voice;
      if (!speechLang) utterance.lang = voice.lang;
    } catch {
      // Some browsers reject voices from another context - fall back to the default voice
    }
  }

  utterance.onstart = () => setSpeaking(true, cleanText);
  utterance.onend = () => {
    if (currentUtterance === utterance) currentUtterance = null;
    setSpeaking(false, cleanText);
  };
  utterance.onerror = () => {
    if (currentUtterance === utterance) currentUtterance = null;
    setSpeaking(false, cleanText);
  };

  currentUtterance = utterance;
  setSpeaking(true, cleanText);
  synth.speak(utterance);

  // Some browsers expose voices only after the first call
  if (synth.getVoices().length === 0) {
    synth.onvoiceschanged = () => {
      synth.onvoiceschanged = null;
    };
  }
};

export const stopSpeech = () => {
  if ('speechSynthesis' in window) {
    window.speechSynthesis.cancel();
  }
  currentUtterance = null;
  setSpeaking(false, currentText);
};

/** Convenience toggle for buttons that show only one speaker control. */
export const toggleSpeech = (text: string, speechLang?: string) => {
  const cleanText = (text || '').replace(/[*#_`]/g, '').trim();
  if (speaking && currentText === cleanText) {
    stopSpeech();
    return;
  }
  speakText(text, speechLang);
};

export const createSpeechRecognition = (onResult: (text: string) => void, onError?: (err: any) => void) => {
  const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;

  if (!SpeechRecognition) {
    console.warn('Speech recognition is not supported in this browser.');
    return null;
  }

  const recognition = new SpeechRecognition();
  recognition.continuous = false;
  recognition.interimResults = false;
  recognition.lang = 'en-US';

  recognition.onresult = (event: any) => {
    const transcript = event.results[0][0].transcript;
    onResult(transcript);
  };

  if (onError) {
    recognition.onerror = onError;
  }

  return recognition;
};
