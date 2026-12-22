import { ChatOptionsSheet } from "@/components/chat/chat-options-sheet";
import { AppBackground } from "@/components/ui/app-background";
import { BackPillButton } from "@/components/ui/back-pill-button";
import { Button } from "@/components/ui/button";
import { ChatInputBar } from "@/components/ui/chat-input-bar";
import { ErrorCard, LoadingCard, SkeletonCard } from "@/components/ux-state";
import { theme } from "@/constants/theme";
import { useProgressiveLoadingCopy } from "@/hooks/use-progressive-loading-copy";
import {
  buildSessionPatchFromChatUser,
  refreshMobileSessionFromBackend,
} from "@/services/auth-api";
import {
  fetchChatConversation,
  fetchStoreChatPreview,
  markConversationRead,
  reportConversation,
  sendConversationChatMessage,
  sendStoreChatMessage,
  setConversationBlocked,
  type ChatConversationDetail,
  type ChatMessage,
  type ReportReason,
} from "@/services/chat-api";
import {
  loadHiddenMessageIds,
  persistHiddenMessageIds,
} from "@/services/chat-local-visibility";
import { buildChatRequestMessage } from "@/services/chat-request";
import {
  retainChatSocket,
  joinChatConversationRoom,
  leaveChatConversationRoom,
  subscribeChatRealtimeMessages,
} from "@/services/chat-socket";
import { confirmDestructive } from "@/services/confirm";
import { showFlashFeedback } from "@/services/flash-feedback";
import {
  updateMobileSession,
  useMobileSession,
} from "@/services/mobile-session";
import {
  getFreeMessagesRemaining,
  NEARA_FREE_CHAT_LIMIT,
  NEARA_FREE_LIMIT_REACHED,
  NEARA_ONE_FREE_MESSAGE_LEFT,
  NEARA_PRO_LIMIT_MESSAGE,
  NEARA_PRO_PRICE_LABEL,
  getFreeMessagesResetLabel,
} from "@/services/role-access";
import Ionicons from "@expo/vector-icons/Ionicons";
import { LinearGradient } from "expo-linear-gradient";
import { useLocalSearchParams, useRouter } from "expo-router";
import { type ComponentRef, useEffect, useRef, useState } from "react";
import {
  Alert,
  Animated,
  Dimensions,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TouchableOpacity,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { createThemedStyles, tc } from "@/constants/color-mode";

const { width } = Dimensions.get("window");

type DraftBubble = {
  created_at: string;
  id: string;
  pending?: boolean;
  sender_id: string;
  text: string;
};

function formatTime(dateString: string): string {
  const date = new Date(dateString);
  return date.toLocaleTimeString([], {
    hour: "numeric",
    minute: "2-digit",
  });
}

function isSameDay(left: string, right: string) {
  const leftDate = new Date(left);
  const rightDate = new Date(right);

  return (
    leftDate.getFullYear() === rightDate.getFullYear() &&
    leftDate.getMonth() === rightDate.getMonth() &&
    leftDate.getDate() === rightDate.getDate()
  );
}

function formatDayLabel(dateString: string) {
  const date = new Date(dateString);
  const now = new Date();
  const yesterday = new Date();
  yesterday.setDate(now.getDate() - 1);

  if (isSameDay(date.toISOString(), now.toISOString())) {
    return "Today";
  }

  if (isSameDay(date.toISOString(), yesterday.toISOString())) {
    return "Yesterday";
  }

  return date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === now.getFullYear() ? undefined : "numeric",
  });
}

function buildStoreInitial(name: string) {
  const trimmed = name.trim();
  return trimmed ? trimmed.charAt(0).toUpperCase() : "S";
}

function toInteger(value: unknown) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(parsed) ? parsed : null;
}

