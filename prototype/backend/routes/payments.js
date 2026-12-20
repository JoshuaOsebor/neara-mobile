const express = require("express");
const crypto = require("crypto");

const pool = require("../config/db");
const { payment } = require("../config/env");
const authMiddleware = require("../middleware/authMiddleware");
const {
  initializeSubscriptionCheckout,
  verifySubscriptionPayment,
} = require("../services/payment-provider");
const {
  PUSH_EVENT_TYPES,
  sendPushEventToUser,
} = require("../services/notifications");
const { invalidatePublicReadCaches } = require("../utils/publicRouteCaches");
const { checkAndExpireProSubscription } = require("../utils/subscriptionUtils");

const router = express.Router();

const ERROR_CODES = {
  AUTH_SESSION_EXPIRED: "PAY_AUTH_SESSION_EXPIRED",
  PRO_ALREADY_ACTIVE: "PAY_PRO_ALREADY_ACTIVE",
  PRO_INIT_ACCOUNT_NOT_FOUND: "PAY_PRO_INIT_ACCOUNT_NOT_FOUND",
  PRO_INIT_INVALID_INPUT: "PAY_PRO_INIT_INVALID_INPUT",
  PRO_INIT_TEMPORARY_ISSUE: "PAY_PRO_INIT_TEMPORARY_ISSUE",
  PRO_INIT_UNAVAILABLE: "PAY_PRO_INIT_UNAVAILABLE",
  PRO_VERIFY_NOT_FOUND: "PAY_PRO_VERIFY_NOT_FOUND",
  PRO_VERIFY_NOT_SUCCESSFUL: "PAY_PRO_VERIFY_NOT_SUCCESSFUL",
  PRO_VERIFY_PENDING: "PAY_PRO_VERIFY_PENDING",
  PRO_VERIFY_PURPOSE_MISMATCH: "PAY_PRO_VERIFY_PURPOSE_MISMATCH",
  PRO_VERIFY_REFERENCE_INVALID: "PAY_PRO_VERIFY_REFERENCE_INVALID",
  PRO_VERIFY_REFERENCE_REQUIRED: "PAY_PRO_VERIFY_REFERENCE_REQUIRED",
  PRO_VERIFY_AMOUNT_INCOMPLETE: "PAY_PRO_VERIFY_AMOUNT_INCOMPLETE",
  PRO_VERIFY_AMOUNT_MISMATCH: "PAY_PRO_VERIFY_AMOUNT_MISMATCH",
  PRO_VERIFY_CURRENCY_INVALID: "PAY_PRO_VERIFY_CURRENCY_INVALID",
  PRO_VERIFY_VALIDATION_FAILED: "PAY_PRO_VERIFY_VALIDATION_FAILED",
  PRO_VERIFY_TEMPORARY_ISSUE: "PAY_PRO_VERIFY_TEMPORARY_ISSUE",
  PRO_VERIFY_UNAVAILABLE: "PAY_PRO_VERIFY_UNAVAILABLE",
  PRO_WEBHOOK_INVALID_SIGNATURE: "PAY_PRO_WEBHOOK_INVALID_SIGNATURE",
  TRANSACTION_STATUS_INVALID_REFERENCE: "PAY_TX_INVALID_REFERENCE",
  TRANSACTION_STATUS_NOT_FOUND: "PAY_TX_NOT_FOUND",
  STORE_INIT_INVALID_INPUT: "PAY_STORE_INIT_INVALID_INPUT",
  STORE_INIT_NOT_OWNER: "PAY_STORE_INIT_NOT_OWNER",
  STORE_INIT_REFERENCE_CONFLICT: "PAY_STORE_INIT_REFERENCE_CONFLICT",
  STORE_INIT_STORE_NOT_FOUND: "PAY_STORE_INIT_STORE_NOT_FOUND",
  STORE_INIT_TEMPORARY_ISSUE: "PAY_STORE_INIT_TEMPORARY_ISSUE",
  STORE_INIT_UNAVAILABLE: "PAY_STORE_INIT_UNAVAILABLE",
  STORE_VERIFY_NOT_FOUND: "PAY_STORE_VERIFY_NOT_FOUND",
  STORE_VERIFY_NOT_OWNER: "PAY_STORE_VERIFY_NOT_OWNER",
  STORE_VERIFY_NOT_SUCCESSFUL: "PAY_STORE_VERIFY_NOT_SUCCESSFUL",
  STORE_VERIFY_PENDING: "PAY_STORE_VERIFY_PENDING",
  STORE_VERIFY_PURPOSE_MISMATCH: "PAY_STORE_VERIFY_PURPOSE_MISMATCH",
  STORE_VERIFY_REFERENCE_INVALID: "PAY_STORE_VERIFY_REFERENCE_INVALID",
  STORE_VERIFY_REFERENCE_REQUIRED: "PAY_STORE_VERIFY_REFERENCE_REQUIRED",
  STORE_VERIFY_AMOUNT_INCOMPLETE: "PAY_STORE_VERIFY_AMOUNT_INCOMPLETE",
  STORE_VERIFY_AMOUNT_MISMATCH: "PAY_STORE_VERIFY_AMOUNT_MISMATCH",
  STORE_VERIFY_CURRENCY_INVALID: "PAY_STORE_VERIFY_CURRENCY_INVALID",
  STORE_VERIFY_VALIDATION_FAILED: "PAY_STORE_VERIFY_VALIDATION_FAILED",
  STORE_VERIFY_TEMPORARY_ISSUE: "PAY_STORE_VERIFY_TEMPORARY_ISSUE",
  STORE_VERIFY_UNAVAILABLE: "PAY_STORE_VERIFY_UNAVAILABLE",
};

const STRICT_EXPECTED_CURRENCY = "NGN";
const SHOULD_LOG_PAYSTACK_DEBUG = process.env.NODE_ENV !== "production";

function sendPaymentError(res, status, code, message, options = {}) {
  const resolvedStatus = String(options?.paymentStatus || "")
    .trim()
    .toLowerCase();
  const paymentStatus =
    resolvedStatus ||
    (String(code || "").includes("_PENDING") ? "pending" : "failed");

  return res.status(status).json({
    code,
    data: options?.data ?? null,
    message,
    payment_status: paymentStatus,
    status: paymentStatus,
    success: false,
  });
}

function isValidReference(reference) {
  return /^[A-Za-z0-9_-]{8,128}$/.test(reference);
}

function isValidCallbackUrl(value) {
  if (typeof value !== "string") {
    return false;
  }

  const trimmed = value.trim();

  if (!trimmed) {
    return false;
  }

  try {
    const parsed = new URL(trimmed);
    return [
      "http:",
      "https:",
      "exp:",
      "exps:",
      "neara:",
      "nearamobile:",
    ].includes(parsed.protocol);
  } catch {
    return false;
  }
}

async function fetchProUserForSession(client, userId) {
  const result = await client.query(
    `SELECT
       id,
       name,
       email,
       phone_number,
       is_admin,
       premium_status,
       premium_expires_at,
       roles,
       created_at
     FROM users
     WHERE id = $1
     LIMIT 1`,
    [userId],
  );

  return result.rows[0] || null;
}

async function fetchProSubscription(client, userId, reference) {
  const result = await client.query(
    `SELECT
       amount_kobo,
       currency,
       provider,
       reference,
       status,
       current_period_end,
       current_period_start
     FROM subscriptions
     WHERE user_id = $1
       AND reference = $2
     LIMIT 1`,
    [userId, reference],
  );

  return result.rows[0] || null;
}

function buildProReference(userId) {
  return `neara_pro_${userId}_${Date.now()}`;
}

function buildStoreReference(storeId, mode) {
  const prefix = mode === "renewal" ? "store_renew" : "store_init";
  return `${prefix}_${storeId}_${Date.now()}`;
}

function isStorePurpose(purpose) {
  return (
    purpose === "store_subscription_initial" ||
    purpose === "store_subscription_renewal"
  );
}

function normalizeCurrency(value) {
  return String(value || "")
    .trim()
    .toUpperCase();
}

function normalizeAmountKobo(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? Math.trunc(parsed) : NaN;
}

function getExpectedAmountKobo(kind = "pro") {
  const source =
    kind === "store"
      ? (payment.storeAmountKobo ?? payment.amountKobo)
      : (payment.proAmountKobo ?? payment.amountKobo);

  return normalizeAmountKobo(source);
}

function getExpectedCurrency(kind = "pro") {
  const source =
    kind === "store"
      ? (payment.storeCurrency ?? payment.currency)
      : (payment.proCurrency ?? payment.currency);

  return normalizeCurrency(source || STRICT_EXPECTED_CURRENCY);
}

