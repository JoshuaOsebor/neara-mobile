import { Redirect } from "expo-router";

// Owners can now read their chats without Pro; kept for older links.
export default function StoreLockedChatsScreen() {
  return <Redirect href="/store/chats" />;
}