export default function ChatThreadScreen() {
  const params = useLocalSearchParams();
  const router = useRouter();
  const session = useMobileSession();
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView> | null>(null);
  const lastAppliedDraftSeedRef = useRef("");
  const latestConversationLoadIdRef = useRef(0);
  const [conversation, setConversation] =
    useState<ChatConversationDetail | null>(null);
  const [storeName, setStoreName] = useState("");
  const [draft, setDraft] = useState("");
  const [errorMessage, setErrorMessage] = useState("");
  const [isLoading, setIsLoading] = useState(true);
  const [isSending, setIsSending] = useState(false);
  const [isMenuOpen, setIsMenuOpen] = useState(false);
  const [quotaNotice, setQuotaNotice] = useState("");
  const loadProgress = useProgressiveLoadingCopy({
    active: isLoading,
  });
  const sendProgress = useProgressiveLoadingCopy({
    active: isSending,
  });
  const [optimisticMessages, setOptimisticMessages] = useState<DraftBubble[]>(
    [],
  );
  const [hiddenMessageIds, setHiddenMessageIds] = useState<Set<string>>(
    () => new Set(),
  );
  const [deletingMessageIds, setDeletingMessageIds] = useState<Set<string>>(
    () => new Set(),
  );
  const deleteAnimationsRef = useRef(new Map<string, Animated.Value>());

  const storeId = params.storeId as string;
  const conversationId =
    typeof params.conversationId === "string" ? params.conversationId : "";
  const prefillPrompt =
    typeof params.prefill === "string" ? params.prefill : "";
  const productPrompt =
    typeof params.product === "string" ? params.product : "";
  const variantPrompt =
    typeof params.variant === "string" ? params.variant : "";
  const pricePrompt = typeof params.price === "string" ? params.price : "";
  const draftSeedKey = [
    conversationId,
    storeId,
    prefillPrompt,
    productPrompt,
    variantPrompt,
    pricePrompt,
  ].join("|");
  const freeMessagesRemaining = getFreeMessagesRemaining(
    session.messagesSentCount,
    session.isPro,
  );

  useEffect(() => {
    const frame = requestAnimationFrame(() => {
      scrollViewRef.current?.scrollToEnd({ animated: true });
    });

    return () => cancelAnimationFrame(frame);
  }, [conversation?.messages, optimisticMessages]);

  useEffect(() => {
    if (conversationId || lastAppliedDraftSeedRef.current === draftSeedKey) {
      return;
    }

    lastAppliedDraftSeedRef.current = draftSeedKey;
    setDraft(
      prefillPrompt ||
        buildChatRequestMessage("availability", {
          price: pricePrompt,
          product: productPrompt,
          variant: variantPrompt,
        }),
    );
  }, [
    conversationId,
    draftSeedKey,
    prefillPrompt,
    pricePrompt,
    productPrompt,
    variantPrompt,
  ]);

  useEffect(() => {
    if (!session.isAuthenticated || !session.authToken) {
      router.replace("/login");
      return;
    }

    let cancelled = false;
    const loadId = latestConversationLoadIdRef.current + 1;
    latestConversationLoadIdRef.current = loadId;

    async function loadConversation() {
      setIsLoading(true);
      setErrorMessage("");

      if (conversationId) {
        const result = await fetchChatConversation(
          session.authToken!,
          conversationId,
        );

        if (cancelled || latestConversationLoadIdRef.current !== loadId) {
          return;
        }

        if (!result.ok) {
          if (result.status === 0 || result.status >= 500) {
            console.error("[chat] fetch conversation failed", {
              conversationId,
              error: result.error,
              status: result.status,
              url: result.url,
            });
          } else {
            console.warn("[chat] fetch conversation blocked", {
              conversationId,
              error: result.error,
              status: result.status,
              url: result.url,
            });
          }

          if (result.status === 401) {
            router.replace("/login");
            return;
          }

          if (result.status === 402 || result.status === 403) {
            router.replace("/chats/locked");
            return;
          }

          setConversation(null);
          setErrorMessage(result.error);
          setIsLoading(false);
          return;
        }

        setConversation(result.conversation);
        setStoreName(result.conversation.store_name);
        setIsLoading(false);
        return;
      }

      const result = await fetchStoreChatPreview(session.authToken!, storeId);

      if (cancelled || latestConversationLoadIdRef.current !== loadId) {
        return;
      }

      if (!result.ok) {
        if (result.status === 0 || result.status >= 500) {
          console.error("[chat] fetch store preview failed", {
            storeId,
            error: result.error,
            status: result.status,
            url: result.url,
          });
        } else {
          console.warn("[chat] fetch store preview blocked", {
            storeId,
            error: result.error,
            status: result.status,
            url: result.url,
          });
        }

        if (result.status === 401) {
          router.replace("/login");
          return;
        }

        if (result.status === 402 || result.status === 403) {
          router.replace("/chats/locked");
          return;
        }

        setConversation(null);
        setStoreName("");
        setErrorMessage(result.error);
        setIsLoading(false);
        return;
      }

      setStoreName(result.store?.store_name || "");
      setConversation(result.conversation);
      setIsLoading(false);
    }

    void loadConversation();

    return () => {
      cancelled = true;
    };
  }, [
    conversationId,
    router,
    session.authToken,
    session.isAuthenticated,
    storeId,
  ]);

  useEffect(() => {
    if (!session.authToken || !conversation || conversation.unread_count < 1) {
      return;
    }

    void markConversationRead(session.authToken, String(conversation.id)).then(
      (result) => {
        if (result.ok) {
          setConversation(result.conversation);
        }
      },
    );
  }, [conversation, session.authToken]);

  useEffect(() => {
    if (!session.authToken) {
      return;
    }

    return retainChatSocket(session.authToken);
  }, [session.authToken]);

  useEffect(() => {
    const activeConversationId = toInteger(conversation?.id ?? conversationId);

    if (!activeConversationId || !session.authToken) {
      return;
    }

    joinChatConversationRoom(activeConversationId);

    return () => {
      leaveChatConversationRoom(activeConversationId);
    };
  }, [conversation?.id, conversationId, session.authToken]);

  useEffect(() => {
    const unsubscribe = subscribeChatRealtimeMessages((incomingMessage) => {
      const activeConversationId = toInteger(
        conversation?.id ?? conversationId,
      );

      if (!activeConversationId) {
        return;
      }

      if (incomingMessage.conversation_id !== activeConversationId) {
        return;
      }

      setConversation((currentConversation) => {
        if (!currentConversation) {
          return currentConversation;
        }

        const hasMessageWithId =
          incomingMessage.id !== null &&
          currentConversation.messages.some(
            (existing) => existing.id === incomingMessage.id,
          );

        if (hasMessageWithId) {
          return currentConversation;
        }

        const nextMessage: ChatMessage = {
          conversation_id: incomingMessage.conversation_id,
          created_at: incomingMessage.created_at,
          id: incomingMessage.id ?? Date.now(),
          receiver_id: incomingMessage.receiver_id ?? 0,
          sender_id: incomingMessage.sender_id,
          text: incomingMessage.text,
        };

        const nextMessages = [
          ...currentConversation.messages,
          nextMessage,
        ].sort((left, right) => {
          const leftTime = new Date(left.created_at).getTime();
          const rightTime = new Date(right.created_at).getTime();

          if (leftTime !== rightTime) {
            return leftTime - rightTime;
          }

          return left.id - right.id;
        });

        // A message from the other person while this chat is open counts as
        // unread for a moment; the mark-as-read effect then clears it, so the
        // chat list doesn't show a badge for something already seen.
        const isFromOtherPerson =
          String(incomingMessage.sender_id) !== String(session.id);

        return {
          ...currentConversation,
          messages: nextMessages,
          unread_count: isFromOtherPerson
            ? (currentConversation.unread_count ?? 0) + 1
            : currentConversation.unread_count,
        };
      });

      setOptimisticMessages((current) =>
        current.filter((optimisticMessage) => {
          const optimisticSenderId = toInteger(optimisticMessage.sender_id);
          const sameSender = optimisticSenderId === incomingMessage.sender_id;
          const sameText =
            optimisticMessage.text.trim() === incomingMessage.text.trim();

          if (!sameSender || !sameText) {
            return true;
          }

          const optimisticCreatedAt = new Date(
            optimisticMessage.created_at,
          ).getTime();
          const incomingCreatedAt = new Date(
            incomingMessage.created_at,
          ).getTime();

          if (
            Number.isFinite(optimisticCreatedAt) &&
            Number.isFinite(incomingCreatedAt) &&
            Math.abs(optimisticCreatedAt - incomingCreatedAt) > 2 * 60 * 1000
          ) {
            return true;
          }

          return false;
        }),
      );
    });

    return () => {
      unsubscribe();
    };
  }, [conversation?.id, conversationId, session.id]);

  const handleSend = async () => {
    const trimmedDraft = draft.trim();
    if (!trimmedDraft || isSending || !session.authToken) return;

    const optimisticMessage: DraftBubble = {
      created_at: new Date().toISOString(),
      id: `pending:${Date.now()}`,
      pending: true,
      sender_id: session.id || "me",
      text: trimmedDraft,
    };

    setOptimisticMessages((current) => [...current, optimisticMessage]);
    setDraft("");
    setIsSending(true);
    setErrorMessage("");

    const result = conversationId
      ? await sendConversationChatMessage(
          session.authToken,
          conversationId,
          trimmedDraft,
        )
      : await sendStoreChatMessage(session.authToken, storeId, trimmedDraft);

    if (!result.ok) {
      if (result.status === 0 || result.status >= 500) {
        console.error("[chat] send failed", {
          route: conversationId
            ? `/chats/${conversationId}/messages`
            : `/chats/store/${storeId}/messages`,
          conversationId: conversationId || null,
          storeId,
          error: result.error,
          status: result.status,
          url: result.url,
        });
      } else {
        console.warn("[chat] send blocked", {
          route: conversationId
            ? `/chats/${conversationId}/messages`
            : `/chats/store/${storeId}/messages`,
          conversationId: conversationId || null,
          storeId,
          error: result.error,
          status: result.status,
          url: result.url,
        });
      }

      if (result.status === 401) {
        router.replace("/login");
        return;
      }

      if (result.user && typeof result.user.premium_status === "boolean") {
        updateMobileSession(buildSessionPatchFromChatUser(result.user));
      }

      if (result.status === 402) {
        // Out of free messages this month: the message box turns into the
        // "get Pro" prompt (the session now holds the full count).
        setQuotaNotice(NEARA_FREE_LIMIT_REACHED);
      } else if (result.status === 403) {
        // Pro ran out while the chat was open: the refreshed session swaps the
        // message box for the "Get Pro to reply" prompt.
        void refreshMobileSessionFromBackend({ force: true });
      } else if (result.status === 409 && conversationId) {
        const latest = await fetchChatConversation(
          session.authToken,
          conversationId,
        );

        if (latest.ok) {
          setConversation(latest.conversation);
        }
      } else {
        setErrorMessage(result.error);
      }

      setDraft(trimmedDraft);
      setOptimisticMessages((current) =>
        current.filter((message) => message.id !== optimisticMessage.id),
      );
      setIsSending(false);
      return;
    }

    if (result.user && typeof result.user.premium_status === "boolean") {
      const nextMessagesSentCount = Number(
        result.user.messages_sent_count ?? session.messagesSentCount,
      );

      updateMobileSession(buildSessionPatchFromChatUser(result.user));

      if (!(
        session.isPro ||
        Boolean(result.user.premium_status) ||
        Boolean(result.user.premium)
      )) {
        const remaining = getFreeMessagesRemaining(
          nextMessagesSentCount,
          false,
        );

        if (remaining === 1) {
          setQuotaNotice(
            `Free users get ${NEARA_FREE_CHAT_LIMIT} messages a month. ${NEARA_ONE_FREE_MESSAGE_LEFT}.`,
          );
        } else if (remaining === 0) {
          setQuotaNotice(NEARA_FREE_LIMIT_REACHED);
        } else {
          setQuotaNotice("");
        }
      } else {
        setQuotaNotice("");
      }
    }

    const sentMessage = result.sentMessage;

    if (conversationId && sentMessage) {
      setConversation((currentConversation) => {
        if (!currentConversation) {
          return result.conversation;
        }

        const alreadyExists = currentConversation.messages.some(
          (message) => message.id === sentMessage.id,
        );

        if (alreadyExists) {
          return {
            ...result.conversation,
            messages: currentConversation.messages,
          };
        }

        return {
          ...result.conversation,
          messages: [...currentConversation.messages, sentMessage],
        };
      });
      setOptimisticMessages((current) =>
        current.filter((message) => message.id !== optimisticMessage.id),
      );
    } else {
      setConversation(result.conversation);
      setOptimisticMessages([]);
    }

    setStoreName(result.conversation.store_name);
    setIsSending(false);
    showFlashFeedback("Message sent.");
    if (!conversationId) {
      router.replace(
        `/chat/${result.conversation.store_id}?conversationId=${result.conversation.id}`,
      );
      return;
    }
  };

  const isOwnerView =
    conversation?.viewer_role === "owner" ||
    (!conversation && params.role === "owner");
  const title = isOwnerView
    ? conversation?.user_name || "Customer"
    : storeName || "Chat";
  const isBlockedByMe = Boolean(conversation?.blocked_by_me);
  const isBlockedByOther = Boolean(conversation?.blocked_by_other);
  const needsProToReply = !session.isPro && freeMessagesRemaining === 0;
  const subtitle = isOwnerView
    ? `Customer of ${storeName || "your store"}`
    : "Messages on Neara";
  const messages = conversation?.messages ?? [];
  const hasDraftPreview =
    !conversationId && !messages.length && Boolean(draft.trim());
  const threadTitle = title;
  const activeThreadKey = conversation?.id
    ? `conversation:${conversation.id}`
    : conversationId
      ? `conversation:${conversationId}`
      : `store:${storeId}`;

  const getMessageId = (message: ChatMessage | DraftBubble) => {
    if (!("id" in message) || message.id === null || message.id === undefined) {
      return null;
    }

    const normalized = String(message.id).trim();
    return normalized ? normalized : null;
  };

  const renderedMessages = [
    ...messages,
    ...optimisticMessages.filter((optimisticMessage) => {
      const optimisticId = getMessageId(optimisticMessage);

      if (optimisticId) {
        const duplicateById = messages.some(
          (message) => String(message.id) === optimisticId,
        );

        if (duplicateById) {
          return false;
        }
      }

      const optimisticSenderId = toInteger(optimisticMessage.sender_id);

      return !messages.some((message) => {
        if (optimisticSenderId === null) {
          return false;
        }

        const sameSender = message.sender_id === optimisticSenderId;
        const sameText = message.text.trim() === optimisticMessage.text.trim();

        if (!sameSender || !sameText) {
          return false;
        }

        const optimisticCreatedAt = new Date(
          optimisticMessage.created_at,
        ).getTime();
        const existingCreatedAt = new Date(message.created_at).getTime();

        if (
          !Number.isFinite(optimisticCreatedAt) ||
          !Number.isFinite(existingCreatedAt)
        ) {
          return false;
        }

        return (
          Math.abs(optimisticCreatedAt - existingCreatedAt) <= 2 * 60 * 1000
        );
      });
    }),
  ];

  const visibleMessages = renderedMessages.filter((message) => {
    const id = getMessageId(message);

    if (!id) {
      return true;
    }

    if (deletingMessageIds.has(id)) {
      return true;
    }

    return !hiddenMessageIds.has(id);
  });

  useEffect(() => {
    let cancelled = false;

    async function hydrateHiddenMessages() {
      if (!session.id) {
        setHiddenMessageIds(new Set());
        return;
      }

      const storedIds = await loadHiddenMessageIds(session.id, activeThreadKey);

      if (cancelled) {
        return;
      }

      setHiddenMessageIds(new Set(storedIds));
    }

    void hydrateHiddenMessages();

    return () => {
      cancelled = true;
    };
  }, [activeThreadKey, session.id]);

  const persistHiddenIdsState = (nextHiddenIds: Set<string>) => {
    if (!session.id) {
      return;
    }

    void persistHiddenMessageIds(
      session.id,
      activeThreadKey,
      Array.from(nextHiddenIds),
    );
  };

  const hideMessageForCurrentUser = (messageId: string) => {
    setHiddenMessageIds((current) => {
      if (current.has(messageId)) {
        return current;
      }

      const next = new Set(current);
      next.add(messageId);
      persistHiddenIdsState(next);
      return next;
    });
  };

  const animateAndDeleteMessageForMe = (message: ChatMessage | DraftBubble) => {
    const messageId = getMessageId(message);

    if (!messageId) {
      return;
    }

    const existingAnimation = deleteAnimationsRef.current.get(messageId);

    if (existingAnimation) {
      return;
    }

    const opacity = new Animated.Value(1);
    deleteAnimationsRef.current.set(messageId, opacity);
    setDeletingMessageIds((current) => {
      const next = new Set(current);
      next.add(messageId);
      return next;
    });

    Animated.timing(opacity, {
      duration: 220,
      toValue: 0,
      useNativeDriver: true,
    }).start(() => {
      deleteAnimationsRef.current.delete(messageId);
      setDeletingMessageIds((current) => {
        const next = new Set(current);
        next.delete(messageId);
        return next;
      });
      hideMessageForCurrentUser(messageId);
    });
  };

  const handleMessageLongPress = (message: ChatMessage | DraftBubble) => {
    const messageId = getMessageId(message);

    if (!messageId) {
      Alert.alert(
        "Unavailable",
        "This message cannot be deleted on this device.",
      );
      return;
    }

    Alert.alert("Message options", "Delete this message for you?", [
      { style: "cancel", text: "Cancel" },
      {
        style: "destructive",
        text: "Delete",
        onPress: () => animateAndDeleteMessageForMe(message),
      },
    ]);
  };

  const handleClearChatForMe = () => {
    Alert.alert("Clear chat?", "This clears messages only for you.", [
      { style: "cancel", text: "Cancel" },
      {
        style: "destructive",
        text: "Clear",
        onPress: () => {
          const idsToHide = renderedMessages
            .map((message) => getMessageId(message))
            .filter((id): id is string => Boolean(id));

          const nextHidden = new Set(hiddenMessageIds);
          idsToHide.forEach((id) => nextHidden.add(id));
          setHiddenMessageIds(nextHidden);
          persistHiddenIdsState(nextHidden);
          setOptimisticMessages([]);
          setDeletingMessageIds(new Set());
          deleteAnimationsRef.current.clear();
        },
      },
    ]);
  };

  // The free count resets on the 1st: make sure the app isn't showing last
  // month's number before telling someone they're out of messages.
  useEffect(() => {
    if (needsProToReply) {
      void refreshMobileSessionFromBackend({ force: true });
    }
  }, [needsProToReply]);

  const updateBlocked = async (blocked: boolean) => {
    if (!session.authToken || !conversation) {
      return;
    }

    const result = await setConversationBlocked(
      session.authToken,
      String(conversation.id),
      blocked,
    );

    if (!result.ok) {
      showFlashFeedback(result.error);
      return;
    }

    setConversation((current) =>
      current ? { ...current, blocked_by_me: blocked } : current,
    );
    showFlashFeedback(
      blocked ? `${title} is blocked.` : `${title} is unblocked.`,
    );
  };

  const handleToggleBlock = () => {
    if (isBlockedByMe) {
      void updateBlocked(false);
      return;
    }

    confirmDestructive({
      confirmLabel: "Block",
      message: "Neither of you will be able to send messages to the other.",
      onConfirm: () => void updateBlocked(true),
      title: `Block ${title}?`,
    });
  };

  const handleReport = async (reason: ReportReason, details: string) => {
    if (!session.authToken || !conversation) {
      return "We couldn't send this report right now.";
    }

    const result = await reportConversation(
      session.authToken,
      String(conversation.id),
      reason,
      details,
    );

    if (!result.ok) {
      return result.error;
    }

    showFlashFeedback("Report sent. Thank you.");
    return null;
  };

  useEffect(() => {
    return () => {
      deleteAnimationsRef.current.clear();
    };
  }, []);

  return (
    <SafeAreaView edges={["top"]} style={styles.container}>
      <AppBackground />
      <KeyboardAvoidingView
        style={styles.keyboardAvoidingView}
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 0 : 20}
      >
        <View style={styles.page}>
          <View style={styles.headerWrap}>
            <View style={styles.headerTopRow}>
              <BackPillButton fallbackHref="/(tabs)/chats" />
              <TouchableOpacity
                activeOpacity={0.85}
                accessibilityRole="button"
                onPress={() => setIsMenuOpen(true)}
                style={styles.headerClearButton}
              >
                <Ionicons
                  color={tc("#BFD0FF")}
                  name="ellipsis-horizontal"
                  size={16}
                />
                <Text style={styles.headerClearButtonText}>Options</Text>
              </TouchableOpacity>
            </View>

            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => router.push(`/store/${storeId}`)}
              style={styles.headerCard}
            >
              <LinearGradient
                colors={tc(
                  [
                    "rgba(84, 140, 255, 0.22)",
                    "rgba(22, 34, 58, 0.92)",
                    "rgba(12, 18, 34, 0.96)",
                  ],
                  "background",
                )}
                pointerEvents="none"
                style={StyleSheet.absoluteFill}
              />
              <View style={styles.headerAvatar}>
                <Text style={styles.headerAvatarText}>
                  {buildStoreInitial(threadTitle)}
                </Text>
              </View>
              <View style={styles.headerContent}>
                <Text style={styles.headerEyebrow}>Chat</Text>
                <Text numberOfLines={1} style={styles.headerTitle}>
                  {title}
                </Text>
                <Text numberOfLines={1} style={styles.headerSubtitle}>
                  {subtitle}
                </Text>
              </View>
              <View style={styles.headerChevronWrap}>
                <Ionicons
                  color={tc("#A9C7FF")}
                  name="storefront-outline"
                  size={18}
                />
                <Ionicons
                  color={tc("#7F8EAD")}
                  name="chevron-forward"
                  size={16}
                />
              </View>
            </TouchableOpacity>
          </View>

          <View style={styles.threadShell}>
            <LinearGradient
              colors={tc(
                [
                  "rgba(10,15,31,0.96)",
                  "rgba(8,12,24,0.98)",
                  "rgba(4,10,20,1)",
                ],
                "background",
              )}
              pointerEvents="none"
              style={StyleSheet.absoluteFill}
            />
            <View style={styles.threadTopGlow} />

            <ScrollView
              ref={scrollViewRef}
              style={styles.messagesContainer}
              contentContainerStyle={[
                styles.messagesContent,
                !visibleMessages.length && styles.messagesContentEmpty,
              ]}
              keyboardShouldPersistTaps="handled"
              showsVerticalScrollIndicator={false}
            >
              {productPrompt ? (
                <View style={styles.contextCard}>
                  <Text style={styles.contextLabel}>Request</Text>
                  <Text style={styles.contextValue}>
                    {variantPrompt
                      ? `${productPrompt} (${variantPrompt})`
                      : productPrompt}
                  </Text>
                  {pricePrompt ? (
                    <Text style={styles.contextMeta}>Price: {pricePrompt}</Text>
                  ) : null}
                </View>
              ) : null}

              {isLoading ? (
                <View style={styles.stateWrap}>
                  <LoadingCard
                    message="Loading conversation"
                    detail={
                      loadProgress.elapsedMs >= 18000
                        ? "Still loading messages... network is slow."
                        : loadProgress.message || "Fetching messages."
                    }
                  />
                  <SkeletonCard height={72} />
                  <SkeletonCard height={64} />
                </View>
              ) : null}

              {!isLoading && errorMessage ? (
                <View style={styles.stateWrap}>
                  <View style={styles.errorCardWrap}>
                    <ErrorCard
                      title="Messages are paused"
                      detail={errorMessage}
                    />
                  </View>
                </View>
              ) : null}

              {!isLoading &&
              !errorMessage &&
              !session.isPro &&
              !needsProToReply &&
              quotaNotice ? (
                <View style={styles.noticeCard}>
                  <Text style={styles.noticeTitle}>Free limit</Text>
                  <Text style={styles.noticeText}>{quotaNotice}</Text>
                </View>
              ) : null}

              {!isLoading &&
              !errorMessage &&
              !session.isPro &&
              !quotaNotice &&
              freeMessagesRemaining === 2 ? (
                <View style={styles.noticeCard}>
                  <Text style={styles.noticeTitle}>Free limit</Text>
                  <Text style={styles.noticeText}>
                    2 free messages left this month.
                  </Text>
                </View>
              ) : null}

              {!isLoading && !errorMessage && !visibleMessages.length ? (
                <View style={styles.emptyThreadState}>
                  <View style={styles.emptyThreadCard}>
                    <Text style={styles.emptyThreadEyebrow}>Conversation</Text>
                    <Text style={styles.emptyThreadTitle}>Start chat</Text>
                    <Text style={styles.emptyThreadLabel}>
                      Ask about price, stock, or delivery.
                    </Text>
                  </View>
                </View>
              ) : null}

              {visibleMessages.map(
                (message: ChatMessage | DraftBubble, index) => {
                  const messageId = getMessageId(message);
                  const deleteAnimation = messageId
                    ? deleteAnimationsRef.current.get(messageId)
                    : null;
                  const isOwn = String(message.sender_id) === session.id;
                  const previousMessage =
                    index > 0 ? visibleMessages[index - 1] : null;
                  const nextMessage =
                    index < visibleMessages.length - 1
                      ? visibleMessages[index + 1]
                      : null;
                  const startsNewDay =
                    !previousMessage ||
                    !isSameDay(previousMessage.created_at, message.created_at);
                  const isGroupedWithPrevious =
                    previousMessage &&
                    String(previousMessage.sender_id) ===
                      String(message.sender_id) &&
                    isSameDay(previousMessage.created_at, message.created_at);
                  const endsGroup =
                    !nextMessage ||
                    String(nextMessage.sender_id) !==
                      String(message.sender_id) ||
                    !isSameDay(nextMessage.created_at, message.created_at);
                  const hasLaterIncomingMessage = visibleMessages
                    .slice(index + 1)
                    .some(
                      (nextItem) =>
                        String(nextItem.sender_id) !==
                        String(message.sender_id),
                    );
                  const ownStatus =
                    "pending" in message && message.pending
                      ? "sending"
                      : hasLaterIncomingMessage
                        ? "read"
                        : index === visibleMessages.length - 1 && isOwn
                          ? "delivered"
                          : "sent";

                  return (
                    <Animated.View
                      key={message.id}
                      style={
                        deleteAnimation
                          ? {
                              opacity: deleteAnimation,
                              transform: [
                                {
                                  scale: deleteAnimation.interpolate({
                                    inputRange: [0, 1],
                                    outputRange: [0.94, 1],
                                  }),
                                },
                              ],
                            }
                          : undefined
                      }
                    >
                      {startsNewDay ? (
                        <View style={styles.dateSeparatorWrap}>
                          <View style={styles.dateSeparatorLine} />
                          <Text style={styles.dateSeparatorText}>
                            {formatDayLabel(message.created_at)}
                          </Text>
                          <View style={styles.dateSeparatorLine} />
                        </View>
                      ) : null}
                      <TouchableOpacity
                        activeOpacity={0.92}
                        delayLongPress={240}
                        onLongPress={() => handleMessageLongPress(message)}
                        style={
                          isOwn ? styles.messageRowOwn : styles.messageRowOther
                        }
                      >
                        <View
                          style={[
                            styles.messageBubble,
                            isOwn ? styles.ownMessage : styles.otherMessage,
                            isGroupedWithPrevious
                              ? styles.messageBubbleGrouped
                              : null,
                            "pending" in message &&
                              message.pending &&
                              styles.pendingMessage,
                          ]}
                        >
                          <Text
                            style={[
                              styles.messageText,
                              isOwn
                                ? styles.ownMessageText
                                : styles.otherMessageText,
                            ]}
                          >
                            {message.text}
                          </Text>
                          {endsGroup ? (
                            <View style={styles.messageMetaRow}>
                              {!isOwn ? (
                                <Text style={styles.otherMessageTime}>
                                  {formatTime(message.created_at)}
                                </Text>
                              ) : (
                                <>
                                  <Text style={styles.ownMessageTime}>
                                    {formatTime(message.created_at)}
                                  </Text>
                                  <View style={styles.messageStatusWrap}>
                                    {ownStatus === "sending" ? (
                                      <Ionicons
                                        color={tc("rgba(191,219,254,0.8)")}
                                        name="time-outline"
                                        size={12}
                                      />
                                    ) : ownStatus === "read" ? (
                                      <Ionicons
                                        color={tc("#4A88FF")}
                                        name="checkmark-done"
                                        size={13}
                                      />
                                    ) : ownStatus === "delivered" ? (
                                      <Ionicons
                                        color={tc("rgba(191,219,254,0.84)")}
                                        name="checkmark-done"
                                        size={13}
                                      />
                                    ) : (
                                      <Ionicons
                                        color={tc("rgba(191,219,254,0.84)")}
                                        name="checkmark"
                                        size={12}
                                      />
                                    )}
                                  </View>
                                </>
                              )}
                            </View>
                          ) : null}
                        </View>
                      </TouchableOpacity>
                    </Animated.View>
                  );
                },
              )}

              {!isLoading && !errorMessage && hasDraftPreview ? (
                <View style={styles.messageRowOwn}>
                  <View
                    style={[
                      styles.messageBubble,
                      styles.ownMessage,
                      styles.draftPreviewBubble,
                    ]}
                  >
                    <Text style={[styles.messageText, styles.ownMessageText]}>
                      {draft.trim()}
                    </Text>
                    <View style={styles.messageMetaRow}>
                      <Text style={styles.ownMessageTime}>Draft</Text>
                      <Ionicons
                        color={tc("rgba(191,219,254,0.72)")}
                        name="create-outline"
                        size={12}
                      />
                    </View>
                  </View>
                </View>
              ) : null}
            </ScrollView>
          </View>

          <View style={styles.composerDock}>
            {isBlockedByMe || isBlockedByOther ? (
              <View style={styles.replyGate}>
                <Text style={styles.replyGateText}>
                  {isBlockedByMe
                    ? `You blocked ${title}.`
                    : "You can't send messages in this chat."}
                </Text>
                {isBlockedByMe ? (
                  <Button
                    label="Unblock"
                    onPress={() => void updateBlocked(false)}
                    variant="secondary"
                  />
                ) : null}
              </View>
            ) : needsProToReply ? (
              <View style={styles.replyGate}>
                <Text style={styles.replyGateTitle}>
                  {NEARA_PRO_LIMIT_MESSAGE}
                </Text>
                <Text style={styles.replyGateText}>
                  You can still read this chat. More messages come on{" "}
                  {getFreeMessagesResetLabel()}, or get Pro to keep chatting
                  now.
                </Text>
                <Button
                  label={`Get Pro · ${NEARA_PRO_PRICE_LABEL}`}
                  onPress={() => router.push("/upgrade")}
                />
              </View>
            ) : (
              <ChatInputBar
                isSending={isSending}
                onChangeText={setDraft}
                onSend={handleSend}
                placeholder={`Message ${title}...`}
                value={draft}
              />
            )}
            {isSending && sendProgress.message ? (
              <Text style={styles.sendProgressText}>
                {sendProgress.message}
              </Text>
            ) : null}
          </View>
        </View>
      </KeyboardAvoidingView>
      <ChatOptionsSheet
        canReport={Boolean(conversation)}
        isBlocked={isBlockedByMe}
        onClear={handleClearChatForMe}
        onClose={() => setIsMenuOpen(false)}
        onReport={handleReport}
        onToggleBlock={handleToggleBlock}
        otherName={title}
        visible={isMenuOpen}
      />
    </SafeAreaView>
  );
}

