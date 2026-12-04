import { appStorage } from './storage';
import { initializeApp, getApps, getApp, FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithEmailAndPassword,
  createUserWithEmailAndPassword,
  signOut as fbSignOut,
  onAuthStateChanged,
  updateProfile as fbUpdateProfile,
  updatePassword as fbUpdatePassword,
  EmailAuthProvider,
  reauthenticateWithCredential,
  sendPasswordResetEmail,
  deleteUser,
  User,
  Auth,
} from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  writeBatch,
  query,
  where,
  onSnapshot,
  Unsubscribe,
  Firestore,
} from 'firebase/firestore';
import { FirebaseConfig, UserProfile, WordItem, CategoryItem } from '../types';
import { StoredTestItem } from './testHistoryStore';
import { backendApi } from './apiClient';
import { normalizePartOfSpeech } from './dictionaryService';
import { deduplicateCategories } from './categoryUtils';
import { initializeClientAppCheck } from './appCheckService';
import { deleteUserAccountSecurely } from './functionsService';

export interface WelcomeEmailNotice {
  to: string;
  subject: string;
  tempPassword?: string;
  html?: string;
  sentAt?: string;
  username?: string;
  [key: string]: any;
}

export interface StoredAccount {
  id: string;
  email: string;
  username: string;
  password?: string;
  createdAt?: string;
  fullName?: string;
  full_name?: string;
  avatarUrl?: string;
  mustChangePassword?: boolean;
  must_change_password?: boolean;
  nativeLanguage?: string;
  native_language?: string;
  targetLanguage?: string;
  target_language?: string;
  learningLanguage?: string;
  learningLanguages?: string[];
  learning_languages?: string[];
  [key: string]: any;
}

const STORAGE_KEY_FIREBASE_CONFIG = 'pronounceit_firebase_config_v1';
const STORAGE_KEY_FIREBASE_USER = 'pronounceit_firebase_user_v1';

// ==========================================
// RESILIENT ASSET STORAGE (INDEXEDDB)
// Guarantees profile photo is NEVER lost across reloads or logins
// ==========================================
const IDB_NAME = 'pronounceit_db';
const IDB_STORE = 'avatars';

function getIDB(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || !window.indexedDB) return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      const req = window.indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbSaveAvatar(key: string, dataUrl: string): Promise<void> {
  if (!key || !dataUrl) return;
  const db = await getIDB();
  if (!db) return;
  try {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(dataUrl, key.toLowerCase());
  } catch {}
}

