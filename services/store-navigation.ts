import type { Href } from "expo-router";

import type { MobileUser } from "@/services/mobile-session";

function hasStoreModeAccess(session: MobileUser) {
  return (
    session.isStoreOwner ||
    session.storePlan === "basic" ||
    session.storeSubscriptionStatus === "active" ||
    session.storeSubscriptionStatus === "expired" ||
    session.storeSubscriptionStatus === "inactive"
  );
}

export function isStoreSetupComplete(session: MobileUser) {
  const hasStoreId = Boolean(String(session.primaryStoreId || "").trim());
  const hasName = Boolean(session.primaryStoreName.trim());
  const hasCategory = Boolean(session.primaryStoreCategory.trim());
  const hasAddress = Boolean(session.primaryStoreAddress.trim());
  const hasPin =
    typeof session.primaryStoreLatitude === "number" &&
    Number.isFinite(session.primaryStoreLatitude) &&
    typeof session.primaryStoreLongitude === "number" &&
    Number.isFinite(session.primaryStoreLongitude);

  return hasStoreId && hasName && hasCategory && hasAddress && hasPin;
}

export function resolveMyStoreHref(session: MobileUser): Href {
  if (!hasStoreModeAccess(session)) {
    return "/store-mode";
  }

  const primaryStoreId = String(session.primaryStoreId || "").trim();

  if (!primaryStoreId) {
    return "/store-mode";
  }

  if (!isStoreSetupComplete(session)) {
    return `/store/edit?store=${primaryStoreId}` as Href;
  }

  return `/store/${primaryStoreId}` as Href;
}
