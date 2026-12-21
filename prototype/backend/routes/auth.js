// Authentication routes
// - `/signup` creates new users
// - `/login` authenticates and returns a JWT
// - `/me` returns the authenticated user's details
// - Subscription expiry is enforced on every login and /me request
const crypto = require("crypto");
const express = require("express");
const bcrypt = require("bcrypt");
const rateLimit = require("express-rate-limit");
const authMiddleware = require("../middleware/authMiddleware");
const { getJwtSecretOrThrow, signUserToken } = require("../config/jwt");
const {
  logRouteFailure,
  logRouteHit,
  logRouteSuccess,
  sendError,
  sendSuccess,
} = require("../utils/apiResponse");
const { auth: AUTH_MESSAGES } = require("../config/messages.json");
const cloudinary = require("../config/cloudinary");
const {
  isEmailConfigured,
  sendPasswordResetEmail,
} = require("../services/email");
const { disconnectUserSockets } = require("../services/socket-server");
const { invalidatePublicReadCaches } = require("../utils/publicRouteCaches");
const { checkAndExpireProSubscription } = require("../utils/subscriptionUtils");

const router = express.Router();
const pool = require("../config/db");
const ROLE_USER = "user";
const ROLE_PRO = "pro";
const ROLE_STORE_OWNER = "store_owner";
const ROLE_ORDER = Object.freeze([ROLE_USER, ROLE_PRO, ROLE_STORE_OWNER]);
const AUTH_BCRYPT_ROUNDS = 12;
// Keeps full email addresses out of the server logs ("jo***@gmail.com").
function maskEmail(value) {
  const [name, domain] = String(value || "").split("@");
  return domain ? `${name.slice(0, 2)}***@${domain}` : "";
}

const EXISTING_ACCOUNT_MESSAGE = AUTH_MESSAGES.signup.emailExists;
const authReadLimiter = rateLimit({
  windowMs: 60 * 1000,
  max: 60,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many authentication requests, please try again later.",
  },
});
const authWriteLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 25,
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    message: "Too many signup or login attempts, please try again later.",
  },
});

function normalizeEmail(value) {
  return String(value || "")
    .trim()
    .toLowerCase();
}

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || "").trim());
}

function hasMinPasswordLength(value, minimumLength = 6) {
  return String(value || "").length >= minimumLength;
}

function normalizeNullableText(value) {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}




function normalizeUserRoles(rawRoles, extraRoles = []) {
  const values = [
    ...(Array.isArray(rawRoles) ? rawRoles : []),
    ...(Array.isArray(extraRoles) ? extraRoles : []),
  ];
  const seenRoles = new Set();

  for (const role of values) {
    if (typeof role !== "string") {
      continue;
    }

    const normalizedRole = role.trim().toLowerCase();

    if (!ROLE_ORDER.includes(normalizedRole)) {
      continue;
    }

    seenRoles.add(normalizedRole);
  }

  seenRoles.add(ROLE_USER);

  return ROLE_ORDER.filter((role) => seenRoles.has(role));
}

function rolesEqual(leftRoles, rightRoles) {
  const left = normalizeUserRoles(leftRoles);
  const right = normalizeUserRoles(rightRoles);

  if (left.length !== right.length) {
    return false;
  }

  return left.every((role, index) => role === right[index]);
}

function deriveUserRoles(user) {
  return normalizeUserRoles(user?.roles, [
    user?.premium_status ? ROLE_PRO : null,
    user?.has_store_owner_role || user?.primary_store_id
      ? ROLE_STORE_OWNER
      : null,
  ]);
}

function buildPublicUser(user, proExpired = false) {
  const roles = deriveUserRoles(user);
  const isStoreOwner = roles.includes(ROLE_STORE_OWNER);
  const isPro = roles.includes(ROLE_PRO);

  return {
    id: user.id,
    name: user.name,
    email: user.email,
    phone_number: user.phone_number ?? null,
    is_admin: Boolean(user.is_admin),
    premium: isPro,
    premium_status: isPro,
    messages_sent_count: Number(user.messages_sent_count ?? 0),
    premium_expires_at: user.premium_expires_at ?? null,
    pro_expired: Boolean(proExpired),
    roles,
    is_store_owner: isStoreOwner,
    primary_store_id: user.primary_store_id ?? null,
    created_at: user.created_at,
  };
}

function buildSignedUserToken(user) {
  return signUserToken(user);
}


