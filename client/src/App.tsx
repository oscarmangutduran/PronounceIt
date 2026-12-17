import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  StyleSheet,
  SafeAreaView,
  Platform,
  ScrollView,
  useWindowDimensions,
  Image,
  Linking,
  ActivityIndicator,
  StatusBar as RNStatusBar,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import {
  BookOpen,
  Layers,
  ClipboardCheck,
  BarChart3,
  Settings,
  Smartphone,
  Download,
  Apple,
} from 'lucide-react-native';

import { MainNavTab, WordItem, WordStatus, UserProfile } from './types';
import { firebaseService } from './lib/firebaseClient';
import { vocabService } from './lib/vocabularyStore';
import { testHistoryService } from './lib/testHistoryStore';
import { appStorage } from './lib/storage';
import { networkService } from './lib/networkService';
import { initOtaAutoUpdater } from './lib/otaUpdateService';
import { THEME } from './theme';
import { PronounceItLogo } from './components/common/PronounceItLogo';
import { PayPalLogo } from './components/common/PayPalLogo';
import { AndroidLogo, AppleLogo } from './components/common/PlatformLogos';

// Auth View
import { LoginView } from './components/auth/LoginView';

// Workspace Views
import { TopNavigation } from './components/workspace/TopNavigation';
import { SidebarCategories, SelectedFilter } from './components/workspace/SidebarCategories';
import { VocabularyTableView } from './components/workspace/VocabularyTableView';
import { FlashcardPracticeView } from './components/workspace/FlashcardPracticeView';
import { TestView } from './components/workspace/TestView';
import { StatsDashboardView } from './components/workspace/StatsDashboardView';
import { SettingsView } from './components/workspace/SettingsView';

// Modals
import { AddWordModal } from './components/workspace/AddWordModal';
import { ExportImportModal } from './components/workspace/ExportImportModal';
import { EditProfileModal } from './components/workspace/EditProfileModal';
import { CategoryFormModal } from './components/workspace/CategoryFormModal';
import { ConfirmModal } from './components/common/ConfirmModal';
import { AppleInstallModal } from './components/common/AppleInstallModal';
import { SplashIntroVideo } from './components/common/SplashIntroVideo';
import { useResponsive } from './lib/useResponsive';
import { SafeAreaProvider, useSafeAreaInsets } from 'react-native-safe-area-context';
import { ErrorBoundary } from './components/common/ErrorBoundary';
import { router, RouterProvider } from './router';

