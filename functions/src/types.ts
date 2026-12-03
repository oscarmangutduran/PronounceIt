/**
 * Tipos compartidos para las Firebase Cloud Functions v2 de PronounceIt
 */

export type CefrDifficulty = 'A1' | 'A2' | 'B1' | 'B2' | 'C1' | 'C2';

export interface EnrichWordRequest {
  word: string;
  sourceLang?: 'en' | 'es';
  targetLanguage?: string;
  nativeLanguage?: string;
  translationHint?: string;
  partOfSpeechHint?: string;
  avoidExample?: string;
}

export interface EnrichWordResponse {
  word: string;
  phoneticIpa: string;
  phoneticGuide: string;
  phoneticNote: string;
  translation: string;
  alternatives: string[];
  definition: string;
  partOfSpeech: string;
  exampleEn: string;
  exampleEs: string;
  pronunciationTips: string[];
  difficulty: CefrDifficulty;
  timestamp: string;
}

export interface TranslateTextRequest {
  text: string;
  fromLang?: string;
  toLang?: string;
}

export interface TranslateTextResponse {
  translatedText: string;
  fromLang: string;
  toLang: string;
  timestamp: string;
}

export interface DeleteUserAccountRequest {
  confirmation: boolean;
}

export interface DeleteUserAccountResponse {
  success: boolean;
  message: string;
  deletedUid: string;
}