function getPublicUserSelectClause(alias = "u") {
  return `
    ${alias}.id,
    ${alias}.name,
    ${alias}.email,
    ${alias}.phone_number,
    ${alias}.is_admin,
    ${alias}.premium_status,
      ${alias}.premium_expires_at,
    (
      SELECT COUNT(*)::INT
      FROM messages sent_messages
      JOIN conversations sent_conversations
        ON sent_conversations.id = sent_messages.conversation_id
      WHERE sent_messages.sender_id = ${alias}.id
        AND sent_conversations.user_id = ${alias}.id
    ) AS messages_sent_count,
    ${alias}.roles,
    ${alias}.created_at,
    EXISTS (
      SELECT 1
      FROM stores owner_store
      WHERE owner_store.owner_id = ${alias}.id
    ) AS has_store_owner_role,
    (
      SELECT owner_store.id
      FROM stores owner_store
      WHERE owner_store.owner_id = ${alias}.id
      ORDER BY owner_store.created_at ASC, owner_store.id ASC
      LIMIT 1
    ) AS primary_store_id
  `;
}

async function fetchPublicUserById(client, userId) {
  const { rows } = await client.query(
    `
      SELECT ${getPublicUserSelectClause("u")}
      FROM users u
      WHERE u.id = $1
      LIMIT 1
    `,
    [userId],
  );

  return rows[0] || null;
}

async function syncUserRoles(client, userId, extraRoles = []) {
  const currentUser = await fetchPublicUserById(client, userId);

  if (!currentUser) {
    return null;
  }

  const nextRoles = normalizeUserRoles(
    deriveUserRoles(currentUser),
    extraRoles,
  );

  if (!rolesEqual(currentUser.roles, nextRoles)) {
    await client.query(
      `
        UPDATE users
        SET roles = $2
        WHERE id = $1
      `,
      [userId, nextRoles],
    );
  }

  return {
    ...currentUser,
    roles: nextRoles,
  };
}

async function ensureUserRoles(client, user, extraRoles = []) {
  if (!user) {
    return null;
  }

  const nextRoles = normalizeUserRoles(deriveUserRoles(user), extraRoles);

  if (!rolesEqual(user.roles, nextRoles)) {
    await client.query(
      `
        UPDATE users
        SET roles = $2
        WHERE id = $1
      `,
      [user.id, nextRoles],
    );
  }

  return {
    ...user,
    roles: nextRoles,
  };
}


function buildErrorLog(error) {
  return {
    message: error?.message || String(error),
    stack: error?.stack,
    code: error?.code,
    detail: error?.detail,
    constraint: error?.constraint,
    table: error?.table,
    column: error?.column,
  };
}

function logAuthFlowStep(routeLabel, step, details = {}) {
  console.log(`[${routeLabel}] ${step}`, details);
}

function logAuthFlowError(routeLabel, step, error, details = {}) {
  console.error(`[${routeLabel}] ${step}`, {
    ...details,
    ...buildErrorLog(error),
  });
}

function isTimeoutLikeError(error) {
  const message = String(error?.message || "").toLowerCase();
  return (
    error?.code === "57014" ||
    error?.code === "ETIMEDOUT" ||
    message.includes("timeout") ||
    message.includes("timed out")
  );
}

function isDatabaseQuotaError(error) {
  const message = String(error?.message || "").toLowerCase();
  return (
    message.includes("data transfer quota") ||
    message.includes("exceeded the data transfer quota") ||
    message.includes("quota. upgrade your plan")
  );
}

function detectAuthErrorSource(error) {
  if (isDatabaseQuotaError(error)) {
    return "database-quota";
  }

  if (isTimeoutLikeError(error)) {
    return "database-timeout";
  }

  return "unknown";
}

function getAuthFailureStatusCode(error) {
  if (isDatabaseQuotaError(error) || isTimeoutLikeError(error)) {
    return 503;
  }

  if (error?.code === "23505") {
    return 409;
  }

  return 500;
}

function buildSignupFailureMessage(currentStep, error, fallback) {
  if (isDatabaseQuotaError(error)) {
    return AUTH_MESSAGES.signup.failed;
  }

  if (isTimeoutLikeError(error)) {
    return AUTH_MESSAGES.signup.failed;
  }

  if (error?.code === "23505") {
    if (error?.constraint === "stores_owner_unique_idx") {
      return EXISTING_ACCOUNT_MESSAGE;
    }

    if (error?.constraint === "users_email_lower_unique_idx") {
      return EXISTING_ACCOUNT_MESSAGE;
    }
  }

  return fallback || AUTH_MESSAGES.signup.failed;
}

