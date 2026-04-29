/**
 * Backend-controlled subscription expiry utilities.
 *
 * All expiry decisions are made here against the database — no client-side
 * timestamps are trusted.  Call these helpers on every auth/session fetch so
 * the user always receives an up-to-date subscription state.
 */

/**
 * Checks whether the authenticated user's Pro subscription has lapsed.
 * If it has, atomically clears premium_status and removes the 'pro' role in
 * the same UPDATE so no stale Pro access can slip through.
 *
 * @param {import('pg').PoolClient} client - Connected DB client (caller owns lifecycle)
 * @param {number} userId
 * @returns {{ wasExpired: boolean }}
 */
async function checkAndExpireProSubscription(client, userId) {
  const result = await client.query(
    `
      UPDATE users
      SET premium_status     = FALSE,
          premium_expires_at = NULL,
          roles              = array_remove(roles, 'pro')
      WHERE id                  = $1
        AND premium_status      = TRUE
        AND premium_expires_at  IS NOT NULL
        AND premium_expires_at  < NOW()
      RETURNING id
    `,
    [userId],
  );

  return { wasExpired: result.rows.length > 0 };
}

/**
 * Checks whether a store's subscription has lapsed.
 * If it has, atomically marks subscription_status = 'expired' so the store
 * stops appearing in public listings, search, and map results.
 *
 * @param {import('pg').PoolClient} client - Connected DB client (caller owns lifecycle)
 * @param {number} storeId
 * @returns {{ wasExpired: boolean }}
 */
async function checkAndExpireStoreSubscription(client, storeId) {
  const result = await client.query(
    `
      UPDATE stores
      SET subscription_status = 'expired'
      WHERE id                    = $1
        AND subscription_status   = 'active'
        AND subscription_expires_at IS NOT NULL
        AND subscription_expires_at < NOW()
      RETURNING id
    `,
    [storeId],
  );

  return { wasExpired: result.rows.length > 0 };
}

module.exports = {
  checkAndExpireProSubscription,
  checkAndExpireStoreSubscription,
};
