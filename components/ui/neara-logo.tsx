import { Image } from "expo-image";
import type { StyleProp, ImageStyle } from "react-native";

const NEARA_LOGO = require("@/assets/images/neara-logo.png");

/** The Neara brand mark (transparent background, works in light and dark). */
export function NearaLogo({
  size = 40,
  style,
}: {
  size?: number;
  style?: StyleProp<ImageStyle>;
}) {
  return (
    <Image
      accessibilityIgnoresInvertColors
      accessibilityLabel="Neara"
      cachePolicy="memory-disk"
      contentFit="contain"
      source={NEARA_LOGO}
      style={[{ width: size, height: size }, style]}
      transition={0}
    />
  );
}