async function handleCurrentUserRequest(req, res, routeLabel = "auth/me") {
  let client;
  console.log("ME ROUTE HIT");

  const userId = Number(req.user?.id);
  logRouteHit(req, routeLabel, {
    hasAuthUser: Boolean(req.user),
    userId: Number.isInteger(userId) ? userId : null,
  });

  if (!Number.isInteger(userId)) {
    logRouteFailure(req, routeLabel, 401, "Not authenticated", {
      hasAuthUser: Boolean(req.user),
    });
    return sendError(res, 401, "Not authenticated", {
      message: "Not authenticated",
    });
  }

  try {
    client = await pool.connect();
    // Check and atomically expire Pro if the period has lapsed.
    const { wasExpired: proExpired } = await checkAndExpireProSubscription(
      client,
      userId,
    );
    const user = await syncUserRoles(client, userId);

    if (!user) {
      logRouteFailure(req, routeLabel, 404, "User not found", {
        userId,
      });
      return sendError(res, 404, "User not found", {
        message: "User not found",
      });
    }

    const publicUser = buildPublicUser(user, proExpired);
    logRouteSuccess(req, routeLabel, 200, {
      userId,
      proExpired,
    });
    return sendSuccess(
      res,
      200,
      {
        user: publicUser,
      },
      {
        message: "Current user loaded",
        pro_expired: proExpired,
      },
    );
  } catch (error) {
    logRouteFailure(req, routeLabel, 500, error, {
      userId,
    });
    return sendError(
      res,
      500,
      "Something went wrong. Please try again later.",
      {
        message: "Something went wrong. Please try again later.",
      },
    );
  } finally {
    client?.release();
  }
}

