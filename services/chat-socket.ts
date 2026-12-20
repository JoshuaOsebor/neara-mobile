import { getMobileApiBaseCandidates } from "@/services/api";
import { io, type Socket } from "socket.io-client";

export type ChatRealtimeMessage = {
  conversation_id: number;
  created_at: string;
  id: number | null;
  message?: string;
  receiver_id: number | null;
  sender_id: number;
  store_id: number | null;
  text: string;
};

type ChatMessageHandler = (message: ChatRealtimeMessage) => void;

let socket: Socket | null = null;
let activeToken: string | null = null;
const messageHandlers = new Set<ChatMessageHandler>();
const desiredConversationRooms = new Set<number>();

function toInteger(value: unknown) {
  const parsed = Number.parseInt(String(value ?? ""), 10);
  return Number.isInteger(parsed) ? parsed : null;
}

function normalizeIncomingMessage(
  payload: unknown,
): ChatRealtimeMessage | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const data = payload as Record<string, unknown>;
  const conversationId = toInteger(data.conversation_id);
  const senderId = toInteger(data.sender_id);

  if (!conversationId || !senderId) {
    return null;
  }

  const text = String(data.text ?? data.message ?? "").trim();

  if (!text) {
    return null;
  }

  return {
    conversation_id: conversationId,
    created_at: String(data.created_at || new Date().toISOString()),
    id: toInteger(data.id),
    message: String(data.message ?? text),
    receiver_id: toInteger(data.receiver_id),
    sender_id: senderId,
    store_id: toInteger(data.store_id),
    text,
  };
}

function getSocketBaseUrl() {
  const baseUrl = getMobileApiBaseCandidates()[0] || "";
  return String(baseUrl).replace(/\/+$/, "");
}

function joinDesiredConversationRooms() {
  if (!socket || !socket.connected) {
    return;
  }

  desiredConversationRooms.forEach((conversationId) => {
    socket?.emit("chat:join", {
      conversation_id: conversationId,
    });
  });
}

function bindSocketListeners() {
  if (!socket) {
    return;
  }

  socket.on("connect", () => {
    joinDesiredConversationRooms();
  });

  socket.on("message:new", (payload: unknown) => {
    const normalized = normalizeIncomingMessage(payload);

    if (!normalized) {
      return;
    }

    messageHandlers.forEach((handler) => {
      handler(normalized);
    });
  });
}

function createSocket(token: string) {
  const baseUrl = getSocketBaseUrl();

  if (!baseUrl) {
    return null;
  }

  return io(baseUrl, {
    auth: {
      token,
    },
    autoConnect: true,
    path: "/socket.io",
    reconnection: true,
    transports: ["websocket", "polling"],
  });
}

export function connectChatSocket(token: string) {
  const trimmedToken = String(token || "").trim();

  if (!trimmedToken) {
    return;
  }

  if (socket && activeToken === trimmedToken) {
    if (!socket.connected) {
      socket.connect();
    }
    return;
  }

  disconnectChatSocket();

  const nextSocket = createSocket(trimmedToken);

  if (!nextSocket) {
    return;
  }

  socket = nextSocket;
  activeToken = trimmedToken;
  bindSocketListeners();
}

export function disconnectChatSocket() {
  if (!socket) {
    activeToken = null;
    desiredConversationRooms.clear();
    return;
  }

  socket.removeAllListeners();
  socket.disconnect();
  socket = null;
  activeToken = null;
  desiredConversationRooms.clear();
}

export function joinChatConversationRoom(conversationId: number | string) {
  const normalizedId = toInteger(conversationId);

  if (!normalizedId) {
    return;
  }

  desiredConversationRooms.add(normalizedId);

  if (!socket || !socket.connected) {
    return;
  }

  socket.emit("chat:join", {
    conversation_id: normalizedId,
  });
}

export function leaveChatConversationRoom(conversationId: number | string) {
  const normalizedId = toInteger(conversationId);

  if (!normalizedId) {
    return;
  }

  desiredConversationRooms.delete(normalizedId);

  if (!socket) {
    return;
  }

  socket.emit("chat:leave", {
    conversation_id: normalizedId,
  });
}

let socketUsers = 0;

/**
 * Shared connection: each screen that needs live chat calls this and runs the
 * returned release function when done. The socket closes only after the last
 * screen lets go, so opening a chat doesn't cut off the chat list behind it.
 */
export function retainChatSocket(token: string) {
  socketUsers += 1;
  connectChatSocket(token);
  let released = false;

  return () => {
    if (released) {
      return;
    }

    released = true;
    socketUsers = Math.max(0, socketUsers - 1);

    if (socketUsers === 0) {
      disconnectChatSocket();
    }
  };
}

export function subscribeChatRealtimeMessages(handler: ChatMessageHandler) {
  messageHandlers.add(handler);

  return () => {
    messageHandlers.delete(handler);
  };
}
