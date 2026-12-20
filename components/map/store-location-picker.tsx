import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ActivityIndicator,
  Keyboard,
  LayoutAnimation,
  Platform,
  Pressable,
  Text,
  TextInput,
  UIManager,
  View,
  useWindowDimensions,
} from "react-native";
import MapView, {
  Marker,
  type MapPressEvent,
  type Region,
} from "react-native-maps";

import { theme } from "@/constants/theme";
import { DEFAULT_MAP_COORDINATES } from "@/services/location";
import {
  fetchPlaceSuggestions,
  geocodePlace,
  hasPlaceAutocompleteToken,
  type PlaceSuggestion,
} from "@/services/place-autocomplete";
import { createThemedStyles, tc, useColorScheme } from "@/constants/color-mode";

export type StoreCoordinates = {
  latitude: number;
  longitude: number;
};

export type StoreLocationPickerHandle = {
  closeSearchUI: () => void;
};

type StoreLocationPickerProps = {
  address: string;
  coordinates: StoreCoordinates | null;
  onChange: (coordinates: StoreCoordinates) => void;
  storeName: string;
};

function buildRegion(coordinates: StoreCoordinates | null): Region {
  return {
    latitude: coordinates?.latitude ?? DEFAULT_MAP_COORDINATES.latitude,
    latitudeDelta: coordinates ? 0.008 : 0.016,
    longitude: coordinates?.longitude ?? DEFAULT_MAP_COORDINATES.longitude,
    longitudeDelta: coordinates ? 0.008 : 0.016,
  };
}

export const StoreLocationPicker = forwardRef<
  StoreLocationPickerHandle,
  StoreLocationPickerProps