// Signup: validate input, ensure uniqueness, hash password, save user
router.post("/signup", authWriteLimiter, async (req, res) => {
  const routeLabel = "auth/signup";
  const completedSteps = [];
  let currentStep = "signup start";
  let client;
  const startedAt = Date.now();
  try {
    const { name, email, password, phone_number } = req.body;
    const normalizedEmail = normalizeEmail(email);
    logRouteHit(req, routeLabel, {
      email: maskEmail(normalizedEmail),
      hasName: Boolean(name),
    });
    const markStep = (step, details = {}) => {
      currentStep = step;
      completedSteps.push(step);
      logAuthFlowStep(routeLabel, step, details);
    };

    markStep("signup start", {
      email: maskEmail(normalizedEmail),
      hasName: Boolean(name),
    });

    if (!name || !normalizedEmail || !password) {
      logAuthFlowStep(routeLabel, "validation failed", {
        email: maskEmail(normalizedEmail),
      });
      logRouteFailure(req, routeLabel, 400, "All fields are required", {
        email: maskEmail(normalizedEmail),
      });
      return sendError(res, 400, AUTH_MESSAGES.signup.failed, {
        message: AUTH_MESSAGES.signup.failed,
      });
    }

    if (!isValidEmail(normalizedEmail)) {
      logRouteFailure(req, routeLabel, 400, "Email is invalid", {
        email: maskEmail(normalizedEmail),
      });
      return sendError(res, 400, AUTH_MESSAGES.signup.failed, {
        message: AUTH_MESSAGES.signup.failed,
      });
    }

    if (!hasMinPasswordLength(password)) {
      logRouteFailure(
        req,
        routeLabel,
        400,
        "Password must be at least 6 characters",
        {
          email: maskEmail(normalizedEmail),
        },
      );
      return sendError(res, 400, AUTH_MESSAGES.signup.failed, {
        message: AUTH_MESSAGES.signup.failed,
      });
    }

    markStep("validation passed", {
      email: maskEmail(normalizedEmail),
    });

    client = await pool.connect();
    markStep("database connection acquired", {
      email: maskEmail(normalizedEmail),
    });

    markStep("checking existing user", {
      email: maskEmail(normalizedEmail),
    });
    const existingUser = await client.query(
      `
        SELECT
          u.*,
          EXISTS (
            SELECT 1
            FROM stores owner_store
            WHERE owner_store.owner_id = u.id
          ) AS has_store_owner_role,
          (
            SELECT owner_store.id
            FROM stores owner_store
            WHERE owner_store.owner_id = u.id
            ORDER BY owner_store.created_at ASC, owner_store.id ASC
            LIMIT 1
          ) AS primary_store_id
        FROM users u
        WHERE LOWER(u.email) = $1
        ORDER BY u.id ASC
        LIMIT 1
      `,
      [normalizedEmail],
    );

    if (existingUser.rows.length > 0) {
      const existingAccount =
        (await syncUserRoles(client, existingUser.rows[0].id)) ||
        existingUser.rows[0];

      logAuthFlowStep(routeLabel, "signup failed", {
        email: maskEmail(normalizedEmail),
        reason: "account already has user role",
        userId: existingAccount.id,
      });
      logRouteFailure(req, routeLabel, 409, EXISTING_ACCOUNT_MESSAGE, {
        email: maskEmail(normalizedEmail),
        userId: existingAccount.id,
      });
      return sendError(res, 409, EXISTING_ACCOUNT_MESSAGE, {
        message: EXISTING_ACCOUNT_MESSAGE,
        meta: {
          completedSteps,
          duplicateRole: true,
          existingAccount: true,
        },
        user: buildPublicUser(existingAccount),
      });
    }

    markStep("creating auth account", {
      email: maskEmail(normalizedEmail),
    });
    const hashedPassword = await bcrypt.hash(password, AUTH_BCRYPT_ROUNDS);
    markStep("password hashed", {
      email: maskEmail(normalizedEmail),
    });

    markStep("inserting user", {
      email: maskEmail(normalizedEmail),
    });
    const newUser = await client.query(
      `INSERT INTO users (name, email, password_hash, phone_number, is_admin, roles)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id, name, email, phone_number, is_admin, premium_status, roles, created_at`,
      [
        name,
        normalizedEmail,
        hashedPassword,
        phone_number || null,
        false,
        [ROLE_USER],
      ],
    );

    markStep("auth account created", {
      userId: newUser.rows[0]?.id,
    });
    markStep("creating user profile", {
      userId: newUser.rows[0]?.id,
    });
    markStep("user profile created", {
      userId: newUser.rows[0]?.id,
    });
    markStep("assigning role", {
      role: ROLE_USER,
    });
    let createdUser = {
      ...newUser.rows[0],
      has_store_owner_role: false,
      primary_store_id: null,
    };
    createdUser = await ensureUserRoles(client, createdUser, [ROLE_USER]);
    markStep("role assigned", {
      role: buildPublicUser(createdUser).roles.join(","),
      userId: createdUser?.id,
    });

    const publicUser = buildPublicUser(createdUser);
    const token = buildSignedUserToken(createdUser);
    logAuthFlowStep(routeLabel, "signup completed", {
      durationMs: Date.now() - startedAt,
      userId: createdUser?.id,
    });

    logRouteSuccess(req, routeLabel, 201, {
      duration_ms: Date.now() - startedAt,
      userId: createdUser?.id,
    });
    return sendSuccess(
      res,
      201,
      {
        token,
        user: publicUser,
      },
      {
        message: AUTH_MESSAGES.signup.success,
        meta: {
          completedSteps,
          duration_ms: Date.now() - startedAt,
        },
        token,
        user: publicUser,
      },
    );
  } catch (error) {
    const errorSource = detectAuthErrorSource(error);
    logAuthFlowError(routeLabel, "signup failed", error, {
      currentStep,
      errorSource,
    });

    if (
      error?.code === "23505" &&
      error?.constraint === "users_email_lower_unique_idx"
    ) {
      logRouteFailure(req, routeLabel, 409, EXISTING_ACCOUNT_MESSAGE, {
        currentStep,
        email: maskEmail(normalizeEmail(req.body?.email)),
      });
      return sendError(res, 409, EXISTING_ACCOUNT_MESSAGE, {
        message: EXISTING_ACCOUNT_MESSAGE,
        meta: {
          completedSteps,
          duplicateRole: true,
          existingAccount: true,
        },
      });
    }

    const statusCode = getAuthFailureStatusCode(error);
    logRouteFailure(req, routeLabel, statusCode, error, {
      currentStep,
      errorSource,
    });
    return sendError(
      res,
      statusCode,
      buildSignupFailureMessage(
        currentStep,
        error,
        AUTH_MESSAGES.signup.failed,
      ),
      {
        message: buildSignupFailureMessage(
          currentStep,
          error,
          AUTH_MESSAGES.signup.failed,
        ),
        meta: {
          completedSteps,
          duration_ms: Date.now() - startedAt,
          error_source: errorSource,
        },
      },
    );
  } finally {
    client?.release();
  }
});

