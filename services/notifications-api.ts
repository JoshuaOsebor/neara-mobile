import { requestMobileApi } from "@/services/api";

export type PushPlatform = "android" | "ios";

type RegisterPushTokenPayload = {
  device_id: string;
  platform: PushPlatform;
  token: string;
};

type RegisterPushTokenResponse = {
  data?: {
    message?: string;
    push_token?: {
      id?: number;
      platform?: string;
      status?: string;
      token?: string;
      user_id?: number;
    };
  };
  message?: string;
  push_token?: {
    id?: number;
    platform?: string;
    status?: string;
    token?: string;
    user_id?: number;
  };
};

export async function registerPushTokenWithBackend(
  authToken: string,
  payload: RegisterPushTokenPayload,
) {
  const result = await requestMobileApi<RegisterPushTokenResponse>(
    "/notifications/register-token",
    {
      body: payload,
      method: "POST",
      token: authToken,
    },
  );

  if (!result.ok) {
    return {
      error: result.error,
      ok: false as const,
      status: result.status,
    };
  }

  return {
    message:
      result.data?.data?.message ??
      result.data?.message ??
      "Notifications are ready.",
    ok: true as const,
    pushToken: result.data?.data?.push_token ?? result.data?.push_token ?? null,
    status: result.status,
  };
}

export async function unregisterPushTokenWithBackend(
  authToken: string,
  token: string,
) {
  return requestMobileApi("/notifications/unregister-token", {
    body: { token },
    method: "POST",
    token: authToken,
  });
}
