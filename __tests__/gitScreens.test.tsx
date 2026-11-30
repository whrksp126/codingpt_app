/**
 * 폰 Git 화면 — 가짜 전송 계층으로 허브 → 변경 → diff → 메모 → 커밋 기록 → PR 까지 그려지고 눌리는지.
 *  고정하는 것: 폐기는 확인을 거친다 · 변이는 opId 를 단다 · running 은 git.repo.op 로 기다린다 · 메모는 보낸 뒤에만 지운다.
 */
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, Pressable, TextInput } from 'react-native';

jest.mock('../src/animations/haptics', () => ({ haptic: new Proxy({}, { get: () => () => {} }) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaView: ({ children }: any) => children }));
jest.mock('../src/contexts/ThemeContext', () => ({ useTheme: () => ({ resolvedScheme: 'dark' }) }));
jest.mock('../src/contexts/DrawerContext', () => ({ useDrawer: () => ({ dockedOpen: false }) }));
jest.mock('../src/hooks/useResponsive', () => ({ useResponsive: () => ({ isWide: false }) }));
jest.mock('../src/contexts/WorkspaceShellContext', () => ({ useWorkspaceShell: () => ({ activeWsId: 'w1', setActive: jest.fn(), openChatThread: jest.fn() }) }));
jest.mock('react-native-gesture-handler/ReanimatedSwipeable', () => ({ __esModule: true, default: ({ children }: any) => children }));
jest.mock('../src/workspace/chat/ChatMarkdown', () => { const R = require('react'); const { Text: T } = require('react-native'); return { __esModule: true, default: ({ text }: any) => R.createElement(T, null, text) }; });
jest.mock('../src/components/ui/Sheet', () => { const R = require('react'); const { View, Text: T } = require('react-native'); return { __esModule: true, default: ({ visible, title, children }: any) => (visible ? R.createElement(View, null, R.createElement(T, null, title), children) : null), MODAL_ORIENTATIONS: [], SHEET_SPRING: {} }; });
jest.mock('../src/workspace/home/homeUi', () => ({ closeHome: jest.fn() }));
jest.mock('../src/workspace/tasks/tasksUi', () => ({ closeTasksDashboard: jest.fn() }));
jest.mock('../src/workspace/issues/issuesUi', () => ({ closeIssues: jest.fn() }));
jest.mock('../src/workspace/channels/channelStore', () => ({ closeChannels: jest.fn() }));
jest.mock('../src/workspace/jump/jumpUi', () => ({ jumpWorkspace: () => null }));
jest.mock('../src/components/keyboard/KeyAssist', () => ({ collapseKeyAssist: () => {} }));
let mockAlert: any = null;
jest.mock('../src/components/AppAlert', () => ({ showAppAlert: (s: any) => { mockAlert = s; } }));
jest.mock('../src/services/convService', () => ({ __esModule: true, default: { hostSupportsConv: () => true, list: async () => ({ threads: [] }), send: jest.fn(), create: jest.fn() } }));
jest.mock('../src/services/agentStateStore', () => ({ __esModule: true, default: { listAgentSnaps: () => [{ host: 7, cwd: 'repo', win: 2, agent: 'claude', state: 'idle' }] }, subscribeAgentState: () => () => {}, getAgentStateVersion: () => 1 }));
const mockCalls: any[] = [];
const mockReply: Record<string, any> = {};
const mockRunInput = jest.fn(async () => {});
jest.mock('../src/services/taskService', () => {
  let n = 0;
  return {
    __esModule: true, default: { runInput: (...a: any[]) => (mockRunInput as any)(...a) }, newOpId: () => `op-${++n}`, hostCaps: () => ['git.v1'], subscribeHostCaps: () => () => {}, refreshHostCaps: async () => {},
    taskRpc: async (method: string, params: any, host: number) => { mockCalls.push({ method, params, host }); const r = mockReply[method]; const v = typeof r === 'function' ? r(params) : r; if (v instanceof Error) throw v; return v ?? { opId: params.opId, state: 'done', result: {} }; },
  };
});
import GitHost from '../src/workspace/git/GitHost';
import { openGit, setGitTab, handleGitBack } from '../src/workspace/git/gitUi';

const DIFF = '--- a/a.ts\n+++ b/a.ts\n@@ -1,3 +1,3 @@ fn\n one\n-const a = 1;\n+const a = 22;\n three\n';
const STATE = { repo: true, top: 'repo', name: 'repo', subdir: '', branch: 'feat', detached: false, head: 'h1', upstream: 'origin/feat', upstreamGone: false, ahead: 1, behind: 0, leasePush: false, base: 'origin/main', baseAhead: 1, baseBehind: 0, remotes: ['origin'], remoteUrl: null, operation: null, stashes: 0, lastCommit: { sha: 'h1', subject: 's', author: 'a', at: 1, body: '' }, lastPushed: false, total: 2, truncated: false, rev: 'r1',
  entries: [{ path: 'src/a.ts', area: 'unstaged', status: 'M', additions: 1, deletions: 1 }, { path: 'b.ts', area: 'staged', status: 'A', additions: 3, deletions: 0 }] };
