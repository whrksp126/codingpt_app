import React, { useEffect } from 'react';
import {
  View,
  TouchableOpacity,
  StyleSheet,
  Text,
  ScrollView,
  KeyboardAvoidingView,
  Platform,
  Modal,
} from 'react-native';
import { v2 } from '../../theme/v2Tokens';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withTiming,
  withSpring,
  runOnJS,
  Easing,
} from 'react-native-reanimated';
import {
  Gesture,
  GestureDetector,
  GestureHandlerRootView,
} from 'react-native-gesture-handler';
import { SPRING_SOFT } from '../../animations/presets';
import { useModalFrame } from '../ui/modalFrame';
import { haptic } from '../../animations/haptics';
import * as i18n from '../../i18n/index.ts';

interface BottomSheetProps {
  visible: boolean;
  onClose: () => void;
  title?: string;
  children: React.ReactNode;
  showHeader?: boolean;
  maxHeight?: string;
  scrollable?: boolean;
  /**
   * true 면 시트의 오버레이가 StatusBar 영역까지 덮어 시스템 바도 어두워진다.
   * Android 에서 `Modal` 의 statusBarTranslucent prop 으로 처리.
   */
  statusBarTranslucent?: boolean;
}

/**
 * 범용 BottomSheet 컴포넌트
 * - reanimated 3 + GestureHandler 기반
 * - 드래그 다운으로 닫기 가능 (threshold 100px 또는 velocity > 500)
 */
const BottomSheet: React.FC<BottomSheetProps> = ({
  visible,
  onClose,
  title,
  children,
  showHeader = true,
  maxHeight = '80%',
  scrollable = true,
  statusBarTranslucent = false,
}) => {
  const { root, ready, kbPad } = useModalFrame(visible);
  const translateY = useSharedValue(800);
  const overlayOpacity = useSharedValue(0);

  useEffect(() => {
    if (visible && ready) {
      translateY.value = withSpring(0, SPRING_SOFT);
      overlayOpacity.value = withTiming(1, { duration: 250 });
    }
  }, [visible, ready, translateY, overlayOpacity]);

  const close = () => {
    overlayOpacity.value = withTiming(0, { duration: 220 });
    translateY.value = withTiming(
      800,
      { duration: 220, easing: Easing.in(Easing.cubic) },
      (finished) => {
        if (finished) runOnJS(onClose)();
      },
    );
  };

  const startY = useSharedValue(0);
  const pan = Gesture.Pan()
    .onStart(() => {
      startY.value = translateY.value;
    })
    .onUpdate((e) => {
      translateY.value = Math.max(0, startY.value + e.translationY);
    })
    .onEnd((e) => {
      if (e.translationY > 100 || e.velocityY > 500) {
        runOnJS(haptic.light)();
        runOnJS(close)();
      } else {
        translateY.value = withSpring(0, SPRING_SOFT);
      }
    });

  const sheetStyle = useAnimatedStyle(() => ({
    transform: [{ translateY: translateY.value }],
  }));
  const overlayStyle = useAnimatedStyle(() => ({
    opacity: overlayOpacity.value,
  }));

  const ContentWrapper = scrollable ? ScrollView : View;
  const contentWrapperProps = scrollable
    ? {
        showsVerticalScrollIndicator: false,
        contentContainerStyle: styles.contentContainer,
        keyboardShouldPersistTaps: 'handled' as const,
      }
    : { style: styles.contentContainer };

  return (
    <Modal supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}
      visible={visible}
      transparent
      animationType="none"
      onRequestClose={close}
      statusBarTranslucent={statusBarTranslucent}
    >
      <GestureHandlerRootView style={{ flex: 1 }}>
        <View {...root} style={{ flex: 1 }}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
          style={[styles.wrapper, kbPad > 0 && { paddingBottom: kbPad }]}
        >
          <Animated.View style={[styles.overlay, { backgroundColor: v2.colors.scrim }, overlayStyle]}>
            <TouchableOpacity
              style={StyleSheet.absoluteFill}
              activeOpacity={1}
              onPress={close}
            />
          </Animated.View>

          <GestureDetector gesture={pan}>
            <Animated.View
              style={[
                styles.modalContainer,
                { maxHeight: maxHeight as any },
                sheetStyle,
              ]}
            >
              <View style={styles.handleContainer}>
                <View style={styles.handle} />
              </View>

              {showHeader && (
                <View style={styles.header}>
                  <Text style={styles.title}>{title}</Text>
                  <TouchableOpacity onPress={close} style={styles.closeButton}>
                    <Text style={styles.close}>{i18n.t('닫기')}</Text>
                  </TouchableOpacity>
                </View>
              )}

              <ContentWrapper {...contentWrapperProps}>{children}</ContentWrapper>
            </Animated.View>
          </GestureDetector>
        </KeyboardAvoidingView>
        </View>
      </GestureHandlerRootView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  wrapper: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  overlay: {
    ...StyleSheet.absoluteFillObject, // 색은 렌더 시점 v2.colors.scrim(테마 전환)
  },
  modalContainer: {
    width: '100%',
    backgroundColor: 'white',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingBottom: 40,
  },
  handleContainer: {
    alignItems: 'center',
    paddingVertical: 12,
  },
  handle: {
    width: 40,
    height: 4,
    backgroundColor: '#DDDDDD',
    borderRadius: 2,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingBottom: 14,
    borderBottomWidth: StyleSheet.hairlineWidth,
    borderColor: '#e5e5e5',
  },
  title: {
    fontSize: 18,
    fontWeight: '700',
    color: '#111111',
  },
  closeButton: {
    padding: 4,
  },
  close: {
    color: '#007AFF',
    fontSize: 14,
  },
  contentContainer: {
    paddingHorizontal: 24,
    paddingVertical: 20,
  },
});

export default BottomSheet;
