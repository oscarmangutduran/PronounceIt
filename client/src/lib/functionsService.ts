import { useCallback, useState } from 'react';
import { getFunctions, httpsCallable, FunctionsError, Functions } from 'firebase/functions';
import { getApps, getApp, initializeApp } from 'firebase/app';
import { getAuth } from 'firebase/auth';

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

export interface CloudFunctionResult<T> {
  data: T | null;
  error: string | null;
  errorCode: string | null;
  loading: boolean;
}

let cachedFunctions: Functions | null = null;

/**
 * Obtiene la instancia de Firebase Functions usando únicamente la app
 * inicializada con las variables públicas del cliente (sin claves maestras).
 */
export function getSafeFunctionsInstance(): Functions {
  if (cachedFunctions) return cachedFunctions;

  let app;
  if (getApps().length > 0) {
    app = getApp();
  } else {
    const apiKey =
      process.env.EXPO_PUBLIC_FIREBASE_API_KEY ||
      (process.env as Record<string, string | undefined>).VITE_FIREBASE_API_KEY ||
      '';
    const projectId =
      process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ||
      (process.env as Record<string, string | undefined>).VITE_FIREBASE_PROJECT_ID ||
      '';
    const appId =
      process.env.EXPO_PUBLIC_FIREBASE_APP_ID ||
      (process.env as Record<string, string | undefined>).VITE_FIREBASE_APP_ID ||
      '';

    if (!apiKey || !projectId || !appId) {
      throw new Error(
        'Firebase no está configurado. Define EXPO_PUBLIC_FIREBASE_API_KEY, EXPO_PUBLIC_FIREBASE_PROJECT_ID y EXPO_PUBLIC_FIREBASE_APP_ID.'
      );
    }

    app = initializeApp({
      apiKey,
      authDomain:
        process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ||
        (process.env as Record<string, string | undefined>).VITE_FIREBASE_AUTH_DOMAIN,
      projectId,
      storageBucket:
        process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ||
        (process.env as Record<string, string | undefined>).VITE_FIREBASE_STORAGE_BUCKET,
      messagingSenderId:
        process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ||
        (process.env as Record<string, string | undefined>).VITE_FIREBASE_MESSAGING_SENDER_ID,
      appId,
    });
  }

  cachedFunctions = getFunctions(app, 'us-central1');
  return cachedFunctions;
}

/**
 * Indica si el cliente tiene una sesión válida de Firebase Auth para invocar Cloud Functions.
 */
export function isSecureAiAvailable(): boolean {
  try {
    if (getApps().length === 0) return false;
    const auth = getAuth(getApp());
    return Boolean(auth.currentUser);
  } catch {
    return false;
  }
}

/**
 * Normaliza y traduce errores HttpsError de Firebase Functions a mensajes seguros para UI.
 */
