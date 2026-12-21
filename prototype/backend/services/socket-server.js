const { Server } = require("socket.io");

const pool = require("../config/db");
const { verifyUserToken } = require("../config/jwt");
const { isTokenSessionValid } = require("../middleware/authMiddleware");

let io = null;

function toInteger(value) {
  const parsed = Number.parseInt(String(value || ""), 10);
  return Number.isInteger(parsed) ? parsed : null;
}

async function getOwnedStoreIds(userId) {
  const result = await pool.query(`SELECT id FROM stores WHERE owner_id = $1`, [
    userId,
  ]);

  return result.rows
    .map((row) => toInteger(row.id))
    .filter((id) => Number.isInteger(id));
}

async function resolveConversationMembership(conversationId, userId) {
  const result = await pool.query(
    `SELECT c.id, c.store_id, s.owner_id
     FROM conversations c
     JOIN stores s ON s.id = c.store_id
     WHERE c.id = $1
       AND (c.user_id = $2 OR s.owner_id = $2)
     LIMIT 1`,
    [conversationId, userId],
  );

  return result.rows[0] || null;
}

function getTokenFromHandshake(socket) {
  const authHeader = String(
    socket.handshake.headers?.authorization || "",
  ).trim();

  if (authHeader.toLowerCase().startsWith("bearer ")) {
    return authHeader.slice(7).trim();
  }

  return String(socket.handshake.auth?.token || "").trim();
}

function initSocketServer(httpServer, options = {}) {
  if (io) {
    return io;
  }

  io = new Server(httpServer, {
    cors: {
      credentials: true,
      methods: ["GET", "POST"],
      origin: options.allowedOrigins || true,
    },
    path: "/socket.io",
  });

  io.use(async (socket, next) => {
    try {
      const token = getTokenFromHandshake(socket);

      if (!token) {
        next(new Error("Not authenticated"));
        return;
      }

      const decoded = verifyUserToken(token);
      const userId = toInteger(decoded?.id);

      if (!userId) {
        next(new Error("Not authenticated"));
        return;
      }

      if (!(await isTokenSessionValid(decoded))) {
        next(new Error("Not authenticated"));
        return;
      }

      socket.user = {
        id: userId,
      };
      next();
    } catch {
      next(new Error("Not authenticated"));
    }
  });

  io.on("connection", async (socket) => {
    const userId = socket.user?.id;

    if (!userId) {
      socket.disconnect(true);
      return;
    }

    socket.join(`user:${userId}`);

    try {
      const ownedStoreIds = await getOwnedStoreIds(userId);
      ownedStoreIds.forEach((storeId) => {
        socket.join(`store:${storeId}`);
      });
    } catch {
      // Non-blocking: connection should survive even if store room preload fails.
    }

    socket.on("chat:join", async (payload = {}, callback) => {
      const conversationId = toInteger(payload.conversation_id);

      if (!conversationId) {
        if (typeof callback === "function") {
          callback({ ok: false, reason: "invalid_conversation" });
        }
        return;
      }

      try {
        const membership = await resolveConversationMembership(
          conversationId,
          userId,
        );

        if (!membership) {
          if (typeof callback === "function") {
            callback({ ok: false, reason: "forbidden" });
          }
          return;
        }

        socket.join(`conversation:${conversationId}`);

        const storeId = toInteger(membership.store_id);

        // The store room carries every conversation of that store, so only the
        // store's owner may be in it (customers only get their own conversation).
        if (storeId && toInteger(membership.owner_id) === userId) {
          socket.join(`store:${storeId}`);
        }

        if (typeof callback === "function") {
          callback({
            ok: true,
            conversation_id: conversationId,
            store_id: storeId,
            user_id: userId,
          });
        }
      } catch {
        if (typeof callback === "function") {
          callback({ ok: false, reason: "server_error" });
        }
      }
    });

    socket.on("chat:leave", (payload = {}) => {
      const conversationId = toInteger(payload.conversation_id);

      if (!conversationId) {
        return;
      }

      socket.leave(`conversation:${conversationId}`);
    });
  });

  return io;
}

function getSocketServer() {
  return io;
}

function emitChatMessageEvent({
  conversationId,
  createdAt,
  message,
  messageId,
  receiverId,
  senderId,
  storeId,
}) {
  if (!io) {
    return;
  }

  const normalizedConversationId = toInteger(conversationId);
  const normalizedSenderId = toInteger(senderId);
  const normalizedReceiverId = toInteger(receiverId);
  const normalizedStoreId = toInteger(storeId);

  if (!normalizedConversationId || !normalizedSenderId) {
    return;
  }

  const payload = {
    conversation_id: normalizedConversationId,
    created_at: String(createdAt || new Date().toISOString()),
    id: toInteger(messageId),
    message: String(message || ""),
    receiver_id: normalizedReceiverId,
    sender_id: normalizedSenderId,
    store_id: normalizedStoreId,
    text: String(message || ""),
  };

  io.to(`conversation:${normalizedConversationId}`).emit(
    "message:new",
    payload,
  );
  io.to(`user:${normalizedSenderId}`).emit("message:new", payload);

  if (normalizedReceiverId) {
    io.to(`user:${normalizedReceiverId}`).emit("message:new", payload);
  }

  if (normalizedStoreId) {
    io.to(`store:${normalizedStoreId}`).emit("message:new", payload);
  }
}

/** Closes every live chat connection of an account (reset or deleted). */
function disconnectUserSockets(userId) {
  const id = toInteger(userId);

  if (io && id) {
    io.in(`user:${id}`).disconnectSockets(true);
  }
}

module.exports = {
  disconnectUserSockets,
  emitChatMessageEvent,
  getSocketServer,
  initSocketServer,
};
