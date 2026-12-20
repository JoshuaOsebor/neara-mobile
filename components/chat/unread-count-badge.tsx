import { Text, View } from "react-native";

import { createThemedStyles } from "@/constants/color-mode";
import { theme } from "@/constants/theme";

/** WhatsApp-style blue count shown on a conversation with unread messages. */
export function UnreadCountBadge({ count }: { count: number }) {
  if (!Number.isFinite(count) || count < 1) {
    return null;
  }

  const label = count > 99 ? "99+" : String(count);

  return (
    <View
      accessibilityLabel={`${count} unread message${count === 1 ? "" : "s"}`}
      style={styles.badge}
    >
      <Text style={styles.text}>{label}</Text>
    </View>
  );
}

const styles = createThemedStyles(
  {
    badge: {
      alignItems: "center",
      backgroundColor: theme.colors.accent,
      borderRadius: 999,
      height: 22,
      justifyContent: "center",
      minWidth: 22,
      paddingHorizontal: 7,
    },
    text: {
      color: "#FFFFFF",
      fontSize: 12,
      fontVariant: ["tabular-nums"],
      fontWeight: "800",
    },
  },
  { keepColor: ["text"] },
);
