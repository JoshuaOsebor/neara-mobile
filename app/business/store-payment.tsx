import AsyncStorage from "@react-native-async-storage/async-storage";
import * as Linking from "expo-linking";
import { useRouter, type Href } from "expo-router";
import { StatusBar } from "expo-status-bar";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AppState,
  SafeAreaView,
  ScrollView,
  Text,
  View,
} from "react-native";

import { BackPillButton } from "@/components/ui/back-pill-button";
import { Button } from "@/components/ui/button";
import { ScreenCard } from "@/components/ui/screen-card";
import { theme } from "@/constants/theme";
import {
  initializeStoreSubscriptionWithBackend,
  refreshMobileSessionFromBackend,
  verifyStoreSubscriptionWithBackend,
} from "@/services/auth-api";
import { useProgressiveLoadingCopy } from "@/hooks/use-progressive-loading-copy";
import {
  updateMobileSession,
  useMobileSession,
} from "@/services/mobile-session";
import { navigateBackOrFallback } from "@/services/navigation";
import { createThemedStyles } from "@/constants/color-mode";

const STORE_PLAN_META = {
  description:
    "Start selling with a store customers can discover, browse, and message on Neara.",
  dailyEquivalent: "About ₦33/day",
  price: "₦1,000 / month",
  title: "Basic Store",
};

const PENDING_STORE_REFERENCE_KEY = "neara:store:pending-reference:v1";
const VERIFY_RETRY_DELAYS_MS = [1000, 2000, 3000, 5000, 7000];
const STORE_PENDING_CONFIRMATION_MESSAGE =
  "Payment received. It may take a moment to confirm.";

type PendingReferenceRecord = {
  createdAt: number;
  reference: string;
};

async function savePendingStoreReference(reference: string) {
  const payload: PendingReferenceRecord = {
    createdAt: Date.now(),
    reference,
  };
  await AsyncStorage.setItem(
    PENDING_STORE_REFERENCE_KEY,
    JSON.stringify(payload),
  );
}

