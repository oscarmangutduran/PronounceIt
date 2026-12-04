import React, { useState, useEffect, useRef } from 'react';
import {
  Modal,
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  Image,
  Platform,
  ScrollView,
  ActivityIndicator,
} from 'react-native';
import {
  X,
  User,
  Check,
  Camera,
  Trash2,
  Lock,
  Eye,
  EyeOff,
  Upload,
  AlertCircle,
  Sparkles,
  Globe,
  ChevronDown,
  Mail,
} from 'lucide-react-native';
import { UserProfile, SUPPORTED_LANGUAGES } from '../../types';
import { firebaseService } from '../../lib/firebaseClient';
import { backendApi } from '../../lib/apiClient';
import { THEME } from '../../theme';
import { LanguagePickerModal } from '../common/LanguagePickerModal';
import { CountryFlag } from '../common/CountryFlag';
import * as ImagePicker from 'expo-image-picker';

interface EditProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  currentUser: UserProfile | null;
  onProfileUpdated: (user: UserProfile) => void;
  isDark?: boolean;
}

const MAX_IMAGE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

export const EditProfileModal: React.FC<EditProfileModalProps> = ({
  isOpen,
  onClose,
  currentUser,
  onProfileUpdated,
  isDark,
}) => {
  const isLight =
    isDark === false ||
    (Platform.OS === 'web' &&
      typeof document !== 'undefined' &&
      document.body.classList.contains('light-mode'));

  const [fullName, setFullName] = useState('');
  const [username, setUsername] = useState('');
  const [avatarUrl, setAvatarUrl] = useState<string | undefined>(undefined);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [nativeLang, setNativeLang] = useState(currentUser?.native_language || 'es');
  const [targetLang, setTargetLang] = useState(currentUser?.target_language || 'en');
  const [pickerTarget, setPickerTarget] = useState<'native' | 'target' | null>(null);

  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [isSendingReset, setIsSendingReset] = useState(false);
  const [resetEmailFeedback, setResetEmailFeedback] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen && currentUser) {
      setFullName(currentUser.full_name || '');
      setUsername(currentUser.username || '');
      setAvatarUrl(currentUser.avatar_url);
      setNativeLang(currentUser.native_language || 'es');
      setTargetLang(currentUser.target_language || 'en');
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setShowCurrentPassword(false);
      setShowPassword(false);
      setShowConfirmPassword(false);
      setError(null);
      setSuccessMsg(null);
      setIsSaving(false);
      setIsSendingReset(false);
      setResetEmailFeedback(null);
    }
  }, [currentUser, isOpen]);

  if (!isOpen) return null;

  const handlePickImage = async () => {
    setError(null);

    // 1. En navegador Web: usar el input HTML tradicional
    if (Platform.OS === 'web' && fileInputRef.current) {
      fileInputRef.current.click();
      return;
    }

    // 2. En dispositivos móviles (Android / iOS): abrir la galería nativa del teléfono
    try {
      const { status } = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (status !== 'granted') {
        setError('Se requieren permisos de acceso a las fotos para seleccionar tu imagen.');
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
        base64: true,
      });

      if (!result.canceled && result.assets && result.assets.length > 0) {
        const asset = result.assets[0];

        if (asset.fileSize && asset.fileSize > MAX_IMAGE_SIZE_BYTES) {
          const sizeMb = (asset.fileSize / (1024 * 1024)).toFixed(2);
          setError(`La imagen supera el límite de 5 MB (${sizeMb} MB).`);
          return;
        }

        if (asset.base64) {
          const mime = asset.mimeType || 'image/jpeg';
          setAvatarUrl(`data:${mime};base64,${asset.base64}`);
        } else if (asset.uri) {
          setAvatarUrl(asset.uri);
        }
        setError(null);
      }
    } catch (err: any) {
      console.error('Error al abrir la galería:', err);
      setError('No se pudo abrir la galería de imágenes: ' + (err?.message || 'Error desconocido'));
    }
  };

  const handleFileChange = (e: any) => {
    const file = e.target?.files?.[0];
    if (!file) return;

    if (file.size > MAX_IMAGE_SIZE_BYTES) {
      const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
      setError(`La imagen supera el límite de 5 MB (tamaño seleccionado: ${sizeMb} MB).`);
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    if (!file.type.startsWith('image/')) {
      setError('El archivo seleccionado no es una imagen válida.');
      if (fileInputRef.current) fileInputRef.current.value = '';
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setAvatarUrl(reader.result);
        setError(null);
      }
    };
    reader.onerror = () => {
      setError('Error al leer el archivo de imagen.');
    };
    reader.readAsDataURL(file);

    // Reset input so selecting the same file again works
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleRemoveAvatar = () => {
    setAvatarUrl(undefined);
    setError(null);
  };

  const handleForgotCurrentPassword = async () => {
    const email = (currentUser?.email || '').trim();
    if (!email || !email.includes('@')) {
      setResetEmailFeedback({
        type: 'error',
        text: 'Tu cuenta no tiene un correo electrónico válido asociado.',
      });
      return;
    }

    setIsSendingReset(true);
    setResetEmailFeedback(null);
    setError(null);

    try {
      const res = await firebaseService.resetPassword(email);
      if (res.success) {
        setResetEmailFeedback({
          type: 'success',
          text: `Te hemos enviado un correo a ${email} para restablecer tu contraseña sin necesidad de recordar la actual. Revisa tu bandeja de entrada y la carpeta de spam.`,
        });
      } else {
        setResetEmailFeedback({
          type: 'error',
          text: res.message || 'No se pudo enviar el correo de restablecimiento en este momento.',
        });
      }
    } catch (err: any) {
      setResetEmailFeedback({
        type: 'error',
        text: err?.message || 'Error de conexión al solicitar el correo de restablecimiento.',
      });
    } finally {
      setIsSendingReset(false);
    }
  };

  const handleSave = async () => {
    if (!currentUser) return;
    setError(null);

    const cleanUsername = username.trim();
    const cleanFullName = fullName.trim();

    if (!cleanUsername) {
      setError('El nombre de usuario es obligatorio.');
      return;
    }

    if (cleanUsername.length < 3) {
      setError('El nombre de usuario debe tener al menos 3 caracteres.');
      return;
    }

    if (newPassword) {
      if (!currentPassword.trim()) {
        setError(
          'Introduce tu contraseña actual o pulsa "¿Olvidaste tu contraseña actual?" para cambiarla mediante correo electrónico.'
        );
        return;
      }
      if (newPassword.trim().length < 6) {
        setError('La nueva contraseña debe tener al menos 6 caracteres.');
        return;
      }
      if (newPassword !== confirmPassword) {
        setError('Las contraseñas no coinciden. Por favor verifícalas.');
        return;
      }
    }

    setIsSaving(true);

    try {
      // 1. Update in firebaseService (handles Firebase Auth reauth + updatePassword + email notification)
      const res = await firebaseService.updateUserProfile({
        username: cleanUsername,
        fullName: cleanFullName,
        avatarUrl: avatarUrl || '',
        currentPassword: currentPassword.trim() || undefined,
        newPassword: newPassword.trim() || undefined,
      });

      if (!res.success && res.message) {
        setError(res.message);
        setIsSaving(false);
        return;
      }

      // 2. Synchronize languages in Firebase / local storage
      await firebaseService.updateUserLanguages(nativeLang, targetLang);

      // 3. Synchronize directly with backend Express API
      if (backendApi.hasToken()) {
        await backendApi
          .updateProfile(currentUser.id, {
            username: cleanUsername,
            avatar_url: avatarUrl || '',
            email: currentUser.email,
          })
          .catch((e) => console.warn('Direct backend updateProfile warning:', e));
      }

      const updatedUser: UserProfile = {
        ...currentUser,
        username: cleanUsername,
        full_name: cleanFullName || currentUser.full_name,
        avatar_url: avatarUrl,
        native_language: nativeLang,
        target_language: targetLang,
      };

      setSuccessMsg(res.message || 'Perfil actualizado correctamente.');
      onProfileUpdated(updatedUser);

      setTimeout(() => {
        setIsSaving(false);
        onClose();
      }, newPassword ? 1500 : 700);
    } catch (err: any) {
      setError(err?.message || 'Error al guardar los cambios del perfil.');
      setIsSaving(false);
    }
  };

  const initial = (() => {
    const raw = fullName?.trim() || username?.trim() || currentUser?.email?.trim() || 'U';
    return (raw.charAt(0) || 'U').toUpperCase();
  })();

  return (
    <Modal visible={isOpen} animationType="fade" transparent onRequestClose={onClose}>
      <View style={styles.overlay}>
        <View style={[styles.card, isLight && styles.cardLight]}>
          {/* Header */}
          <View style={[styles.header, isLight && styles.headerLight]}>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <View style={[styles.iconCircle, isLight && styles.iconCircleLight]}>
                <User size={18} color="#ff4d6d" />
              </View>
              <View>
                <Text style={[styles.title, isLight && styles.titleLight]}>Editar Perfil</Text>
                <Text style={[styles.headerSubtitle, isLight && styles.headerSubtitleLight]}>
                  Foto, nombre de usuario y credenciales
                </Text>
              </View>
            </View>

            <TouchableOpacity onPress={onClose} style={[styles.closeBtn, isLight && styles.closeBtnLight]} disabled={isSaving}>
              <X size={18} color={isLight ? '#64748b' : THEME.colors.textMuted} />
            </TouchableOpacity>
          </View>

          <ScrollView
            style={styles.scrollArea}
            contentContainerStyle={styles.scrollContent}
            showsVerticalScrollIndicator={true}
            persistentScrollbar={true}
          >
            {/* AVATAR SECTION */}
            <View style={styles.avatarSection}>
              <TouchableOpacity
                style={styles.avatarContainer}
                onPress={handlePickImage}
                activeOpacity={0.85}
                disabled={isSaving}
                accessibilityLabel="Subir o cambiar foto de perfil"
              >
                {avatarUrl ? (
                  <Image source={{ uri: avatarUrl }} style={styles.avatarImage} />
                ) : (
                  <View style={[styles.avatarPlaceholder, isLight && styles.avatarPlaceholderLight]}>
                    <Text style={[styles.avatarLetter, isLight && styles.avatarLetterLight]}>{initial}</Text>
                  </View>
                )}

                <View
                  style={[styles.cameraBadge, isLight && styles.cameraBadgeLight]}
                >
                  <Camera size={14} color="#ffffff" />
                </View>
              </TouchableOpacity>

              <View style={styles.avatarActions}>
                <TouchableOpacity
                  style={[styles.uploadBtn, isLight && styles.uploadBtnLight]}
                  onPress={handlePickImage}
                  activeOpacity={0.8}
                  disabled={isSaving}
                >
                  <Upload size={13} color={isLight ? '#e62e4c' : '#ffffff'} style={{ marginRight: 6 }} />
                  <Text style={[styles.uploadBtnText, isLight && styles.uploadBtnTextLight]}>
                    {avatarUrl ? 'Cambiar Imagen' : 'Subir Imagen'}
                  </Text>
                </TouchableOpacity>

                {avatarUrl ? (
                  <TouchableOpacity
                    style={styles.removeBtn}
                    onPress={handleRemoveAvatar}
                    activeOpacity={0.8}
                    disabled={isSaving}
                  >
                    <Trash2 size={13} color="#f87171" style={{ marginRight: 4 }} />
                    <Text style={styles.removeBtnText}>Quitar</Text>
                  </TouchableOpacity>
                ) : null}
              </View>

              <Text style={[styles.avatarNotice, isLight && styles.avatarNoticeLight]}>
                Formatos soportados: JPG, PNG, WEBP, GIF (Máximo 5 MB)
              </Text>

              {/* Hidden file input for web */}
              {Platform.OS === 'web' && (
                <input
                  ref={fileInputRef as any}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  style={{ display: 'none' }}
                  onChange={handleFileChange}
                />
              )}
            </View>

            {/* Error Banner */}
            {error && (
              <View style={styles.errorBox}>
                <AlertCircle size={15} color="#ef4444" style={{ marginTop: 2, marginRight: 8 }} />
                <Text style={styles.errorText}>{error}</Text>
              </View>
            )}

            {/* Success Banner */}
            {successMsg && (
              <View style={styles.successBox}>
                <Check size={15} color="#10b981" style={{ marginRight: 8 }} />
                <Text style={styles.successText}>{successMsg}</Text>
              </View>
            )}

            {/* USERNAME & FULL NAME INPUTS */}
            <View style={styles.inputGroup}>
              <Text style={[styles.label, isLight && styles.labelLight]}>
                Nombre de Usuario <Text style={{ color: '#ff4d6d' }}>*</Text>
              </Text>
              <View style={[styles.inputWrapper, isLight && styles.inputWrapperLight]}>
                <User size={15} color={isLight ? '#64748b' : THEME.colors.textSubtle} style={{ marginRight: 10 }} />
                <TextInput
                  style={[styles.textInput, isLight && styles.textInputLight]}
                  value={username}
                  onChangeText={(val) => {
                    setUsername(val);
                    if (error) setError(null);
                  }}
                  placeholder="ej. oscarmd91"
                  placeholderTextColor={isLight ? '#94a3b8' : THEME.colors.textSubtle}
                  autoCapitalize="none"
                  editable={!isSaving}
                />
                {Boolean(username && username.length > 0) && (
                  <TouchableOpacity
                    onPress={(e) => {
                      if (Platform.OS === 'web') {
                        e?.preventDefault?.();
                        e?.stopPropagation?.();
                      }
                      setUsername('');
                      if (error) setError(null);
                    }}
                    {...(Platform.OS === 'web'
                      ? ({
                          onMouseDown: (e: any) => {
                            e.preventDefault();
                            e.stopPropagation();
                          },
                          onClick: (e: any) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setUsername('');
                            if (error) setError(null);
                          },
                        } as any)
                      : {})}
                    style={[styles.clearBtn, isLight && styles.clearBtnLight]}
                    activeOpacity={0.6}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel="Borrar nombre de usuario"
                  >
                    <X size={13} color={isLight ? '#64748b' : '#cbd5e1'} strokeWidth={2.2} />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.label, isLight && styles.labelLight]}>Nombre Completo</Text>
              <View style={[styles.inputWrapper, isLight && styles.inputWrapperLight]}>
                <Sparkles size={15} color={isLight ? '#64748b' : THEME.colors.textSubtle} style={{ marginRight: 10 }} />
                <TextInput
                  style={[styles.textInput, isLight && styles.textInputLight]}
                  value={fullName}
                  onChangeText={setFullName}
                  placeholder="Tu nombre y apellido"
                  placeholderTextColor={isLight ? '#94a3b8' : THEME.colors.textSubtle}
                  editable={!isSaving}
                />
                {Boolean(fullName && fullName.length > 0) && (
                  <TouchableOpacity
                    onPress={(e) => {
                      if (Platform.OS === 'web') {
                        e?.preventDefault?.();
                        e?.stopPropagation?.();
                      }
                      setFullName('');
                    }}
                    {...(Platform.OS === 'web'
                      ? ({
                          onMouseDown: (e: any) => {
                            e.preventDefault();
                            e.stopPropagation();
                          },
                          onClick: (e: any) => {
                            e.preventDefault();
                            e.stopPropagation();
                            setFullName('');
                          },
                        } as any)
                      : {})}
                    style={[styles.clearBtn, isLight && styles.clearBtnLight]}
                    activeOpacity={0.6}
                    hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
                    accessibilityLabel="Borrar nombre completo"
                  >
                    <X size={13} color={isLight ? '#64748b' : '#cbd5e1'} strokeWidth={2.2} />
                  </TouchableOpacity>
                )}
              </View>
            </View>

            {/* IDIOMAS DE LA CUENTA */}
            <View style={[styles.passwordDivider, isLight && styles.passwordDividerLight, { marginTop: 12 }]}>
              <Text style={styles.passwordSectionTitle}>IDIOMAS DE LA CUENTA</Text>
              <Text style={[styles.passwordSectionHint, isLight && styles.passwordSectionHintLight]}>
                Selecciona tu lengua materna y el idioma que estás aprendiendo
              </Text>
            </View>

            <View style={styles.langRow}>
              {/* Idioma Nativo */}
              <View style={styles.langCol}>
                <Text style={[styles.label, isLight && styles.labelLight]}>Idioma Nativo</Text>
                <TouchableOpacity
                  style={[styles.langSelectBtn, isLight && styles.langSelectBtnLight]}
                  onPress={() => setPickerTarget('native')}
                  activeOpacity={0.7}
                  disabled={isSaving}
                >
                  <View style={styles.langBtnInner}>
                    <CountryFlag code={nativeLang} size={22} style={{ marginRight: 8 }} />
                    <Text style={[styles.langText, isLight && styles.langTextLight]} numberOfLines={1}>
                      {SUPPORTED_LANGUAGES.find((l) => l.code === nativeLang)?.name || 'Español'}
                    </Text>
                  </View>
                  <ChevronDown size={14} color={isLight ? '#64748b' : THEME.colors.textMuted} />
                </TouchableOpacity>
              </View>

              {/* Idioma que quieres aprender */}
              <View style={styles.langCol}>
                <Text style={[styles.label, isLight && styles.labelLight]}>Quiero Aprender</Text>
                <TouchableOpacity
                  style={[styles.langSelectBtn, isLight && styles.langSelectBtnLight]}
                  onPress={() => setPickerTarget('target')}
                  activeOpacity={0.7}
                  disabled={isSaving}
                >
                  <View style={styles.langBtnInner}>
                    <CountryFlag code={targetLang} size={22} style={{ marginRight: 8 }} />
                    <Text style={[styles.langText, isLight && styles.langTextLight]} numberOfLines={1}>
                      {SUPPORTED_LANGUAGES.find((l) => l.code === targetLang)?.name || 'Inglés'}
                    </Text>
                  </View>
                  <ChevronDown size={14} color={isLight ? '#64748b' : THEME.colors.textMuted} />
                </TouchableOpacity>
              </View>
            </View>

            {/* PASSWORD SECTION */}
            <View style={[styles.passwordDivider, isLight && styles.passwordDividerLight]}>
              <Text style={styles.passwordSectionTitle}>CAMBIAR CONTRASEÑA</Text>
              <Text style={[styles.passwordSectionHint, isLight && styles.passwordSectionHintLight]}>
                (Opcional. Deja estos campos en blanco si deseas conservar tu contraseña actual)
              </Text>
            </View>

            <View style={styles.inputGroup}>
              <View style={styles.passwordLabelRow}>
                <Text style={[styles.label, { marginBottom: 0 }, isLight && styles.labelLight]}>
                  Contraseña Actual
                </Text>
                <TouchableOpacity
                  onPress={handleForgotCurrentPassword}
                  disabled={isSaving || isSendingReset}
                  activeOpacity={0.75}
                >
                  <Text style={[styles.forgotCurrentLink, isLight && styles.forgotCurrentLinkLight]}>
                    {isSendingReset ? 'Enviando correo...' : '¿Olvidaste tu contraseña actual?'}
                  </Text>
                </TouchableOpacity>
              </View>
              <View style={[styles.inputWrapper, isLight && styles.inputWrapperLight]}>
                <Lock size={15} color={isLight ? '#64748b' : THEME.colors.textSubtle} style={{ marginRight: 10 }} />
                <TextInput
                  style={[styles.textInput, isLight && styles.textInputLight]}
                  value={currentPassword}
                  onChangeText={(val) => {
                    setCurrentPassword(val);
                    if (error) setError(null);
                  }}
                  placeholder="Tu contraseña actual (requerida para cambiarla)"
                  placeholderTextColor={isLight ? '#94a3b8' : THEME.colors.textSubtle}
                  secureTextEntry={!showCurrentPassword}
                  autoCapitalize="none"
                  editable={!isSaving}
                />
                <TouchableOpacity
                  onPress={() => setShowCurrentPassword(!showCurrentPassword)}
                  style={{ padding: 4 }}
                >
                  {showCurrentPassword ? (
                    <EyeOff size={16} color={isLight ? '#64748b' : THEME.colors.textMuted} />
                  ) : (
                    <Eye size={16} color={isLight ? '#64748b' : THEME.colors.textMuted} />
                  )}
                </TouchableOpacity>
              </View>

              {/* Botón directo de recuperación por correo si no recuerda la contraseña actual */}
              <TouchableOpacity
                style={[styles.resetByEmailBtn, isLight && styles.resetByEmailBtnLight]}
                onPress={handleForgotCurrentPassword}
                disabled={isSaving || isSendingReset}
                activeOpacity={0.8}
              >
                {isSendingReset ? (
                  <ActivityIndicator size="small" color={isLight ? '#e11d48' : '#ff758c'} style={{ marginRight: 8 }} />
                ) : (
                  <Mail size={14} color={isLight ? '#e11d48' : '#ff758c'} style={{ marginRight: 8 }} />
                )}
                <Text style={[styles.resetByEmailText, isLight && styles.resetByEmailTextLight]}>
                  {isSendingReset
                    ? 'Enviando enlace de restablecimiento...'
                    : `No recuerdo mi contraseña actual · Enviar enlace a ${currentUser?.email || 'mi correo'}`}
                </Text>
              </TouchableOpacity>

              {resetEmailFeedback && (
                <View
                  style={[
                    resetEmailFeedback.type === 'success' ? styles.resetFeedbackSuccess : styles.resetFeedbackError,
                    { marginTop: 8 },
                  ]}
                >
                  {resetEmailFeedback.type === 'success' ? (
                    <Check size={14} color="#10b981" style={{ marginRight: 8, marginTop: 1 }} />
                  ) : (
                    <AlertCircle size={14} color="#f87171" style={{ marginRight: 8, marginTop: 1 }} />
                  )}
                  <Text
                    style={
                      resetEmailFeedback.type === 'success'
                        ? styles.resetFeedbackSuccessText
                        : styles.resetFeedbackErrorText
                    }
                  >
                    {resetEmailFeedback.text}
                  </Text>
                </View>
              )}
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.label, isLight && styles.labelLight]}>Nueva Contraseña</Text>
              <View style={[styles.inputWrapper, isLight && styles.inputWrapperLight]}>
                <Lock size={15} color={isLight ? '#64748b' : THEME.colors.textSubtle} style={{ marginRight: 10 }} />
                <TextInput
                  style={[styles.textInput, isLight && styles.textInputLight]}
                  value={newPassword}
                  onChangeText={(val) => {
                    setNewPassword(val);
                    if (error) setError(null);
                  }}
                  placeholder="Nueva contraseña (mínimo 6 caracteres)"
                  placeholderTextColor={isLight ? '#94a3b8' : THEME.colors.textSubtle}
                  secureTextEntry={!showPassword}
                  autoCapitalize="none"
                  editable={!isSaving}
                />
                <TouchableOpacity
                  onPress={() => setShowPassword(!showPassword)}
                  style={{ padding: 4 }}
                >
                  {showPassword ? (
                    <EyeOff size={16} color={isLight ? '#64748b' : THEME.colors.textMuted} />
                  ) : (
                    <Eye size={16} color={isLight ? '#64748b' : THEME.colors.textMuted} />
                  )}
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.inputGroup}>
              <Text style={[styles.label, isLight && styles.labelLight]}>Confirmar Nueva Contraseña</Text>
              <View style={[styles.inputWrapper, isLight && styles.inputWrapperLight]}>
                <Lock size={15} color={isLight ? '#64748b' : THEME.colors.textSubtle} style={{ marginRight: 10 }} />
                <TextInput
                  style={[styles.textInput, isLight && styles.textInputLight]}
                  value={confirmPassword}
                  onChangeText={(val) => {
                    setConfirmPassword(val);
                    if (error) setError(null);
                  }}
                  placeholder="Repite la nueva contraseña"
                  placeholderTextColor={isLight ? '#94a3b8' : THEME.colors.textSubtle}
                  secureTextEntry={!showConfirmPassword}
                  autoCapitalize="none"
                  editable={!isSaving}
                />
                <TouchableOpacity
                  onPress={() => setShowConfirmPassword(!showConfirmPassword)}
                  style={{ padding: 4 }}
                >
                  {showConfirmPassword ? (
                    <EyeOff size={16} color={isLight ? '#64748b' : THEME.colors.textMuted} />
                  ) : (
                    <Eye size={16} color={isLight ? '#64748b' : THEME.colors.textMuted} />
                  )}
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>

          {/* Footer Actions */}
          <View style={[styles.footer, isLight && styles.footerLight]}>
            <TouchableOpacity
              style={[styles.cancelBtn, isLight && styles.cancelBtnLight]}
              onPress={onClose}
              disabled={isSaving}
              activeOpacity={0.8}
            >
              <Text style={[styles.cancelBtnText, isLight && styles.cancelBtnTextLight]}>Cancelar</Text>
            </TouchableOpacity>

            <TouchableOpacity
              style={[styles.saveBtn, isSaving && { opacity: 0.7 }]}
              onPress={handleSave}
              disabled={isSaving}
              activeOpacity={0.85}
            >
              {isSaving ? (
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <ActivityIndicator size="small" color="#ffffff" />
                  <Text style={styles.saveBtnText}>Guardando...</Text>
                </View>
              ) : (
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <Check size={16} color="#ffffff" style={{ marginRight: 6 }} />
                  <Text style={styles.saveBtnText}>Guardar Cambios</Text>
                </View>
              )}
            </TouchableOpacity>
          </View>
        </View>
      </View>

      <LanguagePickerModal
        isOpen={pickerTarget !== null}
        onClose={() => setPickerTarget(null)}
        title={pickerTarget === 'native' ? 'Selecciona tu Idioma Nativo' : '¿Qué idioma quieres aprender?'}
        subtitle={
          pickerTarget === 'native'
            ? 'Tu lengua materna para explicaciones y traducciones'
            : 'El idioma que practicarás y perfeccionarás con la app'
        }
        selectedCode={pickerTarget === 'native' ? nativeLang : targetLang}
        onSelect={(code) => {
          if (pickerTarget === 'native') {
            setNativeLang(code);
          } else {
            setTargetLang(code);
          }
        }}
        isDark={!isLight}
      />
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    backgroundColor: 'rgba(5, 3, 10, 0.85)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 16,
  },
  card: {
    backgroundColor: '#161026',
    borderRadius: 20,
    width: '100%',
    maxWidth: 440,
    maxHeight: '90%',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    padding: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.6,
    shadowRadius: 28,
    elevation: 20,
    display: 'flex',
    flexDirection: 'column',
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 16,
    paddingBottom: 14,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(255, 255, 255, 0.06)',
  },
  iconCircle: {
    width: 36,
    height: 36,
    borderRadius: 10,
    backgroundColor: 'rgba(230, 46, 76, 0.15)',
    borderWidth: 1,
    borderColor: 'rgba(230, 46, 76, 0.3)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '800',
    color: '#ffffff',
    letterSpacing: 0.2,
  },
  headerSubtitle: {
    fontSize: 11,
    color: THEME.colors.textSubtle,
    marginTop: 2,
  },
  closeBtn: {
    width: 32,
    height: 32,
    borderRadius: 8,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
  },
  scrollArea: {
    maxHeight: 440,
    flexGrow: 1,
    flexShrink: 1,
  },
  scrollContent: {
    paddingRight: 6,
    paddingBottom: 8,
  },
  avatarSection: {
    alignItems: 'center',
    marginBottom: 20,
    paddingVertical: 8,
  },
  avatarContainer: {
    position: 'relative',
    marginBottom: 12,
  },
  avatarImage: {
    width: 88,
    height: 88,
    borderRadius: 44,
    borderWidth: 3,
    borderColor: '#ff4d6d',
  },
  avatarPlaceholder: {
    width: 88,
    height: 88,
    borderRadius: 44,
    backgroundColor: '#261b40',
    borderWidth: 3,
    borderColor: 'rgba(255, 255, 255, 0.12)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarLetter: {
    fontSize: 34,
    fontWeight: '800',
    color: '#ffffff',
  },
  cameraBadge: {
    position: 'absolute',
    bottom: 0,
    right: 0,
    backgroundColor: '#e62e4c',
    width: 28,
    height: 28,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: '#161026',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.3,
    shadowRadius: 4,
  },
  avatarActions: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 6,
  },
  uploadBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(230, 46, 76, 0.2)',
    borderWidth: 1,
    borderColor: 'rgba(230, 46, 76, 0.4)',
    paddingVertical: 7,
    paddingHorizontal: 14,
    borderRadius: 8,
  },
  uploadBtnText: {
    color: '#ffffff',
    fontSize: 12,
    fontWeight: '700',
  },
  removeBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(239, 68, 68, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.25)',
    paddingVertical: 7,
    paddingHorizontal: 12,
    borderRadius: 8,
  },
  removeBtnText: {
    color: '#f87171',
    fontSize: 12,
    fontWeight: '600',
  },
  avatarNotice: {
    fontSize: 11,
    color: THEME.colors.textSubtle,
    marginTop: 2,
  },
  errorBox: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
  },
  errorText: {
    color: '#fca5a5',
    fontSize: 12,
    lineHeight: 16,
    flex: 1,
  },
  successBox: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.3)',
    borderRadius: 10,
    padding: 10,
    marginBottom: 14,
  },
  successText: {
    color: '#6ee7b7',
    fontSize: 12,
    fontWeight: '600',
    flex: 1,
  },
  inputGroup: {
    marginBottom: 14,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
    color: THEME.colors.textMuted,
    marginBottom: 6,
  },
  inputWrapper: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 44,
  },
  textInput: {
    flex: 1,
    color: '#ffffff',
    fontSize: 13,
    height: '100%',
  },
  clearBtn: {
    width: 22,
    height: 22,
    borderRadius: 11,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
    marginLeft: 6,
    ...(Platform.OS === 'web' ? ({ cursor: 'pointer', userSelect: 'none' } as any) : {}),
  },
  clearBtnLight: {
    backgroundColor: 'rgba(0, 0, 0, 0.06)',
  },
  passwordDivider: {
    marginTop: 10,
    marginBottom: 12,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
  },
  passwordSectionTitle: {
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    color: '#ff4d6d',
    marginBottom: 2,
  },
  passwordSectionHint: {
    fontSize: 10,
    color: THEME.colors.textSubtle,
  },
  passwordLabelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 6,
    gap: 8,
    flexWrap: 'wrap',
  },
  forgotCurrentLink: {
    fontSize: 11,
    fontWeight: '700',
    color: '#ff758c',
    textDecorationLine: 'underline',
  },
  forgotCurrentLinkLight: {
    color: '#e11d48',
  },
  resetByEmailBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 9,
    borderRadius: 9,
    backgroundColor: 'rgba(230, 46, 76, 0.1)',
    borderWidth: 1,
    borderColor: 'rgba(230, 46, 76, 0.28)',
  },
  resetByEmailBtnLight: {
    backgroundColor: '#fff1f2',
    borderColor: '#fecdd3',
  },
  resetByEmailText: {
    flex: 1,
    fontSize: 11,
    fontWeight: '600',
    color: '#fda4af',
  },
  resetByEmailTextLight: {
    color: '#be123c',
  },
  resetFeedbackSuccess: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 10,
    borderRadius: 9,
    backgroundColor: 'rgba(16, 185, 129, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(16, 185, 129, 0.3)',
  },
  resetFeedbackSuccessText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
    color: '#34d399',
    fontWeight: '600',
  },
  resetFeedbackError: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    padding: 10,
    borderRadius: 9,
    backgroundColor: 'rgba(239, 68, 68, 0.12)',
    borderWidth: 1,
    borderColor: 'rgba(239, 68, 68, 0.3)',
  },
  resetFeedbackErrorText: {
    flex: 1,
    fontSize: 11,
    lineHeight: 16,
    color: '#fca5a5',
    fontWeight: '600',
  },
  langRow: {
    flexDirection: 'row',
    gap: 10,
    marginBottom: 12,
  },
  langCol: {
    flex: 1,
  },
  langSelectBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.1)',
    borderRadius: 10,
    paddingHorizontal: 10,
    height: 44,
  },
  langSelectBtnLight: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
  },
  langBtnInner: {
    flexDirection: 'row',
    alignItems: 'center',
    flex: 1,
    marginRight: 4,
  },
  langFlag: {
    fontSize: 16,
    marginRight: 6,
  },
  langText: {
    fontSize: 12,
    fontWeight: '600',
    color: '#ffffff',
  },
  langTextLight: {
    color: '#1e293b',
  },
  footer: {
    flexDirection: 'row',
    gap: 10,
    marginTop: 16,
    paddingTop: 14,
    borderTopWidth: 1,
    borderTopColor: 'rgba(255, 255, 255, 0.06)',
  },
  cancelBtn: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderWidth: 1,
    borderColor: 'rgba(255, 255, 255, 0.08)',
  },
  cancelBtnText: {
    color: THEME.colors.textMuted,
    fontSize: 13,
    fontWeight: '600',
  },
  saveBtn: {
    flex: 1.4,
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    borderRadius: 10,
    backgroundColor: '#e62e4c',
    shadowColor: '#e62e4c',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.35,
    shadowRadius: 10,
  },
  saveBtnText: {
    color: '#ffffff',
    fontSize: 13,
    fontWeight: '700',
  },
  /* Light mode style overrides */
  cardLight: {
    backgroundColor: '#ffffff',
    borderColor: 'rgba(0, 0, 0, 0.08)',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 12 },
    shadowOpacity: 0.12,
    shadowRadius: 28,
  },
  headerLight: {
    borderBottomColor: 'rgba(0, 0, 0, 0.06)',
  },
  iconCircleLight: {
    backgroundColor: 'rgba(230, 46, 76, 0.08)',
    borderColor: 'rgba(230, 46, 76, 0.2)',
  },
  titleLight: {
    color: '#0f172a',
  },
  headerSubtitleLight: {
    color: '#64748b',
  },
  closeBtnLight: {
    backgroundColor: 'rgba(0, 0, 0, 0.05)',
  },
  avatarPlaceholderLight: {
    backgroundColor: '#f1f5f9',
    borderColor: '#cbd5e1',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.06,
    shadowRadius: 6,
  },
  avatarLetterLight: {
    color: '#0f172a',
  },
  cameraBadgeLight: {
    borderColor: '#ffffff',
  },
  uploadBtnLight: {
    backgroundColor: 'rgba(230, 46, 76, 0.08)',
    borderColor: 'rgba(230, 46, 76, 0.25)',
  },
  uploadBtnTextLight: {
    color: '#e62e4c',
  },
  avatarNoticeLight: {
    color: '#64748b',
  },
  labelLight: {
    color: '#334155',
  },
  inputWrapperLight: {
    backgroundColor: '#f8fafc',
    borderColor: '#e2e8f0',
  },
  textInputLight: {
    color: '#0f172a',
  },
  passwordDividerLight: {
    borderTopColor: 'rgba(0, 0, 0, 0.06)',
  },
  passwordSectionHintLight: {
    color: '#64748b',
  },
  footerLight: {
    borderTopColor: 'rgba(0, 0, 0, 0.06)',
  },
  cancelBtnLight: {
    backgroundColor: '#f1f5f9',
    borderColor: '#e2e8f0',
  },
  cancelBtnTextLight: {
    color: '#475569',
  },
});
