import {
  Image as ExpoImage,
  ImageBackground as ExpoImageBackground,
  type ImageBackgroundProps as ExpoImageBackgroundProps,
  type ImageProps as ExpoImageProps,
} from "expo-image";
import { memo, useEffect, useMemo, useState } from "react";
import { View } from "react-native";

import {
  getCloudinaryOptimizedUrl,
  type CloudinaryImagePreset,
} from "@/components/ui/cloudinary-image";

const DEFAULT_PLACEHOLDER_HASH = "L6PZfSi_.AyE_3t7t7R**0o#DgR4";

function normalizeImageUri(uri?: string | null) {
  const normalized = String(uri || "").trim();
  return normalized || null;
}

function isCacheableRemoteUri(uri: string) {
  return /^https?:\/\//i.test(uri);
}

function buildImageSource(
  uri?: string | null,
  cloudinaryPreset?: CloudinaryImagePreset,
) {
  const normalizedUri = normalizeImageUri(uri);

  if (!normalizedUri) {
    return null;
  }

  const resolvedUri =
    getCloudinaryOptimizedUrl(normalizedUri, cloudinaryPreset) || normalizedUri;

  if (isCacheableRemoteUri(resolvedUri)) {
    return {
      cacheKey: resolvedUri,
      uri: resolvedUri,
    };
  }

  return resolvedUri;
}

type AppImageProps = Omit<ExpoImageProps, "placeholder" | "source"> & {
  cloudinaryPreset?: CloudinaryImagePreset;
  fallbackBackgroundColor?: string;
  fallbackSource?: number;
  placeholder?: ExpoImageProps["placeholder"];
  uri?: string | null;
};

function AppImageComponent({
  cachePolicy,
  cloudinaryPreset,
  contentFit = "cover",
  fallbackBackgroundColor = "rgba(255,255,255,0.05)",
  fallbackSource,
  onError,
  placeholder,
  placeholderContentFit,
  transition,
  uri,
  ...props
}: AppImageProps) {
  const normalizedUri = normalizeImageUri(uri);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [normalizedUri]);

  const source = useMemo(() => {
    if (hasError) {
      return fallbackSource ?? null;
    }

    return (
      buildImageSource(normalizedUri, cloudinaryPreset) ??
      fallbackSource ??
      null
    );
  }, [cloudinaryPreset, fallbackSource, hasError, normalizedUri]);

  if (!source) {
    return (
      <View
        style={[props.style, { backgroundColor: fallbackBackgroundColor }]}
      />
    );
  }

  return (
    <ExpoImage
      {...props}
      cachePolicy={cachePolicy ?? "memory-disk"}
      contentFit={contentFit}
      onError={(event) => {
        setHasError(true);
        onError?.(event);
      }}
      placeholder={placeholder ?? DEFAULT_PLACEHOLDER_HASH}
      placeholderContentFit={placeholderContentFit ?? contentFit}
      recyclingKey={props.recyclingKey ?? normalizedUri}
      source={source}
      transition={transition ?? 200}
    />
  );
}

type AppImageBackgroundProps = Omit<
  ExpoImageBackgroundProps,
  "placeholder" | "source"
> & {
  cloudinaryPreset?: CloudinaryImagePreset;
  fallbackBackgroundColor?: string;
  placeholder?: ExpoImageBackgroundProps["placeholder"];
  uri?: string | null;
};

function AppImageBackgroundComponent({
  cachePolicy,
  children,
  cloudinaryPreset,
  contentFit = "cover",
  fallbackBackgroundColor = "rgba(255,255,255,0.04)",
  onError,
  placeholder,
  placeholderContentFit,
  style,
  transition,
  uri,
  ...props
}: AppImageBackgroundProps) {
  const normalizedUri = normalizeImageUri(uri);
  const [hasError, setHasError] = useState(false);

  useEffect(() => {
    setHasError(false);
  }, [normalizedUri]);

  const source = useMemo(() => {
    if (hasError) {
      return null;
    }

    return buildImageSource(normalizedUri, cloudinaryPreset);
  }, [cloudinaryPreset, hasError, normalizedUri]);

  if (!source) {
    return (
      <View style={[style, { backgroundColor: fallbackBackgroundColor }]}>
        {children}
      </View>
    );
  }

  return (
    <ExpoImageBackground
      {...props}
      cachePolicy={cachePolicy ?? "memory-disk"}
      contentFit={contentFit}
      onError={(event) => {
        setHasError(true);
        onError?.(event);
      }}
      placeholder={placeholder ?? DEFAULT_PLACEHOLDER_HASH}
      placeholderContentFit={placeholderContentFit ?? contentFit}
      recyclingKey={props.recyclingKey ?? normalizedUri}
      source={source}
      style={style}
      transition={transition ?? 120}
    >
      {children}
    </ExpoImageBackground>
  );
}

export const AppImage = memo(AppImageComponent);
export const AppImageBackground = memo(AppImageBackgroundComponent);

export { isCacheableRemoteUri, normalizeImageUri };
