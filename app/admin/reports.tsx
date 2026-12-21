import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { AdminNav } from "@/components/admin/admin-nav";
import { BackPillButton } from "@/components/ui/back-pill-button";
import { ScreenCard } from "@/components/ui/screen-card";
import { createThemedStyles } from "@/constants/color-mode";
import { theme } from "@/constants/theme";
import {
  fetchAdminReports,
  setAdminReportStatus,
  setAdminStoreSuspended,
  type AdminReport,
} from "@/services/admin-api";
import { REPORT_REASONS } from "@/services/chat-api";
import { confirmDestructive } from "@/services/confirm";
import { useMobileSession } from "@/services/mobile-session";

export default function AdminReportsScreen() {
  const router = useRouter();
  const session = useMobileSession();
  const [reports, setReports] = useState<AdminReport[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    if (!session.isAuthenticated) {
      router.replace("/login");
      return;
    }

    if (!session.isAdmin) {
      router.replace("/(tabs)/home");
    }
  }, [router, session.isAdmin, session.isAuthenticated]);

  const loadReports = useCallback(async () => {
    if (!session.authToken || !session.isAdmin) {
      return;
    }

    const result = await fetchAdminReports(session.authToken);
    setIsLoading(false);

    if (!result.ok) {
      setErrorMessage(result.error);
      return;
    }

    setErrorMessage("");
    setReports(result.reports);
  }, [session.authToken, session.isAdmin]);

  useFocusEffect(
    useCallback(() => {
      void loadReports();
    }, [loadReports]),
  );

  const run = async (action: Promise<{ error?: string; ok: boolean }>) => {
    const result = await action;

    if (!result.ok) {
      setErrorMessage(result.error || "That didn't work. Try again.");
      return;
    }

    await loadReports();
  };

  const toggleSuspended = (report: AdminReport) => {
    if (!session.authToken || !report.store_id) {
      return;
    }

    const token = session.authToken;
    const storeId = report.store_id;

    if (report.is_suspended) {
      void run(setAdminStoreSuspended(token, storeId, false));
      return;
    }

    confirmDestructive({
      confirmLabel: "Suspend",
      message: "It disappears from the map and search until you restore it.",
      onConfirm: () => void run(setAdminStoreSuspended(token, storeId, true)),
      title: `Suspend ${report.store_name}?`,
    });
  };

  if (!session.isAuthenticated || !session.isAdmin) {
    return null;
  }

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <StatusBar style="auto" />
      <ScrollView
        bounces={false}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.topBar}>
          <BackPillButton fallbackHref="/admin" />
          <Text style={styles.topBarLabel}>NEARA ADMIN</Text>
        </View>

        <ScreenCard style={styles.mainCard}>
          <Text style={styles.pageTitle}>Reports</Text>
          <Text style={styles.muted}>
            You only see the messages people chose to report.
          </Text>
          <AdminNav />

          {errorMessage ? (
            <Text style={styles.error}>{errorMessage}</Text>
          ) : null}
          {isLoading ? <Text style={styles.muted}>Loading...</Text> : null}
          {!isLoading && !errorMessage && reports.length === 0 ? (
            <Text style={styles.muted}>No reports. All quiet.</Text>
          ) : null}

          {reports.map((report) => (
            <View
              key={report.id}
              style={[
                styles.card,
                report.status === "resolved" && styles.cardResolved,
              ]}
            >
              <Text style={styles.reason}>
                {REPORT_REASONS.find((item) => item.value === report.reason)
                  ?.label || report.reason}
                {report.status === "resolved" ? " (done)" : ""}
              </Text>
              <Text style={styles.body}>
                Reported:{" "}
                {report.is_store
                  ? `${report.store_name} (store)`
                  : `${report.reported_name} (customer)`}
                {" • "}
                {report.reported_email}
              </Text>
              <Text style={styles.muted}>
                By {report.reporter_name || "a deleted account"}
                {report.reporter_email ? ` • ${report.reporter_email}` : ""}
                {" • "}
                {new Date(report.created_at).toLocaleString()}
              </Text>
              {report.details ? (
                <Text style={styles.body}>“{report.details}”</Text>
              ) : null}

              <View style={styles.messages}>
                {report.messages.map((message, index) => (
                  <Text key={index} style={styles.body}>
                    <Text style={styles.sender}>
                      {message.from_reported ? "Reported: " : "Reporter: "}
                    </Text>
                    {message.text}
                  </Text>
                ))}
                {report.messages.length === 0 ? (
                  <Text style={styles.muted}>No messages.</Text>
                ) : null}
              </View>

              <View style={styles.actions}>
                <TouchableOpacity
                  accessibilityRole="button"
                  activeOpacity={0.85}
                  onPress={() =>
                    void run(
                      setAdminReportStatus(
                        session.authToken!,
                        report.id,
                        report.status === "open" ? "resolved" : "open",
                      ),
                    )
                  }
                  style={styles.action}
                >
                  <Text style={styles.actionText}>
                    {report.status === "open" ? "Mark done" : "Reopen"}
                  </Text>
                </TouchableOpacity>
                {report.is_store ? (
                  <TouchableOpacity
                    accessibilityRole="button"
                    activeOpacity={0.85}
                    onPress={() => toggleSuspended(report)}
                    style={styles.action}
                  >
                    <Text
                      style={[
                        styles.actionText,
                        !report.is_suspended && styles.danger,
                      ]}
                    >
                      {report.is_suspended ? "Restore store" : "Suspend store"}
                    </Text>
                  </TouchableOpacity>
                ) : null}
              </View>
            </View>
          ))}
        </ScreenCard>
      </ScrollView>
    </SafeAreaView>
  );
}

const styles = createThemedStyles({
  safeArea: { backgroundColor: "transparent", flex: 1 },
  scrollContent: {
    paddingBottom: 44,
    paddingHorizontal: theme.spacing.screenHorizontal,
    paddingTop: 6,
  },
  topBar: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 28,
  },
  topBarLabel: { color: "#B8C2D9", fontSize: 12, letterSpacing: 2.2 },
  mainCard: { gap: 14, padding: 20 },
  pageTitle: { color: theme.colors.text, fontSize: 30, fontWeight: "800" },
  muted: { color: theme.colors.mutedText, fontSize: 13, lineHeight: 19 },
  error: { color: "#F87171", fontSize: 14 },
  card: {
    backgroundColor: "rgba(19,29,49,0.86)",
    borderColor: "rgba(191,212,255,0.14)",
    borderRadius: 18,
    borderWidth: 1,
    gap: 8,
    padding: 16,
  },
  cardResolved: { opacity: 0.6 },
  reason: { color: theme.colors.text, fontSize: 17, fontWeight: "800" },
  body: { color: theme.colors.text, fontSize: 14, lineHeight: 20 },
  sender: { color: theme.colors.mutedText, fontWeight: "700" },
  messages: {
    backgroundColor: "rgba(255,255,255,0.04)",
    borderRadius: 12,
    gap: 6,
    padding: 12,
  },
  actions: { flexDirection: "row", gap: 10 },
  action: {
    backgroundColor: "rgba(255,255,255,0.06)",
    borderRadius: 999,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  actionText: { color: theme.colors.text, fontSize: 13, fontWeight: "700" },
  danger: { color: "#F87171" },
});
