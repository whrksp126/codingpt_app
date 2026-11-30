/**
 * 폰 호스트 화면 — 한 PC 의 워크스페이스 목록이 그려지고, 검색·필터·열기가 맞게 이어진다.
 */
import React from 'react';
import ReactTestRenderer, { act } from 'react-test-renderer';
import { Text, TextInput } from 'react-native';

const mockS: any = {
  devices: [{ id: 1, name: 'Mac A', online: true }], approvals: [], notifications: [], wsError: null, loading: false, activeWsId: 'a', runtimes: {},
  workspaces: [
    { id: 'a', name: 'codingpt', localPath: 'p/codingpt', hostDeviceId: 1, hostOnline: true, git: { branch: 'main' } },
    { id: 'b', name: 'heyvoca', localPath: 'p/heyvoca', hostDeviceId: 1, hostOnline: true, git: { branch: 'dev' } },
  ],
  pcDevices: () => mockS.devices, resolvedDeviceId: () => 1, setActiveDevice: jest.fn(), workspacesForDevice: () => mockS.workspaces, sortedWorkspaces: () => mockS.workspaces,
  wsDisplayName: (w: any) => w.name, wsColor: () => null, wsPinned: () => false, unreadForWs: () => 0, isLocal: () => true, activeWs: () => mockS.workspaces[0],
  setActive: jest.fn(), activateNotifTerminal: jest.fn(), loadWorkspaces: () => Promise.resolve(), openNewWs: jest.fn(), moveWs: jest.fn(), togglePinWs: jest.fn(), renameWs: jest.fn(), markScopeRead: jest.fn(),
};
jest.mock('../src/contexts/WorkspaceShellContext', () => ({ useWorkspaceShell: () => mockS }));
jest.mock('../src/contexts/ThemeContext', () => ({ useTheme: () => ({}) }));
jest.mock('react-native-safe-area-context', () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock('../src/animations/haptics', () => ({ haptic: { keyPress: () => {}, select: () => {} } }));
jest.mock('../src/components/PcSettingsSheet', () => ({ openPcSettings: jest.fn() }));
jest.mock('../src/components/AppAlert', () => ({ showAppAlert: jest.fn() }));
jest.mock('../src/services/workspaceService', () => ({ __esModule: true, default: { deleteWorkspace: jest.fn() } }));
jest.mock('../src/services/lanLink', () => ({ __esModule: true, default: { subscribe: () => () => {}, badgeFor: () => null } }));
jest.mock('../src/workspace/orch/useOrch', () => ({ useOrchSnapshot: () => null, refreshOrchHost: () => Promise.resolve() }));
jest.mock('../src/workspace/orch/orchUi', () => ({ openOrchSheet: jest.fn() }));
jest.mock('../src/workspace/orch/AgentGlyph', () => () => null);
jest.mock('../src/workspace/AgentLogo', () => () => null);
jest.mock('../src/workspace/chat/composer', () => ({ agentDisplayName: (x: string) => x }));
jest.mock('../src/workspace/tasks/useTasks', () => ({ useTasksModel: () => ({ rows: [], counts: {}, groups: {} }), getBucket: () => null, refreshAllTasks: () => Promise.resolve() }));
jest.mock('../src/workspace/tasks/tasksUi', () => ({ openNewTask: jest.fn(), openTaskTerminal: jest.fn(), openTasksDashboard: jest.fn() }));
const mockClose = jest.fn();
jest.mock('../src/workspace/home/homeUi', () => ({ closeHome: () => mockClose(), closeHostScreen: jest.fn(), selectHomeTab: jest.fn() }));

import HostScreen from '../src/workspace/home/HostScreen';

const flat = (c: any): string => (Array.isArray(c) ? c.map(flat).join('') : c == null || typeof c === 'object' || c === false ? '' : String(c));
const texts = (t: ReactTestRenderer.ReactTestRenderer) => t.root.findAllByType(Text).map((n) => flat(n.props.children));

let tree: ReactTestRenderer.ReactTestRenderer;
beforeEach(async () => { await act(async () => { tree = ReactTestRenderer.create(<HostScreen hostId="1" />); }); });
afterEach(async () => { await act(async () => { tree.unmount(); }); });

test('PC 이름과 워크스페이스가 나온다', () => {
  const t = texts(tree);
  expect(t).toContain('Mac A');
  expect(t).toContain('codingpt');
  expect(t).toContain('heyvoca');
  expect(t.some((x) => x.includes('dev') && x.includes('~/p/heyvoca'))).toBe(true);
});
test('검색은 이름·브랜치로 거른다(지금 보는 것도 검색에는 걸러진다)', async () => {
  await act(async () => { tree.root.findByType(TextInput).props.onChangeText('dev'); });
  expect(texts(tree)).toContain('heyvoca');
  expect(texts(tree)).not.toContain('codingpt');
  await act(async () => { tree.root.findByType(TextInput).props.onChangeText('없는이름'); });
  expect(texts(tree)).toContain('찾는 워크스페이스가 없어요');
});
test('행을 누르면 홈을 닫고 그 워크스페이스를 연다', async () => {
  jest.useFakeTimers();
  const row = tree.root.findAll((n) => n.props && n.props.accessibilityLabel === 'heyvoca' && typeof n.props.onPress === 'function')[0];
  await act(async () => { row.props.onPress(); jest.runAllTimers(); });
  jest.useRealTimers();
  expect(mockClose).toHaveBeenCalled();
  expect(mockS.setActive).toHaveBeenCalledWith('b');
});
