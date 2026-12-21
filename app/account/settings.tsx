import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  Alert,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { BackPillButton } from "@/components/ui/back-pill-button";
import { BrandPill } from "@/components/ui/brand-pill";
import { ScreenCard } from "@/components/ui/screen-card";
import { theme } from "@/constants/theme";
import {
  buildSessionPatchFromAuthUser,
  deleteAccountWithBackend,
  updateCurrentUserWithBackend,
} from "@/services/auth-api";
import {
  resetMobileSession,
  updateMobileSession,
  useMobileSession,
} from "@/services/mobile-session";
import { showFlashFeedback } from "@/services/flash-feedback";
import { unregisterPushTokenForLogout } from "@/services/notifications";
import {
  createThemedStyles,
  setColorModePreference,
  tc,
  useColorModePreference,
  type ColorModePreference,
} from "@/constants/color-mode";

type EditingField = "email" | "name" | "phone" | "password" | "delete" | null;

const APPEARANCE_OPTIONS: { label: string; value: ColorModePreference }[] = [
  { label: "Auto", value: "system" },
  { label: "Light", value: "light" },
  { label: "Dark", value: "dark" },
];

export default function SettingsScreen() {
  const router = useRouter();
  const session = useMobileSession();
  const [editingField, setEditingField] = useState<EditingField>(null);
  const [settingsName, setSettingsName] = useState(session.name);
  const [settingsEmail, setSettingsEmail] = useState(session.email);
  const [settingsPhone, setSettingsPhone] = useState(session.phoneNumber);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [settingsNotice, setSettingsNotice] = useState<{
    text: string;
    type: "error" | "success";
  } | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [deletePassword, setDeletePassword] = useState("");
  const [isDeleting, setIsDeleting] = useState(false);
  const colorModePreference = useColorModePreference();

  const trimmedEmail = settingsEmail.trim().toLowerCase();
  const isEmailChanging =
    Boolean(trimmedEmail) && trimmedEmail !== session.email.trim().toLowerCase();
  const isPasswordChanging = newPassword.length > 0;
  const needsCurrentPassword = isEmailChanging || isPasswordChanging;

  useEffect(() => {
    if (!session.isAuthenticated) {
      router.replace("/login");
    }
  }, [router, session.isAuthenticated]);

  useEffect(() => {
    setSettingsName(session.name);
    setSettingsEmail(session.email);
    setSettingsPhone(session.phoneNumber);
  }, [session.email, session.name, session.phoneNumber]);

  const showNotice = (text: string, type: "error" | "success") => {
    setSettingsNotice({ text, type });
  };

  const handleSaveSettings = async () => {
    if (!session.authToken || isSaving) {
      return;
    }

    if (!settingsName.trim()) {
      showNotice("Your name can't be empty.", "error");
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      showNotice("Enter a valid email address.", "error");
      return;
    }

    if (isPasswordChanging) {
      if (newPassword.length < 6) {
        showNotice("Your new password must be at least 6 characters.", "error");
        return;
      }

      if (newPassword !== confirmNewPassword) {
        showNotice("The new passwords don't match.", "error");
        return;
      }
    }

    if (needsCurrentPassword && !currentPassword) {
      setEditingField(isPasswordChanging ? "password" : "email");
      showNotice(
        isPasswordChanging
          ? "Enter your current password to change it."
          : "Enter your current password to change your email.",
        "error",
      );
      return;
    }

    setIsSaving(true);
    setSettingsNotice(null);
    const result = await updateCurrentUserWithBackend(session.authToken, {
      ...(needsCurrentPassword ? { current_password: currentPassword } : {}),
      ...(isPasswordChanging ? { password: newPassword } : {}),
      email: trimmedEmail,
      name: settingsName.trim(),
      phone_number: settingsPhone.trim() || undefined,
    });

    if (!result.ok) {
      setIsSaving(false);
      showNotice(result.error, "error");
      return;
    }

    await updateMobileSession(
      buildSessionPatchFromAuthUser(result.user, result.token),
    );
    setCurrentPassword("");
    setNewPassword("");
    setConfirmNewPassword("");
    setEditingField(null);
    setIsSaving(false);
    showNotice(result.message || "Account updated successfully.", "success");
  };

  const handleLogout = async () => {
    const { authToken, id: userId } = session;

    if (authToken) {
      // Don't make logging out wait for the network.
      void unregisterPushTokenForLogout({ authToken, userId });
    }

    await resetMobileSession();
    router.replace("/login");
  };

  const deleteAccount = async () => {
    if (!session.authToken || isDeleting) {
      return;
    }

    setIsDeleting(true);
    setSettingsNotice(null);
    const result = await deleteAccountWithBackend(
      session.authToken,
      deletePassword,
    );
    setIsDeleting(false);

    if (!result.ok) {
      showNotice(result.error, "error");
      return;
    }

    await resetMobileSession();
    showFlashFeedback(result.message || "Your account has been deleted.");
    router.replace("/login");
  };

  const confirmDeleteAccount = () => {
    if (!deletePassword) {
      showNotice("Enter your password to delete your account.", "error");
      return;
    }

    Alert.alert(
      "Delete your account?",
      session.isStoreOwner
        ? "Your account, store, products and chats will be deleted for good. Any paid time left is lost."
        : "Your account, saved stores and chats will be deleted for good. Any paid time left is lost.",
      [
        { style: "cancel", text: "Cancel" },
        {
          onPress: () => void deleteAccount(),
          style: "destructive",
          text: "Delete account",
        },
      ],
    );
  };

  if (!session.isAuthenticated) {
    return (
      <SafeAreaView edges={["top"]} style={styles.safeArea}>
        <StatusBar style="auto" />
        <View style={styles.loadingWrap}>
          <Text style={styles.loadingText}>Opening login...</Text>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <StatusBar style="auto" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 12 : 0}
        style={styles.keyboardAvoidingView}
      >
        <ScrollView
          bounces={false}
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.page}>
            <View style={styles.header}>
              <BackPillButton fallbackHref="/(tabs)/home" />
              <Text style={styles.headerBrand}>Neara</Text>
            </View>

            <ScreenCard style={styles.panel}>
              <BrandPill label="Neara" />
              <Text style={styles.title}>Settings</Text>

              <View style={styles.settingsStack}>
                <View>
                  <Text style={styles.groupLabel}>Account</Text>
                  <View style={styles.settingsGroup}>
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() =>
                        setEditingField((current) =>
                          current === "name" ? null : "name",
                        )
                      }
                      style={styles.settingRow}
                    >
                      <Text style={styles.settingLabel}>Display name</Text>
                      <View style={styles.settingValueRow}>
                        <Text style={styles.settingValue}>
                          {settingsName || "Add name"}
                        </Text>
                        <Ionicons
                          color={tc("#7F8EAD")}
                          name="chevron-forward"
                          size={16}
                        />
                      </View>
                    </TouchableOpacity>
                    {editingField === "name" ? (
                      <View style={styles.inlineFieldWrap}>
                        <TextInput
                          onChangeText={setSettingsName}
                          placeholder="Your name"
                          placeholderTextColor={tc("#7F8EAD")}
                          selectionColor={tc(theme.colors.accent)}
                          style={styles.textField}
                          value={settingsName}
                        />
                      </View>
                    ) : null}

                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() =>
                        setEditingField((current) =>
                          current === "email" ? null : "email",
                        )
                      }
                      style={styles.settingRow}
                    >
                      <Text style={styles.settingLabel}>Email</Text>
                      <View style={styles.settingValueRow}>
                        <Text numberOfLines={1} style={styles.settingValue}>
                          {settingsEmail || "Add email"}
                        </Text>
                        <Ionicons
                          color={tc("#7F8EAD")}
                          name="chevron-forward"
                          size={16}
                        />
                      </View>
                    </TouchableOpacity>
                    {editingField === "email" ? (
                      <View style={styles.inlineFieldWrap}>
                        <TextInput
                          autoCapitalize="none"
                          keyboardType="email-address"
                          onChangeText={setSettingsEmail}
                          placeholder="you@example.com"
                          placeholderTextColor={tc("#7F8EAD")}
                          selectionColor={tc(theme.colors.accent)}
                          style={styles.textField}
                          textContentType="emailAddress"
                          value={settingsEmail}
                        />
                        {isEmailChanging && !isPasswordChanging ? (
                          <TextInput
                            autoCapitalize="none"
                            autoComplete="current-password"
                            onChangeText={setCurrentPassword}
                            placeholder="Current password (required)"
                            placeholderTextColor={tc("#7F8EAD")}
                            secureTextEntry
                            selectionColor={tc(theme.colors.accent)}
                            style={[styles.textField, styles.stackedField]}
                            textContentType="password"
                            value={currentPassword}
                          />
                        ) : null}
                      </View>
                    ) : null}

                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() =>
                        setEditingField((current) =>
                          current === "phone" ? null : "phone",
                        )
                      }
                      style={styles.settingRow}
                    >
                      <Text style={styles.settingLabel}>Phone</Text>
                      <View style={styles.settingValueRow}>
                        {settingsPhone ? (
                          <Text numberOfLines={1} style={styles.settingValue}>
                            {settingsPhone}
                          </Text>
                        ) : (
                          <View style={styles.addPhoneRow}>
                            <Ionicons
                              color={tc("#4A88FF")}
                              name="add-circle-outline"
                              size={16}
                              style={styles.addIcon}
                            />
                            <Text style={styles.addPhoneText}>
                              Add phone number
                            </Text>
                          </View>
                        )}
                        <Ionicons
                          color={tc("#7F8EAD")}
                          name="chevron-forward"
                          size={16}
                        />
                      </View>
                    </TouchableOpacity>
                    {editingField === "phone" ? (
                      <View style={styles.inlineFieldWrap}>
                        <TextInput
                          keyboardType="phone-pad"
                          onChangeText={setSettingsPhone}
                          placeholder="0800 000 0000"
                          placeholderTextColor={tc("#7F8EAD")}
                          selectionColor={tc(theme.colors.accent)}
                          style={styles.textField}
                          value={settingsPhone}
                        />
                      </View>
                    ) : null}
                  </View>
                </View>

                <View>
                  <Text style={styles.groupLabel}>Security</Text>
                  <View style={styles.settingsGroup}>
                    <TouchableOpacity
                      activeOpacity={0.7}
                      onPress={() =>
                        setEditingField((current) =>
                          current === "password" ? null : "password",
                        )
                      }
                      style={styles.settingRow}
                    >
                      <Text style={styles.settingLabel}>Password</Text>
                      <View style={styles.settingValueRow}>
                        <Text style={styles.settingValue}>Change</Text>
                        <Ionicons
                          color={tc("#7F8EAD")}
                          name="chevron-forward"
                          size={16}
                        />
                      </View>
                    </TouchableOpacity>
                    {editingField === "password" ? (
                      <View style={styles.inlineFieldWrap}>
                        <TextInput
                          autoCapitalize="none"
                          autoComplete="current-password"
                          onChangeText={setCurrentPassword}
                          placeholder="Current password"
                          placeholderTextColor={tc("#7F8EAD")}
                          secureTextEntry
                          selectionColor={tc(theme.colors.accent)}
                          style={styles.textField}
                          textContentType="password"
                          value={currentPassword}
                        />
                        <TextInput
                          autoCapitalize="none"
                          autoComplete="new-password"
                          onChangeText={setNewPassword}
                          placeholder="New password (at least 6 characters)"
                          placeholderTextColor={tc("#7F8EAD")}
                          secureTextEntry
                          selectionColor={tc(theme.colors.accent)}
                          style={[styles.textField, styles.stackedField]}
                          textContentType="newPassword"
                          value={newPassword}
                        />
                        <TextInput
                          autoCapitalize="none"
                          autoComplete="new-password"
                          onChangeText={setConfirmNewPassword}
                          placeholder="Confirm new password"
                          placeholderTextColor={tc("#7F8EAD")}
                          secureTextEntry
                          selectionColor={tc(theme.colors.accent)}
                          style={[styles.textField, styles.stackedField]}
                          textContentType="newPassword"
                          value={confirmNewPassword}
                        />
                        <Text style={styles.fieldHint}>
                          Changing your password signs you out on your other
                          devices.
                        </Text>
                      </View>
                    ) : null}
                  </View>
                </View>

                <View>
                  <Text style={styles.groupLabel}>Appearance</Text>
                  <View style={styles.appearanceSegment}>
                    {APPEARANCE_OPTIONS.map((option) => {
                      const selected = colorModePreference === option.value;

                      return (
                        <TouchableOpacity
                          key={option.value}
                          accessibilityRole="radio"
                          accessibilityState={{ selected }}
                          activeOpacity={0.8}
                          onPress={() => setColorModePreference(option.value)}
                          style={[
                            styles.appearanceOption,
                            selected && styles.appearanceOptionSelected,
                          ]}
                        >
                          <Text
                            style={[
                              styles.appearanceOptionText,
                              selected && styles.appearanceOptionTextSelected,
                            ]}
                          >
                            {option.label}
                          </Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                </View>

                <View style={styles.logoutSection}>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={handleLogout}
                    style={styles.logoutRow}
                  >
                    <Ionicons
                      color={tc("#D9E1F0")}
                      name="log-out-outline"
                      size={16}
                      style={styles.logoutIcon}
                    />
                    <Text style={styles.logoutText}>Log out</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    activeOpacity={0.7}
                    onPress={() => {
                      setDeletePassword("");
                      setEditingField((current) =>
                        current === "delete" ? null : "delete",
                      );
                    }}
                    style={styles.logoutRow}
                  >
                    <Ionicons
                      color={tc("#F87171", "text")}
                      name="trash-outline"
                      size={16}
                      style={styles.logoutIcon}
                    />
                    <Text style={styles.deleteText}>Delete account</Text>
                  </TouchableOpacity>
                  {editingField === "delete" ? (
                    <View style={styles.inlineFieldWrap}>
                      <Text style={styles.fieldHint}>
                        This permanently deletes your account
                        {session.isStoreOwner
                          ? ", store, products and chats"
                          : ", saved stores and chats"}
                        . It can&apos;t be undone.
                      </Text>
                      <TextInput
                        autoCapitalize="none"
                        autoComplete="current-password"
                        onChangeText={setDeletePassword}
                        placeholder="Your password"
                        placeholderTextColor={tc("#7F8EAD")}
                        secureTextEntry
                        selectionColor={tc(theme.colors.accent)}
                        style={[styles.textField, styles.stackedField]}
                        textContentType="password"
                        value={deletePassword}
                      />
                      <TouchableOpacity
                        activeOpacity={0.8}
                        disabled={isDeleting}
                        onPress={confirmDeleteAccount}
                        style={[
                          styles.deleteButton,
                          isDeleting && styles.saveButtonDisabled,
                        ]}
                      >
                        <Text style={styles.deleteButtonText}>
                          {isDeleting ? "Deleting..." : "Delete my account"}
                        </Text>
                      </TouchableOpacity>
                    </View>
                  ) : null}
                </View>

                {settingsNotice ? (
                  <View
                    style={[
                      styles.notice,
                      settingsNotice.type === "error"
                        ? styles.noticeError
                        : styles.noticeSuccess,
                    ]}
                  >
                    <Text style={styles.noticeText}>{settingsNotice.text}</Text>
                  </View>
                ) : null}

                <TouchableOpacity
                  activeOpacity={0.8}
                  disabled={isSaving}
                  onPress={() => void handleSaveSettings()}
                  style={[
                    styles.saveButton,
                    isSaving && styles.saveButtonDisabled,
                  ]}
                >
                  <Text
                    style={[
                      styles.saveButtonText,
                      isSaving && styles.saveButtonTextDisabled,
                    ]}
                  >
                    {isSaving ? "Saving..." : "Save Changes"}
                  </Text>
                </TouchableOpacity>
              </View>
            </ScreenCard>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = createThemedStyles({
  safeArea: {
    flex: 1,
    backgroundColor: "transparent",
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 32,
  },
  loadingWrap: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
    paddingHorizontal: 24,
  },
  loadingText: {
    color: theme.colors.mutedText,
    fontSize: 14,
    textAlign: "center",
  },
  page: {
    width: "100%",
  },
  keyboardAvoidingView: {
    flex: 1,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 28,
  },
  headerBrand: {
    color: "#B8C2D9",
    fontSize: 12,
    letterSpacing: 2.2,
    textTransform: "uppercase",
  },
  panel: {
    padding: theme.form.containerPadding,
  },
  title: {
    color: theme.colors.text,
    fontSize: 30,
    fontWeight: "700",
    marginTop: 16,
  },
  settingsStack: {
    gap: theme.form.sectionGap,
    marginTop: theme.form.sectionGap,
  },
  groupLabel: {
    color: "#B8C2D9",
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.8,
    marginBottom: 12,
    textTransform: "uppercase",
  },
  settingsGroup: {
    borderBottomColor: "rgba(255,255,255,0.10)",
    borderBottomWidth: 1,
    borderTopColor: "rgba(255,255,255,0.10)",
    borderTopWidth: 1,
  },
  settingRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    paddingVertical: 16,
  },
  settingValueRow: {
    alignItems: "center",
    flexDirection: "row",
    flexShrink: 1,
    gap: 8,
  },
  addPhoneRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 6,
  },
  addIcon: {
    marginTop: 1,
  },
  addPhoneText: {
    color: "#4A88FF",
    fontSize: 14,
    fontWeight: "500",
  },
  settingLabel: {
    color: "#C7D2E5",
    fontSize: 14,
  },
  settingValue: {
    color: theme.colors.text,
    flexShrink: 1,
    fontSize: 14,
    fontWeight: "500",
    textAlign: "right",
  },
  inlineFieldWrap: {
    paddingTop: theme.form.labelGap,
    paddingBottom: theme.form.fieldGap,
  },
  textField: {
    minHeight: theme.controls.inputHeight,
    backgroundColor: theme.form.inputBackground,
    borderColor: theme.form.inputBorder,
    borderRadius: theme.form.inputRadius,
    borderWidth: 1,
    color: theme.colors.text,
    fontSize: 15,
    paddingHorizontal: theme.form.inputPaddingHorizontal,
    paddingVertical: theme.form.inputPaddingVertical,
  },
  stackedField: {
    marginTop: 10,
  },
  fieldHint: {
    color: theme.colors.mutedText,
    fontSize: 12,
    lineHeight: 17,
    marginTop: 8,
  },
  appearanceSegment: {
    backgroundColor: "rgba(255,255,255,0.05)",
    borderColor: theme.colors.borderSoft,
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    marginTop: 4,
    padding: 4,
  },
  appearanceOption: {
    alignItems: "center",
    borderRadius: 999,
    flex: 1,
    paddingVertical: 10,
  },
  appearanceOptionSelected: {
    backgroundColor: theme.colors.accent,
  },
  appearanceOptionText: {
    color: theme.colors.mutedText,
    fontSize: 14,
    fontWeight: "700",
  },
  appearanceOptionTextSelected: {
    color: "#FFFFFF",
  },
  logoutSection: {
    borderTopColor: "rgba(255,255,255,0.10)",
    borderTopWidth: 1,
    marginTop: 20,
    paddingTop: 16,
  },
  logoutRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  logoutIcon: {
    marginTop: 1,
  },
  logoutText: {
    color: "#D9E1F0",
    fontSize: 14,
    fontWeight: "500",
    paddingVertical: 16,
  },
  deleteText: {
    color: "#F87171",
    fontSize: 14,
    fontWeight: "500",
    paddingVertical: 16,
  },
  deleteButton: {
    alignItems: "center",
    backgroundColor: "#DC2626",
    borderRadius: 16,
    marginTop: 12,
    paddingVertical: 14,
  },
  deleteButtonText: {
    color: "#FFFFFF",
    fontSize: 15,
    fontWeight: "700",
  },
  notice: {
    backgroundColor: "rgba(16, 185, 129, 0.12)",
    borderColor: "rgba(16, 185, 129, 0.18)",
    borderRadius: 16,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  noticeError: {
    backgroundColor: "rgba(239,68,68,0.14)",
    borderColor: "rgba(248,113,113,0.35)",
  },
  noticeSuccess: {
    backgroundColor: "rgba(16,185,129,0.14)",
    borderColor: "rgba(16,185,129,0.32)",
  },
  noticeText: {
    color: "#D9E4FF",
    fontSize: 14,
  },
  saveButton: {
    alignItems: "center",
    backgroundColor: "rgba(74,136,255,0.12)",
    borderColor: "rgba(74,136,255,0.20)",
    borderRadius: theme.form.inputRadius,
    borderWidth: 1,
    justifyContent: "center",
    marginTop: theme.form.labelGap,
    minHeight: theme.controls.inputHeight,
    paddingHorizontal: 20,
    width: "100%",
  },
  saveButtonDisabled: {
    opacity: 0.6,
  },
  saveButtonText: {
    color: "#4A88FF",
    fontSize: 16,
    fontWeight: "600",
  },
  saveButtonTextDisabled: {
    color: "#7F8EAD",
  },
  primaryButton: {
    alignItems: "center",
    backgroundColor: "#F5F7FB",
    borderRadius: 16,
    justifyContent: "center",
    minHeight: 52,
    paddingHorizontal: 20,
  },
  primaryButtonDisabled: {
    opacity: 0.72,
  },
  primaryButtonText: {
    color: "#0A0F1F",
    fontSize: 14,
    fontWeight: "700",
  },
}, {
  keepColor: ["appearanceOptionTextSelected", "deleteButtonText"],
});
