import { memo, useEffect, useRef, type ReactNode } from "react";
import {
  Animated,
  Easing,
  Pressable,
  Text,
  useWindowDimensions,
  View,
  type StyleProp,
  type ViewStyle,
} from "react-native";

import { ProductImageGallery } from "@/components/ui/product-image-gallery";
import { RemoteProductImage } from "@/components/ui/remote-product-image";
import { theme } from "@/constants/theme";
import { createThemedStyles } from "@/constants/color-mode";

export type SearchResultCardVariant = {
  key: string;
  label: string | null;
  value?: string;
};

type SearchResultCardProps = {
  actionLabel?: string;
  animationIndex?: number;
  animationTriggerKey?: string;
  category?: string;
  distance?: string;
  highlightQuery?: string;
  image?: string | null;
  images?: string[];
  onImagePress?: (imageUrl: string, index: number) => void;
  onPress: () => void;
  primaryText: string;
  secondaryText?: string;
  style?: StyleProp<ViewStyle>;
  variants: SearchResultCardVariant[];
};

function SearchResultCardComponent({
  actionLabel,
  animationIndex = 0,
  animationTriggerKey,
  category,
  distance,
  highlightQuery,
  image,
  images,
  onImagePress,
  onPress,
  primaryText,
  secondaryText,
  style,
  variants,
}: SearchResultCardProps) {
  const { width } = useWindowDimensions();
  const isSmallScreen = width < 380;
  const isNarrowScreen = width < 340;
  const entranceOpacity = useRef(
    new Animated.Value(animationTriggerKey ? 0 : 1),
  ).current;
  const entranceTranslateX = useRef(
    new Animated.Value(animationTriggerKey ? 26 : 0),
  ).current;
  const hasSecondaryText = Boolean(secondaryText?.trim());
  const normalizedHighlightQuery = String(highlightQuery || "").trim();
  const visibleVariants = variants.length
    ? variants
    : [
        {
          key: "store-preview",
          label: "Open store",
        },
      ];

  const renderHighlightedLabel = (value: string): ReactNode => {
    if (!normalizedHighlightQuery) {
      return value;
    }

    const lowerValue = String(value || "").toLowerCase();
    const lowerQuery = normalizedHighlightQuery.toLowerCase();
    const matchStartIndex = lowerValue.indexOf(lowerQuery);

    if (matchStartIndex < 0) {
      return value;
    }

    const matchEndIndex = matchStartIndex + lowerQuery.length;
    const before = value.slice(0, matchStartIndex);
    const match = value.slice(matchStartIndex, matchEndIndex);
    const after = value.slice(matchEndIndex);

    return (
      <>
        {before}
        <Text style={styles.highlightText}>{match}</Text>
        {after}
      </>
    );
  };

  useEffect(() => {
    if (!animationTriggerKey) {
      entranceOpacity.setValue(1);
      entranceTranslateX.setValue(0);
      return;
    }

    const delay = Math.min(animationIndex, 7) * 60;

    entranceOpacity.setValue(0);
    entranceTranslateX.setValue(26);

    const animation = Animated.parallel([
      Animated.timing(entranceOpacity, {
        toValue: 1,
        duration: 280,
        delay,
        easing: Easing.out(Easing.quad),
        useNativeDriver: true,
      }),
      Animated.timing(entranceTranslateX, {
        toValue: 0,
        duration: 420,
        delay,
        easing: Easing.out(Easing.cubic),
        useNativeDriver: true,
      }),
    ]);

    animation.start();

    return () => {
      animation.stop();
    };
  }, [
    animationIndex,
    animationTriggerKey,
    entranceOpacity,
    entranceTranslateX,
  ]);

  return (
    <Animated.View
      style={{
        opacity: entranceOpacity,
        transform: [{ translateX: entranceTranslateX }],
      }}
    >
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [
          styles.card,
          isSmallScreen ? styles.cardSmall : null,
          style,
          pressed ? styles.cardPressed : null,
        ]}
      >
        <View style={[styles.inner, isSmallScreen ? styles.innerSmall : null]}>
          {images && images.length > 0 ? (
            <ProductImageGallery
              images={images}
              onImagePress={onImagePress}
              productId={`search-${primaryText}`}
              size="medium"
              showDots={false}
              style={[styles.imageWrap, isSmallScreen ? styles.imageWrapSmall : null]}
            />
          ) : (
            <RemoteProductImage
              style={[styles.image, isSmallScreen ? styles.imageSmall : null]}
              uri={image}
            />
          )}

          <View style={styles.content}>
            <View
              style={[
                styles.headerRow,
                isSmallScreen ? styles.headerRowSmall : null,
              ]}
            >
              <View style={styles.textColumn}>
                <Text
                  numberOfLines={1}
                  style={[
                    styles.primaryText,
                    isSmallScreen ? styles.primaryTextSmall : null,
                  ]}
                >
                  {renderHighlightedLabel(primaryText)}
                </Text>

                {hasSecondaryText ? (
                  <Text
                    numberOfLines={2}
                    style={[
                      styles.secondaryText,
                      isSmallScreen ? styles.secondaryTextSmall : null,
                    ]}
                  >
                    {renderHighlightedLabel(secondaryText || "")}
                  </Text>
                ) : null}

                {category ? (
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.categoryText,
                      isSmallScreen ? styles.categoryTextSmall : null,
                    ]}
                  >
                    {category}
                  </Text>
                ) : null}
              </View>

              <View
                style={[
                  styles.metaColumn,
                  isSmallScreen ? styles.metaColumnSmall : null,
                  isNarrowScreen ? styles.metaColumnNarrow : null,
                ]}
              >
                <Text numberOfLines={1} style={styles.distanceText}>
                  {distance || ""}
                </Text>
                {actionLabel ? (
                  <Text numberOfLines={1} style={styles.actionText}>
                    {actionLabel}
                  </Text>
                ) : null}
              </View>
            </View>

            <View
              style={[
                styles.variantStack,
                isSmallScreen ? styles.variantStackSmall : null,
              ]}
            >
              {visibleVariants.map((variant) => (
                <View
                  key={variant.key}
                  style={[
                    styles.variantRow,
                    isSmallScreen ? styles.variantRowSmall : null,
                  ]}
                >
                  <Text numberOfLines={1} style={styles.variantLabel}>
                    {variant.label || "Available in store"}
                  </Text>
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.variantValue,
                      isSmallScreen ? styles.variantValueSmall : null,
                      isNarrowScreen ? styles.variantValueNarrow : null,
                    ]}
                  >
                    {variant.value || ""}
                  </Text>
                </View>
              ))}
            </View>
          </View>
        </View>
      </Pressable>
    </Animated.View>
  );
}

