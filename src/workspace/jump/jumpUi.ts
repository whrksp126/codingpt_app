// jumpUi.ts — 어디든 이동(검색)의 열림 상태와, 워크스페이스 화면이 빌려주는 동작(모듈 스토어).
//  여는 곳 = 홈 헤더 · 단축키(palette.open). 화면은 셸 레벨 JumpHost 1회.
import { useSyncExternalStore } from 'react';
import { collapseKeyAssist } from '../../components/keyboard/KeyAssist';

export type JumpWorkspace = {
  openFile: (rel: string) => void;
  run: (id: string) => void;
  available: (id: string) => boolean;
};
let open = false;
let provider: JumpWorkspace | null = null;
const listeners = new Set<() => void>();
const emit = () => listeners.forEach((fn) => { try { fn(); } catch (_) { /* noop */ } });
const sub = (fn: () => void) => { listeners.add(fn); return () => { listeners.delete(fn); }; };
export function openJump(): void { collapseKeyAssist(); if (!open) { open = true; emit(); } }
export function closeJump(): void { if (open) { open = false; emit(); } }
export function useJumpOpen(): boolean { return useSyncExternalStore(sub, () => open); }
/** WorkspaceView 가 등록 — 파일 열기·명령 실행은 화면 조립을 아는 쪽이 한다. */
export function setJumpWorkspace(p: JumpWorkspace | null): void { provider = p; }
export function jumpWorkspace(): JumpWorkspace | null { return provider; }
