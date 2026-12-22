import AsyncStorage from "@react-native-async-storage/async-storage";
import { LinearGradient } from "expo-linear-gradient";
import * as Linking from "expo-linking";
import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  AppState,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { BackPillButton } from "@/components/ui/back-pill-button";
import { theme } from "@/constants/theme";
import {
  type BackendUser,
  buildSessionPatchFromAuthUser,
  fetchPaymentTransactionStatusWithBackend,
  initializeProSubscriptionWithBackend,
  refreshMobileSessionFromBackend,
  verifyProSubscriptionWithBackend,
} from "@/services/auth-api";
import { useProgressiveLoadingCopy } from "@/hooks/use-progressive-loading-copy";
import { toFriendlyNetworkError } from "@/services/api";
import {
  updateMobileSession,
  useMobileSession,
} from "@/services/mobile-session";
import { navigateBackOrFallback } from "@/services/navigation";
import {
  NEARA_PRO_LIMIT_MESSAGE,
  NEARA_FREE_CHAT_LIMIT,
  getFreeMessagesResetLabel,
  NEARA_PRO_PRICE_LABEL,
  NEARA_PRO_TRUST_TEXT,
} from "@/services/role-access";
import { createThemedStyles, tc } from "@/constants/color-mode";

const UPGRADE_BENEFITS = [
  "Chat with stores instantly",
  "Confirm product availability before going",
  "Reserve items ahead of time",
];

const PENDING_PRO_REFERENCE_KEY = "neara:pro:pending-reference:v1";
const VERIFY_POLL_INTERVAL_MS = 2500;
const VERIFY_POLL_MAX_ATTEMPTS = 20;

type PendingReferenceRecord = {
  createdAt: number;
  reference: string;
};

async function savePendingProReference(reference: string) {
  const payload: PendingReferenceRecord = {
    createdAt: Date.now(),
    reference,
  };
  await AsyncStorage.setItem(
    PENDING_PRO_REFERENCE_KEY,
    JSON.stringify(payload),
  );
}

async function loadPendingProReference() {
  const raw = await AsyncStorage.getItem(PENDING_PRO_REFERENCE_KEY);

  if (!raw) {
    return null;
  }

  try {
    const parsed = JSON.parse(raw) as Partial<PendingReferenceRecord>;
    const reference = String(parsed.reference || "").trim();
    const createdAt = Number(parsed.createdAt);

    if (!reference) {
      return null;
    }

    return {
      createdAt: Number.isFinite(createdAt) ? createdAt : Date.now(),
      reference,
    };
  } catch {
    // Backward compatibility for older builds that stored only the reference.
    const reference = String(raw || "").trim();

    return reference
      ? {
          createdAt: 0,
          reference,
        }
      : null;
  }
}

async function clearPendingProReference() {
  await AsyncStorage.removeItem(PENDING_PRO_REFERENCE_KEY);
}

type Notice = {
  type: "success" | "error";
  text: string;
} | null;

function mapProPaymentErrorMessage(code: string, fallback: string) {
  if (code === "PAY_PRO_VERIFY_AMOUNT_INCOMPLETE") {
    return "Payment amount was not complete. Please try again or contact support.";
  }

  if (code === "PAY_PRO_VERIFY_AMOUNT_MISMATCH") {
    return "Payment amount does not match this plan. Please contact support.";
  }

  if (code === "PAY_PRO_VERIFY_CURRENCY_INVALID") {
    return "Only NGN payments are accepted for this plan.";
  }

  if (
    code === "PAY_PRO_VERIFY_PENDING" ||
    code === "PAY_PRO_VERIFY_TEMPORARY_ISSUE" ||
    code === "PAY_PRO_VERIFY_UNAVAILABLE" ||
    code === "PAY_PRO_VERIFY_NOT_FOUND"
  ) {
    return "We couldn't confirm this payment yet. Tap Confirm payment.";
  }

  return fallback;
}