function MainApp() {
  const insets = useSafeAreaInsets();
  const {
    showSidebarSplit,
    showTopNavTabs,
    showBottomBar,
    isDesktop,
    isTablet,
    isPhone,
    isPortrait,
  } = useResponsive();

  const [isInitializing, setIsInitializing] = useState(true);
  const [isIntroPlaying, setIsIntroPlaying] = useState(true);
  const [currentUser, setCurrentUser] = useState<UserProfile | null>(() => {
    return firebaseService.getCurrentUser();
  });
  const [isAuthenticated, setIsAuthenticated] = useState<boolean>(() => {
    const user = firebaseService.getCurrentUser();
    return Boolean(user);
  });

  const [activeTab, setActiveTab] = useState<MainNavTab>(() => router.getCurrentTab());

  // Keep activeTab in sync with browser URL history (e.g. Back/Forward buttons or direct link)
  useEffect(() => {
    return router.subscribe((tab) => {
      setActiveTab(tab);
    });
  }, []);

  const handleTabChange = (tab: MainNavTab) => {
    router.navigate(tab);
  };

  // Active learning language board & multi-language management
  const [activeLanguage, setActiveLanguage] = useState<string>(() => {
    const initialLang = firebaseService.getCurrentUser()?.target_language || appStorage.getItem('pronounceit_current_target_lang') || 'en';
    vocabService.setActiveLanguage(initialLang);
    return initialLang;
  });

  // Keep active language synced if user profile changes
  useEffect(() => {
    if (currentUser?.target_language) {
      setActiveLanguage(currentUser.target_language);
      vocabService.setActiveLanguage(currentUser.target_language);
    }
  }, [currentUser?.target_language]);

  useEffect(() => {
    if (activeLanguage) {
      vocabService.setActiveLanguage(activeLanguage);
    }
  }, [activeLanguage]);

  const learningLanguages = useMemo(() => {
    const userLangs = currentUser?.learning_languages;
    if (Array.isArray(userLangs) && userLangs.length > 0) {
      return Array.from(new Set(userLangs));
    }
    return [activeLanguage || 'en'];
  }, [currentUser?.learning_languages, activeLanguage]);

  // Words & Categories (Isolated board per active learning language)
  const [words, setWords] = useState<WordItem[]>([]);
  const [categories, setCategories] = useState(vocabService.getCategories());

  const currentWords = useMemo(() => {
    return words.filter((w) => (w.language || 'en').toLowerCase() === activeLanguage.toLowerCase());
  }, [words, activeLanguage]);

  const currentCategories = useMemo(() => {
    return vocabService.getCategories(activeLanguage);
  }, [categories, words, activeLanguage]);

  const [selectedFilter, setSelectedFilter] = useState<SelectedFilter>({ type: 'all' });
  const [globalSearch, setGlobalSearch] = useState('');

  // Modals state
  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [editingWord, setEditingWord] = useState<WordItem | null>(null);
  const [isExportModalOpen, setIsExportModalOpen] = useState(false);
  const [isCategoryModalOpen, setIsCategoryModalOpen] = useState(false);
  const [isEditProfileOpen, setIsEditProfileOpen] = useState(false);
  const [showDeleteSuccessModal, setShowDeleteSuccessModal] = useState(false);
  const [showAppleModal, setShowAppleModal] = useState(false);

  // Check URL query parameters for direct modal open (e.g. /?install=apple)
  useEffect(() => {
    if (Platform.OS === 'web' && typeof window !== 'undefined' && window.location?.search) {
      const params = new URLSearchParams(window.location.search);
      if (params.get('install') === 'apple' || params.get('install') === 'ios') {
        setShowAppleModal(true);
      }
    }
  }, []);

  // Theme mode: dark by default, persists in storage
  // NOTE: On Android, appStorage.cache is empty until init() resolves (async).
  // We default to dark and then correct after the async init finishes.
  const [isDark, setIsDark] = useState<boolean>(() => {
    const saved = appStorage.getItem('pronounceit_theme');
    return saved !== null ? saved !== 'light' : true; // default dark until async read
  });

  // Re-read theme from AsyncStorage once storage is ready (Android APK fix)
  useEffect(() => {
    appStorage.init().then(() => {
      const saved = appStorage.getItem('pronounceit_theme');
      if (saved !== null) {
        setIsDark(saved !== 'light');
      }
    }).catch(() => {});
  }, []);

  const handleToggleTheme = () => {
    setIsDark((prev) => {
      const nextVal = !prev;
      appStorage.setItem('pronounceit_theme', nextVal ? 'dark' : 'light');
      return nextVal;
    });
  };

  useEffect(() => {
    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      if (!isDark) {
        document.body.classList.add('light-mode');
        document.documentElement.setAttribute('data-theme', 'light');
      } else {
        document.body.classList.remove('light-mode');
        document.documentElement.setAttribute('data-theme', 'dark');
      }
    }
  }, [isDark]);

  useEffect(() => {
    let isMounted = true;

    if (Platform.OS === 'web' && typeof document !== 'undefined') {
      const styleId = 'pronounceit-global-input-styles';
      let styleEl = document.getElementById(styleId);
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = styleId;
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = `
        /* 1. Base input resets */
        input, textarea, select {
          outline: none !important;
          box-shadow: none !important;
          background-color: transparent !important;
        }
        input:-webkit-autofill,
        input:-webkit-autofill:hover,
        input:-webkit-autofill:focus,
        input:-webkit-autofill:active,
        input:autofill {
          -webkit-text-fill-color: #ffffff !important;
          caret-color: #ffffff !important;
          -webkit-box-shadow: 0 0 0px 1000px #1a142b inset !important;
          box-shadow: 0 0 0px 1000px #1a142b inset !important;
          transition: background-color 5000000s ease-in-out 0s !important;
        }
        input:-webkit-autofill:focus {
          -webkit-box-shadow: 0 0 0px 1000px #21142b inset !important;
          box-shadow: 0 0 0px 1000px #21142b inset !important;
        }

        /* 2. LIGHT MODE THEME */
        body.light-mode {
          background-color: #f8fafc !important;
          color: #0f172a !important;
        }

        body.light-mode #root,
        body.light-mode .r-backgroundColor-j5djr6 {
          background-color: #f8fafc !important;
        }

        /* Navbar & Sidebar in light mode */
        body.light-mode .r-backgroundColor-tlp0cc {
          background-color: #ffffff !important;
          border-bottom-color: rgba(0, 0, 0, 0.08) !important;
          box-shadow: 0 1px 4px rgba(0, 0, 0, 0.04) !important;
        }

        /* Cards and elevated panels in light mode */
        body.light-mode .r-backgroundColor-1u0509z,
        body.light-mode .r-backgroundColor-17ebd94,
        body.light-mode .r-backgroundColor-1sk63vw,
        body.light-mode .r-backgroundColor-oudt42 {
          background-color: #ffffff !important;
          border-color: rgba(0, 0, 0, 0.08) !important;
          box-shadow: 0 4px 16px rgba(15, 23, 42, 0.04) !important;
        }

        /* Inputs, chips and secondary surfaces in light mode */
        body.light-mode .r-backgroundColor-1frf0rj,
        body.light-mode .r-backgroundColor-xl3lkw,
        body.light-mode .r-backgroundColor-9r4rsd {
          background-color: #f1f5f9 !important;
          border-color: rgba(0, 0, 0, 0.08) !important;
        }

        /* Table header & item rows in light mode */
        body.light-mode .r-backgroundColor-7na9ed,
        body.light-mode .r-backgroundColor-1cuuowz {
          background-color: #f8fafc !important;
          border-color: rgba(0, 0, 0, 0.06) !important;
        }

        body.light-mode .r-backgroundColor-91ejfr {
          background-color: rgba(0, 0, 0, 0.05) !important;
        }

        body.light-mode .r-backgroundColor-m3ef6a {
          background-color: #e2e8f0 !important;
        }

        body.light-mode .r-backgroundColor-1m5ggi5,
        body.light-mode .r-backgroundColor-58xgd4 {
          background-color: rgba(0, 0, 0, 0.04) !important;
        }

        /* Borders in light mode */
        body.light-mode .r-borderColor-hoph7w,
        body.light-mode .r-borderColor-af1wpz,
        body.light-mode .r-borderColor-5ligpg,
        body.light-mode .r-borderColor-75jtiq,
        body.light-mode .r-borderColor-16jufec,
        body.light-mode .r-borderBottomColor-1d499e2,
        body.light-mode .r-borderBottomColor-1tsoen8 {
          border-color: rgba(0, 0, 0, 0.08) !important;
        }

        /* Typography in light mode */
        body.light-mode .r-color-jwli3a {
          color: #0f172a !important;
        }
        body.light-mode .r-color-1npgj5g {
          color: #64748b !important;
        }
        body.light-mode .r-color-1s7ct43 {
          color: #94a3b8 !important;
        }

        /* Crimson, Purple, Emerald and accent buttons/badges keep white text */
        body.light-mode .r-backgroundColor-1r79fvh,
        body.light-mode .r-backgroundColor-1r79fvh .r-color-jwli3a,
        body.light-mode .r-backgroundColor-99b2gy,
        body.light-mode .r-backgroundColor-99b2gy .r-color-jwli3a,
        body.light-mode .r-backgroundColor-1edbsjc,
        body.light-mode .r-backgroundColor-1edbsjc .r-color-jwli3a,
        body.light-mode .r-backgroundColor-m0idy1,
        body.light-mode .r-backgroundColor-m0idy1 .r-color-jwli3a {
          color: #ffffff !important;
        }

        /* Dropdown menu & modals in light mode */
        body.light-mode .r-backgroundColor-1fm9cyo {
          background-color: #ffffff !important;
          border-color: rgba(0, 0, 0, 0.1) !important;
          box-shadow: 0 10px 25px rgba(0, 0, 0, 0.08) !important;
        }

        /* Edit profile avatar balloon & badges in light mode */
        body.light-mode .r-backgroundColor-1kjq39k {
          background-color: #f1f5f9 !important;
          border-color: #cbd5e1 !important;
        }
        body.light-mode .r-backgroundColor-1kjq39k .r-color-jwli3a,
        body.light-mode .r-backgroundColor-1kjq39k span,
        body.light-mode .r-backgroundColor-1kjq39k div {
          color: #0f172a !important;
        }
        body.light-mode .r-borderColor-tlfti {
          border-color: #ffffff !important;
        }

        /* Autofill in light mode */
        body.light-mode input:-webkit-autofill,
        body.light-mode input:-webkit-autofill:hover,
        body.light-mode input:-webkit-autofill:focus,
        body.light-mode input:-webkit-autofill:active {
          -webkit-text-fill-color: #0f172a !important;
          caret-color: #0f172a !important;
          -webkit-box-shadow: 0 0 0px 1000px #f1f5f9 inset !important;
          box-shadow: 0 0 0px 1000px #f1f5f9 inset !important;
        }

        /* Footer & mobile bottom bar in light mode */
        body.light-mode .r-backgroundColor-x6ug61 {
          background-color: #ffffff !important;
          border-top-color: rgba(0, 0, 0, 0.08) !important;
        }

        /* Pure black text for recommended apps and footer in light mode */
        body.light-mode .r-backgroundColor-x6ug61 span,
        body.light-mode .r-backgroundColor-x6ug61 div {
          color: #000000 !important;
        }

        body.light-mode .r-backgroundColor-mvguba {
          background-color: rgba(255, 255, 255, 0.98) !important;
          border-top-color: rgba(0, 0, 0, 0.08) !important;
          box-shadow: 0 -2px 10px rgba(0, 0, 0, 0.05) !important;
        }

        /* 3. VISIBLE, ELEGANT SCROLLBARS FOR MODALS & SCROLL VIEWS */
        .r-overflowY-1rnoaur::-webkit-scrollbar {
          width: 8px !important;
          height: 8px !important;
          display: block !important;
        }
        .r-overflowY-1rnoaur::-webkit-scrollbar-track {
          background: rgba(255, 255, 255, 0.05) !important;
          border-radius: 6px !important;
        }
        .r-overflowY-1rnoaur::-webkit-scrollbar-thumb {
          background: rgba(230, 46, 76, 0.5) !important;
          border-radius: 6px !important;
          border: 2px solid transparent !important;
          background-clip: padding-box !important;
        }
        .r-overflowY-1rnoaur::-webkit-scrollbar-thumb:hover {
          background: #e62e4c !important;
        }
        .r-overflowY-1rnoaur {
          scrollbar-width: thin !important;
          scrollbar-color: rgba(230, 46, 76, 0.5) rgba(255, 255, 255, 0.05) !important;
        }

        /* Light Mode scrollbars */
        body.light-mode .r-overflowY-1rnoaur::-webkit-scrollbar-track {
          background: rgba(0, 0, 0, 0.05) !important;
        }
        body.light-mode .r-overflowY-1rnoaur::-webkit-scrollbar-thumb {
          background: rgba(230, 46, 76, 0.55) !important;
        }
        body.light-mode .r-overflowY-1rnoaur::-webkit-scrollbar-thumb:hover {
          background: #e62e4c !important;
        }
        body.light-mode .r-overflowY-1rnoaur {
          scrollbar-color: rgba(230, 46, 76, 0.55) rgba(0, 0, 0, 0.05) !important;
        }
      `;
    }

    // 1. Initialize persistent storage and restore session/data
    const restoreSession = async () => {
      try {
        await appStorage.init();
        await firebaseService.initFromStorage();
        vocabService.reloadFromStorage();
        testHistoryService.reloadFromStorage();

        if (isMounted) {
          setWords(vocabService.getWords());
          setCategories(vocabService.getCategories());

          const user = firebaseService.getCurrentUser();
          const remembered = appStorage.getItem('pronounceit_remember_me') !== 'false';
          const hasSavedProfile = Boolean(appStorage.getItem('pronounceit_firebase_user_v1'));
          if (user && (remembered || hasSavedProfile)) {
            setCurrentUser(user);
            setIsAuthenticated(true);
          }
        }
      } catch (err) {
        console.warn('Session restoration error:', err);
      } finally {
        if (isMounted) {
          setIsInitializing(false);
        }
      }
    };

    restoreSession();

    // 2. Subscriptions
    const unsubVocab = vocabService.subscribe(() => {
      if (isMounted) {
        setWords(vocabService.getWords());
        setCategories(vocabService.getCategories());
      }
    });

    const unsubAuth = firebaseService.subscribe((u) => {
      if (isMounted) {
        setCurrentUser(u);
        if (u) {
          setIsAuthenticated(true);
        } else {
          setIsAuthenticated(false);
        }
      }
    });

    const unsubNet = networkService.subscribe((isOnline) => {
      if (isOnline) {
        vocabService.syncWithCloud().catch(() => {});
        testHistoryService.syncWithCloud().catch(() => {});
        firebaseService.syncLocalAccountsToCloud().catch(() => {});
      }
    });

    const unsubOta = initOtaAutoUpdater();

    return () => {
      isMounted = false;
      unsubVocab();
      unsubAuth();
      unsubNet();
      unsubOta();
    };
  }, []);

  const handleLogout = async () => {
    vocabService.clearCurrentSession();
    testHistoryService.clearCurrentSession();
    await firebaseService.signOut();
    setIsAuthenticated(false);
    setCurrentUser(null);
    router.navigate('vocabulary');
  };

  const handleDeleteAccount = async () => {
    try {
      await firebaseService.deleteAccount();
      vocabService.clearAll();
      testHistoryService.clearHistory();
    } catch (e) {
      console.error('Error al dar de baja la cuenta:', e);
    } finally {
      setIsAuthenticated(false);
      setCurrentUser(null);
      router.navigate('vocabulary');
      setShowDeleteSuccessModal(true);
    }
  };

  const handleSelectLanguage = (langCode: string) => {
    setActiveLanguage(langCode);
    vocabService.setActiveLanguage(langCode);
    firebaseService.switchLearningLanguage(langCode);
    setSelectedFilter({ type: 'all' });
  };

  const handleAddLanguage = (newLang: string) => {
    setActiveLanguage(newLang);
    vocabService.setActiveLanguage(newLang);
    firebaseService.addLearningLanguage(newLang);
    setSelectedFilter({ type: 'all' });
  };

  const handleDeleteLanguage = async (langCode: string) => {
    vocabService.deleteLanguageBoard(langCode);
    const res = await firebaseService.removeLearningLanguage(langCode);
    if (res.success && res.nextActiveLang) {
      setActiveLanguage(res.nextActiveLang);
      vocabService.setActiveLanguage(res.nextActiveLang);
    }
    setCurrentUser(firebaseService.getCurrentUser());
    setSelectedFilter({ type: 'all' });
  };

  const handleGoHome = () => {
    router.navigate('vocabulary');
    setSelectedFilter({ type: 'all' });
    setGlobalSearch('');
  };

  const handleSaveWord = (wordData: Omit<WordItem, 'id'>) => {
    const dataWithLang: Omit<WordItem, 'id'> = {
      ...wordData,
      language: wordData.language || activeLanguage || 'en',
    };
    if (editingWord) {
      vocabService.updateWord(editingWord.id, dataWithLang);
      setEditingWord(null);
    } else {
      vocabService.addWord(dataWithLang, activeLanguage);
    }
  };

  const handleEditWord = (word: WordItem) => {
    setEditingWord(word);
    setIsAddModalOpen(true);
  };

  const handleToggleFavorite = (id: string) => {
    vocabService.toggleFavorite(id);
  };

  const handleUpdateStatus = (id: string, status: WordStatus) => {
    vocabService.updateStatus(id, status);
  };

  const handleDeleteWord = (id: string) => {
    vocabService.deleteWord(id);
  };

  const handleImportWords = (newWords: WordItem[]) => {
    newWords.forEach((nw) => {
      if (nw.word && nw.translation) {
        vocabService.addWord({ ...nw, language: nw.language || activeLanguage }, activeLanguage);
      }
    });
  };

  // Counts for filters (isolated per active learning board)
  const totalWords = currentWords.length;
  const favoritesCount = currentWords.filter((w) => w.isFavorite).length;
  const reviewCount = currentWords.filter((w) => w.status === 'en_repaso').length;
  const masteredCount = currentWords.filter((w) => w.status === 'dominada').length;

  // Animated Intro Mini-Video on App Launch
  if (isIntroPlaying || isInitializing) {
    return (
      <View style={styles.appContainer}>
        <SplashIntroVideo onFinish={() => setIsIntroPlaying(false)} />
      </View>
    );
  }

  // Gatekeeper: Login View or Mandatory Password Change
  if (!isAuthenticated || !currentUser || currentUser.must_change_password) {
    return (
      <View style={styles.appContainer}>
        <StatusBar style="light" />
        <LoginView
          initialMode={currentUser?.must_change_password ? 'change_password' : 'signin'}
          initialEmail={currentUser?.email || ''}
          initialUsername={currentUser?.username || ''}
          onSuccess={() => {
            setIsAuthenticated(true);
            setCurrentUser(firebaseService.getCurrentUser());
            const currentRouteTab = router.getCurrentTab();
            router.navigate(currentRouteTab || 'vocabulary');
            vocabService.syncWithCloud().catch(() => {});
            testHistoryService.syncWithCloud().catch(() => {});
          }}
        />

        <ConfirmModal
          isOpen={showDeleteSuccessModal}
          title="Baja completada"
          message="Tu cuenta y todos tus datos personales han sido dados de baja correctamente."
          confirmText="Entendido"
          cancelText={null}
          variant="success"
          onConfirm={() => setShowDeleteSuccessModal(false)}
        />
      </View>
    );
  }

  return (
    <View style={[styles.appContainer, !isDark && styles.appContainerLight]}>
      <StatusBar style={isDark ? "light" : "dark"} />

      {/* Top Navigation */}
      <TopNavigation
        activeTab={activeTab}
        onTabChange={handleTabChange}
        onGoHome={handleGoHome}
        currentUser={currentUser}
        onLogout={handleLogout}
        onDeleteAccount={handleDeleteAccount}
        searchTerm={globalSearch}
        onSearchChange={setGlobalSearch}
        onOpenEditProfile={() => setIsEditProfileOpen(true)}
        isDark={isDark}
        onToggleTheme={handleToggleTheme}
        activeLanguage={activeLanguage}
        learningLanguages={learningLanguages}
        onSelectLanguage={handleSelectLanguage}
        onAddLanguage={handleAddLanguage}
      />

      {/* Workspace Content */}
      <ScrollView
        style={styles.mainContent}
        keyboardShouldPersistTaps="handled"
        contentContainerStyle={[
          styles.mainScrollContent,
          !showBottomBar && styles.mainScrollContentDesktop,
          { paddingBottom: Math.max(24, insets.bottom + 16) },
        ]}
      >
        <View
          key={showSidebarSplit ? 'workspace-split' : 'workspace-stack'}
          style={[
            showSidebarSplit ? styles.workspaceDesktop : styles.workspaceMobile,
            {
              paddingLeft: Math.max(showSidebarSplit ? 16 : 8, insets.left + 8),
              paddingRight: Math.max(showSidebarSplit ? 16 : 8, insets.right + 8),
            },
          ]}
        >
          {activeTab === 'vocabulary' && (
            <View style={showSidebarSplit ? styles.vocabularyRowDesktop : styles.vocabularyColumnMobile}>
              <SidebarCategories
                categories={currentCategories}
                selectedFilter={selectedFilter}
                onSelectFilter={setSelectedFilter}
                totalWords={totalWords}
                favoritesCount={favoritesCount}
                reviewCount={reviewCount}
                masteredCount={masteredCount}
                onAddNewCategory={() => {
                  setEditingWord(null);
                  setIsAddModalOpen(true);
                }}
                isDark={isDark}
              />

              <VocabularyTableView
                words={currentWords}
                selectedFilter={selectedFilter}
                onOpenAddCategoryModal={() => setIsCategoryModalOpen(true)}
                onOpenAddModal={() => {
                  setEditingWord(null);
                  setIsAddModalOpen(true);
                }}
                onOpenExportModal={() => setIsExportModalOpen(true)}
                onStartPractice={() => handleTabChange('flashcards')}
                onEditWord={handleEditWord}
                onToggleFavorite={handleToggleFavorite}
                onUpdateStatus={handleUpdateStatus}
                onDeleteWord={handleDeleteWord}
                isDark={isDark}
                activeLanguage={activeLanguage}
                nativeLanguage={currentUser?.native_language || 'es'}
              />
            </View>
          )}

          {activeTab === 'flashcards' && (
            <FlashcardPracticeView
              words={currentWords}
              onBackToVocabulary={() => handleTabChange('vocabulary')}
              onUpdateStatus={handleUpdateStatus}
              isDark={isDark}
            />
          )}

          {activeTab === 'test' && (
            <View style={styles.testSectionContainer}>
              <TestView
                words={currentWords}
                categories={currentCategories}
                onBackToVocabulary={() => handleTabChange('vocabulary')}
                isDark={isDark}
              />
            </View>
          )}

          {activeTab === 'stats' && <StatsDashboardView words={currentWords} isDark={isDark} />}

          {activeTab === 'settings' && (
            <View style={styles.settingsSectionContainer}>
              <SettingsView
                currentUser={currentUser}
                onLogout={handleLogout}
                onDeleteAccount={handleDeleteAccount}
                onOpenEditProfile={() => setIsEditProfileOpen(true)}
                onOpenExportModal={() => setIsExportModalOpen(true)}
                isDark={isDark}
                onToggleTheme={handleToggleTheme}
                learningLanguages={learningLanguages}
                activeLanguage={activeLanguage}
                onDeleteLanguage={handleDeleteLanguage}
                onSelectLanguage={handleSelectLanguage}
                onAddLanguage={handleAddLanguage}
              />
            </View>
          )}
        </View>

        {/* Global Footer (shown on Desktop and Tablet when bottom bar is hidden) */}
        {!showBottomBar && (
          <View style={[styles.footerContainer, !isDark && styles.footerContainerLight]}>
            {/* Left: Copyright */}
            <View style={styles.footerLeft}>
              <Text style={[styles.footerCopyright, !isDark && styles.footerTextBlack]}>
                © PronounceIt v1.7.4 | Desarrollado con ❤️{' '}
                <Text
                  style={[styles.footerAuthorLink, !isDark && styles.footerAuthorLinkLight]}
                  onPress={() => Linking.openURL('https://www.linkedin.com/in/oscarmangutduran/')}
                >
                  Oscar Mangut Dev
                </Text>
              </Text>
            </View>

            {/* Center: PayPal Donation Button */}
            <View style={styles.footerCenter}>
              <TouchableOpacity
                style={[styles.footerPaypalBtn, !isDark && styles.footerPaypalBtnLight]}
                onPress={() =>
                  Linking.openURL(
                    'https://www.paypal.com/cgi-bin/webscr?cmd=_donations&business=oscarmangutduran91%40gmail.com&item_name=Donaci%C3%B3n+PronounceIt&currency_code=EUR'
                  )
                }
                activeOpacity={0.8}
              >
                <View style={styles.footerPaypalIconBadge}>
                  <PayPalLogo size={13} />
                </View>
                <Text style={[styles.footerPaypalText, !isDark && styles.footerPaypalTextLight]}>
                  Donar con PayPal
                </Text>
              </TouchableOpacity>
            </View>

            {/* Right: Mobile App Downloads */}
            <View style={styles.footerRight}>
              <TouchableOpacity
                style={[styles.footerMobileBtn, !isDark && styles.footerMobileBtnLight]}
                onPress={() => Linking.openURL('https://github.com/oscarmangutduran/PronounceIt/releases/download/v1.7.4/PronounceIt-v1.7.4.apk')}
                activeOpacity={0.8}
              >
                <AndroidLogo size={16} color="#3DDC84" />
                <Text style={[styles.footerMobileText, !isDark && styles.footerMobileTextLight]}>
                  Android (APK)
                </Text>
                <Download size={13} color={!isDark ? '#e11d48' : THEME.colors.crimsonLight} />
              </TouchableOpacity>

              {Platform.OS === 'web' && (
                <TouchableOpacity
                  style={[styles.footerMobileBtn, !isDark && styles.footerMobileBtnLight]}
                  onPress={() => setShowAppleModal(true)}
                  activeOpacity={0.8}
                >
                  <AppleLogo size={16} color={!isDark ? '#000000' : '#ffffff'} />
                  <Text style={[styles.footerMobileText, !isDark && styles.footerMobileTextLight]}>
                    Apple (iOS)
                  </Text>
                </TouchableOpacity>
              )}
            </View>
          </View>
        )}
      </ScrollView>

      {/* Bottom Tab Navigation Bar (Mobile only) */}
      {showBottomBar && (
        <View style={[styles.tabBar, !isDark && styles.tabBarLight, { paddingBottom: Math.max(insets.bottom, 12) }]}>
          {/* Tab 1: Vocabulario */}
          <TouchableOpacity
            style={styles.tabItem}
            onPress={() => handleTabChange('vocabulary')}
            activeOpacity={0.8}
          >
            <View
              style={[
                styles.tabIconBox,
                activeTab === 'vocabulary' && styles.tabIconBoxActive,
              ]}
            >
              <BookOpen
                size={18}
                color={activeTab === 'vocabulary' ? '#ffffff' : (!isDark ? '#64748b' : THEME.colors.textMuted)}
              />
            </View>
            <Text
              style={[
                styles.tabLabel,
                !isDark && styles.tabLabelLight,
                activeTab === 'vocabulary' && (isDark ? styles.tabLabelActive : styles.tabLabelActiveLight),
              ]}
            >
              Vocabulario
            </Text>
          </TouchableOpacity>

          {/* Tab 2: Flashcards */}
          <TouchableOpacity
            style={styles.tabItem}
            onPress={() => handleTabChange('flashcards')}
            activeOpacity={0.8}
          >
            <View
              style={[
                styles.tabIconBox,
                activeTab === 'flashcards' && styles.tabIconBoxActive,
              ]}
            >
              <Layers
                size={18}
                color={activeTab === 'flashcards' ? '#ffffff' : (!isDark ? '#64748b' : THEME.colors.textMuted)}
              />
            </View>
            <Text
              style={[
                styles.tabLabel,
                !isDark && styles.tabLabelLight,
                activeTab === 'flashcards' && (isDark ? styles.tabLabelActive : styles.tabLabelActiveLight),
              ]}
            >
              Flashcards
            </Text>
          </TouchableOpacity>

          {/* Tab 3: Test */}
          <TouchableOpacity
            style={styles.tabItem}
            onPress={() => handleTabChange('test')}
            activeOpacity={0.8}
          >
            <View
              style={[
                styles.tabIconBox,
                activeTab === 'test' && styles.tabIconBoxActive,
              ]}
            >
              <ClipboardCheck
                size={18}
                color={activeTab === 'test' ? '#ffffff' : (!isDark ? '#64748b' : THEME.colors.textMuted)}
              />
            </View>
            <Text
              style={[
                styles.tabLabel,
                !isDark && styles.tabLabelLight,
                activeTab === 'test' && (isDark ? styles.tabLabelActive : styles.tabLabelActiveLight),
              ]}
            >
              Test
            </Text>
          </TouchableOpacity>

          {/* Tab 4: Progreso */}
          <TouchableOpacity
            style={styles.tabItem}
            onPress={() => handleTabChange('stats')}
            activeOpacity={0.8}
          >
            <View
              style={[
                styles.tabIconBox,
                activeTab === 'stats' && styles.tabIconBoxActive,
              ]}
            >
              <BarChart3
                size={18}
                color={activeTab === 'stats' ? '#ffffff' : (!isDark ? '#64748b' : THEME.colors.textMuted)}
              />
            </View>
            <Text
              style={[
                styles.tabLabel,
                !isDark && styles.tabLabelLight,
                activeTab === 'stats' && (isDark ? styles.tabLabelActive : styles.tabLabelActiveLight),
              ]}
            >
              Progreso
            </Text>
          </TouchableOpacity>

          {/* Tab 5: Ajustes */}
          <TouchableOpacity
            style={styles.tabItem}
            onPress={() => handleTabChange('settings')}
            activeOpacity={0.8}
          >
            <View
              style={[
                styles.tabIconBox,
                activeTab === 'settings' && styles.tabIconBoxActive,
              ]}
            >
              <Settings
                size={18}
                color={activeTab === 'settings' ? '#ffffff' : (!isDark ? '#64748b' : THEME.colors.textMuted)}
              />
            </View>
            <Text
              style={[
                styles.tabLabel,
                !isDark && styles.tabLabelLight,
                activeTab === 'settings' && (isDark ? styles.tabLabelActive : styles.tabLabelActiveLight),
              ]}
            >
              Ajustes
            </Text>
          </TouchableOpacity>
        </View>
      )}

      {/* Add / Edit Word Modal */}
      {isAddModalOpen && (
        <AddWordModal
          isOpen={isAddModalOpen}
          onClose={() => {
            setIsAddModalOpen(false);
            setEditingWord(null);
          }}
          onSave={handleSaveWord}
          initialWord={editingWord}
          categories={currentCategories}
          defaultCategoryGroup={
            selectedFilter.type === 'category' ? selectedFilter.group : undefined
          }
          defaultCategorySub={
            selectedFilter.type === 'category' ? selectedFilter.sub : undefined
          }
          isDark={isDark}
          activeLanguage={activeLanguage}
          nativeLanguage={currentUser?.native_language || 'es'}
        />
      )}

      {/* Export / Import Modal */}
      {isExportModalOpen && (
        <ExportImportModal
          isOpen={isExportModalOpen}
          onClose={() => setIsExportModalOpen(false)}
          words={currentWords}
          onImportWords={handleImportWords}
          isDark={isDark}
        />
      )}

      {/* Edit Profile Modal */}
      {isEditProfileOpen && (
        <EditProfileModal
          isOpen={isEditProfileOpen}
          onClose={() => setIsEditProfileOpen(false)}
          currentUser={currentUser}
          onProfileUpdated={(updated) => setCurrentUser(updated)}
          isDark={isDark}
        />
      )}

      {/* Add Category Modal */}
      {isCategoryModalOpen && (
        <CategoryFormModal
          isOpen={isCategoryModalOpen}
          mode="create_category"
          initialValue=""
          isDark={isDark}
          existingCategories={currentCategories.map((c) => c.name)}
          onClose={() => setIsCategoryModalOpen(false)}
          onSubmit={(name, subcategories) => {
            const created = vocabService.addCategory(name, subcategories || [], activeLanguage);
            setSelectedFilter({ type: 'category', group: created.name });
            setIsCategoryModalOpen(false);
          }}
        />
      )}

      {/* Apple / iOS Install Modal */}
      <AppleInstallModal
        isOpen={showAppleModal}
        onClose={() => setShowAppleModal(false)}
        isDark={isDark}
      />
    </View>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <SafeAreaProvider>
        <RouterProvider>
          <MainApp />
        </RouterProvider>
      </SafeAreaProvider>
    </ErrorBoundary>
  );
}

