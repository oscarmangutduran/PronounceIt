import { FirebaseApp } from 'firebase/app';

/**
 * Servicio de inicialización de Firebase App Check.
 * Protege los recursos de backend (Cloud Functions, Firestore, Cloud Storage)
 * asegurando que las peticiones provienen exclusivamente de la app genuina
 * (reCAPTCHA Enterprise en Web, Play Integrity en Android y App Attest en iOS).
 */

export interface AppCheckConfig {
  debugToken?: string;
  isDevelopment?: boolean;
}

let appCheckInitialized = false;

/**
 * Inicializa App Check en el entorno Web / React Native Web.
 * Requiere EXPO_PUBLIC_RECAPTCHA_SITE_KEY (o VITE_RECAPTCHA_SITE_KEY) en el entorno.
 */
export async function initializeClientAppCheck(
  app: FirebaseApp,
  config: AppCheckConfig = {}
): Promise<void> {
  if (appCheckInitialized || typeof window === 'undefined') return;

  const siteKey = (
    process.env.EXPO_PUBLIC_RECAPTCHA_SITE_KEY ||
    (process.env as Record<string, string | undefined>).VITE_RECAPTCHA_SITE_KEY ||
    ''
  ).trim();

  if (!siteKey) {
    console.info(
      '[AppCheck] EXPO_PUBLIC_RECAPTCHA_SITE_KEY no configurada; omitiendo inicialización Web de App Check.'
    );
    return;
  }

  try {
    const { initializeAppCheck, ReCaptchaEnterpriseProvider } = await import('firebase/app-check');

    if (config.isDevelopment || process.env.NODE_ENV === 'development') {
      (self as any).FIREBASE_APPCHECK_DEBUG_TOKEN = config.debugToken || true;
      console.info('[AppCheck] Modo depuración activado para desarrollo local.');
    }

    initializeAppCheck(app, {
      provider: new ReCaptchaEnterpriseProvider(siteKey),
      isTokenAutoRefreshEnabled: true,
    });

    appCheckInitialized = true;
    console.info('[AppCheck] Inicializado correctamente en cliente web.');
  } catch (err) {
    console.warn('[AppCheck] Advertencia al inicializar App Check:', err);
  }
}

/**
 * GUÍA DE CONFIGURACIÓN NATIVA PARA REACT NATIVE (ANDROID / IOS)
 *
 * Para builds nativos (Expo prebuild / EAS Build con @react-native-firebase):
 *
 * 1. Instalar librerías nativas:
 *    npx expo install @react-native-firebase/app @react-native-firebase/app-check
 *
 * 2. Registrar proveedores en App.tsx antes de cualquier llamada a Firestore/Functions:
 *
 * ```typescript
 * import appCheck from '@react-native-firebase/app-check';
 *
 * export async function setupNativeAppCheck() {
 *   const rnAppCheck = appCheck();
 *   const provider = rnAppCheck.newReactNativeFirebaseAppCheckProvider();
 *   provider.configure({
 *     android: {
 *       provider: __DEV__ ? 'debug' : 'playIntegrity',
 *       debugToken: process.env.EXPO_PUBLIC_APPCHECK_DEBUG_TOKEN,
 *     },
 *     apple: {
 *       provider: __DEV__ ? 'debug' : 'appAttestWithDeviceCheckFallback',
 *       debugToken: process.env.EXPO_PUBLIC_APPCHECK_DEBUG_TOKEN,
 *     },
 *   });
 *
 *   await rnAppCheck.initializeAppCheck({
 *     provider,
 *     isTokenAutoRefreshEnabled: true,
 *   });
 * }
 * ```
 */
