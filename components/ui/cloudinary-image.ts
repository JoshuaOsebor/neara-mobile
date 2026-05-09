export type CloudinaryImagePreset =
  | "gallery"
  | "hero"
  | "productCard"
  | "storeCard";

const CLOUDINARY_HOST_PATTERN = /(^|\.)res\.cloudinary\.com$/i;

const CLOUDINARY_PRESET_TRANSFORMS: Record<CloudinaryImagePreset, string> = {
  gallery: "f_auto,q_auto,w_960,c_limit",
  hero: "f_auto,q_auto,w_1600,c_limit",
  productCard: "f_auto,q_auto,w_720,c_limit",
  storeCard: "f_auto,q_auto,w_640,c_limit",
};

function findUploadMarker(pathname: string) {
  return pathname.match(/\/(image|video|raw)\/upload\//i);
}

function getPathAfterUpload(pathname: string, uploadMarker: string) {
  const uploadIndex = pathname.indexOf(uploadMarker);

  if (uploadIndex < 0) {
    return null;
  }

  return pathname.slice(uploadIndex + uploadMarker.length);
}

function hasCloudinaryVersionSegment(pathAfterUpload: string) {
  return /(^|\/)v\d+(\/|$)/.test(pathAfterUpload);
}

function startsWithVersionSegment(pathAfterUpload: string) {
  return /^v\d+(\/|$)/.test(pathAfterUpload);
}

export function isCloudinaryUrl(uri?: string | null) {
  const normalized = String(uri || "").trim();

  if (!normalized) {
    return false;
  }

  try {
    const parsed = new URL(normalized);
    return CLOUDINARY_HOST_PATTERN.test(parsed.hostname);
  } catch {
    return false;
  }
}

export function getCloudinaryOptimizedUrl(
  uri?: string | null,
  preset?: CloudinaryImagePreset | null,
) {
  const normalized = String(uri || "").trim();

  if (!normalized || !preset) {
    return normalized || null;
  }

  try {
    const parsed = new URL(normalized);

    if (!CLOUDINARY_HOST_PATTERN.test(parsed.hostname)) {
      return normalized;
    }

    const uploadMarkerMatch = findUploadMarker(parsed.pathname);

    if (!uploadMarkerMatch) {
      return normalized;
    }

    const uploadMarker = uploadMarkerMatch[0];
    const pathAfterUpload = getPathAfterUpload(parsed.pathname, uploadMarker);

    if (!pathAfterUpload) {
      return normalized;
    }

    if (!hasCloudinaryVersionSegment(pathAfterUpload)) {
      return normalized;
    }

    if (!startsWithVersionSegment(pathAfterUpload)) {
      return normalized;
    }

    const transformedPath = parsed.pathname.replace(
      uploadMarker,
      `${uploadMarker}${CLOUDINARY_PRESET_TRANSFORMS[preset]}/`,
    );

    return `${parsed.origin}${transformedPath}${parsed.search}${parsed.hash}`;
  } catch {
    return normalized;
  }
}