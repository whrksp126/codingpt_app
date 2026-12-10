// localLlmModel — 로컬 AI 화면의 판정 한 벌. PC 정본: codingpt_service/codingpt_pc/src/js/local-llm-model.js
//  두 파일의 규칙은 PC test/local-llm-crossimpl.mjs 가 같은 입력으로 맞춰 본다. 고치면 둘 다 고칠 것.

export const FIT_TEXT: Record<string, string> = { good: '이 PC 에 알맞음', tight: '빠듯함 — 느릴 수 있어요', no: '메모리 부족' };

export function fmtGB(n: any): string {
  if (n == null || !Number.isFinite(Number(n))) return '';
  const v = Number(n);
  return v >= 10 ? `${Math.round(v)}GB` : `${Math.round(v * 10) / 10}GB`;
}

export function pullPct(job: any): number | null {
  if (!job || !job.total) return null;
  return Math.max(0, Math.min(100, Math.floor((job.completed / job.total) * 100)));
}

export function ctxLabel(n: any): string {
  const v = Number(n) || 0;
  return v >= 1024 ? `${Math.round(v / 1024)}K` : String(v);
}

export function engineLine(r: any, t: (s: string) => string): string {
  const e = r && r.engine;
  if (!e) return '';
  if (!e.installed) return t('Ollama 가 설치돼 있지 않아요');
  const v = e.version ? `Ollama ${e.version}` : 'Ollama';
  if (!e.running) return `${v} · ${t('꺼짐')}`;
  return `${v} · ${e.managed ? t('CodingPT 전용으로 실행 중') : t('실행 중')}`;
}

export function activePulls(r: any): any[] { return ((r && r.pulls) || []).filter((p: any) => !p.done); }

export function modelLabel(tag: string, catalog: any[]): string {
  const c = (catalog || []).find((x: any) => x.tag === tag);
  return c ? c.name : String(tag || '').replace(/:latest$/, '');
}

export function localModelsOf(agent: any): any[] {
  return ((agent && agent.models) || []).filter((m: any) => typeof m.id === 'string' && m.id.startsWith('local:'));
}
