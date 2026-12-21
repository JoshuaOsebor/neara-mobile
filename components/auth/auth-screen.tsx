import Ionicons from "@expo/vector-icons/Ionicons";
import { type Href, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { Button } from "@/components/ui/button";
import { NearaLogo } from "@/components/ui/neara-logo";
import { theme } from "@/constants/theme";
import {
  buildSessionPatchFromAuthUser,
  loginWithBackend,
  refreshMobileSessionFromBackend,
} from "@/services/auth-api";
import { buildPostLoginHref } from "@/services/auth-routing";
import { showFlashFeedback } from "@/services/flash-feedback";
import {
  updateMobileSession,
  useMobileSession,
} from "@/services/mobile-session";
import { createThemedStyles, tc } from "@/constants/color-mode";

type Notice = {
  type: "error" | "success";
  text: string;
} | null;

type LoginErrors = {
  email?: string;
  password?: string;
};

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function getLoginFieldError(field: "email" | "password", value: string) {
  if (field === "email") {
    const trimmedValue = value.trim();

    if (!trimmedValue) {
      return "Email is required.";
    }

    return isValidEmail(trimmedValue) ? undefined : "Enter a valid email.";
  }

  // At login only require a password; the server decides whether it is right
  // (length rules belong to sign-up / password change).
  return value ? undefined : "Password is required.";
}

export function AuthScreen({
  brandSubtitle,
  brandTitle,
  defaultReturnTo,
  footerHref,
  footerLinkLabel,
  footerPrefix,
  introEyebrow,
  introText,
  loginMode = "default",
  returnTo,
}: {
  brandSubtitle: string;
  brandTitle: string;
  defaultReturnTo: Href;
  footerHref: Href;
  footerLinkLabel: string;
  footerPrefix: string;
  introEyebrow: string;
  introText: string;
  loginMode?: "default" | "owner";
  returnTo?: string | null;
}) {
  const router = useRouter();
  const session = useMobileSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [errors, setErrors] = useState<LoginErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { width: windowWidth } = useWindowDimensions();
  const isSmallScreen = windowWidth < 380;
  const horizontalInset = windowWidth < 340 ? 14 : isSmallScreen ? 16 : 20;

  const hydrated = true;
  const hasSession = session.isAuthenticated;


  useEffect(() => {
    if (!hydrated || !hasSession) {
      return;
    }

    const nextHref = buildPostLoginHref({
      fallbackHref: defaultReturnTo,
      isStoreOwner: session.isStoreOwner,
      primaryStoreId: session.primaryStoreId,
      returnTo,
    });

    router.replace(nextHref);
  }, [
    defaultReturnTo,
    hasSession,
    hydrated,
    loginMode,
    router,
    returnTo,
    session.isStoreOwner,
    session.primaryStoreId,
  ]);

  const setFieldValue = (field: "email" | "password", value: string) => {
    if (field === "email") {
      setEmail(value);
    } else {
      setPassword(value);
    }

    // While typing, only clear an existing error (validation runs on blur and
    // on submit), so autofill or a quick edit never leaves the form "stuck".
    setErrors((current) => {
      if (!current[field] || getLoginFieldError(field, value)) {
        return current;
      }

      const next = { ...current };
      delete next[field];
      return next;
    });

    setNotice(null);
  };

  const handleFieldBlur = (field: "email" | "password") => {
    const value = field === "email" ? email : password;

    if (!value) {
      // Leaving an empty field is not an error until the user tries to submit.
      return;
    }

    setErrors((current) => {
      const next = { ...current };
      const fieldError = getLoginFieldError(field, value);

      if (fieldError) {
        next[field] = fieldError;
      } else {
        delete next[field];
      }

      return next;
    });
  };

  const handleSubmit = async () => {
    if (isSubmitting) {
      return;
    }

    const nextErrors: LoginErrors = {};
    const emailError = getLoginFieldError("email", email);
    const passwordError = getLoginFieldError("password", password);

    if (emailError) {
      nextErrors.email = emailError;
    }

    if (passwordError) {
      nextErrors.password = passwordError;
    }

    setErrors(nextErrors);

    if (emailError || passwordError) {
      setNotice(null);
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    const result = await loginWithBackend({
      email: email.trim().toLowerCase(),
      password,
    });

    if (!result.ok) {
      setIsSubmitting(false);
      setNotice({
        type: "error",
        text: result.error,
      });
      return;
    }

    await updateMobileSession(
      buildSessionPatchFromAuthUser(result.user, result.token),
    );

    await refreshMobileSessionFromBackend({ force: true });

    setIsSubmitting(false);
    showFlashFeedback(result.message || "Login successful.");
    // Navigation happens once, in the effect above, as soon as the session is
    // set, using the account's real role (customer vs store owner).
  };

  if (!hydrated) {
    return (
      <SafeAreaView edges={["top"]} style={styles.safeArea}>
        <StatusBar style="auto" />
        <View style={styles.loadingWrap}>
          <Text style={styles.loadingText}>Loading...</Text>
        </View>
      </SafeAreaView>
    );
  }

  if (hasSession) {
    return (
      <SafeAreaView edges={["top"]} style={styles.safeArea}>
        <StatusBar style="auto" />
        <View style={styles.loadingWrap}>
          <Text style={styles.loadingText}>Opening your account...</Text>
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
          contentContainerStyle={[
            styles.scrollContent,
            {
              paddingHorizontal: horizontalInset,
              paddingBottom: isSmallScreen ? 28 : 36,
              paddingTop: isSmallScreen ? 18 : 24,
            },
          ]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.page}>
            <View
              style={[
                styles.heroGlowPrimary,
                {
                  height: isSmallScreen ? 140 : 180,
                  left: isSmallScreen ? -36 : -48,
                  width: isSmallScreen ? 140 : 180,
                },
              ]}
            />
            <View
              style={[
                styles.heroGlowSecondary,
                {
                  bottom: isSmallScreen ? 70 : 90,
                  height: isSmallScreen ? 112 : 140,
                  width: isSmallScreen ? 112 : 140,
                },
              ]}
            />
            <View
              style={[
                styles.cardStack,
                isSmallScreen ? styles.cardStackSmall : null,
              ]}
            >
              <View
                style={[
                  styles.brandHeader,
                  isSmallScreen ? styles.brandHeaderSmall : null,
                ]}
              >
                <View style={styles.brandBadge}>
                  <Text style={styles.brandBadgeText}>
                    {loginMode === "owner" ? "Store Access" : "Customer Access"}
                  </Text>
                </View>
                <View
                  style={[
                    styles.brandMark,
                    isSmallScreen ? styles.brandMarkSmall : null,
                  ]}
                >
                  <View style={styles.brandGlow} />
                  <NearaLogo size={isSmallScreen ? 44 : 50} />
                </View>

                <View style={styles.brandTextWrap}>
                  <Text
                    style={[
                      styles.brandTitle,
                      isSmallScreen ? styles.brandTitleSmall : null,
                    ]}
                  >
                    {brandTitle}
                  </Text>
                  <Text
                    style={[
                      styles.brandSubtitle,
                      isSmallScreen ? styles.brandSubtitleSmall : null,
                    ]}
                  >
                    {brandSubtitle}
                  </Text>
                </View>
              </View>

              <View
                style={[
                  styles.formCard,
                  isSmallScreen ? styles.formCardSmall : null,
                ]}
              >
                <View style={styles.introBlock}>
                  <Text style={styles.introEyebrow}>{introEyebrow}</Text>
                  <Text style={styles.introText}>{introText}</Text>
                  <View style={styles.trustRow}>
                    <View style={styles.trustPill}>
                      <Ionicons
                        color={tc(theme.colors.accent)}
                        name="shield-checkmark-outline"
                        size={14}
                      />
                      <Text style={styles.trustPillText}>Real stores</Text>
                    </View>
                    <View style={styles.trustPill}>
                      <Ionicons
                        color={tc(theme.colors.accent)}
                        name="chatbubble-ellipses-outline"
                        size={14}
                      />
                      <Text style={styles.trustPillText}>Live chat</Text>
                    </View>
                  </View>
                </View>

                <View style={styles.formStack}>
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Email</Text>
                    <View
                      style={[
                        styles.inputShell,
                        errors.email && styles.inputShellError,
                      ]}
                    >
                      <Ionicons color={tc("#7F8EAD")} name="mail-outline" size={18} />
                      <TextInput
                        autoCapitalize="none"
                        autoComplete="email"
                        autoCorrect={false}
                        importantForAutofill="yes"
                        keyboardType="email-address"
                        onBlur={() => handleFieldBlur("email")}
                        returnKeyType="next"
                        textContentType="username"
                        onChangeText={(value) => setFieldValue("email", value)}
                        placeholder="Enter your email"
                        placeholderTextColor={tc(theme.colors.mutedText)}
                        selectionColor={tc(theme.colors.accent)}
                        style={styles.input}
                        value={email}
                      />
                    </View>
                    {errors.email ? (
                      <Text style={styles.errorText}>{errors.email}</Text>
                    ) : null}
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Password</Text>
                    <View
                      style={[
                        styles.inputShell,
                        errors.password && styles.inputShellError,
                      ]}
                    >
                      <Ionicons
                        color={tc("#7F8EAD")}
                        name="lock-closed-outline"
                        size={18}
                      />
                      <TextInput
                        autoCapitalize="none"
                        autoComplete="current-password"
                        autoCorrect={false}
                        importantForAutofill="yes"
                        onBlur={() => handleFieldBlur("password")}
                        onSubmitEditing={() => void handleSubmit()}
                        returnKeyType="go"
                        textContentType="password"
                        onChangeText={(value) =>
                          setFieldValue("password", value)
                        }
                        placeholder="Enter your password"
                        placeholderTextColor={tc(theme.colors.mutedText)}
                        secureTextEntry={!showPassword}
                        selectionColor={tc(theme.colors.accent)}
                        style={styles.input}
                        value={password}
                      />
                      <TouchableOpacity
                        activeOpacity={0.85}
                        onPress={() => setShowPassword((current) => !current)}
                      >
                        <Ionicons
                          color={tc("#B8C2D9")}
                          name={
                            showPassword ? "eye-off-outline" : "eye-outline"
                          }
                          size={18}
                        />
                      </TouchableOpacity>
                    </View>
                    {errors.password ? (
                      <Text style={styles.errorText}>{errors.password}</Text>
                    ) : null}
                    <Text
                      accessibilityRole="link"
                      onPress={() =>
                        router.push({
                          params: { email: email.trim() },
                          pathname: "/auth/forgot-password",
                        })
                      }
                      style={styles.forgotLink}
                    >
                      Forgot password?
                    </Text>
                  </View>

                  {notice ? (
                    <View
                      style={[
                        styles.notice,
                        notice.type === "error"
                          ? styles.noticeError
                          : styles.noticeSuccess,
                      ]}
                    >
                      <Text style={styles.noticeText}>{notice.text}</Text>
                    </View>
                  ) : null}

                  <Button
                    label={isSubmitting ? "Logging in..." : "Log In"}
                    onPress={handleSubmit}
                    disabled={isSubmitting}
                  />
                </View>
              </View>

              <Text style={styles.footerText}>
                {footerPrefix}{" "}
                <Text
                  onPress={() => router.push(footerHref)}
                  style={styles.footerLink}
                >
                  {footerLinkLabel}
                </Text>
              </Text>
            </View>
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
  keyboardAvoidingView: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 20,
    paddingTop: 24,
    paddingBottom: 36,
  },
  page: {
    flex: 1,
    justifyContent: "center",
    position: "relative",
  },
  heroGlowPrimary: {
    position: "absolute",
    top: 20,
    left: -48,
    width: 180,
    height: 180,
    borderRadius: 999,
    backgroundColor: theme.colors.glowSoft,
  },
  heroGlowSecondary: {
    position: "absolute",
    right: -30,
    bottom: 90,
    width: 140,
    height: 140,
    borderRadius: 999,
    backgroundColor: theme.colors.glowSoft,
  },
  cardStack: {
    gap: 18,
  },
  cardStackSmall: {
    gap: 14,
  },
  brandHeader: {
    alignItems: "center",
    gap: 14,
    paddingTop: 8,
  },
  brandBadge: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: "rgba(74,136,255,0.16)",
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  brandBadgeText: {
    color: theme.colors.subduedText,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 0.8,
    textTransform: "uppercase",
  },
  brandHeaderSmall: {
    gap: 10,
    paddingTop: 2,
  },
  brandMark: {
    width: 72,
    height: 72,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
    shadowColor: theme.colors.shadow,
    shadowOpacity: 0.28,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 12 },
    elevation: 8,
  },
  brandGlow: {
    ...StyleSheet.absoluteFill,
    backgroundColor: theme.colors.glow,
    borderRadius: 24,
  },
  brandMarkSmall: {
    borderRadius: 20,
    height: 64,
    width: 64,
  },
  brandMarkText: {
    color: theme.colors.text,
    fontSize: 24,
    fontWeight: "800",
  },
  brandTextWrap: {
    alignItems: "center",
    gap: 6,
  },
  brandMarkTextSmall: {
    fontSize: 22,
  },
  brandTitle: {
    color: theme.colors.text,
    fontSize: 30,
    fontWeight: "800",
    letterSpacing: -0.8,
  },
  brandTitleSmall: {
    fontSize: 26,
  },
  brandSubtitle: {
    color: theme.colors.mutedText,
    fontSize: 15,
  },
  brandSubtitleSmall: {
    fontSize: 14,
  },
  formCard: {
    borderRadius: 30,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surfaceCard,
    padding: theme.form.containerPadding,
    shadowColor: theme.colors.shadow,
    shadowOpacity: 0.34,
    shadowRadius: 28,
    shadowOffset: { width: 0, height: 16 },
    elevation: 10,
  },
  formCardSmall: {
    borderRadius: 24,
    padding: theme.form.containerPaddingCompact,
  },
  introBlock: {
    marginBottom: theme.form.sectionGap,
  },
  introEyebrow: {
    color: theme.colors.accentStrong,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.9,
    textTransform: "uppercase",
  },
  introText: {
    marginTop: 8,
    color: theme.colors.subduedText,
    fontSize: 16,
    lineHeight: 24,
  },
  trustRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 10,
    marginTop: 14,
  },
  trustPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 999,
    borderWidth: 1,
    borderColor: theme.colors.border,
    backgroundColor: theme.colors.surfaceElevated,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  trustPillText: {
    color: theme.colors.subduedText,
    fontSize: 12,
    fontWeight: "700",
  },
  formStack: {
    gap: theme.form.fieldGap,
  },
  fieldGroup: {
    gap: theme.form.labelGap,
  },
  fieldLabel: {
    color: theme.colors.subduedText,
    fontSize: 13,
    fontWeight: "700",
    letterSpacing: 0,
  },
  inputShell: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    minHeight: theme.controls.inputHeight,
    borderRadius: theme.form.inputRadius,
    borderWidth: 1,
    borderColor: theme.form.inputBorder,
    backgroundColor: theme.form.inputBackground,
    paddingHorizontal: theme.form.inputPaddingHorizontal,
    paddingVertical: theme.form.inputPaddingVertical,
  },
  inputShellError: {
    borderColor: theme.colors.borderStrong,
  },
  input: {
    flex: 1,
    color: theme.colors.text,
    fontSize: 15,
    paddingVertical: 0,
  },
  errorText: {
    color: theme.colors.subduedText,
    fontSize: 12,
  },
  notice: {
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  noticeError: {
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surfaceElevated,
  },
  noticeSuccess: {
    borderColor: theme.colors.borderStrong,
    backgroundColor: "rgba(74,136,255,0.16)",
  },
  noticeText: {
    color: theme.colors.text,
    fontSize: 13,
    lineHeight: 19,
  },
  submitButton: {
    borderRadius: 20,
    backgroundColor: theme.colors.text,
    paddingVertical: 16,
    alignItems: "center",
    justifyContent: "center",
    shadowColor: theme.colors.shadow,
    shadowOpacity: 0.16,
    shadowRadius: 14,
    shadowOffset: { width: 0, height: 8 },
    elevation: 4,
  },
  submitButtonDisabled: {
    backgroundColor: theme.button.secondaryBackground,
  },
  submitButtonText: {
    color: "#0A0F1F",
    fontSize: 16,
    fontWeight: "800",
  },
  submitButtonTextDisabled: {
    color: theme.colors.mutedText,
  },
  footerText: {
    color: theme.colors.mutedText,
    fontSize: 14,
    textAlign: "center",
    lineHeight: 22,
  },
  forgotLink: {
    alignSelf: "flex-end",
    color: theme.colors.accentStrong,
    fontSize: 13,
    fontWeight: "700",
    paddingVertical: 6,
  },
  footerLink: {
    color: theme.colors.accentStrong,
    fontWeight: "700",
  },
  loadingWrap: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
  },
  loadingText: {
    color: theme.colors.text,
    fontSize: 15,
  },
});
