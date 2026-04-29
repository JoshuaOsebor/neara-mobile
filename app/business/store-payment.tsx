import { useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useMemo, useState } from "react";
import { SafeAreaView, ScrollView, StyleSheet, Text, View } from "react-native";

import { BackPillButton } from "@/components/ui/back-pill-button";
import { Button } from "@/components/ui/button";
import { ScreenCard } from "@/components/ui/screen-card";
import { theme } from "@/constants/theme";
import {
  updateMobileSession,
  useMobileSession,
} from "@/services/mobile-session";
import { navigateBackOrFallback } from "@/services/navigation";

const STORE_PLAN_META = {
  description:
    "Start selling with a store customers can discover, browse, and message on Neara.",
  dailyEquivalent: "About ₦33/day",
  price: "₦1,000 / month",
  title: "Basic Store",
};

export default function StorePaymentScreen() {
  const router = useRouter();
  const session = useMobileSession();
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [notice, setNotice] = useState<{
    text: string;
    type: "error" | "success";
  } | null>(null);
  const plan = useMemo(() => STORE_PLAN_META, []);
  const isRenewal = session.isAuthenticated && session.isStoreOwner;

  const handleContinue = async () => {
    if (isSubmitting) {
      return;
    }

    setIsSubmitting(true);
    setNotice(null);

    if (isRenewal) {
      setNotice({
        text: "Store renewal checkout is not connected yet. This screen is prepared for initialize/verify payment endpoints.",
        type: "error",
      });
      setIsSubmitting(false);
      return;
    }

    await updateMobileSession({
      storePlan: "basic",
    });

    setIsSubmitting(false);
    router.replace("/signup?storePlan=basic");
  };

  return (
    <SafeAreaView style={styles.safeArea}>
      <StatusBar style="light" />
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
              {isRenewal ? "Renew Your Store" : "Start Your Store"}
            </Text>
            <Text style={styles.subtitle}>
              {isRenewal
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
                    {isRenewal
                      ? "• Reactivate store visibility"
                      : "• Continue setup"}
                  </Text>
                  <Text style={styles.noticeBullet}>• Add products</Text>
                  <Text style={styles.noticeBullet}>• Appear in search</Text>
                </View>
              </View>

              <Text style={styles.ctaPrompt}>
                {isRenewal ? "Renew now" : "Start today"}
              </Text>

              <Button
                disabled={isSubmitting}
                label={
                  isSubmitting
                    ? "Processing..."
                    : isRenewal
                      ? "Renew ₦1,000"
                      : "Pay ₦1,000"
                }
                onPress={() => void handleContinue()}
                style={styles.primaryButton}
              />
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

const styles = StyleSheet.create({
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
