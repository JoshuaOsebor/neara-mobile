import { useFocusEffect, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Pressable,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import { BackPillButton } from "@/components/ui/back-pill-button";
import { ScreenCard } from "@/components/ui/screen-card";
import {
  EmptyCard,
  ErrorCard,
  LoadingCard,
  SkeletonCard,
} from "@/components/ux-state";
import { UnreadCountBadge } from "@/components/chat/unread-count-badge";
import { theme } from "@/constants/theme";
import {
  fetchChatConversations,
  type ChatConversationSummary,
} from "@/services/chat-api";
import {
  retainChatSocket,
  subscribeChatRealtimeMessages,
} from "@/services/chat-socket";
import { useMobileSession } from "@/services/mobile-session";
import {
  getFreeMessagesResetLabel,
  NEARA_FREE_CHAT_LIMIT,
  NEARA_PRO_PRICE_LABEL,
} from "@/services/role-access";
import { resolveMyStoreHref } from "@/services/store-navigation";
import { createThemedStyles } from "@/constants/color-mode";

function getOwnerConversationStatus(
  conversation: ChatConversationSummary,
): string {
  if (
    typeof conversation.last_message_sender_id === "number" &&
    conversation.last_message_sender_id === conversation.owner_id
  ) {
    return "Replied";
  }

  if (conversation.last_message) {
    return "Awaiting your reply";
  }

  return "Awaiting your reply";
}

export default function StoreChatsScreen() {
  const router = useRouter();
  const session = useMobileSession();
  const storeName = session.primaryStoreName || "Store chats";
  const [conversations, setConversations] = useState<ChatConversationSummary[]>(
    [],
  );
  const [errorMessage, setErrorMessage] = useState("");
  const [isLoading, setIsLoading] = useState(false);
  const latestLoadIdRef = useRef(0);

  useEffect(() => {
    if (!session.isAuthenticated) {
      router.replace("/login");
      return;
    }

    if (!session.isStoreOwner) {
      router.replace("/store-mode");
    }
  }, [router, session.isAuthenticated, session.isStoreOwner]);

  const loadOwnerConversations = useCallback(
    async (options?: { silent?: boolean }) => {
      if (
        !session.isAuthenticated ||
        !session.isStoreOwner ||
        !session.authToken
      ) {
        return;
      }

      const loadId = latestLoadIdRef.current + 1;
      latestLoadIdRef.current = loadId;

      const silent = options?.silent === true;

      if (!silent) {
        setIsLoading(true);
        setErrorMessage("");
      }

      const result = await fetchChatConversations(session.authToken, "owner", {
        force: silent,
      });

      if (latestLoadIdRef.current !== loadId) {
        return;
      }

      if (!result.ok) {
        if (result.status === 401) {
          router.replace("/login");
          return;
        }

        setErrorMessage(result.error);
        setConversations([]);
        setIsLoading(false);
        return;
      }

      setConversations(result.conversations);
      setIsLoading(false);
    },
    [router, session.authToken, session.isAuthenticated, session.isStoreOwner],
  );

  useFocusEffect(
    useCallback(() => {
      void loadOwnerConversations();

      return () => {
        latestLoadIdRef.current += 1;
      };
    }, [loadOwnerConversations]),
  );

  // Live updates while this list is on screen: a new message refreshes the
  // list so its unread count and preview appear straight away.
  useFocusEffect(
    useCallback(() => {
      if (!session.authToken) {
        return undefined;
      }

      const release = retainChatSocket(session.authToken);
      const unsubscribe = subscribeChatRealtimeMessages((message) => {
        if (String(message.sender_id) !== String(session.id)) {
          void loadOwnerConversations({ silent: true });
        }
      });

      return () => {
        unsubscribe();
        release();
      };
    }, [loadOwnerConversations, session.authToken, session.id]),
  );

  // Opening a chat clears its badge immediately (the chat screen tells the
  // server it was read).
  const openConversation = (conversation: ChatConversationSummary) => {
    setConversations((current) =>
      current.map((item) =>
        item.id === conversation.id
          ? { ...item, has_unread: false, unread_count: 0 }
          : item,
      ),
    );
    router.push(
      `/chat/${conversation.store_id}?conversationId=${conversation.id}&role=owner`,
    );
  };

  if (!session.isAuthenticated || !session.isStoreOwner) {
    return (
      <SafeAreaView edges={["top"]} style={styles.safeArea}>
        <StatusBar style="auto" />
        <View style={styles.loadingWrap}>
          <Text style={styles.loadingText}>Checking store chats access...</Text>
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
            <View style={styles.headerLeft}>
              <BackPillButton fallbackHref="/(tabs)/profile" />
              <View>
                <Text style={styles.title}>Chats</Text>
              </View>
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => router.push(resolveMyStoreHref(session))}
              style={styles.primaryAction}
            >
              <Text style={styles.primaryActionText}>My Store</Text>
            </TouchableOpacity>
          </View>

          <View style={styles.divider} />

          <ScreenCard style={styles.panel}>
            <View style={styles.panelHeader}>
              <Text style={styles.panelTitle}>Conversations</Text>
              <View style={styles.limitBadge}>
                <Text style={styles.limitBadgeText}>
                  {storeName} owner chats
                </Text>
              </View>
            </View>

            {!session.isPro &&
            session.messagesSentCount >= NEARA_FREE_CHAT_LIMIT &&
            conversations.length > 0 ? (
              <TouchableOpacity
                accessibilityRole="button"
                activeOpacity={0.85}
                onPress={() => router.push("/upgrade")}
                style={styles.proPrompt}
              >
                <Text style={styles.proPromptTitle}>
                  You’ve used your 2 free messages this month
                </Text>
                <Text style={styles.proPromptText}>
                  You can still read every message. More come on{" "}
                  {getFreeMessagesResetLabel()}, or get Neara Pro for unlimited
                  replies ({NEARA_PRO_PRICE_LABEL}).
                </Text>
              </TouchableOpacity>
            ) : null}

            <View style={styles.list}>
              {isLoading ? (
                <View style={styles.stateWrap}>
                  <LoadingCard
                    message="Loading customer conversations"
                    detail="Checking your latest chat activity."
                  />
                  <SkeletonCard height={92} />
                  <SkeletonCard height={92} />
                </View>
              ) : null}
              {!isLoading && errorMessage ? (
                <ErrorCard
                  title="We couldn't load your chats"
                  detail={errorMessage}
                />
              ) : null}
              {!isLoading && !errorMessage && conversations.length === 0 ? (
                <EmptyCard
                  icon="💬"
                  title="No conversations yet"
                  detail={`Customer messages will appear here when shoppers contact ${storeName}.`}
                />
              ) : null}
              {conversations.map((conversation) => (
                <Pressable
                  key={conversation.id}
                  onPress={() => openConversation(conversation)}
                  style={({ pressed }) => [
                    styles.card,
                    pressed && styles.cardPressed,
                  ]}
                >
                  <View style={styles.cardHeader}>
                    <View style={styles.customerRow}>
                      <Text style={styles.customerName}>
                        {conversation.user_name}
                      </Text>
                    </View>
                    <View style={styles.cardMeta}>
                      <Text style={styles.statusText}>
                        {getOwnerConversationStatus(conversation)}
                      </Text>
                      <UnreadCountBadge count={conversation.unread_count} />
                    </View>
                  </View>
                  <Text
                    numberOfLines={2}
                    style={[
                      styles.preview,
                      conversation.unread_count > 0 && styles.previewUnread,
                    ]}
                  >
                    {conversation.last_message ||
                      "Open this conversation to view messages."}
                  </Text>
                </Pressable>
              ))}
            </View>
          </ScreenCard>
        </View>
      </ScrollView>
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
    flex: 1,
    alignItems: "center",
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
  header: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "space-between",
    marginBottom: 20,
  },
  headerLeft: {
    alignItems: "center",
    flexDirection: "row",
    gap: 12,
  },
  proPrompt: {
    backgroundColor: "rgba(74,136,255,0.16)",
    borderColor: "rgba(74,136,255,0.32)",
    borderRadius: 18,
    borderWidth: 1,
    gap: 4,
    marginBottom: 14,
    padding: 14,
  },
  proPromptTitle: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "800",
  },
  proPromptText: {
    color: theme.colors.mutedText,
    fontSize: 13,
    lineHeight: 19,
  },
  primaryAction: {
    alignItems: "center",
    backgroundColor: "rgba(74,136,255,0.12)",
    borderColor: "rgba(74,136,255,0.20)",
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: "center",
    minHeight: 44,
    minWidth: 104,
    paddingHorizontal: 16,
  },
  primaryActionText: {
    color: "#4A88FF",
    fontSize: 14,
    fontWeight: "700",
  },
  divider: {
    backgroundColor: "rgba(255,255,255,0.08)",
    height: 1,
    marginBottom: 16,
    marginHorizontal: 16,
  },
  panel: {
    padding: 16,
  },
  panelHeader: {
    marginBottom: 16,
  },
  panelTitle: {
    color: theme.colors.text,
    fontSize: 20,
    fontWeight: "700",
  },
  limitBadge: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(74,136,255,0.12)",
    borderColor: "rgba(74,136,255,0.20)",
    borderRadius: 999,
    borderWidth: 1,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 6,
  },
  limitBadgeText: {
    color: "#4A88FF",
    fontSize: 12,
    fontWeight: "600",
  },
  title: {
    color: theme.colors.text,
    fontSize: 24,
    fontWeight: "700",
  },
  list: {
    gap: 12,
  },
  stateWrap: {
    gap: 12,
  },
  card: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(17,24,39,0.90)",
    padding: 16,
    gap: 8,
  },
  cardPressed: {
    backgroundColor: "rgba(255,255,255,0.07)",
    borderColor: "rgba(255,255,255,0.14)",
  },
  cardHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
  },
  customerRow: {
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    flex: 1,
  },
  customerName: {
    color: theme.colors.text,
    fontSize: 16,
    fontWeight: "700",
  },
  statusText: {
    color: "#D9E4FF",
    fontSize: 11,
    fontWeight: "700",
    textTransform: "uppercase",
    letterSpacing: 1.2,
  },
  preview: {
    color: theme.colors.mutedText,
    fontSize: 14,
    lineHeight: 21,
  },
  cardMeta: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  previewUnread: {
    color: theme.colors.text,
    fontWeight: "600",
  },
});
