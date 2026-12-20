import type { Href } from "expo-router";

import type { MobileUser } from "@/services/mobile-session";

type StoreSetupFields = {
  address?: string | null;
  category?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  storeId?: string | null;
  storeName?: string | null;
};

function hasStoreModeAccess(session: MobileUser) {
  return (
    session.isStoreOwner ||
    session.storePlan === "basic" ||
    session.storeSubscriptionStatus === "active" ||
    session.storeSubscriptionStatus === "expired" ||
    session.storeSubscriptionStatus === "inactive"
  );
}

export function hasCompletedStoreSetup(fields: StoreSetupFields) {
  const hasStoreId = Boolean(String(fields.storeId || "").trim());
  const hasName = Boolean(String(fields.storeName || "").trim());
  const hasCategory = Boolean(String(fields.category || "").trim());
  const hasAddress = Boolean(String(fields.address || "").trim());
  const hasPin =
    typeof fields.latitude === "number" &&
    Number.isFinite(fields.latitude) &&
    typeof fields.longitude === "number" &&
    Number.isFinite(fields.longitude);

  return hasStoreId && hasName && hasCategory && hasAddress && hasPin;
}

export function isStoreSetupComplete(session: MobileUser) {
  return hasCompletedStoreSetup({
    address: session.primaryStoreAddress,
    category: session.primaryStoreCategory,
    latitude: session.primaryStoreLatitude,
    longitude: session.primaryStoreLongitude,
    storeId: session.primaryStoreId,
    storeName: session.primaryStoreName,
  });
}

export function resolveMyStoreHref(session: MobileUser): Href & string {
  if (!hasStoreModeAccess(session)) {
    return "/store-mode";
  }

  const primaryStoreId = String(session.primaryStoreId || "").trim();

  if (!primaryStoreId) {
    return "/store-mode";
  }

  if (!isStoreSetupComplete(session)) {
    return `/store/edit?store=${primaryStoreId}&setup=1` as Href & string;
  }

  return `/store/${primaryStoreId}` as Href & string;
}