// Login: validate credentials, compare hashed password, return JWT
router.post("/login", authWriteLimiter, async (req, res) => {
  let client;
  const startedAt = Date.now();
  let currentStep = "login request started";
  try {
    const { email, password } = req.body;
    const normalizedEmail = normalizeEmail(email);
    logRouteHit(req, "auth/login", {
      email: maskEmail(normalizedEmail),
    });

    logAuthFlowStep("auth/login", "login request started", {
      email: maskEmail(normalizedEmail),
    });

    if (!normalizedEmail || !password) {
      currentStep = "validation failed";
      logRouteFailure(
        req,
        "auth/login",
        400,
        "Email and password are required",
        {
          email: maskEmail(normalizedEmail),
        },
      );
      return sendError(res, 400, AUTH_MESSAGES.login.invalidCredentials, {
        message: AUTH_MESSAGES.login.invalidCredentials,
      });
    }

    if (!isValidEmail(normalizedEmail)) {
      currentStep = "validation failed";
      logRouteFailure(req, "auth/login", 400, "Email is invalid", {
        email: maskEmail(normalizedEmail),
      });
      return sendError(res, 400, AUTH_MESSAGES.login.invalidCredentials, {
        message: AUTH_MESSAGES.login.invalidCredentials,
      });
    }

    if (!hasMinPasswordLength(password)) {
      currentStep = "validation failed";
      logRouteFailure(
        req,
        "auth/login",
        400,
        "Password must be at least 6 characters",
        {
          email: maskEmail(normalizedEmail),
        },
      );
      return sendError(res, 400, AUTH_MESSAGES.login.invalidCredentials, {
        message: AUTH_MESSAGES.login.invalidCredentials,
      });
    }

    currentStep = "database connection";
    client = await pool.connect();
    logAuthFlowStep("auth/login", "database connection acquired", {
      email: maskEmail(normalizedEmail),
    });

    currentStep = "user lookup";
    logAuthFlowStep("auth/login", "user lookup started", {
      email: maskEmail(normalizedEmail),
    });
    const userResult = await client.query(
      `
        SELECT
          u.*,
          EXISTS (
            SELECT 1
            FROM stores owner_store
            WHERE owner_store.owner_id = u.id
          ) AS has_store_owner_role,
          (
            SELECT owner_store.id
            FROM stores owner_store
            WHERE owner_store.owner_id = u.id
            ORDER BY owner_store.created_at ASC, owner_store.id ASC
            LIMIT 1
          ) AS primary_store_id
        FROM users u
        WHERE LOWER(u.email) = $1
        LIMIT 1
      `,
      [normalizedEmail],
    );

    if (userResult.rows.length === 0) {
      logAuthFlowStep("auth/login", "user lookup finished", {
        email: maskEmail(normalizedEmail),
        foundUser: false,
      });
      logRouteFailure(req, "auth/login", 400, "Invalid email or password", {
        email: maskEmail(normalizedEmail),
      });
      return sendError(res, 400, AUTH_MESSAGES.login.invalidCredentials, {
        message: AUTH_MESSAGES.login.invalidCredentials,
      });
    }

    const matchedUser = userResult.rows[0];
    logAuthFlowStep("auth/login", "user lookup finished", {
      email: maskEmail(normalizedEmail),
      foundUser: true,
      userId: matchedUser.id,
    });

    currentStep = "password compare";
    const isMatch = await bcrypt.compare(password, matchedUser.password_hash);
    logAuthFlowStep("auth/login", "password compare finished", {
      email: maskEmail(normalizedEmail),
      userId: matchedUser.id,
      isMatch,
    });

    if (!isMatch) {
      logRouteFailure(req, "auth/login", 400, "Invalid email or password", {
        email: maskEmail(normalizedEmail),
        userId: matchedUser.id,
      });
      return sendError(res, 400, AUTH_MESSAGES.login.invalidCredentials, {
        message: AUTH_MESSAGES.login.invalidCredentials,
      });
    }

    currentStep = "role sync";
    let user = await ensureUserRoles(client, matchedUser);

    const storedHashRounds = bcrypt.getRounds(matchedUser.password_hash);

    // Check and atomically expire Pro if the period has lapsed.
    const { wasExpired: loginProExpired } = await checkAndExpireProSubscription(
      client,
      user.id,
    );
    if (loginProExpired) {
      // Re-fetch to reflect cleared premium_status / roles.
      user = (await fetchPublicUserById(client, user.id)) || user;
    }

    if (storedHashRounds < AUTH_BCRYPT_ROUNDS) {
      const upgradedPasswordHash = await bcrypt.hash(
        password,
        AUTH_BCRYPT_ROUNDS,
      );

      await client.query(
        `
          UPDATE users
          SET password_hash = $2
          WHERE id = $1
        `,
        [matchedUser.id, upgradedPasswordHash],
      );

      user = {
        ...user,
        password_hash: upgradedPasswordHash,
      };
    }

    // Create a signed JWT containing minimal user info
    const token = buildSignedUserToken(user);
    logAuthFlowStep("auth/login", "login completed", {
      durationMs: Date.now() - startedAt,
      userId: user.id,
    });

    logRouteSuccess(req, "auth/login", 200, {
      duration_ms: Date.now() - startedAt,
      userId: user.id,
    });
    return sendSuccess(
      res,
      200,
      {
        token,
        user: buildPublicUser(user, loginProExpired),
      },
      {
        message: AUTH_MESSAGES.login.success,
        meta: {
          duration_ms: Date.now() - startedAt,
        },
        token,
        user: buildPublicUser(user, loginProExpired),
      },
    );
  } catch (error) {
    const errorSource = detectAuthErrorSource(error);
    logAuthFlowError("auth/login", "login failed", error, {
      durationMs: Date.now() - startedAt,
      errorSource,
      currentStep,
    });
    const statusCode = getAuthFailureStatusCode(error);
    logRouteFailure(req, "auth/login", statusCode, error, {
      currentStep,
      errorSource,
    });
    return sendError(res, statusCode, AUTH_MESSAGES.login.failed, {
      message: AUTH_MESSAGES.login.failed,
      meta: {
        duration_ms: Date.now() - startedAt,
        error_source: errorSource,
        current_step: currentStep,
      },
    });
  } finally {
    client?.release();
  }
});

