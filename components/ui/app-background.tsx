import { LinearGradient } from "expo-linear-gradient";
import type { ReactNode } from "react";
import { StyleSheet, View } from "react-native";

import { theme } from "@/constants/theme";
import { createThemedStyles, tc } from "@/constants/color-mode";

export function AppBackground() {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <LinearGradient colors={tc(theme.gradients.screen, "background")} style={StyleSheet.absoluteFill} />
      <View style={styles.topGlow} />
      <View style={styles.sideGlow} />
      <View style={styles.bottomGlow} />
    </View>
  );
}

const styles = createThemedStyles({
  topGlow: {
    position: "absolute",
    top: -120,
    left: -40,
    width: 340,
    height: 340,
    borderRadius: 999,
    backgroundColor: theme.colors.glow,
    opacity: 0.9,
  },
  sideGlow: {
    position: "absolute",
    top: "28%",
    right: -120,
    width: 300,
    height: 300,
    borderRadius: 999,
    backgroundColor: theme.colors.glowSoft,
    opacity: 0.95,
  },
  bottomGlow: {
    position: "absolute",
    bottom: -160,
    left: "12%",
    width: 360,
    height: 360,
    borderRadius: 999,
    backgroundColor: "rgba(122, 163, 255, 0.10)",
  },
});

/**
 * Gives every navigator screen its own opaque Neara background, so pages never
 * show through each other while sliding or fading between them.
 */
export function ScreenSurface({ children }: { children: ReactNode }) {
  return (
    <View style={surfaceStyles.fill}>
      <AppBackground />
      {children}
    </View>
  );
}

export function screenBackgroundLayout({ children }: { children: ReactNode }) {
  return <ScreenSurface>{children}</ScreenSurface>;
}

const surfaceStyles = StyleSheet.create({
  fill: {
    flex: 1,
  },
});
