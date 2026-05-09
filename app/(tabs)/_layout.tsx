import { Stack } from "expo-router";

import { DrawerProvider } from "@/components/navigation/drawer-provider";

export default function TabLayout() {
  return (
    <DrawerProvider>
      <Stack
        screenOptions={{
          headerShown: false,
          contentStyle: {
            backgroundColor: "transparent",
          },
          animation: "fade",
          animationDuration: 200,
        }}
      >
        <Stack.Screen
          name="home"
          options={{
            animation: "fade",
          }}
        />
        <Stack.Screen name="chats" />
        <Stack.Screen
          name="search"
          options={{
            animation: "fade",
          }}
        />
        <Stack.Screen name="saved" />
        <Stack.Screen name="profile" />
      </Stack>
    </DrawerProvider>
  );
}
