// convUi.ts — 세션 보관함·이어가기의 열림 상태(모듈 스토어)와 막 만든 대화에 넣어 둘 초안.
import { useSyncExternalStore } from 'react';
import { collapseKeyAssist } from '../../components/keyboard/KeyAssist';

export type VaultTarget = { wsId: string; name: string; cwd: string; host: number };
export type HandoffSrc = { id: string; agent: string; /** 표시 브랜드(2026-12-11) — 로컬 모델이면 모델 회사 키(로고·라벨). */ brand?: string | null; title: string; cwd: string | null };
let state: { vault: VaultTarget | null } = { vault: null };
const subs = new Set<() => void>();
const set = (p: Partial<typeof state>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
const sub = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export const useConvUi = () => useSyncExternalStore(sub, () => state);
export function openVault(t: VaultTarget): void { collapseKeyAssist(); set({ vault: t }); }
export function closeVault(): void { if (state.vault) set({ vault: null }); }

const seeds = new Map<string, string>();
/** 갈래(고쳐서 다시 보내기)로 막 만든 대화의 입력칸에 넣을 글 — 그 대화 화면이 한 번 꺼내 쓴다. */
export function seedDraft(threadId: string, text: string): void { if (threadId && text) seeds.set(threadId, text); }
export function takeDraft(threadId: string | null | undefined): string { const s = (threadId && seeds.get(threadId)) || ''; if (threadId) seeds.delete(threadId); return s; }
