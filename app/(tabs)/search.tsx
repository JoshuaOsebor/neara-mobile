import { useLocalSearchParams, useRouter } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  FlatList,
  Text,
  TextInput,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";

import {
  SearchResultCard as SearchResultListCard,
  type SearchResultCardVariant,
} from "@/components/search/search-result-card";
import { BackPillButton } from "@/components/ui/back-pill-button";
import { EmptyCard, ErrorCard, LoadingCard } from "@/components/ux-state";
import { theme } from "@/constants/theme";
import { useProgressiveLoadingCopy } from "@/hooks/use-progressive-loading-copy";
import { prefetchImageUris } from "@/services/image-cache";
import {
  loadSearchResults,
  normalizeQuery,
  type SearchCardRecord,
  type SearchFilters,
} from "@/services/search-data";
import { resolveLocationForDistance } from "@/services/location";
import { createThemedStyles, tc } from "@/constants/color-mode";

const DISTANCE_FILTERS = [
  { key: "any", label: "Any distance", value: null as number | null },
  { key: "1", label: "1km", value: 1 },
  { key: "5", label: "5km", value: 5 },
  { key: "10", label: "10km", value: 10 },
];

const SearchResultRow = memo(function SearchResultRow({
  animationIndex,
  animationTriggerKey,
  item,
  onPress,
  query,
}: {
  animationIndex: number;
  animationTriggerKey: string;
  item: SearchCardRecord;
  onPress: (storeId: string) => void;
  query: string;
}) {
  const variants: SearchResultCardVariant[] = item.variants.map((variant) => ({
    key: variant.key,
    label: variant.label,
    value: variant.priceLabel,
  }));

  return (
    <View style={styles.resultCardWrap}>
      <SearchResultListCard
        actionLabel="View"
        animationIndex={animationIndex}
        animationTriggerKey={animationTriggerKey}
        category={item.category}
        distance={item.distance}
        image={item.image}
        images={item.images}
        onPress={() => onPress(item.storeId)}
        primaryText={item.store}
        highlightQuery={query}
        secondaryText={item.productName || "Store match"}
        variants={variants}
      />
    </View>
  );
});

