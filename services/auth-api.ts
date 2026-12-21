import { requestMobileApi } from "@/services/api";
import {
    getMobileSession,
    resetMobileSession,
    updateMobileSession,
    type MobileUser,
} from "@/services/mobile-session";
import { buildActiveRoles, getAccountType } from "@/services/role-access";

export type BackendUser = {
  email: string;
  id: number | string;
  is_admin?: boolean;
  is_store_owner?: boolean;
  messages_sent_count?: number;
  name?: string | null;
  phone_number?: string | null;
  premium?: boolean;
  premium_status?: boolean | string | number | null;
  primary_store_id?: number | string | null;
  roles?: string[] | null;
  premium_expires_at?: string | null;
  pro_expired?: boolean;
};

type BackendStore = {
  address?: string | null;
  category?: string | null;
  country?: string | null;
  delivery_available?: boolean | null;
  description?: string | null;
  header_images?: string[] | null;
  id?: number | string;
  image_url?: string | null;
  latitude?: number | string | null;
  longitude?: number | string | null;
  phone_number?: string | null;
  state?: string | null;
  store_name?: string | null;
  subscription_expires_at?: string | null;
  subscription_status?: string | null;
};

type AuthResponse = {
  data?: {
    message?: string;
    token?: string;
    user?: BackendUser;
  };
  message?: string;
  token?: string;
  user?: BackendUser;
};

type ProSubscriptionInitResponse = {
  amount_kobo?: number;
  authorization_url?: string;
  currency?: string;
  message?: string;
  provider?: string;
  reference?: string;
};

type ProSubscriptionVerifyResponse = {
  data?: {
    message?: string;
    subscription?: {
      amount_kobo?: number;
      currency?: string;
      provider?: string;
      reference?: string;
      status?: string;
    };
    user?: BackendUser;
  };
  message?: string;
  subscription?: {
    amount_kobo?: number;
    currency?: string;
    provider?: string;
    reference?: string;
    status?: string;
  };
  user?: BackendUser;
};

type PaymentTransactionStatusResponse = {
  message?: string;
  payment_status?: string;
  provider?: string;
  purpose?: string;
  reference?: string;
  subscription?: {
    amount_kobo?: number;
    currency?: string;
    provider?: string;
    reference?: string;
    status?: string;
  };
  user?: BackendUser;
};

type StoreSubscriptionInitResponse = {
  amount_kobo?: number;
  authorization_url?: string;
  currency?: string;
  message?: string;
  mode?: "initial" | "renewal";
  payment_status?: "initialized";
  provider?: string;
  purpose?: "store_subscription_initial" | "store_subscription_renewal";
  reference?: string;
  requires_store_setup?: boolean;
  store_id?: number | null;
};

type StoreSubscriptionVerifyResponse = {
  message?: string;
  payment_status?: string;
  provider?: string;
  purpose?: "store_subscription_initial" | "store_subscription_renewal";
  reference?: string;
  requires_store_setup?: boolean;
  store?: {
    id?: number;
    subscription_expires_at?: string;
    subscription_status?: "active" | "inactive" | "expired";
  } | null;
};

type OwnerAuthResponse = AuthResponse & {
  data?: {
    message?: string;
    store?: BackendStore;
    token?: string;
    user?: BackendUser;
  };
  store?: BackendStore;
};

const SESSION_REFRESH_COOLDOWN_MS = 15000;
let lastSessionRefreshAt = 0;
let inflightSessionRefresh: Promise<void> | null = null;