function validateStrictPaymentDetails({
  actualAmountKobo,
  actualCurrency,
  expectedAmountKobo,
  expectedCurrency,
  expectedPurpose,
  paymentRow,
}) {
  const normalizedActualAmount = normalizeAmountKobo(actualAmountKobo);
  const normalizedExpectedAmount = normalizeAmountKobo(expectedAmountKobo);
  const normalizedActualCurrency = normalizeCurrency(actualCurrency);
  const normalizedExpectedCurrency = normalizeCurrency(expectedCurrency);
  const purpose = String(paymentRow?.purpose || "").trim();

  const purposeMatches =
    typeof expectedPurpose === "function"
      ? Boolean(expectedPurpose(purpose))
      : purpose === String(expectedPurpose || "").trim();

  if (!purposeMatches) {
    return {
      details: {
        actual_purpose: purpose,
        expected_purpose:
          typeof expectedPurpose === "string"
            ? expectedPurpose
            : "store_subscription_initial|store_subscription_renewal",
      },
      ok: false,
      reason: "purpose_mismatch",
    };
  }

  if (!Number.isFinite(normalizedActualAmount)) {
    return {
      details: {
        actual_amount_kobo: actualAmountKobo,
        expected_amount_kobo: normalizedExpectedAmount,
      },
      ok: false,
      reason: "amount_invalid",
    };
  }

  if (normalizedActualAmount !== normalizedExpectedAmount) {
    const reason =
      normalizedActualAmount < normalizedExpectedAmount
        ? "amount_underpaid"
        : "amount_overpaid";

    return {
      details: {
        actual_amount_kobo: normalizedActualAmount,
        expected_amount_kobo: normalizedExpectedAmount,
      },
      ok: false,
      reason,
    };
  }

  if (normalizedActualCurrency !== normalizedExpectedCurrency) {
    return {
      details: {
        actual_currency: normalizedActualCurrency,
        expected_currency: normalizedExpectedCurrency,
      },
      ok: false,
      reason: "currency_mismatch",
    };
  }

  return {
    details: {
      amount_kobo: normalizedActualAmount,
      currency: normalizedActualCurrency,
      purpose,
    },
    ok: true,
  };
}

function buildValidationFailureResponse(kind, reason) {
  const normalizedKind = kind === "store" ? "store" : "pro";
  const isStore = normalizedKind === "store";

  if (reason === "amount_underpaid") {
    return {
      code: isStore
        ? ERROR_CODES.STORE_VERIFY_AMOUNT_INCOMPLETE
        : ERROR_CODES.PRO_VERIFY_AMOUNT_INCOMPLETE,
      message:
        "Payment amount was not complete. Please try again or contact support.",
    };
  }

  if (reason === "amount_overpaid") {
    return {
      code: isStore
        ? ERROR_CODES.STORE_VERIFY_AMOUNT_MISMATCH
        : ERROR_CODES.PRO_VERIFY_AMOUNT_MISMATCH,
      message:
        "Payment amount does not match this plan. Please contact support.",
    };
  }

  if (reason === "currency_mismatch") {
    return {
      code: isStore
        ? ERROR_CODES.STORE_VERIFY_CURRENCY_INVALID
        : ERROR_CODES.PRO_VERIFY_CURRENCY_INVALID,
      message: "Only NGN payments are accepted for this plan.",
    };
  }

  return {
    code: isStore
      ? ERROR_CODES.STORE_VERIFY_VALIDATION_FAILED
      : ERROR_CODES.PRO_VERIFY_VALIDATION_FAILED,
    message: "Payment amount or currency did not match expected values.",
  };
}

function buildPaystackAuditContext({
  amountKobo,
  currency,
  expectedAmountKobo,
  expectedCurrency,
  fees,
  paidAt,
  paystackStatus,
  reference,
  requestedAmount,
}) {
  return {
    expected_amount_kobo: normalizeAmountKobo(expectedAmountKobo),
    expected_currency: normalizeCurrency(expectedCurrency),
    paystack_amount_kobo: normalizeAmountKobo(amountKobo),
    paystack_currency: normalizeCurrency(currency),
    paystack_fees_kobo: normalizeAmountKobo(fees),
    paystack_paid_at: paidAt || null,
    paystack_status:
      String(paystackStatus || "")
        .trim()
        .toLowerCase() || null,
    paystack_reference: String(reference || "").trim() || null,
    paystack_requested_amount_kobo: normalizeAmountKobo(requestedAmount),
  };
}

function queueStoreActivationPushNotification({ storeId, userId }) {
  const normalizedUserId = Number(userId);
  const normalizedStoreId = Number(storeId);

  if (!Number.isInteger(normalizedUserId) || normalizedUserId <= 0) {
    return;
  }

  const targetPath =
    Number.isInteger(normalizedStoreId) && normalizedStoreId > 0
      ? `/store/${normalizedStoreId}`
      : "/(tabs)/home";

  setImmediate(async () => {
    const notificationClient = await pool.connect();

    try {
      await sendPushEventToUser(notificationClient, {
        body: "Your store is now active",
        data: {
          path: targetPath,
          store_id:
            Number.isInteger(normalizedStoreId) && normalizedStoreId > 0
              ? normalizedStoreId
              : null,
        },
        eventType: PUSH_EVENT_TYPES.STORE_SETUP_COMPLETE,
        title: "Payment successful",
        userId: normalizedUserId,
      });
    } catch (error) {
      console.warn("[notifications/payment] delivery failed", {
        storeId: normalizedStoreId,
        userId: normalizedUserId,
        error: error?.message || String(error),
      });
    } finally {
      notificationClient.release();
    }
  });
}

async function markTransactionInvalid(
  client,
  { paymentRow, providerPayload, reason, validationDetails },
) {
  await client.query(
    `UPDATE payment_transactions
     SET status = 'failed',
         metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
         updated_at = NOW()
     WHERE reference = $1`,
    [
      paymentRow.reference,
      {
        provider_payload: providerPayload || {},
        validation_error: {
          details: validationDetails || {},
          reason,
          validated_at: new Date().toISOString(),
        },
      },
    ],
  );
}

async function fetchOwnedStoreForPayment(client, userId, requestedStoreId) {
  const storeResult = await client.query(
    `SELECT id, owner_id, subscription_status, subscription_expires_at, address
     FROM stores
     WHERE owner_id = $1
       AND ($2::int IS NULL OR id = $2)
     LIMIT 1`,
    [userId, requestedStoreId],
  );

  return storeResult.rows[0] || null;
}

// A store made at payment time has only a placeholder name until the owner
// adds an address on the setup screen.
function storeNeedsSetup(store) {
  return Boolean(store) && !String(store.address || "").trim();
}

async function activateStoreSubscription(client, storeId) {
  const updateResult = await client.query(
    `UPDATE stores
     SET subscription_status = 'active',
         subscription_expires_at = CASE
           WHEN subscription_status = 'active'
                AND subscription_expires_at IS NOT NULL
                AND subscription_expires_at > NOW()
             THEN subscription_expires_at + INTERVAL '1 month'
           ELSE NOW() + INTERVAL '1 month'
         END
     WHERE id = $1
     RETURNING id, subscription_status, subscription_expires_at`,
    [storeId],
  );

  return updateResult.rows[0] || null;
}

/**
 * A new owner pays before they have a store. Whichever confirms the payment
 * first (the app or Paystack's webhook) creates the store here, so a paid
 * owner can never end up without one. Uses the user's name for a placeholder
 * store name; the owner fills in the details on the setup screen.
 */
async function createStoreForPaidTransaction(client, { reference, userId }) {
  const existing = await fetchOwnedStoreForPayment(client, userId, null);

  if (existing) {
    await client.query(
      `UPDATE payment_transactions SET store_id = $2 WHERE reference = $1 AND store_id IS NULL`,
      [reference, existing.id],
    );
    return { created: false, store: existing };
  }

  const userResult = await client.query(
    `SELECT name FROM users WHERE id = $1 LIMIT 1`,
    [userId],
  );
  const ownerName =
    String(userResult.rows[0]?.name || "").trim() || "Store Owner";
  const newStoreResult = await client.query(
    `INSERT INTO stores (
       owner_id,
       store_name,
       subscription_status,
       subscription_expires_at,
       created_at
     )
     VALUES ($1, $2, 'active', NOW() + INTERVAL '1 month', NOW())
     RETURNING id, subscription_status, subscription_expires_at`,
    [userId, ownerName + "'s Store"],
  );
  const store = newStoreResult.rows[0];

  await client.query(
    `UPDATE payment_transactions SET store_id = $2 WHERE reference = $1`,
    [reference, store.id],
  );
  await client.query(
    `UPDATE users
     SET roles = ARRAY(
       SELECT DISTINCT unnest(COALESCE(roles, ARRAY[]::TEXT[]) || ARRAY['store_owner'::TEXT])
     )
     WHERE id = $1`,
    [userId],
  );
  invalidatePublicReadCaches();

  return { created: true, store };
}

async function syncProRole(client, userId) {
  return client.query(
    `
      UPDATE users
        SET premium_status = TRUE,
          premium_expires_at = NOW() + INTERVAL '1 month',
          roles = ARRAY(
            SELECT role_name
            FROM unnest(
              ARRAY[
                'user'::TEXT,
                'pro'::TEXT,
                CASE
                  WHEN EXISTS (
                    SELECT 1
                    FROM stores
                    WHERE stores.owner_id = users.id
                  )
                  THEN 'store_owner'::TEXT
                  ELSE NULL
                END
              ]
            ) AS role_name
            WHERE role_name IS NOT NULL
          )
      WHERE id = $1
      RETURNING id, name, email, phone_number, is_admin, premium_status, premium_expires_at, roles, created_at
    `,
    [userId],
  );
}

function getPaystackWebhookSecret() {
  // Paystack signs webhooks (x-paystack-signature, HMAC-SHA512) with the
  // account's secret key, so that is the right default. A dedicated override
  // is still honoured if one is configured.
  return String(
    process.env.PAYSTACK_WEBHOOK_SECRET ||
      process.env.PAYMENT_WEBHOOK_SECRET ||
      payment.webhookSecret ||
      process.env.PAYSTACK_SECRET_KEY ||
      "",
  ).trim();
}

function safeParseJson(value) {
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}

function hasValidPaystackSignature(rawBody, signature, secret) {
  if (!rawBody || !signature || !secret) {
    return false;
  }

  const expected = crypto
    .createHmac("sha512", secret)
    .update(rawBody)
    .digest("hex");

  const provided = String(signature || "")
    .trim()
    .toLowerCase();
  const normalizedExpected = String(expected || "")
    .trim()
    .toLowerCase();

  if (
    !provided ||
    provided.length !== normalizedExpected.length ||
    !/^[a-f0-9]+$/.test(provided)
  ) {
    return false;
  }

  return crypto.timingSafeEqual(
    Buffer.from(provided, "utf8"),
    Buffer.from(normalizedExpected, "utf8"),
  );
}