router.patch("/roles/pro", authMiddleware, async (req, res) => {
  return res.status(410).json({
    message:
      "Direct Pro activation is disabled. Complete payment initialization and verification through /payments/subscriptions endpoints.",
  });
});

// Retired: this created an active store with no payment and no login. Owners
// now sign up normally and get their store when their plan payment is confirmed.
router.post("/register-owner", (req, res) =>
  sendError(res, 410, "This sign-up route is no longer available.", {
    message: "Sign up, then choose a store plan to open your store.",
  }),
);

router.get("/me", authReadLimiter, authMiddleware, async (req, res) => {
  return handleCurrentUserRequest(req, res, "auth/me");
});

router.patch("/me", authMiddleware, async (req, res) => {
  let client;

  try {
    const userId = Number(req.user?.id);

    if (!Number.isInteger(userId)) {
      return sendError(res, 401, "Not authenticated", {
        message: "Not authenticated",
      });
    }

    const nextName = String(req.body?.name || "").trim();
    const nextEmail = normalizeEmail(req.body?.email);
    const nextPhone = normalizeNullableText(req.body?.phone_number);
    const currentPassword = String(req.body?.current_password || "");
    const nextPassword = String(req.body?.password || "");

    if (!nextName) {
      return sendError(res, 400, "Name is required", {
        message: "Name is required",
      });
    }

    if (!nextEmail || !isValidEmail(nextEmail)) {
      return sendError(res, 400, "Enter a valid email address", {
        message: "Enter a valid email address",
      });
    }

    if (nextPassword && !hasMinPasswordLength(nextPassword)) {
      return sendError(res, 400, "Password must be at least 6 characters", {
        message: "Password must be at least 6 characters",
      });
    }

    if (nextPassword && !currentPassword) {
      return sendError(res, 400, "Current password is required", {
        message: "Current password is required",
      });
    }

    client = await pool.connect();

    const currentUserResult = await client.query(
      `
        SELECT id, email, password_hash
        FROM users
        WHERE id = $1
        LIMIT 1
      `,
      [userId],
    );

    if (currentUserResult.rows.length === 0) {
      return sendError(res, 404, "User not found", {
        message: "User not found",
      });
    }

    const isEmailChanging =
      normalizeEmail(currentUserResult.rows[0].email) !== nextEmail;

    // Changing the password or the sign-in email both require the current
    // password, so a stolen/unlocked session cannot take over the account.
    if (isEmailChanging && !nextPassword && !currentPassword) {
      return sendError(res, 400, "Current password is required", {
        message: "Enter your current password to change your email.",
      });
    }

    if (nextPassword || isEmailChanging) {
      const passwordMatches = await bcrypt.compare(
        currentPassword,
        currentUserResult.rows[0].password_hash,
      );

      if (!passwordMatches) {
        return sendError(res, 403, "Current password is incorrect", {
          message: "Current password is incorrect",
        });
      }
    }

    const duplicateUserResult = await client.query(
      `
        SELECT id
        FROM users
        WHERE LOWER(email) = $1 AND id <> $2
        LIMIT 1
      `,
      [nextEmail, userId],
    );

    if (duplicateUserResult.rows.length > 0) {
      return sendError(res, 409, EXISTING_ACCOUNT_MESSAGE, {
        message: EXISTING_ACCOUNT_MESSAGE,
      });
    }

    const passwordHash = nextPassword
      ? await bcrypt.hash(nextPassword, AUTH_BCRYPT_ROUNDS)
      : null;

    await client.query(
      `
        UPDATE users
        SET name = $2,
            email = $3,
            phone_number = $4,
            password_hash = COALESCE($5, password_hash),
            password_changed_at = CASE
              WHEN $5::TEXT IS NULL THEN password_changed_at
              ELSE NOW()
            END
        WHERE id = $1
      `,
      [userId, nextName, nextEmail, nextPhone, passwordHash],
    );

    const updatedUser = await syncUserRoles(client, userId);

    return sendSuccess(
      res,
      200,
      {
        user: buildPublicUser(updatedUser),
        // A password change signs out every other device; this device gets a
        // fresh token so it stays signed in.
        ...(passwordHash ? { token: buildSignedUserToken(updatedUser) } : {}),
      },
      {
        message: passwordHash
          ? "Password updated. Other devices have been signed out."
          : "Account updated successfully.",
      },
    );
  } catch (error) {
    console.error("auth/me patch failed", buildErrorLog(error));
    return sendError(
      res,
      500,
      "Something went wrong. Please try again later.",
      {
        message: "Something went wrong. Please try again later.",
      },
    );
  } finally {
    client?.release();
  }
});

