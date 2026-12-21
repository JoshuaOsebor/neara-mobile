import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useEffect, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  Text,
  TextInput,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { BackPillButton } from "@/components/ui/back-pill-button";
import { Button } from "@/components/ui/button";
import { NearaLogo } from "@/components/ui/neara-logo";
import { createThemedStyles, tc } from "@/constants/color-mode";
import { theme } from "@/constants/theme";
import {
  requestPasswordResetCode,
  resetPasswordWithCode,
} from "@/services/auth-api";
import { showFlashFeedback } from "@/services/flash-feedback";

const RESEND_SECONDS = 60;

type Notice = { text: string; type: "error" | "success" } | null;

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ email?: string }>();
  const [step, setStep] = useState<"email" | "code">("email");
  const [email, setEmail] = useState(
    typeof params.email === "string" ? params.email : "",
  );
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [notice, setNotice] = useState<Notice>(null);
  const [isBusy, setIsBusy] = useState(false);
  const [resendIn, setResendIn] = useState(0);

  useEffect(() => {
    if (resendIn <= 0) {
      return;
    }

    const timeout = setTimeout(() => setResendIn(resendIn - 1), 1000);
    return () => clearTimeout(timeout);
  }, [resendIn]);

  const trimmedEmail = email.trim().toLowerCase();
  const fail = (text: string) => setNotice({ text, type: "error" });

  const sendCode = async () => {
    if (isBusy || resendIn > 0) {
      return;
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      fail("Enter a valid email.");
      return;
    }

    setIsBusy(true);
    setNotice(null);
    const result = await requestPasswordResetCode(trimmedEmail);
    setIsBusy(false);

    if (!result.ok) {
      fail(result.error);
      return;
    }

    setCode("");
    setStep("code");
    setResendIn(RESEND_SECONDS);
    setNotice({
      text:
        result.message ||
        "If an account uses that email, we've sent it a 6-digit code.",
      type: "success",
    });
  };

  const savePassword = async () => {
    if (isBusy) {
      return;
    }

    if (!/^\d{6}$/.test(code)) {
      fail("Enter the 6-digit code from the email.");
      return;
    }

    if (password.length < 6) {
      fail("Your new password must be at least 6 characters.");
      return;
    }

    if (password !== confirmPassword) {
      fail("The passwords don't match.");
      return;
    }

    setIsBusy(true);
    setNotice(null);
    const result = await resetPasswordWithCode({
      code,
      email: trimmedEmail,
      password,
    });
    setIsBusy(false);

    if (!result.ok) {
      fail(result.error);
      return;
    }

    showFlashFeedback("Password changed. Log in with your new password.");
    router.replace("/login");
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <StatusBar style="auto" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <BackPillButton fallbackHref="/login" />
            <NearaLogo size={40} />
          </View>

          <View style={styles.card}>
            <Text style={styles.title}>
              {step === "email" ? "Forgot password?" : "Set a new password"}
            </Text>
            <Text style={styles.subtitle}>
              {step === "email"
                ? "Enter the email you signed up with and we'll send you a code."
                : `Enter the code sent to ${trimmedEmail}. Check spam if you don't see it.`}
            </Text>

            {step === "email" ? (
              <TextInput
                autoCapitalize="none"
                autoComplete="email"
                autoCorrect={false}
                keyboardType="email-address"
                onChangeText={setEmail}
                onSubmitEditing={() => void sendCode()}
                placeholder="Your email"
                placeholderTextColor={tc(theme.colors.mutedText)}
                returnKeyType="go"
                selectionColor={tc(theme.colors.accent)}
                style={styles.input}
                textContentType="username"
                value={email}
              />
            ) : (
              <>
                <TextInput
                  accessibilityLabel="6-digit code"
                  autoComplete="one-time-code"
                  keyboardType="number-pad"
                  maxLength={6}
                  onChangeText={(value) => setCode(value.replace(/\D/g, ""))}
                  placeholder="6-digit code"
                  placeholderTextColor={tc(theme.colors.mutedText)}
                  selectionColor={tc(theme.colors.accent)}
                  style={styles.input}
                  textContentType="oneTimeCode"
                  value={code}
                />
                <TextInput
                  autoCapitalize="none"
                  autoComplete="new-password"
                  onChangeText={setPassword}
                  placeholder="New password (at least 6 characters)"
                  placeholderTextColor={tc(theme.colors.mutedText)}
                  secureTextEntry
                  selectionColor={tc(theme.colors.accent)}
                  style={styles.input}
                  textContentType="newPassword"
                  value={password}
                />
                <TextInput
                  autoCapitalize="none"
                  autoComplete="new-password"
                  onChangeText={setConfirmPassword}
                  onSubmitEditing={() => void savePassword()}
                  placeholder="Confirm new password"
                  placeholderTextColor={tc(theme.colors.mutedText)}
                  returnKeyType="go"
                  secureTextEntry
                  selectionColor={tc(theme.colors.accent)}
                  style={styles.input}
                  textContentType="newPassword"
                  value={confirmPassword}
                />
              </>
            )}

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
              disabled={isBusy}
              label={
                step === "email"
                  ? isBusy
                    ? "Sending..."
                    : "Send code"
                  : isBusy
                    ? "Saving..."
                    : "Change password"
              }
              onPress={() =>
                void (step === "email" ? sendCode() : savePassword())
              }
            />

            {step === "code" ? (
              <View style={styles.linkRow}>
                <Text onPress={() => void sendCode()} style={styles.link}>
                  {resendIn > 0
                    ? `Send again in ${resendIn}s`
                    : "Send a new code"}
                </Text>
                <Text
                  onPress={() => {
                    setStep("email");
                    setResendIn(0);
                    setNotice(null);
                  }}
                  style={styles.link}
                >
                  Change email
                </Text>
              </View>
            ) : null}
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = createThemedStyles({
  safeArea: {
    backgroundColor: "transparent",
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingBottom: 36,
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 28,
  },
  card: {
    backgroundColor: theme.colors.surfaceCard,
    borderColor: theme.colors.borderStrong,
    borderRadius: 30,
    borderWidth: 1,
    gap: 14,
    padding: theme.form.containerPadding,
  },
  title: {
    color: theme.colors.text,
    fontSize: 28,
    fontWeight: "800",
  },
  subtitle: {
    color: theme.colors.subduedText,
    fontSize: 15,
    lineHeight: 22,
  },
  input: {
    backgroundColor: theme.form.inputBackground,
    borderColor: theme.form.inputBorder,
    borderRadius: theme.form.inputRadius,
    borderWidth: 1,
    color: theme.colors.text,
    fontSize: 15,
    minHeight: theme.controls.inputHeight,
    paddingHorizontal: theme.form.inputPaddingHorizontal,
  },
  notice: {
    borderRadius: 16,
    borderWidth: 1,
    padding: 14,
  },
  noticeError: {
    backgroundColor: "rgba(239,68,68,0.14)",
    borderColor: "rgba(248,113,113,0.35)",
  },
  noticeSuccess: {
    backgroundColor: "rgba(74,136,255,0.16)",
    borderColor: theme.colors.borderStrong,
  },
  noticeText: {
    color: theme.colors.text,
    fontSize: 14,
    lineHeight: 20,
  },
  linkRow: {
    flexDirection: "row",
    justifyContent: "space-between",
  },
  link: {
    color: theme.colors.accentStrong,
    fontSize: 14,
    fontWeight: "700",
    paddingVertical: 8,
  },
});
