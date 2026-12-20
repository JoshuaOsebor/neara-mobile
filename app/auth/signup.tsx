import Ionicons from "@expo/vector-icons/Ionicons";
import { useRouter } from "expo-router";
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
  refreshMobileSessionFromBackend,
  signupWithBackend,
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

type SignupErrors = {
  confirmPassword?: string;
  email?: string;
  name?: string;
  password?: string;
};

function isValidEmail(value: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function getSignupFieldError(
  field: "name" | "email" | "password" | "confirmPassword",
  value: string,
  password = "",
) {
  if (field === "name") {
    return value.trim() ? undefined : "Name is required.";
  }

  if (field === "email") {
    const trimmedValue = value.trim();

    if (!trimmedValue) {
      return "Email is required.";
    }

    return isValidEmail(trimmedValue) ? undefined : "Enter a valid email.";
  }

  if (field === "password") {
    if (!value.trim()) {
      return "Password is required.";
    }

    return value.length >= 6
      ? undefined
      : "Password must be at least 6 characters.";
  }

  if (!value.trim()) {
    return "Please confirm your password.";
  }

  return value === password ? undefined : "Passwords do not match.";
}

export default function SignupScreen() {
  const router = useRouter();
  const session = useMobileSession();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [errors, setErrors] = useState<SignupErrors>({});
  const [isSubmitting, setIsSubmitting] = useState(false);
  const { width: windowWidth } = useWindowDimensions();
  const isSmallScreen = windowWidth < 380;
  const horizontalInset = windowWidth < 340 ? 14 : isSmallScreen ? 16 : 20;

  const hasSession = session.isAuthenticated;

  useEffect(() => {
    if (!hasSession) {
      return;
    }

    router.replace(
      buildPostLoginHref({
        fallbackHref: "/(tabs)/home",
        isStoreOwner: session.isStoreOwner,
        primaryStoreId: session.primaryStoreId,
      }),
    );
  }, [hasSession, router, session.isStoreOwner, session.primaryStoreId]);

  const setFieldValue = (
    field: "name" | "email" | "password" | "confirmPassword",
    value: string,
  ) => {
    if (field === "name") {
      setName(value);
    } else if (field === "email") {
      setEmail(value);
    } else if (field === "password") {
      setPassword(value);
    } else {
      setConfirmPassword(value);
    }

    // While typing, only clear errors that are now fixed (full validation runs
    // on blur and on submit), so autofill / password managers never leave the
    // form stuck.
    setErrors((current) => {
      const next = { ...current };
      const nextPassword = field === "password" ? value : password;
      const nextConfirm = field === "confirmPassword" ? value : confirmPassword;

      if (
        next[field] &&
        !getSignupFieldError(
          field,
          value,
          field === "confirmPassword" ? nextPassword : undefined,
        )
      ) {
        delete next[field];
      }

      if (
        next.confirmPassword &&
        !getSignupFieldError("confirmPassword", nextConfirm, nextPassword)
      ) {
        delete next.confirmPassword;
      }

      return next;
    });

    setNotice(null);
  };

  const handleFieldBlur = (
    field: "name" | "email" | "password" | "confirmPassword",
  ) => {
    const value =
      field === "name"
        ? name
        : field === "email"
          ? email
          : field === "password"
            ? password
            : confirmPassword;

    if (!value) {
      return;
    }

    setErrors((current) => {
      const next = { ...current };
      const fieldError = getSignupFieldError(field, value, password);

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

    const nextErrors: SignupErrors = {};
    const nameError = getSignupFieldError("name", name);
    const emailError = getSignupFieldError("email", email);
    const passwordError = getSignupFieldError("password", password);
    const confirmPasswordError = getSignupFieldError(
      "confirmPassword",
      confirmPassword,
      password,
    );

    if (nameError) {
      nextErrors.name = nameError;
    }

    if (emailError) {
      nextErrors.email = emailError;
    }

    if (passwordError) {
      nextErrors.password = passwordError;
    }

    if (confirmPasswordError) {
      nextErrors.confirmPassword = confirmPasswordError;
    }

    setErrors(nextErrors);

    if (nameError || emailError || passwordError || confirmPasswordError) {
      setNotice(null);
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    const result = await signupWithBackend({
      email: email.trim().toLowerCase(),
      name: name.trim(),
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
    showFlashFeedback(result.message || "Account created.");
    // Navigation happens once, in the session effect above.
  };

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
            <View style={styles.cardStack}>
              <View style={styles.brandHeader}>
                <View style={styles.brandBadge}>
                  <Text style={styles.brandBadgeText}>Create account</Text>
                </View>
                <View style={styles.brandMark}>
                  <View style={styles.brandGlow} />
                  <NearaLogo size={48} />
                </View>
                <View style={styles.brandTextWrap}>
                  <Text style={styles.brandTitle}>Neara</Text>
                  <Text style={styles.brandSubtitle}>Join and start exploring nearby stores</Text>
                </View>
              </View>

              <View style={styles.formCard}>
                <View style={styles.formStack}>
                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Full name</Text>
                    <View
                      style={[styles.inputShell, errors.name && styles.inputShellError]}
                    >
                      <Ionicons color={tc("#7F8EAD")} name="person-outline" size={18} />
                      <TextInput
                        onBlur={() => handleFieldBlur("name")}
                        onChangeText={(value) => setFieldValue("name", value)}
                        autoComplete="name"
                        textContentType="name"
                        placeholder="Enter your full name"
                        placeholderTextColor={tc(theme.colors.mutedText)}
                        selectionColor={tc(theme.colors.accent)}
                        style={styles.input}
                        value={name}
                      />
                    </View>
                    {errors.name ? <Text style={styles.errorText}>{errors.name}</Text> : null}
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Email</Text>
                    <View
                      style={[styles.inputShell, errors.email && styles.inputShellError]}
                    >
                      <Ionicons color={tc("#7F8EAD")} name="mail-outline" size={18} />
                      <TextInput
                        autoCapitalize="none"
                        keyboardType="email-address"
                        onBlur={() => handleFieldBlur("email")}
                        onChangeText={(value) => setFieldValue("email", value)}
                        autoComplete="email"
                        autoCorrect={false}
                        textContentType="username"
                        placeholder="Enter your email"
                        placeholderTextColor={tc(theme.colors.mutedText)}
                        selectionColor={tc(theme.colors.accent)}
                        style={styles.input}
                        value={email}
                      />
                    </View>
                    {errors.email ? <Text style={styles.errorText}>{errors.email}</Text> : null}
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Password</Text>
                    <View
                      style={[styles.inputShell, errors.password && styles.inputShellError]}
                    >
                      <Ionicons color={tc("#7F8EAD")} name="lock-closed-outline" size={18} />
                      <TextInput
                        autoCapitalize="none"
                        onBlur={() => handleFieldBlur("password")}
                        onChangeText={(value) => setFieldValue("password", value)}
                        autoComplete="new-password"
                        autoCorrect={false}
                        passwordRules="minlength: 6;"
                        textContentType="newPassword"
                        placeholder="Create a password"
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
                          name={showPassword ? "eye-off-outline" : "eye-outline"}
                          size={18}
                        />
                      </TouchableOpacity>
                    </View>
                    {errors.password ? <Text style={styles.errorText}>{errors.password}</Text> : null}
                  </View>

                  <View style={styles.fieldGroup}>
                    <Text style={styles.fieldLabel}>Confirm password</Text>
                    <View
                      style={[
                        styles.inputShell,
                        errors.confirmPassword && styles.inputShellError,
                      ]}
                    >
                      <Ionicons
                        color={tc("#7F8EAD")}
                        name="shield-checkmark-outline"
                        size={18}
                      />
                      <TextInput
                        autoCapitalize="none"
                        onBlur={() => handleFieldBlur("confirmPassword")}
                        onChangeText={(value) =>
                          setFieldValue("confirmPassword", value)
                        }
                        placeholder="Confirm your password"
                        autoComplete="new-password"
                        autoCorrect={false}
                        textContentType="newPassword"
                        placeholderTextColor={tc(theme.colors.mutedText)}
                        secureTextEntry={!showPassword}
                        selectionColor={tc(theme.colors.accent)}
                        style={styles.input}
                        value={confirmPassword}
                      />
                    </View>
                    {errors.confirmPassword ? (
                      <Text style={styles.errorText}>{errors.confirmPassword}</Text>
                    ) : null}
                  </View>

                  {notice ? (
                    <View
                      style={[
                        styles.notice,
                        notice.type === "error" ? styles.noticeError : styles.noticeSuccess,
                      ]}
                    >
                      <Text style={styles.noticeText}>{notice.text}</Text>
                    </View>
                  ) : null}

                  <Button
                    label={isSubmitting ? "Creating account..." : "Create account"}
                    onPress={handleSubmit}
                    disabled={isSubmitting}
                  />
                </View>
              </View>

              <Text style={styles.footerText}>
                Already have an account?{" "}
                <Text onPress={() => router.push("/login")} style={styles.footerLink}>
                  Log in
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
  },
  cardStack: {
    gap: 18,
  },
  brandHeader: {
    alignItems: "center",
    gap: 12,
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
  brandMark: {
    width: 68,
    height: 68,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surfaceElevated,
    alignItems: "center",
    justifyContent: "center",
    overflow: "hidden",
  },
  brandGlow: {
    ...StyleSheet.absoluteFill,
    backgroundColor: theme.colors.glow,
    borderRadius: 22,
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
  brandTitle: {
    color: theme.colors.text,
    fontSize: 30,
    fontWeight: "800",
    letterSpacing: -0.8,
  },
  brandSubtitle: {
    color: theme.colors.mutedText,
    fontSize: 14,
    textAlign: "center",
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
  footerText: {
    color: theme.colors.mutedText,
    fontSize: 14,
    textAlign: "center",
    lineHeight: 22,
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