export default function SearchTab() {
  const router = useRouter();
  const { width } = useWindowDimensions();
  const isSmallScreen = width < 380;
  const horizontalInset = width < 340 ? 14 : isSmallScreen ? 16 : 20;
  const params = useLocalSearchParams<{ q?: string }>();
  const initialQuery = String(params.q || "").trim();
  const [query, setQuery] = useState(initialQuery);
  const [recentSearches, setRecentSearches] = useState<string[]>(() => {
    const normalizedInitialQuery = normalizeQuery(String(params.q || ""));
    return normalizedInitialQuery ? [normalizedInitialQuery] : [];
  });
  const [isLoading, setIsLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [remoteResults, setRemoteResults] = useState<SearchCardRecord[]>([]);
  const [showIdle, setShowIdle] = useState(query.trim().length < 2);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState<
    "all" | "in_stock"
  >("all");
  const [distanceFilterKm, setDistanceFilterKm] = useState<number | null>(null);
  const latestRequestIdRef = useRef(0);
  const loadingProgress = useProgressiveLoadingCopy({
    active: isLoading,
  });

  const searchFilters: SearchFilters = useMemo(
    () => ({
      availability: availabilityFilter === "in_stock" ? "in_stock" : null,
      category: categoryFilter.trim() || null,
      distanceKm: distanceFilterKm,
    }),
    [availabilityFilter, categoryFilter, distanceFilterKm],
  );

  useEffect(() => {
    const nextQuery = String(params.q || "").trim();
    setQuery(nextQuery);
    setShowIdle(nextQuery.length < 2);

    const normalized = normalizeQuery(nextQuery);
    if (!normalized) {
      return;
    }

    setRecentSearches((current) =>
      [normalized, ...current.filter((value) => value !== normalized)].slice(
        0,
        6,
      ),
    );
  }, [params.q]);

  useEffect(() => {
    let cancelled = false;
    const requestId = latestRequestIdRef.current + 1;
    latestRequestIdRef.current = requestId;

    const normalizedQuery = normalizeQuery(query);
    if (normalizedQuery.length < 2) {
      setRemoteResults([]);
      setErrorMessage("");
      setIsLoading(false);
      setShowIdle(true);
      return;
    }

    setShowIdle(false);
    setIsLoading(true);
    setErrorMessage("");

    async function loadResults() {
      if (
        searchFilters.distanceKm &&
        !(await resolveLocationForDistance()) &&
        !cancelled
      ) {
        setErrorMessage(
          "Turn on location for Neara in your phone's settings to filter by distance.",
        );
        setIsLoading(false);
        return;
      }

      if (cancelled) {
        return;
      }

      const result = await loadSearchResults(normalizedQuery, {
        filters: searchFilters,
      });

      if (cancelled || latestRequestIdRef.current !== requestId) {
        return;
      }

      if (!result.ok) {
        setErrorMessage(
          result.error || "We couldn't load search results right now.",
        );
        setIsLoading(false);
        return;
      }

      setRemoteResults(result.cards);
      setIsLoading(false);
    }

    const timeout = setTimeout(loadResults, 350);
    return () => {
      cancelled = true;
      clearTimeout(timeout);
    };
  }, [query, searchFilters]);

  useEffect(() => {
    const imagesToPrefetch = remoteResults
      .slice(0, 8)
      .flatMap((item) => {
        const images = item.images ? item.images.slice(0, 3) : [];
        return item.image ? [item.image, ...images] : images;
      })
      .filter(Boolean);
    void prefetchImageUris(imagesToPrefetch);
  }, [remoteResults]);

  const results = remoteResults;
  const resultsAnimationKey = useMemo(
    () => results.map((item) => item.key).join("|"),
    [results],
  );

  const tooShort = query.trim().length > 0 && query.trim().length < 2;
  const hasQuery = normalizeQuery(query).length >= 2;
  const hasActiveFilters =
    availabilityFilter === "in_stock" ||
    Boolean(categoryFilter.trim()) ||
    distanceFilterKm !== null;

  const handleSubmitSearch = () => {
    const normalized = normalizeQuery(query);
    if (normalized.length < 2) return;
    setRecentSearches((current) => {
      const next = [
        normalized,
        ...current.filter((s) => s !== normalized),
      ].slice(0, 6);
      return next;
    });
  };

  const renderResultCard = useCallback(
    ({ item, index }: { index: number; item: SearchCardRecord }) => {
      return (
        <SearchResultRow
          animationIndex={index}
          animationTriggerKey={resultsAnimationKey}
          item={item}
          query={query}
          onPress={(storeId) => router.push(`/store/${storeId}`)}
        />
      );
    },
    [query, resultsAnimationKey, router],
  );

  const ListEmptyComponent = () => {
    if (isLoading && hasQuery) {
      const loadingDetail =
        loadingProgress.elapsedMs >= 18000
          ? "Still searching... network is slow."
          : loadingProgress.elapsedMs >= 7000
            ? "This is taking longer than usual..."
            : "Looking nearby.";

      return <LoadingCard message="Searching" detail={loadingDetail} />;
    }

    if (tooShort) {
      return (
        <EmptyCard
          icon="🔍"
          title="Keep typing"
          detail="Enter 2+ characters to search."
        />
      );
    }
    if (errorMessage) {
      return <ErrorCard title="Search paused" detail={errorMessage} />;
    }

    if (hasActiveFilters) {
      return (
        <EmptyCard
          icon="🔦"
          title="No matches with these filters"
          detail="Try clearing distance, category, or availability filters."
        />
      );
    }

    return (
      <EmptyCard
        icon="🗺️"
        title="No nearby matches"
        detail="Try another keyword or broaden your search area."
      />
    );
  };

  return (
    <SafeAreaView edges={["top"]} style={styles.safeArea}>
      <StatusBar style="auto" />
      <View style={styles.screen}>
        <View
          style={[
            styles.searchTopBar,
            {
              paddingHorizontal: horizontalInset,
              paddingBottom: isSmallScreen ? 12 : 16,
              paddingTop: isSmallScreen ? 8 : 12,
            },
          ]}
        >
          <BackPillButton fallbackHref="/(tabs)/home" />

          <View style={styles.searchShell}>
            <TextInput
              value={query}
              onChangeText={setQuery}
              onSubmitEditing={handleSubmitSearch}
              placeholder="Search products or stores"
              placeholderTextColor={tc(theme.colors.mutedText)}
              selectionColor={tc(theme.colors.accent)}
              style={styles.searchInput}
              returnKeyType="search"
              autoFocus
            />
          </View>
        </View>

        <View style={styles.resultsContainer}>
          {recentSearches.length > 0 ? (
            <View
              style={[
                styles.recentSearchesCard,
                {
                  marginHorizontal: horizontalInset,
                  paddingHorizontal: isSmallScreen ? 14 : 20,
                },
              ]}
            >
              <View style={styles.recentSearchesHeader}>
                <Text style={styles.recentSearchesLabel}>RECENT</Text>
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => setRecentSearches([])}
                >
                  <Text style={styles.recentSearchesClear}>Clear</Text>
                </TouchableOpacity>
              </View>
              <View style={styles.recentChips}>
                {recentSearches.map((search, idx) => (
                  <TouchableOpacity
                    key={`${search}-${idx}`}
                    onPress={() => {
                      setQuery(search);
                      setShowIdle(false);
                    }}
                    style={styles.recentChip}
                  >
                    <Text style={styles.recentChipText}>{search}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ) : null}

          <View
            style={[
              styles.filtersCard,
              {
                marginHorizontal: horizontalInset,
                paddingHorizontal: isSmallScreen ? 14 : 18,
              },
            ]}
          >
            <Text style={styles.filtersHeading}>Filters</Text>

            <TextInput
              value={categoryFilter}
              onChangeText={setCategoryFilter}
              placeholder="Category (e.g. groceries)"
              placeholderTextColor={tc(theme.colors.mutedText)}
              selectionColor={tc(theme.colors.accent)}
              style={styles.categoryInput}
              returnKeyType="done"
            />

            <View style={styles.filterRow}>
              {DISTANCE_FILTERS.map((distanceOption) => {
                const selected = distanceFilterKm === distanceOption.value;

                return (
                  <TouchableOpacity
                    key={distanceOption.key}
                    activeOpacity={0.85}
                    onPress={() => setDistanceFilterKm(distanceOption.value)}
                    style={[
                      styles.filterChip,
                      selected ? styles.filterChipActive : null,
                    ]}
                  >
                    <Text
                      style={[
                        styles.filterChipText,
                        selected ? styles.filterChipTextActive : null,
                      ]}
                    >
                      {distanceOption.label}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </View>

            <View style={styles.filterRow}>
              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => setAvailabilityFilter("all")}
                style={[
                  styles.filterChip,
                  availabilityFilter === "all" ? styles.filterChipActive : null,
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    availabilityFilter === "all"
                      ? styles.filterChipTextActive
                      : null,
                  ]}
                >
                  All stock
                </Text>
              </TouchableOpacity>

              <TouchableOpacity
                activeOpacity={0.85}
                onPress={() => setAvailabilityFilter("in_stock")}
                style={[
                  styles.filterChip,
                  availabilityFilter === "in_stock"
                    ? styles.filterChipActive
                    : null,
                ]}
              >
                <Text
                  style={[
                    styles.filterChipText,
                    availabilityFilter === "in_stock"
                      ? styles.filterChipTextActive
                      : null,
                  ]}
                >
                  In stock only
                </Text>
              </TouchableOpacity>

              {hasActiveFilters ? (
                <TouchableOpacity
                  activeOpacity={0.85}
                  onPress={() => {
                    setAvailabilityFilter("all");
                    setCategoryFilter("");
                    setDistanceFilterKm(null);
                  }}
                  style={styles.clearFiltersChip}
                >
                  <Text style={styles.clearFiltersText}>Reset</Text>
                </TouchableOpacity>
              ) : null}
            </View>
          </View>

          {showIdle ? (
            <View
              style={[
                styles.idleContent,
                { paddingHorizontal: isSmallScreen ? 26 : 40 },
              ]}
            >
              <Text
                style={[
                  styles.idleTitle,
                  isSmallScreen ? styles.idleTitleSmall : null,
                ]}
              >
                Search
              </Text>
              <Text style={styles.idleSubtitle}>Stores and products</Text>
            </View>
          ) : (
            <FlatList
              data={results}
              ListEmptyComponent={ListEmptyComponent}
              contentContainerStyle={[
                styles.resultsList,
                {
                  paddingHorizontal: horizontalInset,
                },
              ]}
              initialNumToRender={6}
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled"
              keyExtractor={(item) => item.key}
              maxToRenderPerBatch={6}
              removeClippedSubviews
              renderItem={renderResultCard}
              showsVerticalScrollIndicator={false}
              updateCellsBatchingPeriod={50}
              windowSize={7}
            />
          )}
        </View>
      </View>
    </SafeAreaView>
  );
}

const styles = createThemedStyles({
  safeArea: { flex: 1, backgroundColor: "transparent" },
  screen: { flex: 1, backgroundColor: "transparent" },
  searchTopBar: {
    flexDirection: "row",
    alignItems: "center",
    gap: 12,
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
  },
  backButton: {
    width: 56,
    height: 56,
    borderRadius: 18,
    alignItems: "center",
    justifyContent: "center",
    backgroundColor: theme.button.secondaryBackground,
  },
  searchShell: {
    flex: 1,
    minHeight: theme.controls.inputHeight,
    borderRadius: theme.form.inputRadius,
    borderWidth: 1,
    borderColor: theme.form.inputBorder,
    backgroundColor: theme.form.inputBackground,
    justifyContent: "center",
    paddingHorizontal: 16,
  },
  searchInput: {
    flex: 1,
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "500",
    paddingVertical: 0,
  },
  recentSearchesCard: {
    marginHorizontal: 20,
    marginBottom: 16,
    borderRadius: 26,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surfaceCard,
    paddingHorizontal: 20,
    paddingVertical: 14,
    gap: 12,
  },
  recentSearchesHeader: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
  },
  recentSearchesLabel: {
    color: "#a5b4cf",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 3,
  },
  recentSearchesClear: {
    color: "#8ec1ff",
    fontSize: 14,
    fontWeight: "700",
  },
  idleContent: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
    paddingHorizontal: 40,
    gap: 24,
  },
  idleTitle: {
    color: theme.colors.text,
    fontSize: 28,
    fontWeight: "800",
    textAlign: "center",
    lineHeight: 32,
  },
  idleTitleSmall: {
    fontSize: 24,
    lineHeight: 28,
  },
  idleSubtitle: {
    color: theme.colors.mutedText,
    fontSize: 16,
    textAlign: "center",
    lineHeight: 24,
  },
  recentChips: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 12,
  },
  recentChip: {
    backgroundColor: "rgba(19,29,49,0.88)",
    borderWidth: 1,
    borderColor: theme.colors.borderSoft,
    borderRadius: 20,
    paddingHorizontal: 18,
    paddingVertical: 12,
  },
  recentChipText: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "600",
  },
  filtersCard: {
    marginHorizontal: 20,
    marginBottom: 14,
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surfaceCard,
    paddingVertical: 12,
    gap: 10,
  },
  filtersHeading: {
    color: "#a5b4cf",
    fontSize: 12,
    fontWeight: "800",
    letterSpacing: 2,
  },
  categoryInput: {
    minHeight: 44,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: theme.colors.borderSoft,
    backgroundColor: theme.form.inputBackground,
    color: theme.colors.text,
    fontSize: 14,
    paddingHorizontal: 12,
  },
  filterRow: {
    flexDirection: "row",
    flexWrap: "wrap",
    gap: 8,
  },
  filterChip: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: theme.colors.borderSoft,
    backgroundColor: "rgba(18, 28, 46, 0.8)",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  filterChipActive: {
    borderColor: "rgba(120, 163, 255, 0.55)",
    backgroundColor: "rgba(44, 76, 134, 0.42)",
  },
  filterChipText: {
    color: theme.colors.mutedText,
    fontSize: 12,
    fontWeight: "700",
  },
  filterChipTextActive: {
    color: "#DDE9FF",
  },
  clearFiltersChip: {
    borderRadius: 14,
    borderWidth: 1,
    borderColor: "rgba(230, 166, 120, 0.6)",
    backgroundColor: "rgba(110, 52, 22, 0.26)",
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  clearFiltersText: {
    color: "#FFCBAA",
    fontSize: 12,
    fontWeight: "800",
  },
  resultsContainer: {
    flex: 1,
    paddingBottom: 12,
  },
  resultsList: {
    paddingHorizontal: 20,
    paddingBottom: 20,
    flexGrow: 1,
  },
  resultCardWrap: {
    marginBottom: 10,
  },
  stateCard: {
    borderRadius: 22,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surfaceCard,
    padding: 20,
    gap: 8,
    marginHorizontal: 20,
    marginTop: 20,
  },
  stateTitle: {
    color: theme.colors.text,
    fontSize: 18,
    fontWeight: "800",
  },
  stateDetail: {
    color: theme.colors.mutedText,
    fontSize: 15,
    lineHeight: 22,
  },
});
