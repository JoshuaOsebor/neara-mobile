import Ionicons from "@expo/vector-icons/Ionicons";
import {
  Text,
  TextInput,
  View,
  type StyleProp,
  type TextInputProps,
  type TextStyle,
  type ViewStyle,
} from "react-native";

import { theme } from "@/constants/theme";
import { createThemedStyles, tc } from "@/constants/color-mode";

type FormFieldProps = {
  label: string;
  value: string;
  onChangeText?: (value: string) => void;
  placeholder?: string;
  placeholderTextColor?: string;
  error?: string;
  hint?: string;
  inputProps?: TextInputProps;
  style?: StyleProp<ViewStyle>;
  inputStyle?: StyleProp<TextStyle>;
  rightIcon?: React.ComponentProps<typeof Ionicons>["name"];
  multiline?: boolean;
};

export function FormField({
  label,
  value,
  onChangeText,
  placeholder,
  placeholderTextColor,
  error,
  hint,
  inputProps,
  style,
  inputStyle,
  rightIcon,
  multiline,
}: FormFieldProps) {
  return (
    <View style={[styles.field, style]}>
      <View style={styles.labelRow}>
        <Text style={styles.label}>{label}</Text>
        {rightIcon ? (
          <Ionicons name={rightIcon} size={14} color={tc(theme.colors.mutedText)} />
        ) : null}
      </View>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        placeholder={placeholder}
        placeholderTextColor={tc(placeholderTextColor || theme.colors.mutedText)}
        selectionColor={tc(theme.colors.accent)}
        multiline={multiline}
        textAlignVertical={multiline ? "top" : "center"}
        style={[styles.input, multiline && styles.multilineInput, inputStyle]}
        {...inputProps}
      />
      {error ? (
        <Text style={styles.errorText}>{error}</Text>
      ) : hint ? (
        <Text style={styles.hintText}>{hint}</Text>
      ) : null}
    </View>
  );
}

const styles = createThemedStyles({
  field: {
    gap: theme.form.labelGap,
  },
  labelRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  label: {
    color: theme.form.labelColor,
    fontSize: theme.form.labelSize,
    fontWeight: "700",
  },
  input: {
    minHeight: theme.controls.inputHeight,
    borderRadius: theme.form.inputRadius,
    borderWidth: 1,
    borderColor: theme.form.inputBorder,
    backgroundColor: theme.form.inputBackground,
    color: theme.colors.text,
    fontSize: 15,
    paddingHorizontal: theme.form.inputPaddingHorizontal,
    paddingVertical: theme.form.inputPaddingVertical,
  },
  multilineInput: {
    minHeight: theme.form.multilineMinHeight,
    paddingTop: theme.form.inputPaddingVertical,
  },
  errorText: {
    color: theme.colors.danger,
    fontSize: 11,
    lineHeight: 16,
  },
  hintText: {
    color: theme.colors.mutedText,
    fontSize: 11,
    lineHeight: 16,
  },
});