export default function UpgradeScreen() {
  const router = useRouter();
  const session = useMobileSession();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isProcessingPendingPayment, setIsProcessingPendingPayment] =
    useState(false);
  const [hasPendingReference, setHasPendingReference] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const isBusy = isSubmitting || isProcessingPendingPayment;
  const paymentProgress = useProgressiveLoadingCopy({
    active: isBusy,
  });
  const isVerifyingPendingRef = useRef(false);
  const verifyPollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );
  const appStateRef = useRef<string | null | undefined>(AppState.currentState);

  const hydrated = true;
  const hasToken = session.isAuthenticated;
  const isPro = session.isPro;

  const handleSuccessfulVerification = useCallback(
    async (
      user: BackendUser,
      message?: string,
    ) => {
      if (!session.authToken) {
        return;
      }

      await clearPendingProReference();
      setHasPendingReference(false);
      await updateMobileSession(
        buildSessionPatchFromAuthUser(user, session.authToken),
      );
      setNotice({
        type: "success",
        text: message || "Pro activated.",
      });
      router.replace("/(tabs)/home");
    },
    [router, session.authToken],
  );

  const refreshPendingReferenceState = useCallback(async () => {
    const pendingReference = await loadPendingProReference();

    if (!pendingReference) {
      setHasPendingReference(false);
      return null;
    }

    setHasPendingReference(true);
    return pendingReference;
  }, []);

  const verifyPendingReference = useCallback(
    async (
      reference: string,
      options?: {
        attempt?: number;
        forceSingleCheck?: boolean;
        startedAt?: number;
        suppressPendingNotice?: boolean;
      },
    ) => {
      if (!session.authToken) {
        setNotice({
          type: "error",
          text: "Your session has ended. Please sign in again.",
        });
        return;
      }

      const attempt = options?.attempt ?? 0;
      const forceSingleCheck = options?.forceSingleCheck === true;
      const startedAt = options?.startedAt ?? Date.now();

      if (verifyPollTimeoutRef.current) {
        clearTimeout(verifyPollTimeoutRef.current);
        verifyPollTimeoutRef.current = null;
      }

      if (attempt === 0) {
        setIsProcessingPendingPayment(true);
      }

      let verifyResult: Awaited<
        ReturnType<typeof verifyProSubscriptionWithBackend>
      >;

      try {
        verifyResult = await verifyProSubscriptionWithBackend(
          session.authToken,
          reference,
        );
      } catch (error) {
        setIsProcessingPendingPayment(false);
        setNotice({
          type: "error",
          text: toFriendlyNetworkError(error),
        });
        return;
      }

      if (verifyResult.ok) {
        setIsProcessingPendingPayment(false);
        await handleSuccessfulVerification(
          verifyResult.user,
          verifyResult.message,
        );
        return;
      }

      const errorCode = String(verifyResult.code || "").trim();
      const shouldCheckTransactionStatus =
        errorCode === "PAY_PRO_VERIFY_PENDING" ||
        errorCode === "PAY_PRO_VERIFY_TEMPORARY_ISSUE" ||
        errorCode === "PAY_PRO_VERIFY_UNAVAILABLE" ||
        errorCode === "PAY_PRO_VERIFY_NOT_FOUND";

      if (shouldCheckTransactionStatus) {
        let transactionStatusResult: Awaited<
          ReturnType<typeof fetchPaymentTransactionStatusWithBackend>
        >;

        try {
          transactionStatusResult =
            await fetchPaymentTransactionStatusWithBackend(
              session.authToken,
              reference,
            );
        } catch (error) {
          setIsProcessingPendingPayment(false);
          setNotice({
            type: "error",
            text: toFriendlyNetworkError(error),
          });
          return;
        }

        if (
          transactionStatusResult.ok &&
          transactionStatusResult.paymentStatus === "paid" &&
          transactionStatusResult.user
        ) {
          setIsProcessingPendingPayment(false);
          await handleSuccessfulVerification(
            transactionStatusResult.user,
            transactionStatusResult.message,
          );
          return;
        }
      }

      if (errorCode === "PAY_PRO_VERIFY_PENDING") {
        const exhaustedRetryWindow = attempt >= VERIFY_POLL_MAX_ATTEMPTS;

        if (!exhaustedRetryWindow && !forceSingleCheck) {
          verifyPollTimeoutRef.current = setTimeout(() => {
            void verifyPendingReference(reference, {
              attempt: attempt + 1,
              forceSingleCheck,
              startedAt,
              suppressPendingNotice: true,
            });
          }, VERIFY_POLL_INTERVAL_MS);
          return;
        }

        if (forceSingleCheck) {
          await clearPendingProReference();
          setHasPendingReference(false);
        }

        setIsProcessingPendingPayment(false);
        setNotice({
          type: "error",
          text: forceSingleCheck
            ? "Payment was not completed. Please try again."
            : "We couldn't confirm this payment yet. Tap Confirm payment.",
        });
        return;
      }

      if (
        errorCode === "PAY_PRO_VERIFY_REFERENCE_INVALID" ||
        errorCode === "PAY_PRO_VERIFY_PURPOSE_MISMATCH" ||
        errorCode === "PAY_PRO_VERIFY_NOT_SUCCESSFUL" ||
        errorCode === "PAY_PRO_VERIFY_AMOUNT_INCOMPLETE" ||
        errorCode === "PAY_PRO_VERIFY_AMOUNT_MISMATCH" ||
        errorCode === "PAY_PRO_VERIFY_CURRENCY_INVALID"
      ) {
        await clearPendingProReference();
        setHasPendingReference(false);
      }

      setIsProcessingPendingPayment(false);

      setNotice({
        type: "error",
        text: mapProPaymentErrorMessage(errorCode, verifyResult.error),
      });
    },
    [handleSuccessfulVerification, session.authToken],
  );

  useEffect(() => {
    void refreshPendingReferenceState();
  }, [refreshPendingReferenceState]);

  useEffect(() => {
    const subscription = AppState.addEventListener("change", (nextState) => {
      const wasBackgrounded =
        appStateRef.current === "inactive" ||
        appStateRef.current === "background";

      appStateRef.current = nextState;

      if (!wasBackgrounded || nextState !== "active") {
        return;
      }

      if (!session.authToken || isVerifyingPendingRef.current) {
        return;
      }

      void (async () => {
        const pendingReference = await refreshPendingReferenceState();

        if (!pendingReference) {
          return;
        }

        isVerifyingPendingRef.current = true;

        try {
          await verifyPendingReference(pendingReference.reference, {
            startedAt: pendingReference.createdAt,
            suppressPendingNotice: true,
          });
        } finally {
          isVerifyingPendingRef.current = false;
        }
      })();
    });

    return () => {
      subscription.remove();
    };
  }, [refreshPendingReferenceState, session.authToken, verifyPendingReference]);

  useFocusEffect(
    useCallback(() => {
      let cancelled = false;

      async function runFocusChecks() {
        if (session.isPro) {
          router.replace("/(tabs)/home");
          return;
        }

        if (!session.authToken || isVerifyingPendingRef.current) {
          return;
        }

        const pendingReference = await refreshPendingReferenceState();

        if (!pendingReference || cancelled) {
          return;
        }

        isVerifyingPendingRef.current = true;

        try {
          await verifyPendingReference(pendingReference.reference, {
            startedAt: pendingReference.createdAt,
            suppressPendingNotice: true,
          });
        } finally {
          isVerifyingPendingRef.current = false;
        }
      }

      void runFocusChecks();

      return () => {
        cancelled = true;
        if (verifyPollTimeoutRef.current) {
          clearTimeout(verifyPollTimeoutRef.current);
          verifyPollTimeoutRef.current = null;
        }
      };
    }, [
      refreshPendingReferenceState,
      router,
      session.authToken,
      session.isPro,
      verifyPendingReference,
    ]),
  );

  if (!hydrated) {
    return (
      <SafeAreaView edges={["top"]} style={styles.safeArea}>
        <StatusBar style="auto" />
        <View style={styles.loadingScreen}>
          <View style={styles.loadingPill}>
            <Text style={styles.loadingText}>Loading Pro...</Text>
          </View>
        </View>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <StatusBar style="auto" />

      <ScrollView
        bounces={false}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.page}>
          <View style={styles.header}>
            <BackPillButton fallbackHref="/(tabs)/profile" />
            <Text style={styles.headerLabel}>Neara</Text>
          </View>

          <View style={styles.panel}>
            <View style={styles.heroBlock}>
              <Text style={styles.heroPill}>Premium Access</Text>
              <Text style={styles.heroTitle}>Unlock Chat with Stores</Text>
              <Text style={styles.heroSubtitle}>
                Check availability, reserve products, and chat instantly.
              </Text>

              {session.proSubscriptionExpired ? (
                <View style={styles.limitCard}>
                  <Text style={styles.limitTitle}>
                    Your monthly Pro access has expired.
                  </Text>
                  <Text style={styles.limitText}>
                    Renew to continue using Pro features.
                  </Text>
                </View>
              ) : !isPro ? (
                <View style={styles.limitCard}>
                  <Text style={styles.limitTitle}>
                    {session.messagesSentCount >= NEARA_FREE_CHAT_LIMIT
                      ? NEARA_PRO_LIMIT_MESSAGE
                      : `Free plan: ${NEARA_FREE_CHAT_LIMIT} messages a month`}
                  </Text>
                  <Text style={styles.limitText}>
                    {session.messagesSentCount >= NEARA_FREE_CHAT_LIMIT
                      ? `More come on ${getFreeMessagesResetLabel()}. Upgrade to keep chatting now.`
                      : "Upgrade for unlimited chats with stores and customers."}
                  </Text>
                </View>
              ) : null}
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

            {!hasToken ? (
              <View style={[styles.notice, styles.noticeError]}>
                <Text style={styles.noticeText}>Log in to activate Pro.</Text>
              </View>
            ) : null}

            <LinearGradient
              colors={tc(["rgba(74,136,255,0.12)", "rgba(17,24,39,0.92)"], "background")}
              style={styles.pricingCard}
            >
              <View style={styles.pricingHeader}>
                <Text style={styles.pricingTitle}>{NEARA_PRO_PRICE_LABEL}</Text>
                <Text style={styles.pricingSubtitle}>
                  {NEARA_PRO_TRUST_TEXT}
                </Text>
              </View>

              <View style={styles.benefitList}>
                {UPGRADE_BENEFITS.map((benefit) => (
                  <View key={benefit} style={styles.benefitRow}>
                    <View style={styles.benefitIcon}>
                      <Text style={styles.benefitIconText}>✓</Text>
                    </View>
                    <Text style={styles.benefitText}>{benefit}</Text>
                  </View>
                ))}
              </View>

              <View style={styles.ctaGrid}>
                {!hasToken ? (
                  <>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => router.push("/login")}
                      style={styles.primaryCta}
                    >
                      <Text style={styles.primaryCtaText}>Unlock Chat</Text>
                    </TouchableOpacity>

                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() =>
                        navigateBackOrFallback(router, "/(tabs)/profile")
                      }
                      style={styles.secondaryCta}
                    >
                      <Text style={styles.secondaryCtaText}>Not now</Text>
                    </TouchableOpacity>
                  </>
                ) : isPro ? (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => router.push("/")}
                    style={styles.primaryCta}
                  >
                    <Text style={styles.primaryCtaText}>Go Home</Text>
                  </TouchableOpacity>
                ) : (
                  <>
                    <TouchableOpacity
                      activeOpacity={0.85}
                      disabled={isBusy}
                      onPress={async () => {
                        if (isBusy) {
                          return;
                        }

                        setIsSubmitting(true);
                        setNotice(null);

                        try {
                          if (!session.authToken) {
                            setNotice({
                              type: "error",
                              text: "Log in again to activate Pro.",
                            });
                            return;
                          }

                          // The server reuses an unfinished checkout and
                          // detects one that was already paid, so tapping
                          // again can never charge twice.
                          const callbackUrl = Linking.createURL(
                            "/account/upgrade",
                            {
                              queryParams: { payment_flow: "pro" },
                            },
                          );

                          const initResult =
                            await initializeProSubscriptionWithBackend(
                              session.authToken,
                              {
                                callbackUrl,
                              },
                            );

                          if (!initResult.ok) {
                            if (initResult.code === "PAY_PRO_ALREADY_ACTIVE") {
                              await clearPendingProReference();
                              setHasPendingReference(false);
                              await refreshMobileSessionFromBackend({
                                force: true,
                              });
                              setNotice({
                                type: "success",
                                text: initResult.error,
                              });
                              router.replace("/(tabs)/home");
                              return;
                            }

                            setNotice({
                              type: "error",
                              text: initResult.error,
                            });
                            return;
                          }

                          if (!initResult.authorizationUrl) {
                            setNotice({
                              type: "error",
                              text: "No checkout URL was returned by the payment service.",
                            });
                            return;
                          }

                          await savePendingProReference(initResult.reference);
                          setHasPendingReference(true);

                          // Paystack opens in a sheet inside the app and
                          // closes itself once payment redirects back.
                          isVerifyingPendingRef.current = true;
                          let outcomeType = "dismiss";

                          try {
                            const outcome =
                              await WebBrowser.openAuthSessionAsync(
                                initResult.authorizationUrl,
                                callbackUrl,
                                { preferEphemeralSession: true },
                              );
                            outcomeType = outcome.type;
                          } catch {
                            isVerifyingPendingRef.current = false;
                            // No in-app browser: use Safari; the app checks
                            // the payment when the user comes back.
                            await Linking.openURL(initResult.authorizationUrl);
                            return;
                          }

                          try {
                            await verifyPendingReference(initResult.reference, {
                              forceSingleCheck: outcomeType !== "success",
                              startedAt: Date.now(),
                            });
                          } finally {
                            isVerifyingPendingRef.current = false;
                          }
                        } catch (error) {
                          setNotice({
                            type: "error",
                            text: toFriendlyNetworkError(error),
                          });
                        } finally {
                          setIsSubmitting(false);
                        }
                      }}
                      style={styles.accentCta}
                    >
                      <Text style={styles.accentCtaText}>
                        {isBusy
                          ? paymentProgress.elapsedMs >= 18000
                            ? "Finalizing payment..."
                            : "Checking payment..."
                          : "Unlock Chat"}
                      </Text>
                    </TouchableOpacity>

                    {isBusy && paymentProgress.message ? (
                      <Text style={styles.noticeText}>{paymentProgress.message}</Text>
                    ) : null}

                    {hasPendingReference ? (
                      <TouchableOpacity
                        activeOpacity={0.85}
                        disabled={isBusy}
                        onPress={async () => {
                          if (isBusy) {
                            return;
                          }

                          setIsSubmitting(true);

                          try {
                            if (!session.authToken) {
                              setNotice({
                                type: "error",
                                text: "Log in again to confirm payment.",
                              });
                              return;
                            }

                            const pendingReference =
                              await refreshPendingReferenceState();

                            if (!pendingReference) {
                              setNotice({
                                type: "error",
                                text: "No pending payment was found.",
                              });
                              return;
                            }

                            await verifyPendingReference(
                              pendingReference.reference,
                              {
                                forceSingleCheck: true,
                                startedAt: pendingReference.createdAt,
                              },
                            );
                          } catch (error) {
                            setNotice({
                              type: "error",
                              text: toFriendlyNetworkError(error),
                            });
                          } finally {
                            setIsSubmitting(false);
                          }
                        }}
                        style={styles.secondaryCta}
                      >
                        <Text style={styles.secondaryCtaText}>
                          Confirm payment
                        </Text>
                      </TouchableOpacity>
                    ) : null}

                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() =>
                        navigateBackOrFallback(router, "/(tabs)/profile")
                      }
                      style={styles.secondaryCta}
                    >
                      <Text style={styles.secondaryCtaText}>Not now</Text>
                    </TouchableOpacity>
                  </>
                )}
              </View>
            </LinearGradient>
          </View>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const BORDER = "rgba(255,255,255,0.10)";

