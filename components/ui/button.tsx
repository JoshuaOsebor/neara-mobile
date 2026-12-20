import { LinearGradient } from "expo-linear-gradient";
import { useRef } from "react";
import {
  Animated,
  Pressable,
  Text,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { theme } from "@/constants/theme";
import { createThemedStyles, tc } from "@/constants/color-mode";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger";

export function Button({
  label,
  onPress,
  disabled,
  variant = "primary",
  style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  variant?: ButtonVariant;
  style?: StyleProp<ViewStyle>;
}) {
  const pressScale = useRef(new Animated.Value(1)).current;

  const handlePressIn = () => {
    Animated.spring(pressScale, {
      toValue: 0.965,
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
      bounciness: 5,
    }).start();
  };

  return (
    <Animated.View style={{ transform: [{ scale: pressScale }] }}>
      <Pressable
        disabled={disabled}
        onPress={onPress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={({ pressed }) => [
          styles.button,
          variant === "secondary" && styles.secondary,
          variant === "ghost" && styles.ghost,
          variant === "danger" && styles.danger,
          pressed && !disabled && styles.buttonPressed,
          style,
        ]}
      >
        {variant === "primary" ? (
          <View
            style={[
              styles.primaryShell,
              disabled && styles.primaryShellDisabled,
            ]}
          >
            <LinearGradient
              colors={tc(disabled
                  ? theme.gradients.primaryButtonDisabled
                  : theme.gradients.primaryButton, "background")}
              end={{ x: 1, y: 1 }}
              start={{ x: 0, y: 0 }}
              style={styles.primaryFill}
            >
              <View style={styles.primaryHighlight} />
              <Text
                style={[
                  styles.label,
                  styles.primaryLabel,
                  disabled && styles.primaryLabelDisabled,
                ]}
              >
                {label}
              </Text>
            </LinearGradient>
          </View>
        ) : (
          <View style={styles.innerFill}>
            {variant === "secondary" ? (
              <View style={styles.secondaryHighlight} />
            ) : null}
            <Text
              style={[
                styles.label,
                variant === "secondary" && styles.secondaryLabel,
                variant === "ghost" && styles.ghostLabel,
                variant === "danger" && styles.dangerLabel,
                disabled && styles.disabledLabel,
              ]}
            >
              {label}
            </Text>
          </View>
        )}
      </Pressable>
    </Animated.View>
  );
}

const styles = createThemedStyles({
  button: {
    alignItems: "center",
    justifyContent: "center",
    minHeight: theme.controls.actionButtonMinHeight,
    borderRadius: theme.button.radius,
    overflow: "visible",
    width: "100%",
    shadowColor: theme.button.primaryShadow,
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.22,
    shadowRadius: 20,
    elevation: 6,
  },
  buttonPressed: {
    shadowOpacity: 0.1,
    elevation: 2,
  },
  primaryShell: {
    width: "100%",
    minHeight: theme.controls.actionButtonMinHeight,
    borderRadius: theme.button.radius,
    overflow: "hidden",
    borderWidth: 1,
    borderColor: theme.button.primaryBorder,
    backgroundColor: theme.button.primaryBackground,
  },
  primaryShellDisabled: {
    borderColor: "rgba(180,197,229,0.18)",
    shadowOpacity: 0,
    elevation: 0,
  },
  primaryFill: {
    width: "100%",
    minHeight: theme.controls.actionButtonMinHeight,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 15,
  },
  innerFill: {
    width: "100%",
    minHeight: theme.controls.actionButtonMinHeight,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 20,
    paddingVertical: 15,
    borderRadius: theme.button.radius,
    overflow: "hidden",
  },
  secondary: {
    backgroundColor: theme.button.secondaryBackground,
    borderColor: theme.button.secondaryBorder,
    borderWidth: 1,
    shadowColor: theme.colors.shadow,
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.1,
    shadowRadius: 14,
    elevation: 2,
  },
  ghost: {
    backgroundColor: "transparent",
    borderColor: "transparent",
    shadowOpacity: 0,
    elevation: 0,
  },
  danger: {
    backgroundColor: theme.colors.danger,
  },
  label: {
    color: theme.colors.primaryTextOnAccent,
    fontSize: 15,
    fontWeight: "800",
    letterSpacing: 0.1,
  },
  primaryLabel: {
    textShadowColor: "rgba(7,11,24,0.18)",
    textShadowOffset: { width: 0, height: 1 },
    textShadowRadius: 6,
  },
  primaryLabelDisabled: {
    color: "rgba(240,245,255,0.78)",
  },
  secondaryLabel: {
    color: theme.colors.text,
  },
  ghostLabel: {
    color: theme.colors.text,
  },
  dangerLabel: {
    color: theme.colors.text,
  },
  disabledLabel: {
    color: "rgba(190,203,228,0.82)",
  },
  primaryHighlight: {
    position: "absolute",
    top: 1,
    left: 1,
    right: 1,
    height: "54%",
    borderTopLeftRadius: theme.button.radius,
    borderTopRightRadius: theme.button.radius,
    backgroundColor: theme.button.primaryHighlight,
  },
  secondaryHighlight: {
    position: "absolute",
    top: 1,
    left: 1,
    right: 1,
    height: "52%",
    borderTopLeftRadius: theme.button.radius,
    borderTopRightRadius: theme.button.radius,
    backgroundColor: theme.button.secondaryHighlight,
  },
}, {
  keepColor: ["label", "primaryLabel", "primaryLabelDisabled"],
});