>(function StoreLocationPicker(
  { address, coordinates, onChange, storeName },
  ref,
) {
  const mapRef = useRef<MapView | null>(null);
  const colorScheme = useColorScheme();
  const requestSequenceRef = useRef(0);
  const hasSubmittedSearchRef = useRef(false);
  const { width } = useWindowDimensions();
  const isSmallScreen = width < 380;
  const isNarrowScreen = width < 340;

  const region = useMemo(() => buildRegion(coordinates), [coordinates]);
  const [displayRegion, setDisplayRegion] = useState<Region>(region);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchError, setSearchError] = useState("");
  const [hasSubmittedSearch, setHasSubmittedSearch] = useState(false);
  const [isSearching, setIsSearching] = useState(false);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const canSearch = hasPlaceAutocompleteToken();
  const showSuggestions =
    !hasSubmittedSearch &&
    searchQuery.trim().length > 1 &&
    suggestions.length > 0;

  const hideSuggestions = () => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setSuggestions([]);
  };

  const closeSuggestions = () => {
    hideSuggestions();
  };

  const closeSearchUI = () => {
    closeSuggestions();
    setSearchError("");
    Keyboard.dismiss();
  };

  useImperativeHandle(ref, () => ({
    closeSearchUI,
  }));

  useEffect(() => {
    if (
      Platform.OS === "android" &&
      UIManager.setLayoutAnimationEnabledExperimental
    ) {
      UIManager.setLayoutAnimationEnabledExperimental(true);
    }
  }, []);

  useEffect(() => {
    setDisplayRegion(region);
  }, [region]);

  useEffect(() => {
    hasSubmittedSearchRef.current = hasSubmittedSearch;
  }, [hasSubmittedSearch]);

  const handleMapPress = (event: MapPressEvent) => {
    const nextCoordinates = {
      latitude: event.nativeEvent.coordinate.latitude,
      longitude: event.nativeEvent.coordinate.longitude,
    };
    onChange(nextCoordinates);
  };

  const animateToCoordinates = (nextCoordinates: StoreCoordinates) => {
    const nextRegion: Region = {
      latitude: nextCoordinates.latitude,
      latitudeDelta: 0.008,
      longitude: nextCoordinates.longitude,
      longitudeDelta: 0.008,
    };

    mapRef.current?.animateToRegion(nextRegion, 700);
    setDisplayRegion(nextRegion);
    onChange(nextCoordinates);
  };

  const runPlaceSearch = async (query: string, requestId: number) => {
    const trimmedQuery = query.trim();

    if (!canSearch || trimmedQuery.length < 2) {
      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setSuggestions([]);
      return;
    }

    setIsSearching(true);
    setSearchError("");

    try {
      const nextSuggestions = await fetchPlaceSuggestions({
        proximity: coordinates || DEFAULT_MAP_COORDINATES,
        query: trimmedQuery,
      });

      if (
        requestId !== requestSequenceRef.current ||
        hasSubmittedSearchRef.current
      ) {
        return;
      }

      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setSuggestions(nextSuggestions);

      if (nextSuggestions.length === 0) {
        setSearchError("Location not found. Try a nearby area.");
      }
    } catch {
      if (
        requestId !== requestSequenceRef.current ||
        hasSubmittedSearchRef.current
      ) {
        return;
      }

      LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
      setSuggestions([]);
      setSearchError("Location not found. Try a nearby area.");
    } finally {
      if (requestId === requestSequenceRef.current) {
        setIsSearching(false);
      }
    }
  };

  const handleChangeText = (value: string) => {
    setSearchQuery(value);
    setHasSubmittedSearch(false);
    setSearchError("");
  };

  const handleSelectSuggestion = async (suggestion: PlaceSuggestion) => {
    requestSequenceRef.current += 1;
    setHasSubmittedSearch(true);
    setSearchQuery(suggestion.label);
    hideSuggestions();
    setSearchError("");
    Keyboard.dismiss();

    if (suggestion.coordinates) {
      animateToCoordinates(suggestion.coordinates);
      return;
    }

    setIsSearching(true);

    try {
      const match = await geocodePlace({
        proximity: coordinates || DEFAULT_MAP_COORDINATES,
        query: suggestion.label,
      });

      if (!match?.coordinates) {
        setSearchError("Location not found. Try a nearby area.");
        return;
      }

      animateToCoordinates(match.coordinates);
    } catch {
      setSearchError("Location not found. Try a nearby area.");
    } finally {
      setIsSearching(false);
    }
  };

  const handleSubmitEditing = async () => {
    const trimmedQuery = searchQuery.trim();

    if (!trimmedQuery || trimmedQuery.length < 2) {
      return;
    }

    requestSequenceRef.current += 1;
    setHasSubmittedSearch(true);
    hideSuggestions();
    Keyboard.dismiss();

    setIsSearching(true);
    setSearchError("");

    try {
      const bestSuggestion = suggestions[0];

      if (bestSuggestion?.coordinates) {
        setSearchQuery(bestSuggestion.label);
        animateToCoordinates(bestSuggestion.coordinates);
        return;
      }

      const match = await geocodePlace({
        proximity: coordinates || DEFAULT_MAP_COORDINATES,
        query: trimmedQuery,
      });

      if (!match?.coordinates) {
        setSearchError("Location not found. Try a nearby area.");
        return;
      }

      setSearchQuery(match.formattedAddress || trimmedQuery);
      animateToCoordinates(match.coordinates);
    } catch {
      setSearchError("Location not found. Try a nearby area.");
    } finally {
      setIsSearching(false);
    }
  };

  useEffect(() => {
    if (!canSearch) {
      return;
    }

    if (hasSubmittedSearch) {
      return;
    }

    const trimmedQuery = searchQuery.trim();

    if (trimmedQuery.length < 2) {
      hideSuggestions();
      setSearchError("");
      return;
    }

    const timeoutId = setTimeout(() => {
      const requestId = requestSequenceRef.current + 1;
      requestSequenceRef.current = requestId;
      void runPlaceSearch(trimmedQuery, requestId);
    }, 250);

    return () => {
      clearTimeout(timeoutId);
    };
  }, [canSearch, coordinates, hasSubmittedSearch, searchQuery]);
  return (
    <View
      style={[
        styles.container,
        {
          borderRadius: isSmallScreen ? 20 : 24,
          height: isSmallScreen ? 360 : 410,
        },
      ]}
    >
      <View
        style={[
          styles.searchSection,
          {
            paddingBottom: isSmallScreen ? 8 : 10,
            paddingHorizontal: isSmallScreen ? 12 : 16,
            paddingTop: isSmallScreen ? 8 : 10,
          },
        ]}
      >
        <Text style={styles.searchHelperText}>
          Search your area first to move the map closer, then place the pin
          exactly where your store is.
        </Text>

        <TextInput
          autoCapitalize="words"
          autoCorrect={false}
          onChangeText={handleChangeText}
          onSubmitEditing={() => {
            void handleSubmitEditing();
          }}
          placeholder="Search area: Ogudu, Yaba, Lekki Phase 1"
          placeholderTextColor={tc(theme.colors.mutedText)}
          returnKeyType="search"
          style={styles.searchInput}
          value={searchQuery}
        />

        {isSearching ? (
          <View style={styles.searchStatusRow}>
            <ActivityIndicator color={tc(theme.colors.accent)} size="small" />
            <Text style={styles.searchStatusText}>Searching...</Text>
          </View>
        ) : null}

        {!canSearch ? (
          <Text style={styles.searchErrorText}>
            Place search is unavailable right now.
          </Text>
        ) : null}

        {searchError ? (
          <Text style={styles.searchErrorText}>{searchError}</Text>
        ) : null}

        {showSuggestions ? (
          <View style={styles.suggestionsCard}>
            {suggestions.map((suggestion) => (
              <Pressable
                key={suggestion.id}
                onPress={() => {
                  void handleSelectSuggestion(suggestion);
                }}
                style={styles.suggestionItem}
              >
                <Text numberOfLines={1} style={styles.suggestionTitle}>
                  {suggestion.title}
                </Text>
                {suggestion.subtitle ? (
                  <Text numberOfLines={1} style={styles.suggestionSubtitle}>
                    {suggestion.subtitle}
                  </Text>
                ) : null}
              </Pressable>
            ))}
          </View>
        ) : null}
      </View>

      <View style={styles.mapWrap}>
        <MapView
          initialRegion={region}
          ref={mapRef}
          mapType="standard"
          userInterfaceStyle={colorScheme}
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
    </View>
  );
});

