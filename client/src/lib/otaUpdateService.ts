import { AppState, AppStateStatus, Platform } from 'react-native';

const CHECK_THROTTLE_MS = 2 * 60 * 1000; // 2 minutos entre comprobaciones al volver del segundo plano
let lastCheckAt = 0;
let isChecking = false;

/**
 * Comprueba si existe una nueva actualización OTA publicada en Vercel
 * (`https://pronounceit-sand.vercel.app/api/ota/manifest`), la descarga en segundo plano
 * y recarga el bundle JS automáticamente sin necesidad de reinstalar el APK.
 */
export async function checkAndApplyOtaUpdate(options: { force?: boolean } = {}): Promise<boolean> {
  if (Platform.OS === 'web' || __DEV__) {
    return false;
  }

  const now = Date.now();
  if (!options.force && (isChecking || now - lastCheckAt < CHECK_THROTTLE_MS)) {
    return false;
  }

  isChecking = true;
  lastCheckAt = now;

  try {
    const Updates = await import('expo-updates');
    if (!Updates?.isEnabled) {
      return false;
    }

    const update = await Updates.checkForUpdateAsync();
    if (!update.isAvailable) {
      return false;
    }

    console.info('[OTA] Nueva actualización detectada. Descargando paquete en segundo plano...');
    const fetched = await Updates.fetchUpdateAsync();
    if (fetched.isNew) {
      console.info('[OTA] Actualización descargada correctamente. Aplicando cambios...');
      await Updates.reloadAsync();
      return true;
    }
  } catch (err) {
    // Nunca interrumpir la app si el dispositivo está offline o el servidor OTA no responde
    console.warn('[OTA] Comprobación OTA omitida:', err);
  } finally {
    isChecking = false;
  }

  return false;
}

/**
 * Registra el comprobador automático OTA al iniciar la app y cada vez que vuelve a primer plano.
 */
export function initOtaAutoUpdater(): () => void {
  if (Platform.OS === 'web' || __DEV__) {
    return () => {};
  }

  // Comprobación inicial poco después de arrancar (por si la descarga excedió launchWaitMs)
  const initialTimer = setTimeout(() => {
    checkAndApplyOtaUpdate({ force: true }).catch(() => {});
  }, 4000);

  let currentState: AppStateStatus = AppState.currentState;
  const subscription = AppState.addEventListener('change', (nextState) => {
    if ((currentState === 'background' || currentState === 'inactive') && nextState === 'active') {
      checkAndApplyOtaUpdate().catch(() => {});
    }
    currentState = nextState;
  });

  return () => {
    clearTimeout(initialTimer);
    subscription.remove();
  };
}
