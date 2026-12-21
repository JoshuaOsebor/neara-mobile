import { Alert, Platform } from "react-native";

/** Native "are you sure?" pop-up, with a browser fallback for the web build. */
export function confirmDestructive(options: {
  confirmLabel: string;
  message: string;
  onConfirm: () => void;
  title: string;
}) {
  if (Platform.OS === "web") {
    if (window.confirm(`${options.title}\n\n${options.message}`)) {
      options.onConfirm();
    }
    return;
  }

  Alert.alert(options.title, options.message, [
    { style: "cancel", text: "Cancel" },
    {
      onPress: options.onConfirm,
      style: "destructive",
      text: options.confirmLabel,
    },
  ]);
}