const styles = createThemedStyles({
  container: {
    borderColor: "rgba(255,255,255,0.10)",
    borderRadius: 24,
    borderWidth: 1,
    height: 320,
    overflow: "hidden",
  },
  map: {
    flex: 1,
    width: "100%",
  },
  mapWrap: {
    borderTopColor: "rgba(255,255,255,0.04)",
    borderTopWidth: 1,
    flex: 1,
    position: "relative",
  },
  searchSection: {
    backgroundColor: "rgba(10,15,31,0.94)",
    borderBottomColor: "rgba(255,255,255,0.08)",
    borderBottomWidth: 1,
    gap: 6,
    elevation: 2,
    shadowColor: "#000",
    shadowOffset: {
      width: 0,
      height: 1,
    },
    shadowOpacity: 0.18,
    shadowRadius: 3,
    zIndex: 3,
  },
  searchHelperText: {
    color: "#d3dfed",
    fontSize: 12,
    lineHeight: 16,
  },
  searchInput: {
    backgroundColor: theme.form.inputBackground,
    borderColor: theme.form.inputBorder,
    borderRadius: theme.form.inputRadius,
    borderWidth: 1,
    color: theme.colors.text,
    fontSize: 14,
    minHeight: 42,
    paddingHorizontal: theme.form.inputPaddingHorizontal,
    paddingVertical: 10,
  },
  searchStatusRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 8,
  },
  searchStatusText: {
    color: theme.colors.mutedText,
    fontSize: 12,
    fontWeight: "600",
  },
  searchErrorText: {
    color: theme.colors.danger,
    fontSize: 12,
    lineHeight: 16,
  },
  suggestionsCard: {
    backgroundColor: "rgba(10,15,31,0.98)",
    borderColor: "rgba(255,255,255,0.08)",
    borderRadius: 12,
    borderWidth: 1,
    marginTop: 2,
    maxHeight: 160,
    overflow: "hidden",
  },
  suggestionItem: {
    borderBottomColor: "rgba(255,255,255,0.06)",
    borderBottomWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  suggestionTitle: {
    color: theme.colors.text,
    fontSize: 13,
    fontWeight: "700",
  },
  suggestionSubtitle: {
    color: theme.colors.mutedText,
    fontSize: 12,
    marginTop: 2,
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
