// wsViewStore.ts — 호스트 화면의 보기 설정(이 기기). 판정은 wsView.ts(PC 사이드바와 한 벌).
import { useEffect, useSyncExternalStore } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { DEFAULT_VIEW, normView, type WsView } from './wsView';

const KEY = 'cpt.home.wsView.v1';
let view: WsView = DEFAULT_VIEW;
let loaded = false;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => { try { fn(); } catch (_) { /* noop */ } });
function load() {
  if (loaded) return;
  loaded = true;
  AsyncStorage.getItem(KEY).then((raw) => { if (raw) { view = normView(JSON.parse(raw)); emit(); } }).catch(() => {});
}
export function setWsView(patch: Partial<WsView>): void {
  loaded = true;
  view = normView({ ...view, ...patch });
  emit();
  AsyncStorage.setItem(KEY, JSON.stringify(view)).catch(() => {});
}
export function useWsView(): WsView {
  useEffect(load, []);
  return useSyncExternalStore((fn) => { listeners.add(fn); return () => { listeners.delete(fn); }; }, () => view);
}