function normalizeBackendRoles(
  value: BackendUser["roles"] | string | undefined,
) {
  if (Array.isArray(value)) {
    return value
      .filter((role): role is string => typeof role === "string")
      .map((role) => role.trim().toLowerCase())
      .filter(Boolean);
  }

  if (typeof value === "string") {
    return value
      .split(/[,\s{}]+/)
      .map((role) => role.replace(/"/g, "").trim().toLowerCase())
      .filter(Boolean);
  }

  return [];
}

function isTruthyFlag(value: unknown) {
  if (value === true || value === 1) {
    return true;
  }

  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return (
      normalized === "true" ||
      normalized === "1" ||
      normalized === "t" ||
      normalized === "yes"
    );
  }

  return false;
}

function unwrapAuthUser(
  payload: AuthResponse | ProSubscriptionVerifyResponse | null | undefined,
) {
  return payload?.user ?? payload?.data?.user ?? null;
}

function unwrapAuthToken(
  payload: AuthResponse | OwnerAuthResponse | null | undefined,
) {
  return payload?.token ?? payload?.data?.token ?? null;
}

function unwrapAuthMessage(
  payload:
    | AuthResponse
    | OwnerAuthResponse
    | ProSubscriptionVerifyResponse
    | null
    | undefined,
) {
  return payload?.message ?? payload?.data?.message;
}

function normalizeCoordinate(value: string | number | null | undefined) {
  if (typeof value === "number") {
    return Number.isFinite(value) ? value : null;
  }

  if (typeof value === "string") {
    const trimmed = value.trim();

    if (!trimmed) {
      return null;
    }

    const numeric = Number(trimmed);
    return Number.isFinite(numeric) ? numeric : null;
  }

  return null;
}

/**
 * Chat replies only carry Pro status and the message count, so update just
 * those. Rebuilding the whole session from them dropped store owner and admin.
 */
export function buildSessionPatchFromChatUser(user: {
  messages_sent_count?: number | null;
  premium?: boolean | null;
  premium_status?: boolean | null;
}): Partial<MobileUser> {
  const current = getMobileSession();
  const isPro = isTruthyFlag(user.premium_status) || isTruthyFlag(user.premium);

  return {
    accountType: getAccountType(isPro),
    isPro,
    messagesSentCount: Number(
      user.messages_sent_count ?? current.messagesSentCount,
    ),
    roles: buildActiveRoles(isPro, current.isStoreOwner),
  };
}

export function buildSessionPatchFromAuthUser(
  user: BackendUser,
  token?: string | null,
): Partial<MobileUser> {
  const roles = normalizeBackendRoles(user.roles);
  const hasProRole = roles.includes("pro");
  const hasStoreOwnerRole = roles.includes("store_owner");
  const isPro =
    hasProRole ||
    isTruthyFlag(user.premium_status) ||
    isTruthyFlag(user.premium);
  const isStoreOwner = Boolean(
    user.is_store_owner || hasStoreOwnerRole || user.primary_store_id,
  );

  const currentSession = getMobileSession();

  const patch: Partial<MobileUser> = {
    accountType: getAccountType(isPro),
    authToken: token ?? currentSession.authToken,
    email: user.email,
    id: String(user.id),
    isAdmin: Boolean(user.is_admin),
    isAuthenticated: true,
    isPro,
    isStoreOwner,
    messagesSentCount: Number(user.messages_sent_count ?? 0),
    // Preserve stored name/phone when backend returns null or empty so that
    // a temporary null from the API doesn't wipe a real value from the session.
    name: user.name?.trim() || currentSession.name || "",
    phoneNumber: user.phone_number?.trim() || currentSession.phoneNumber || "",
    primaryStoreId:
      user.primary_store_id !== null && user.primary_store_id !== undefined
        ? String(user.primary_store_id)
        : null,
    roles: buildActiveRoles(isPro, isStoreOwner),
    // Track whether the backend just expired a Pro subscription so the UI
    // can show a renewal prompt instead of the generic upgrade screen.
    proSubscriptionExpired: Boolean(user.pro_expired),
  };

  // When the user is NOT (or is no longer) a store owner, explicitly clear all
  // store-specific fields so stale cached data doesn't persist in the session.
  // For store owners these fields are intentionally omitted here — they will
  // either be populated by buildSessionPatchFromStore (when the store fetch
  // succeeds) or left as-is from the hydrated session (when it fails), which
  // prevents valid cached store data from being wiped on every startup refresh.
  if (!isStoreOwner) {
    patch.primaryStoreAddress = "";
    patch.primaryStoreCategory = "";
    patch.primaryStoreImageUrl = "";
    patch.primaryStoreLatitude = null;
    patch.primaryStoreLongitude = null;
    patch.primaryStoreName = "";
    patch.storePhoneNumber = "";
    patch.storePlan = null;
  }

  return patch;
}

export function buildSessionPatchFromStore(
  store: BackendStore | null | undefined,
): Partial<MobileUser> {
  if (!store) {
    return {};
  }

  return {
    isStoreOwner: true,
    primaryStoreAddress: store.address?.trim() || "",
    primaryStoreCategory: store.category?.trim() || "",
    primaryStoreId:
      store.id !== null && store.id !== undefined ? String(store.id) : null,
    primaryStoreImageUrl: store.image_url?.trim() || "",
    primaryStoreLatitude: normalizeCoordinate(store.latitude),
    primaryStoreLongitude: normalizeCoordinate(store.longitude),
    primaryStoreName: store.store_name?.trim() || "",
    storePhoneNumber: store.phone_number?.trim() || "",
    storePlan: "basic",
    storeSubscriptionStatus:
      store.subscription_status === "active" ||
      store.subscription_status === "expired" ||
      store.subscription_status === "inactive"
        ? store.subscription_status
        : null,
    storeSubscriptionExpiresAt: store.subscription_expires_at ?? null,
  };
}

export async function loginWithBackend(payload: {
  email: string;
  password: string;
}) {
  const result = await requestMobileApi<AuthResponse>("/auth/login", {
    body: payload,
    method: "POST",
  });

  const user = unwrapAuthUser(result.data);
  const token = unwrapAuthToken(result.data);

  if (!result.ok || !user || !token) {
    return {
      error: result.ok ? "We couldn't sign you in right now." : result.error,
      ok: false as const,
    };
  }

  return {
    message: unwrapAuthMessage(result.data),
    ok: true as const,
    token,
    user,
  };
}

/** Emails a 6-digit reset code (if the address has an account). */
export async function requestPasswordResetCode(email: string) {
  const result = await requestMobileApi<AuthResponse>("/auth/forgot-password", {
    body: { email },
    method: "POST",
  });

  return result.ok
    ? { message: unwrapAuthMessage(result.data), ok: true as const }
    : { error: result.error, ok: false as const };
}

export async function resetPasswordWithCode(payload: {
  code: string;
  email: string;
  password: string;
}) {
  const result = await requestMobileApi<AuthResponse>("/auth/reset-password", {
    body: payload,
    method: "POST",
  });

  return result.ok
    ? { message: unwrapAuthMessage(result.data), ok: true as const }
    : { error: result.error, ok: false as const };
}

export async function deleteAccountWithBackend(
  token: string,
  password: string,
) {
  const result = await requestMobileApi<AuthResponse>("/auth/me/delete", {
    body: { password },
    method: "POST",
    token,
  });

  return result.ok
    ? { message: unwrapAuthMessage(result.data), ok: true as const }
    : { error: result.error, ok: false as const };
}

export async function signupWithBackend(payload: {
  email: string;
  name: string;
  password: string;
}) {
  const result = await requestMobileApi<AuthResponse>("/auth/signup", {
    body: payload,
    method: "POST",
  });

  const user = unwrapAuthUser(result.data);
  const token = unwrapAuthToken(result.data);

  if (!result.ok || !user || !token) {
    return {
      error: result.ok
        ? "We couldn't create your account right now."
        : result.error,
      ok: false as const,
    };
  }

  return {
    message: unwrapAuthMessage(result.data),
    ok: true as const,
    token,
    user,
  };
}

export async function fetchCurrentUserFromBackend(token: string) {
  const result = await requestMobileApi<AuthResponse>("/auth/me", {
    method: "GET",
    token,
  });

  const user = unwrapAuthUser(result.data);

  if (!result.ok || !user) {
    return {
      error: result.ok
        ? "We couldn't refresh your account details right now."
        : result.error,
      ok: false as const,
      status: result.status,
    };
  }

  return {
    ok: true as const,
    user,
  };
}

export async function updateCurrentUserWithBackend(
  token: string,
  payload: {
    current_password?: string;
    email: string;
    name: string;
    password?: string;
    phone_number?: string;
  },
) {
  const result = await requestMobileApi<AuthResponse>("/auth/me", {
    body: payload,
    method: "PATCH",
    token,
  });

  const user = unwrapAuthUser(result.data);

  if (!result.ok || !user) {
    return {
      error: result.ok
        ? "We couldn't save your account changes right now."
        : result.error,
      ok: false as const,
      status: result.status,
    };
  }

  // A password change returns a fresh token (other devices are signed out).
  const nextToken =
    result.data && typeof result.data === "object"
      ? unwrapAuthToken(result.data)
      : null;

  return {
    message: unwrapAuthMessage(result.data),
    ok: true as const,
    token: nextToken || token,
    user,
  };
}

export async function fetchOwnerPrimaryStoreFromBackend(token: string) {
  const result = await requestMobileApi<{ stores?: BackendStore[] }>(
    "/stores/owner/me",
    {
      method: "GET",
      token,
    },
  );

  if (!result.ok) {
    return {
      error: result.error,
      ok: false as const,
      status: result.status,
    };
  }

  if (!Array.isArray(result.data.stores)) {
    return {
      error: "We couldn't load your store details right now.",
      ok: false as const,
      status: result.status,
    };
  }

  return {
    ok: true as const,
    store: result.data.stores[0] ?? null,
  };
}

export async function initializeProSubscriptionWithBackend(
  token: string,
  options?: { callbackUrl?: string },
) {
  const result = await requestMobileApi<ProSubscriptionInitResponse>(
    "/payments/subscriptions/initialize",
    {
      body: options?.callbackUrl
        ? {
            callback_url: options.callbackUrl,
          }
        : undefined,
      method: "POST",
      token,
    },
  );

  if (!result.ok || !result.data.reference) {
    if (__DEV__) {
      console.log("[paystack][frontend][pro-init] response:", {
        ...(result.ok ? {} : { code: result.code, error: result.error }),
        data: result.data,
        ok: result.ok,
        status: result.status,
      });
    }

    return {
      code: result.ok ? undefined : result.code,
      error: result.ok
        ? "We couldn't start your upgrade right now."
        : result.error,
      ok: false as const,
      status: result.status,
    };
  }

  if (__DEV__) {
    console.log("[paystack][frontend][pro-init] response:", {
      data: result.data,
      ok: result.ok,
      status: result.status,
    });
  }

  return {
    amountKobo: result.data.amount_kobo ?? 0,
    authorizationUrl: result.data.authorization_url ?? "",
    currency: result.data.currency ?? "NGN",
    message: result.data.message,
    ok: true as const,
    provider: result.data.provider ?? "paystack",
    reference: result.data.reference,
  };
}

export async function verifyProSubscriptionWithBackend(
  token: string,
  reference: string,
) {
  const result = await requestMobileApi<ProSubscriptionVerifyResponse>(
    "/payments/subscriptions/verify",
    {
      body: { reference },
      method: "POST",
      token,
    },
  );

  const user = unwrapAuthUser(result.data);
  const subscription =
    result.data?.data?.subscription ?? result.data?.subscription ?? null;

  if (!result.ok || !user) {
    return {
      code: result.ok ? undefined : result.code,
      error: result.ok ? "We couldn't confirm your payment yet." : result.error,
      ok: false as const,
      status: result.status,
    };
  }

  return {
    message: unwrapAuthMessage(result.data),
    ok: true as const,
    subscription,
    user,
  };
}

export async function fetchPaymentTransactionStatusWithBackend(
  token: string,
  reference: string,
) {
  const encodedReference = encodeURIComponent(String(reference || "").trim());
  const result = await requestMobileApi<PaymentTransactionStatusResponse>(
    `/payments/transactions/${encodedReference}`,
    {
      method: "GET",
      token,
    },
  );

  const user = unwrapAuthUser(result.data);

  if (!result.ok) {
    return {
      code: result.code,
      error:
        result.error ||
        "We couldn't confirm your payment right now. Please try again.",
      ok: false as const,
      paymentStatus: result.data?.payment_status,
      status: result.status,
      user,
    };
  }

  return {
    message: result.data?.message,
    ok: true as const,
    paymentStatus: result.data?.payment_status,
    purpose: result.data?.purpose,
    reference: result.data?.reference,
    subscription: result.data?.subscription,
    user,
  };
}

export async function initializeStoreSubscriptionWithBackend(
  token: string,
  payload: {
    callbackUrl?: string;
    mode: "initial" | "renewal";
    storeId?: number;
  },
) {
  const result = await requestMobileApi<StoreSubscriptionInitResponse>(
    "/payments/store-subscriptions/initialize",
    {
      body: {
        callback_url: payload.callbackUrl ?? null,
        mode: payload.mode,
        ...(payload.storeId !== undefined ? { store_id: payload.storeId } : {}),
      },
      method: "POST",
      token,
    },
  );

  if (!result.ok || !result.data.reference) {
    if (__DEV__) {
      console.log("[paystack][frontend][store-init] response:", {
        ...(result.ok ? {} : { code: result.code, error: result.error }),
        data: result.data,
        ok: result.ok,
        status: result.status,
      });
    }

    // The server found an earlier checkout that was already paid: hand its
    // reference back so the screen confirms it instead of charging again.
    const earlierReference =
      !result.ok &&
      result.code === "PAY_STORE_ALREADY_PAID" &&
      typeof result.data?.reference === "string"
        ? result.data.reference
        : undefined;

    return {
      code: result.ok ? undefined : result.code,
      error: result.ok
        ? "We couldn't start store payment right now."
        : result.error,
      ok: false as const,
      reference: earlierReference,
      status: result.status,
    };
  }

  if (__DEV__) {
    console.log("[paystack][frontend][store-init] response:", {
      data: result.data,
      ok: result.ok,
      status: result.status,
    });
  }

  return {
    amountKobo: result.data.amount_kobo ?? 0,
    authorizationUrl: result.data.authorization_url ?? "",
    currency: result.data.currency ?? "NGN",
    message: result.data.message,
    mode: result.data.mode ?? payload.mode,
    ok: true as const,
    provider: result.data.provider ?? "paystack",
    purpose: result.data.purpose,
    reference: result.data.reference,
    requiresStoreSetup: result.data.requires_store_setup ?? false,
    storeId: result.data.store_id ?? payload.storeId,
  };
}

export async function verifyStoreSubscriptionWithBackend(
  token: string,
  reference: string,
) {
  const result = await requestMobileApi<StoreSubscriptionVerifyResponse>(
    "/payments/store-subscriptions/verify",
    {
      body: { reference },
      method: "POST",
      token,
    },
  );

  if (!result.ok) {
    return {
      code: result.code,
      error:
        result.error ||
        "We couldn't confirm your store payment right now. Please try again.",
      ok: false as const,
      status: result.status,
    };
  }

  return {
    message: result.data?.message,
    ok: true as const,
    paymentStatus: result.data?.payment_status,
    purpose: result.data?.purpose,
    reference: result.data?.reference,
    requiresStoreSetup: result.data?.requires_store_setup ?? false,
    store: result.data?.store,
  };
}

export async function refreshMobileSessionFromBackend(options?: {
  force?: boolean;
}) {
  const now = Date.now();
  const force = Boolean(options?.force);

  if (inflightSessionRefresh) {
    return inflightSessionRefresh;
  }

  if (!force && now - lastSessionRefreshAt < SESSION_REFRESH_COOLDOWN_MS) {
    return;
  }

  const token = getMobileSession().authToken;

  if (!token) {
    return;
  }

  inflightSessionRefresh = (async () => {
    const userResult = await fetchCurrentUserFromBackend(token);

    if (!userResult.ok) {
      if (userResult.status === 401 || userResult.status === 403) {
        await resetMobileSession();
        lastSessionRefreshAt = Date.now();
      }

      return;
    }

    const nextUserPatch = buildSessionPatchFromAuthUser(userResult.user, token);
    let nextStorePatch: Partial<MobileUser> = {};

    if (nextUserPatch.isStoreOwner) {
      const ownerStoreResult = await fetchOwnerPrimaryStoreFromBackend(token);

      if (ownerStoreResult.ok && ownerStoreResult.store) {
        nextStorePatch = buildSessionPatchFromStore(ownerStoreResult.store);
      }
    }

    await updateMobileSession({
      ...nextUserPatch,
      ...nextStorePatch,
    });

    lastSessionRefreshAt = Date.now();
  })();

  try {
    await inflightSessionRefresh;
  } finally {
    inflightSessionRefresh = null;
  }
}
