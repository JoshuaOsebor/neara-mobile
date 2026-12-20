import { useEffect, useRef } from "react";
import {
  Animated,
  Easing,
  View,
} from "react-native";
import { createThemedStyles } from "@/constants/color-mode";

function useShimmerOpacity() {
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

  return shimmer.interpolate({ inputRange: [0, 1], outputRange: [0.5, 1.0] });
}

export function SavedStoreSkeleton() {
  const shimmerOpacity = useShimmerOpacity();

  return (
    <Animated.View style={[styles.card, { opacity: shimmerOpacity }]}>
      <View style={styles.row}>
        <View style={styles.leftRail}>
          <View style={styles.image} />
          <View style={styles.savedButton} />
        </View>

        <View style={styles.content}>
          <View style={styles.titleRow}>
            <View style={styles.title} />
            <View style={styles.badge} />
          </View>
          <View style={styles.lineMedium} />
          <View style={styles.lineSmall} />
        </View>
      </View>
    </Animated.View>
  );
}

const SHIMMER = "rgba(255,255,255,0.06)";

const styles = createThemedStyles({
  card: {
    backgroundColor: "rgba(17,24,39,0.72)",
    borderColor: "rgba(255,255,255,0.08)",
    borderRadius: 28,
    borderWidth: 1,
    paddingHorizontal: 18,
    paddingVertical: 18,
  },
  row: {
    flexDirection: "row",
    gap: 18,
  },
  leftRail: {
    width: 112,
  },
  image: {
    backgroundColor: SHIMMER,
    borderRadius: 22,
    height: 96,
    width: 96,
  },
  savedButton: {
    backgroundColor: SHIMMER,
    borderRadius: 20,
    height: 48,
    marginTop: 18,
    width: 110,
  },
  content: {
    flex: 1,
    paddingTop: 6,
  },
  titleRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    marginBottom: 18,
  },
  title: {
    backgroundColor: SHIMMER,
    borderRadius: 10,
    height: 28,
    width: "52%",
  },
  badge: {
    backgroundColor: SHIMMER,
    borderRadius: 999,
    height: 32,
    width: 118,
  },
  lineMedium: {
    backgroundColor: SHIMMER,
    borderRadius: 10,
    height: 22,
    marginBottom: 10,
    width: "44%",
  },
  lineSmall: {
    backgroundColor: SHIMMER,
    borderRadius: 10,
    height: 22,
    width: "38%",
  },
});