async function reconcileProActivation(client, options) {
  const reference = String(options?.reference || "").trim();

  if (!isValidReference(reference)) {
    return null;
  }

  let paymentRow = options?.paymentRow || null;

  if (!paymentRow) {
    const lockResult = await client.query(
      `SELECT *
       FROM payment_transactions
       WHERE reference = $1
       LIMIT 1
       FOR UPDATE`,
      [reference],
    );

    if (lockResult.rows.length === 0) {
      return null;
    }

    paymentRow = lockResult.rows[0];
  }

  if (paymentRow.purpose !== "pro_subscription") {
    return {
      paymentRow,
      status: "ignored",
    };
  }

  const userId = Number(paymentRow.user_id);

  if (!Number.isInteger(userId)) {
    return {
      paymentRow,
      status: "ignored",
    };
  }

  await client.query(
    `UPDATE payment_transactions
     SET status = 'paid',
         provider_reference = COALESCE($2, provider_reference, reference),
         paid_at = COALESCE($3, paid_at, NOW()),
         verified_at = NOW(),
         metadata = COALESCE(metadata, '{}'::jsonb) || $4::jsonb,
         updated_at = NOW()
     WHERE reference = $1`,
    [
      reference,
      options?.providerReference || paymentRow.provider_reference || reference,
      options?.paidAt || paymentRow.paid_at || null,
      options?.metadata || {},
    ],
  );

  await client.query(
    `INSERT INTO subscriptions (
       user_id,
       provider,
       provider_subscription_id,
       reference,
       amount_kobo,
       currency,
       status,
       current_period_start,
       current_period_end,
       metadata
     )
     VALUES (
       $1,
       $2,
       $3,
       $4,
       $5,
       $6,
       'active',
       NOW(),
       NOW() + INTERVAL '1 month',
       $7
     )
     ON CONFLICT (user_id)
     DO UPDATE SET
       provider = EXCLUDED.provider,
       provider_subscription_id = EXCLUDED.provider_subscription_id,
       reference = EXCLUDED.reference,
       amount_kobo = EXCLUDED.amount_kobo,
       currency = EXCLUDED.currency,
       status = 'active',
       current_period_start = NOW(),
       current_period_end = NOW() + INTERVAL '1 month',
       metadata = EXCLUDED.metadata,
       updated_at = NOW()
     WHERE subscriptions.reference IS DISTINCT FROM EXCLUDED.reference
       OR subscriptions.status IS DISTINCT FROM 'active'`,
    [
      userId,
      options?.provider || paymentRow.provider || payment.provider,
      options?.providerReference || paymentRow.provider_reference || reference,
      reference,
      Number(paymentRow.amount_kobo) || getExpectedAmountKobo("pro"),
      paymentRow.currency || getExpectedCurrency("pro"),
      options?.metadata || {},
    ],
  );

  const existingUser = await fetchProUserForSession(client, userId);
  if (!existingUser?.premium_status) {
    await syncProRole(client, userId);
  }

  await checkAndExpireProSubscription(client, userId);

  const user = await fetchProUserForSession(client, userId);
  const subscription = await fetchProSubscription(client, userId, reference);

  return {
    paymentRow,
    status: "paid",
    subscription,
    user,
  };
}

async function reconcileStoreActivation(client, options) {
  const reference = String(options?.reference || "").trim();

  if (!isValidReference(reference)) {
    return null;
  }

  let paymentRow = options?.paymentRow || null;

  if (!paymentRow) {
    const lockResult = await client.query(
      `SELECT *
       FROM payment_transactions
       WHERE reference = $1
       LIMIT 1
       FOR UPDATE`,
      [reference],
    );

    if (lockResult.rows.length === 0) {
      return null;
    }

    paymentRow = lockResult.rows[0];
  }

  if (!isStorePurpose(paymentRow.purpose)) {
    return {
      activatedNow: false,
      paymentRow,
      status: "ignored",
      store: null,
      userId: Number(paymentRow.user_id) || null,
    };
  }

  const existingStoreId = Number(paymentRow.store_id);

  if (paymentRow.status === "paid") {
    let existingStore = null;

    if (Number.isInteger(existingStoreId) && existingStoreId > 0) {
      const existingStoreResult = await client.query(
        `SELECT id, subscription_status, subscription_expires_at
         FROM stores
         WHERE id = $1
         LIMIT 1`,
        [existingStoreId],
      );
      existingStore = existingStoreResult.rows[0] || null;
    }

    return {
      activatedNow: false,
      paymentRow,
      status: "paid",
      store: existingStore,
      userId: Number(paymentRow.user_id) || null,
    };
  }

  const paidUpdateResult = await client.query(
    `UPDATE payment_transactions
     SET status = 'paid',
         provider_reference = COALESCE($2, provider_reference, reference),
         paid_at = COALESCE($3, paid_at, NOW()),
         verified_at = NOW(),
         metadata = COALESCE(metadata, '{}'::jsonb) || $4::jsonb,
         updated_at = NOW()
     WHERE reference = $1`,
    [
      reference,
      options?.providerReference || paymentRow.provider_reference || reference,
      options?.paidAt || paymentRow.paid_at || null,
      options?.metadata || {},
    ],
  );

  const storeId = Number(paymentRow.store_id);
  let store = null;

  if (Number.isInteger(storeId) && storeId > 0) {
    store = await activateStoreSubscription(client, storeId);
  } else if (
    paidUpdateResult.rowCount > 0 &&
    Number.isInteger(Number(paymentRow.user_id))
  ) {
    store = (
      await createStoreForPaidTransaction(client, {
        reference,
        userId: Number(paymentRow.user_id),
      })
    ).store;
  }

  return {
    activatedNow: paidUpdateResult.rowCount > 0,
    paymentRow,
    status: "paid",
    store,
    userId: Number(paymentRow.user_id) || null,
  };
}

// --- Double-payment protection -------------------------------------------
// A checkout link stays payable on Paystack until it succeeds. If the app
// starts a fresh checkout every time "Pay" is tapped, someone who paid but
// never came back to the app (closed Safari, lost signal) could be charged
// again. So before creating a new checkout we look at this user's recent
// unfinished checkouts for the same purchase: if Paystack says one was paid we
// use it, otherwise we hand back the same link instead of a second one.
const CHECKOUT_REUSE_WINDOW_MINUTES = 30;
const paymentStartLocks = new Map();

async function withUserPaymentLock(userId, task) {
  const key = String(userId);
  const previous = paymentStartLocks.get(key) || Promise.resolve();
  let release;
  const current = new Promise((resolve) => {
    release = resolve;
  });
  const chained = previous.then(() => current);
  paymentStartLocks.set(key, chained);

  await previous;

  try {
    return await task();
  } finally {
    release();
    if (paymentStartLocks.get(key) === chained) {
      paymentStartLocks.delete(key);
    }
  }
}

async function findRecentCheckout(client, { purposes, storeId, userId }) {
  const result = await client.query(
    `SELECT *
     FROM payment_transactions
     WHERE user_id = $1
       AND purpose = ANY($2::TEXT[])
       -- 'failed' is included because Paystack reports a checkout that was
       -- merely closed as "abandoned" (stored as failed), yet its link can
       -- still be paid. Rows that failed our amount checks are excluded.
       AND status IN ('initialized', 'failed')
       AND NOT (COALESCE(metadata, '{}'::jsonb) ? 'validation_error')
       AND checkout_url IS NOT NULL
       AND store_id IS NOT DISTINCT FROM $3
       AND created_at > NOW() - ($4::INT * INTERVAL '1 minute')
     ORDER BY created_at DESC
     LIMIT 3`,
    [userId, purposes, storeId ?? null, CHECKOUT_REUSE_WINDOW_MINUTES],
  );

  let reusable = null;

  for (const row of result.rows) {
    let verified = null;

    try {
      verified = await verifySubscriptionPayment(row.reference);
    } catch {
      // Paystack could not be reached: reusing the existing link is the safe
      // choice, because it can never be paid twice.
      verified = null;
    }

    if (verified?.status === "success") {
      return { paidRow: row, reusableRow: null, verified };
    }

    const paystackStatus = String(verified?.raw?.status || "")
      .trim()
      .toLowerCase();
    const stillPayable =
      !verified ||
      verified.status === "pending" ||
      paystackStatus === "abandoned";

    if (!reusable && stillPayable) {
      reusable = row;
    }
  }

  return { paidRow: null, reusableRow: reusable, verified: null };
}

router.get("/config", authMiddleware, async (req, res) => {
  return res.json({
    amount_kobo: getExpectedAmountKobo("pro"),
    currency: getExpectedCurrency("pro"),
    interval: "month",
    plan_code: payment.paystackPlanCode || null,
    provider: payment.provider,
  });
});

router.post("/subscriptions/initialize", authMiddleware, (req, res) =>
  withUserPaymentLock(req.user?.id, () => startProCheckout(req, res)),
);

