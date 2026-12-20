import {
  View,
  type ViewProps,
} from "react-native";

import { theme } from "@/constants/theme";
import { createThemedStyles } from "@/constants/color-mode";

export function ScreenCard({ style, ...rest }: ViewProps) {
  return <View {...rest} style={[styles.card, style]} />;
}

const styles = createThemedStyles({
  card: {
    backgroundColor: theme.colors.surfaceCard,
    borderColor: theme.colors.borderStrong,
    borderRadius: theme.radius.card,
    borderWidth: 1,
    overflow: "hidden",
    padding: theme.controls.cardPadding,
    ...theme.shadows.card,
  },
});