const PR = { github: { owner: 'o', repo: 'r' }, branch: 'feat', base: 'main', viewer: 'me', pr: { number: 7, url: 'https://x', state: 'open', isDraft: false, title: '제목', mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN', body: 'b', base: 'main', head: 'feat', additions: 1, deletions: 0, changedFiles: 1, reviewers: [] }, checks: [{ name: 'ci', status: 'failing', runId: '1', url: 'u' }], threads: [{ id: 'T1', resolved: false, canResolve: true, path: 'src/a.ts', line: 2, side: 'new', comments: [{ id: 1, author: 'kim', body: '고쳐 주세요', at: '2026-01-01T00:00:00Z' }] }], comments: [] };
const NOTE = { id: 'n1', path: 'src/a.ts', side: 'new', startLine: 2, line: 2, scope: 'unstaged', quote: 'const a = 22;', body: '왜?', updatedAt: 5 };

const flat = (c: any): string => (Array.isArray(c) ? c.map(flat).join('') : typeof c === 'string' || typeof c === 'number' ? String(c) : c && c.props ? flat(c.props.children) : '');
const has = (r: any, s: string) => r.root.findAllByType(Text).some((t: any) => flat(t.props.children).includes(s));
const wait = (ms = 30) => act(async () => { await new Promise((r) => { setTimeout(r, ms); }); });
/** 글이나 접근성 이름으로 누를 것을 찾아 누른다. */
async function press(r: any, label: string) {
  const all = r.root.findAll((n: any) => typeof n.props?.onPress === 'function' && !n.props.disabled && (n.props.accessibilityLabel === label || (typeof n.type !== 'string' && flat(n.props.label ?? '') === label)));
  let hit = all[0];
  if (!hit) hit = r.root.findAllByType(Pressable).filter((n: any) => typeof n.props.onPress === 'function' && n.findAllByType(Text).some((t: any) => flat(t.props.children) === label))[0];
  if (!hit) throw new Error('누를 것이 없다: ' + label);
  await act(async () => { hit.props.onPress({}); await new Promise((x) => { setTimeout(x, 20); }); });
}
const called = (m: string) => mockCalls.filter((c) => c.method === m);
let r: any;
beforeEach(async () => {
  mockCalls.length = 0; mockAlert = null; mockRunInput.mockClear();
  for (const k of Object.keys(mockReply)) delete mockReply[k];
  Object.assign(mockReply, {
    'git.repo.state': STATE, 'git.note.list': { items: [NOTE] }, 'git.repo.pr': PR, 'git.repo.op': { state: 'done', result: {} },
    'git.repo.diff': (p: any) => (p.summary ? { files: [{ path: 'c.ts', status: 'A', additions: 1, deletions: 0 }], total: 1, additions: 1, deletions: 0 } : { files: [{ path: 'src/a.ts', status: 'M', additions: 1, deletions: 1, diffText: DIFF }], total: 1, additions: 1, deletions: 1 }),
    'git.note.save': (p: any) => ({ note: { ...NOTE, id: 'n2', body: p.body } }), 'git.note.text': { text: 'File: src/a.ts', ids: ['n1'], stamps: { n1: 5 } }, 'git.note.remove': { items: [] },
    'git.repo.log': { commits: [{ sha: 'h1aaaaa', parents: ['h0'], author: 'a', at: 1, refs: ['HEAD -> feat'], subject: '커밋 하나' }], more: false, outgoing: ['h1aaaaa'], incoming: [] },
    'git.repo.agentText': { text: '맡길 글' }, 'git.repo.pr.check': { available: true, jobs: [{ id: '1', name: 'job', steps: [] }], annotations: [], log: { text: '로그 본문' } },
  });
  openGit({ wsId: 'w1', name: '작업공간', cwd: 'repo', host: 7 });
  await act(async () => { r = ReactTestRenderer.create(<GitHost />); });
  await wait();
});
afterEach(async () => { await act(async () => { r.unmount(); }); });

test('변경 탭 — 섹션·메모·다음 행동', async () => {
  for (const s of ['변경', '스테이지', '이 브랜치에서 커밋함', 'a.ts', 'b.ts', '메모 1개', 'PR #7']) expect([s, has(r, s)]).toEqual([s, true]);
  await press(r, 'a.ts 스테이지');
  expect(called('git.repo.stage')[0].params).toMatchObject({ cwd: 'repo', paths: ['src/a.ts'] });
  expect(called('git.repo.stage')[0].params.opId).toBeTruthy();
});
test('커밋 — 메시지를 적으면 켜지고, running 은 끝까지 기다린다', async () => {
  mockReply['git.repo.commit'] = (p: any) => ({ opId: p.opId, state: 'running' });
  const ta = r.root.findAllByType(TextInput).find((x: any) => x.props.accessibilityLabel === '커밋 메시지');
  await act(async () => { ta.props.onChangeText('메시지'); });
  await press(r, '커밋 1'); await wait(60);
  expect(called('git.repo.commit')[0].params.message).toBe('메시지');
  expect(called('git.repo.op')[0].params.opId).toBe(called('git.repo.commit')[0].params.opId);
});
test('폐기 — 확인 전에는 보내지 않는다', async () => {
  const row = r.root.findAll((n: any) => typeof n.props?.onLongPress === 'function' && n.props.delayLongPress === 350)[0];
  await act(async () => { row.props.onLongPress(); }); await wait();
  await press(r, '변경 버리기…'); await wait(320);
  expect(called('git.repo.discard')).toHaveLength(0);
  expect(mockAlert.title).toContain('a.ts');
  await act(async () => { mockAlert.buttons[0].onPress(); await new Promise((x) => { setTimeout(x, 30); }); });
  expect(called('git.repo.discard')[0].params).toMatchObject({ confirm: true, items: [{ path: 'src/a.ts', area: 'unstaged' }] });
});
test('diff — 줄을 누르면 메모, 뒤로는 허브', async () => {
  const row = r.root.findAll((n: any) => typeof n.props?.onLongPress === 'function' && n.props.delayLongPress === 350)[0];
  await act(async () => { row.props.onPress(); }); await wait();
  expect(has(r, 'const a = 22;')).toBe(true); expect(has(r, '왜?')).toBe(true);
  const line = r.root.findAll((n: any) => n.props?.delayLongPress === 300 && String(n.props.accessibilityLabel).includes('추가 2'))[0];
  await act(async () => { line.props.onPress(); }); await wait();
  const ta = r.root.findAllByType(TextInput).find((x: any) => x.props.placeholder === '에이전트에게 전할 메모');
  await act(async () => { ta.props.onChangeText('여기'); });
  await press(r, '메모 달기'); await wait();
  expect(called('git.note.save')[0].params).toMatchObject({ path: 'src/a.ts', side: 'new', line: 2, body: '여기', quote: 'const a = 22;' });
  await act(async () => { expect(handleGitBack()).toBe(true); }); await wait(250);
});
test('메모 보내기 — 보낸 뒤에만 치운다(고친 시각과 함께)', async () => {
  await press(r, '메모를 에이전트에게 보내기'); await wait(60);
  expect(called('git.note.remove')).toHaveLength(0);
  await press(r, '보내기'); await wait(60);
  expect(mockRunInput).toHaveBeenCalledWith(7, 'repo', 2, 'File: src/a.ts');
  expect(called('git.note.remove')[0].params).toMatchObject({ ids: ['n1'], stamps: { n1: 5 } });
});
test('커밋 기록', async () => {
  await act(async () => { r.root.findAllByType(Pressable).find((n: any) => n.findAllByType(Text).some((x: any) => flat(x.props.children) === '커밋 기록')).props.onPress(); }); await wait();
  expect(has(r, '커밋 하나')).toBe(true); expect(has(r, '올리지 않음')).toBe(true);
});
test('PR 탭 — 검사 펼치기·맡기기·병합은 확인 뒤', async () => {
  await act(async () => { setGitTab('pr'); }); await wait();
  for (const s of ['#7', '제목', '실패한 검사 1개', '고쳐 주세요']) expect([s, has(r, s)]).toEqual([s, true]);
  await act(async () => { r.root.findAll((n: any) => typeof n.props?.onPress === 'function' && n.props.minHeight === 46 && n.props.radius === 0)[0].props.onPress(); }); await wait();
  expect(has(r, '로그 본문')).toBe(true);
  await press(r, '맡길 것으로 고르기'); expect(has(r, '고른 1개 맡기기')).toBe(true);
  await press(r, '고르기 해제'); await press(r, '병합'); await wait(); await press(r, '하나로 합쳐서'); await wait(320);
  expect(called('git.repo.pr.action')).toHaveLength(0); expect(mockAlert.title).toContain('7');
  await act(async () => { mockAlert.buttons[0].onPress(); await new Promise((x) => { setTimeout(x, 30); }); });
  expect(called('git.repo.pr.action')[0].params).toMatchObject({ action: 'merge', number: 7, method: 'squash', confirm: true });
});
test('구 데몬 — 업데이트 안내', async () => {
  mockReply['git.repo.state'] = Object.assign(new Error('알 수 없는 작업 명령'), { code: 'BAD_PARAMS' });
  await act(async () => { r.unmount(); openGit({ wsId: 'w2', name: 'x', cwd: 'old', host: 8 }); });
  await act(async () => { r = ReactTestRenderer.create(<GitHost />); }); await wait();
  expect(has(r, '이 PC 앱을 업데이트해야 쓸 수 있습니다')).toBe(true);
});
