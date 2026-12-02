// autoApi — 저장소 자동화(auto.*)와 Computer Use(computer.*)의 폰 쪽 통로 + PC별 사본. 정본은 그 PC 의 데몬.
import { useSyncExternalStore } from 'react';
import { autoRpc, hostSupportsAuto, hostSupportsComputer } from '../../services/automationService';

export type AutoRun = {
  id: string; automationId: string; name: string; agent: string; trigger: 'scheduled' | 'manual'; startedAt: number; endedAt: number | null; status: string; needsInput: boolean;
  error: { code: string; message: string } | null; note: string | null; cwd: string | null; tid: number | null; taskId: string | null;
  precheck?: { command: string; exitCode: number | null; timedOut: boolean; output: string } | null; output?: string | null;
};
export type Auto = {
  id: string; name: string; prompt: string; agent: string; model: string | null; repo: string; workspaceId: string | null; workspaceName: string; mode: 'new' | 'existing'; base: string | null; setup: string; reuse: boolean;
  precheck: { command: string; timeoutSec: number } | null; schedule: { cron: string; tz: string }; graceMin: number; computer: boolean; enabled: boolean; offReason: string | null; createdBy: { kind: string };
  nextRunAt: number | null; lastRunAt: number | null; lastRun: AutoRun | null; live: boolean;
};
export type HostAutos = { items: Auto[]; paused: boolean; tz: string; error: string | null; at: number };
export type ComputerState = {
  enabled: boolean; stopped: boolean; stoppedBy: string | null; appScope?: 'all' | 'list'; apps: { id: string; name: string }[]; active: { app: string; at: number } | null;
  log: { at: number; app: string; method: string; ok: boolean; code?: string }[]; permissions: { accessibility: string; screenshots: string } | null;
};

const EMPTY: HostAutos = { items: [], paused: false, tz: '', error: null, at: 0 };
let S: { autos: Record<number, HostAutos>; computer: Record<number, ComputerState>; ui: { open: boolean; host: number; id: string | null; edit: boolean; list: boolean }; tick: number } =
  { autos: {}, computer: {}, ui: { open: false, host: 0, id: null, edit: false, list: false }, tick: 0 };
const ls = new Set<() => void>();
const set = (p: Partial<typeof S>) => { S = { ...S, ...p, tick: S.tick + 1 }; ls.forEach((f) => { try { f(); } catch (_) { /* noop */ } }); };
const sub = (f: () => void) => { ls.add(f); return () => { ls.delete(f); }; };
export const useAuto = () => useSyncExternalStore(sub, () => S);
export const autosOf = (h: number): HostAutos => S.autos[h] || EMPTY;

export async function loadAutos(h: number): Promise<void> {
  if (!(h > 0)) return;
  if (hostSupportsAuto(h) === false) { set({ autos: { ...S.autos, [h]: { ...EMPTY, error: 'PC_NEEDS_UPDATE', at: Date.now() } } }); return; }
  try {
    const r = await autoRpc<any>('auto.list', {}, h);
    set({ autos: { ...S.autos, [h]: { items: r.items || [], paused: !!r.paused, tz: r.tz || '', error: null, at: Date.now() } } });
  } catch (e: any) { set({ autos: { ...S.autos, [h]: { ...autosOf(h), error: /BAD_PARAMS|UNKNOWN/.test(e?.code || '') ? 'PC_NEEDS_UPDATE' : e?.code || 'ERROR', at: Date.now() } } }); }
}
export async function loadComputer(h: number, o: Record<string, unknown> = {}): Promise<void> {
  if (!(h > 0) || hostSupportsComputer(h) === false) return;
  try {
    const r = await autoRpc<ComputerState>('computer.status', o, h);
    set({ computer: { ...S.computer, [h]: { ...r, permissions: r.permissions || S.computer[h]?.permissions || null } } });
  } catch (_) { /* 오프라인·구 데몬 */ }
}
const timers = new Map<string, any>();
const later = (k: string, f: () => void) => { clearTimeout(timers.get(k)); timers.set(k, setTimeout(f, 300)); };
export const onAutosChanged = (p: any) => { const h = Number(p?.host); if (h > 0) later('a' + h, () => { void loadAutos(h); }); };
export const onComputerChanged = (p: any) => { const h = Number(p?.host); if (h > 0) later('c' + h, () => { void loadComputer(h); }); };

export const openAuto = (host: number, id: string | null, o: { edit?: boolean; list?: boolean } = {}) => set({ ui: { open: true, host, id, edit: !!o.edit, list: !!o.list } });
export const closeAuto = () => set({ ui: { ...S.ui, open: false } });
export const call = <T = any>(method: string, params: Record<string, unknown>, h: number) => autoRpc<T>(method, params, h);
