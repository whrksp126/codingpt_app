import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// 편집기 엔진(이 기기) — 새 편집기(CodeMirror 6)가 기본. 옛 편집기는 한 릴리스 동안만 되돌릴 수 있게 남긴다.
export type EditorEngine = 'cm6' | 'classic';
const KEY = 'app:editorEngine';
let engine: EditorEngine = 'cm6';
let loaded = false;
const listeners = new Set<() => void>();
async function ensureLoaded() {
  if (loaded) return;
  loaded = true;
  try { if ((await AsyncStorage.getItem(KEY)) === 'classic') { engine = 'classic'; listeners.forEach((l) => l()); } } catch (_) { /* 기본값 */ }
}
void ensureLoaded();
export function setEditorEngine(v: EditorEngine) {
  if (v === engine) return;
  engine = v;
  listeners.forEach((l) => l());
  AsyncStorage.setItem(KEY, v).catch(() => { /* 이번 실행에만 */ });
}
export function useEditorEngine(): EditorEngine {
  const [v, setV] = useState<EditorEngine>(engine);
  useEffect(() => { const l = () => setV(engine); listeners.add(l); void ensureLoaded(); l(); return () => { listeners.delete(l); }; }, []);
  return v;
}