async function startProCheckout(req, res) {
  const userId = Number(req.user?.id);
  const requestedCallbackUrl = String(req.body?.callback_url || "").trim();

  if (!Number.isInteger(userId)) {
    return sendPaymentError(
      res,
      401,
      ERROR_CODES.AUTH_SESSION_EXPIRED,
      "Your session has ended. Please sign in again.",
    );
  }

  const client = await pool.connect();

  try {
    const userResult = await client.query(
      `
        SELECT id, name, email, premium_status
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [userId],
    );

    if (userResult.rows.length === 0) {
      return sendPaymentError(
        res,
        404,
        ERROR_CODES.PRO_INIT_ACCOUNT_NOT_FOUND,
        "We could not find your account. Please sign in again.",
      );
    }

    const user = userResult.rows[0];

    // Expire Pro first so the conflict check reflects the real current state.
    await checkAndExpireProSubscription(client, userId);
    const freshUser =
      (
        await client.query(`SELECT premium_status FROM users WHERE id = $1`, [
          userId,
        ])
      ).rows[0] ?? user;

    if (freshUser.premium_status) {
      return sendPaymentError(
        res,
        409,
        ERROR_CODES.PRO_ALREADY_ACTIVE,
        "Your Pro plan is already active.",
      );
    }

    const recent = await findRecentCheckout(client, {
      purposes: ["pro_subscription"],
      storeId: null,
      userId,
    });

    if (recent.paidRow) {
      const validation = validateStrictPaymentDetails({
        actualAmountKobo: recent.verified.amount_kobo,
        actualCurrency: recent.verified.currency,
        expectedAmountKobo: getExpectedAmountKobo("pro"),
        expectedCurrency: getExpectedCurrency("pro"),
        expectedPurpose: "pro_subscription",
        paymentRow: recent.paidRow,
      });

      if (validation.ok) {
        await client.query("BEGIN");
        try {
          await reconcileProActivation(client, {
            metadata: recent.verified.raw || {},
            paidAt: recent.verified.paid_at,
            provider: recent.verified.provider,
            providerReference:
              recent.verified.provider_reference || recent.paidRow.reference,
            reference: recent.paidRow.reference,
          });
          await client.query("COMMIT");
        } catch (reconcileError) {
          await client.query("ROLLBACK").catch(() => {});
          throw reconcileError;
        }

        return sendPaymentError(
          res,
          409,
          ERROR_CODES.PRO_ALREADY_ACTIVE,
          "Your earlier payment went through, so Pro is already active.",
        );
      }

      await markTransactionInvalid(client, {
        paymentRow: recent.paidRow,
        providerPayload: recent.verified.raw || {},
        reason: validation.reason,
        validationDetails: validation.details,
      });
    } else if (recent.reusableRow) {
      return res.status(201).json({
        amount_kobo: Number(recent.reusableRow.amount_kobo),
        authorization_url: recent.reusableRow.checkout_url,
        currency: recent.reusableRow.currency,
        message: "Continuing your unfinished checkout.",
        purpose: "pro_subscription",
        provider: recent.reusableRow.provider,
        reference: recent.reusableRow.reference,
        reused: true,
        status: "initialized",
      });
    }

    const reference = buildProReference(userId);

    if (SHOULD_LOG_PAYSTACK_DEBUG) {
      console.log("[paystack][route][pro-init] user_id:", userId);
      console.log("[paystack][route][pro-init] reference:", reference);
      console.log(
        "[paystack][route][pro-init] requested_callback_url:",
        requestedCallbackUrl,
      );
    }

    const checkout = await initializeSubscriptionCheckout({
      amountKobo: getExpectedAmountKobo("pro"),
      callbackUrl: isValidCallbackUrl(requestedCallbackUrl)
        ? requestedCallbackUrl
        : undefined,
      currency: getExpectedCurrency("pro"),
      email: user.email,
      metadata: {
        callback_url: isValidCallbackUrl(requestedCallbackUrl)
          ? requestedCallbackUrl
          : payment.successUrl,
        plan: "pro_monthly",
        user_id: userId,
      },
      name: user.name,
      reference,
    });

    if (SHOULD_LOG_PAYSTACK_DEBUG) {
      console.log("[paystack][route][pro-init] checkout response:", checkout);
      console.log(
        "[paystack][route][pro-init] returning authorization_url:",
        Boolean(checkout.checkout_url),
      );
    }

    await client.query(
      `
        INSERT INTO payment_transactions (
          user_id,
          purpose,
          provider,
          reference,
          provider_reference,
          amount_kobo,
          currency,
          status,
          checkout_url,
          metadata
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
        ON CONFLICT (reference)
        DO UPDATE SET
          purpose = EXCLUDED.purpose,
          provider_reference = EXCLUDED.provider_reference,
          status = EXCLUDED.status,
          checkout_url = EXCLUDED.checkout_url,
          metadata = EXCLUDED.metadata,
          updated_at = NOW()
      `,
      [
        userId,
        "pro_subscription",
        checkout.provider,
        reference,
        checkout.provider_reference || reference,
        getExpectedAmountKobo("pro"),
        getExpectedCurrency("pro"),
        "initialized",
        checkout.checkout_url,
        checkout.raw || {},
      ],
    );

    return res.status(201).json({
      amount_kobo: getExpectedAmountKobo("pro"),
      authorization_url: checkout.checkout_url,
      currency: getExpectedCurrency("pro"),
      message: "Subscription checkout initialized.",
      purpose: "pro_subscription",
      provider: checkout.provider,
      reference,
      status: "initialized",
    });
  } catch (error) {
    const knownCode = String(error?.code || "").trim();

    if (knownCode === "PAY_PRO_INIT_CANNOT_START") {
      return sendPaymentError(
        res,
        422,
        ERROR_CODES.PRO_INIT_UNAVAILABLE,
        "We could not start your payment. Please try again.",
      );
    }

    if (knownCode === "PAY_PRO_INIT_TEMPORARY_ISSUE") {
      return sendPaymentError(
        res,
        502,
        ERROR_CODES.PRO_INIT_TEMPORARY_ISSUE,
        "Payment is taking longer than usual. Please try again.",
      );
    }

    return sendPaymentError(
      res,
      500,
      ERROR_CODES.PRO_INIT_UNAVAILABLE,
      "Payment is temporarily unavailable. Please try again shortly.",
    );
  } finally {
    client.release();
  }
}

router.post("/subscriptions/verify", authMiddleware, async (req, res) => {
  const userId = Number(req.user?.id);
  const reference = String(req.body?.reference || "").trim();

  if (!Number.isInteger(userId)) {
    return sendPaymentError(
      res,
      401,
      ERROR_CODES.AUTH_SESSION_EXPIRED,
      "Your session has ended. Please sign in again.",
    );
  }

  if (!reference) {
    return sendPaymentError(
      res,
      400,
      ERROR_CODES.PRO_VERIFY_REFERENCE_REQUIRED,
      "We need your payment reference to continue.",
    );
  }

  if (!isValidReference(reference)) {
    return sendPaymentError(
      res,
      400,
      ERROR_CODES.PRO_VERIFY_REFERENCE_INVALID,
      "That payment reference is not valid. Please try again.",
    );
  }

  const client = await pool.connect();
  let transactionOpen = false;

  try {
    const paymentResult = await client.query(
      `
        SELECT *
        FROM payment_transactions
        WHERE reference = $1 AND user_id = $2
        LIMIT 1
      `,
      [reference, userId],
    );

    if (paymentResult.rows.length === 0) {
      return sendPaymentError(
        res,
        404,
        ERROR_CODES.PRO_VERIFY_NOT_FOUND,
        "We could not find that payment. Please start again.",
      );
    }

    const paymentRow = paymentResult.rows[0];

    if (paymentRow.purpose !== "pro_subscription") {
      return sendPaymentError(
        res,
        409,
        ERROR_CODES.PRO_VERIFY_PURPOSE_MISMATCH,
        "That payment cannot activate Pro. Please start a new Pro payment.",
      );
    }

    if (paymentRow.status === "paid") {
      await checkAndExpireProSubscription(client, userId);
      const user = await fetchProUserForSession(client, userId);
      const currentSubscription = await fetchProSubscription(
        client,
        userId,
        reference,
      );

      return res.status(200).json({
        message: "Payment already confirmed.",
        payment_status: "paid",
        purpose: "pro_subscription",
        provider: paymentRow.provider || payment.provider,
        reference,
        subscription: {
          amount_kobo:
            currentSubscription?.amount_kobo || Number(paymentRow.amount_kobo),
          currency: currentSubscription?.currency || getExpectedCurrency("pro"),
          provider: currentSubscription?.provider || payment.provider,
          reference,
          status:
            currentSubscription?.status ||
            (user?.premium_status ? "active" : "inactive"),
        },
        user,
      });
    }

    const verified = await verifySubscriptionPayment(reference);
    const expectedAmountKobo = getExpectedAmountKobo("pro");
    const expectedCurrency = getExpectedCurrency("pro");
    const proAuditContext = buildPaystackAuditContext({
      amountKobo: verified.amount_kobo,
      currency: verified.currency,
      expectedAmountKobo,
      expectedCurrency,
      fees: verified.raw?.fees,
      paidAt: verified.paid_at || verified.raw?.paid_at,
      paystackStatus: verified.raw?.status,
      reference: verified.provider_reference || reference,
      requestedAmount:
        verified.raw?.requested_amount !== undefined
          ? verified.raw?.requested_amount
          : verified.raw?.requested_amount_kobo,
    });

    console.info("[payments][pro-verify][amount-audit]", {
      ...proAuditContext,
      user_id: userId,
    });

    if (verified.status === "pending") {
      console.info("[payments][pro-verify][route-decision]", {
        activation_result: "pending",
        purpose: "pro_subscription",
        reference,
      });
      return sendPaymentError(
        res,
        422,
        ERROR_CODES.PRO_VERIFY_PENDING,
        "Your payment is still processing.",
      );
    }

    if (verified.status !== "success") {
      await client.query(
        `UPDATE payment_transactions
         SET status = 'failed',
             metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
             updated_at = NOW()
         WHERE reference = $1`,
        [reference, verified.raw || {}],
      );

      console.info("[payments][pro-verify][route-decision]", {
        activation_result: "failed",
        purpose: "pro_subscription",
        reference,
      });

      return sendPaymentError(
        res,
        422,
        ERROR_CODES.PRO_VERIFY_NOT_SUCCESSFUL,
        "Payment was not completed. Please try again.",
      );
    }

    const proValidation = validateStrictPaymentDetails({
      actualAmountKobo: verified.amount_kobo,
      actualCurrency: verified.currency,
      expectedAmountKobo,
      expectedCurrency,
      expectedPurpose: "pro_subscription",
      paymentRow,
    });

    if (!proValidation.ok) {
      console.warn("[payments][pro-verify][validation-mismatch]", {
        details: proValidation.details,
        paystack: proAuditContext,
        reason: proValidation.reason,
        reference,
        user_id: userId,
      });

      await markTransactionInvalid(client, {
        paymentRow,
        providerPayload: verified.raw || {},
        reason: proValidation.reason,
        validationDetails: proValidation.details,
      });

      const validationFailure = buildValidationFailureResponse(
        "pro",
        proValidation.reason,
      );

      return sendPaymentError(
        res,
        422,
        validationFailure.code,
        validationFailure.message,
      );
    }

    await client.query("BEGIN");
    transactionOpen = true;

    const paidUpdateResult = await client.query(
      `
        UPDATE payment_transactions
        SET status = 'paid',
            provider_reference = COALESCE($4, provider_reference, reference),
            paid_at = $2,
            verified_at = NOW(),
            metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb,
            updated_at = NOW()
        WHERE reference = $1
      `,
      [
        reference,
        verified.paid_at,
        verified.raw || {},
        verified.provider_reference || reference,
      ],
    );

    if (paidUpdateResult.rowCount === 0) {
      const user = await fetchProUserForSession(client, userId);
      const currentSubscription = await fetchProSubscription(
        client,
        userId,
        reference,
      );
      await client.query("COMMIT");
      transactionOpen = false;

      return res.status(200).json({
        message: "Payment already confirmed.",
        payment_status: "paid",
        purpose: "pro_subscription",
        provider: verified.provider,
        reference,
        subscription: {
          amount_kobo:
            currentSubscription?.amount_kobo ||
            Number(getExpectedAmountKobo("pro")),
          currency: currentSubscription?.currency || getExpectedCurrency("pro"),
          provider: currentSubscription?.provider || verified.provider,
          reference,
          status:
            currentSubscription?.status ||
            (user?.premium_status ? "active" : "inactive"),
        },
        user,
      });
    }

    await client.query(
      `
        INSERT INTO subscriptions (
          user_id,
          provider,
          provider_subscription_id,
          reference,
          amount_kobo,
          currency,
          status,
          current_period_start,
          current_period_end,
          metadata
        )
        VALUES ($1, $2, $3, $4, $5, $6, 'active', NOW(), NOW() + INTERVAL '1 month', $7)
        ON CONFLICT (user_id)
        DO UPDATE SET
          provider = EXCLUDED.provider,
          provider_subscription_id = EXCLUDED.provider_subscription_id,
          reference = EXCLUDED.reference,
          amount_kobo = EXCLUDED.amount_kobo,
          currency = EXCLUDED.currency,
          status = 'active',
          current_period_start = NOW(),
          current_period_end = NOW() + INTERVAL '1 month',
          metadata = EXCLUDED.metadata,
          updated_at = NOW()
      `,
      [
        userId,
        verified.provider,
        verified.subscription_id || verified.provider_reference || null,
        reference,
        getExpectedAmountKobo("pro"),
        getExpectedCurrency("pro"),
        verified.raw || {},
      ],
    );

    const userUpdateResult = await syncProRole(client, userId);
    await client.query("COMMIT");
    transactionOpen = false;

    console.info("[payments][pro-verify][route-decision]", {
      activation_result: "activated",
      purpose: "pro_subscription",
      reference,
      route_decision: "home",
    });

    return res.json({
      message: "Pro subscription activated.",
      payment_status: "paid",
      purpose: "pro_subscription",
      subscription: {
        amount_kobo: getExpectedAmountKobo("pro"),
        currency: getExpectedCurrency("pro"),
        provider: verified.provider,
        reference,
        status: "active",
      },
      user: userUpdateResult.rows[0],
    });
  } catch (error) {
    if (transactionOpen) {
      await client.query("ROLLBACK");
    }

    const knownCode = String(error?.code || "").trim();

    if (knownCode === "PAY_PRO_VERIFY_TEMPORARY_ISSUE") {
      return sendPaymentError(
        res,
        502,
        ERROR_CODES.PRO_VERIFY_TEMPORARY_ISSUE,
        "Confirmation is taking longer than usual. Please try again.",
      );
    }

    if (knownCode === "PAY_PRO_VERIFY_UNAVAILABLE") {
      return sendPaymentError(
        res,
        500,
        ERROR_CODES.PRO_VERIFY_UNAVAILABLE,
        "We could not confirm payment right now. Please try again.",
      );
    }

    return sendPaymentError(
      res,
      500,
      ERROR_CODES.PRO_VERIFY_UNAVAILABLE,
      "We could not confirm payment right now. Please try again.",
    );
  } finally {
    client.release();
  }
});

router.get("/transactions/:reference", authMiddleware, async (req, res) => {
  const userId = Number(req.user?.id);
  const reference = String(req.params?.reference || "").trim();

  if (!Number.isInteger(userId)) {
    return sendPaymentError(
      res,
      401,
      ERROR_CODES.AUTH_SESSION_EXPIRED,
      "Your session has ended. Please sign in again.",
    );
  }

  if (!isValidReference(reference)) {
    return sendPaymentError(
      res,
      400,
      ERROR_CODES.TRANSACTION_STATUS_INVALID_REFERENCE,
      "That payment reference is not valid. Please try again.",
    );
  }

  const client = await pool.connect();
  let transactionOpen = false;

  try {
    const paymentResult = await client.query(
      `SELECT *
       FROM payment_transactions
       WHERE reference = $1
         AND user_id = $2
       LIMIT 1`,
      [reference, userId],
    );

    if (paymentResult.rows.length === 0) {
      return sendPaymentError(
        res,
        404,
        ERROR_CODES.TRANSACTION_STATUS_NOT_FOUND,
        "We could not find that payment. Please start again.",
      );
    }

    const paymentRow = paymentResult.rows[0];
    let status = String(paymentRow.status || "")
      .trim()
      .toLowerCase();
    let provider = paymentRow.provider || payment.provider;

    if (paymentRow.purpose === "pro_subscription" && status !== "paid") {
      const verified = await verifySubscriptionPayment(reference);
      const expectedAmountKobo = getExpectedAmountKobo("pro");
      const expectedCurrency = getExpectedCurrency("pro");
      const txAuditContext = buildPaystackAuditContext({
        amountKobo: verified.amount_kobo,
        currency: verified.currency,
        expectedAmountKobo,
        expectedCurrency,
        fees: verified.raw?.fees,
        paidAt: verified.paid_at || verified.raw?.paid_at,
        paystackStatus: verified.raw?.status,
        reference: verified.provider_reference || reference,
        requestedAmount:
          verified.raw?.requested_amount !== undefined
            ? verified.raw?.requested_amount
            : verified.raw?.requested_amount_kobo,
      });

      console.info("[payments][tx-status][amount-audit]", {
        ...txAuditContext,
        user_id: userId,
      });

      if (verified.status === "success") {
        const proValidation = validateStrictPaymentDetails({
          actualAmountKobo: verified.amount_kobo,
          actualCurrency: verified.currency,
          expectedAmountKobo,
          expectedCurrency,
          expectedPurpose: "pro_subscription",
          paymentRow,
        });

        if (!proValidation.ok) {
          console.warn("[payments][tx-status][validation-mismatch]", {
            details: proValidation.details,
            paystack: txAuditContext,
            reason: proValidation.reason,
            reference,
            user_id: userId,
          });

          await markTransactionInvalid(client, {
            paymentRow,
            providerPayload: verified.raw || {},
            reason: proValidation.reason,
            validationDetails: proValidation.details,
          });

          const validationFailure = buildValidationFailureResponse(
            "pro",
            proValidation.reason,
          );

          status = "failed";

          return sendPaymentError(
            res,
            422,
            validationFailure.code,
            validationFailure.message,
          );
        }

        await client.query("BEGIN");
        transactionOpen = true;

        const reconciled = await reconcileProActivation(client, {
          metadata: verified.raw || {},
          paidAt: verified.paid_at,
          provider: verified.provider,
          providerReference: verified.provider_reference || reference,
          reference,
        });

        await client.query("COMMIT");
        transactionOpen = false;

        provider = verified.provider || provider;
        status = reconciled?.status || "paid";
      } else if (verified.status === "failed") {
        await client.query(
          `UPDATE payment_transactions
           SET status = 'failed',
               metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
               updated_at = NOW()
           WHERE reference = $1`,
          [reference, verified.raw || {}],
        );
        status = "failed";
      } else {
        status = "pending";
      }
    }

    await checkAndExpireProSubscription(client, userId);
    const user = await fetchProUserForSession(client, userId);
    const subscription =
      paymentRow.purpose === "pro_subscription"
        ? await fetchProSubscription(client, userId, reference)
        : null;

    return res.status(200).json({
      message: "Payment status retrieved.",
      payment_status: status,
      provider,
      purpose: paymentRow.purpose,
      reference,
      subscription: subscription
        ? {
            amount_kobo: subscription.amount_kobo,
            currency: subscription.currency,
            provider: subscription.provider,
            reference: subscription.reference,
            status: subscription.status,
          }
        : null,
      user,
    });
  } catch (error) {
    if (transactionOpen) {
      await client.query("ROLLBACK");
    }

    const knownCode = String(error?.code || "").trim();

    if (knownCode === "PAY_PRO_VERIFY_TEMPORARY_ISSUE") {
      return sendPaymentError(
        res,
        502,
        ERROR_CODES.PRO_VERIFY_TEMPORARY_ISSUE,
        "Confirmation is taking longer than usual. Please try again.",
      );
    }

    if (knownCode === "PAY_PRO_VERIFY_UNAVAILABLE") {
      return sendPaymentError(
        res,
        500,
        ERROR_CODES.PRO_VERIFY_UNAVAILABLE,
        "We could not confirm payment right now. Please try again.",
      );
    }

    return sendPaymentError(
      res,
      500,
      ERROR_CODES.PRO_VERIFY_UNAVAILABLE,
      "We could not load payment status right now. Please try again.",
    );
  } finally {
    client.release();
  }
});

router.post("/webhooks/paystack", async (req, res) => {
  const secret = getPaystackWebhookSecret();
  const rawBody =
    typeof req.rawBody === "string"
      ? req.rawBody
      : Buffer.isBuffer(req.body)
        ? req.body.toString("utf8")
        : "";
  const signature = req.get("x-paystack-signature");

  if (!secret) {
    return res.status(503).json({
      code: ERROR_CODES.PRO_VERIFY_UNAVAILABLE,
      message: "Webhook secret is not configured.",
    });
  }

  if (!hasValidPaystackSignature(rawBody, signature, secret)) {
    return sendPaymentError(
      res,
      401,
      ERROR_CODES.PRO_WEBHOOK_INVALID_SIGNATURE,
      "Invalid webhook signature.",
    );
  }

  const payload = safeParseJson(rawBody);

  if (!payload || typeof payload !== "object") {
    return res.status(200).json({
      acknowledged: true,
      message: "Webhook payload ignored.",
    });
  }

  const event = String(payload.event || "")
    .trim()
    .toLowerCase();
  const data =
    payload.data && typeof payload.data === "object" ? payload.data : {};

  if (event !== "charge.success") {
    return res.status(200).json({
      acknowledged: true,
      message: "Webhook event ignored.",
    });
  }

  const reference = String(data.reference || "").trim();

  if (!isValidReference(reference)) {
    return res.status(200).json({
      acknowledged: true,
      message: "Webhook reference ignored.",
    });
  }

  const client = await pool.connect();
  let transactionOpen = false;

  try {
    await client.query("BEGIN");
    transactionOpen = true;

    const lockResult = await client.query(
      `SELECT *
       FROM payment_transactions
       WHERE reference = $1
       LIMIT 1
       FOR UPDATE`,
      [reference],
    );

    if (lockResult.rows.length === 0) {
      await client.query("COMMIT");
      transactionOpen = false;
      return res.status(200).json({
        acknowledged: true,
        message: "Webhook reference not found.",
      });
    }

    const paymentRow = lockResult.rows[0];

    if (
      String(paymentRow.status || "")
        .trim()
        .toLowerCase() === "paid"
    ) {
      await client.query("COMMIT");
      transactionOpen = false;
      return res.status(200).json({
        acknowledged: true,
        message: "Webhook already processed.",
      });
    }

    const isProPayment = paymentRow.purpose === "pro_subscription";
    const isStorePayment = isStorePurpose(paymentRow.purpose);
    const expectedAmountKobo = getExpectedAmountKobo(
      isStorePayment ? "store" : "pro",
    );
    const expectedCurrency = getExpectedCurrency(
      isStorePayment ? "store" : "pro",
    );
    const webhookAuditContext = buildPaystackAuditContext({
      amountKobo:
        data.amount_kobo !== undefined ? data.amount_kobo : data.amount,
      currency: data.currency,
      expectedAmountKobo,
      expectedCurrency,
      fees: data.fees,
      paidAt: data.paid_at,
      paystackStatus: data.status,
      reference: data.reference || reference,
      requestedAmount:
        data.requested_amount !== undefined
          ? data.requested_amount
          : data.requested_amount_kobo,
    });

    console.info("[payments][webhook][amount-audit]", webhookAuditContext);

    if (!isProPayment && !isStorePayment) {
      await client.query("COMMIT");
      transactionOpen = false;
      return res.status(200).json({
        acknowledged: true,
        message: "Webhook purpose ignored.",
      });
    }

    const webhookValidation = validateStrictPaymentDetails({
      actualAmountKobo:
        data.amount_kobo !== undefined ? data.amount_kobo : data.amount,
      actualCurrency: data.currency,
      expectedAmountKobo,
      expectedCurrency,
      expectedPurpose: isProPayment ? "pro_subscription" : isStorePurpose,
      paymentRow,
    });

    if (!webhookValidation.ok) {
      console.warn("[payments][webhook][validation-mismatch]", {
        details: webhookValidation.details,
        paystack: webhookAuditContext,
        reason: webhookValidation.reason,
        reference,
      });

      await markTransactionInvalid(client, {
        paymentRow,
        providerPayload: data,
        reason: webhookValidation.reason,
        validationDetails: webhookValidation.details,
      });

      await client.query("COMMIT");
      transactionOpen = false;

      return res.status(200).json({
        acknowledged: true,
        message: "Webhook payment validation failed.",
      });
    }

    let reconciled = null;

    if (isProPayment) {
      reconciled = await reconcileProActivation(client, {
        metadata: data,
        paidAt: data.paid_at || new Date().toISOString(),
        paymentRow,
        provider: "paystack",
        providerReference: data.reference || reference,
        reference,
      });
    } else if (isStorePayment) {
      reconciled = await reconcileStoreActivation(client, {
        metadata: data,
        paidAt: data.paid_at || new Date().toISOString(),
        paymentRow,
        providerReference: data.reference || reference,
        reference,
      });
    }

    await client.query("COMMIT");
    transactionOpen = false;

    if (reconciled?.status === "paid") {
      invalidatePublicReadCaches();

      if (reconciled.activatedNow) {
        queueStoreActivationPushNotification({
          storeId: reconciled.store?.id || reconciled.paymentRow?.store_id,
          userId: reconciled.userId,
        });
      }
    }

    return res.status(200).json({
      acknowledged: true,
      message: "Webhook processed.",
    });
  } catch {
    if (transactionOpen) {
      try {
        await client.query("ROLLBACK");
      } catch (rollbackError) {
        console.error("PAYSTACK WEBHOOK ROLLBACK ERROR:", rollbackError);
      }
    }

    return res.status(500).json({
      code: ERROR_CODES.PRO_VERIFY_UNAVAILABLE,
      message: "Webhook processing failed.",
    });
  } finally {
    client.release();
  }
});

router.post("/store-subscriptions/initialize", authMiddleware, (req, res) =>
  withUserPaymentLock(req.user?.id, () => startStoreCheckout(req, res)),
);

async function startStoreCheckout(req, res) {
  const userId = Number(req.user?.id);
  const requestedCallbackUrl = String(req.body?.callback_url || "").trim();
  // store_id is optional — omitted when the user does not yet own a store
  const rawStoreId = req.body?.store_id;
  const requestedStoreId =
    rawStoreId !== undefined && rawStoreId !== null && rawStoreId !== ""
      ? Number(rawStoreId)
      : null;
  const hasExplicitStoreId =
    requestedStoreId !== null && Number.isInteger(requestedStoreId);
  // mode defaults to "initial" for new users who have no store yet
  const rawMode = String(req.body?.mode || "")
    .trim()
    .toLowerCase();
  const mode = !hasExplicitStoreId
    ? "initial"
    : ["initial", "renewal"].includes(rawMode)
      ? rawMode
      : null;

  if (!Number.isInteger(userId)) {
    return sendPaymentError(
      res,
      401,
      ERROR_CODES.AUTH_SESSION_EXPIRED,
      "Your session has ended. Please sign in again.",
    );
  }

  if (!mode) {
    return sendPaymentError(
      res,
      400,
      ERROR_CODES.STORE_INIT_INVALID_INPUT,
      "We could not start store payment. Please check your details and try again.",
    );
  }

  const client = await pool.connect();

  try {
    let store = null;

    if (hasExplicitStoreId) {
      // Existing store — verify ownership
      const storeById = await client.query(
        `SELECT id, owner_id, subscription_status, subscription_expires_at
           FROM stores
           WHERE id = $1
           LIMIT 1`,
        [requestedStoreId],
      );

      if (storeById.rows.length === 0) {
        return sendPaymentError(
          res,
          404,
          ERROR_CODES.STORE_INIT_STORE_NOT_FOUND,
          "We could not find that store.",
        );
      }

      if (Number(storeById.rows[0].owner_id) !== userId) {
        return sendPaymentError(
          res,
          403,
          ERROR_CODES.STORE_INIT_NOT_OWNER,
          "Only the store owner can start this payment.",
        );
      }

      store = storeById.rows[0];
    } else {
      // New user — check if they already own a store (created via another path)
      const ownedStore = await fetchOwnedStoreForPayment(client, userId, null);
      if (ownedStore) {
        store = ownedStore;
      }
      // If still null the store will be created after successful payment verification
    }

    const purpose =
      mode === "renewal"
        ? "store_subscription_renewal"
        : "store_subscription_initial";
    const recent = await findRecentCheckout(client, {
      purposes: [purpose],
      storeId: store ? store.id : null,
      userId,
    });

    if (recent.paidRow) {
      // Paid but never confirmed: the app confirms it through /verify,
      // which runs every amount and ownership check.
      return res.status(409).json({
        code: "PAY_STORE_ALREADY_PAID",
        error: "Your earlier payment went through. Confirming it now.",
        message: "Your earlier payment went through. Confirming it now.",
        reference: recent.paidRow.reference,
        success: false,
      });
    }

    if (recent.reusableRow) {
      return res.status(201).json({
        amount_kobo: Number(recent.reusableRow.amount_kobo),
        authorization_url: recent.reusableRow.checkout_url,
        currency: recent.reusableRow.currency,
        message: "Continuing your unfinished checkout.",
        mode,
        payment_status: "initialized",
        provider: recent.reusableRow.provider,
        purpose,
        reference: recent.reusableRow.reference,
        requires_store_setup: !store,
        reused: true,
        store_id: store ? store.id : null,
      });
    }

    const reference = store
      ? buildStoreReference(store.id, mode)
      : `store_init_new_${userId}_${Date.now()}`;

    if (SHOULD_LOG_PAYSTACK_DEBUG) {
      console.log("[paystack][route][store-init] user_id:", userId);
      console.log(
        "[paystack][route][store-init] store_id:",
        store ? store.id : null,
      );
      console.log("[paystack][route][store-init] mode:", mode);
      console.log("[paystack][route][store-init] purpose:", purpose);
      console.log("[paystack][route][store-init] reference:", reference);
      console.log(
        "[paystack][route][store-init] requested_callback_url:",
        requestedCallbackUrl,
      );
    }

    const checkout = await initializeSubscriptionCheckout({
      amountKobo: getExpectedAmountKobo("store"),
      callbackUrl: isValidCallbackUrl(requestedCallbackUrl)
        ? requestedCallbackUrl
        : undefined,
      currency: getExpectedCurrency("store"),
      email: String(req.user?.email || "").trim() || "owner@neara.app",
      initErrorCode: "PAY_STORE_INIT_UNAVAILABLE",
      metadata: {
        callback_url: isValidCallbackUrl(requestedCallbackUrl)
          ? requestedCallbackUrl
          : payment.successUrl,
        mode,
        purpose,
        store_id: store ? store.id : null,
        user_id: userId,
      },
      name: String(req.user?.name || "").trim() || "Store Owner",
      planLabel: "store_monthly",
      reference,
      temporaryErrorCode: "PAY_STORE_INIT_TEMPORARY_ISSUE",
    });

    if (SHOULD_LOG_PAYSTACK_DEBUG) {
      console.log("[paystack][route][store-init] checkout response:", checkout);
      console.log(
        "[paystack][route][store-init] returning authorization_url:",
        Boolean(checkout.checkout_url),
      );
    }

    await client.query(
      `INSERT INTO payment_transactions (
           user_id,
           store_id,
           purpose,
           provider,
           reference,
           provider_reference,
           amount_kobo,
           currency,
           status,
           checkout_url,
           metadata
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'initialized', $9, $10)
         ON CONFLICT (reference)
         DO UPDATE SET
           store_id = EXCLUDED.store_id,
           purpose = EXCLUDED.purpose,
           provider_reference = EXCLUDED.provider_reference,
           status = EXCLUDED.status,
           checkout_url = EXCLUDED.checkout_url,
           metadata = EXCLUDED.metadata,
           updated_at = NOW()`,
      [
        userId,
        store ? store.id : null,
        purpose,
        checkout.provider,
        reference,
        checkout.provider_reference || reference,
        getExpectedAmountKobo("store"),
        getExpectedCurrency("store"),
        checkout.checkout_url,
        checkout.raw || {},
      ],
    );

    return res.status(201).json({
      amount_kobo: getExpectedAmountKobo("store"),
      authorization_url: checkout.checkout_url,
      currency: getExpectedCurrency("store"),
      message: "Store payment initialized.",
      mode,
      payment_status: "initialized",
      provider: checkout.provider,
      purpose,
      reference,
      requires_store_setup: !store,
      store_id: store ? store.id : null,
    });
  } catch (error) {
    const knownCode = String(error?.code || "").trim();

    if (knownCode === "PAY_STORE_INIT_UNAVAILABLE") {
      return sendPaymentError(
        res,
        422,
        ERROR_CODES.STORE_INIT_UNAVAILABLE,
        "We could not start store payment right now. Please try again.",
      );
    }

    if (knownCode === "PAY_STORE_INIT_TEMPORARY_ISSUE") {
      return sendPaymentError(
        res,
        502,
        ERROR_CODES.STORE_INIT_TEMPORARY_ISSUE,
        "Store payment is taking longer than usual. Please try again.",
      );
    }

    return sendPaymentError(
      res,
      500,
      ERROR_CODES.STORE_INIT_UNAVAILABLE,
      "Store payment is temporarily unavailable. Please try again shortly.",
    );
  } finally {
    client.release();
  }
}

router.post("/store-subscriptions/verify", authMiddleware, async (req, res) => {
  const userId = Number(req.user?.id);
  const reference = String(req.body?.reference || "").trim();

  if (SHOULD_LOG_PAYSTACK_DEBUG) {
    console.log("[paystack][route][store-verify] reference:", reference);
    console.log("[paystack][route][store-verify] user_id:", userId);
  }

  if (!Number.isInteger(userId)) {
    return sendPaymentError(
      res,
      401,
      ERROR_CODES.AUTH_SESSION_EXPIRED,
      "Your session has ended. Please sign in again.",
    );
  }

  if (!reference) {
    return sendPaymentError(
      res,
      400,
      ERROR_CODES.STORE_VERIFY_REFERENCE_REQUIRED,
      "We need your payment reference to continue.",
    );
  }

  if (!isValidReference(reference)) {
    return sendPaymentError(
      res,
      400,
      ERROR_CODES.STORE_VERIFY_REFERENCE_INVALID,
      "That payment reference is not valid. Please try again.",
    );
  }

  const client = await pool.connect();
  let transactionOpen = false;

  try {
    const paymentResult = await client.query(
      `SELECT *
       FROM payment_transactions
       WHERE reference = $1
         AND user_id = $2
       LIMIT 1`,
      [reference, userId],
    );

    if (paymentResult.rows.length === 0) {
      return sendPaymentError(
        res,
        404,
        ERROR_CODES.STORE_VERIFY_NOT_FOUND,
        "We could not find that store payment. Please start again.",
      );
    }

    const paymentRow = paymentResult.rows[0];

    if (!isStorePurpose(paymentRow.purpose)) {
      return sendPaymentError(
        res,
        409,
        ERROR_CODES.STORE_VERIFY_PURPOSE_MISMATCH,
        "That payment cannot update this store subscription. Please start again.",
      );
    }

    // store_id may be null for new users who paid before having a store
    const transactionStoreId = paymentRow.store_id
      ? Number(paymentRow.store_id)
      : null;
    let store = null;

    if (transactionStoreId) {
      store = await fetchOwnedStoreForPayment(
        client,
        userId,
        transactionStoreId,
      );

      if (!store) {
        return sendPaymentError(
          res,
          403,
          ERROR_CODES.STORE_VERIFY_NOT_OWNER,
          "Only the store owner can confirm this payment.",
        );
      }
    } else {
      // No store on the transaction yet — check if one was created between init and verify
      store = await fetchOwnedStoreForPayment(client, userId, null);
      // If still null a skeleton store will be created below after payment is confirmed
    }

    let alreadyPaidNeedsSetup = false;

    if (paymentRow.status === "paid" && !store) {
      // Confirmed earlier (e.g. by the webhook) but no store exists yet.
      await client.query("BEGIN");
      try {
        const created = await createStoreForPaidTransaction(client, {
          reference,
          userId,
        });
        await client.query("COMMIT");
        store = created.store;
        alreadyPaidNeedsSetup = true;
      } catch (createError) {
        await client.query("ROLLBACK").catch(() => {});
        throw createError;
      }
    }

    if (paymentRow.status === "paid") {
      return res.status(200).json({
        data: {
          payment_status: "paid",
          provider: paymentRow.provider || payment.provider,
          purpose: paymentRow.purpose,
          reference,
          requires_store_setup: alreadyPaidNeedsSetup || storeNeedsSetup(store),
          store: store
            ? {
                id: store.id,
                subscription_expires_at: store.subscription_expires_at,
                subscription_status: store.subscription_status,
              }
            : null,
        },
        message: "Store payment already confirmed.",
        payment_status: "paid",
        provider: paymentRow.provider || payment.provider,
        purpose: paymentRow.purpose,
        reference,
        requires_store_setup: alreadyPaidNeedsSetup || storeNeedsSetup(store),
        status: "success",
        store: store
          ? {
              id: store.id,
              subscription_expires_at: store.subscription_expires_at,
              subscription_status: store.subscription_status,
            }
          : null,
        success: true,
      });
    }

    const verified = await verifySubscriptionPayment(reference, {
      temporaryErrorCode: "PAY_STORE_VERIFY_TEMPORARY_ISSUE",
      unavailableErrorCode: "PAY_STORE_VERIFY_UNAVAILABLE",
    });

    if (SHOULD_LOG_PAYSTACK_DEBUG) {
      console.log(
        "[paystack][route][store-verify] paystack status:",
        verified.raw?.status || verified.status,
      );
      console.log(
        "[paystack][route][store-verify] amount returned:",
        verified.amount_kobo,
      );
      console.log(
        "[paystack][route][store-verify] backend verification result:",
        verified.status,
      );
    }

    const expectedAmountKobo = getExpectedAmountKobo("store");
    const expectedCurrency = getExpectedCurrency("store");
    const storeAuditContext = buildPaystackAuditContext({
      amountKobo: verified.amount_kobo,
      currency: verified.currency,
      expectedAmountKobo,
      expectedCurrency,
      fees: verified.raw?.fees,
      paidAt: verified.paid_at || verified.raw?.paid_at,
      paystackStatus: verified.raw?.status,
      reference: verified.provider_reference || reference,
      requestedAmount:
        verified.raw?.requested_amount !== undefined
          ? verified.raw?.requested_amount
          : verified.raw?.requested_amount_kobo,
    });

    console.info("[payments][store-verify][amount-audit]", {
      ...storeAuditContext,
      user_id: userId,
    });

    if (verified.status === "pending") {
      if (SHOULD_LOG_PAYSTACK_DEBUG) {
        console.log(
          "[paystack][route][store-verify] redirect decision:",
          "stay_on_payment",
        );
      }

      console.info("[payments][store-verify][route-decision]", {
        activation_result: "pending",
        purpose: paymentRow.purpose,
        reference,
      });
      return sendPaymentError(
        res,
        422,
        ERROR_CODES.STORE_VERIFY_PENDING,
        "Your payment is still processing.",
        {
          paymentStatus: "pending",
        },
      );
    }

    if (verified.status !== "success") {
      await client.query(
        `UPDATE payment_transactions
         SET status = 'failed',
             metadata = COALESCE(metadata, '{}'::jsonb) || $2::jsonb,
             updated_at = NOW()
         WHERE reference = $1`,
        [reference, verified.raw || {}],
      );

      console.info("[payments][store-verify][route-decision]", {
        activation_result: "failed",
        purpose: paymentRow.purpose,
        reference,
      });

      if (SHOULD_LOG_PAYSTACK_DEBUG) {
        console.log(
          "[paystack][route][store-verify] redirect decision:",
          "stay_on_payment",
        );
      }

      return sendPaymentError(
        res,
        422,
        ERROR_CODES.STORE_VERIFY_NOT_SUCCESSFUL,
        "Payment was not completed. Please try again.",
      );
    }

    const storeValidation = validateStrictPaymentDetails({
      actualAmountKobo: verified.amount_kobo,
      actualCurrency: verified.currency,
      expectedAmountKobo,
      expectedCurrency,
      expectedPurpose: isStorePurpose,
      paymentRow,
    });

    if (!storeValidation.ok) {
      console.warn("[payments][store-verify][validation-mismatch]", {
        details: storeValidation.details,
        paystack: storeAuditContext,
        reason: storeValidation.reason,
        reference,
        user_id: userId,
      });

      await markTransactionInvalid(client, {
        paymentRow,
        providerPayload: verified.raw || {},
        reason: storeValidation.reason,
        validationDetails: storeValidation.details,
      });

      if (SHOULD_LOG_PAYSTACK_DEBUG) {
        console.log(
          "[paystack][route][store-verify] redirect decision:",
          "stay_on_payment",
        );
      }

      const validationFailure = buildValidationFailureResponse(
        "store",
        storeValidation.reason,
      );

      return sendPaymentError(
        res,
        422,
        validationFailure.code,
        validationFailure.message,
      );
    }

    await client.query("BEGIN");
    transactionOpen = true;

    const paidUpdateResult = await client.query(
      `UPDATE payment_transactions
       SET status = 'paid',
           provider_reference = COALESCE($4, provider_reference, reference),
           paid_at = $2,
           verified_at = NOW(),
           metadata = COALESCE(metadata, '{}'::jsonb) || $3::jsonb,
           updated_at = NOW()
       WHERE reference = $1
         AND status <> 'paid'`,
      [
        reference,
        verified.paid_at,
        verified.raw || {},
        verified.provider_reference || reference,
      ],
    );

    let requiresStoreSetup = false;
    let nextStore = store;

    if (paidUpdateResult.rowCount > 0) {
      if (store) {
        // Existing store — activate / extend subscription
        const activatedStore = await activateStoreSubscription(
          client,
          store.id,
        );

        if (activatedStore) {
          nextStore = activatedStore;
        }

        // Stamp the store_id on the transaction in case it was null at init time
        await client.query(
          `UPDATE payment_transactions SET store_id = $2 WHERE reference = $1 AND store_id IS NULL`,
          [reference, store.id],
        );
      } else {
        // New owner: create their store now that payment is confirmed.
        const created = await createStoreForPaidTransaction(client, {
          reference,
          userId,
        });
        nextStore = created.store;
        requiresStoreSetup = created.created || storeNeedsSetup(created.store);
      }
    }

    await client.query("COMMIT");
    transactionOpen = false;

    if (paidUpdateResult.rowCount > 0) {
      queueStoreActivationPushNotification({
        storeId: nextStore?.id,
        userId,
      });
    }

    invalidatePublicReadCaches();

    console.info("[payments][store-verify][route-decision]", {
      activation_result: "activated",
      purpose: paymentRow.purpose,
      reference,
      route_decision: requiresStoreSetup ? "store_setup" : "home",
      store_id: nextStore?.id || null,
    });

    if (SHOULD_LOG_PAYSTACK_DEBUG) {
      console.log(
        "[paystack][route][store-verify] redirect decision:",
        requiresStoreSetup
          ? nextStore?.id
            ? `/store/edit?store=${nextStore.id}&setup=1`
            : "/store/edit?setup=1"
          : nextStore?.id
            ? `/store/${nextStore.id}`
            : "/(tabs)/home",
      );
    }

    return res.status(200).json({
      data: {
        payment_status: "paid",
        provider: verified.provider,
        purpose: paymentRow.purpose,
        reference,
        requires_store_setup: requiresStoreSetup,
        store: nextStore
          ? {
              id: nextStore.id,
              subscription_expires_at: nextStore.subscription_expires_at,
              subscription_status: nextStore.subscription_status,
            }
          : null,
      },
      message: requiresStoreSetup
        ? "Store subscription activated. Please complete your store setup."
        : "Store subscription activated.",
      payment_status: "paid",
      provider: verified.provider,
      purpose: paymentRow.purpose,
      reference,
      requires_store_setup: requiresStoreSetup,
      status: "success",
      store: nextStore
        ? {
            id: nextStore.id,
            subscription_expires_at: nextStore.subscription_expires_at,
            subscription_status: nextStore.subscription_status,
          }
        : null,
      success: true,
    });
  } catch (error) {
    if (transactionOpen) {
      await client.query("ROLLBACK");
    }

    const knownCode = String(error?.code || "").trim();

    if (knownCode === "PAY_STORE_VERIFY_TEMPORARY_ISSUE") {
      return sendPaymentError(
        res,
        502,
        ERROR_CODES.STORE_VERIFY_TEMPORARY_ISSUE,
        "Confirmation is taking longer than usual. Please try again.",
      );
    }

    if (knownCode === "PAY_STORE_VERIFY_UNAVAILABLE") {
      return sendPaymentError(
        res,
        500,
        ERROR_CODES.STORE_VERIFY_UNAVAILABLE,
        "We could not confirm payment right now. Please try again.",
      );
    }

    return sendPaymentError(
      res,
      500,
      ERROR_CODES.STORE_VERIFY_UNAVAILABLE,
      "We could not confirm payment right now. Please try again.",
    );
  } finally {
    client.release();
  }
});

// Compatibility alias for older clients. New clients should use /store-subscriptions/verify.
router.post("/store-subscriptions/renew", authMiddleware, async (req, res) => {
  const userId = Number(req.user?.id);
  const reference = String(req.body?.reference || "").trim();

  if (!Number.isInteger(userId)) {
    return sendPaymentError(
      res,
      401,
      ERROR_CODES.AUTH_SESSION_EXPIRED,
      "Your session has ended. Please sign in again.",
    );
  }

  if (!reference || !isValidReference(reference)) {
    return sendPaymentError(
      res,
      400,
      ERROR_CODES.STORE_VERIFY_REFERENCE_REQUIRED,
      "We need your payment reference to continue.",
    );
  }

  const client = await pool.connect();

  try {
    const paymentRowResult = await client.query(
      `SELECT store_id, purpose, status
       FROM payment_transactions
       WHERE reference = $1
         AND user_id = $2
       LIMIT 1`,
      [reference, userId],
    );

    if (paymentRowResult.rows.length === 0) {
      return sendPaymentError(
        res,
        404,
        ERROR_CODES.STORE_VERIFY_NOT_FOUND,
        "We could not find that store payment. Please start again.",
      );
    }

    const paymentRow = paymentRowResult.rows[0];

    if (!isStorePurpose(paymentRow.purpose) || paymentRow.status !== "paid") {
      return sendPaymentError(
        res,
        409,
        ERROR_CODES.STORE_VERIFY_PURPOSE_MISMATCH,
        "That payment cannot update this store subscription. Please start again.",
      );
    }

    const store = await fetchOwnedStoreForPayment(
      client,
      userId,
      Number(paymentRow.store_id),
    );

    if (!store) {
      return sendPaymentError(
        res,
        403,
        ERROR_CODES.STORE_VERIFY_NOT_OWNER,
        "Only the store owner can confirm this payment.",
      );
    }

    const activatedStore = await activateStoreSubscription(client, store.id);
    invalidatePublicReadCaches();

    return res.status(200).json({
      message: "Store subscription renewed for 1 month.",
      reference,
      store_id: store.id,
      subscription_expires_at:
        activatedStore?.subscription_expires_at ||
        store.subscription_expires_at,
      subscription_status: activatedStore?.subscription_status || "active",
    });
  } catch {
    return sendPaymentError(
      res,
      500,
      ERROR_CODES.STORE_VERIFY_UNAVAILABLE,
      "We could not confirm payment right now. Please try again.",
    );
  } finally {
    client.release();
  }
});

module.exports = router;
