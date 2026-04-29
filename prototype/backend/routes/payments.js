const express = require("express");

const pool = require("../config/db");
const { payment } = require("../config/env");
const authMiddleware = require("../middleware/authMiddleware");
const {
  initializeSubscriptionCheckout,
  verifySubscriptionPayment,
} = require("../services/payment-provider");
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
  PRO_VERIFY_TEMPORARY_ISSUE: "PAY_PRO_VERIFY_TEMPORARY_ISSUE",
  PRO_VERIFY_UNAVAILABLE: "PAY_PRO_VERIFY_UNAVAILABLE",
};

function sendPaymentError(res, status, code, message) {
  return res.status(status).json({ code, message });
}

function isValidReference(reference) {
  return /^[A-Za-z0-9_-]{8,128}$/.test(reference);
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

function buildReference(userId) {
  return `neara_pro_${userId}_${Date.now()}`;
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

router.get("/config", authMiddleware, async (req, res) => {
  return res.json({
    amount_kobo: payment.amountKobo,
    currency: payment.currency,
    interval: "month",
    plan_code: payment.paystackPlanCode || null,
    provider: payment.provider,
  });
});

router.post("/subscriptions/initialize", authMiddleware, async (req, res) => {
  const userId = Number(req.user?.id);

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

    const reference = buildReference(userId);
    const checkout = await initializeSubscriptionCheckout({
      email: user.email,
      metadata: {
        plan: "pro_monthly",
        user_id: userId,
      },
      name: user.name,
      reference,
    });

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
        payment.amountKobo,
        payment.currency,
        "initialized",
        checkout.checkout_url,
        checkout.raw || {},
      ],
    );

    return res.status(201).json({
      amount_kobo: payment.amountKobo,
      authorization_url: checkout.checkout_url,
      currency: payment.currency,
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
});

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
          currency: currentSubscription?.currency || payment.currency,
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

    if (verified.status === "pending") {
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

      return sendPaymentError(
        res,
        422,
        ERROR_CODES.PRO_VERIFY_NOT_SUCCESSFUL,
        "Payment was not completed. Please try again.",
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
            currentSubscription?.amount_kobo || Number(payment.amountKobo),
          currency: currentSubscription?.currency || payment.currency,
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
        payment.amountKobo,
        payment.currency,
        verified.raw || {},
      ],
    );

    const userUpdateResult = await syncProRole(client, userId);
    await client.query("COMMIT");
    transactionOpen = false;

    return res.json({
      message: "Pro subscription activated.",
      payment_status: "paid",
      purpose: "pro_subscription",
      subscription: {
        amount_kobo: payment.amountKobo,
        currency: payment.currency,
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

// Renew an existing store's monthly subscription.
// This route now requires a previously verified payment transaction reference.
router.post("/store-subscriptions/renew", authMiddleware, async (req, res) => {
  const userId = Number(req.user?.id);
  const reference = String(req.body?.reference || "").trim();

  if (!Number.isInteger(userId)) {
    return res.status(401).json({ message: "Invalid user session" });
  }

  if (!reference) {
    return res.status(400).json({
      message: "Payment reference is required for store subscription renewal.",
    });
  }

  const client = await pool.connect();

  try {
    const storeResult = await client.query(
      `SELECT id, subscription_status, subscription_expires_at
       FROM stores WHERE owner_id = $1 LIMIT 1`,
      [userId],
    );

    if (storeResult.rows.length === 0) {
      return res
        .status(404)
        .json({ message: "No store found for your account." });
    }

    const store = storeResult.rows[0];

    const verifiedPaymentResult = await client.query(
      `SELECT id
       FROM payment_transactions
       WHERE reference = $1
         AND user_id = $2
         AND store_id = $3
         AND purpose = 'store_subscription_renewal'
         AND status = 'paid'
       LIMIT 1`,
      [reference, userId, store.id],
    );

    if (verifiedPaymentResult.rows.length === 0) {
      return res.status(409).json({
        message:
          "No verified store renewal payment was found for this reference.",
      });
    }

    // Extend from now (or from current expiry if still active) by 1 month.
    const baseTime =
      store.subscription_status === "active" &&
      store.subscription_expires_at &&
      new Date(store.subscription_expires_at) > new Date()
        ? "subscription_expires_at"
        : "NOW()";

    await client.query(
      `UPDATE stores
       SET subscription_status     = 'active',
           subscription_expires_at = ${
             baseTime === "subscription_expires_at"
               ? "subscription_expires_at + INTERVAL '1 month'"
               : "NOW() + INTERVAL '1 month'"
           }
       WHERE id = $1`,
      [store.id],
    );

    invalidatePublicReadCaches();

    return res.json({
      message: "Store subscription renewed for 1 month.",
      reference,
      store_id: store.id,
      subscription_status: "active",
    });
  } catch (error) {
    return res.status(500).json({
      message: error?.message || "Could not renew store subscription.",
    });
  } finally {
    client.release();
  }
});

module.exports = router;
