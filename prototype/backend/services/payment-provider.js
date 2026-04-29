const { payment } = require("../config/env");

function buildPaymentError(code, message) {
  const error = new Error(message);
  error.code = code;
  return error;
}

async function initializeSubscriptionCheckout({
  email,
  name,
  reference,
  metadata,
}) {
  if (payment.provider !== "paystack") {
    throw buildPaymentError(
      "PAY_PRO_INIT_CANNOT_START",
      `Unsupported payment provider configured: ${payment.provider}. Expected 'paystack'.`,
    );
  }

  if (!payment.paystackSecretKey) {
    throw buildPaymentError(
      "PAY_PRO_INIT_CANNOT_START",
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
        amount: payment.amountKobo,
        callback_url: payment.successUrl,
        channels: ["card", "bank", "ussd", "bank_transfer"],
        currency: payment.currency,
        email,
        metadata: {
          ...metadata,
          custom_fields: [
            {
              display_name: "Neara Plan",
              variable_name: "neara_plan",
              value: "pro_monthly",
            },
            {
              display_name: "Customer Name",
              variable_name: "customer_name",
              value: name || email,
            },
          ],
        },
        plan: payment.paystackPlanCode || undefined,
        reference,
      }),
    });
  } catch {
    throw buildPaymentError(
      "PAY_PRO_INIT_TEMPORARY_ISSUE",
      "Payment provider is temporarily unavailable",
    );
  }

  const payload = await response.json();

  if (!response.ok || !payload?.status || !payload?.data?.authorization_url) {
    throw buildPaymentError(
      "PAY_PRO_INIT_CANNOT_START",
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

async function verifySubscriptionPayment(reference) {
  if (payment.provider !== "paystack") {
    throw buildPaymentError(
      "PAY_PRO_VERIFY_UNAVAILABLE",
      `Unsupported payment provider configured: ${payment.provider}. Expected 'paystack'.`,
    );
  }

  if (!payment.paystackSecretKey) {
    throw buildPaymentError(
      "PAY_PRO_VERIFY_UNAVAILABLE",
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
      "PAY_PRO_VERIFY_TEMPORARY_ISSUE",
      "Payment provider is temporarily unavailable",
    );
  }

  const payload = await response.json();

  if (!response.ok || !payload?.status || !payload?.data) {
    throw buildPaymentError(
      "PAY_PRO_VERIFY_TEMPORARY_ISSUE",
      payload?.message || "Could not verify Paystack payment",
    );
  }

  const providerStatus = String(payload.data.status || "")
    .trim()
    .toLowerCase();

  if (providerStatus !== "success") {
    const pendingStatuses = new Set(["ongoing", "pending", "processing", "queued"]);

    return {
      paid_at: null,
      provider: "paystack",
      provider_reference: payload.data.reference || reference,
      raw: payload.data,
      status: pendingStatuses.has(providerStatus) ? "pending" : "failed",
    };
  }

  return {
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
