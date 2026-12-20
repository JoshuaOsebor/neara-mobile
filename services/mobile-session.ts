import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { useSyncExternalStore } from "react";
import { Platform } from "react-native";

import {
    buildActiveRoles,
    getAccountType,
    type ActiveRole,
} from "@/services/role-access";

export type MobileUser = {
  accountType: ActiveRole;
  authToken: string | null;
  email: string;
  id: string;
  isAdmin: boolean;
  isAuthenticated: boolean;
  isPro: boolean;
  isStoreOwner: boolean;
  messagesSentCount: number;
  name: string;
  phoneNumber: string;
  primaryStoreId: string | null;
  primaryStoreAddress: string;
  primaryStoreCategory: string;
  primaryStoreImageUrl: string;
  primaryStoreLatitude: number | null;
  primaryStoreLongitude: number | null;
  primaryStoreName: string;
  roles: ActiveRole[];
  storePhoneNumber: string;
  storePlan: "basic" | null;
  /** True when the backend just detected that a Pro subscription expired. */
  proSubscriptionExpired: boolean;
  /** ISO date string of when the store subscription expires, or null. */
  storeSubscriptionExpiresAt: string | null;
  /** Backend-reported store subscription state: 'active' | 'expired' | 'inactive' | null. */
  storeSubscriptionStatus: "active" | "expired" | "inactive" | null;
};

const defaultUser: MobileUser = {
  accountType: "user",
  authToken: null,
  email: "",
  id: "",
  isAdmin: false,
  isAuthenticated: false,
  isPro: false,
  isStoreOwner: false,
  messagesSentCount: 0,
  name: "",
  phoneNumber: "",
  primaryStoreId: null,
  primaryStoreAddress: "",
  primaryStoreCategory: "",
  primaryStoreImageUrl: "",
  primaryStoreLatitude: null,
  primaryStoreLongitude: null,
  primaryStoreName: "",
  roles: ["user"],
  storePlan: null,
  storePhoneNumber: "",
  proSubscriptionExpired: false,
  storeSubscriptionExpiresAt: null,
  storeSubscriptionStatus: null,
};

const MOBILE_SESSION_STORAGE_KEY = "neara-mobile-session:v1";
// SecureStore keys may only contain alphanumerics, ".", "-" and "_".
const SECURE_SESSION_STORAGE_KEY = "neara-mobile-session.v1";

let sessionState: MobileUser = defaultUser;
let isSessionHydrated = false;
const listeners = new Set<() => void>();
let sessionPersistenceTask: Promise<void> = Promise.resolve();

function emit() {
  listeners.forEach((listener) => listener());
}

async function readSecureSession() {
  try {
    return await SecureStore.getItemAsync(SECURE_SESSION_STORAGE_KEY);
  } catch (error) {
    console.warn("Failed to read secure mobile session", error);
    return null;
  }
}

async function writeSecureSession(value: string) {
  try {
    await SecureStore.setItemAsync(SECURE_SESSION_STORAGE_KEY, value);
    return true;
  } catch (error) {
    console.warn("Failed to write secure mobile session", error);
    return false;
  }
}

async function clearSecureSession() {
  try {
    await SecureStore.deleteItemAsync(SECURE_SESSION_STORAGE_KEY);
  } catch (error) {
    console.warn("Failed to clear secure mobile session", error);
  }
}

async function persistMobileSession() {
  try {
    const serializedSession = JSON.stringify(sessionState);

    if (Platform.OS === "web") {
      await AsyncStorage.setItem(MOBILE_SESSION_STORAGE_KEY, serializedSession);
      return;
    }

    // Keep the session (it contains the auth token) only in the encrypted
    // store; fall back to AsyncStorage only if SecureStore is unavailable.
    if (await writeSecureSession(serializedSession)) {
      await AsyncStorage.removeItem(MOBILE_SESSION_STORAGE_KEY);
    } else {
      await AsyncStorage.setItem(MOBILE_SESSION_STORAGE_KEY, serializedSession);
    }
  } catch (error) {
    console.warn("Failed to persist mobile session", error);
  }
}

function enqueueSessionPersistence(task: () => Promise<void>) {
  sessionPersistenceTask = sessionPersistenceTask
    .catch(() => undefined)
    .then(task);

  return sessionPersistenceTask;
}

async function clearPersistedMobileSession() {
  try {
    if (Platform.OS === "web") {
      await AsyncStorage.removeItem(MOBILE_SESSION_STORAGE_KEY);
      return;
    }

    await AsyncStorage.removeItem(MOBILE_SESSION_STORAGE_KEY);
    await clearSecureSession();
  } catch (error) {
    console.warn("Failed to clear mobile session", error);
  }
}

