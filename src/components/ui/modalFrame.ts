// Modal 공통 틀 — ① 실제 창 크기로 배치가 끝나기 전에는 내용을 그리지 않는다(등장 순간 위쪽에 보였다가 제자리로 튀는 현상)
//  ② Android: 키보드가 이 모달 창을 덮는 높이(네이티브 ModalIme 가 그 창에서 잰다). iOS 는 KeyboardAvoidingView 가 맡는다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { DeviceEventEmitter, Dimensions, LayoutChangeEvent, NativeModules, Platform, View, findNodeHandle } from 'react-native';

/** 루트 View 에 `{...root}` + collapsable={false} 로 펼친다. */
export function useModalFrame(active: boolean): { root: { ref: React.RefObject<any>; onLayout: (e: LayoutChangeEvent) => void; collapsable: false }; ready: boolean; kbPad: number } {
  const ref = useRef<View>(null);
  const [ready, setReady] = useState(false);
  const settle = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [kbPad, setKbPad] = useState(0);

  const onLayout = useCallback((e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    const win = Dimensions.get('window');
    if (width < win.width * 0.8 || height < win.height * 0.5) return;
    // 첫 배치는 상태바를 뺀 높이(2876)로 왔다가 창 높이(2960)로 한 번 더 온다 — 바뀐 뒤 잠잠해지면 그린다.
    if (settle.current) clearTimeout(settle.current);
    settle.current = setTimeout(() => setReady(true), Platform.OS === 'android' ? 50 : 0);
  }, []);
  useEffect(() => () => { if (settle.current) clearTimeout(settle.current); }, []);

  useEffect(() => { if (!active) { if (settle.current) clearTimeout(settle.current); setReady(false); setKbPad(0); } }, [active]);
  // 분할 화면처럼 기준에 못 미치는 창에서도 내용이 영영 안 보이는 일은 없게.
  useEffect(() => {
    if (!active || ready) return undefined;
    const t = setTimeout(() => setReady(true), 250);
    return () => clearTimeout(t);
  }, [active, ready]);

  useEffect(() => {
    const mod = NativeModules.ModalIme;
    if (Platform.OS !== 'android' || !mod || !active || !ready) return undefined;
    const tag = findNodeHandle(ref.current);
    if (!tag) return undefined;
    const sub = DeviceEventEmitter.addListener('cptModalIme', (m: { tag: number; overlap: number }) => {
      if (m.tag === tag) setKbPad(Math.round(m.overlap));
    });
    mod.observe(tag);
    return () => { sub.remove(); mod.unobserve(tag); };
  }, [active, ready]);

  return { root: { ref, onLayout, collapsable: false }, ready, kbPad };
}
