import { File as LocalFile } from "expo-file-system";
import { Platform } from "react-native";

/**
 * Adds a picked file to a form. Expo's fetch (SDK 58) rejects React Native's old
 * `{ uri, name, type }` form parts, so the phone build hands it the file's bytes.
 */
export async function appendLocalFile(
  formData: FormData,
  field: string,
  file: { name: string; type: string; uri: string },
) {
  if (Platform.OS === "web" || file.uri.startsWith("data:")) {
    const blob = await fetch(file.uri).then((response) => response.blob());
    formData.append(field, new Blob([blob], { type: file.type }), file.name);
    return;
  }

  formData.append(field, {
    bytes: () => new LocalFile(file.uri).bytes(),
    name: file.name,
    type: file.type,
  } as never);
}

export async function readLocalTextFile(uri: string) {
  if (Platform.OS === "web") {
    return fetch(uri).then((response) => response.text());
  }

  return new LocalFile(uri).text();
}
