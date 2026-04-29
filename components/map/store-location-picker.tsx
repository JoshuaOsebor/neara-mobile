import { useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View, useWindowDimensions } from "react-native";
import MapView, {
  Marker,
  type MapPressEvent,
  type Region,
} from "react-native-maps";

import { theme } from "@/constants/theme";
import { DEFAULT_MAP_COORDINATES } from "@/services/location";

export type StoreCoordinates = {
  latitude: number;
  longitude: number;
};

function buildRegion(coordinates: StoreCoordinates | null): Region {
  return {
    latitude: coordinates?.latitude ?? DEFAULT_MAP_COORDINATES.latitude,
    latitudeDelta: coordinates ? 0.008 : 0.016,
    longitude: coordinates?.longitude ?? DEFAULT_MAP_COORDINATES.longitude,
    longitudeDelta: coordinates ? 0.008 : 0.016,
  };
}

export function StoreLocationPicker({
  address,
  coordinates,
  onChange,
  storeName,
}: {
  address: string;
  coordinates: StoreCoordinates | null;
  onChange: (coordinates: StoreCoordinates) => void;
  storeName: string;
}) {
  const { width } = useWindowDimensions();
  const isSmallScreen = width < 380;
  const isNarrowScreen = width < 340;

  const region = useMemo(() => buildRegion(coordinates), [coordinates]);
  const [displayRegion, setDisplayRegion] = useState<Region>(region);

  useEffect(() => {
    setDisplayRegion(region);
  }, [region]);

  const handleMapPress = (event: MapPressEvent) => {
    const nextCoordinates = {
      latitude: event.nativeEvent.coordinate.latitude,
      longitude: event.nativeEvent.coordinate.longitude,
    };
    onChange(nextCoordinates);
  };

  return (
    <View
      style={[
        styles.container,
        {
          borderRadius: isSmallScreen ? 20 : 24,
          height: isSmallScreen ? 280 : 320,
        },
      ]}
    >
      <MapView
        initialRegion={region}
        mapType="standard"
        onRegionChangeComplete={setDisplayRegion}
        onPress={handleMapPress}
        region={displayRegion}
        style={styles.map}
      >
        {coordinates ? (
          <Marker
            coordinate={coordinates}
            draggable
            onDragEnd={(event) => onChange(event.nativeEvent.coordinate)}
          />
        ) : null}
      </MapView>

      <View
        style={[
          styles.overlay,
          {
            borderRadius: isSmallScreen ? 14 : 18,
            left: isNarrowScreen ? 10 : 16,
            paddingHorizontal: isSmallScreen ? 12 : 16,
            paddingVertical: isSmallScreen ? 10 : 14,
            right: isNarrowScreen ? 10 : 16,
            top: isSmallScreen ? 10 : 16,
          },
        ]}
      >
        <Text style={styles.overlayTitle}>
          {coordinates ? "Store pin set" : "Place store pin"}
        </Text>
        <Text
          style={[
            styles.overlayText,
            isSmallScreen
              ? {
                  fontSize: 12,
                  lineHeight: 17,
                  marginTop: 4,
                }
              : null,
          ]}
        >
          {coordinates
            ? address ||
              storeName ||
              "Drag the pin until it sits on your exact store spot."
            : "Search to get close, then tap the exact spot of your store."}
        </Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    borderColor: "rgba(255,255,255,0.10)",
    borderRadius: 24,
    borderWidth: 1,
    height: 320,
    overflow: "hidden",
  },
  map: {
    height: "100%",
    width: "100%",
  },
  overlay: {
    left: 16,
    position: "absolute",
    right: 16,
    top: 16,
    backgroundColor: "rgba(10,15,31,0.86)",
    borderColor: "rgba(255,255,255,0.08)",
    borderRadius: 18,
    borderWidth: 1,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  overlayTitle: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "800",
  },
  overlayText: {
    color: "#d3dfed",
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
  },
});
