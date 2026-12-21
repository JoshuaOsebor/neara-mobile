const { email: emailConfig } = require("../config/env");

const BREVO_SEND_URL = "https://api.brevo.com/v3/smtp/email";
const EMAIL_TIMEOUT_MS = 10000;

function isEmailConfigured() {
  return Boolean(emailConfig.apiKey && emailConfig.fromAddress);
}

/**
 * Sends one email through Brevo's HTTP API (Render's free plan blocks normal
 * SMTP). Throws when Brevo refuses it; never logs the message content.
 */
async function sendEmail({ html, subject, text, to }) {
  if (!isEmailConfigured()) {
    throw new Error("Email is not configured.");
  }

  const response = await fetch(BREVO_SEND_URL, {
    body: JSON.stringify({
      htmlContent: html,
      sender: { email: emailConfig.fromAddress, name: emailConfig.fromName },
      subject,
      textContent: text,
      to: [{ email: to }],
    }),
    headers: {
      "Content-Type": "application/json",
      accept: "application/json",
      "api-key": emailConfig.apiKey,
    },
    method: "POST",
    signal: AbortSignal.timeout(EMAIL_TIMEOUT_MS),
  });

  if (!response.ok) {
    throw new Error(`Email provider refused the message (${response.status}).`);
  }
}

function sendPasswordResetEmail({ code, minutes, to }) {
  return sendEmail({
    html: `<div style="font-family:-apple-system,Segoe UI,Arial,sans-serif;max-width:440px;margin:0 auto;padding:24px;color:#0b1220">
  <h2 style="margin:0 0 12px">Reset your Neara password</h2>
  <p style="margin:0 0 16px">Enter this code in the app:</p>
  <p style="font-size:32px;font-weight:700;letter-spacing:8px;margin:0 0 16px">${code}</p>
  <p style="margin:0 0 8px">It works for ${minutes} minutes.</p>
  <p style="margin:0;color:#5b6b85">If you didn't ask for this, ignore this email. Your password stays the same. Never share this code with anyone.</p>
</div>`,
    subject: "Your Neara password reset code",
    text: `Your Neara password reset code is ${code}. It works for ${minutes} minutes.\n\nIf you didn't ask for this, ignore this email. Never share this code with anyone.`,
    to,
  });
}

module.exports = { isEmailConfigured, sendPasswordResetEmail };
