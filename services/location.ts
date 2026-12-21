import * as ExpoLocation from "expo-location";

export type LocationPermissionState = "granted" | "denied" | "undetermined";

export type UserCoordinates = {
  accuracy: number | null;
  fetchedAt: number;
  latitude: number;
  longitude: number;
};

const LOCATION_CACHE_TTL_MS = 2 * 60 * 1000;
export const DEFAULT_MAP_COORDINATES = Object.freeze({
  latitude: 6.60184,
  longitude: 3.35149,
});

let cachedCoordinates: UserCoordinates | null = null;

function normalizePermissionStatus(
  status: ExpoLocation.PermissionStatus | string | undefined,
): LocationPermissionState {
  if (
    status === ExpoLocation.PermissionStatus.GRANTED ||
    status === "granted"
  ) {
    return "granted";
  }

  if (status === ExpoLocation.PermissionStatus.DENIED || status === "denied") {
    return "denied";
  }

  return "undetermined";
}

function isCacheFresh(location: UserCoordinates | null) {
  if (!location) {
    return false;
  }

  return Date.now() - location.fetchedAt < LOCATION_CACHE_TTL_MS;
}

export function getCachedUserLocation() {
  return isCacheFresh(cachedCoordinates) ? cachedCoordinates : null;
}

/** Last coordinates seen this session, even if a few minutes old. */
export function getLastSeenUserLocation() {
  return cachedCoordinates;
}

/**
 * Coordinates for distance filters: asks for permission if needed and falls
 * back to the last ones seen. Null means the location is really unavailable.
 */
export async function resolveLocationForDistance() {
  const cached = getCachedUserLocation();

  if (cached) {
    return cached;
  }

  try {
    let permission = await getForegroundLocationPermission();

    if (permission === "undetermined") {
      permission = await requestForegroundLocationPermission();
    }

    if (permission === "granted") {
      return await getCurrentUserLocation();
    }
  } catch {
    // Fall through to the last known coordinates.
  }

  return cachedCoordinates;
}

export async function getForegroundLocationPermission() {
  if (__DEV__) {
    console.info("[location] checking foreground permission");
  }
  const result = await ExpoLocation.getForegroundPermissionsAsync();
  const status = normalizePermissionStatus(result.status);

  if (__DEV__) {
    console.info("[location] foreground permission status", { status });
  }

  return status;
}

export async function requestForegroundLocationPermission() {
  if (__DEV__) {
    console.info("[location] requesting foreground permission");
  }
  const result = await ExpoLocation.requestForegroundPermissionsAsync();
  const status = normalizePermissionStatus(result.status);

  if (__DEV__) {
    console.info("[location] foreground permission request result", { status });
  }

  return status;
}

export async function getCurrentUserLocation(options?: {
  forceRefresh?: boolean;
}) {
  if (!options?.forceRefresh) {
    const cached = getCachedUserLocation();

    if (cached) {
      if (__DEV__) {
        console.info("[location] using in-memory cached coordinates", {
          accuracy: cached.accuracy,
          latitude: cached.latitude,
          longitude: cached.longitude,
        });
      }
      return cached;
    }
  }

  if (__DEV__) {
    console.info("[location] location fetch start", {
      forceRefresh: Boolean(options?.forceRefresh),
    });
  }

  if (!options?.forceRefresh) {
    try {
      const lastKnown = await ExpoLocation.getLastKnownPositionAsync({
        maxAge: LOCATION_CACHE_TTL_MS,
      });

      if (lastKnown?.coords) {
        cachedCoordinates = {
          accuracy:
            typeof lastKnown.coords.accuracy === "number"
              ? lastKnown.coords.accuracy
              : null,
          fetchedAt: Date.now(),
          latitude: lastKnown.coords.latitude,
          longitude: lastKnown.coords.longitude,
        };

        if (__DEV__) {
          console.info("[location] location fetch success (last known)", {
            accuracy: cachedCoordinates.accuracy,
            latitude: cachedCoordinates.latitude,
            longitude: cachedCoordinates.longitude,
          });
        }

        return cachedCoordinates;
      }
    } catch (error) {
      if (__DEV__) {
        console.warn("[location] last known location lookup failed", {
          error:
            error instanceof Error ? error.message : "Unknown location error",
        });
      }
    }
  }

  const result = await ExpoLocation.getCurrentPositionAsync({
    accuracy: ExpoLocation.Accuracy.High,
  });

  cachedCoordinates = {
    accuracy:
      typeof result.coords.accuracy === "number"
        ? result.coords.accuracy
        : null,
    fetchedAt: Date.now(),
    latitude: result.coords.latitude,
    longitude: result.coords.longitude,
  };

  if (__DEV__) {
    console.info("[location] location fetch success (current)", {
      accuracy: cachedCoordinates.accuracy,
      latitude: cachedCoordinates.latitude,
      longitude: cachedCoordinates.longitude,
    });
  }

  return cachedCoordinates;
}
