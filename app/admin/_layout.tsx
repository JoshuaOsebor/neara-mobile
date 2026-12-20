import { Stack } from "expo-router";

import { screenBackgroundLayout } from "@/components/ui/app-background";

export default function AdminLayout() {
  return (
    <Stack
        screenLayout={screenBackgroundLayout}
      screenOptions={{
        headerShown: false,
        contentStyle: {
          backgroundColor: "transparent",
        },
        animation: "none",
      }}
    />
  );
}
