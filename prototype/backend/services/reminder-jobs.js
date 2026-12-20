const pool = require("../config/db");
const { notifications } = require("../config/env");
const {
  PUSH_EVENT_TYPES,
  sendPushEventToUser,
  sendPushToUsers,
} = require("./notifications");

async function findUsersNeedingProductUpdateReminder(client, limit) {
  const { rows } = await client.query(
    `
      SELECT
        users.id AS user_id,
        users.name,
        stores.id AS store_id,
        stores.store_name,
        MAX(COALESCE(products.updated_at, products.created_at)) AS last_product_activity_at,
        (
          SELECT MAX(notification_deliveries.sent_at)
          FROM notification_deliveries
          WHERE notification_deliveries.user_id = users.id
            AND notification_deliveries.event_type = $1
            AND notification_deliveries.status = 'sent'
        ) AS last_reminder_sent_at
      FROM users
      JOIN stores
        ON stores.owner_id = users.id
      LEFT JOIN products
        ON products.store_id = stores.id
      WHERE EXISTS (
        SELECT 1
        FROM push_tokens
        WHERE push_tokens.user_id = users.id
          AND push_tokens.status = 'active'
      )
      GROUP BY users.id, users.name, stores.id, stores.store_name
      HAVING (
        MAX(COALESCE(products.updated_at, products.created_at)) IS NULL
        OR MAX(COALESCE(products.updated_at, products.created_at))
          < NOW() - make_interval(days => $2::INT)
      )
      AND (
        (
          SELECT MAX(notification_deliveries.sent_at)
          FROM notification_deliveries
          WHERE notification_deliveries.user_id = users.id
            AND notification_deliveries.event_type = $1
            AND notification_deliveries.status = 'sent'
        ) IS NULL
        OR (
          SELECT MAX(notification_deliveries.sent_at)
          FROM notification_deliveries
          WHERE notification_deliveries.user_id = users.id
            AND notification_deliveries.event_type = $1
            AND notification_deliveries.status = 'sent'
        ) < NOW() - make_interval(hours => $3::INT)
      )
      ORDER BY COALESCE(MAX(COALESCE(products.updated_at, products.created_at)), users.created_at) ASC
      LIMIT $4
    `,
    [
      PUSH_EVENT_TYPES.UPDATE_PRODUCTS_REMINDER,
      notifications.productReminderStaleDays,
      notifications.productReminderCooldownHours,
      limit,
    ],
  );

  return rows;
}

async function sendProductUpdateReminders(options = {}) {
  const limit = Number.isFinite(Number(options.limit))
    ? Number(options.limit)
    : notifications.reminderBatchSize;
  const client = await pool.connect();

  try {
    const candidates = await findUsersNeedingProductUpdateReminder(client, limit);
    const results = [];

    for (const candidate of candidates) {
      const delivery = await sendPushEventToUser(client, {
        body: "Remember to update your products.",
        data: {
          path: "/store/products/add",
          reminder_type: PUSH_EVENT_TYPES.UPDATE_PRODUCTS_REMINDER,
          store_id: Number(candidate.store_id),
        },
        eventType: PUSH_EVENT_TYPES.UPDATE_PRODUCTS_REMINDER,
        title: "Neara",
        userId: Number(candidate.user_id),
      });

      results.push({
        deliveredCount: delivery.deliveredCount,
        lastProductActivityAt: candidate.last_product_activity_at,
        lastReminderSentAt: candidate.last_reminder_sent_at,
        storeId: Number(candidate.store_id),
        storeName: candidate.store_name,
        userId: Number(candidate.user_id),
      });
    }

    return {
      candidatesEvaluated: candidates.length,
      results,
    };
  } finally {
    client.release();
  }
}

/**
 * "Your Pro / store plan ends soon" reminders, sent once per billing period:
 * a reminder counts as already sent if one went out after the period's
 * reminder window opened.
 */
async function sendExpiryReminders() {
  const days = notifications.expiryReminderDays;
  const client = await pool.connect();

  try {
    const pro = await client.query(
      `
        SELECT u.id
        FROM users u
        WHERE u.premium_status = TRUE
          AND u.premium_expires_at > NOW()
          AND u.premium_expires_at <= NOW() + make_interval(days => $1::INT)
          AND NOT EXISTS (
            SELECT 1 FROM notification_deliveries d
            WHERE d.user_id = u.id
              AND d.event_type = $2
              AND d.status = 'sent'
              AND d.sent_at > u.premium_expires_at - make_interval(days => $1::INT + 1)
          )
      `,
      [days, PUSH_EVENT_TYPES.PRO_EXPIRING],
    );
    const proResult = await sendPushToUsers(client, {
      body: "Your Neara Pro ends in a few days. Renew to keep chatting with stores.",
      data: { path: "/account/upgrade" },
      eventType: PUSH_EVENT_TYPES.PRO_EXPIRING,
      title: "Neara Pro is ending soon",
      userIds: pro.rows.map((row) => row.id),
    });

    const stores = await client.query(
      `
        SELECT s.owner_id
        FROM stores s
        WHERE s.subscription_status = 'active'
          AND s.subscription_expires_at > NOW()
          AND s.subscription_expires_at <= NOW() + make_interval(days => $1::INT)
          AND NOT EXISTS (
            SELECT 1 FROM notification_deliveries d
            WHERE d.user_id = s.owner_id
              AND d.event_type = $2
              AND d.status = 'sent'
              AND d.sent_at > s.subscription_expires_at - make_interval(days => $1::INT + 1)
          )
      `,
      [days, PUSH_EVENT_TYPES.STORE_PLAN_EXPIRING],
    );
    const storeResult = await sendPushToUsers(client, {
      body: "Your store plan ends in a few days. Renew so customers can still find you on the map.",
      data: { path: "/business/store-payment" },
      eventType: PUSH_EVENT_TYPES.STORE_PLAN_EXPIRING,
      title: "Your store plan is ending soon",
      userIds: stores.rows.map((row) => row.owner_id),
    });

    return {
      pro: { candidates: pro.rowCount, ...proResult },
      store: { candidates: stores.rowCount, ...storeResult },
    };
  } finally {
    client.release();
  }
}

module.exports = {
  sendExpiryReminders,
  sendProductUpdateReminders,
};