export async function idbGetAvatar(key: string): Promise<string | null> {
  if (!key) return null;
  const db = await getIDB();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(key.toLowerCase());
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

class FirebaseService {
  private app: FirebaseApp | null = null;
  private auth: Auth | null = null;
  private db: Firestore | null = null;
  private currentUser: UserProfile | null = null;
  private listeners: Array<(user: UserProfile | null) => void> = [];
  private isConnected = false;

  constructor() {
    this.init();
  }

  private persistCurrentUser() {
    if (!this.currentUser) {
      appStorage.removeItem(STORAGE_KEY_FIREBASE_USER);
      return;
    }
    try {
      appStorage.setItem(STORAGE_KEY_FIREBASE_USER, JSON.stringify(this.currentUser));
    } catch (e) {
      console.warn('[FirebaseClient] localStorage quota exceeded, saving light user:', e);
      try {
        const lightUser = { ...this.currentUser, avatar_url: undefined };
        appStorage.setItem(STORAGE_KEY_FIREBASE_USER, JSON.stringify(lightUser));
      } catch {}
    }
    if (this.currentUser.avatar_url) {
      this.saveAvatar(this.currentUser.id, this.currentUser.avatar_url, this.currentUser.username, this.currentUser.email);
    }
  }

  private getStoredConfig(): FirebaseConfig | null {
    try {
      const stored = appStorage.getItem(STORAGE_KEY_FIREBASE_CONFIG);
      if (stored) {
        return JSON.parse(stored);
      }
    } catch {
      // ignore
    }
    return null;
  }

  public getConfig(): FirebaseConfig {
    const stored = this.getStoredConfig();
    // Nota de seguridad (Firebase Client SDK): estos identificadores son públicos por diseño
    // (la seguridad recae en Firebase Auth, Firestore Security Rules y App Check, nunca en ocultarlos).
    // Las variables EXPO_PUBLIC_FIREBASE_* / VITE_FIREBASE_* tienen prioridad si están definidas.
    return {
      apiKey:
        stored?.apiKey ||
        process.env.EXPO_PUBLIC_FIREBASE_API_KEY ||
        process.env.VITE_FIREBASE_API_KEY ||
        'AIzaSyAfb-y-x0a2q8kRN5FJ9-PvsjKUjeuE208',
      authDomain:
        stored?.authDomain ||
        process.env.EXPO_PUBLIC_FIREBASE_AUTH_DOMAIN ||
        process.env.VITE_FIREBASE_AUTH_DOMAIN ||
        'pronounceit-56fe6.firebaseapp.com',
      projectId:
        stored?.projectId ||
        process.env.EXPO_PUBLIC_FIREBASE_PROJECT_ID ||
        process.env.VITE_FIREBASE_PROJECT_ID ||
        'pronounceit-56fe6',
      storageBucket:
        stored?.storageBucket ||
        process.env.EXPO_PUBLIC_FIREBASE_STORAGE_BUCKET ||
        process.env.VITE_FIREBASE_STORAGE_BUCKET ||
        'pronounceit-56fe6.firebasestorage.app',
      messagingSenderId:
        stored?.messagingSenderId ||
        process.env.EXPO_PUBLIC_FIREBASE_MESSAGING_SENDER_ID ||
        process.env.VITE_FIREBASE_MESSAGING_SENDER_ID ||
        '535336392107',
      appId:
        stored?.appId ||
        process.env.EXPO_PUBLIC_FIREBASE_APP_ID ||
        process.env.VITE_FIREBASE_APP_ID ||
        '1:535336392107:web:1a1a0e6ab9244e362f2eee',
      isConnected: this.isConnected,
    };
  }

  public isConfigured(): boolean {
    const cfg = this.getConfig();
    return Boolean(cfg.apiKey && cfg.projectId && cfg.appId);
  }

  public isFirebaseConnected(): boolean {
    return this.isConnected;
  }

  private init() {
    // 1. Synchronously restore cached user (purge demo users)
    try {
      const cached = appStorage.getItem(STORAGE_KEY_FIREBASE_USER);
      if (cached) {
        const u = JSON.parse(cached);
        if (
          u.id === 'usr-alex-gorbatow' ||
          u.username?.toLowerCase() === 'alexgorbatow' ||
          u.email?.toLowerCase() === 'alexgorbatow@yandex.ru' ||
          u.id === 'demo-user-1'
        ) {
          appStorage.removeItem(STORAGE_KEY_FIREBASE_USER);
          appStorage.removeItem('pronounceit_saved_email');
          appStorage.removeItem('pronounceit_saved_username');
          this.currentUser = null;
        } else {
          this.currentUser = u;
        }
      }
    } catch {
      // ignore
    }

    // Clean registered accounts store from demo accounts
    try {
      const accounts = this.getStoredAccounts();
      const filtered = accounts.filter(
        (a) =>
          a.id !== 'usr-alex-gorbatow' &&
          a.username.toLowerCase() !== 'alexgorbatow' &&
          a.email.toLowerCase() !== 'alexgorbatow@yandex.ru' &&
          a.id !== 'demo-user-1'
      );
      if (filtered.length !== accounts.length) {
        this.saveStoredAccounts(filtered);
      }
    } catch {}

    // 2. Synchronously ensure avatar is restored from all persistent stores
    const savedAvatar = this.getSavedAvatar(this.currentUser?.id, this.currentUser?.username, this.currentUser?.email);
    if (savedAvatar) {
      if (this.currentUser) {
        this.currentUser.avatar_url = savedAvatar;
      }
    }

    // 3. Asynchronously recover from IndexedDB if localStorage was missing or quota-limited
    idbGetAvatar('current_avatar').then((idbAvatar) => {
      const bestAvatar = idbAvatar || savedAvatar;
      if (bestAvatar && this.currentUser && (!this.currentUser.avatar_url || this.currentUser.avatar_url !== bestAvatar)) {
        this.currentUser.avatar_url = bestAvatar;
        this.persistCurrentUser();
        this.notify();
      }
    }).catch(() => {});

    const cfg = this.getConfig();
    if (cfg.apiKey && cfg.projectId && cfg.appId) {
      try {
        if (getApps().length === 0) {
          this.app = initializeApp({
            apiKey: cfg.apiKey,
            authDomain: cfg.authDomain,
            projectId: cfg.projectId,
            storageBucket: cfg.storageBucket,
            messagingSenderId: cfg.messagingSenderId,
            appId: cfg.appId,
          });
        } else {
          this.app = getApp();
        }

        this.auth = getAuth(this.app);
        this.db = getFirestore(this.app);
        this.isConnected = true;

        // Inicializar Firebase App Check (Web reCAPTCHA Enterprise; nativo en appCheckService.ts)
        initializeClientAppCheck(this.app).catch(() => {});

        // Purgar cualquier contraseña legacy guardada en almacenamiento local
        appStorage.removeItem('pronounceit_saved_password');

        onAuthStateChanged(this.auth, (user) => {
          this.handleAuthStateChange(user);
        });
      } catch (err) {
        console.warn('[Firebase] Error de inicialización:', err);
        this.isConnected = false;
      }
    }
  }

  private handleAuthStateChange(user: User | null) {
    if (user) {
      // CRITICAL FIX: NEVER wipe an existing avatar!
      // Prioritize existing avatar in memory, local storage, or IndexedDB over null user.photoURL
      const existingAvatar =
        this.currentUser?.avatar_url ||
        this.getSavedAvatar(user.uid, user.email?.split('@')[0], user.email || undefined) ||
        this.getSavedAvatar();

      const currentFullName = this.currentUser?.full_name;
      const currentUsername = this.currentUser?.username;

      this.currentUser = {
        ...this.currentUser,
        id: user.uid,
        email: user.email || this.currentUser?.email || 'usuario@firebase.com',
        full_name: (currentFullName && currentFullName !== 'Usuario PronounceIt')
          ? currentFullName
          : (user.displayName || user.email?.split('@')[0] || 'Usuario PronounceIt'),
        username: (currentUsername && currentUsername !== 'usuario')
          ? currentUsername
          : (user.email?.split('@')[0] || 'usuario'),
        avatar_url: existingAvatar || (user.photoURL?.startsWith('http') ? user.photoURL : undefined),
        role: this.currentUser?.role || 'user',
      };

      if (existingAvatar) {
        this.saveAvatar(user.uid, existingAvatar, this.currentUser.username, this.currentUser.email);
      }

      this.persistCurrentUser();
      this.notify();
    }
  }

  public async setConfig(newConfig: Partial<FirebaseConfig>): Promise<{ success: boolean; message: string }> {
    try {
      const fullConfig: FirebaseConfig = {
        apiKey: newConfig.apiKey?.trim() || '',
        authDomain: newConfig.authDomain?.trim() || '',
        projectId: newConfig.projectId?.trim() || '',
        storageBucket: newConfig.storageBucket?.trim() || '',
        messagingSenderId: newConfig.messagingSenderId?.trim() || '',
        appId: newConfig.appId?.trim() || '',
      };

      if (!fullConfig.apiKey || !fullConfig.projectId || !fullConfig.appId) {
        return { success: false, message: 'apiKey, projectId y appId son campos requeridos.' };
      }

      appStorage.setItem(STORAGE_KEY_FIREBASE_CONFIG, JSON.stringify(fullConfig));

      // Re-initialize
      try {
        this.app = initializeApp(
          {
            apiKey: fullConfig.apiKey,
            authDomain: fullConfig.authDomain,
            projectId: fullConfig.projectId,
            storageBucket: fullConfig.storageBucket,
            messagingSenderId: fullConfig.messagingSenderId,
            appId: fullConfig.appId,
          },
          'pronounceit-app-' + Date.now()
        );
        this.auth = getAuth(this.app);
        this.db = getFirestore(this.app);
        this.isConnected = true;

        initializeClientAppCheck(this.app).catch(() => {});

        onAuthStateChanged(this.auth, (user) => {
          this.handleAuthStateChange(user);
        });

        return { success: true, message: 'Firebase configurado y conectado correctamente.' };
      } catch (err: any) {
        return { success: false, message: `Error al inicializar Firebase: ${err.message}` };
      }
    } catch (e: any) {
      return { success: false, message: e.message || 'Error desconocido al configurar Firebase.' };
    }
  }

  public getCurrentUser(): UserProfile | null {
    if (this.currentUser && !this.currentUser.avatar_url) {
      const saved = this.getSavedAvatar(this.currentUser.id, this.currentUser.username, this.currentUser.email);
      if (saved) {
        this.currentUser.avatar_url = saved;
      }
    }
    return this.currentUser;
  }

  public async initFromStorage(): Promise<void> {
    await appStorage.init();
    try {
      const cached = appStorage.getItem(STORAGE_KEY_FIREBASE_USER);
      if (cached) {
        const u = JSON.parse(cached);
        if (
          u &&
          u.id !== 'usr-alex-gorbatow' &&
          u.username?.toLowerCase() !== 'alexgorbatow' &&
          u.email?.toLowerCase() !== 'alexgorbatow@yandex.ru' &&
          u.id !== 'demo-user-1'
        ) {
          this.currentUser = u;
          const savedAvatar = this.getSavedAvatar(u.id, u.username, u.email);
          if (savedAvatar) {
            this.currentUser.avatar_url = savedAvatar;
          }
          this.notify();
        }
      }
    } catch {}
  }

  public continueOffline(): UserProfile {
    const existing = this.currentUser;
    if (existing && existing.id.startsWith('offline_')) {
      return existing;
    }
    const profile: UserProfile = {
      id: `offline_${Date.now()}`,
      email: 'offline@pronounceit.app',
      full_name: 'Usuario Offline',
      username: 'usuario_offline',
      role: 'user',
      created_at: new Date().toISOString(),
    };
    this.currentUser = profile;
    appStorage.setItem(STORAGE_KEY_FIREBASE_USER, JSON.stringify(profile));
    this.notify();
    return profile;
  }

  public isOfflineMode(): boolean {
    return Boolean(this.currentUser?.id?.startsWith('offline_'));
  }

  public subscribe(callback: (user: UserProfile | null) => void): () => void {
    this.listeners.push(callback);
    callback(this.currentUser);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== callback);
    };
  }

  private notify() {
    this.listeners.forEach((l) => l(this.currentUser));
  }

  private getStoredAccounts(): StoredAccount[] {
    try {
      const raw = appStorage.getItem('pronounceit_registered_accounts_v1');
      return raw ? JSON.parse(raw) : [];
    } catch {
      return [];
    }
  }

  private saveStoredAccounts(accounts: StoredAccount[]) {
    // Seguridad: jamás persistir contraseñas en texto plano en almacenamiento local
    const sanitized = accounts.map(({ password: _stripped, ...safe }) => safe);
    appStorage.setItem('pronounceit_registered_accounts_v1', JSON.stringify(sanitized));
  }

  /**
   * Obsoleto por seguridad: las credenciales se gestionan exclusivamente vía Firebase Auth / JWT.
   */
  public async syncLocalAccountsToCloud(): Promise<void> {
    return;
  }

  public getSavedAvatar(userId?: string, username?: string, email?: string): string | undefined {
    try {
      const keys = [
        userId ? `pronounceit_avatar_${userId}` : null,
        username ? `pronounceit_avatar_${username.toLowerCase()}` : null,
        email ? `pronounceit_avatar_${email.toLowerCase()}` : null,
        'pronounceit_last_avatar',
      ].filter(Boolean) as string[];

      for (const k of keys) {
        const val = appStorage.getItem(k);
        if (val && (val.startsWith('data:image') || val.startsWith('http'))) {
          return val;
        }
      }

      // Check registered accounts
      const accounts = this.getStoredAccounts();
      const match = accounts.find(
        (a) =>
          (userId && a.id === userId) ||
          (username && a.username.toLowerCase() === username.toLowerCase()) ||
          (email && a.email.toLowerCase() === email.toLowerCase())
      );
      if (match?.avatarUrl && (match.avatarUrl.startsWith('data:image') || match.avatarUrl.startsWith('http'))) {
        return match.avatarUrl;
      }
    } catch {}
    return undefined;
  }

  public saveAvatar(userId?: string, avatarUrl?: string, username?: string, email?: string) {
    if (!avatarUrl) return;
    try {
      if (userId) appStorage.setItem(`pronounceit_avatar_${userId}`, avatarUrl);
      if (username) appStorage.setItem(`pronounceit_avatar_${username.toLowerCase()}`, avatarUrl);
      if (email) appStorage.setItem(`pronounceit_avatar_${email.toLowerCase()}`, avatarUrl);
      appStorage.setItem('pronounceit_last_avatar', avatarUrl);
    } catch (e) {
      console.warn('[FirebaseClient] localStorage setItem in saveAvatar failed (quota?):', e);
    }

    // Always also persist to IndexedDB
    idbSaveAvatar('current_avatar', avatarUrl);
    idbSaveAvatar('last_avatar', avatarUrl);
    if (userId) idbSaveAvatar(`avatar_${userId}`, avatarUrl);
    if (username) idbSaveAvatar(`avatar_${username}`, avatarUrl);
    if (email) idbSaveAvatar(`avatar_${email}`, avatarUrl);
  }

  // ==========================================
  // AUTH OPERATIONS (FIREBASE AUTH + JWT)
  // ==========================================
  public async signIn(
    emailOrUsername: string,
    password: string
  ): Promise<{ success: boolean; message?: string; mustChangePassword?: boolean; user?: UserProfile }> {
    const rawInput = (emailOrUsername || '').trim();
    const input = rawInput.toLowerCase();
    const cleanPass = (password || '').trim();
    if (!input || !cleanPass) {
      return { success: false, message: 'Por favor ingresa tu correo/usuario y contraseña.' };
    }

    // 1. Autenticación principal vía Firebase Auth (cuando el identificador es un correo válido)
    if (this.auth && input.includes('@')) {
      try {
        const credential = await signInWithEmailAndPassword(this.auth, input, cleanPass);
        const fbUser = credential.user;
        let docData: Record<string, any> = {};

        if (this.db) {
          try {
            const uSnap = await getDoc(doc(this.db, 'users', fbUser.uid));
            if (uSnap.exists()) {
              docData = uSnap.data() || {};
            }
          } catch (err) {
            console.warn('[FirebaseClient] Aviso leyendo perfil en Firestore:', err);
          }
        }

        const resolvedUsername =
          docData.username || fbUser.displayName || fbUser.email?.split('@')[0] || 'usuario';
        const resolvedAvatar =
          docData.avatar_url ||
          this.getSavedAvatar(fbUser.uid, resolvedUsername, fbUser.email || input) ||
          (fbUser.photoURL?.startsWith('http') ? fbUser.photoURL : undefined);

        const profile: UserProfile = {
          id: fbUser.uid,
          email: fbUser.email || input,
          full_name: docData.full_name || fbUser.displayName || resolvedUsername,
          username: resolvedUsername,
          must_change_password: Boolean(docData.must_change_password),
          avatar_url: resolvedAvatar,
          role: docData.role || 'user',
          created_at: docData.created_at || fbUser.metadata.creationTime || new Date().toISOString(),
          native_language: docData.native_language || 'es',
          target_language: docData.target_language || 'en',
          learning_languages: docData.learning_languages || [docData.target_language || 'en'],
        };

        this.currentUser = profile;
        this.persistCurrentUser();
        this.notify();

        // Sincronizar token JWT en segundo plano con el backend Express si está disponible
        backendApi.login(profile.email, cleanPass).catch(() => {});

        return {
          success: true,
          mustChangePassword: Boolean(profile.must_change_password),
          user: profile,
        };
      } catch (fbErr: any) {
        const code = String(fbErr?.code || '');
        if (
          code === 'auth/wrong-password' ||
          code === 'auth/invalid-credential' ||
          code === 'auth/invalid-login-credentials'
        ) {
          // Intentar fallback al backend Express antes de rechazar (para usuarios legacy no migrados)
          console.info('[FirebaseAuth] Credenciales no encontradas en Firebase Auth, verificando backend...');
        } else if (code === 'auth/too-many-requests') {
          return {
            success: false,
            message: 'Demasiados intentos fallidos. Espera unos minutos antes de volver a intentarlo.',
          };
        } else {
          console.warn('[FirebaseAuth] Error en signInWithEmailAndPassword:', code || fbErr?.message);
        }
      }
    }

    // 2. Autenticación mediante Backend Express (soporta login por username o cuentas legacy con bcrypt)
    try {
      const serverAuth = await backendApi.login(input, cleanPass);
      if (serverAuth && serverAuth.success && serverAuth.user) {
        const sUser = serverAuth.user;
        const mustChange = Boolean(serverAuth.mustChangePassword || sUser.must_change_password);

        const profile: UserProfile = {
          id: sUser.id,
          email: sUser.email,
          full_name: sUser.username,
          username: sUser.username,
          must_change_password: mustChange,
          avatar_url: sUser.avatar_url || this.getSavedAvatar(sUser.id, sUser.username, sUser.email),
          role: 'user',
          created_at: sUser.created_at,
        };

        this.currentUser = profile;
        this.persistCurrentUser();
        this.notify();

        return {
          success: true,
          mustChangePassword: mustChange,
          user: profile,
        };
      }
    } catch (err) {
      console.warn('[FirebaseClient] Error consultando backendApi.login:', err);
    }

    // 3. Migración segura de cuentas previas (Firestore legacy -> Firebase Auth)
    // Solo permite acceso con coincidencia exacta de contraseña (sin atajos ni contraseñas maestras).
    if (this.db) {
      try {
        const normInput = input.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
        let legacyAccount: StoredAccount | null = null;

        const directSnap = await getDoc(doc(this.db, 'accounts', input));
        if (directSnap.exists()) {
          legacyAccount = directSnap.data() as StoredAccount;
        } else if (normInput !== input) {
          const normSnap = await getDoc(doc(this.db, 'accounts', normInput));
          if (normSnap.exists()) {
            legacyAccount = normSnap.data() as StoredAccount;
          }
        }

        if (!legacyAccount) {
          const emailDocs = await getDocs(
            query(collection(this.db, 'accounts'), where('email', '==', input))
          );
          if (!emailDocs.empty) {
            legacyAccount = emailDocs.docs[0].data() as StoredAccount;
          }
        }

        if (!legacyAccount) {
          const userDocs = await getDocs(
            query(collection(this.db, 'accounts'), where('username', '==', rawInput))
          );
          if (!userDocs.empty) {
            legacyAccount = userDocs.docs[0].data() as StoredAccount;
          }
        }

        if (legacyAccount && legacyAccount.email) {
          const legacyEmail = legacyAccount.email.trim().toLowerCase();

          // 3a. Si el usuario inició sesión por nombre de usuario pero ya existe en Firebase Auth
          if (this.auth && !input.includes('@') && legacyEmail.includes('@')) {
            try {
              const fbCred = await signInWithEmailAndPassword(this.auth, legacyEmail, cleanPass);
              const fbUser = fbCred.user;
              const uSnap = await getDoc(doc(this.db, 'users', fbUser.uid)).catch(() => null);
              const docData = uSnap?.exists() ? uSnap.data() || {} : {};
              const resolvedUsername =
                docData.username || legacyAccount.username || fbUser.displayName || legacyEmail.split('@')[0];

              const profile: UserProfile = {
                id: fbUser.uid,
                email: fbUser.email || legacyEmail,
                full_name: docData.full_name || legacyAccount.fullName || resolvedUsername,
                username: resolvedUsername,
                must_change_password: Boolean(docData.must_change_password),
                avatar_url:
                  docData.avatar_url ||
                  legacyAccount.avatarUrl ||
                  this.getSavedAvatar(fbUser.uid, resolvedUsername, legacyEmail),
                role: docData.role || 'user',
                created_at: docData.created_at || legacyAccount.createdAt || new Date().toISOString(),
                native_language: docData.native_language || legacyAccount.nativeLanguage || 'es',
                target_language: docData.target_language || legacyAccount.targetLanguage || 'en',
                learning_languages: docData.learning_languages ||
                  legacyAccount.learningLanguages || [docData.target_language || 'en'],
              };

              this.currentUser = profile;
              this.persistCurrentUser();
              this.notify();
              backendApi.login(legacyEmail, cleanPass).catch(() => {});

              return {
                success: true,
                mustChangePassword: Boolean(profile.must_change_password),
                user: profile,
              };
            } catch {
              // Continuar a verificación legacy si aún no existía en Firebase Auth
            }
          }

          // 3b. Verificación estricta de contraseña legacy y migración transparente a Firebase Auth
          if (typeof legacyAccount.password === 'string' && legacyAccount.password === cleanPass) {
            let finalUserId = legacyAccount.id || legacyEmail;
            const resolvedUsername = legacyAccount.username || legacyEmail.split('@')[0] || 'usuario';
            const resolvedFullName = legacyAccount.fullName || legacyAccount.full_name || resolvedUsername;

            // Migrar a Firebase Auth para que futuras sesiones y correos de recuperación funcionen nativamente
            if (this.auth && legacyEmail.includes('@') && cleanPass.length >= 6) {
              try {
                const createdCred = await createUserWithEmailAndPassword(this.auth, legacyEmail, cleanPass);
                const newUid = createdCred.user.uid;
                await fbUpdateProfile(createdCred.user, { displayName: resolvedUsername }).catch(() => {});

                // Copiar palabras e historial previos al nuevo UID si el ID cambió
                if (legacyAccount.id && legacyAccount.id !== newUid) {
                  try {
                    const oldWords = await getDocs(collection(this.db, 'users', legacyAccount.id, 'words'));
                    if (!oldWords.empty) {
                      const batch = writeBatch(this.db);
                      oldWords.forEach((d) => {
                        batch.set(doc(this.db!, 'users', newUid, 'words', d.id), d.data(), { merge: true });
                      });
                      await batch.commit();
                    }
                    const oldTests = await getDocs(collection(this.db, 'users', legacyAccount.id, 'test_history'));
                    if (!oldTests.empty) {
                      const batch = writeBatch(this.db);
                      oldTests.forEach((d) => {
                        batch.set(doc(this.db!, 'users', newUid, 'test_history', d.id), d.data(), { merge: true });
                      });
                      await batch.commit();
                    }
                  } catch (copyErr) {
                    console.warn('[Migration] Aviso copiando datos legacy al nuevo UID:', copyErr);
                  }
                }

                finalUserId = newUid;
                await setDoc(
                  doc(this.db, 'users', newUid),
                  {
                    id: newUid,
                    email: legacyEmail,
                    username: resolvedUsername,
                    full_name: resolvedFullName,
                    avatar_url: legacyAccount.avatarUrl || null,
                    role: 'user',
                    must_change_password: Boolean(legacyAccount.mustChangePassword || legacyAccount.must_change_password),
                    native_language: legacyAccount.nativeLanguage || legacyAccount.native_language || 'es',
                    target_language: legacyAccount.targetLanguage || legacyAccount.target_language || 'en',
                    learning_languages: legacyAccount.learningLanguages ||
                      legacyAccount.learning_languages || [legacyAccount.targetLanguage || 'en'],
                    created_at: legacyAccount.createdAt || new Date().toISOString(),
                    updated_at: new Date().toISOString(),
                  },
                  { merge: true }
                ).catch(() => {});
              } catch (migErr: any) {
                console.warn('[Migration] Aviso migrando cuenta a Firebase Auth:', migErr?.code || migErr?.message);
              }
            }

            const profile: UserProfile = {
              id: finalUserId,
              email: legacyEmail,
              full_name: resolvedFullName,
              username: resolvedUsername,
              must_change_password: Boolean(legacyAccount.mustChangePassword || legacyAccount.must_change_password),
              avatar_url:
                legacyAccount.avatarUrl ||
                this.getSavedAvatar(finalUserId, resolvedUsername, legacyEmail) ||
                this.getSavedAvatar(legacyAccount.id, resolvedUsername, legacyEmail),
              role: 'user',
              created_at: legacyAccount.createdAt || new Date().toISOString(),
              native_language: legacyAccount.nativeLanguage || legacyAccount.native_language || 'es',
              target_language: legacyAccount.targetLanguage || legacyAccount.target_language || 'en',
              learning_languages: legacyAccount.learningLanguages ||
                legacyAccount.learning_languages || [legacyAccount.targetLanguage || 'en'],
            };

            this.currentUser = profile;
            this.persistCurrentUser();
            this.notify();
            backendApi.login(legacyEmail, cleanPass).catch(() => {});

            return {
              success: true,
              mustChangePassword: Boolean(profile.must_change_password),
              user: profile,
            };
          }

          return {
            success: false,
            message: 'Contraseña incorrecta. Verifica tu clave o usa "¿Olvidaste tu contraseña?".',
          };
        }
      } catch (legacyErr) {
        console.warn('[FirebaseClient] Aviso verificando cuenta legacy:', legacyErr);
      }
    }

    return {
      success: false,
      message: 'Correo/usuario o contraseña incorrectos. Verifica tus datos o regístrate.',
    };
  }

  public async signUpWithStandardPassword(
    email: string,
    username: string,
    password?: string,
    nativeLanguage: string = 'es',
    targetLanguage: string = 'en'
  ): Promise<{
    success: boolean;
    message?: string;
    emailNotice?: WelcomeEmailNotice;
    welcomeEmailNotice?: WelcomeEmailNotice;
    user?: UserProfile;
    userId?: string;
  }> {
    const cleanEmail = (email || '').trim().toLowerCase();
    const cleanUsername = (username || '').trim();
    const cleanPass = (password || '').trim();

    if (!cleanEmail || !cleanEmail.includes('@') || !cleanUsername) {
      return { success: false, message: 'Un correo electrónico válido y un nombre de usuario son obligatorios.' };
    }

    if (cleanPass.length < 6) {
      return { success: false, message: 'La contraseña debe tener al menos 6 caracteres.' };
    }

    const cleanNative = (nativeLanguage || 'es').trim();
    const cleanTarget = (targetLanguage || 'en').trim();
    const nowIso = new Date().toISOString();

    let userId = '';

    // 1. Registro principal en Firebase Auth
    if (this.auth) {
      try {
        const credential = await createUserWithEmailAndPassword(this.auth, cleanEmail, cleanPass);
        userId = credential.user.uid;
        await fbUpdateProfile(credential.user, { displayName: cleanUsername }).catch(() => {});

        if (this.db) {
          await setDoc(
            doc(this.db, 'users', userId),
            {
              id: userId,
              email: cleanEmail,
              username: cleanUsername,
              full_name: cleanUsername,
              role: 'user',
              categories: [],
              must_change_password: false,
              native_language: cleanNative,
              target_language: cleanTarget,
              learning_languages: [cleanTarget],
              created_at: nowIso,
              updated_at: nowIso,
            },
            { merge: true }
          );
        }
      } catch (fbErr: any) {
        const code = String(fbErr?.code || '');
        if (code === 'auth/email-already-in-use') {
          return {
            success: false,
            message: 'Ya existe una cuenta registrada con este correo electrónico. Selecciona "Iniciar Sesión".',
          };
        }
        if (code === 'auth/weak-password') {
          return {
            success: false,
            message: 'La contraseña es demasiado débil. Usa al menos 6 caracteres.',
          };
        }
        if (code === 'auth/invalid-email') {
          return {
            success: false,
            message: 'El formato del correo electrónico no es válido.',
          };
        }
        console.warn('[FirebaseAuth] Error en createUserWithEmailAndPassword:', code || fbErr?.message);
      }
    }

    // 2. Sincronización con backend Express (hash bcrypt + email de bienvenida)
    try {
      const regRes = await backendApi.register(cleanEmail, cleanUsername, cleanPass);
      if (!userId && regRes?.success && regRes?.user?.id) {
        userId = regRes.user.id;
      } else if (!userId && regRes?.error) {
        return { success: false, message: regRes.error };
      }
    } catch (backendErr) {
      console.warn('[FirebaseClient] Aviso al registrar en backend central:', backendErr);
    }

    if (!userId) {
      return {
        success: false,
        message: 'No se pudo crear la cuenta en este momento. Verifica tu conexión e inténtalo de nuevo.',
      };
    }

    // 3. Inicializar almacenamiento local limpio para el nuevo usuario (sin guardar contraseñas)
    try {
      appStorage.setItem(`pronounceit_vocab_words_u_${userId}`, JSON.stringify([]));
      appStorage.setItem(`pronounceit_user_categories_u_${userId}`, JSON.stringify([]));
      appStorage.setItem(`pronounceit_test_history_u_${userId}`, JSON.stringify([]));
      appStorage.setItem('pronounceit_current_native_lang', cleanNative);
      appStorage.setItem('pronounceit_current_target_lang', cleanTarget);
      appStorage.setItem('pronounceit_learning_languages', JSON.stringify([cleanTarget]));
    } catch {}

    const userProfile: UserProfile = {
      id: userId,
      email: cleanEmail,
      full_name: cleanUsername,
      username: cleanUsername,
      must_change_password: false,
      role: 'user',
      created_at: nowIso,
      native_language: cleanNative,
      target_language: cleanTarget,
      learning_languages: [cleanTarget],
    };

    const emailNotice: WelcomeEmailNotice = {
      to: cleanEmail,
      username: cleanUsername,
      subject: '🎉 ¡Bienvenido a PronounceIt! Tu cuenta está lista',
      sentAt: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
    };

    this.currentUser = userProfile;
    this.persistCurrentUser();
    this.notify();

    return {
      success: true,
      message: `Cuenta creada con éxito. ¡Bienvenido, ${cleanUsername}!`,
      emailNotice,
      welcomeEmailNotice: emailNotice,
      user: userProfile,
      userId,
    };
  }

  public async updateInitialPassword(
    _emailOrUsername: string,
    newPassword: string,
    currentPassword?: string
  ): Promise<{ success: boolean; emailSent?: boolean; message?: string }> {
    const cleanNew = (newPassword || '').trim();
    if (cleanNew.length < 6) {
      return { success: false, message: 'La nueva contraseña debe tener al menos 6 caracteres.' };
    }

    if (!this.auth?.currentUser && !backendApi.hasToken()) {
      return {
        success: false,
        message: 'Debes iniciar sesión antes de actualizar tu contraseña.',
      };
    }

    let updated = false;
    let emailSent = false;

    if (this.auth?.currentUser) {
      try {
        await fbUpdatePassword(this.auth.currentUser, cleanNew);
        updated = true;
        if (this.db) {
          await setDoc(
            doc(this.db, 'users', this.auth.currentUser.uid),
            {
              must_change_password: false,
              updated_at: new Date().toISOString(),
            },
            { merge: true }
          );
        }
      } catch (err: any) {
        return {
          success: false,
          message:
            err?.code === 'auth/requires-recent-login'
              ? 'Por seguridad, vuelve a iniciar sesión antes de cambiar tu contraseña.'
              : err?.message || 'No se pudo actualizar la contraseña en Firebase Auth.',
        };
      }
    }

    if (backendApi.hasToken()) {
      try {
        const res = await backendApi.changePassword({
          currentPassword,
          newPassword: cleanNew,
        });
        if (res?.success) {
          updated = true;
          emailSent = Boolean(res.emailSent);
        } else if (!updated && res?.error) {
          return { success: false, message: res.error };
        }
      } catch (e) {
        console.warn('backendApi.changePassword error:', e);
      }
    }

    if (!updated) {
      return { success: false, message: 'No se pudo actualizar la contraseña.' };
    }

    // Enviar correo de confirmación si aún no se envió por /api/auth/change-password
    if (!emailSent) {
      try {
        const firebaseIdToken = this.auth?.currentUser
          ? await this.auth.currentUser.getIdToken(true)
          : undefined;
        if (firebaseIdToken || backendApi.hasToken()) {
          const notifyRes = await backendApi.notifyPasswordChanged({
            firebaseIdToken,
            username: this.currentUser?.username,
          });
          emailSent = Boolean(notifyRes?.emailSent);
        }
      } catch (e) {
        console.warn('notifyPasswordChanged warning:', e);
      }
    }

    if (this.currentUser) {
      this.currentUser.must_change_password = false;
      this.persistCurrentUser();
      this.notify();
    }

    return {
      success: true,
      emailSent,
      message: emailSent
        ? 'Contraseña actualizada correctamente. Te hemos enviado un correo de confirmación.'
        : 'Contraseña actualizada correctamente.',
    };
  }

  public async updateUserLanguages(nativeLang: string, targetLang: string): Promise<boolean> {
    if (!this.currentUser) return false;
    const uid = this.auth?.currentUser?.uid || this.currentUser.id;
    this.currentUser.native_language = nativeLang;
    this.currentUser.target_language = targetLang;
    this.persistCurrentUser();
    try {
      appStorage.setItem('pronounceit_current_native_lang', nativeLang);
      appStorage.setItem('pronounceit_current_target_lang', targetLang);
    } catch {}
    if (this.db && this.auth?.currentUser) {
      try {
        await setDoc(
          doc(this.db, 'users', uid),
          {
            native_language: nativeLang,
            target_language: targetLang,
            updated_at: new Date().toISOString(),
          },
          { merge: true }
        );
      } catch (e) {
        console.warn('[FirebaseClient] Error actualizando idiomas en Firestore:', e);
      }
    }
    this.notify();
    return true;
  }

  public async addLearningLanguage(langCode: string): Promise<boolean> {
    const cleanCode = (langCode || 'en').trim().toLowerCase();
    const current = this.currentUser;
    const existing: string[] =
      current?.learning_languages && current.learning_languages.length > 0
        ? [...current.learning_languages]
        : [current?.target_language || 'en'];

    if (!existing.includes(cleanCode)) {
      existing.push(cleanCode);
    }
    return this.switchLearningLanguage(cleanCode, existing);
  }

  public async switchLearningLanguage(targetLang: string, customList?: string[]): Promise<boolean> {
    const cleanTarget = (targetLang || 'en').trim().toLowerCase();
    if (!this.currentUser) {
      try {
        appStorage.setItem('pronounceit_current_target_lang', cleanTarget);
        if (customList) {
          appStorage.setItem('pronounceit_learning_languages', JSON.stringify(customList));
        }
      } catch {}
      this.notify();
      return true;
    }

    const current = this.currentUser;
    const uid = this.auth?.currentUser?.uid || current.id;
    const existing: string[] =
      customList ||
      (current.learning_languages && current.learning_languages.length > 0
        ? [...current.learning_languages]
        : [current.target_language || 'en']);

    if (!existing.includes(cleanTarget)) {
      existing.push(cleanTarget);
    }

    current.target_language = cleanTarget;
    current.learning_languages = existing;
    this.persistCurrentUser();

    try {
      appStorage.setItem('pronounceit_current_target_lang', cleanTarget);
      appStorage.setItem('pronounceit_learning_languages', JSON.stringify(existing));
    } catch {}

    if (this.db && this.auth?.currentUser) {
      try {
        await setDoc(
          doc(this.db, 'users', uid),
          {
            target_language: cleanTarget,
            learning_languages: existing,
            updated_at: new Date().toISOString(),
          },
          { merge: true }
        );
      } catch (e) {
        console.warn('[FirebaseClient] Error guardando cambio de idioma en Firestore:', e);
      }
    }
    this.notify();
    return true;
  }

  public async removeLearningLanguage(langCode: string): Promise<{ success: boolean; nextActiveLang?: string }> {
    const cleanCode = (langCode || '').trim().toLowerCase();
    const current = this.currentUser;
    const existing: string[] =
      current?.learning_languages && current.learning_languages.length > 0
        ? [...current.learning_languages]
        : [current?.target_language || 'en'];

    if (existing.length <= 1) {
      return { success: false };
    }

    const updatedList = existing.filter((l) => l.toLowerCase() !== cleanCode);
    const nextActiveLang =
      current?.target_language?.toLowerCase() === cleanCode
        ? updatedList[0]
        : current?.target_language || updatedList[0];

    if (current) {
      current.learning_languages = updatedList;
      current.target_language = nextActiveLang;
      this.persistCurrentUser();

      const uid = this.auth?.currentUser?.uid || current.id;

      try {
        appStorage.setItem('pronounceit_current_target_lang', nextActiveLang);
        appStorage.setItem('pronounceit_learning_languages', JSON.stringify(updatedList));
      } catch {}

      if (this.db && this.auth?.currentUser) {
        try {
          await setDoc(
            doc(this.db, 'users', uid),
            {
              target_language: nextActiveLang,
              learning_languages: updatedList,
              updated_at: new Date().toISOString(),
            },
            { merge: true }
          );
        } catch (e) {
          console.warn('[FirebaseClient] Error eliminando idioma en Firestore:', e);
        }
      }
      this.notify();
    }
    return { success: true, nextActiveLang };
  }

  public async resetPassword(
    emailOrUsername: string,
    _newPassword?: string
  ): Promise<{ success: boolean; message?: string; tempPassword?: string }> {
    const input = (emailOrUsername || '').trim().toLowerCase();
    if (!input) {
      return { success: false, message: 'Introduce el correo electrónico asociado a tu cuenta.' };
    }

    // 1. Flujo oficial seguro: enlace de restablecimiento vía Firebase Auth (en español)
    if (this.auth && input.includes('@')) {
      try {
        this.auth.languageCode = 'es';
        await sendPasswordResetEmail(this.auth, input);
        return {
          success: true,
          message:
            'Si el correo está registrado, hemos enviado un enlace seguro para restablecer tu contraseña. Revisa tu bandeja de entrada y la carpeta de spam.',
        };
      } catch (err: any) {
        const code = String(err?.code || '');
        if (code === 'auth/invalid-email') {
          return {
            success: false,
            message: 'El formato del correo electrónico no es válido.',
          };
        }
        if (code === 'auth/too-many-requests') {
          return {
            success: false,
            message: 'Demasiadas solicitudes seguidas. Espera unos minutos antes de volver a intentarlo.',
          };
        }
        console.warn('[FirebaseAuth] Aviso en sendPasswordResetEmail:', code || err?.message);
      }
    }

    // 2. Fallback al backend Express (genera clave aleatoria y la envía únicamente por correo SMTP)
    try {
      const res = await backendApi.resetPassword({ emailOrUsername: input });
      if (res?.success) {
        return {
          success: true,
          message:
            res.message ||
            'Si existe una cuenta asociada, hemos enviado instrucciones de restablecimiento a tu correo electrónico.',
        };
      }
      if (res?.error) {
        return { success: false, message: res.error };
      }
    } catch (err) {
      console.warn('[FirebaseClient] Error en backendApi.resetPassword:', err);
      if (!this.auth) {
        return {
          success: false,
          message: 'No se pudo conectar con el servidor para enviar el correo de recuperación. Verifica tu conexión.',
        };
      }
    }

    return {
      success: true,
      message:
        'Si existe una cuenta asociada a ese correo, recibirás instrucciones para restablecer tu contraseña.',
    };
  }

  public async signOut(): Promise<void> {
    if (this.auth) {
      try {
        await fbSignOut(this.auth);
      } catch {
        // ignore
      }
    }
    this.currentUser = null;
    appStorage.removeItem(STORAGE_KEY_FIREBASE_USER);
    appStorage.removeItem('pronounceit_saved_password');
    backendApi.setToken(null);
    this.notify();
  }

  public async deleteAccount(): Promise<{ success: boolean; message?: string }> {
    const user = this.currentUser;
    const targetUserId = this.auth?.currentUser?.uid || user?.id || '';
    const targetEmail = (user?.email || '').trim().toLowerCase();
    const targetUsername = (user?.username || '').trim().toLowerCase();

    // 1. Vía segura prioritaria: Cloud Function v2 con Admin SDK (elimina subcolecciones + Auth)
    let deletedViaCloudFunction = false;
    if (this.auth?.currentUser) {
      try {
        const cfRes = await deleteUserAccountSecurely();
        deletedViaCloudFunction = Boolean(cfRes?.success);
      } catch (e) {
        console.warn('[FirebaseClient] Fallback local/client en deleteAccount:', e);
      }
    }

    // 2. Fallback cliente si la Cloud Function aún no está desplegada
    if (!deletedViaCloudFunction && this.db && this.auth?.currentUser && targetUserId) {
      try {
        const wordsCol = collection(this.db, 'users', targetUserId, 'words');
        const wSnap = await getDocs(wordsCol);
        const testsCol = collection(this.db, 'users', targetUserId, 'test_history');
        const tSnap = await getDocs(testsCol);
        const batch = writeBatch(this.db);
        wSnap.forEach((d) => batch.delete(d.ref));
        tSnap.forEach((d) => batch.delete(d.ref));
        batch.delete(doc(this.db, 'users', targetUserId));
        await batch.commit();
      } catch (e) {
        console.warn('Firestore user docs deletion warning:', e);
      }
      try {
        await deleteUser(this.auth.currentUser);
      } catch (e) {
        console.warn('Firebase deleteUser error (puede requerir re-autenticación):', e);
      }
    }

    // 3. Eliminar usuario, palabras y tests en el Backend Express (protegido con JWT)
    if (backendApi.hasToken()) {
      try {
        await backendApi.deleteAccount(targetUserId, targetEmail, targetUsername);
      } catch (e) {
        console.warn('Backend deleteAccount error:', e);
      }
    }

    // 4. Purga total de almacenamiento local
    try {
      const accounts = this.getStoredAccounts().filter((a) => {
        const aId = a.id;
        const aEmail = (a.email || '').trim().toLowerCase();
        const aUser = (a.username || '').trim().toLowerCase();
        if (targetUserId && aId === targetUserId) return false;
        if (targetEmail && aEmail === targetEmail) return false;
        if (targetUsername && aUser === targetUsername) return false;
        return true;
      });
      this.saveStoredAccounts(accounts);

      appStorage.removeItem(STORAGE_KEY_FIREBASE_USER);
      appStorage.removeItem('pronounceit_remember_me');
      appStorage.removeItem('pronounceit_saved_email');
      appStorage.removeItem('pronounceit_saved_password');
      appStorage.removeItem('pronounceit_saved_username');
      appStorage.removeItem('pronounceit_last_avatar');
      appStorage.removeItem('pronounceit_auth_token');
      if (targetUserId) appStorage.removeItem(`pronounceit_avatar_${targetUserId}`);
      if (targetUsername) appStorage.removeItem(`pronounceit_avatar_${targetUsername}`);
      if (targetEmail) appStorage.removeItem(`pronounceit_avatar_${targetEmail}`);
      backendApi.setToken(null);
    } catch (e) {
      console.warn('Error limpiando almacenamiento local:', e);
    }

    await this.signOut();

    return { success: true, message: 'Tu cuenta ha sido dada de baja correctamente.' };
  }

  public async updateUserProfile(updates: {
    fullName?: string;
    username?: string;
    email?: string;
    avatarUrl?: string;
    currentPassword?: string;
    newPassword?: string;
  }): Promise<{ success: boolean; emailSent?: boolean; message?: string; user?: UserProfile }> {
    if (!this.currentUser) {
      return { success: false, message: 'No hay ninguna sesión activa.' };
    }

    const cleanFullName = (updates.fullName || '').trim();
    const cleanUsername = (updates.username || '').trim();
    const cleanEmail = (updates.email || '').trim().toLowerCase();
    const cleanCurrentPassword = (updates.currentPassword || '').trim();
    const cleanNewPassword = (updates.newPassword || '').trim();

    if (cleanNewPassword && cleanNewPassword.length < 6) {
      return { success: false, message: 'La nueva contraseña debe tener al menos 6 caracteres.' };
    }

    const current = this.currentUser;
    const uid = this.auth?.currentUser?.uid || current.id;
    const resolvedAvatar = updates.avatarUrl !== undefined ? updates.avatarUrl : current.avatar_url;

    // 1. Si se solicitó cambio de contraseña, aplicarlo primero y validar credenciales
    let passwordChanged = false;
    let emailSent = false;

    if (cleanNewPassword) {
      if (this.auth?.currentUser) {
        try {
          if (cleanCurrentPassword && this.auth.currentUser.email) {
            const credential = EmailAuthProvider.credential(
              this.auth.currentUser.email,
              cleanCurrentPassword
            );
            await reauthenticateWithCredential(this.auth.currentUser, credential);
          }
          await fbUpdatePassword(this.auth.currentUser, cleanNewPassword);
          passwordChanged = true;
        } catch (err: any) {
          const code = String(err?.code || '');
          if (
            code === 'auth/wrong-password' ||
            code === 'auth/invalid-credential' ||
            code === 'auth/invalid-login-credentials'
          ) {
            return { success: false, message: 'La contraseña actual no es correcta.' };
          }
          if (code === 'auth/requires-recent-login') {
            return {
              success: false,
              message:
                'Por seguridad, introduce tu contraseña actual o vuelve a iniciar sesión para cambiar tu contraseña.',
            };
          }
          if (code === 'auth/weak-password') {
            return {
              success: false,
              message: 'La nueva contraseña es demasiado débil. Usa al menos 6 caracteres.',
            };
          }
          return {
            success: false,
            message: err?.message || 'No se pudo actualizar la contraseña. Inténtalo de nuevo.',
          };
        }
      }

      if (backendApi.hasToken()) {
        try {
          const cpRes = await backendApi.changePassword({
            currentPassword: cleanCurrentPassword || undefined,
            newPassword: cleanNewPassword,
          });
          if (cpRes?.success) {
            passwordChanged = true;
            emailSent = Boolean(cpRes.emailSent);
          } else if (!passwordChanged && cpRes?.error) {
            return { success: false, message: cpRes.error };
          }
        } catch (e) {
          console.warn('Backend changePassword error:', e);
        }
      }

      if (!passwordChanged) {
        return {
          success: false,
          message: 'No hay una sesión autenticada activa para cambiar la contraseña.',
        };
      }

      // Enviar correo de confirmación si aún no se envió en /api/auth/change-password
      if (!emailSent) {
        try {
          const firebaseIdToken = this.auth?.currentUser
            ? await this.auth.currentUser.getIdToken(true)
            : undefined;
          if (firebaseIdToken || backendApi.hasToken()) {
            const notifyRes = await backendApi.notifyPasswordChanged({
              firebaseIdToken,
              username: cleanUsername || current.username,
            });
            emailSent = Boolean(notifyRes?.emailSent);
          }
        } catch (e) {
          console.warn('Backend notifyPasswordChanged warning:', e);
        }
      }
    }

    this.currentUser = {
      ...current,
      full_name: cleanFullName || current.full_name,
      username: cleanUsername || current.username,
      email: cleanEmail || current.email,
      avatar_url: resolvedAvatar,
    };
    this.persistCurrentUser();

    if (resolvedAvatar) {
      this.saveAvatar(uid, resolvedAvatar, this.currentUser.username, this.currentUser.email);
    }
    this.notify();

    // 2. Actualizar perfil en Firebase Auth (sin guardar contraseñas en texto plano)
    if (this.auth?.currentUser) {
      try {
        const authUpdates: { displayName?: string; photoURL?: string } = {
          displayName: this.currentUser.full_name,
        };
        if (resolvedAvatar && resolvedAvatar.startsWith('http')) {
          authUpdates.photoURL = resolvedAvatar;
        }
        await fbUpdateProfile(this.auth.currentUser, authUpdates);
      } catch (err) {
        console.warn('[Firebase] Error actualizando perfil Auth:', err);
      }
    }

    // 3. Actualizar documento propio en Firestore (aislado estrictamente en users/{uid})
    if (this.db && this.auth?.currentUser) {
      try {
        await setDoc(
          doc(this.db, 'users', uid),
          {
            id: uid,
            full_name: this.currentUser.full_name,
            username: this.currentUser.username,
            avatar_url: resolvedAvatar || null,
            email: this.currentUser.email,
            updated_at: new Date().toISOString(),
          },
          { merge: true }
        );
      } catch (err) {
        console.warn('[Firebase] Error actualizando usuario en Firestore:', err);
      }
    }

    // 4. Sincronizar perfil con el Backend Express (requiere JWT válido)
    if (backendApi.hasToken()) {
      backendApi
        .updateProfile(uid, {
          username: this.currentUser.username,
          avatar_url: resolvedAvatar,
          email: this.currentUser.email,
        })
        .catch((e) => console.warn('Backend updateProfile error:', e));
    }

    return {
      success: true,
      emailSent,
      message: passwordChanged
        ? emailSent
          ? 'Perfil y contraseña actualizados. Te hemos enviado un correo de confirmación.'
          : 'Perfil y contraseña actualizados correctamente.'
        : 'Perfil actualizado correctamente.',
      user: this.currentUser,
    };
  }

  public getEffectiveUserId(userId?: string): string {
    if (userId && userId !== 'guest' && userId !== 'undefined') return userId;
    if (this.currentUser?.id && this.currentUser.id !== 'guest') return this.currentUser.id;
    try {
      const stored = appStorage.getItem(STORAGE_KEY_FIREBASE_USER);
      if (stored) {
        const u = JSON.parse(stored);
        if (u.id && u.id !== 'guest') return u.id;
      }
      const legacyUser = appStorage.getItem('pronounceit_user_v1');
      if (legacyUser) {
        const lu = JSON.parse(legacyUser);
        if (lu.id && lu.id !== 'guest') return lu.id;
      }
    } catch {}
    return 'guest';
  }

  // ==========================================
  // FIRESTORE: VOCABULARY (WORDS)
  // ==========================================
  public parseWordDoc(d: any): WordItem {
    const data = typeof d.data === 'function' ? d.data() : d;
    return {
      id: d.id || data.id,
      word: data.word || '',
      partOfSpeech: normalizePartOfSpeech(data.partOfSpeech || 'Sustantivo'),
      level: data.level || 'B1',
      ipa: data.ipa || '',
      phoneticGuide: data.phoneticGuide || '',
      phoneticNote: data.phoneticNote || '',
      translation: data.translation || '',
      definition: data.definition || '',
      exampleEn: data.exampleEn || '',
      exampleEs: data.exampleEs || '',
      highlightWord: data.highlightWord || '',
      status: data.status || 'learning',
      isFavorite: Boolean(data.isFavorite),
      categoryGroup: data.categoryGroup || (Array.isArray(data.categoryGroups) && data.categoryGroups[0]) || 'General',
      categoryGroups: Array.isArray(data.categoryGroups) && data.categoryGroups.length > 0
        ? data.categoryGroups
        : (data.categoryGroup ? [data.categoryGroup] : ['General']),
      categorySub: (() => {
        const rawSubs = Array.isArray(data.categorySubs) && data.categorySubs.length > 0
          ? data.categorySubs
          : (data.categorySub ? String(data.categorySub).split(',') : []);
        const cleanSubs = rawSubs.map((s: string) => String(s || '').trim()).filter((s: string) => Boolean(s) && s.toLowerCase() !== 'general');
        return cleanSubs.join(', ');
      })(),
      categorySubs: (() => {
        const rawSubs = Array.isArray(data.categorySubs) && data.categorySubs.length > 0
          ? data.categorySubs
          : (data.categorySub ? String(data.categorySub).split(',') : []);
        return rawSubs.map((s: string) => String(s || '').trim()).filter((s: string) => Boolean(s) && s.toLowerCase() !== 'general');
      })(),
      srsIntervalDays: data.srsIntervalDays ?? 1,
      lastReviewedAt: data.lastReviewedAt,
      createdAt: data.createdAt || new Date().toISOString(),
      language: data.language || 'en',
    };
  }

  public subscribeWords(
    userId: string | undefined,
    callback: (words: WordItem[]) => void
  ): () => void {
    if (!this.db) {
      return () => {};
    }
    const uid = this.getEffectiveUserId(userId);
    if (!uid || uid === 'guest') {
      return () => {};
    }

    try {
      const wordsCol = collection(this.db, 'users', uid, 'words');
      const unsubscribe = onSnapshot(
        wordsCol,
        (snapshot) => {
          const words: WordItem[] = [];
          snapshot.forEach((d) => {
            words.push(this.parseWordDoc(d));
          });
          words.sort((a, b) => {
            const timeA = new Date(a.createdAt || 0).getTime();
            const timeB = new Date(b.createdAt || 0).getTime();
            return timeB - timeA;
          });
          callback(words);
        },
        (error) => {
          console.warn('[Firebase] subscribeWords onSnapshot error:', error);
        }
      );
      return unsubscribe;
    } catch (err) {
      console.warn('[Firebase] Error iniciando subscribeWords:', err);
      return () => {};
    }
  }

  public subscribeCategories(
    userId: string | undefined,
    callback: (categories: CategoryItem[]) => void
  ): () => void {
    if (!this.db) {
      return () => {};
    }
    const uid = this.getEffectiveUserId(userId);
    if (!uid || uid === 'guest') {
      return () => {};
    }

    try {
      const userDoc = doc(this.db, 'users', uid);
      const unsubscribe = onSnapshot(
        userDoc,
        (snapshot) => {
          if (snapshot.exists()) {
            const data = snapshot.data();
            if (Array.isArray(data?.categories)) {
              callback(deduplicateCategories(data.categories as CategoryItem[]));
            }
          }
        },
        (error) => {
          console.warn('[Firebase] subscribeCategories onSnapshot error:', error);
        }
      );
      return unsubscribe;
    } catch (err) {
      console.warn('[Firebase] Error iniciando subscribeCategories:', err);
      return () => {};
    }
  }

  public subscribeTestHistory(
    userId: string | undefined,
    callback: (tests: StoredTestItem[]) => void
  ): () => void {
    if (!this.db) return () => {};
    const uid = this.getEffectiveUserId(userId);
    if (!uid || uid === 'guest') return () => {};

    try {
      const testsCol = collection(this.db, 'users', uid, 'test_history');
      const unsubscribe = onSnapshot(
        testsCol,
        (snapshot) => {
          const list: StoredTestItem[] = [];
          snapshot.forEach((d) => {
            const data = d.data();
            list.push({
              id: d.id,
              type: data.type || 'vocabulary',
              title: data.title || '',
              level: data.level || '',
              scoreOutOfTen: data.scoreOutOfTen || 0,
              percentage: data.percentage || 0,
              gradeLabel: data.gradeLabel || '',
              totalQuestions: data.totalQuestions || 0,
              correctCount: data.correctCount || 0,
              completedAt: data.completedAt || '',
              timestamp: data.timestamp || Date.now(),
              vocabularyQuestions: data.vocabularyQuestions,
              irregularVerbQuestions: data.irregularVerbQuestions,
            });
          });
          list.sort((a, b) => b.timestamp - a.timestamp);
          callback(list);
        },
        (error) => {
          console.warn('[Firebase] subscribeTestHistory error:', error);
        }
      );
      return unsubscribe;
    } catch (err) {
      console.warn('[Firebase] Error iniciando subscribeTestHistory:', err);
      return () => {};
    }
  }

  public async fetchWords(userId?: string): Promise<WordItem[] | null> {
    if (!this.db) return null;
    const uid = this.getEffectiveUserId(userId);
    if (!uid || uid === 'guest') return [];
    const email = this.currentUser?.email?.trim().toLowerCase();

    try {
      const wordsMap = new Map<string, WordItem>();

      // 1. Fetch from primary user ID subcollection
      try {
        const wordsCol = collection(this.db, 'users', uid, 'words');
        const snapshot = await getDocs(wordsCol);
        snapshot.forEach((d) => wordsMap.set(d.id, this.parseWordDoc(d)));
      } catch {}

      // 2. If user ID collection was empty, check email subcollection
      if (wordsMap.size === 0 && email && email !== uid) {
        try {
          const emailWordsCol = collection(this.db, 'users', email, 'words');
          const emailSnap = await getDocs(emailWordsCol);
          emailSnap.forEach((d) => {
            const w = this.parseWordDoc(d);
            wordsMap.set(d.id, w);
            setDoc(doc(this.db!, 'users', uid, 'words', d.id), d.data(), { merge: true }).catch(() => {});
          });
        } catch {}
      }

      // Return user's words (empty array if brand new user, zero words)
      return Array.from(wordsMap.values());
    } catch (err: any) {
      console.warn('[Firebase] Error al cargar palabras de Firestore:', err?.code || err?.message);
      return null;
    }
  }

  public async upsertWord(word: WordItem, userId?: string): Promise<boolean> {
    if (!this.db) return false;
    const uid = this.getEffectiveUserId(userId);
    const email = this.currentUser?.email?.trim().toLowerCase();

    try {
      const wordData = {
        id: word.id,
        user_id: uid,
        user_email: email || '',
        word: word.word,
        partOfSpeech: word.partOfSpeech,
        level: word.level,
        ipa: word.ipa,
        phoneticGuide: word.phoneticGuide,
        phoneticNote: word.phoneticNote || '',
        translation: word.translation,
        definition: word.definition || '',
        exampleEn: word.exampleEn || '',
        exampleEs: word.exampleEs || '',
        highlightWord: word.highlightWord || '',
        status: word.status,
        isFavorite: word.isFavorite,
        categoryGroup: word.categoryGroup || (word.categoryGroups && word.categoryGroups[0]) || 'General',
        categoryGroups: word.categoryGroups || (word.categoryGroup ? [word.categoryGroup] : ['General']),
        categorySub: (word.categorySubs ? word.categorySubs.filter((s) => s && s.trim().toLowerCase() !== 'general').join(', ') : (word.categorySub && word.categorySub.trim().toLowerCase() !== 'general' ? word.categorySub.trim() : '')),
        categorySubs: (word.categorySubs || (word.categorySub ? word.categorySub.split(',') : [])).map((s) => s.trim()).filter((s) => Boolean(s) && s.toLowerCase() !== 'general'),
        srsIntervalDays: word.srsIntervalDays ?? 1,
        lastReviewedAt: word.lastReviewedAt || null,
        language: word.language || 'en',
        createdAt: word.createdAt || new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      };

      const writes = [
        setDoc(doc(this.db, 'users', uid, 'words', word.id), wordData, { merge: true }),
        setDoc(doc(this.db, 'words', word.id), wordData, { merge: true }),
      ];

      if (email && email !== uid) {
        writes.push(setDoc(doc(this.db, 'users', email, 'words', word.id), wordData, { merge: true }));
      }

      await Promise.all(writes);
      return true;
    } catch (err) {
      console.warn('[Firebase] Error al guardar palabra en Firestore:', err);
      return false;
    }
  }

  public async deleteWord(wordId: string, userId?: string): Promise<boolean> {
    if (!this.db) return false;
    const uid = this.getEffectiveUserId(userId);
    const email = this.currentUser?.email?.trim().toLowerCase();

    try {
      const deletes = [
        deleteDoc(doc(this.db, 'users', uid, 'words', wordId)),
        deleteDoc(doc(this.db, 'words', wordId)),
      ];
      if (email && email !== uid) {
        deletes.push(deleteDoc(doc(this.db, 'users', email, 'words', wordId)));
      }
      await Promise.all(deletes);
      return true;
    } catch (err) {
      console.warn('[Firebase] Error al eliminar palabra de Firestore:', err);
      return false;
    }
  }

  public async clearAllWords(userId?: string): Promise<boolean> {
    if (!this.db) return false;
    const uid = this.getEffectiveUserId(userId);
    const email = this.currentUser?.email?.trim().toLowerCase();

    try {
      const userWordsCol = collection(this.db, 'users', uid, 'words');
      const snap = await getDocs(userWordsCol);
      if (snap.size > 0) {
        const batch = writeBatch(this.db);
        snap.forEach((d) => {
          batch.delete(d.ref);
          batch.delete(doc(this.db!, 'words', d.id));
        });
        await batch.commit();
      }

      if (email && email !== uid) {
        try {
          const emailWordsCol = collection(this.db, 'users', email, 'words');
          const emailSnap = await getDocs(emailWordsCol);
          if (emailSnap.size > 0) {
            const emailBatch = writeBatch(this.db);
            emailSnap.forEach((d) => {
              emailBatch.delete(d.ref);
              emailBatch.delete(doc(this.db!, 'words', d.id));
            });
            await emailBatch.commit();
          }
        } catch {}
      }

      return true;
    } catch (err) {
      console.warn('[Firebase] Error al vaciar palabras de Firestore:', err);
      return false;
    }
  }

  public async clearAllCategories(userId?: string): Promise<boolean> {
    return this.saveCategories([], userId);
  }

  public async clearAllWordsAndCategories(userId?: string): Promise<boolean> {
    const pWords = this.clearAllWords(userId);
    const pCats = this.clearAllCategories(userId);
    const [okWords, okCats] = await Promise.all([pWords, pCats]);
    return okWords && okCats;
  }

  public async syncAllWords(words: WordItem[], userId?: string): Promise<boolean> {
    if (!this.db || !words) return false;
    if (words.length === 0) {
      return this.clearAllWords(userId);
    }
    const uid = this.getEffectiveUserId(userId);
    const email = this.currentUser?.email?.trim().toLowerCase();

    try {
      // Chunk batches of 250 (Firestore limit is 500)
      const chunkSize = 250;
      for (let i = 0; i < words.length; i += chunkSize) {
        const chunk = words.slice(i, i + chunkSize);
        const batch = writeBatch(this.db);
        for (const w of chunk) {
          const wordData = {
            id: w.id,
            user_id: uid,
            user_email: email || '',
            word: w.word,
            partOfSpeech: w.partOfSpeech,
            level: w.level,
            ipa: w.ipa,
            phoneticGuide: w.phoneticGuide,
            phoneticNote: w.phoneticNote || '',
            translation: w.translation,
            definition: w.definition || '',
            exampleEn: w.exampleEn || '',
            exampleEs: w.exampleEs || '',
            highlightWord: w.highlightWord || '',
            status: w.status,
            isFavorite: w.isFavorite,
            categoryGroup: w.categoryGroup || (w.categoryGroups && w.categoryGroups[0]) || 'General',
            categoryGroups: w.categoryGroups || (w.categoryGroup ? [w.categoryGroup] : ['General']),
            categorySub: (w.categorySubs ? w.categorySubs.filter((s) => s && s.trim().toLowerCase() !== 'general').join(', ') : (w.categorySub && w.categorySub.trim().toLowerCase() !== 'general' ? w.categorySub.trim() : '')),
            categorySubs: (w.categorySubs || (w.categorySub ? w.categorySub.split(',') : [])).map((s) => s.trim()).filter((s) => Boolean(s) && s.toLowerCase() !== 'general'),
            srsIntervalDays: w.srsIntervalDays ?? 1,
            lastReviewedAt: w.lastReviewedAt || null,
            language: w.language || 'en',
            createdAt: w.createdAt || new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          };
          batch.set(doc(this.db, 'users', uid, 'words', w.id), wordData, { merge: true });
          batch.set(doc(this.db, 'words', w.id), wordData, { merge: true });
          if (email && email !== uid) {
            batch.set(doc(this.db, 'users', email, 'words', w.id), wordData, { merge: true });
          }
        }
        await batch.commit();
      }
      return true;
    } catch (err) {
      console.warn('[Firebase] Error en sincronización por lotes de palabras:', err);
      return false;
    }
  }

  // Alias for backward compatibility
  public async syncWordsToFirestore(words: WordItem[], userId?: string): Promise<boolean> {
    return this.syncAllWords(words, userId);
  }

  // ==========================================
  // FIRESTORE: CATEGORIES
  // ==========================================
  public async fetchCategories(userId?: string): Promise<CategoryItem[] | null> {
    if (!this.db) return null;
    const uid = this.getEffectiveUserId(userId);
    const email = this.currentUser?.email?.trim().toLowerCase();

    try {
      const uDoc = await getDoc(doc(this.db, 'users', uid));
      if (uDoc.exists() && Array.isArray(uDoc.data()?.categories)) {
        return deduplicateCategories(uDoc.data()?.categories as CategoryItem[]);
      }
      if (email && email !== uid) {
        const eDoc = await getDoc(doc(this.db, 'users', email));
        if (eDoc.exists() && Array.isArray(eDoc.data()?.categories)) {
          return deduplicateCategories(eDoc.data()?.categories as CategoryItem[]);
        }
      }
      return null;
    } catch (err) {
      console.warn('[Firebase] Error al cargar categorías de Firestore:', err);
      return null;
    }
  }

  public async saveCategories(categories: CategoryItem[], userId?: string): Promise<boolean> {
    if (!this.db || !categories) return false;
    const uid = this.getEffectiveUserId(userId);
    const email = this.currentUser?.email?.trim().toLowerCase();

    try {
      const cleanCategories = deduplicateCategories(categories);
      const payload = {
        categories: cleanCategories,
        updated_at: new Date().toISOString(),
      };
      const writes = [setDoc(doc(this.db, 'users', uid), payload, { merge: true })];
      if (email && email !== uid) {
        writes.push(setDoc(doc(this.db, 'users', email), payload, { merge: true }));
      }
      await Promise.all(writes);
      return true;
    } catch (err) {
      console.warn('[Firebase] Error al guardar categorías en Firestore:', err);
      return false;
    }
  }

  // ==========================================
  // FIRESTORE: TEST HISTORY
  // ==========================================
  public async fetchTestHistory(userId?: string): Promise<StoredTestItem[] | null> {
    if (!this.db) return null;
    const uid = this.getEffectiveUserId(userId);

    try {
      const testsCol = collection(this.db, 'users', uid, 'test_history');
      const snapshot = await getDocs(testsCol);

      const list: StoredTestItem[] = [];
      snapshot.forEach((d) => {
        const data = d.data();
        list.push({
          id: d.id,
          type: data.type || 'vocabulary',
          title: data.title || '',
          level: data.level || '',
          scoreOutOfTen: data.scoreOutOfTen || 0,
          percentage: data.percentage || 0,
          gradeLabel: data.gradeLabel || '',
          totalQuestions: data.totalQuestions || 0,
          correctCount: data.correctCount || 0,
          completedAt: data.completedAt || '',
          timestamp: data.timestamp || Date.now(),
          vocabularyQuestions: data.vocabularyQuestions,
          irregularVerbQuestions: data.irregularVerbQuestions,
        });
      });
      list.sort((a, b) => b.timestamp - a.timestamp);
      return list;
    } catch (err: any) {
      console.warn('[Firebase] Error al cargar historial de tests de Firestore:', err?.code || err?.message);
      return null;
    }
  }

  public async saveTestResult(test: StoredTestItem, userId?: string): Promise<boolean> {
    if (!this.db) return false;
    const uid = this.getEffectiveUserId(userId);

    try {
      const testData = {
        id: test.id,
        user_id: uid,
        type: test.type,
        title: test.title,
        level: test.level,
        scoreOutOfTen: test.scoreOutOfTen,
        percentage: test.percentage,
        gradeLabel: test.gradeLabel,
        totalQuestions: test.totalQuestions,
        correctCount: test.correctCount,
        completedAt: test.completedAt,
        timestamp: test.timestamp,
        vocabularyQuestions: test.vocabularyQuestions || null,
        irregularVerbQuestions: test.irregularVerbQuestions || null,
        created_at: new Date().toISOString(),
      };

      await Promise.all([
        setDoc(doc(this.db, 'users', uid, 'test_history', test.id), testData, { merge: true }),
        setDoc(doc(this.db, 'test_history', test.id), testData, { merge: true }),
      ]);
      return true;
    } catch (err) {
      console.warn('[Firebase] Error al guardar test en Firestore:', err);
      return false;
    }
  }

  public async deleteTestResult(testId: string, userId?: string): Promise<boolean> {
    if (!this.db) return false;
    const uid = this.getEffectiveUserId(userId);

    try {
      await Promise.all([
        deleteDoc(doc(this.db, 'users', uid, 'test_history', testId)),
        deleteDoc(doc(this.db, 'test_history', testId)),
      ]);
      return true;
    } catch (err) {
      console.warn('[Firebase] Error al eliminar test de Firestore:', err);
      return false;
    }
  }

  public async clearTestHistory(userId?: string): Promise<boolean> {
    if (!this.db) return false;
    const uid = this.getEffectiveUserId(userId);

    try {
      const testsCol = collection(this.db, 'users', uid, 'test_history');
      const snapshot = await getDocs(testsCol);
      const batch = writeBatch(this.db);
      snapshot.forEach((d) => {
        batch.delete(d.ref);
      });
      await batch.commit();
      return true;
    } catch (err) {
      console.warn('[Firebase] Error al vaciar historial de tests en Firestore:', err);
      return false;
    }
  }
}

export const firebaseService = new FirebaseService();
