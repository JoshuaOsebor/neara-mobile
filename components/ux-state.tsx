import { useEffect, useRef } from "react";
import {
  ActivityIndicator,
  Animated,
  Easing,
  Text,
  View,
} from "react-native";

import { theme } from "@/constants/theme";
import { useProgressiveLoadingCopy } from "@/hooks/use-progressive-loading-copy";
import { createThemedStyles, tc } from "@/constants/color-mode";

function useShimmerAnimation() {
  const shimmer = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(shimmer, {
          toValue: 1,
          duration: 860,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
        Animated.timing(shimmer, {
          toValue: 0,
          duration: 860,
          easing: Easing.inOut(Easing.ease),
          useNativeDriver: true,
        }),
      ]),
    );
    animation.start();
    return () => animation.stop();
  }, [shimmer]);

  return shimmer.interpolate({ inputRange: [0, 1], outputRange: [0.38, 0.72] });
}

export function LoadingCard({
  message,
  detail,
  activeSince,
}: {
  message: string;
  detail?: string;
  activeSince?: number | null;
}) {
  const progressive = useProgressiveLoadingCopy({
    active: true,
  });
  const elapsedMs = activeSince ? Math.max(0, Date.now() - activeSince) : 0;
  const fallbackDetail =
    elapsedMs >= 18000
      ? "Check your internet connection or try again."
      : elapsedMs >= 7000
        ? "This is taking longer than usual..."
        : progressive.message;

  return (
    <View style={styles.statusCard}>
      <ActivityIndicator color={tc(theme.colors.accent)} size="small" />
      <Text style={styles.statusTitle}>{message}</Text>
      {detail || fallbackDetail ? (
        <Text style={styles.statusBody}>{detail || fallbackDetail}</Text>
      ) : null}
    </View>
  );
}

export function EmptyCard({
  title,
  detail,
  icon,
}: {
  title: string;
  detail: string;
  icon?: string;
}) {
  return (
    <View style={styles.statusCard}>
      {icon ? <Text style={styles.statusIcon}>{icon}</Text> : null}
      <Text style={styles.statusTitle}>{title}</Text>
      <Text style={styles.statusBody}>{detail}</Text>
    </View>
  );
}

export function ErrorCard({
  title,
  detail,
}: {
  title: string;
  detail: string;
}) {
  return (
    <View style={[styles.statusCard, styles.errorCard]}>
      <Text style={styles.statusIcon}>⚠️</Text>
      <Text style={styles.statusTitle}>{title}</Text>
      <Text style={styles.statusBody}>{detail}</Text>
    </View>
  );
}

export function SkeletonCard({ height = 92 }: { height?: number }) {
  const shimmerOpacity = useShimmerAnimation();

  return (
    <Animated.View
      style={[styles.skeletonCard, { height, opacity: shimmerOpacity }]}
    />
  );
}

const styles = createThemedStyles({
  statusCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.borderSoft,
    backgroundColor: theme.colors.surfaceCard,
    paddingHorizontal: 16,
    paddingVertical: 20,
    alignItems: "center",
    justifyContent: "center",
    gap: 8,
  },
  errorCard: {
    borderColor: "rgba(255,194,214,0.18)",
    backgroundColor: "rgba(133, 54, 98, 0.18)",
  },
  statusIcon: {
    fontSize: 28,
    marginBottom: 2,
  },
  statusTitle: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "800",
    textAlign: "center",
  },
  statusBody: {
    color: theme.colors.mutedText,
    fontSize: 13,
    lineHeight: 18,
    textAlign: "center",
  },
  skeletonCard: {
    borderRadius: 18,
    borderWidth: 1,
    borderColor: theme.colors.borderSoft,
    backgroundColor: theme.colors.surfaceElevated,
  },
});
