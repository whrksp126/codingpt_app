import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { showAppAlert } from '../components/AppAlert';
import * as i18n from '../i18n/index.ts';

// 받아쓰기 허락(묶음 H #19) — 허락하기 전에는 마이크를 켜지 않는다. 설정에서 언제든 끌 수 있다.
const KEY = 'app:dictationConsent';
let allowed = false;
let loaded: Promise<void> | null = null;
const listeners = new Set<() => void>();
const load = () => { if (!loaded) loaded = AsyncStorage.getItem(KEY).then((v) => { allowed = v === '1'; listeners.forEach((f) => f()); }).catch(() => { /* 기본값 = 꺼짐 */ }); return loaded; };
void load();
export async function setDictationAllowed(v: boolean): Promise<void> {
  allowed = v; listeners.forEach((f) => f());
  try { await AsyncStorage.setItem(KEY, v ? '1' : '0'); } catch (_) { /* noop */ }
}
export function useDictationAllowed(): boolean {
  const [v, setV] = useState(allowed);
  useEffect(() => { const f = () => setV(allowed); listeners.add(f); f(); return () => { listeners.delete(f); }; }, []);
  return v;
}
export async function ensureDictationConsent(): Promise<boolean> {
  await load();
  if (allowed) return true;
  return new Promise((resolve) => showAppAlert({
    title: i18n.t('받아쓰기를 켤까요?'),
    message: [i18n.t('말하는 동안만 마이크를 켜고, 듣는 중이면 화면에 늘 표시합니다.'), i18n.t('이 기기의 음성 인식(Apple·Google)이 글로 바꿉니다. 기기 안에서 할 수 없으면 그 회사 서버를 거칠 수 있어요.'), i18n.t('CodingPT 는 녹음을 저장하거나 서버로 보내지 않습니다. 설정 > 보조 키보드에서 언제든 끌 수 있어요.')].join('\n\n'),
    buttons: [{ text: i18n.t('허락하고 켜기'), style: 'primary', onPress: () => { void setDictationAllowed(true); resolve(true); } }, { text: i18n.t('취소'), style: 'cancel', onPress: () => resolve(false) }],
  }));
}
