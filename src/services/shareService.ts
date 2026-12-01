// shareService.ts — 공유한 파일 REST(/api/shares). 정본 = codingpt_back/services/shareService.js.
import { apiRequest } from '../utils/api';
import { sha256 } from './e2ee/e2eeCore';
import { shareSource } from '../workspace/share/shareModel';

export interface SharedItem { id: number; title: string; fileName: string; kind: 'html' | 'markdown'; bytes: number; sourceLabel: string | null; url: string; views: number; expiresAt: string; expired: boolean }
async function call<T>(method: 'GET' | 'POST' | 'PATCH' | 'DELETE', path: string, body?: any): Promise<T> {
  const r = await apiRequest<T>(`/api/shares${path}`, { method, body, timeoutMs: 60000, silent: true } as any);
  if (!r.success) throw Object.assign(new Error(r.error || 'request failed'), { code: (r as any).code, status: (r as any).status });
  return r.data as T;
}
export function shareKeyOf(host: number | null, path: string): string {
  const s = unescape(encodeURIComponent(shareSource(host || 0, path)));
  return Array.from(sha256(Uint8Array.from(s, (c) => c.charCodeAt(0))) as Uint8Array, (x) => x.toString(16).padStart(2, '0')).join('');
}
export const listShares = () => call<{ items: SharedItem[] }>('GET', '');
export const shareOf = (key: string) => call<{ item: SharedItem | null }>('GET', `/source/${key}`);
export const publishShare = (b: Record<string, unknown>) => call<{ item: SharedItem; change: 'created' | 'updated' }>('POST', '', b);
export const extendShare = (id: number, days: number) => call<{ item: SharedItem }>('PATCH', `/${id}`, { days });
export const revokeShare = (id: number) => call<{ ok: boolean }>('DELETE', `/${id}`);
