import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { defineSecret } from 'firebase-functions/params';
import * as logger from 'firebase-functions/logger';
import { initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import { getAuth } from 'firebase-admin/auth';
import {
  CefrDifficulty,
  EnrichWordRequest,
  EnrichWordResponse,
  TranslateTextRequest,
  TranslateTextResponse,
  DeleteUserAccountRequest,
  DeleteUserAccountResponse,
} from './types';

// Inicialización de Firebase Admin SDK con privilegios del entorno del servidor
initializeApp();
const db = getFirestore();
const auth = getAuth();

// ==============================================================================
// 1. GESTIÓN DE SECRETOS MEDIANTE GOOGLE CLOUD SECRET MANAGER
// ==============================================================================
// El secreto nunca se expone en código ni en el bundle del cliente.
// Configurar con: firebase functions:secrets:set GEMINI_API_KEY
export const geminiApiKey = defineSecret('GEMINI_API_KEY');

// Activo por defecto en producción; desactivable solo en staging con ENFORCE_APP_CHECK=false
const ENFORCE_APP_CHECK = process.env.ENFORCE_APP_CHECK !== 'false';

const LANGUAGE_NAMES: Record<string, string> = {
  en: 'English',
  es: 'Spanish',
  fr: 'French',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  ru: 'Russian',
  zh: 'Chinese (Mandarin)',
  ja: 'Japanese',
  ar: 'Arabic',
};

const VALID_DIFFICULTIES = new Set<CefrDifficulty>(['A1', 'A2', 'B1', 'B2', 'C1', 'C2']);

function resolveLanguageName(code: string | undefined, fallback: string): string {
  const clean = String(code || '').trim().toLowerCase();
  return LANGUAGE_NAMES[clean] || fallback;
}

function sanitizeInput(value: unknown, maxLength: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t]+/g, ' ').trim().slice(0, maxLength);
}

async function callGeminiRest(
  apiKey: string,
  prompt: string,
  options: { responseMimeType?: string; temperature?: number; maxOutputTokens?: number } = {}
): Promise<string> {
  // La API Key se envía en cabecera x-goog-api-key (nunca en query string ?key=)
  const response = await fetch(
    'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        contents: [{ parts: [{ text: prompt }] }],
        generationConfig: {
          temperature: options.temperature ?? 0.2,
          ...(options.responseMimeType ? { responseMimeType: options.responseMimeType } : {}),
          ...(options.maxOutputTokens ? { maxOutputTokens: options.maxOutputTokens } : {}),
        },
      }),
    }
  );

  if (!response.ok) {
    const errorText = await response.text().catch(() => '');
    logger.error('[Gemini API Error]', { status: response.status, errorText: errorText.slice(0, 300) });
    if (response.status === 429) {
      throw new HttpsError('resource-exhausted', 'Cuota de IA excedida. Inténtalo de nuevo en unos minutos.');
    }
    throw new HttpsError('internal', 'Error al comunicarse con el proveedor de IA.');
  }

  const jsonResult: any = await response.json();
  const rawText = jsonResult?.candidates?.[0]?.content?.parts?.[0]?.text;
  if (!rawText || typeof rawText !== 'string') {
    throw new HttpsError('internal', 'Respuesta vacía recibida del proveedor de IA.');
  }
  return rawText;
}

