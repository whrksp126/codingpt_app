// cwd.ts — 봇의 작업 폴더 표기. 워크스페이스 localPath 는 **데몬 홈 기준 상대경로**(other/project/x), API 로 만든 봇은 절대경로다.
//  서버는 `~/…` 를 어느 판에서나 받는다(상대경로를 그대로 보내면 구 서버가 400 — 2026-11-30 저장·생성 실패의 원인).
export function cwdToWire(cwd: string | null): string | null {
  if (!cwd) return null;
  return /^(\/|~|[A-Za-z]:)/.test(cwd) ? cwd : `~/${cwd}`;
}
/** 같은 폴더인가 — 절대·상대·~ 표기를 가리지 않는다(홈 = /Users/<이름>·/home/<이름>). 서버 sameCwd 와 같은 규칙. */
export function sameCwd(a: string | null | undefined, b: string | null | undefined): boolean {
  const n = (v: string | null | undefined) => String(v || '').replace(/^~\/?/, '').replace(/\/+$/, '');
  const x = n(a); const y = n(b);
  if (x === y) return true;
  if (!x || !y || x.startsWith('/') === y.startsWith('/')) return false;
  const [abs, rel] = x.startsWith('/') ? [x, y] : [y, x];
  const m = /^\/(?:Users|home)\/[^/]+\/(.+)$/.exec(abs);
  return !!m && m[1] === rel;
}