const styles = StyleSheet.create({
  appContainer: {
    flex: 1,
    backgroundColor: THEME.colors.bgDark,
  },
  mainContent: {
    flex: 1,
    width: '100%',
  },
  mainScrollContent: {
    flexGrow: 1,
    width: '100%',
    maxWidth: '100%',
    paddingBottom: 24,
  },
  mainScrollContentDesktop: {
    justifyContent: 'space-between',
  },
  workspaceDesktop: {
    width: '100%',
    maxWidth: '100%',
    paddingHorizontal: 16,
    paddingTop: 16,
    paddingBottom: 16,
    flex: 1,
  },
  workspaceMobile: {
    flex: 1,
    paddingHorizontal: 8,
    paddingTop: 12,
    paddingBottom: 16,
    width: '100%',
    maxWidth: '100%',
  },
  vocabularyRowDesktop: {
    flexDirection: 'row',
    gap: 16,
    alignItems: 'stretch',
    width: '100%',
    maxWidth: '100%',
    flex: 1,
  },
  vocabularyColumnMobile: {
    flex: 1,
    gap: 16,
    width: '100%',
  },
  testSectionContainer: {
    width: '100%',
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingVertical: 8,
  },
  settingsSectionContainer: {
    width: '100%',
    alignSelf: 'stretch',
    alignItems: 'center',
    paddingVertical: 8,
  },

  // Footer styles
  footerContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 24,
    paddingVertical: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.08)',
    backgroundColor: '#0a0712',
    marginTop: 24,
    width: '100%',
    flexWrap: 'wrap',
    gap: 12,
  },
  footerLeft: {
    flex: 1,
    minWidth: 220,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-start',
  },
  footerCenter: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerRight: {
    flex: 1,
    minWidth: 220,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 10,
    flexWrap: 'wrap',
  },
  footerCopyright: {
    fontSize: 12,
    color: THEME.colors.textSubtle,
    fontWeight: '500',
  },
  footerAuthorLink: {
    fontSize: 12,
    color: THEME.colors.crimsonLight,
    fontWeight: '700',
    textDecorationLine: 'underline',
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer' } as any) : {}),
  },
  footerAuthorLinkLight: {
    color: '#e11d48',
  },
  footerContainerLight: {
    backgroundColor: '#ffffff',
    borderTopColor: 'rgba(0, 0, 0, 0.08)',
  },
  footerTextBlack: {
    color: '#0f172a',
  },
  footerMobileBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(230, 46, 76, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(230, 46, 76, 0.3)',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
    gap: 8,
  },
  footerMobileBtnLight: {
    backgroundColor: '#fff1f2',
    borderColor: '#fecdd3',
  },
  footerMobileText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  footerMobileTextLight: {
    color: '#e11d48',
  },
  footerPaypalBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(0, 112, 186, 0.16)',
    borderWidth: 1,
    borderColor: 'rgba(56, 189, 248, 0.4)',
    borderRadius: 8,
    paddingHorizontal: 14,
    paddingVertical: 6,
    gap: 8,
  },
  footerPaypalBtnLight: {
    backgroundColor: '#f0f9ff',
    borderColor: '#bae6fd',
  },
  footerPaypalIconBadge: {
    width: 22,
    height: 22,
    borderRadius: 6,
    backgroundColor: '#ffffff',
    alignItems: 'center',
    justifyContent: 'center',
  },
  footerPaypalText: {
    fontSize: 12,
    fontWeight: '700',
    color: '#ffffff',
  },
  footerPaypalTextLight: {
    color: '#003087',
  },

  // Mobile Bottom Tab Bar
  tabBar: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-around',
    backgroundColor: 'rgba(20, 15, 33, 0.98)',
    borderTopWidth: 1,
    borderTopColor: THEME.colors.border,
    paddingVertical: 8,
    elevation: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
  },
  tabItem: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 2,
  },
  tabIconBox: {
    padding: 6,
    borderRadius: THEME.radius.md,
  },
  tabIconBoxActive: {
    backgroundColor: THEME.colors.crimson,
    shadowColor: THEME.colors.crimson,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.4,
    shadowRadius: 6,
    elevation: 3,
  },
  tabLabel: {
    fontSize: 10,
    fontWeight: '600',
    color: THEME.colors.textSubtle,
    marginTop: 3,
  },
  tabLabelActive: {
    color: '#ffffff',
    fontWeight: '700',
  },
  appContainerLight: {
    backgroundColor: '#f8fafc',
  },
  tabBarLight: {
    backgroundColor: '#ffffff',
    borderTopColor: 'rgba(0, 0, 0, 0.08)',
    shadowColor: '#000',
    shadowOpacity: 0.06,
    elevation: 4,
  },
  tabLabelLight: {
    color: '#64748b',
  },
  tabLabelActiveLight: {
    color: '#e62e4c',
    fontWeight: '800',
  },
});
