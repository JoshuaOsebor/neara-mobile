import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useState } from "react";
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

import { AdminNav } from "@/components/admin/admin-nav";
import { BackPillButton } from "@/components/ui/back-pill-button";
import { NearaLogo } from "@/components/ui/neara-logo";
import { ScreenCard } from "@/components/ui/screen-card";
import { createThemedStyles, tc } from "@/constants/color-mode";
import { theme } from "@/constants/theme";
import {
  fetchNotificationAudiences,
  sendAdminNotification,
  type AudienceCounts,
  type NotificationAudience,
} from "@/services/admin-api";
import { useMobileSession } from "@/services/mobile-session";

const MAX_TITLE = 65;
const MAX_BODY = 180;

const AUDIENCES: { label: string; value: NotificationAudience }[] = [
  { label: "Everyone", value: "all" },
  { label: "Customers", value: "customers" },
  { label: "Store owners", value: "store_owners" },
  { label: "Pro members", value: "pro" },
  { label: "One person", value: "email" },
];

const TARGETS: { label: string; path: string }[] = [
  { label: "Home map", path: "/(tabs)/home" },
  { label: "Search", path: "/(tabs)/search" },
  { label: "Chats", path: "/(tabs)/chats" },
  { label: "Get Pro", path: "/account/upgrade" },
  { label: "Store plans", path: "/store-mode" },
];

type Notice = { text: string; type: "error" | "success" } | null;