async function loadPendingStoreReference() {
  const raw = await AsyncStorage.getItem(PENDING_STORE_REFERENCE_KEY);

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

async function clearPendingStoreReference() {
  await AsyncStorage.removeItem(PENDING_STORE_REFERENCE_KEY);
}

function mapStorePaymentErrorMessage(code: string, fallback: string) {
  if (code === "PAY_STORE_VERIFY_AMOUNT_INCOMPLETE") {
    return "Payment amount was not complete. Please try again or contact support.";
  }

  if (code === "PAY_STORE_VERIFY_AMOUNT_MISMATCH") {
    return "Payment amount does not match this plan. Please contact support.";
  }

  if (code === "PAY_STORE_VERIFY_CURRENCY_INVALID") {
    return "Only NGN payments are accepted for this plan.";
  }

  if (
    code === "PAY_STORE_VERIFY_PENDING" ||
    code === "PAY_STORE_VERIFY_TEMPORARY_ISSUE" ||
    code === "PAY_STORE_VERIFY_UNAVAILABLE" ||
    code === "PAY_STORE_VERIFY_NOT_FOUND"
  ) {
    return "We couldn't confirm this payment yet. Tap Confirm payment.";
  }

  return fallback;
}

export default function StorePaymentScreen() {
  const router = useRouter();
  const session = useMobileSession();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [isProcessingPendingPayment, setIsProcessingPendingPayment] =
    useState(false);
  const [hasPendingReference, setHasPendingReference] = useState(false);
  const [pendingMessage, setPendingMessage] = useState<string | null>(null);
  const [notice, setNotice] = useState<{
    text: string;
    type: "error" | "success";
  } | null>(null);
  const isBusy = isSubmitting || isProcessingPendingPayment;
  const paymentProgress = useProgressiveLoadingCopy({
    active: isBusy,
  });
  const appStateRef = useRef<string | null | undefined>(AppState.currentState);
  const isVerifyingPendingRef = useRef(false);
  const verifyPollTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null,
  );

  const plan = useMemo(() => STORE_PLAN_META, []);
  const rawStoreId = String(session.primaryStoreId || "").trim();
  const parsedStoreId = rawStoreId ? Number(rawStoreId) : NaN;
  const storeId =
    Number.isInteger(parsedStoreId) && parsedStoreId > 0
      ? parsedStoreId
      : undefined;
  const mode: "initial" | "renewal" = storeId ? "renewal" : "initial";

  const verifyPendingReference = useCallback(
    async (
      reference: string,
      options?: {
        attempt?: number;
        forceSingleCheck?: boolean;
      },
    ) => {
      if (!session.authToken) {
        setNotice({
          text: "Your session has ended. Please sign in again.",
          type: "error",
        });
        return;
      }

      const attempt = options?.attempt ?? 0;
      const forceSingleCheck = options?.forceSingleCheck === true;

      if (verifyPollTimeoutRef.current) {
        clearTimeout(verifyPollTimeoutRef.current);
        verifyPollTimeoutRef.current = null;
      }

      if (attempt === 0) {
        setIsProcessingPendingPayment(true);
      }

      const verifyResult = await verifyStoreSubscriptionWithBackend(
        session.authToken,
        reference,
      );

      if (__DEV__) {
        console.log("[paystack][frontend][store-verify] reference:", reference);
        console.log("[paystack][frontend][store-verify] attempt:", attempt);
        console.log(
          "[paystack][frontend][store-verify] backend verification result:",
          verifyResult,
        );
      }

      if (verifyResult.ok) {
        await clearPendingStoreReference();
        setHasPendingReference(false);
        setPendingMessage(null);
        await updateMobileSession({
          ...(verifyResult.store?.id
            ? {
                isStoreOwner: true,
                primaryStoreId: String(verifyResult.store.id),
              }
            : {}),
          storePlan: "basic",
          storeSubscriptionExpiresAt:
            verifyResult.store?.subscription_expires_at || null,
          storeSubscriptionStatus:
            verifyResult.store?.subscription_status || "active",
        });
        setIsProcessingPendingPayment(false);
        setNotice({
          text: verifyResult.message || "Store subscription activated.",
          type: "success",
        });

        const setupStoreId =
          typeof verifyResult.store?.id === "number"
            ? String(verifyResult.store.id)
            : "";

        const redirectTarget = verifyResult.requiresStoreSetup
          ? setupStoreId
            ? `/store/edit?store=${setupStoreId}&setup=1`
            : "/store/edit?setup=1"
          : setupStoreId
            ? `/store/${setupStoreId}`
            : "/(tabs)/home";

        if (__DEV__) {
          console.log(
            "[paystack][frontend][store-verify] redirect decision:",
            redirectTarget,
          );
        }

        // Keep navigation snappy and refresh the full backend session in background.
        void refreshMobileSessionFromBackend({ force: true });

        router.replace(redirectTarget as Href);
        return;
      }

      const errorCode = String(verifyResult.code || "").trim();

      if (errorCode === "PAY_STORE_VERIFY_PENDING") {
        const hasMoreRetries =
          !forceSingleCheck && attempt < VERIFY_RETRY_DELAYS_MS.length;

        if (hasMoreRetries) {
          const nextAttempt = attempt + 1;
          const retryDelayMs = VERIFY_RETRY_DELAYS_MS[attempt] || 0;

          if (__DEV__) {
            console.log(
              "[paystack][frontend][store-verify] pending; retry delay ms:",
              retryDelayMs,
            );
          }

          verifyPollTimeoutRef.current = setTimeout(() => {
            void verifyPendingReference(reference, {
              attempt: nextAttempt,
              forceSingleCheck,
            });
          }, retryDelayMs);
          return;
        }

        setHasPendingReference(true);

        setIsProcessingPendingPayment(false);
        setNotice({
          text: STORE_PENDING_CONFIRMATION_MESSAGE,
          type: "error",
        });
        return;
      }

      if (
        errorCode === "PAY_STORE_VERIFY_REFERENCE_INVALID" ||
        errorCode === "PAY_STORE_VERIFY_PURPOSE_MISMATCH" ||
        errorCode === "PAY_STORE_VERIFY_NOT_SUCCESSFUL" ||
        errorCode === "PAY_STORE_VERIFY_NOT_OWNER" ||
        errorCode === "PAY_STORE_VERIFY_AMOUNT_INCOMPLETE" ||
        errorCode === "PAY_STORE_VERIFY_AMOUNT_MISMATCH" ||
        errorCode === "PAY_STORE_VERIFY_CURRENCY_INVALID"
      ) {
        await clearPendingStoreReference();
        setHasPendingReference(false);
        setPendingMessage(null);
      }

      setIsProcessingPendingPayment(false);
      setNotice({
        text: mapStorePaymentErrorMessage(errorCode, verifyResult.error),
        type: "error",
      });
    },
    [router, session.authToken],
  );

  const refreshPendingReferenceState = useCallback(async () => {
    const pendingReference = await loadPendingStoreReference();

    if (!pendingReference) {
      setHasPendingReference(false);
      setPendingMessage(null);
      return null;
    }

    setHasPendingReference(true);
    setPendingMessage(
      "You have a pending payment. You can confirm it or start a new payment.",
    );
    return pendingReference;
  }, []);

  const triggerPendingVerification = useCallback(async () => {
    if (!session.authToken || isVerifyingPendingRef.current) {
      return;
    }

    const pendingReference = await refreshPendingReferenceState();

    if (!pendingReference) {
      return;
    }

    isVerifyingPendingRef.current = true;

    try {
      await verifyPendingReference(pendingReference.reference, {
        attempt: 0,
      });
    } finally {
      isVerifyingPendingRef.current = false;
    }
  }, [refreshPendingReferenceState, session.authToken, verifyPendingReference]);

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

      void triggerPendingVerification();
    });

    return () => {
      subscription.remove();
    };
  }, [triggerPendingVerification]);

  useEffect(() => {
    const subscription = Linking.addEventListener("url", ({ url }) => {
      const parsed = Linking.parse(url);
      const flowParam = parsed.queryParams?.payment_flow;
      const paymentFlow = Array.isArray(flowParam) ? flowParam[0] : flowParam;

      if (paymentFlow && String(paymentFlow).toLowerCase() !== "store") {
        return;
      }

      void triggerPendingVerification();
    });

    return () => {
      subscription.remove();
    };
  }, [triggerPendingVerification]);

  useEffect(() => {
    return () => {
      if (verifyPollTimeoutRef.current) {
        clearTimeout(verifyPollTimeoutRef.current);
        verifyPollTimeoutRef.current = null;
      }
    };
  }, []);

  const handleContinue = async () => {
    if (isSubmitting || isProcessingPendingPayment) {
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    if (!session.isAuthenticated || !session.authToken) {
      setNotice({
        text: "Please sign in to continue.",
        type: "error",
      });
      setIsSubmitting(false);
      return;
    }

    const callbackUrl = Linking.createURL("/business/store-payment", {
      queryParams: { payment_flow: "store" },
    });

    const initResult = await initializeStoreSubscriptionWithBackend(
      session.authToken,
      {
        callbackUrl,
        mode,
        ...(storeId !== undefined ? { storeId } : {}),
      },
    );

    if (__DEV__) {
      console.log(
        "[paystack][frontend][store-payment] initResult:",
        initResult,
      );
    }

    if (!initResult.ok) {
      if (initResult.code === "PAY_STORE_ALREADY_PAID" && initResult.reference) {
        await savePendingStoreReference(initResult.reference);
        setNotice({
          text: "Your earlier payment went through. Confirming it now…",
          type: "success",
        });
        await verifyPendingReference(initResult.reference, { attempt: 0 });
        setIsSubmitting(false);
        return;
      }

      setNotice({
        text: initResult.error,
        type: "error",
      });
      setIsSubmitting(false);
      return;
    }

    if (!initResult.authorizationUrl) {
      setNotice({
        text: "No checkout URL was returned by the payment service.",
        type: "error",
      });
      setIsSubmitting(false);
      return;
    }

    setHasPendingReference(true);
    setPendingMessage(
      "You have a pending payment. You can confirm it or start a new payment.",
    );
    await savePendingStoreReference(initResult.reference);

    // Paystack opens in a sheet inside the app. When payment finishes Paystack
    // redirects to callbackUrl, which closes the sheet by itself; then we
    // confirm with the server straight away. Closing the sheet early also
    // lands here, and the check simply reports the payment as unfinished.
    isVerifyingPendingRef.current = true;

    try {
      const outcome = await WebBrowser.openAuthSessionAsync(
        initResult.authorizationUrl,
        callbackUrl,
        { preferEphemeralSession: true },
      );

      await verifyPendingReference(initResult.reference, {
        attempt: 0,
        forceSingleCheck: outcome.type !== "success",
      });
    } catch {
      // In-app browser unavailable: fall back to Safari. The AppState and
      // deep-link listeners confirm the payment when the user comes back.
      isVerifyingPendingRef.current = false;
      await Linking.openURL(initResult.authorizationUrl).catch(() => {
        setNotice({
          text: "We couldn't open Paystack. Please try again.",
          type: "error",
        });
      });
    } finally {
      isVerifyingPendingRef.current = false;
      setIsSubmitting(false);
    }
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="auto" />
      <ScrollView
        bounces={false}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.page}>
          <View style={styles.header}>
            <BackPillButton fallbackHref="/store-mode" />
            <Text style={styles.headerLabel}>Neara</Text>
          </View>

          <ScreenCard style={styles.panel}>
            <Text style={styles.eyebrow}>Neara Store Mode</Text>
            <Text style={styles.title}>
              {mode === "renewal" ? "Renew Your Store" : "Start Your Store"}
            </Text>
            <Text style={styles.subtitle}>
              {mode === "renewal"
                ? "Renew your monthly plan to stay visible on Neara."
                : "Secure your plan and continue."}
            </Text>

            <View style={styles.mainCard}>
              <Text style={styles.planPrice}>{plan.price}</Text>
              <Text style={styles.planDailyEquivalent}>
                {plan.dailyEquivalent}
              </Text>
              <Text style={styles.planDescription}>{plan.description}</Text>

              <View style={styles.benefitsSection}>
                <Text style={styles.benefitsTitle}>Next</Text>
                <View style={styles.noticeBullets}>
                  <Text style={styles.noticeBullet}>
                    {mode === "renewal"
                      ? "• Reactivate store visibility"
                      : "• Continue setup"}
                  </Text>
                  <Text style={styles.noticeBullet}>• Add products</Text>
                  <Text style={styles.noticeBullet}>• Appear in search</Text>
                </View>
              </View>

              <Text style={styles.ctaPrompt}>
                {mode === "renewal" ? "Renew now" : "Start today"}
              </Text>

              <Button
                disabled={isBusy}
                label={
                  isBusy
                    ? paymentProgress.elapsedMs >= 18000
                      ? "Finalizing payment..."
                      : "Checking payment..."
                    : mode === "renewal"
                      ? "Renew ₦1,000"
                      : "Pay ₦1,000"
                }
                onPress={() => void handleContinue()}
                style={styles.primaryButton}
              />

              {isBusy && paymentProgress.message ? (
                <Text style={styles.pendingHintText}>{paymentProgress.message}</Text>
              ) : null}

              {hasPendingReference ? (
                <Button
                  disabled={isSubmitting}
                  label="Confirm payment"
                  onPress={async () => {
                    const pendingReference =
                      await refreshPendingReferenceState();

                    if (!pendingReference) {
                      setNotice({
                        text: "No pending payment was found.",
                        type: "error",
                      });
                      return;
                    }

                    setIsSubmitting(true);
                    setNotice(null);
                    await verifyPendingReference(pendingReference.reference, {
                      forceSingleCheck: true,
                      attempt: 0,
                    });
                    setIsSubmitting(false);
                  }}
                  style={styles.secondaryButton}
                  variant="secondary"
                />
              ) : null}

              {hasPendingReference && pendingMessage ? (
                <Text style={styles.pendingHintText}>{pendingMessage}</Text>
              ) : null}
            </View>

            {notice ? (
              <View
                style={[
                  styles.successPill,
                  notice.type === "error" ? styles.errorPill : null,
                ]}
              >
                <Text style={styles.successPillText}>{notice.text}</Text>
              </View>
            ) : null}

            <View style={styles.trustRow}>
              <Text style={styles.trustText}>Secure payment</Text>
              <Text style={styles.trustDivider}>•</Text>
              <Text style={styles.trustText}>Cancel anytime</Text>
            </View>

            <Button
              label="Back to pricing"
              onPress={() => navigateBackOrFallback(router, "/store-mode")}
              style={styles.secondaryButton}
              variant="secondary"
            />

            {session.isAuthenticated ? (
              <Text style={styles.sameAccountText}>
                Checkout continues on {session.email || "your account"}.
              </Text>
            ) : null}
          </ScreenCard>
        </View>
      </ScrollView>
    </SafeAreaView>
  );
}

