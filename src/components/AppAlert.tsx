import React, { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, Text, View } from 'react-native';
import Animated, { FadeIn, ZoomIn } from 'react-native-reanimated';
import { v2 } from '../theme/v2Tokens';
import { collapseKeyAssist, KeyAssistOverlay } from './keyboard/KeyAssist';
import { haptic } from '../animations/haptics';
import * as i18n from '../i18n/index.ts';
import { noteModalClosing, useOverlayLayer, type OverlayLayer } from './modalLayer';
import Button from './ui/Button';
import { useModalFrame } from './ui/modalFrame';

const C = v2.colors;
// 다이얼로그 그림자(설계 §0.7): 0 16 48 rgba(0,0,0,.45) — iOS shadow* / Android elevation.
const DIALOG_SHADOW = Platform.select({
  ios: { shadowColor: '#000', shadowOpacity: 0.45, shadowRadius: 48, shadowOffset: { width: 0, height: 16 } },
  android: { elevation: 12 },
  default: {},
});

// 앱 공통 커스텀 알럿 — OS Alert 대신 v2 테마 모달(호스트 오프라인 안내 등).
//  · 명령형 showAppAlert() 로 어디서든 호출(컨텍스트/서비스 포함), 호스트는 셸에 1회 마운트.
//  · 표시 시 키보드/특수키 패널을 내린다(알럿 위로 키보드가 남는 문제 방지 — 사용자 확정 스펙).
export interface AppAlertButton {
  text: string;
  style?: 'default' | 'cancel' | 'destructive' | 'primary';
  onPress?: () => void;
}
export interface AppAlertSpec {
  title: string;
  message?: string;
  buttons?: AppAlertButton[]; // 없으면 [확인]
}

let current: AppAlertSpec | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => { try { fn(); } catch (_) { /* noop */ } });

export function showAppAlert(spec: AppAlertSpec): void {
  collapseKeyAssist(); // 알럿 등장 = 키보드/특수키 패널 내림
  current = spec;
  emit();
  try { haptic.warning(); } catch (_) { /* noop */ }
}

export function hideAppAlert(): void {
  if (!current) return;
  current = null;
  noteModalClosing();
  emit();
}

// 셸에 1회 마운트하는 호스트. layer = 이 인스턴스가 그리는 모달 층(modalLayer.ts) — 셸은 'root',
//  작업 현황판(전체화면 Modal)은 자기 안에 'tasks' 인스턴스를 둔다(iOS 는 형제 모달 present 를 거부한다).
export function AppAlertHost({ layer = 'root' }: { layer?: OverlayLayer } = {}) {
  const [spec, setSpec] = useState<AppAlertSpec | null>(current);
  const cur = useOverlayLayer();
  const { root, ready } = useModalFrame(!!spec && cur === layer);
  useEffect(() => {
    const fn = () => setSpec(current);
    listeners.add(fn);
    return () => { listeners.delete(fn); };
  }, []);
  if (!spec || cur !== layer) return null;
  const buttons: AppAlertButton[] = spec.buttons?.length ? spec.buttons : [{ text: i18n.t('확인'), style: 'primary' }];
  const onBtn = (b: AppAlertButton) => {
    hideAppAlert();
    try { b.onPress?.(); } catch (_) { /* noop */ }
  };
  const cancel = buttons.find((b) => b.style === 'cancel');
  return (
    <Modal
      statusBarTranslucent
      navigationBarTranslucent
      supportedOrientations={['portrait', 'portrait-upside-down', 'landscape', 'landscape-left', 'landscape-right']}
      visible transparent animationType="none"
      onRequestClose={() => (cancel ? onBtn(cancel) : hideAppAlert())}
    >
      <View {...root} style={{ flex: 1 }}>
      {ready ? <Animated.View entering={FadeIn.duration(150)} style={{ flex: 1 }}>
        <Pressable
          style={{ flex: 1, backgroundColor: C.scrim, alignItems: 'center', justifyContent: 'center', padding: 28 }}
          onPress={() => (cancel ? onBtn(cancel) : undefined)} // cancel 버튼이 있을 때만 바깥 탭 닫기
        >
          <Animated.View entering={ZoomIn.duration(150)} style={{ width: '100%', maxWidth: 340 }}>
            <Pressable style={[{ backgroundColor: C.elevated, borderRadius: v2.radius.xl, borderWidth: 1, borderColor: C.borderControl, overflow: 'hidden' }, DIALOG_SHADOW]}>
              <View style={{ paddingHorizontal: 18, paddingTop: 18, paddingBottom: 14 }}>
                <Text style={{ color: C.text, fontSize: v2.font.size.h2, fontWeight: '600', fontFamily: v2.font.sans }}>{spec.title}</Text>
                {spec.message ? (
                  <Text style={{ color: C.text2, fontSize: v2.font.size.body, lineHeight: 21, marginTop: 8 }}>{spec.message}</Text>
                ) : null}
              </View>
              <View style={{ paddingHorizontal: 12, paddingBottom: 12, gap: 8 }}>
                {buttons.map((b, i) => {
                  const primary = b.style === 'primary' || (buttons.length === 1 && !b.style);
                  const destructive = b.style === 'destructive';
                  const variant = primary ? 'primary' : destructive ? 'danger' : 'secondary';
                  return (
                    <Button
                      key={i}
                      label={b.text}
                      variant={variant}
                      stretch
                      onPress={() => onBtn(b)}
                    />
                  );
                })}
              </View>
            </Pressable>
          </Animated.View>
        </Pressable>
      </Animated.View> : null}
      </View>
      {/* Modal 은 독립 네이티브 레이어 — 보조키 오버레이를 별도 마운트해야 알럿 위에서도 동작 규칙 유지 */}
      <KeyAssistOverlay inModal />
    </Modal>
  );
}
