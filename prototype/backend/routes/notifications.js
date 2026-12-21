const crypto = require("crypto");
const express = require("express");
const authMiddleware = require("../middleware/authMiddleware");
const adminOnlyMiddleware = require("../middleware/adminOnlyMiddleware");
const pool = require("../config/db");
const {
  logRouteFailure,
  logRouteHit,
  logRouteSuccess,
  sendError,
  sendSuccess,
} = require("../utils/apiResponse");
const { notifications: notificationConfig } = require("../config/env");
const {
  PUSH_EVENT_TYPES,
  registerPushTokenForUser,
  sendPushToUsers,
  sendTestPushNotification,
} = require("../services/notifications");
const {
  sendExpiryReminders,
  sendProductUpdateReminders,
} = require("../services/reminder-jobs");

const router = express.Router();

router.post("/register-token", authMiddleware, async (req, res) => {
  const userId = Number(req.user?.id);
  const routeLabel = "notifications/register-token";
  let client;

  try {
    logRouteHit(req, routeLabel, {
      userId,
    });

    if (!Number.isInteger(userId) || userId <= 0) {
      return sendError(res, 401, "Not authenticated", {
        message: "Not authenticated",
      });
    }

    client = await pool.connect();
    const pushToken = await registerPushTokenForUser(client, {
      deviceId: req.body?.device_id,
      platform: req.body?.platform,
      token: req.body?.token,
      userId,
    });

    logRouteSuccess(req, routeLabel, 200, {
      platform: pushToken?.platform,
      pushTokenId: pushToken?.id,
      userId,
    });

    return sendSuccess(
      res,
      200,
      {
        message: "Push token registered successfully.",
        push_token: pushToken,
      },
      {
        message: "Push token registered successfully.",
      },
    );
  } catch (error) {
    logRouteFailure(req, routeLabel, 400, error, {
      userId,
    });
    return sendError(res, 400, error?.message || "Could not register push token.", {
      message: error?.message || "Could not register push token.",
    });
  } finally {
    client?.release();
  }
});

// Logging out: stop sending this account's notifications to this phone.
router.post("/unregister-token", authMiddleware, async (req, res) => {
  try {
    await pool.query(
      `DELETE FROM push_tokens WHERE user_id = $1 AND token = $2`,
      [Number(req.user.id), String(req.body?.token || "").trim()],
    );
    return sendSuccess(res, 200, {});
  } catch (error) {
    logRouteFailure(req, "notifications/unregister-token", 500, error);
    return sendError(res, 500, "Could not turn off notifications.");
  }
});

router.post("/test", authMiddleware, async (req, res) => {
  const userId = Number(req.user?.id);
  const routeLabel = "notifications/test";
  let client;

  try {
    logRouteHit(req, routeLabel, {
      userId,
    });

    if (!Number.isInteger(userId) || userId <= 0) {
      return sendError(res, 401, "Not authenticated", {
        message: "Not authenticated",
      });
    }

    client = await pool.connect();
    const delivery = await sendTestPushNotification(client, userId);

    logRouteSuccess(req, routeLabel, 200, {
      attemptedCount: delivery.attemptedCount,
      deliveredCount: delivery.deliveredCount,
      invalidatedCount: delivery.invalidatedCount,
      userId,
    });

    return sendSuccess(
      res,
      200,
      {
        attempted_count: delivery.attemptedCount,
        delivered_count: delivery.deliveredCount,
        invalidated_count: delivery.invalidatedCount,
        message:
          delivery.attemptedCount > 0
            ? "Test push notification sent."
            : "No active push tokens found for this user.",
      },
      {
        message:
          delivery.attemptedCount > 0
            ? "Test push notification sent."
            : "No active push tokens found for this user.",
      },
    );
  } catch (error) {
    logRouteFailure(req, routeLabel, 500, error, {
      userId,
    });
    return sendError(res, 500, "Could not send test push notification.", {
      message: "Could not send test push notification.",
    });
  } finally {
    client?.release();
  }
});

router.post(
  "/reminders/product-updates/run",
  authMiddleware,
  adminOnlyMiddleware,
  async (req, res) => {
    const routeLabel = "notifications/reminders/product-updates/run";

    try {
      logRouteHit(req, routeLabel, {
        adminUserId: req.adminUser?.id,
      });

      const result = await sendProductUpdateReminders({
        limit: req.body?.limit,
      });

      logRouteSuccess(req, routeLabel, 200, {
        adminUserId: req.adminUser?.id,
        candidatesEvaluated: result.candidatesEvaluated,
      });

      return sendSuccess(
        res,
        200,
        {
          candidates_evaluated: result.candidatesEvaluated,
          results: result.results,
        },
        {
          message: "Product update reminder job completed.",
        },
      );
    } catch (error) {
      logRouteFailure(req, routeLabel, 500, error, {
        adminUserId: req.adminUser?.id,
      });
      return sendError(res, 500, "Could not run product reminder job.", {
        message: "Could not run product reminder job.",
      });
    }
  },
);

// --- Admin: send your own notification ------------------------------------

const ADMIN_AUDIENCES = Object.freeze({
  all: "TRUE",
  customers: "NOT EXISTS (SELECT 1 FROM stores s WHERE s.owner_id = u.id)",
  pro: "u.premium_status = TRUE AND (u.premium_expires_at IS NULL OR u.premium_expires_at > NOW())",
  store_owners: "EXISTS (SELECT 1 FROM stores s WHERE s.owner_id = u.id)",
});
const MAX_TITLE_LENGTH = 65;
const MAX_BODY_LENGTH = 180;