const styles = createThemedStyles({
  safeArea: {
    flex: 1,
    backgroundColor: "transparent",
  },
  loadingScreen: {
    flex: 1,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  loadingPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "rgba(255,255,255,0.05)",
    paddingHorizontal: 18,
    paddingVertical: 10,
  },
  loadingText: {
    color: "#C7D2E5",
    fontSize: 14,
  },
  scrollContent: {
    paddingHorizontal: 16,
    paddingTop: 8,
    paddingBottom: 32,
  },
  page: {
    width: "100%",
  },
  header: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    marginBottom: 28,
  },
  backButton: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "rgba(255,255,255,0.05)",
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  backButtonText: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  headerLabel: {
    color: theme.colors.mutedText,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.8,
    textTransform: "uppercase",
  },
  panel: {
    borderRadius: 32,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "rgba(10,15,31,0.82)",
    padding: 22,
    shadowColor: "#000",
    shadowOpacity: 0.35,
    shadowRadius: 22,
    shadowOffset: { width: 0, height: 16 },
    elevation: 8,
  },
  heroBlock: {
    alignItems: "center",
  },
  heroPill: {
    borderRadius: 999,
    borderWidth: 1,
    borderColor: "rgba(120,163,255,0.14)",
    backgroundColor: "rgba(74,136,255,0.10)",
    paddingHorizontal: 12,
    paddingVertical: 6,
    color: "#D4E1FF",
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.6,
    textTransform: "uppercase",
  },
  heroTitle: {
    marginTop: 20,
    color: theme.colors.text,
    fontSize: 36,
    fontWeight: "700",
    letterSpacing: -1,
    textAlign: "center",
  },
  heroSubtitle: {
    marginTop: 12,
    maxWidth: 320,
    color: "#C7D2E5",
    fontSize: 15,
    lineHeight: 22,
    textAlign: "center",
  },
  limitCard: {
    width: "100%",
    marginTop: 24,
    borderRadius: 24,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "rgba(255,255,255,0.05)",
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  limitTitle: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
  limitText: {
    marginTop: 6,
    color: "#C7D2E5",
    fontSize: 14,
    lineHeight: 21,
  },
  notice: {
    marginTop: 20,
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  noticeSuccess: {
    borderColor: "rgba(16, 185, 129, 0.20)",
    backgroundColor: "rgba(16, 185, 129, 0.12)",
  },
  noticeError: {
    borderColor: "rgba(255,255,255,0.20)",
    backgroundColor: "rgba(255,255,255,0.12)",
  },
  noticeText: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "600",
    textAlign: "center",
  },
  pricingCard: {
    marginTop: 28,
    borderRadius: 30,
    borderWidth: 1,
    borderColor: BORDER,
    padding: 22,
  },
  pricingHeader: {
    alignItems: "center",
  },
  pricingTitle: {
    color: theme.colors.text,
    fontSize: 30,
    fontWeight: "700",
    letterSpacing: -0.8,
    textAlign: "center",
  },
  pricingSubtitle: {
    marginTop: 8,
    color: "#C7D2E5",
    fontSize: 14,
    textAlign: "center",
  },
  benefitList: {
    marginTop: 24,
    gap: 12,
  },
  benefitRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(255,255,255,0.04)",
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  benefitIcon: {
    width: 22,
    height: 22,
    borderRadius: 999,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: "rgba(74,136,255,0.16)",
  },
  benefitIconText: {
    color: "#E2EBFF",
    fontSize: 12,
    fontWeight: "700",
  },
  benefitText: {
    flex: 1,
    color: "#F5F7FB",
    fontSize: 14,
    lineHeight: 20,
  },
  ctaGrid: {
    marginTop: 24,
    gap: 12,
  },
  primaryCta: {
    minHeight: 56,
    borderRadius: 18,
    backgroundColor: "#F5F7FB",
    alignItems: "center",
    justifyContent: "center",
  },
  primaryCtaText: {
    color: "#0A0F1F",
    fontSize: 15,
    fontWeight: "800",
  },
  accentCta: {
    minHeight: 56,
    borderRadius: 18,
    backgroundColor: theme.colors.accent,
    alignItems: "center",
    justifyContent: "center",
  },
  accentCtaText: {
    color: "#F5F7FB",
    fontSize: 15,
    fontWeight: "800",
  },
  secondaryCta: {
    minHeight: 56,
    borderRadius: 18,
    borderWidth: 1,
    borderColor: BORDER,
    backgroundColor: "rgba(255,255,255,0.04)",
    alignItems: "center",
    justifyContent: "center",
  },
  secondaryCtaText: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
}, {
  keepColor: ["accentCtaText"],
});