// --- Forgot password --------------------------------------------------------

const RESET_CODE_MINUTES = 15;
const RESET_MAX_ATTEMPTS = 5;
const RESET_MAX_SENDS_PER_HOUR = 5;
const RESET_RESEND_SECONDS = 60;
const RESET_SENT_MESSAGE =
  "If an account uses that email, we've sent it a 6-digit code.";
const RESET_INVALID_MESSAGE =
  "That code is wrong or has expired. Check it, or ask for a new one.";

function hashResetCode(userId, code) {
  return crypto
    .createHmac("sha256", getJwtSecretOrThrow())
    .update(`password-reset:${userId}:${code}`)
    .digest("hex");
}

async function issueResetCode(email) {
  const { rows } = await pool.query(
    `SELECT id, email FROM users WHERE LOWER(email) = $1 LIMIT 1`,
    [email],
  );
  const user = rows[0];

  if (!user) {
    return;
  }

  const code = String(crypto.randomInt(0, 1000000)).padStart(6, "0");
  // One atomic statement, so parallel requests can't get past the limits.
  const saved = await pool.query(
    `INSERT INTO password_reset_codes AS r (user_id, code_hash, expires_at)
     VALUES ($1, $2, NOW() + make_interval(mins => $3::INT))
     ON CONFLICT (user_id) DO UPDATE SET
       code_hash = EXCLUDED.code_hash,
       expires_at = EXCLUDED.expires_at,
       attempts = 0,
       last_sent_at = NOW(),
       send_count = CASE
         WHEN r.window_started_at < NOW() - INTERVAL '1 hour' THEN 1
         ELSE r.send_count + 1
       END,
       window_started_at = CASE
         WHEN r.window_started_at < NOW() - INTERVAL '1 hour' THEN NOW()
         ELSE r.window_started_at
       END
     WHERE r.last_sent_at < NOW() - make_interval(secs => $4::INT)
       AND (r.send_count < $5 OR r.window_started_at < NOW() - INTERVAL '1 hour')
     RETURNING user_id`,
    [
      user.id,
      hashResetCode(user.id, code),
      RESET_CODE_MINUTES,
      RESET_RESEND_SECONDS,
      RESET_MAX_SENDS_PER_HOUR,
    ],
  );

  if (saved.rowCount === 0) {
    return;
  }

  await sendPasswordResetEmail({
    code,
    minutes: RESET_CODE_MINUTES,
    to: user.email,
  });
}

router.post("/forgot-password", authWriteLimiter, (req, res) => {
  const email = normalizeEmail(req.body?.email);

  if (!isValidEmail(email)) {
    return sendError(res, 400, "Enter a valid email address", {
      message: "Enter a valid email address",
    });
  }

  if (!isEmailConfigured()) {
    return sendError(res, 503, "Password reset is not available right now.", {
      message: "Password reset is not available right now.",
    });
  }

  // Answer before looking the account up: neither the reply nor its timing
  // tells anyone whether the email has an account.
  issueResetCode(email).catch((error) => {
    console.error("auth/forgot-password failed", buildErrorLog(error));
  });

  return sendSuccess(res, 200, {}, { message: RESET_SENT_MESSAGE });
});

