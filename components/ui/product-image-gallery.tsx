import { memo, useCallback, useEffect, useMemo, useState } from "react";
import {
  ScrollView,
  TouchableOpacity,
  View,
  type ViewStyle,
} from "react-native";

import { RemoteProductImage } from "@/components/ui/remote-product-image";
import { theme } from "@/constants/theme";
import { createThemedStyles } from "@/constants/color-mode";

export type ProductImageGalleryProps = {
  images: string[];
  onImagePress?: (imageUrl: string, index: number) => void;
  productId?: string;
  style?: ViewStyle;
  size?: "small" | "medium" | "large";
  showDots?: boolean;
};

function ProductImageGalleryComponent({
  images,
  onImagePress,
  productId = "product",
  style,
  size = "small",
  showDots = true,
}: ProductImageGalleryProps) {
  const [activeImageIndex, setActiveImageIndex] = useState(0);

  const filteredImages = useMemo(
    () => images.filter(Boolean),
    [images],
  );

  const hasMultipleImages = filteredImages.length > 1;

  useEffect(() => {
    setActiveImageIndex(0);
  }, [productId, filteredImages.length]);

  const handleGalleryMomentumEnd = useCallback(
    (event: {
      nativeEvent: {
        contentOffset: { x: number };
        layoutMeasurement: { width: number };
      };
    }) => {
      const width = event.nativeEvent.layoutMeasurement.width;

      if (!width) {
        return;
      }

      const nextIndex = Math.max(
        0,
        Math.min(
          filteredImages.length - 1,
          Math.round(event.nativeEvent.contentOffset.x / width),
        ),
      );

      if (nextIndex !== activeImageIndex) {
        setActiveImageIndex(nextIndex);
      }
    },
    [activeImageIndex, filteredImages.length],
  );

  const sizeStyles = getSizeStyles(size);

  if (filteredImages.length === 0) {
    return (
      <View
        style={[
          styles.emptyGallery,
          sizeStyles.container,
          style,
        ]}
      >
        <RemoteProductImage
          style={sizeStyles.image}
        />
      </View>
    );
  }

  return (
    <View
      style={[
        styles.galleryWrap,
        sizeStyles.container,
        style,
      ]}
    >
      <ScrollView
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleGalleryMomentumEnd}
        style={sizeStyles.scrollView}
      >
        {filteredImages.map((imageUrl, index) => (
          <TouchableOpacity
            key={`${productId}:image:${index}`}
            activeOpacity={0.92}
            onPress={() => onImagePress?.(imageUrl, index)}
          >
            <RemoteProductImage
              style={sizeStyles.image}
              uri={imageUrl}
            />
          </TouchableOpacity>
        ))}
      </ScrollView>

      {hasMultipleImages && showDots ? (
        <View style={styles.dotsRow}>
          {filteredImages.map((_, index) => (
            <View
              key={`${productId}:dot:${index}`}
              style={[
                styles.dot,
                index === activeImageIndex && styles.dotActive,
              ]}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

export const ProductImageGallery = memo(ProductImageGalleryComponent);

function getSizeStyles(size: "small" | "medium" | "large") {
  if (size === "medium") {
    return {
      container: styles.mediumContainer,
      image: styles.mediumImage,
      scrollView: styles.mediumScrollView,
    };
  }

  if (size === "large") {
    return {
      container: styles.largeContainer,
      image: styles.largeImage,
      scrollView: styles.largeScrollView,
    };
  }

  // small
  return {
    container: styles.smallContainer,
    image: styles.smallImage,
    scrollView: styles.smallScrollView,
  };
}

const styles = createThemedStyles({
  galleryWrap: {
    alignItems: "center",
    gap: 6,
  },
  emptyGallery: {
    alignItems: "center",
    gap: 6,
  },
  scrollView: {
    width: "100%",
  },
  dotsRow: {
    alignItems: "center",
    flexDirection: "row",
    gap: 4,
    height: 8,
    justifyContent: "center",
  },
  dot: {
    backgroundColor: "rgba(232, 238, 248, 0.4)",
    borderRadius: 999,
    height: 6,
    width: 6,
  },
  dotActive: {
    backgroundColor: "#E8EEF8",
    width: 14,
  },
  // Small size (product cards)
  smallContainer: {
    width: 84,
  },
  smallScrollView: {
    width: 84,
  },
  smallImage: {
    width: 84,
    height: 84,
    borderRadius: 16,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  // Medium size (search results)
  mediumContainer: {
    width: 56,
  },
  mediumScrollView: {
    width: 56,
  },
  mediumImage: {
    width: 56,
    height: 56,
    borderRadius: 14,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
  // Large size (full-width display)
  largeContainer: {
    width: "100%",
  },
  largeScrollView: {
    width: "100%",
  },
  largeImage: {
    width: "100%",
    height: 320,
    borderRadius: 20,
    backgroundColor: "rgba(255,255,255,0.14)",
  },
});