// ==============================================================================
// 2. ENDPOINT SEGURO: ENRIQUECIMIENTO DE VOCABULARIO CON GEMINI AI
// ==============================================================================
export const enrichVocabularyWithAi = onCall<EnrichWordRequest, Promise<EnrichWordResponse>>(
  {
    region: 'us-central1',
    secrets: [geminiApiKey],
    enforceAppCheck: ENFORCE_APP_CHECK,
    timeoutSeconds: 30,
    memory: '256MiB',
  },
  async (request) => {
    if (!request.auth) {
      logger.warn('[Security] Intento no autenticado a enrichVocabularyWithAi');
      throw new HttpsError(
        'unauthenticated',
        'Debes iniciar sesión para utilizar las funciones de enriquecimiento por IA.'
      );
    }

    const uid = request.auth.uid;
    const data = request.data || ({} as EnrichWordRequest);
    const cleanWord = sanitizeInput(data.word, 80);

    if (!cleanWord) {
      throw new HttpsError(
        'invalid-argument',
        'El parámetro "word" es obligatorio y debe ser una cadena válida.'
      );
    }

    const apiKey = geminiApiKey.value();
    if (!apiKey) {
      logger.error('[Config] GEMINI_API_KEY no está configurada en Secret Manager');
      throw new HttpsError('failed-precondition', 'El servicio de IA no está configurado en el servidor.');
    }

    const sourceLang = data.sourceLang === 'es' ? 'es' : 'en';
    const targetLabel = resolveLanguageName(data.targetLanguage, 'English');
    const nativeLabel = resolveLanguageName(data.nativeLanguage, 'Spanish');
    const translationHint = sanitizeInput(data.translationHint, 80);
    const posHint = sanitizeInput(data.partOfSpeechHint, 40);
    const avoidExample = sanitizeInput(data.avoidExample, 200);

    logger.info(`[AI Service] enrichVocabularyWithAi uid=${uid} word="${cleanWord}"`);

    const contextHints = [
      translationHint ? `- Intended meaning/translation: "${translationHint}". Match this exact sense.` : '',
      posHint ? `- Grammatical role: ${posHint}. Use the word strictly with this part of speech.` : '',
      avoidExample ? `- Do NOT repeat or paraphrase this previous example: "${avoidExample}". Create a fresh everyday context.` : '',
    ]
      .filter(Boolean)
      .join('\n');

    const sentenceQualityRules = `Sentence quality rules (CRITICAL):
- exampleEn MUST be a concrete, natural, everyday ${targetLabel} sentence (6 to 15 words) that clearly shows the real-world meaning of the word in context.
- NEVER write generic, vague, or corporate filler templates (e.g. "Understanding the concept of...", "The team analyzed...", "She presented a detailed analysis of...").
- exampleEs MUST be a completely accurate, idiomatic, word-for-word faithful ${nativeLabel} translation of exampleEn (same tense, subject, and nuance).
${contextHints}`;

    const prompt =
      sourceLang === 'es'
        ? `Act as an expert bilingual lexicographer and ${targetLabel} teacher for ${nativeLabel} speakers.
Analyze this ${nativeLabel} term and return its best ${targetLabel} dictionary entry: "${cleanWord}".
${sentenceQualityRules}
Respond strictly with valid JSON (no markdown fences):
{
  "word": "Best ${targetLabel} word or short phrase (Capitalized)",
  "phoneticIpa": "/IPA transcription in ${targetLabel}/",
  "phoneticGuide": "\\"${nativeLabel} phonetic approximation\\"",
  "phoneticNote": "Short pronunciation tip in ${nativeLabel}",
  "translation": "${cleanWord}",
  "alternatives": ["Alternative ${targetLabel} translation 1"],
  "definition": "Concise definition in ${nativeLabel}",
  "partOfSpeech": "Sustantivo | Verbo | Adjetivo | Adverbio | Preposición | Conjunción | Pronombre | Interjección",
  "exampleEn": "Natural, concrete everyday ${targetLabel} sentence using the word",
  "exampleEs": "Accurate, natural ${nativeLabel} translation of exampleEn",
  "pronunciationTips": ["Tip 1 in ${nativeLabel}", "Tip 2 in ${nativeLabel}"],
  "difficulty": "A1" | "A2" | "B1" | "B2" | "C1" | "C2"
}`
        : `Act as an expert bilingual lexicographer and ${targetLabel} teacher for ${nativeLabel} speakers.
Analyze this ${targetLabel} word or phrase: "${cleanWord}".
${sentenceQualityRules}
Respond strictly with valid JSON (no markdown fences):
{
  "word": "${cleanWord}",
  "phoneticIpa": "/IPA transcription in ${targetLabel}/",
  "phoneticGuide": "\\"${nativeLabel} phonetic approximation\\"",
  "phoneticNote": "Short pronunciation tip in ${nativeLabel}",
  "translation": "Most natural ${nativeLabel} translation",
  "alternatives": ["Alternative ${nativeLabel} translation 1"],
  "definition": "Concise definition in ${nativeLabel}",
  "partOfSpeech": "Sustantivo | Verbo | Adjetivo | Adverbio | Preposición | Conjunción | Pronombre | Interjección",
  "exampleEn": "Natural, concrete everyday ${targetLabel} sentence using the word",
  "exampleEs": "Accurate, natural ${nativeLabel} translation of exampleEn",
  "pronunciationTips": ["Tip 1 in ${nativeLabel}", "Tip 2 in ${nativeLabel}"],
  "difficulty": "A1" | "A2" | "B1" | "B2" | "C1" | "C2"
}`;

    try {
      const rawText = await callGeminiRest(apiKey, prompt, {
        responseMimeType: 'application/json',
        temperature: 0.2,
        maxOutputTokens: 600,
      });

      const parsedData = JSON.parse(rawText);
      const rawDifficulty = String(parsedData.difficulty || 'B1').toUpperCase() as CefrDifficulty;
      const difficulty: CefrDifficulty = VALID_DIFFICULTIES.has(rawDifficulty) ? rawDifficulty : 'B1';

      return {
        word: typeof parsedData.word === 'string' && parsedData.word.trim() ? parsedData.word.trim() : cleanWord,
        phoneticIpa: typeof parsedData.phoneticIpa === 'string' ? parsedData.phoneticIpa.trim() : '',
        phoneticGuide: typeof parsedData.phoneticGuide === 'string' ? parsedData.phoneticGuide.trim() : '',
        phoneticNote: typeof parsedData.phoneticNote === 'string' ? parsedData.phoneticNote.trim() : '',
        translation: typeof parsedData.translation === 'string' ? parsedData.translation.trim() : '',
        alternatives: Array.isArray(parsedData.alternatives)
          ? parsedData.alternatives.map((item: unknown) => String(item || '').trim()).filter(Boolean)
          : [],
        definition: typeof parsedData.definition === 'string' ? parsedData.definition.trim() : '',
        partOfSpeech: typeof parsedData.partOfSpeech === 'string' ? parsedData.partOfSpeech.trim() : 'Sustantivo',
        exampleEn: typeof parsedData.exampleEn === 'string' ? parsedData.exampleEn.trim() : '',
        exampleEs: typeof parsedData.exampleEs === 'string' ? parsedData.exampleEs.trim() : '',
        pronunciationTips: Array.isArray(parsedData.pronunciationTips)
          ? parsedData.pronunciationTips.map((item: unknown) => String(item || '').trim()).filter(Boolean)
          : [],
        difficulty,
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      if (err instanceof HttpsError) throw err;
      logger.error('[Execution Error] Fallo al procesar IA:', err);
      throw new HttpsError('internal', 'Fallo interno al procesar el enriquecimiento de vocabulario.');
    }
  }
);

// ==============================================================================
// 3. ENDPOINT SEGURO: TRADUCCIÓN CON GEMINI AI
// ==============================================================================
export const translateWithAi = onCall<TranslateTextRequest, Promise<TranslateTextResponse>>(
  {
    region: 'us-central1',
    secrets: [geminiApiKey],
    enforceAppCheck: ENFORCE_APP_CHECK,
    timeoutSeconds: 20,
    memory: '256MiB',
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Debes iniciar sesión para traducir con IA.');
    }

    const data = request.data || ({} as TranslateTextRequest);
    const cleanText = sanitizeInput(data.text, 500);
    if (!cleanText) {
      throw new HttpsError('invalid-argument', 'El parámetro "text" es obligatorio.');
    }

    const apiKey = geminiApiKey.value();
    if (!apiKey) {
      throw new HttpsError('failed-precondition', 'El servicio de IA no está configurado en el servidor.');
    }

    const fromLang = (data.fromLang || 'en').trim().toLowerCase();
    const toLang = (data.toLang || 'es').trim().toLowerCase();
    const fromLabel = fromLang === 'auto' ? 'source language' : resolveLanguageName(fromLang, fromLang);
    const toLabel = resolveLanguageName(toLang, toLang);

    const prompt = `You are a professional native translator. Translate the following text from ${fromLabel} to ${toLabel}.
Return ONLY the translated text without quotes, commentary, or markdown:

${cleanText}`;

    try {
      const rawText = await callGeminiRest(apiKey, prompt, {
        temperature: 0.1,
        maxOutputTokens: 250,
      });

      return {
        translatedText: rawText.replace(/^["'`]|["'`]$/g, '').trim(),
        fromLang,
        toLang,
        timestamp: new Date().toISOString(),
      };
    } catch (err: any) {
      if (err instanceof HttpsError) throw err;
      logger.error('[Execution Error] Fallo en translateWithAi:', err);
      throw new HttpsError('internal', 'No se pudo completar la traducción con IA.');
    }
  }
);

// ==============================================================================
// 4. ENDPOINT ADMINISTRATIVO: ELIMINACIÓN COMPLETA DE CUENTA DE USUARIO
// ==============================================================================
export const deleteUserAccount = onCall<DeleteUserAccountRequest, Promise<DeleteUserAccountResponse>>(
  {
    region: 'us-central1',
    enforceAppCheck: ENFORCE_APP_CHECK,
    timeoutSeconds: 60,
    memory: '256MiB',
  },
  async (request) => {
    if (!request.auth) {
      throw new HttpsError('unauthenticated', 'Debes estar autenticado para realizar esta operación.');
    }

    const { confirmation } = request.data || {};
    if (confirmation !== true) {
      throw new HttpsError('invalid-argument', 'Debes confirmar expresamente la eliminación de la cuenta.');
    }

    const uid = request.auth.uid;
    logger.info(`[Account] Solicitud de eliminación para el UID: ${uid}`);

    try {
      const userRef = db.collection('users').doc(uid);

      // 0. Registrar histórico de baja en colección privada del servidor (deleted_users)
      try {
        const [userSnap, authRecord] = await Promise.all([
          userRef.get().catch(() => null),
          auth.getUser(uid).catch(() => null),
        ]);
        const userData = userSnap?.exists ? userSnap.data() || {} : {};
        await db
          .collection('deleted_users')
          .doc(uid)
          .set(
            {
              id: uid,
              email: userData.email || authRecord?.email || '',
              username: userData.username || userData.full_name || authRecord?.displayName || 'Usuario',
              created_at: userData.created_at || authRecord?.metadata?.creationTime || null,
              deleted_at: new Date().toISOString(),
            },
            { merge: true }
          );
      } catch (archiveErr) {
        logger.warn(`[Account] No se pudo archivar baja para ${uid}:`, archiveErr);
      }

      // 1. Eliminación recursiva segura (sin límite de 500 operaciones por batch)
      await db.recursiveDelete(userRef);

      // 2. Limpiar historial en la colección global test_history si existiera
      const historySnap = await db.collection('test_history').where('userId', '==', uid).get();
      if (!historySnap.empty) {
        const bulkWriter = db.bulkWriter();
        historySnap.docs.forEach((docSnap) => bulkWriter.delete(docSnap.ref));
        await bulkWriter.close();
      }

      // 3. Eliminar cuenta de autenticación en Firebase Auth
      await auth.deleteUser(uid);

      return {
        success: true,
        message: 'Cuenta y datos asociados eliminados exitosamente.',
        deletedUid: uid,
      };
    } catch (error: any) {
      logger.error(`[Account Delete Error] Fallo al eliminar usuario ${uid}:`, error);
      throw new HttpsError('internal', 'No se pudo completar la eliminación de la cuenta.');
    }
  }
);