async function findAudienceUserIds(client, audience, email) {
  if (audience === "email") {
    const { rows } = await client.query(
      `SELECT id FROM users WHERE LOWER(email) = LOWER($1) LIMIT 1`,
      [String(email || "").trim()],
    );
    return rows.map((row) => Number(row.id));
  }

  const condition = ADMIN_AUDIENCES[audience];

  if (!condition) {
    return null;
  }

  // condition is one of the fixed strings above, never user input.
  const { rows } = await client.query(
    `SELECT u.id FROM users u WHERE ${condition}`,
  );
  return rows.map((row) => Number(row.id));
}

async function countReachable(client, userIds) {
  if (userIds.length === 0) {
    return 0;
  }

  const { rows } = await client.query(
    `SELECT COUNT(DISTINCT user_id)::INT AS n
     FROM push_tokens
     WHERE user_id = ANY($1::INT[]) AND status = 'active'`,
    [userIds],
  );
  return rows[0]?.n ?? 0;
}

router.get(
  "/admin/audiences",
  authMiddleware,
  adminOnlyMiddleware,
  async (req, res) => {
    const client = await pool.connect();

    try {
      const audiences = {};

      for (const key of Object.keys(ADMIN_AUDIENCES)) {
        const ids = await findAudienceUserIds(client, key);
        audiences[key] = {
          reachable: await countReachable(client, ids),
          users: ids.length,
        };
      }

      return sendSuccess(res, 200, { audiences });
    } catch (error) {
      logRouteFailure(req, "notifications/admin/audiences", 500, error);
      return sendError(res, 500, "Could not count recipients.", {
        message: "Could not count recipients.",
      });
    } finally {
      client.release();
    }
  },
);

router.post(
  "/admin/send",
  authMiddleware,
  adminOnlyMiddleware,
  async (req, res) => {
    const routeLabel = "notifications/admin/send";
    const audience = String(req.body?.audience || "").trim();
    const title = String(req.body?.title || "").trim();
    const body = String(req.body?.body || "").trim();
    const path = String(req.body?.path || "").trim();

    if (!title || !body) {
      return sendError(res, 400, "Add a title and a message.", {
        message: "Add a title and a message.",
      });
    }

    if (title.length > MAX_TITLE_LENGTH || body.length > MAX_BODY_LENGTH) {
      return sendError(
        res,
        400,
        `Keep the title under ${MAX_TITLE_LENGTH} characters and the message under ${MAX_BODY_LENGTH}.`,
        {
          message: `Keep the title under ${MAX_TITLE_LENGTH} characters and the message under ${MAX_BODY_LENGTH}.`,
        },
      );
    }

    if (path && (!path.startsWith("/") || path.startsWith("//"))) {
      return sendError(res, 400, "Invalid screen to open.", {
        message: "Invalid screen to open.",
      });
    }

    const client = await pool.connect();

    try {
      const userIds = await findAudienceUserIds(
        client,
        audience,
        req.body?.email,
      );

      if (userIds === null) {
        return sendError(res, 400, "Choose who to send it to.", {
          message: "Choose who to send it to.",
        });
      }

      if (audience === "email" && userIds.length === 0) {
        return sendError(res, 404, "No account uses that email.", {
          message: "No account uses that email.",
        });
      }

      logRouteHit(req, routeLabel, {
        adminUserId: req.adminUser?.id,
        audience,
        candidateCount: userIds.length,
      });

      const result = await sendPushToUsers(client, {
        body,
        data: path ? { path } : {},
        eventType: PUSH_EVENT_TYPES.ANNOUNCEMENT,
        title,
        userIds,
      });

      logRouteSuccess(req, routeLabel, 200, result);

      return sendSuccess(
        res,
        200,
        { result },
        {
          message:
            result.recipientCount === 0
              ? "Nobody in that group has notifications turned on yet."
              : `Sent to ${result.deliveredCount} device${result.deliveredCount === 1 ? "" : "s"} (${result.recipientCount} ${result.recipientCount === 1 ? "person" : "people"}).`,
        },
      );
    } catch (error) {
      logRouteFailure(req, routeLabel, 500, error);
      return sendError(res, 500, "Could not send the notification.", {
        message: "Could not send the notification.",
      });
    } finally {
      client.release();
    }
  },
);

// --- Scheduler: timed reminders ---------------------------------------------
// Called by an outside scheduler (every hour is plenty) with the header
// "x-cron-secret: <CRON_SECRET>". Each reminder type de-duplicates itself, so
// calling it more often never sends doubles.

function hasValidCronSecret(req) {
  const expected = String(notificationConfig.cronSecret || "");
  const provided = String(req.get("x-cron-secret") || "");

  if (!expected || provided.length !== expected.length) {
    return false;
  }

  return crypto.timingSafeEqual(Buffer.from(provided), Buffer.from(expected));
}

router.post("/cron/run", async (req, res) => {
  if (!notificationConfig.cronSecret) {
    return sendError(res, 503, "Scheduled reminders are not configured.", {
      message: "Scheduled reminders are not configured.",
    });
  }

  if (!hasValidCronSecret(req)) {
    return sendError(res, 401, "Not authenticated", {
      message: "Not authenticated",
    });
  }

  try {
    const expiry = await sendExpiryReminders();
    const products = await sendProductUpdateReminders();

    return sendSuccess(res, 200, {
      expiry,
      product_updates: { candidates: products.candidatesEvaluated },
    });
  } catch (error) {
    logRouteFailure(req, "notifications/cron/run", 500, error);
    return sendError(res, 500, "Reminder run failed.", {
      message: "Reminder run failed.",
    });
  }
});

module.exports = router;