export const SearchResultCard = memo(SearchResultCardComponent);

const styles = createThemedStyles({
  card: {
    borderRadius: 20,
    borderWidth: 1,
    borderColor: theme.colors.borderStrong,
    backgroundColor: theme.colors.surfaceCard,
    paddingHorizontal: 12,
    paddingVertical: 12,
  },
  cardSmall: {
    paddingHorizontal: 10,
    paddingVertical: 10,
  },
  cardPressed: {
    borderColor: "rgba(120,163,255,0.30)",
  },
  inner: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  innerSmall: {
    gap: 10,
  },
  image: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  imageSmall: {
    borderRadius: 12,
    height: 50,
    width: 50,
  },
  imageWrap: {
    width: 56,
  },
  imageWrapSmall: {
    width: 50,
  },
  content: {
    flex: 1,
    minWidth: 0,
    gap: 8,
  },
  headerRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 10,
  },
  headerRowSmall: {
    gap: 8,
  },
  textColumn: {
    flex: 1,
    minWidth: 0,
    gap: 2,
    paddingTop: 1,
  },
  primaryText: {
    color: theme.colors.text,
    fontSize: 15,
    fontWeight: "800",
    lineHeight: 19,
  },
  primaryTextSmall: {
    fontSize: 14,
    lineHeight: 18,
  },
  secondaryText: {
    color: "#E8EEF8",
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 17,
  },
  secondaryTextSmall: {
    fontSize: 11,
    lineHeight: 16,
  },
  categoryText: {
    color: theme.colors.mutedText,
    fontSize: 11,
    fontWeight: "600",
    lineHeight: 15,
  },
  categoryTextSmall: {
    fontSize: 10,
    lineHeight: 14,
  },
  metaColumn: {
    width: 60,
    minHeight: 50,
    alignItems: "flex-end",
    justifyContent: "space-between",
    paddingTop: 1,
  },
  metaColumnSmall: {
    minHeight: 44,
    width: 52,
  },
  metaColumnNarrow: {
    width: 48,
  },
  distanceText: {
    color: theme.colors.accentStrong,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 16,
    textAlign: "right",
  },
  actionText: {
    color: theme.colors.accentStrong,
    fontSize: 11,
    fontWeight: "800",
    lineHeight: 15,
    textAlign: "right",
    textTransform: "uppercase",
  },
  variantStack: {
    gap: 5,
  },
  variantStackSmall: {
    gap: 4,
  },
  variantRow: {
    flexDirection: "row",
    alignItems: "flex-start",
    gap: 12,
  },
  variantRowSmall: {
    gap: 8,
  },
  variantLabel: {
    flex: 1,
    minWidth: 0,
    color: "#B8C2D9",
    fontSize: 12,
    lineHeight: 17,
  },
  variantValue: {
    width: 68,
    color: theme.colors.text,
    fontSize: 12,
    fontWeight: "700",
    lineHeight: 17,
    textAlign: "right",
  },
  variantValueSmall: {
    width: 56,
  },
  variantValueNarrow: {
    width: 50,
  },
  highlightText: {
    color: "#9CC5FF",
    fontWeight: "900",
  },
});
