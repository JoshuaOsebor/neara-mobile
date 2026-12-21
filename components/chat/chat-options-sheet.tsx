import Ionicons from "@expo/vector-icons/Ionicons";
import { useState } from "react";
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";

import { Button } from "@/components/ui/button";
import { createThemedStyles, tc } from "@/constants/color-mode";
import { theme } from "@/constants/theme";
import { REPORT_REASONS, type ReportReason } from "@/services/chat-api";

// iOS drops an alert that opens while a sheet is still sliding away.
const AFTER_CLOSE_MS = 450;

/** Chat menu: clear, report, block. Report opens a short form in place. */
export function ChatOptionsSheet({
  canReport,
  isBlocked,
  onClear,
  onClose,
  onReport,
  onToggleBlock,
  otherName,
  visible,
}: {
  canReport: boolean;
  isBlocked: boolean;
  onClear: () => void;
  onClose: () => void;
  onReport: (reason: ReportReason, details: string) => Promise<string | null>;
  onToggleBlock: () => void;
  otherName: string;
  visible: boolean;
}) {
  const [isReporting, setIsReporting] = useState(false);
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [details, setDetails] = useState("");
  const [error, setError] = useState("");
  const [isSending, setIsSending] = useState(false);

  const close = () => {
    setIsReporting(false);
    setReason(null);
    setDetails("");
    setError("");
    onClose();
  };

  const submit = async () => {
    if (!reason) {
      setError("Choose a reason.");
      return;
    }

    setIsSending(true);
    setError("");
    const failure = await onReport(reason, details.trim());
    setIsSending(false);

    if (failure) {
      setError(failure);
      return;
    }

    close();
  };

  return (
    <Modal
      animationType="slide"
      onRequestClose={close}
      transparent
      visible={visible}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === "ios" ? "padding" : undefined}
        style={styles.root}
      >
        <Pressable
          accessibilityLabel="Close menu"
          onPress={close}
          style={[StyleSheet.absoluteFill, styles.backdrop]}
        />
        <View style={styles.sheet}>
          {isReporting ? (
            <>
              <Text style={styles.title}>Report {otherName}</Text>
              <Text style={styles.text}>
                Neara will see the latest messages in this chat. {otherName}{" "}
                won&apos;t be told.
              </Text>
              <View style={styles.reasons}>
                {REPORT_REASONS.map((option) => (
                  <TouchableOpacity
                    key={option.value}
                    accessibilityRole="button"
                    activeOpacity={0.85}
                    onPress={() => {
                      setReason(option.value);
                      setError("");
                    }}
                    style={[
                      styles.reason,
                      reason === option.value && styles.reasonSelected,
                    ]}
                  >
                    <Text style={styles.reasonText}>{option.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <TextInput
                maxLength={1000}
                multiline
                onChangeText={setDetails}
                placeholder="What happened? (optional)"
                placeholderTextColor={tc(theme.colors.mutedText)}
                style={styles.input}
                value={details}
              />
              {error ? <Text style={styles.error}>{error}</Text> : null}
              <Button
                disabled={isSending}
                label={isSending ? "Sending..." : "Send report"}
                onPress={() => void submit()}
              />
            </>
          ) : (
            <>
              <SheetRow
                icon="trash-outline"
                label="Clear chat for me"
                onPress={() => {
                  close();
                  setTimeout(onClear, AFTER_CLOSE_MS);
                }}
              />
              {canReport ? (
                <>
                  <SheetRow
                    icon="flag-outline"
                    label={`Report ${otherName}`}
                    onPress={() => setIsReporting(true)}
                  />
                  <SheetRow
                    danger={!isBlocked}
                    icon={isBlocked ? "lock-open-outline" : "ban-outline"}
                    label={`${isBlocked ? "Unblock" : "Block"} ${otherName}`}
                    onPress={() => {
                      close();
                      setTimeout(onToggleBlock, AFTER_CLOSE_MS);
                    }}
                  />
                </>
              ) : null}
            </>
          )}
          <TouchableOpacity
            accessibilityRole="button"
            activeOpacity={0.7}
            onPress={close}
            style={styles.cancel}
          >
            <Text style={styles.cancelText}>Cancel</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

function SheetRow({
  danger = false,
  icon,
  label,
  onPress,
}: {
  danger?: boolean;
  icon: keyof typeof Ionicons.glyphMap;
  label: string;
  onPress: () => void;
}) {
  return (
    <TouchableOpacity
      accessibilityRole="button"
      activeOpacity={0.8}
      onPress={onPress}
      style={styles.row}
    >
      <Ionicons
        color={tc(danger ? "#F87171" : theme.colors.text)}
        name={icon}
        size={20}
      />
      <Text style={[styles.rowText, danger && styles.rowTextDanger]}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

const styles = createThemedStyles({
  root: {
    flex: 1,
    justifyContent: "flex-end",
  },
  backdrop: {
    backgroundColor: "rgba(0,0,0,0.55)",
  },
  sheet: {
    backgroundColor: theme.colors.surfaceCard,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    gap: 12,
    paddingBottom: 34,
    paddingHorizontal: 20,
    paddingTop: 22,
  },
  title: {
    color: theme.colors.text,
    fontSize: 20,
    fontWeight: "800",
  },
  text: {
    color: theme.colors.mutedText,
    fontSize: 14,
    lineHeight: 20,
  },
  row: {
    alignItems: "center",
    flexDirection: "row",
    gap: 14,
    minHeight: 48,
  },
  rowText: {
    color: theme.colors.text,
    flex: 1,
    fontSize: 16,
    fontWeight: "600",
  },
  rowTextDanger: {
    color: "#F87171",
  },
  reasons: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  reason: {
    backgroundColor: "rgba(255,255,255,0.05)",
    borderColor: "rgba(255,255,255,0.12)",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  reasonSelected: {
    backgroundColor: "rgba(74,136,255,0.22)",
    borderColor: theme.colors.accent,
  },
  reasonText: {
    color: theme.colors.text,
    fontSize: 13,
    fontWeight: "600",
  },
  input: {
    backgroundColor: theme.form.inputBackground,
    borderColor: theme.form.inputBorder,
    borderRadius: theme.form.inputRadius,
    borderWidth: 1,
    color: theme.colors.text,
    fontSize: 15,
    minHeight: 84,
    padding: 14,
    textAlignVertical: "top",
  },
  error: {
    color: "#F87171",
    fontSize: 14,
  },
  cancel: {
    alignItems: "center",
    paddingVertical: 12,
  },
  cancelText: {
    color: theme.colors.mutedText,
    fontSize: 15,
    fontWeight: "700",
  },
});