router.post("/reset-password", authWriteLimiter, async (req, res) => {
  const email = normalizeEmail(req.body?.email);
  const code = String(req.body?.code || "").replace(/\s/g, "");
  const password = String(req.body?.password || "");

  if (!hasMinPasswordLength(password)) {
    return sendError(res, 400, "Password must be at least 6 characters", {
      message: "Password must be at least 6 characters",
    });
  }

  const invalid = () =>
    sendError(res, 400, RESET_INVALID_MESSAGE, {
      message: RESET_INVALID_MESSAGE,
    });

  if (!isValidEmail(email) || !/^\d{6}$/.test(code)) {
    return invalid();
  }

  try {
    // Count the attempt first, atomically, so guesses can't run in parallel
    // past the limit.
    const attempt = await pool.query(
      `UPDATE password_reset_codes r
       SET attempts = r.attempts + 1
       FROM users u
       WHERE u.id = r.user_id
         AND LOWER(u.email) = $1
         AND r.expires_at > NOW()
         AND r.attempts < $2
       RETURNING r.user_id, r.code_hash`,
      [email, RESET_MAX_ATTEMPTS],
    );
    const row = attempt.rows[0];

    if (
      !row ||
      !crypto.timingSafeEqual(
        Buffer.from(row.code_hash, "hex"),
        Buffer.from(hashResetCode(row.user_id, code), "hex"),
      )
    ) {
      return invalid();
    }

    const passwordHash = await bcrypt.hash(password, AUTH_BCRYPT_ROUNDS);
    // Uses up the code and sets the password together: a code works once.
    const updated = await pool.query(
      `WITH used AS (
         UPDATE password_reset_codes
         SET expires_at = NOW()
         WHERE user_id = $1 AND code_hash = $2 AND expires_at > NOW()
         RETURNING user_id
       )
       UPDATE users
       SET password_hash = $3, password_changed_at = NOW()
       WHERE id IN (SELECT user_id FROM used)
       RETURNING id`,
      [row.user_id, row.code_hash, passwordHash],
    );

    if (updated.rowCount === 0) {
      return invalid();
    }

    disconnectUserSockets(row.user_id);

    return sendSuccess(
      res,
      200,
      {},
      { message: "Password changed. Log in with your new password." },
    );
  } catch (error) {
    console.error("auth/reset-password failed", buildErrorLog(error));
    return sendError(res, 500, "Could not reset your password.", {
      message: "Could not reset your password. Please try again.",
    });
  }
});

// --- Delete account ---------------------------------------------------------

// Photos live in a folder per user. Only that folder is cleaned: image ids
// saved on products come from the client, so they can't be trusted here.
async function deleteUploadedImages(userId) {
  if (!cloudinary.config().api_key) {
    return;
  }

  await cloudinary.api.delete_resources_by_prefix(`neara/users/${userId}/`);
}

router.post(
  "/me/delete",
  authWriteLimiter,
  authMiddleware,
  async (req, res) => {
    const userId = Number(req.user?.id);
    const password = String(req.body?.password || "");

    if (!password) {
      return sendError(
        res,
        400,
        "Enter your password to delete your account.",
        {
          message: "Enter your password to delete your account.",
        },
      );
    }

    let client;
    let transactionOpen = false;

    try {
      client = await pool.connect();
      await client.query("BEGIN");
      transactionOpen = true;

      const { rows } = await client.query(
        `SELECT password_hash, is_admin FROM users WHERE id = $1 FOR UPDATE`,
        [userId],
      );

      if (
        !rows[0] ||
        !(await bcrypt.compare(password, rows[0].password_hash))
      ) {
        return sendError(res, 403, "Password is incorrect", {
          message: "Password is incorrect",
        });
      }

      if (rows[0].is_admin) {
        // Lock every admin row so two admins can't remove each other at once.
        const admins = await client.query(
          `SELECT id FROM users WHERE is_admin = TRUE ORDER BY id FOR UPDATE`,
        );

        if (admins.rowCount <= 1) {
          return sendError(res, 409, "This is the only admin account.", {
            message:
              "This is the only admin account. Make someone else an admin first.",
          });
        }
      }

      // Stores go first (their products and chats follow); everything else the
      // account owns is removed by the database with the user row.
      await client.query(`DELETE FROM stores WHERE owner_id = $1`, [userId]);
      await client.query(`DELETE FROM users WHERE id = $1`, [userId]);
      await client.query("COMMIT");
      transactionOpen = false;

      invalidatePublicReadCaches();
      disconnectUserSockets(userId);
      deleteUploadedImages(userId).catch((error) => {
        console.error("account image cleanup failed", buildErrorLog(error));
      });

      return sendSuccess(
        res,
        200,
        {},
        { message: "Your account has been deleted." },
      );
    } catch (error) {
      console.error("auth/me/delete failed", buildErrorLog(error));
      return sendError(res, 500, "Could not delete your account.", {
        message: "Could not delete your account. Please try again.",
      });
    } finally {
      if (transactionOpen) {
        await client.query("ROLLBACK").catch(() => {});
      }
      client?.release();
    }
  },
);

module.exports = router;
module.exports.handleCurrentUserRequest = handleCurrentUserRequest;