export default function AdminNotificationsScreen() {
  const router = useRouter();
  const session = useMobileSession();
  const [audience, setAudience] = useState<NotificationAudience>("all");
  const [email, setEmail] = useState("");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [targetPath, setTargetPath] = useState(TARGETS[0].path);
  const [counts, setCounts] = useState<AudienceCounts | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  useEffect(() => {
    if (!session.isAuthenticated) {
      router.replace("/login");
      return;
    }

    if (!session.isAdmin) {
      router.replace("/(tabs)/home");
    }
  }, [router, session.isAdmin, session.isAuthenticated]);

  const loadCounts = useCallback(async () => {
    if (!session.authToken || !session.isAdmin) {
      return;
    }

    const result = await fetchNotificationAudiences(session.authToken);

    if (result.ok) {
      setCounts(result.audiences);
    }
  }, [session.authToken, session.isAdmin]);

  useFocusEffect(
    useCallback(() => {
      void loadCounts();
    }, [loadCounts]),
  );

  if (!session.isAuthenticated || !session.isAdmin) {
    return null;
  }

  const reachableLabel = (value: NotificationAudience) => {
    if (value === "email" || !counts) {
      return null;
    }

    return `${counts[value].reachable} of ${counts[value].users}`;
  };

  const recipientsText =
    audience === "email"
      ? email.trim() || "one person"
      : counts
        ? `${counts[audience].reachable} ${counts[audience].reachable === 1 ? "person" : "people"}`
        : AUDIENCES.find((item) => item.value === audience)?.label || "";

  const trimmedTitle = title.trim();
  const trimmedBody = body.trim();
  const canSend =
    !isSending &&
    trimmedTitle.length > 0 &&
    trimmedBody.length > 0 &&
    (audience !== "email" || email.includes("@"));

  const send = async () => {
    if (!session.authToken || !canSend) {
      return;
    }

    setIsSending(true);
    setNotice(null);
    const result = await sendAdminNotification(session.authToken, {
      audience,
      body: trimmedBody,
      email: audience === "email" ? email.trim() : undefined,
      path: targetPath,
      title: trimmedTitle,
    });
    setIsSending(false);

    if (!result.ok) {
      setNotice({ text: result.error, type: "error" });
      return;
    }

    setNotice({ text: result.message, type: "success" });
    setTitle("");
    setBody("");
    void loadCounts();
  };

  const confirmSend = () => {
    if (!canSend) {
      return;
    }

    Alert.alert(
      "Send notification?",
      `"${trimmedTitle}" will go to ${recipientsText}. This can't be undone.`,
      [
        { style: "cancel", text: "Cancel" },
        { onPress: () => void send(), text: "Send" },
      ],
    );
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <StatusBar style="auto" />
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.flex}
      >
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          <View style={styles.header}>
            <BackPillButton fallbackHref="/admin" />
            <Text style={styles.headerBrand}>NEARA ADMIN</Text>
          </View>

          <ScreenCard style={styles.panel}>
            <Text style={styles.title}>Notifications</Text>
            <Text style={styles.subtitle}>
              Send a message to people&apos;s phones. It shows on the lock
              screen even when Neara is closed.
            </Text>

            <AdminNav />

            <Text style={styles.label}>Send to</Text>
            <View style={styles.chipRow}>
              {AUDIENCES.map((item) => {
                const selected = audience === item.value;
                const count = reachableLabel(item.value);

                return (
                  <TouchableOpacity
                    accessibilityRole="radio"
                    accessibilityState={{ selected }}
                    activeOpacity={0.85}
                    key={item.value}
                    onPress={() => setAudience(item.value)}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {item.label}
                    </Text>
                    {count ? (
                      <Text
                        style={[
                          styles.chipCount,
                          selected && styles.chipTextSelected,
                        ]}
                      >
                        {count}
                      </Text>
                    ) : null}
                  </TouchableOpacity>
                );
              })}
            </View>
            <Text style={styles.hint}>
              Numbers show how many people in each group have notifications
              turned on.
            </Text>

            {audience === "email" ? (
              <TextInput
                autoCapitalize="none"
                autoComplete="off"
                keyboardType="email-address"
                onChangeText={setEmail}
                placeholder="Their account email"
                placeholderTextColor={tc("#7F8EAD")}
                selectionColor={tc(theme.colors.accent)}
                style={styles.input}
                value={email}
              />
            ) : null}

            <View style={styles.labelRow}>
              <Text style={styles.label}>Title</Text>
              <Text style={styles.counter}>
                {title.length}/{MAX_TITLE}
              </Text>
            </View>
            <TextInput
              maxLength={MAX_TITLE}
              onChangeText={setTitle}
              placeholder="e.g. New stores near you"
              placeholderTextColor={tc("#7F8EAD")}
              selectionColor={tc(theme.colors.accent)}
              style={styles.input}
              value={title}
            />

            <View style={styles.labelRow}>
              <Text style={styles.label}>Message</Text>
              <Text style={styles.counter}>
                {body.length}/{MAX_BODY}
              </Text>
            </View>
            <TextInput
              maxLength={MAX_BODY}
              multiline
              onChangeText={setBody}
              placeholder="What do you want to tell them?"
              placeholderTextColor={tc("#7F8EAD")}
              selectionColor={tc(theme.colors.accent)}
              style={[styles.input, styles.inputMultiline]}
              textAlignVertical="top"
              value={body}
            />

            <Text style={styles.label}>When they tap it, open</Text>
            <View style={styles.chipRow}>
              {TARGETS.map((item) => {
                const selected = targetPath === item.path;

                return (
                  <TouchableOpacity
                    activeOpacity={0.85}
                    key={item.path}
                    onPress={() => setTargetPath(item.path)}
                    style={[styles.chip, selected && styles.chipSelected]}
                  >
                    <Text
                      style={[
                        styles.chipText,
                        selected && styles.chipTextSelected,
                      ]}
                    >
                      {item.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <Text style={styles.label}>Preview</Text>
            <View style={styles.preview}>
              <View style={styles.previewIcon}>
                <NearaLogo size={22} />
              </View>
              <View style={styles.previewText}>
                <View style={styles.previewTop}>
                  <Text style={styles.previewApp}>NEARA</Text>
                  <Text style={styles.previewTime}>now</Text>
                </View>
                <Text numberOfLines={1} style={styles.previewTitle}>
                  {trimmedTitle || "Your title"}
                </Text>
                <Text numberOfLines={4} style={styles.previewBody}>
                  {trimmedBody || "Your message appears here."}
                </Text>
              </View>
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

            <TouchableOpacity
              activeOpacity={0.85}
              disabled={!canSend}
              onPress={confirmSend}
              style={[styles.sendButton, !canSend && styles.sendButtonDisabled]}
            >
              <Text style={styles.sendButtonText}>
                {isSending ? "Sending..." : `Send to ${recipientsText}`}
              </Text>
            </TouchableOpacity>
          </ScreenCard>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
}

const styles = createThemedStyles(
  {
    safeArea: {
      backgroundColor: "transparent",
      flex: 1,
    },
    flex: {
      flex: 1,
    },
    scrollContent: {
      paddingBottom: 40,
      paddingHorizontal: 16,
      paddingTop: 8,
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
      padding: 20,
    },
    title: {
      color: theme.colors.text,
      fontSize: 30,
      fontWeight: "800",
      marginTop: 16,
    },
    subtitle: {
      color: theme.colors.mutedText,
      fontSize: 14,
      lineHeight: 20,
      marginTop: 8,
    },
    labelRow: {
      alignItems: "baseline",
      flexDirection: "row",
      justifyContent: "space-between",
    },
    label: {
      color: "#B8C2D9",
      fontSize: 12,
      fontWeight: "800",
      letterSpacing: 1.4,
      marginBottom: 10,
      marginTop: 22,
      textTransform: "uppercase",
    },
    counter: {
      color: theme.colors.mutedText,
      fontSize: 12,
      fontVariant: ["tabular-nums"],
    },
    hint: {
      color: theme.colors.mutedText,
      fontSize: 12,
      lineHeight: 17,
      marginTop: 8,
    },
    chipRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      gap: 8,
    },
    chip: {
      alignItems: "center",
      backgroundColor: "rgba(255,255,255,0.04)",
      borderColor: "rgba(255,255,255,0.12)",
      borderRadius: 999,
      borderWidth: 1,
      flexDirection: "row",
      gap: 6,
      paddingHorizontal: 14,
      paddingVertical: 9,
    },
    chipSelected: {
      backgroundColor: theme.colors.accent,
      borderColor: theme.colors.accent,
    },
    chipText: {
      color: theme.colors.text,
      fontSize: 14,
      fontWeight: "700",
    },
    chipCount: {
      color: theme.colors.mutedText,
      fontSize: 12,
      fontVariant: ["tabular-nums"],
      fontWeight: "600",
    },
    chipTextSelected: {
      color: "#FFFFFF",
    },
    input: {
      backgroundColor: "rgba(255,255,255,0.05)",
      borderColor: "rgba(255,255,255,0.12)",
      borderRadius: 14,
      borderWidth: 1,
      color: theme.colors.text,
      fontSize: 15,
      marginTop: 4,
      paddingHorizontal: 14,
      paddingVertical: 12,
    },
    inputMultiline: {
      minHeight: 96,
    },
    preview: {
      backgroundColor: "rgba(255,255,255,0.09)",
      borderColor: "rgba(255,255,255,0.12)",
      borderRadius: 20,
      borderWidth: 1,
      flexDirection: "row",
      gap: 12,
      padding: 14,
    },
    previewIcon: {
      alignItems: "center",
      backgroundColor: "#0B1220",
      borderRadius: 9,
      height: 38,
      justifyContent: "center",
      width: 38,
    },
    previewText: {
      flex: 1,
    },
    previewTop: {
      flexDirection: "row",
      justifyContent: "space-between",
    },
    previewApp: {
      color: theme.colors.mutedText,
      fontSize: 12,
      fontWeight: "700",
      letterSpacing: 0.6,
    },
    previewTime: {
      color: theme.colors.mutedText,
      fontSize: 12,
    },
    previewTitle: {
      color: theme.colors.text,
      fontSize: 15,
      fontWeight: "700",
      marginTop: 3,
    },
    previewBody: {
      color: theme.colors.text,
      fontSize: 14,
      lineHeight: 19,
      marginTop: 2,
    },
    notice: {
      borderRadius: 14,
      borderWidth: 1,
      marginTop: 18,
      padding: 14,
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
      color: theme.colors.text,
      fontSize: 14,
      lineHeight: 20,
    },
    sendButton: {
      alignItems: "center",
      backgroundColor: theme.colors.accent,
      borderRadius: 16,
      marginTop: 22,
      paddingVertical: 16,
    },
    sendButtonDisabled: {
      opacity: 0.45,
    },
    sendButtonText: {
      color: "#FFFFFF",
      fontSize: 16,
      fontWeight: "800",
    },
  },
  { keepColor: ["chipTextSelected", "sendButtonText"] },
);
