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

/**
 * "로컬 모델" 에이전트(데몬 agents.list / conv.caps 의 id 'local', 실체는 claude) — 2026-12-11.
 *  ⚠ PC `local-llm-model.js` 미러 — test/local-llm-crossimpl.mjs 가 같은 입력으로 대조한다.
 */
export const LOCAL_AGENT = 'local';
export function localAgentOf(agents: any[]): any {
  return (agents || []).find((a: any) => a && a.id === LOCAL_AGENT) || null;
}
export function isLocalModelId(m: any): boolean { return typeof m === 'string' && /^'?local:/.test(m); }

/**
 * 모델 패밀리에 대한 로고 표 — 데몬 runner-core/local-llm.js BRAND_PREFIXES 1:1 미러(크로스임플 테스트가 강제).
 *  ⚠ 'openai' = gpt-oss 의 마크(OpenAI 로고 = AgentLogo.tsx codex path 와 동일 자산).
 *  ⚠ llama·mistral 은 simple-icons 에 자산이 없어 **로고 그릴 때만** local(엔진) 마크로 폴백한다 —
 *    키 자체는 여기 남는다(와이어 규약: 브랜드 키는 모델 회사다).
 */
const MODEL_BRANDS: Array<[string, string]> = [
  ['qwen', 'qwen'],
  ['gpt-oss', 'openai'],
  ['llama', 'llama'],
  ['mistral', 'mistral'],
  ['deepseek', 'deepseek'],
];
/** 태그(또는 family) → 브랜드 키. 모르면 '' (호출측이 'local' 로 폴백). */
export function brandKeyOfTag(tag: any): string {
  const fam = String(tag || '').split(':')[0].trim().toLowerCase();
  if (!fam) return '';
  for (const [prefix, brand] of MODEL_BRANDS) if (fam.startsWith(prefix)) return brand;
  return '';
}
/**
 * 실행 기록(agent=claude, model=local:…)을 화면에 그릴 브랜드 키(로고 해석 전용 — 실행 신정은 아님).
 *  와이어가 brand 를 주면(데몬 계산값) 그걸 쓰고, 없으면 모델 태그에서 역산한다. 로컬인데 모르는 모델이면 'local'.
 */
export function brandOf(agent: any, model: any, brand?: any): string {
  if (brand) return brand;
  return isLocalModelId(model) ? (brandKeyOfTag(localModelShort(model)) || LOCAL_AGENT) : agent;
}
/** 'local:qwen4:latest' → 'qwen4' (목록 이름을 모를 때). */
export function localModelShort(m: any): string {
  return String(m || '').replace(/^'?local:/, '').replace(/'$/, '').replace(/:latest$/, '');
}
/** 터미널 실행 인자 — 데몬이 'local' 을 claude + 접속 env 로 바꾼다. */
export function localLaunch(modelId: string): { launchAgent: string; launchArgs: string[] } {
  return { launchAgent: LOCAL_AGENT, launchArgs: ['--model', `'${modelId}'`] };
}
