import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

// 테마 플러그인의 겉모습(이 폰에서 고른 것) — 색 값(#hex)만 담는다. 고를 때 PC 에서 받아 베껴 두므로 PC 가 꺼져도 그대로다.
export type LookPick = { plugin: string; host: number; key: string; title: string; data: Record<string, string> };
export type Look = { light?: LookPick | null; dark?: LookPick | null; termLight?: LookPick | null; termDark?: LookPick | null };
const KEY = 'app:pluginLook';
let look: Look = {};
let rev = 0;
let loaded = false;
const subs = new Set<() => void>();
const bump = () => { rev++; subs.forEach((f) => f()); };
async function load() {
  if (loaded) return;
  loaded = true;
  try { const s = await AsyncStorage.getItem(KEY); const v = s ? JSON.parse(s) : null; if (v && typeof v === 'object' && Object.keys(v).length) { look = v; bump(); } } catch (_) { /* 기본 색 */ }
}
void load();
export const getLook = () => look;
export const lookVars = (scheme: 'light' | 'dark') => look[scheme]?.data || null;
export const lookTerm = (dark: boolean) => (dark ? look.termDark : look.termLight)?.data || null;
export function setLook(slot: keyof Look, v: LookPick | null) {
  look = { ...look, [slot]: v };
  if (!v) delete look[slot];
  AsyncStorage.setItem(KEY, JSON.stringify(look)).catch(() => { /* 이번 실행에만 */ });
  bump();
}
/** 플러그인을 끄거나 지웠다 — 그 색을 쓰던 자리를 기본으로. */
export function dropLook(plugin: string, host: number) {
  let hit = false; const n: Look = { ...look };
  (Object.keys(n) as (keyof Look)[]).forEach((k) => { if (n[k]?.plugin === plugin && n[k]?.host === host) { delete n[k]; hit = true; } });
  if (!hit) return;
  look = n; AsyncStorage.setItem(KEY, JSON.stringify(look)).catch(() => {}); bump();
}
export function useLookRev(): number { const [v, setV] = useState(rev); useEffect(() => { const f = () => setV(rev); subs.add(f); f(); return () => { subs.delete(f); }; }, []); return v; }
/** PC 토큰(--base …) → 앱 토큰. */
const MAP: Record<string, string> = { '--base': 'base', '--surface': 'surface', '--elevated': 'elevated', '--elevated2': 'elevated2', '--hover': 'hover', '--selected': 'selected', '--pressed': 'pressed', '--border': 'border', '--border-ctrl': 'borderControl', '--border-strong': 'borderStrong', '--text': 'text', '--text2': 'text2', '--text3': 'text3', '--dim': 'textDim', '--info': 'info', '--success': 'success', '--error': 'error' };
export function toAppColors(vars: Record<string, string>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(vars)) if (MAP[k] && /^#[0-9a-f]{6}([0-9a-f]{2})?$/i.test(v)) out[MAP[k]] = v;
  if (out.success) { out.accent = out.success; out.cta = out.success; }
  return out;
}