export function formatHttpsErrorMessage(error: unknown): { message: string; code: string } {
  if (error && typeof error === 'object' && 'code' in error) {
    const httpsError = error as FunctionsError;
    const rawCode = String(httpsError.code || 'unknown');
    // Firebase JS SDK antepone "functions/" a los códigos HttpsError
    const normalizedCode = rawCode.replace(/^functions\//, '');

    switch (normalizedCode) {
      case 'unauthenticated':
        return {
          code: normalizedCode,
          message: 'Tu sesión ha expirado o no has iniciado sesión. Por favor, autentícate nuevamente.',
        };
      case 'permission-denied':
        return {
          code: normalizedCode,
          message: 'No tienes los permisos requeridos para ejecutar esta acción.',
        };
      case 'invalid-argument':
        return {
          code: normalizedCode,
          message: httpsError.message || 'Los datos proporcionados no son válidos.',
        };
      case 'resource-exhausted':
        return {
          code: normalizedCode,
          message: 'Límite de peticiones de IA excedido temporalmente. Espera unos minutos.',
        };
      case 'failed-precondition':
        return {
          code: normalizedCode,
          message: httpsError.message || 'El servicio backend no cumple las condiciones previas.',
        };
      case 'unavailable':
        return {
          code: normalizedCode,
          message: 'El servicio en la nube no está disponible en este momento. Revisa tu conexión.',
        };
      case 'deadline-exceeded':
        return {
          code: normalizedCode,
          message: 'El servidor tardó demasiado en responder. Inténtalo nuevamente.',
        };
      default:
        return {
          code: normalizedCode || 'unknown',
          message: httpsError.message || 'Ocurrió un error inesperado al consultar el backend.',
        };
    }
  }

  return {
    code: 'unknown',
    message: (error as Error)?.message || 'Error de comunicación con el servicio en la nube.',
  };
}

/**
 * Invocador tipado genérico para Firebase Cloud Functions v2 (onCall).
 * Asegura la vigencia del ID Token de Firebase Auth antes de enviar la petición.
 */
export async function callCloudFunction<TRequest, TResponse>(
  functionName: string,
  payload: TRequest
): Promise<TResponse> {
  const functions = getSafeFunctionsInstance();
  const auth = getAuth(getApp());

  if (!auth.currentUser) {
    throw Object.assign(
      new Error('Debes iniciar sesión en Firebase para invocar funciones protegidas.'),
      { code: 'unauthenticated' }
    );
  }

  // Garantiza token fresco de sesión antes de invocar el endpoint seguro
  await auth.currentUser.getIdToken();

  try {
    const callable = httpsCallable<TRequest, TResponse>(functions, functionName);
    const result = await callable(payload);
    return result.data;
  } catch (error: unknown) {
    const formatted = formatHttpsErrorMessage(error);
    console.error(`[CloudFunction:${functionName}] Error:`, formatted.code, formatted.message);
    const wrapped = new Error(formatted.message) as Error & { code?: string };
    wrapped.code = formatted.code;
    throw wrapped;
  }
}

/**
 * Enriquecimiento seguro de vocabulario vía Cloud Function (GEMINI_API_KEY en Secret Manager).
 */
export async function enrichVocabularySecurely(
  request: string | EnrichWordRequest
): Promise<EnrichWordResponse> {
  const payload: EnrichWordRequest =
    typeof request === 'string'
      ? { word: request, sourceLang: 'en', targetLanguage: 'en', nativeLanguage: 'es' }
      : request;

  return await callCloudFunction<EnrichWordRequest, EnrichWordResponse>(
    'enrichVocabularyWithAi',
    payload
  );
}

/**
 * Traducción segura vía Cloud Function (GEMINI_API_KEY en Secret Manager).
 */
export async function translateTextSecurely(
  payload: TranslateTextRequest
): Promise<TranslateTextResponse> {
  return await callCloudFunction<TranslateTextRequest, TranslateTextResponse>(
    'translateWithAi',
    payload
  );
}

/**
 * Eliminación segura de cuenta mediante Cloud Function con Admin SDK.
 */
export async function deleteUserAccountSecurely(): Promise<DeleteUserAccountResponse> {
  return await callCloudFunction<DeleteUserAccountRequest, DeleteUserAccountResponse>(
    'deleteUserAccount',
    { confirmation: true }
  );
}

/**
 * Hook tipado de React Native para invocar Cloud Functions gestionando
 * estados de carga, respuesta y errores HttpsError.
 */
export function useCloudFunction<TRequest, TResponse>(functionName: string) {
  const [state, setState] = useState<CloudFunctionResult<TResponse>>({
    data: null,
    error: null,
    errorCode: null,
    loading: false,
  });

  const execute = useCallback(
    async (payload: TRequest): Promise<TResponse | null> => {
      setState({ data: null, error: null, errorCode: null, loading: true });
      try {
        const data = await callCloudFunction<TRequest, TResponse>(functionName, payload);
        setState({ data, error: null, errorCode: null, loading: false });
        return data;
      } catch (err: unknown) {
        const formatted = formatHttpsErrorMessage(err);
        setState({
          data: null,
          error: formatted.message,
          errorCode: formatted.code,
          loading: false,
        });
        return null;
      }
    },
    [functionName]
  );

  const reset = useCallback(() => {
    setState({ data: null, error: null, errorCode: null, loading: false });
  }, []);

  return { ...state, execute, reset };
}
