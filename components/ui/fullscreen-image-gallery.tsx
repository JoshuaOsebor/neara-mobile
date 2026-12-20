import { type ComponentRef, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  useWindowDimensions,
  View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";

import { AppImage } from "@/components/ui/app-image";

export type FullscreenImageGalleryProps = {
  images: string[];
  initialIndex?: number;
  onClose: () => void;
  productId?: string;
};

function FullscreenImageGalleryComponent({
  images,
  initialIndex = 0,
  onClose,
  productId = "product",
}: FullscreenImageGalleryProps) {
  const { height: viewportHeight, width: viewportWidth } = useWindowDimensions();
  const [activeImageIndex, setActiveImageIndex] = useState(initialIndex);
  const scrollViewRef = useRef<ComponentRef<typeof ScrollView> | null>(null);

  const filteredImages = useMemo(
    () => images.filter(Boolean),
    [images],
  );

  const hasMultipleImages = filteredImages.length > 1;

  useEffect(() => {
    setActiveImageIndex(initialIndex);

    if (!scrollViewRef.current || filteredImages.length === 0 || viewportWidth <= 0) {
      return;
    }

    const clampedInitialIndex = Math.max(
      0,
      Math.min(initialIndex, filteredImages.length - 1),
    );

    const timer = setTimeout(() => {
      scrollViewRef.current?.scrollTo({
        x: clampedInitialIndex * viewportWidth,
        animated: false,
      });
    }, 0);

    return () => clearTimeout(timer);
  }, [filteredImages.length, initialIndex, productId, viewportWidth]);

  const handleGalleryMomentumEnd = useCallback(
    (event: {
      nativeEvent: {
        contentOffset: { x: number };
        layoutMeasurement: { width: number };
      };
    }) => {
      const width = event.nativeEvent.layoutMeasurement.width;

      if (!width || !hasMultipleImages) {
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
    [activeImageIndex, filteredImages.length, hasMultipleImages],
  );

  const handlePreviousImage = useCallback(() => {
    const newIndex = Math.max(0, activeImageIndex - 1);
    setActiveImageIndex(newIndex);
    if (scrollViewRef.current && filteredImages.length > 0) {
      scrollViewRef.current.scrollTo({
        x: newIndex * viewportWidth,
        animated: true,
      });
    }
  }, [activeImageIndex, filteredImages.length, viewportWidth]);

  const handleNextImage = useCallback(() => {
    const newIndex = Math.min(filteredImages.length - 1, activeImageIndex + 1);
    setActiveImageIndex(newIndex);
    if (scrollViewRef.current && filteredImages.length > 0) {
      scrollViewRef.current.scrollTo({
        x: newIndex * viewportWidth,
        animated: true,
      });
    }
  }, [activeImageIndex, filteredImages.length, viewportWidth]);

  if (filteredImages.length === 0) {
    return (
      <View style={styles.container}>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={onClose}
          style={styles.closeButton}
        >
          <Ionicons color="#E8EEF8" name="close" size={28} />
        </TouchableOpacity>
      </View>
    );
  }

  return (
    <View style={styles.container}>
      {/* Close Button */}
      <TouchableOpacity
        activeOpacity={0.85}
        onPress={onClose}
        style={styles.closeButton}
      >
        <Ionicons color="#E8EEF8" name="close" size={28} />
      </TouchableOpacity>

      {/* Main Gallery */}
      <ScrollView
        ref={scrollViewRef}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleGalleryMomentumEnd}
        overScrollMode="never"
        scrollEventThrottle={16}
        style={styles.scrollView}
      >
        {filteredImages.map((imageUrl, index) => (
          <View
            key={`${productId}:fullscreen:image:${index}`}
            style={[
              styles.imageSlide,
              {
                height: viewportHeight,
                width: viewportWidth,
              },
            ]}
          >
            <AppImage
              cloudinaryPreset="gallery"
              contentFit="contain"
              style={[
                styles.image,
                {
                  height: Math.max(220, viewportHeight * 0.82),
                  width: Math.max(220, viewportWidth * 0.92),
                },
              ]}
              uri={imageUrl}
            />
          </View>
        ))}
      </ScrollView>

      {/* Navigation Arrows (visible only on multi-image) */}
      {hasMultipleImages ? (
        <>
          <TouchableOpacity
            activeOpacity={0.7}
            disabled={activeImageIndex === 0}
            onPress={handlePreviousImage}
            style={[
              styles.navigationArrow,
              styles.navigationArrowLeft,
              activeImageIndex === 0 && styles.navigationArrowDisabled,
            ]}
          >
            <Ionicons
              color={activeImageIndex === 0 ? "rgba(232, 238, 248, 0.3)" : "#E8EEF8"}
              name="chevron-back"
              size={32}
            />
          </TouchableOpacity>

          <TouchableOpacity
            activeOpacity={0.7}
            disabled={activeImageIndex === filteredImages.length - 1}
            onPress={handleNextImage}
            style={[
              styles.navigationArrow,
              styles.navigationArrowRight,
              activeImageIndex === filteredImages.length - 1 && styles.navigationArrowDisabled,
            ]}
          >
            <Ionicons
              color={
                activeImageIndex === filteredImages.length - 1
                  ? "rgba(232, 238, 248, 0.3)"
                  : "#E8EEF8"
              }
              name="chevron-forward"
              size={32}
            />
          </TouchableOpacity>
        </>
      ) : null}

      {/* Image Counter / Dots */}
      {hasMultipleImages ? (
        <View style={styles.indicatorContainer}>
          <View style={styles.dotsRow}>
            {filteredImages.map((_, index) => (
              <View
                key={`${productId}:fullscreen:dot:${index}`}
                style={[
                  styles.dot,
                  index === activeImageIndex && styles.dotActive,
                ]}
              />
            ))}
          </View>
          <View style={styles.counterBadge}>
            <Ionicons color="rgba(232, 238, 248, 0.6)" name="images" size={14} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

export const FullscreenImageGallery = memo(FullscreenImageGalleryComponent);

const styles = StyleSheet.create({
  container: {
    ...StyleSheet.absoluteFill,
    backgroundColor: "rgba(0, 0, 0, 0.95)",
    justifyContent: "center",
    alignItems: "center",
  },
  scrollView: {
    flex: 1,
    width: "100%",
  },
  imageSlide: {
    justifyContent: "center",
    alignItems: "center",
  },
  image: {
    maxHeight: "95%",
  },
  closeButton: {
    position: "absolute",
    top: 52,
    right: 20,
    zIndex: 10,
    backgroundColor: "rgba(0, 0, 0, 0.6)",
    borderRadius: 999,
    width: 44,
    height: 44,
    justifyContent: "center",
    alignItems: "center",
  },
  navigationArrow: {
    position: "absolute",
    zIndex: 5,
    top: "50%",
    transform: [{ translateY: -16 }],
    backgroundColor: "rgba(0, 0, 0, 0.4)",
    borderRadius: 999,
    width: 48,
    height: 48,
    justifyContent: "center",
    alignItems: "center",
  },
  navigationArrowLeft: {
    left: 16,
  },
  navigationArrowRight: {
    right: 16,
  },
  navigationArrowDisabled: {
    opacity: 0.4,
  },
  indicatorContainer: {
    position: "absolute",
    bottom: 32,
    left: 0,
    right: 0,
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 16,
  },
  dotsRow: {
    flexDirection: "row",
    justifyContent: "center",
    alignItems: "center",
    gap: 6,
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  dot: {
    backgroundColor: "rgba(232, 238, 248, 0.3)",
    borderRadius: 999,
    height: 8,
    width: 8,
  },
  dotActive: {
    backgroundColor: "#E8EEF8",
    width: 16,
  },
  counterBadge: {
    backgroundColor: "rgba(0, 0, 0, 0.5)",
    borderRadius: 12,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
});
