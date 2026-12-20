// Authentication middleware
// - Verifies a Bearer JWT on incoming requests
// - Rejects tokens issued before the account's last password change (so a
//   password change signs out every other device) or for deleted accounts
// - Attaches decoded user payload to `req.user` when valid
const pool = require("../config/db");
const { sendError } = require("../utils/apiResponse");
const { verifyUserToken } = require("../config/jwt");

function notAuthenticated(res) {
  return sendError(res, 401, "Not authenticated", {
    message: "Not authenticated",
  });
}

/**
 * Returns true when the decoded token still belongs to a live session:
 * the user exists and the token was issued after the last password change.
 */
async function isTokenSessionValid(decoded) {
  const userId = Number(decoded?.id);

  if (!Number.isInteger(userId) || userId <= 0) {
    return false;
  }

  const { rows } = await pool.query(
    `SELECT password_changed_at FROM users WHERE id = $1 LIMIT 1`,
    [userId],
  );

  if (rows.length === 0) {
    return false;
  }

  const changedAt = rows[0].password_changed_at;

  if (!changedAt) {
    return true;
  }

  const issuedAtSeconds = Number(decoded.iat);
  const changedAtSeconds = Math.floor(new Date(changedAt).getTime() / 1000);

  return Number.isFinite(issuedAtSeconds) && issuedAtSeconds >= changedAtSeconds;
}

const authMiddleware = async (req, res, next) => {
  // Expect Authorization header in format: "Bearer <token>"
  const authHeader = String(req.headers.authorization || "");
  const [scheme, token] = authHeader.split(" ");

  if (!token || String(scheme).toLowerCase() !== "bearer") {
    return notAuthenticated(res);
  }

  let decoded;

  try {
    decoded = verifyUserToken(token);
  } catch {
    // invalid or expired token
    return notAuthenticated(res);
  }

  try {
    if (!(await isTokenSessionValid(decoded))) {
      return notAuthenticated(res);
    }
  } catch (error) {
    console.error("auth session check failed", error?.message || error);
    return sendError(res, 503, "Please try again in a moment.", {
      message: "Please try again in a moment.",
    });
  }

  // Make user info available to downstream handlers
  req.user = decoded;
  return next();
};

module.exports = authMiddleware;
module.exports.isTokenSessionValid = isTokenSessionValid;
