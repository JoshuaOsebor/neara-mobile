import { useRouter, type Href } from "expo-router";
import { useRef } from "react";
import {
  Animated,
  Pressable,
  Text,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { theme } from "@/constants/theme";
import { navigateBackOrFallback } from "@/services/navigation";
import { createThemedStyles } from "@/constants/color-mode";

export function BackPillButton({
  fallbackHref,
  label = "Back",
  navigationMode = "backOrFallback",
  style,
}: {
  fallbackHref: Href;
  label?: string;
  navigationMode?: "backOrFallback" | "replaceFallback";
  style?: StyleProp<ViewStyle>;
}) {
  const router = useRouter();
  const pressScale = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    Animated.spring(pressScale, {
      toValue: 0.95,
      useNativeDriver: true,
      speed: 60,
      bounciness: 0,
    }).start();
  };

  const handlePressOut = () => {
    Animated.spring(pressScale, {
      toValue: 1,
      useNativeDriver: true,
      speed: 40,
      bounciness: 6,
    }).start();
  };

  return (
    <Animated.View
      style={[{ alignSelf: "flex-start", transform: [{ scale: pressScale }] }]}
    >
      <Pressable
        onPress={() => {
          if (navigationMode === "replaceFallback") {
            router.replace(fallbackHref);
            return;
          }

          navigateBackOrFallback(router, fallbackHref);
        }}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={({ pressed }) => [
          styles.button,
          pressed && styles.pressed,
          style,
        ]}
      >
        <Text style={styles.text}>← {label}</Text>
      </Pressable>
    </Animated.View>
  );
}

const styles = createThemedStyles({
  button: {
    backgroundColor: theme.button.secondaryBackground,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.button,
    borderWidth: 1,
    minHeight: theme.controls.actionButtonMinHeight,
    justifyContent: "center",
    minWidth: 92,
    paddingHorizontal: 18,
    paddingVertical: 10,
    ...theme.shadows.soft,
  },
  pressed: {
    opacity: 0.82,
  },
  text: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "700",
  },
});
