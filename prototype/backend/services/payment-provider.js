const { payment } = require("../config/env");

function buildPaymentError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function initializeSubscriptionCheckout({
  amountKobo,
  callbackUrl,
  currency,
  email,
  initErrorCode = "PAY_PRO_INIT_CANNOT_START",
  name,
  planCode,
  planLabel = "pro_monthly",
  reference,
  temporaryErrorCode = "PAY_PRO_INIT_TEMPORARY_ISSUE",
  metadata,
}) {
  if (payment.provider !== "paystack") {
    throw buildPaymentError(
      initErrorCode,
      `Unsupported payment provider configured: ${payment.provider}. Expected 'paystack'.`,
    );
  }

  if (!payment.paystackSecretKey) {
    throw buildPaymentError(
      initErrorCode,
      "PAYSTACK_SECRET_KEY is not configured",
    );
  }

  let response;

  try {
    response = await fetch("https://api.paystack.co/transaction/initialize", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${payment.paystackSecretKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        amount: Number.isFinite(Number(amountKobo))
          ? Number(amountKobo)
          : payment.amountKobo,
        callback_url: callbackUrl || payment.successUrl,
        channels: ["card", "bank", "ussd", "bank_transfer"],
        currency: currency || payment.currency,
        email,
        metadata: {
          ...metadata,
          custom_fields: [
            {
              display_name: "Neara Plan",
              variable_name: "neara_plan",
              value: planLabel,
            },
            {
              display_name: "Customer Name",
              variable_name: "customer_name",
              value: name || email,
            },
          ],
        },
        plan: planCode || payment.paystackPlanCode || undefined,
        reference,
      }),
    });
  } catch {
    throw buildPaymentError(
      temporaryErrorCode,
      "Payment provider is temporarily unavailable",
    );
  }

  const payload = await response.json();

  if (!response.ok || !payload?.status || !payload?.data?.authorization_url) {
    throw buildPaymentError(
      initErrorCode,
      payload?.message || "Could not initialize Paystack checkout",
    );
  }

  return {
    checkout_url: payload.data.authorization_url,
    provider: "paystack",
    provider_reference: payload.data.reference || reference,
    raw: payload.data,
  };
}

async function verifySubscriptionPayment(
  reference,
  options = {
    temporaryErrorCode: "PAY_PRO_VERIFY_TEMPORARY_ISSUE",
    unavailableErrorCode: "PAY_PRO_VERIFY_UNAVAILABLE",
  },
) {
  const temporaryErrorCode =
    options?.temporaryErrorCode || "PAY_PRO_VERIFY_TEMPORARY_ISSUE";
  const unavailableErrorCode =
    options?.unavailableErrorCode || "PAY_PRO_VERIFY_UNAVAILABLE";

  if (payment.provider !== "paystack") {
    throw buildPaymentError(
      unavailableErrorCode,
      `Unsupported payment provider configured: ${payment.provider}. Expected 'paystack'.`,
    );
  }

  if (!payment.paystackSecretKey) {
    throw buildPaymentError(
      unavailableErrorCode,
      "PAYSTACK_SECRET_KEY is not configured",
    );
  }

  let response;

  try {
    response = await fetch(
      `https://api.paystack.co/transaction/verify/${encodeURIComponent(reference)}`,
      {
        headers: {
          Authorization: `Bearer ${payment.paystackSecretKey}`,
        },
      },
    );
  } catch {
    throw buildPaymentError(
      temporaryErrorCode,
      "Payment provider is temporarily unavailable",
    );
  }

  const payload = await response.json();

  if (!response.ok || !payload?.status || !payload?.data) {
    throw buildPaymentError(
      temporaryErrorCode,
      payload?.message || "Could not verify Paystack payment",
    );
  }

  const providerStatus = String(payload.data.status || "")
    .trim()
    .toLowerCase();
  const verifiedAmountKobo = Number(
    payload.data.amount_kobo !== undefined
      ? payload.data.amount_kobo
      : payload.data.amount,
  );

  if (providerStatus !== "success") {
    const pendingStatuses = new Set([
      "ongoing",
      "pending",
      "processing",
      "queued",
      "initiated",
      "in_progress",
      "inprogress",
    ]);
    const failedStatuses = new Set([
      "abandoned",
      "cancelled",
      "canceled",
      "declined",
      "failed",
      "reversed",
    ]);

    return {
      amount_kobo: verifiedAmountKobo,
      currency: String(payload.data.currency || "")
        .trim()
        .toUpperCase(),
      paid_at: null,
      provider: "paystack",
      provider_reference: payload.data.reference || reference,
      raw: payload.data,
      status: failedStatuses.has(providerStatus)
        ? "failed"
        : pendingStatuses.has(providerStatus)
          ? "pending"
          : "pending",
    };
  }

  return {
    amount_kobo: verifiedAmountKobo,
    currency: String(payload.data.currency || "")
      .trim()
      .toUpperCase(),
    paid_at: payload.data.paid_at || new Date().toISOString(),
    provider: "paystack",
    provider_reference: payload.data.reference || reference,
    raw: payload.data,
    status: "success",
  };
}

module.exports = {
  initializeSubscriptionCheckout,
  verifySubscriptionPayment,
};