function sanitizeMobileSession(value: unknown): MobileUser | null {
  if (!value || typeof value !== "object") {
    return null;
  }

  const parsed = value as Partial<MobileUser>;
  const normalizedRoles = Array.isArray(parsed.roles)
    ? parsed.roles
        .filter((role): role is ActiveRole => typeof role === "string")
        .map((role) => role.trim().toLowerCase() as ActiveRole)
    : [];
  const hasProRole = normalizedRoles.includes("pro");
  const hasStoreOwnerRole = normalizedRoles.includes("store_owner");
  const authToken =
    typeof parsed.authToken === "string" && parsed.authToken.trim()
      ? parsed.authToken
      : null;
  const isAuthenticated = Boolean(parsed.isAuthenticated) && Boolean(authToken);
  const isPro =
    isAuthenticated &&
    (Boolean(parsed.isPro) || hasProRole || parsed.accountType === "pro");
  const isStoreOwner =
    isAuthenticated &&
    (Boolean(parsed.isStoreOwner) ||
      hasStoreOwnerRole ||
      (typeof parsed.primaryStoreId === "string" &&
        Boolean(parsed.primaryStoreId.trim())));
  const roles = buildActiveRoles(isPro, isStoreOwner);

  return {
    accountType: getAccountType(isPro),
    authToken,
    email:
      isAuthenticated && typeof parsed.email === "string"
        ? parsed.email
        : defaultUser.email,
    id:
      isAuthenticated && typeof parsed.id === "string"
        ? parsed.id
        : defaultUser.id,
    isAdmin: isAuthenticated && Boolean(parsed.isAdmin),
    isAuthenticated,
    isPro,
    isStoreOwner,
    messagesSentCount:
      isAuthenticated && Number.isFinite(Number(parsed.messagesSentCount))
        ? Number(parsed.messagesSentCount)
        : 0,
    name:
      isAuthenticated && typeof parsed.name === "string"
        ? parsed.name
        : defaultUser.name,
    phoneNumber:
      isAuthenticated && typeof parsed.phoneNumber === "string"
        ? parsed.phoneNumber
        : "",
    primaryStoreAddress:
      isAuthenticated && typeof parsed.primaryStoreAddress === "string"
        ? parsed.primaryStoreAddress
        : "",
    primaryStoreCategory:
      isAuthenticated && typeof parsed.primaryStoreCategory === "string"
        ? parsed.primaryStoreCategory
        : "",
    primaryStoreId:
      isAuthenticated &&
      typeof parsed.primaryStoreId === "string" &&
      parsed.primaryStoreId.trim()
        ? parsed.primaryStoreId
        : null,
    primaryStoreImageUrl:
      isAuthenticated && typeof parsed.primaryStoreImageUrl === "string"
        ? parsed.primaryStoreImageUrl
        : "",
    primaryStoreLatitude:
      isAuthenticated && Number.isFinite(Number(parsed.primaryStoreLatitude))
        ? Number(parsed.primaryStoreLatitude)
        : null,
    primaryStoreLongitude:
      isAuthenticated && Number.isFinite(Number(parsed.primaryStoreLongitude))
        ? Number(parsed.primaryStoreLongitude)
        : null,
    primaryStoreName:
      isAuthenticated && typeof parsed.primaryStoreName === "string"
        ? parsed.primaryStoreName
        : "",
    roles,
    storePhoneNumber:
      isAuthenticated && typeof parsed.storePhoneNumber === "string"
        ? parsed.storePhoneNumber
        : "",
    storePlan: parsed.storePlan === "basic" ? parsed.storePlan : null,
    proSubscriptionExpired:
      isAuthenticated && Boolean(parsed.proSubscriptionExpired),
    storeSubscriptionExpiresAt:
      isAuthenticated && typeof parsed.storeSubscriptionExpiresAt === "string"
        ? parsed.storeSubscriptionExpiresAt
        : null,
    storeSubscriptionStatus:
      isAuthenticated &&
      (parsed.storeSubscriptionStatus === "active" ||
        parsed.storeSubscriptionStatus === "expired" ||
        parsed.storeSubscriptionStatus === "inactive")
        ? parsed.storeSubscriptionStatus
        : null,
  };
}

export function getMobileSession() {
  return sessionState;
}

export function updateMobileSession(next: Partial<MobileUser>) {
  sessionState = sanitizeMobileSession({
    ...sessionState,
    ...next,
  }) ?? { ...defaultUser };
  emit();

  return enqueueSessionPersistence(() => persistMobileSession());
}

export function resetMobileSession() {
  sessionState = {
    ...defaultUser,
  };
  emit();

  return enqueueSessionPersistence(() => clearPersistedMobileSession());
}

export function useMobileSession() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getMobileSession,
    getMobileSession,
  );
}

export function getMobileSessionHydrated() {
  return isSessionHydrated;
}

export function useMobileSessionHydrated() {
  return useSyncExternalStore(
    (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    getMobileSessionHydrated,
    getMobileSessionHydrated,
  );
}

export async function hydrateMobileSession() {
  if (isSessionHydrated) {
    return sessionState;
  }

  try {
    let storedValue: string | null = null;

    if (Platform.OS === "web") {
      storedValue = await AsyncStorage.getItem(MOBILE_SESSION_STORAGE_KEY);
    } else {
      const asyncValue = await AsyncStorage.getItem(MOBILE_SESSION_STORAGE_KEY);
      const secureValue = await readSecureSession();

      storedValue = secureValue || asyncValue;

      // Migrate a legacy plain-text copy into the secure store.
      if (storedValue && secureValue !== storedValue) {
        if (await writeSecureSession(storedValue)) {
          await AsyncStorage.removeItem(MOBILE_SESSION_STORAGE_KEY);
        }
      } else if (secureValue && asyncValue) {
        await AsyncStorage.removeItem(MOBILE_SESSION_STORAGE_KEY);
      }
    }

    if (storedValue) {
      const parsed = JSON.parse(storedValue) as unknown;
      const sanitized = sanitizeMobileSession(parsed);

      if (sanitized) {
        sessionState = sanitized;
      }
    }
  } catch (error) {
    console.warn("Failed to hydrate mobile session", error);
  } finally {
    isSessionHydrated = true;
    emit();
  }

  return sessionState;
}
