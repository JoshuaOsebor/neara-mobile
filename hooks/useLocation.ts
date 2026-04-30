import { useCallback, useEffect, useRef, useState } from "react";

import {
    getCachedUserLocation,
    getCurrentUserLocation,
    getForegroundLocationPermission,
    requestForegroundLocationPermission,
    type LocationPermissionState,
    type UserCoordinates,
} from "@/services/location";

type UseLocationState = {
  coordinates: UserCoordinates | null;
  errorMessage: string;
  isLoading: boolean;
  permissionStatus: LocationPermissionState;
};

const DEFAULT_STATE: UseLocationState = {
  coordinates: getCachedUserLocation(),
  errorMessage: "",
  isLoading: false,
  permissionStatus: "undetermined",
};

export function useLocation(options?: { requestOnMount?: boolean }) {
  const requestOnMount = options?.requestOnMount ?? true;
  const [state, setState] = useState<UseLocationState>({
    ...DEFAULT_STATE,
    isLoading: requestOnMount,
  });
  const hasLoadedRef = useRef(false);

  const resolveLocation = useCallback(
    async (config?: {
      forceRefresh?: boolean;
      requestPermission?: boolean;
      silent?: boolean;
    }) => {
      if (__DEV__) {
        console.info("[useLocation] resolveLocation start", {
          forceRefresh: Boolean(config?.forceRefresh),
          requestPermission: config?.requestPermission !== false,
        });
      }

      if (!config?.silent) {
        setState((current) => ({
          ...current,
          errorMessage: "",
          isLoading: true,
        }));
      }

      try {
        let permissionStatus = await getForegroundLocationPermission();

        if (
          permissionStatus !== "granted" &&
          config?.requestPermission !== false
        ) {
          permissionStatus = await requestForegroundLocationPermission();
        }

        if (__DEV__) {
          console.info("[useLocation] permission stage result", {
            permissionStatus,
          });
        }

        if (permissionStatus !== "granted") {
          setState((current) => ({
            ...current,
            errorMessage:
              permissionStatus === "denied"
                ? "Location access is off. Turn it on if you want the map to center on you."
                : "",
            isLoading: config?.silent ? current.isLoading : false,
            permissionStatus,
          }));

          if (__DEV__) {
            console.warn(
              "[useLocation] location resolution aborted: permission not granted",
              {
                permissionStatus,
              },
            );
          }

          return null;
        }

        const coordinates = await getCurrentUserLocation({
          forceRefresh: config?.forceRefresh,
        });

        setState({
          coordinates,
          errorMessage: "",
          isLoading: false,
          permissionStatus,
        });

        if (__DEV__) {
          console.info("[useLocation] location resolution success", {
            accuracy: coordinates.accuracy,
            latitude: coordinates.latitude,
            longitude: coordinates.longitude,
            permissionStatus,
          });
        }

        return coordinates;
      } catch (error) {
        setState((current) => ({
          ...current,
          errorMessage:
            "We couldn't get your location just yet. Try again in a moment.",
          isLoading: config?.silent ? current.isLoading : false,
        }));

        if (__DEV__) {
          console.error("[useLocation] location resolution failed", {
            error:
              error instanceof Error ? error.message : "Unknown location error",
          });
        }

        return null;
      }
    },
    [],
  );

  useEffect(() => {
    if (!requestOnMount || hasLoadedRef.current) {
      return;
    }

    hasLoadedRef.current = true;
    void resolveLocation({ requestPermission: true });
  }, [requestOnMount, resolveLocation]);

  return {
    ...state,
    refreshLocation: () =>
      resolveLocation({ forceRefresh: true, requestPermission: true }),
    refreshLocationSilently: () =>
      resolveLocation({
        forceRefresh: true,
        requestPermission: false,
        silent: true,
      }),
    requestLocationPermission: () =>
      resolveLocation({ forceRefresh: false, requestPermission: true }),
  };
}
