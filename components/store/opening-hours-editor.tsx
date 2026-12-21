import { useState } from "react";
import { ScrollView, Text, TouchableOpacity, View } from "react-native";

import { createThemedStyles } from "@/constants/color-mode";
import { theme } from "@/constants/theme";
import {
  DAY_NAMES,
  formatClock,
  type DayHours,
  type OpeningHours,
} from "@/services/opening-hours";

const DEFAULT_DAY = { close: "18:00", open: "08:00" };
// Monday first reads more naturally than the stored Sunday-first order.
const DISPLAY_ORDER = [1, 2, 3, 4, 5, 6, 0];
const TIME_SLOTS = Array.from({ length: 48 }, (_, index) => {
  const hours = String(Math.floor(index / 2)).padStart(2, "0");
  return `${hours}:${index % 2 ? "30" : "00"}`;
});
const SLOT_WIDTH = 92;

export function OpeningHoursEditor({
  onChange,
  value,
}: {
  onChange: (value: OpeningHours | null) => void;
  value: OpeningHours | null;
}) {
  const [editing, setEditing] = useState<{
    day: number;
    field: "close" | "open";
  } | null>(null);

  if (!value) {
    return (
      <TouchableOpacity
        accessibilityRole="button"
        activeOpacity={0.85}
        onPress={() =>
          onChange(DAY_NAMES.map((_, day) => (day === 0 ? null : DEFAULT_DAY)))
        }
        style={styles.addButton}
      >
        <Text style={styles.addButtonText}>Add opening hours</Text>
      </TouchableOpacity>
    );
  }

  const setDay = (day: number, next: DayHours) =>
    onChange(value.map((current, index) => (index === day ? next : current)));

  return (
    <View style={styles.wrap}>
      {DISPLAY_ORDER.map((day) => {
        const hours = value[day];
        const editingField = editing?.day === day ? editing.field : null;

        return (
          <View key={day} style={styles.dayBlock}>
            <View style={styles.dayRow}>
              <Text style={styles.dayName}>{DAY_NAMES[day].slice(0, 3)}</Text>
              {hours ? (
                <View style={styles.times}>
                  {(["open", "close"] as const).map((field) => (
                    <TouchableOpacity
                      key={field}
                      accessibilityLabel={`${DAY_NAMES[day]} ${field === "open" ? "opening" : "closing"} time`}
                      accessibilityRole="button"
                      activeOpacity={0.85}
                      onPress={() =>
                        setEditing(
                          editingField === field ? null : { day, field },
                        )
                      }
                      style={[
                        styles.time,
                        editingField === field && styles.selected,
                      ]}
                    >
                      <Text style={styles.timeText}>
                        {formatClock(hours[field])}
                      </Text>
                    </TouchableOpacity>
                  ))}
                </View>
              ) : (
                <Text style={styles.closed}>Closed</Text>
              )}
              <TouchableOpacity
                accessibilityLabel={`${DAY_NAMES[day]}: ${hours ? "mark closed" : "mark open"}`}
                accessibilityRole="button"
                activeOpacity={0.7}
                hitSlop={8}
                onPress={() => {
                  setEditing(null);
                  setDay(day, hours ? null : DEFAULT_DAY);
                }}
              >
                <Text style={styles.link}>
                  {hours ? "Set closed" : "Set open"}
                </Text>
              </TouchableOpacity>
            </View>

            {hours && editingField ? (
              <>
                <ScrollView
                  contentOffset={{
                    x: Math.max(
                      0,
                      TIME_SLOTS.indexOf(hours[editingField]) * SLOT_WIDTH - 60,
                    ),
                    y: 0,
                  }}
                  horizontal
                  keyboardShouldPersistTaps="handled"
                  showsHorizontalScrollIndicator={false}
                >
                  {TIME_SLOTS.map((slot) => (
                    <TouchableOpacity
                      key={slot}
                      activeOpacity={0.85}
                      onPress={() => {
                        setDay(day, { ...hours, [editingField]: slot });
                        setEditing(
                          editingField === "open"
                            ? { day, field: "close" }
                            : null,
                        );
                      }}
                      style={[
                        styles.slot,
                        slot === hours[editingField] && styles.selected,
                      ]}
                    >
                      <Text style={styles.timeText}>{formatClock(slot)}</Text>
                    </TouchableOpacity>
                  ))}
                </ScrollView>
                <TouchableOpacity
                  activeOpacity={0.7}
                  onPress={() => {
                    setEditing(null);
                    onChange(value.map((current) => (current ? hours : null)));
                  }}
                >
                  <Text style={styles.link}>
                    Use these times for every open day
                  </Text>
                </TouchableOpacity>
              </>
            ) : null}
          </View>
        );
      })}
      <TouchableOpacity
        activeOpacity={0.7}
        onPress={() => {
          setEditing(null);
          onChange(null);
        }}
      >
        <Text style={styles.remove}>Remove opening hours</Text>
      </TouchableOpacity>
    </View>
  );
}

const styles = createThemedStyles({
  wrap: {
    gap: 10,
  },
  addButton: {
    alignSelf: "flex-start",
    backgroundColor: "rgba(74,136,255,0.16)",
    borderColor: "rgba(74,136,255,0.28)",
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  addButtonText: {
    color: theme.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  dayBlock: {
    gap: 8,
  },
  dayRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 10,
    minHeight: 40,
  },
  dayName: {
    color: theme.colors.text,
    fontSize: 14,
    fontWeight: "700",
    width: 38,
  },
  times: {
    flex: 1,
    flexDirection: "row",
    gap: 8,
  },
  time: {
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.05)",
    borderColor: "rgba(255,255,255,0.12)",
    borderRadius: 12,
    borderWidth: 1,
    flex: 1,
    paddingVertical: 10,
  },
  selected: {
    backgroundColor: "rgba(74,136,255,0.22)",
    borderColor: theme.colors.accent,
  },
  timeText: {
    color: theme.colors.text,
    fontSize: 13,
    fontWeight: "600",
  },
  closed: {
    color: theme.colors.mutedText,
    flex: 1,
    fontSize: 14,
  },
  slot: {
    alignItems: "center",
    backgroundColor: "rgba(255,255,255,0.05)",
    borderColor: "rgba(255,255,255,0.12)",
    borderRadius: 12,
    borderWidth: 1,
    marginRight: 8,
    paddingVertical: 10,
    width: SLOT_WIDTH - 8,
  },
  link: {
    color: theme.colors.accentStrong,
    fontSize: 13,
    fontWeight: "700",
  },
  remove: {
    color: theme.colors.mutedText,
    fontSize: 13,
    fontWeight: "600",
    paddingVertical: 6,
  },
});