const BORDER = theme.colors.borderStrong;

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
  page: {
    width: "100%",
  },
  header: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 24,
  },
  backButton: {
    backgroundColor: theme.button.secondaryBackground,
    borderColor: BORDER,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  backButtonText: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  headerLabel: {
    color: "#B8C2D9",
    fontSize: 12,
    letterSpacing: 2.2,
    textTransform: "uppercase",
  },
  panel: {
    padding: 20,
  },
  eyebrow: {
    color: theme.colors.accentStrong,
    fontSize: 11,
    fontWeight: "700",
    letterSpacing: 1.8,
    textTransform: "uppercase",
  },
  title: {
    color: theme.colors.text,
    fontSize: 32,
    fontWeight: "700",
    marginTop: 16,
  },
  subtitle: {
    color: theme.colors.subduedText,
    fontSize: 14,
    lineHeight: 22,
    marginTop: 10,
  },
  mainCard: {
    backgroundColor: theme.colors.surfaceElevated,
    borderColor: BORDER,
    borderRadius: 24,
    borderWidth: 1,
    marginTop: 22,
    padding: 24,
  },
  planPrice: {
    color: "#F5F7FB",
    fontSize: 32,
    fontWeight: "700",
    textAlign: "center",
  },
  planDailyEquivalent: {
    color: theme.colors.accentStrong,
    fontSize: 14,
    fontWeight: "700",
    marginTop: 8,
    textAlign: "center",
  },
  planDescription: {
    color: theme.colors.subduedText,
    fontSize: 16,
    lineHeight: 24,
    marginTop: 16,
    textAlign: "center",
  },
  benefitsSection: {
    marginTop: 24,
  },
  benefitsTitle: {
    color: theme.colors.text,
    fontSize: 16,
    fontWeight: "700",
    marginBottom: 12,
    textAlign: "center",
  },
  noticeBullets: {
    gap: 8,
  },
  noticeBullet: {
    color: theme.colors.subduedText,
    fontSize: 14,
    lineHeight: 20,
    textAlign: "center",
  },
  ctaPrompt: {
    color: "#B8C2D9",
    fontSize: 14,
    fontWeight: "600",
    marginTop: 24,
    textAlign: "center",
  },
  primaryButton: {
    borderRadius: 24,
    marginTop: 16,
    minHeight: 64,
    paddingHorizontal: 32,
  },
  primaryButtonTouchable: {
    alignItems: "center",
    flex: 1,
    justifyContent: "center",
  },
  primaryButtonDisabled: {
    opacity: 0.7,
  },
  primaryButtonText: {
    color: theme.colors.primaryTextOnAccent,
    fontSize: 16,
    fontWeight: "800",
  },
  trustRow: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "center",
    gap: 8,
    marginTop: 16,
  },
  trustText: {
    color: "#B8C2D9",
    fontSize: 12,
    fontWeight: "700",
  },
  trustDivider: {
    color: theme.colors.mutedText,
    fontSize: 12,
  },
  successPill: {
    backgroundColor: "rgba(74,136,255,0.16)",
    borderColor: theme.colors.borderStrong,
    borderRadius: 20,
    borderWidth: 1,
    marginTop: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  errorPill: {
    backgroundColor: "rgba(239,68,68,0.18)",
    borderColor: "rgba(239,68,68,0.45)",
  },
  successPillText: {
    color: "#E2EBFF",
    fontSize: 13,
    fontWeight: "600",
  },
  pendingHintText: {
    color: "#B8C2D9",
    fontSize: 12,
    lineHeight: 18,
    marginTop: 10,
    textAlign: "center",
  },
  secondaryButton: {
    alignItems: "center",
    backgroundColor: theme.button.secondaryBackground,
    borderColor: BORDER,
    borderRadius: 20,
    borderWidth: 1,
    justifyContent: "center",
    marginTop: 14,
    minHeight: 54,
  },
  secondaryButtonText: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "700",
  },
  sameAccountText: {
    color: "#B8C2D9",
    fontSize: 13,
    lineHeight: 19,
    marginTop: 18,
    textAlign: "center",
  },
});