const styles = createThemedStyles({
  container: {
    flex: 1,
    backgroundColor: "transparent",
  },
  keyboardAvoidingView: {
    flex: 1,
  },
  page: {
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 6,
    paddingBottom: 12,
  },
  headerWrap: {
    gap: 12,
    marginBottom: 12,
  },
  headerTopRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  headerClearButton: {
    alignItems: "center",
    backgroundColor: "rgba(17,26,45,0.78)",
    borderColor: "rgba(255,255,255,0.1)",
    borderRadius: 999,
    borderWidth: 1,
    flexDirection: "row",
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  replyGate: {
    backgroundColor: theme.colors.surfaceCard,
    borderColor: theme.colors.borderStrong,
    borderRadius: 24,
    borderWidth: 1,
    gap: 10,
    marginTop: 12,
    padding: 16,
  },
  replyGateTitle: {
    color: theme.colors.text,
    fontSize: 16,
    fontWeight: "800",
  },
  replyGateText: {
    color: theme.colors.mutedText,
    fontSize: 14,
    lineHeight: 20,
  },
  headerClearButtonText: {
    color: theme.colors.text,
    fontSize: 12,
    fontWeight: "700",
  },
  headerCard: {
    overflow: "hidden",
    flexDirection: "row",
    alignItems: "center",
    gap: 14,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.10)",
    backgroundColor: "rgba(12,18,34,0.9)",
    paddingHorizontal: 16,
    paddingVertical: 16,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 16 },
    shadowOpacity: 0.24,
    shadowRadius: 24,
    elevation: 10,
  },
  headerAvatar: {
    alignItems: "center",
    backgroundColor: "rgba(74,136,255,0.16)",
    borderColor: "rgba(140,190,255,0.24)",
    borderRadius: 24,
    borderWidth: 1,
    height: 48,
    justifyContent: "center",
    width: 48,
  },
  headerAvatarText: {
    color: theme.colors.text,
    fontSize: 18,
    fontWeight: "800",
  },
  headerContent: {
    flex: 1,
    minWidth: 0,
  },
  headerEyebrow: {
    color: "#A9C7FF",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
    textTransform: "uppercase",
    marginBottom: 4,
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: "800",
    color: theme.colors.text,
  },
  headerSubtitle: {
    fontSize: 13,
    color: theme.colors.subduedText,
    fontWeight: "700",
    marginTop: 4,
  },
  headerChevronWrap: {
    alignItems: "center",
    gap: 8,
  },
  threadShell: {
    flex: 1,
    overflow: "hidden",
    borderRadius: 30,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(7,12,24,0.88)",
  },
  threadTopGlow: {
    position: "absolute",
    top: -90,
    right: -40,
    width: 220,
    height: 220,
    borderRadius: 999,
    backgroundColor: "rgba(74,136,255,0.12)",
  },
  messagesContainer: {
    flex: 1,
    paddingHorizontal: 14,
    backgroundColor: "transparent",
  },
  messagesContent: {
    flexGrow: 1,
    paddingTop: 18,
    paddingBottom: 24,
  },
  messagesContentEmpty: {
    justifyContent: "center",
  },
  stateWrap: {
    gap: 12,
    paddingVertical: 16,
  },
  errorCardWrap: {
    borderRadius: 22,
    overflow: "hidden",
  },
  emptyThreadState: {
    flex: 1,
    justifyContent: "center",
    paddingVertical: 24,
  },
  emptyThreadCard: {
    alignSelf: "stretch",
    borderRadius: 24,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.08)",
    backgroundColor: "rgba(13,20,36,0.88)",
    paddingHorizontal: 18,
    paddingVertical: 20,
    gap: 8,
  },
  emptyThreadEyebrow: {
    color: "#A9C7FF",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.1,
    textTransform: "uppercase",
  },
  emptyThreadTitle: {
    color: theme.colors.text,
    fontSize: 20,
    fontWeight: "800",
  },
  emptyThreadLabel: {
    color: theme.colors.mutedText,
    fontSize: 14,
    lineHeight: 21,
  },
  noticeCard: {
    backgroundColor: "rgba(74,136,255,0.09)",
    borderColor: "rgba(120,163,255,0.20)",
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 16,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  noticeTitle: {
    color: theme.colors.text,
    fontSize: 12,
    fontWeight: "700",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  noticeText: {
    color: theme.colors.subduedText,
    fontSize: 14,
    lineHeight: 20,
    marginTop: 6,
  },
  contextCard: {
    alignSelf: "stretch",
    backgroundColor: "rgba(17,26,45,0.9)",
    borderColor: "rgba(255,255,255,0.08)",
    borderRadius: 20,
    borderWidth: 1,
    marginBottom: 18,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  contextLabel: {
    color: "#A9C7FF",
    fontSize: 11,
    fontWeight: "800",
    letterSpacing: 1.2,
    textTransform: "uppercase",
  },
  contextValue: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "700",
    lineHeight: 20,
    marginTop: 4,
  },
  contextMeta: {
    color: theme.colors.mutedText,
    fontSize: 12,
    marginTop: 4,
  },
  dateSeparatorWrap: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    marginBottom: 14,
    marginTop: 10,
  },
  dateSeparatorLine: {
    backgroundColor: "rgba(148,163,184,0.14)",
    flex: 1,
    height: 1,
  },
  dateSeparatorText: {
    color: theme.colors.mutedText,
    fontSize: 12,
    fontWeight: "700",
  },
  messageRowOwn: {
    alignItems: "flex-end",
  },
  messageRowOther: {
    alignItems: "flex-start",
  },
  messageBubble: {
    maxWidth: width * 0.72,
    paddingHorizontal: 14,
    paddingVertical: 10,
    borderRadius: 22,
    marginBottom: 10,
    shadowColor: theme.colors.shadow,
    shadowOffset: {
      width: 0,
      height: 4,
    },
    shadowOpacity: 0.15,
    shadowRadius: 8,
    elevation: 4,
  },
  ownMessage: {
    backgroundColor: "rgba(74,136,255,0.24)",
    borderWidth: 1,
    borderColor: "rgba(96, 165, 250, 0.3)",
    borderBottomRightRadius: 8,
  },
  otherMessage: {
    backgroundColor: theme.colors.surfaceOverlay,
    borderWidth: 1,
    borderColor: "rgba(255,255,255,0.1)",
    borderBottomLeftRadius: 8,
  },
  messageBubbleGrouped: {
    marginBottom: 4,
  },
  pendingMessage: {
    opacity: 0.8,
  },
  draftPreviewBubble: {
    marginTop: 4,
    marginBottom: 6,
  },
  messageText: {
    fontSize: 15,
    lineHeight: 20,
    marginBottom: 4,
  },
  ownMessageText: {
    color: theme.colors.text,
  },
  otherMessageText: {
    color: theme.colors.text,
  },
  messageMetaRow: {
    alignItems: "center",
    alignSelf: "flex-end",
    flexDirection: "row",
    gap: 4,
    marginTop: 2,
  },
  ownMessageTime: {
    color: "rgba(74,136,255,0.7)",
    fontSize: 11,
    fontWeight: "500",
  },
  otherMessageTime: {
    color: theme.colors.mutedText,
    fontSize: 11,
    fontWeight: "500",
  },
  messageStatusWrap: {
    alignItems: "center",
    flexDirection: "row",
    justifyContent: "center",
    minWidth: 14,
  },
  composerDock: {
    borderTopWidth: 1,
    borderTopColor: "rgba(255,255,255,0.06)",
    backgroundColor: "rgba(8, 12, 24, 0.92)",
  },
  sendProgressText: {
    color: theme.colors.mutedText,
    fontSize: 12,
    marginTop: -4,
    paddingBottom: 8,
    textAlign: "center",
  },
});
