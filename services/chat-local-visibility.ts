import AsyncStorage from "@react-native-async-storage/async-storage";

const CHAT_VISIBILITY_STORAGE_PREFIX = "neara-chat-hidden:v1";

function buildStorageKey(userId: string, threadKey: string) {
  return `${CHAT_VISIBILITY_STORAGE_PREFIX}:${userId}:${threadKey}`;
}

function normalizeIdList(input: unknown) {
  if (!Array.isArray(input)) {
    return [] as string[];
  }

  return input
    .map((value) =>
      value === null || value === undefined ? "" : String(value),
    )
    .map((value) => value.trim())
    .filter(Boolean);
}

export async function loadHiddenMessageIds(userId: string, threadKey: string) {
  const storageKey = buildStorageKey(userId, threadKey);

  try {
    const raw = await AsyncStorage.getItem(storageKey);

    if (!raw) {
      return [] as string[];
    }

    const parsed = JSON.parse(raw) as unknown;
    return normalizeIdList(parsed);
  } catch (error) {
    console.warn("[chat-visibility] failed to load hidden ids", {
      error: error instanceof Error ? error.message : "Unknown error",
      threadKey,
      userId,
    });
    return [] as string[];
  }
}

export async function persistHiddenMessageIds(
  userId: string,
  threadKey: string,
  hiddenIds: string[],
) {
  const storageKey = buildStorageKey(userId, threadKey);

  try {
    const normalized = Array.from(new Set(normalizeIdList(hiddenIds)));
    await AsyncStorage.setItem(storageKey, JSON.stringify(normalized));
  } catch (error) {
    console.warn("[chat-visibility] failed to persist hidden ids", {
      error: error instanceof Error ? error.message : "Unknown error",
      threadKey,
      userId,
    });
  }
}

export async function clearHiddenMessageIds(userId: string, threadKey: string) {
  const storageKey = buildStorageKey(userId, threadKey);

  try {
    await AsyncStorage.removeItem(storageKey);
  } catch (error) {
    console.warn("[chat-visibility] failed to clear hidden ids", {
      error: error instanceof Error ? error.message : "Unknown error",
      threadKey,
      userId,
    });
  }
}
