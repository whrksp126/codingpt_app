// HomeHost — 폰 홈: 하단 탭바 [피드][봇][에이전트][사용량][자동화] (2026-11-30, 참고 앱 mobile/src/home/tabs 구조).
//  · 워크스페이스 바로 위 형제로 1회 마운트. 작업 현황·이슈·봇 방은 그 위 형제라 자연히 덮는다.
//  · 봇 탭 = ChannelsHost 목록(같은 화면) + 이 탭바. 방에 들어가면 탭바가 빠진다.
//  · 태블릿은 도킹 사이드바가 이 역할이라 그리지 않는다. 색은 상태 신호(결정 필요=주황, 오류=빨강)만.
import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Keyboard, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Bot, CalendarClock, ChevronRight, CircleCheck, Folder, Gauge, LayoutList, ListChecks, Monitor, PanelLeft, Bell, Plus, Search, SquareTerminal, Zap, RotateCw, X, type LucideIcon,
} from 'lucide-react-native';
import { v2, currentScheme } from '../../theme/v2Tokens';
import { IconButton, PressableRow, Sheet, Toggle } from '../../components/ui';
import { useDrawer } from '../../contexts/DrawerContext';
import { useWorkspaceShell } from '../../contexts/WorkspaceShellContext';
import { useResponsive } from '../../hooks/useResponsive';
import { useTheme } from '../../contexts/ThemeContext';
import { haptic } from '../../animations/haptics';
import { openNotifPanel } from '../../components/NotificationsPanel';
import { showAppAlert } from '../../components/AppAlert';
import * as i18n from '../../i18n/index.ts';
import * as api from '../../services/channelService';
import convService, { type UsageAgent } from '../../services/convService';
import { useChannels, openChannels, loadAutomations, loadItems, putAutomation, needsYouCount } from '../channels/channelStore';
import { BotAvatar, errText, clockText } from '../channels/BotPanes';
import { badgeOf, activityLine } from '../channels/ChannelsHost';
import { useTasksModel, refreshAllTasks } from '../tasks/useTasks';
import { subscribeTasksUi, getTasksUi, openTaskTerminal, openTasksDashboard, openNewTask, showTasksToast } from '../tasks/tasksUi';
import type { TaskRow } from '../tasks/tasksModel';
import { useIssuesOpen, openIssues } from '../issues/issuesUi';
import { openJump } from '../jump/jumpUi';
import { visitedAt, loadVisits } from '../jump/visits';
import { openPcSettings } from '../../components/PcSettingsSheet';
import { noteModalClosing } from '../../components/modalLayer';
import { AutoList } from '../auto/AutoHost';
import { ComputerBanner } from '../auto/ComputerCard';
import { loadAutos } from '../auto/autoApi';
import HostScreen, { SheetRow } from './HostScreen';
import AgentLogo from '../AgentLogo';
import AgentGlyph from '../orch/AgentGlyph';
import { fmtReset } from '../conv/convModel';
import { useHome, closeHome, openHostScreen, selectHomeTab, HOME_TAB_BAR_HEIGHT, type HomeTab } from './homeUi';

const t = i18n.t;
const SW = 1.8;
const isVmPath = (p?: string | null) => /(?:^|\/)\.codingpt\/vm\/(macos|linux)\/ws\//.test(String(p || '') + '/');
const TABS: { id: HomeTab; icon: LucideIcon; label: string }[] = [
  { id: 'feed', icon: LayoutList, label: '피드' },
  { id: 'bots', icon: Bot, label: '봇' },
  { id: 'agents', icon: SquareTerminal, label: '에이전트' },
  { id: 'usage', icon: Gauge, label: '사용량' },
  { id: 'automations', icon: CalendarClock, label: '자동화' },
];

function useModel() {
  const S = useWorkspaceShell();
  const slice = useMemo(() => ({ devices: S.devices, approvals: S.approvals, notifications: S.notifications, workspaces: S.workspaces }),
    [S.devices, S.approvals, S.notifications, S.workspaces]);
  return useTasksModel(slice);
}

/** 탭바 — ChannelsHost 보다 뒤(위) 형제로 마운트한다(봇 목록 위에도 남게). */
export function HomeTabBar() {
  const C = v2.colors;
  useTheme();
  const home = useHome();
  const ch = useChannels();
  const { isWide } = useResponsive();
  const insets = useSafeAreaInsets();
  const tasksOpen = useSyncExternalStore(subscribeTasksUi, () => getTasksUi().open);
  const issuesOpen = useIssuesOpen();
  const model = useModel();
  const active: HomeTab = ch.open ? 'bots' : home.tab;
  if (isWide || !home.open || home.host || tasksOpen || issuesOpen || (ch.open && ch.selected != null)) return null;
  const badge: Partial<Record<HomeTab, number>> = {
    agents: model.counts.needs_input,
    bots: ch.channels.reduce((n, c) => n + needsYouCount(c.id), 0),
  };
  return (
    <View accessibilityRole="tablist" style={{ position: 'absolute', left: 0, right: 0, bottom: 0, flexDirection: 'row', paddingTop: 6, paddingHorizontal: 4, paddingBottom: insets.bottom, height: HOME_TAB_BAR_HEIGHT + insets.bottom, backgroundColor: C.surface, borderTopWidth: 1, borderTopColor: C.border }}>
      {TABS.map((x) => {
        const on = x.id === active; const n = badge[x.id] || 0; const Icon = x.icon; const tint = on ? C.text : C.textDim;
        return (
          <Pressable key={x.id} onPress={() => { haptic.select(); selectHomeTab(x.id); }} accessibilityRole="tab" accessibilityState={{ selected: on }}
            accessibilityLabel={n ? `${t(x.label)}, ${n}` : t(x.label)} style={{ flex: 1, alignItems: 'center', gap: 2 }}>
            <View style={{ width: 30, height: 25, alignItems: 'center', justifyContent: 'center' }}>
              <Icon size={22} color={tint} strokeWidth={on ? 2.2 : 1.8} />
              {n ? <View style={{ position: 'absolute', top: -4, left: 19, minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: C.warn, borderWidth: 1.5, borderColor: C.surface }}>
                <Text style={{ color: '#1a1a1a', fontSize: 10, fontWeight: '700' }}>{n > 99 ? '99+' : n}</Text>
              </View> : null}
            </View>
            <Text numberOfLines={1} style={{ color: tint, fontSize: 10.5, fontWeight: '500' }}>{t(x.label)}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

export default function HomeHost() {
  const C = v2.colors;
  useTheme();
  const home = useHome();
  const { isWide } = useResponsive();
  const { openDrawer } = useDrawer();
  const S = useWorkspaceShell();
  const insets = useSafeAreaInsets();
  const show = home.open && !isWide;
  useEffect(() => { if (show) Keyboard.dismiss(); }, [show]);
  if (!show) return null;
  const unread = S.notifications.filter((n: any) => !n.readAt && !n.read).length;
  const tab = home.tab === 'bots' ? 'feed' : home.tab;
  if (home.host) {
    return (
      <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, backgroundColor: C.surface }}>
        <HostScreen key={home.host} hostId={home.host} />
      </View>
    );
  }
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, backgroundColor: C.surface }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 48, paddingHorizontal: 6, gap: 2, borderBottomWidth: 1, borderBottomColor: C.border }}>
        <IconButton onPress={openDrawer} accessibilityLabel={t('메뉴')} size={38}><PanelLeft size={19} color={C.text2} strokeWidth={SW} /></IconButton>
        <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.h2, fontWeight: '600', marginLeft: 2 }}>{tab === 'feed' ? t('홈') : t(TABS.find((x) => x.id === tab)!.label)}</Text>
        <IconButton onPress={openJump} accessibilityLabel={t('검색')} size={38}><Search size={19} color={C.text2} strokeWidth={SW} /></IconButton>
        <View>
          <IconButton onPress={openNotifPanel} accessibilityLabel={t('알림')} size={38}><Bell size={19} color={C.text2} strokeWidth={SW} /></IconButton>
          {unread ? <View pointerEvents="none" style={{ position: 'absolute', top: 2, right: 0, minWidth: 16, height: 16, paddingHorizontal: 4, borderRadius: v2.radius.xs, backgroundColor: C.elevated2, alignItems: 'center', justifyContent: 'center' }}>
            <Text style={{ color: C.text, fontSize: 11, fontWeight: '600' }}>{unread > 9 ? '9+' : unread}</Text>
          </View> : null}
        </View>
      </View>
      <View style={{ flex: 1, backgroundColor: C.base, paddingBottom: HOME_TAB_BAR_HEIGHT + insets.bottom }}>
        {tab === 'feed' ? <FeedTab /> : tab === 'agents' ? <AgentsTab /> : tab === 'usage' ? <UsageTab /> : <AutomationsTab />}
      </View>
      {tab === 'feed' ? <Fab label={t('워크스페이스 추가')} onPress={S.openNewWs} /> : tab === 'agents' ? <Fab label={t('새 작업')} onPress={() => openNewTask()} /> : null}
    </View>
  );
}

/** 떠 있는 추가 버튼(참고 앱 MobileHomeFab 56px) — 연결된 PC 가 하나도 켜져 있지 않으면 흐리게 두고 이유를 말한다. */
function Fab({ label, onPress }: { label: string; onPress: () => void }) {
  const C = v2.colors;
  const S = useWorkspaceShell();
  const insets = useSafeAreaInsets();
  const ok = S.pcDevices().some((d: any) => d.online !== false);
  return (
    <View pointerEvents="box-none" style={{ position: 'absolute', right: 18, bottom: HOME_TAB_BAR_HEIGHT + insets.bottom + 16 }}>
      <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled: !ok }} onPress={() => { haptic.select(); if (ok) onPress(); else showTasksToast(t('PC 를 켜면 새로 시작할 수 있어요')); }}
        style={{ width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center', backgroundColor: C.text, opacity: ok ? 1 : 0.4, elevation: 4, shadowColor: '#000', shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 3 } }}>
        <Plus size={26} color={C.base} strokeWidth={2.2} />
      </Pressable>
    </View>
  );
}

// ── 공용 조각 ─────────────────────────────────────────────────────────────────
function Head({ label, right, onRight }: { label: string; right?: string; onRight?: () => void }) {
  const C = v2.colors;
  return (
    <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 }}>
      <Text style={{ flex: 1, color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>{label}</Text>
      {right ? <Text onPress={onRight} suppressHighlighting style={{ color: onRight ? C.text2 : C.textDim, fontSize: v2.font.size.caption }}>{right}</Text> : null}
    </View>
  );
}
function Row({ icon, title, sub, right, onPress, onLongPress, dim }: { icon: React.ReactNode; title: string; sub?: string; right?: React.ReactNode; onPress: () => void; onLongPress?: () => void; dim?: boolean }) {
  const C = v2.colors;
  return (
    <PressableRow onPress={onPress} onLongPress={onLongPress} delayLongPress={400} minHeight={56} radius={0} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8, opacity: dim ? 0.5 : 1 }}>
      <View style={{ width: 34, alignItems: 'center' }}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '500' }}>{title}</Text>
        {sub ? <Text numberOfLines={1} style={{ color: C.text3, fontSize: v2.font.size.caption, marginTop: 1 }}>{sub}</Text> : null}
      </View>
      {right ?? <ChevronRight size={16} color={C.textDim} strokeWidth={SW} />}
    </PressableRow>
  );
}
function Empty({ icon: Icon, title, body }: { icon: LucideIcon; title: string; body: string }) {
  const C = v2.colors;
  return (
    <View style={{ alignItems: 'center', paddingHorizontal: 32, paddingTop: 72, gap: 6 }}>
      <Icon size={28} color={C.textDim} strokeWidth={1.6} />
      <Text style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '600', marginTop: 4 }}>{title}</Text>
      <Text style={{ color: C.text3, fontSize: v2.font.size.small, textAlign: 'center', lineHeight: 19 }}>{body}</Text>
    </View>
  );
}
function Scroll({ children, onRefresh }: { children: React.ReactNode; onRefresh: () => Promise<unknown> }) {
  const C = v2.colors;
  const [busy, setBusy] = useState(false);
  return (
    <ScrollView keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: 96, flexGrow: 1 }}
      refreshControl={<RefreshControl refreshing={busy} tintColor={C.text3} colors={[C.text3]} onRefresh={() => { setBusy(true); onRefresh().catch(() => {}).finally(() => setBusy(false)); }} />}>
      {children}
    </ScrollView>
  );
}
const GROUP_LABEL: Record<string, string> = { needs_input: '입력 대기', working: '작업 중', review_ready: '리뷰 준비', idle: '대기 중', done: '완료' };
const rowTitle = (r: TaskRow) => (r.task as any)?.title || (r.task as any)?.prompt || r.workspace?.name || r.cwd?.split('/').pop() || t('에이전트');

function useOpenRow() {
  const S = useWorkspaceShell();
  return useCallback((r: TaskRow) => {
    haptic.select();
    if (r.task) { openTasksDashboard({ taskId: r.task.id, runId: r.run?.id, host: r.host }); return; }
    if (r.workspace && r.win != null) { void openTaskTerminal(() => S, r.workspace.id, r.win, false); return; }
    if (r.workspace) { S.setActive(r.workspace.id); closeHome(); return; }
    openTasksDashboard({ cwd: r.cwd, win: r.win, host: r.host });
  }, [S]);
}
function AgentRow({ r, onPress, host = true }: { r: TaskRow; onPress: () => void; host?: boolean }) {
  const C = v2.colors;
  const glyph = r.group === 'needs_input' ? 'waiting' : r.group === 'working' ? 'working' : r.group === 'review_ready' || r.group === 'done' ? 'done' : 'idle';
  return (
    <Row onPress={onPress} title={rowTitle(r)} sub={[r.agent, r.workspace?.name, host ? r.hostName : ''].filter(Boolean).join(' · ')}
      icon={<View style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: C.elevated2, alignItems: 'center', justifyContent: 'center' }}>{r.agent ? <AgentLogo brand={r.agent} size={17} color={C.text2} /> : <SquareTerminal size={17} color={C.text2} strokeWidth={SW} />}</View>}
      right={<AgentGlyph glyph={glyph} size={15} />} />
  );
}

// ── 피드 ─────────────────────────────────────────────────────────────────────
function FeedTab() {
  const C = v2.colors;
  const S = useWorkspaceShell();
  const ch = useChannels();
  const model = useModel();
  const openRow = useOpenRow();
  const ids = ch.channels.map((c) => c.id).join(',');
  useEffect(() => { void refreshAllTasks(); }, []);
  useEffect(() => { ids.split(',').filter(Boolean).slice(0, 20).forEach((id) => { void loadItems(Number(id)); }); }, [ids]);
  const asks = ch.channels.filter((c) => needsYouCount(c.id) > 0);
  const needs = model.groups.needs_input;
  const working = model.groups.working;
  const bots = ch.channels.filter((c) => !asks.includes(c) && (c.unreadCount || (ch.activity[c.id]?.state ?? c.agentState) === 'working'));
  const devices = S.pcDevices();
  const [pc, setPc] = useState<any | null>(null);
  const [, bump] = useState(0);
  useEffect(() => { void loadVisits().then(() => bump((n) => n + 1)); }, []);
  const many = devices.length > 1;
  const recent = S.sortedWorkspaces().filter((w) => S.isLocal(w) && !isVmPath(w.localPath) && visitedAt(w.id))
    .sort((x, y) => visitedAt(y.id) - visitedAt(x.id)).slice(0, 4);
  const needRows = [...asks.map((c) => ({ c })), ...needs.map((r) => ({ r }))] as { c?: typeof asks[number]; r?: TaskRow }[];
  return (
    <Scroll onRefresh={() => Promise.all([S.loadWorkspaces(), refreshAllTasks()])}>
      <ComputerBanner devices={devices as any[]} />
      {needRows.length ? (
        <>
          <Head label={`${t('확인이 필요해요')} ${needRows.length}`} right={needRows.length > 3 ? t('모두 보기') : undefined} onRight={() => selectHomeTab('agents')} />
          {needRows.slice(0, 3).map(({ c, r }) => (c
            ? <Row key={c.id} title={c.name} sub={activityLine(c, ch.activity[c.id], needsYouCount(c.id))} icon={<BotAvatar avatar={c.avatar} size={34} badge="needs" ring={C.base} />} onPress={() => openChannels(c.id)} />
            : <AgentRow key={r!.k} r={r!} host={many} onPress={() => openRow(r!)} />))}
        </>
      ) : devices.length ? (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 18 }}>
          <CircleCheck size={16} color={C.text3} strokeWidth={SW} />
          <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('지금 확인할 일이 없어요')}</Text>
        </View>
      ) : null}
      {working.length || bots.length ? (
        <>
          <Head label={t('진행 중')} />
          {working.map((r) => <AgentRow key={r.k} r={r} host={many} onPress={() => openRow(r)} />)}
          {bots.map((c) => <Row key={c.id} title={c.name} sub={activityLine(c, ch.activity[c.id], 0)} icon={<BotAvatar avatar={c.avatar} size={34} badge={badgeOf(c, ch.activity[c.id], 0)} ring={C.base} />} onPress={() => openChannels(c.id)} />)}
        </>
      ) : null}
      {recent.length ? (
        <>
          <Head label={t('최근 워크스페이스')} />
          {recent.map((w) => (
            <Row key={w.id} title={S.wsDisplayName(w)} dim={w.hostOnline === false}
              sub={[w.git?.branch, many ? devices.find((d: any) => String(d.id) === String(w.hostDeviceId))?.name : ''].filter(Boolean).join(' · ') || (w.localPath ? `~/${w.localPath}` : undefined)}
              icon={<Folder size={19} color={S.wsColor(w.id) || C.text2} strokeWidth={SW} />}
              onPress={() => { haptic.select(); S.setActive(w.id); closeHome(); }} />
          ))}
        </>
      ) : null}
      {devices.length ? <Head label={t('내 PC')} /> : null}
      {devices.map((d: any) => {
        const on = d.online !== false;
        const list = S.workspacesForDevice(d.id).filter((w) => !isVmPath(w.localPath));
        const mine = model.rows.filter((r) => Number(r.host) === Number(d.id));
        const nNeed = mine.filter((r) => r.group === 'needs_input').length;
        const nWork = mine.filter((r) => r.group === 'working').length;
        return (
          <Row key={String(d.id)} title={String(d.name || t('PC'))} dim={!on}
            sub={[on ? t('켜짐') : t('꺼짐'), t('워크스페이스 {n}', { n: list.length }), nWork ? t('작업 중 {n}', { n: nWork }) : ''].filter(Boolean).join(' · ')}
            icon={<View style={{ width: 34, height: 34, borderRadius: 9, backgroundColor: C.elevated2, alignItems: 'center', justifyContent: 'center' }}>
              <Monitor size={17} color={C.text2} strokeWidth={SW} />
              <View style={{ position: 'absolute', right: -2, bottom: -2, width: 11, height: 11, borderRadius: 6, borderWidth: 2, borderColor: C.base, backgroundColor: on ? C.success : C.textDim }} />
            </View>}
            right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              {nNeed ? <View style={{ minWidth: 20, height: 20, paddingHorizontal: 6, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: C.warn }}><Text style={{ color: '#1a1a1a', fontSize: 11, fontWeight: '700' }}>{nNeed > 99 ? '99+' : nNeed}</Text></View> : null}
              <ChevronRight size={16} color={C.textDim} strokeWidth={SW} />
            </View>}
            onPress={() => { haptic.select(); openHostScreen(String(d.id)); }} onLongPress={() => { haptic.keyPress(); setPc(d); }} />
        );
      })}
      {devices.length ? (
        <>
          <Head label="Tasks" />
          <Row title={t('이슈와 할 일 보기')} sub={many ? t('고른 PC: {name}', { name: String(devices.find((d: any) => String(d.id) === String(S.resolvedDeviceId()))?.name || '') }) : undefined}
            icon={<ListChecks size={19} color={C.text2} strokeWidth={SW} />} onPress={() => { haptic.select(); openIssues(); }} />
        </>
      ) : <PairGuide />}
      <Sheet visible={!!pc} onClose={() => setPc(null)} title={pc ? String(pc.name || t('PC')) : ''}>
        <SheetRow icon={<Folder size={19} color={C.text2} strokeWidth={SW} />} label={t('워크스페이스 보기')} onPress={() => { const d = pc; setPc(null); openHostScreen(String(d.id)); }} />
        <SheetRow icon={<ListChecks size={19} color={C.text2} strokeWidth={SW} />} label="Tasks" disabled={pc?.online === false} onPress={() => { const d = pc; setPc(null); noteModalClosing(); if (String(S.resolvedDeviceId()) !== String(d.id)) S.setActiveDevice(d.id); openIssues(); }} />
        <SheetRow icon={<Monitor size={19} color={C.text2} strokeWidth={SW} />} label={t('PC 설정')} disabled={!Number(pc?.id)} onPress={() => { const d = pc; setPc(null); noteModalClosing(); openPcSettings(Number(d.id)); }} />
      </Sheet>
    </Scroll>
  );
}
/** 연결된 PC 가 없을 때 — 세 단계 안내(참고 앱 MobileHomeEmptyState). */
function PairGuide() {
  const C = v2.colors;
  const steps: [string, string][] = [
    [t('PC 에 CodingPT 설치'), t('codingpt.ghmate.com 에서 내려받아 설치하세요.')],
    [t('같은 계정으로 로그인'), t('지금 폰에서 쓰는 계정으로 로그인하세요.')],
    [t('연결 완료'), t('PC 가 여기에 자동으로 나타나요.')],
  ];
  return (
    <View style={{ paddingHorizontal: 28, paddingTop: 56, gap: 18 }}>
      <View style={{ alignItems: 'center', gap: 8 }}>
        <Monitor size={40} color={C.text2} strokeWidth={1.5} />
        <Text style={{ color: C.text, fontSize: v2.font.size.h2, fontWeight: '600' }}>{t('PC 를 연결하세요')}</Text>
        <Text style={{ color: C.text3, fontSize: v2.font.size.small, textAlign: 'center', lineHeight: 19 }}>{t('연결하면 폰에서 에이전트를 확인하고 터미널을 바로 이어 쓸 수 있어요.')}</Text>
      </View>
      {steps.map(([a, b], i) => (
        <View key={a} style={{ flexDirection: 'row', gap: 12 }}>
          <View style={{ width: 24, height: 24, borderRadius: 12, alignItems: 'center', justifyContent: 'center', backgroundColor: C.elevated2 }}><Text style={{ color: C.text, fontSize: 12, fontWeight: '700' }}>{i + 1}</Text></View>
          <View style={{ flex: 1 }}>
            <Text style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '500' }}>{a}</Text>
            <Text style={{ color: C.text3, fontSize: v2.font.size.small, marginTop: 1 }}>{b}</Text>
          </View>
        </View>
      ))}
    </View>
  );
}

// ── 에이전트 ─────────────────────────────────────────────────────────────────
function AgentsTab() {
  const C = v2.colors;
  const S = useWorkspaceShell();
  const model = useModel();
  const openRow = useOpenRow();
  const [q, setQ] = useState('');
  const [pc, setPc] = useState<string | null>(null);
  useEffect(() => { void refreshAllTasks(); const x = setInterval(() => { void refreshAllTasks(); }, 60000); return () => clearInterval(x); }, []);
  const devices = S.pcDevices();
  const needle = q.trim().toLowerCase();
  const keep = (r: TaskRow) => (!pc || String(r.host) === pc)
    && (!needle || `${rowTitle(r)} ${r.agent || ''} ${r.workspace?.name || ''} ${r.cwd || ''} ${r.hostName || ''}`.toLowerCase().includes(needle));
  const groups = (['needs_input', 'working', 'review_ready', 'idle', 'done'] as const).map((g) => ({ g, rows: model.groups[g].filter(keep) })).filter((x) => x.rows.length);
  return (
    <View style={{ flex: 1 }}>
      <View style={{ paddingHorizontal: 16, paddingTop: 10, gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, height: 38, paddingHorizontal: 12, borderRadius: 19, backgroundColor: C.elevated2 }}>
          <Search size={15} color={C.textDim} strokeWidth={SW} />
          <TextInput value={q} onChangeText={setQ} placeholder={t('에이전트 검색')} accessibilityLabel={t('에이전트 검색')} placeholderTextColor={C.textDim} keyboardAppearance={currentScheme()} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
            style={{ flex: 1, minWidth: 0, padding: 0, color: C.text, fontSize: v2.font.size.body }} />
          {q ? <Pressable hitSlop={10} accessibilityRole="button" accessibilityLabel={t('지우기')} onPress={() => setQ('')}><X size={15} color={C.text3} strokeWidth={SW} /></Pressable> : null}
        </View>
        {devices.length > 1 ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {[{ id: null as string | null, name: t('전체') }, ...devices.map((d: any) => ({ id: String(d.id) as string | null, name: String(d.name || t('PC')) }))].map((d) => (
              <Pressable key={d.id || 'all'} accessibilityRole="button" accessibilityState={{ selected: pc === d.id }} onPress={() => { haptic.select(); setPc(d.id); }}
                style={{ height: 30, justifyContent: 'center', paddingHorizontal: 12, borderRadius: 15, borderWidth: 1, borderColor: pc === d.id ? C.borderStrong : C.border, backgroundColor: pc === d.id ? C.elevated2 : 'transparent' }}>
                <Text numberOfLines={1} style={{ maxWidth: 160, color: pc === d.id ? C.text : C.text3, fontSize: v2.font.size.caption }}>{d.name}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}
      </View>
      <Scroll onRefresh={() => refreshAllTasks()}>
        {groups.map(({ g, rows }) => (
          <View key={g}>
            <Head label={t(GROUP_LABEL[g])} right={String(rows.length)} />
            {rows.map((r) => <AgentRow key={r.k} r={r} host={devices.length > 1} onPress={() => openRow(r)} />)}
          </View>
        ))}
        {!groups.length ? (needle || pc
          ? <Empty icon={Search} title={t('맞는 에이전트가 없어요')} body={t('다른 이름으로 찾거나 PC 를 전체로 바꿔 보세요.')} />
          : <Empty icon={SquareTerminal} title={t('돌고 있는 에이전트가 없어요')} body={t('워크스페이스에서 에이전트를 켜거나 오른쪽 아래 + 로 작업을 맡기세요.')} />) : null}
      </Scroll>
    </View>
  );
}

// ── 사용량 ───────────────────────────────────────────────────────────────────
function UsageTab() {
  const C = v2.colors;
  const S = useWorkspaceShell();
  const devices = S.pcDevices();
  const key = devices.map((d: any) => `${d.id}:${d.online === false ? 0 : 1}`).join(',');
  const [data, setData] = useState<Record<string, { agents?: UsageAgent[]; err?: boolean }>>({});
  const load = useCallback(() => Promise.all(devices.map(async (d: any) => {
    if (d.online === false) { setData((p) => ({ ...p, [d.id]: {} })); return; }
    try { const r = await convService.usage(Number(d.id)); setData((p) => ({ ...p, [d.id]: { agents: r.agents || [] } })); }
    catch (_) { setData((p) => ({ ...p, [d.id]: { err: true } })); }
  })), [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void load(); const x = setInterval(() => { void load(); }, 60000); return () => clearInterval(x); }, [load]);
  return (
    <Scroll onRefresh={load}>
      {devices.map((d: any) => {
        const v = data[d.id];
        return (
          <View key={String(d.id)}>
            <Head label={String(d.name || t('PC'))} right={d.online === false ? t('꺼짐') : undefined} />
            {d.online === false ? null : !v ? <ActivityIndicator style={{ marginVertical: 18 }} color={C.text3} />
              : v.err ? <Text style={{ color: C.text3, fontSize: v2.font.size.small, paddingHorizontal: 16 }}>{t('사용량을 읽지 못했어요. PC 앱을 최신으로 업데이트해 주세요.')}</Text>
              : !v.agents!.length ? <Text style={{ color: C.text3, fontSize: v2.font.size.small, paddingHorizontal: 16, lineHeight: 19 }}>{t('아직 알려진 사용량이 없어요. 에이전트가 한 번 일하면 표시돼요.')}</Text>
              : v.agents!.map((a) => (
                <View key={a.agent} style={{ marginHorizontal: 16, marginTop: 6, padding: 14, borderRadius: v2.radius.lg, backgroundColor: C.elevated, borderWidth: 1, borderColor: C.border, gap: 10 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 9 }}>
                    <AgentLogo brand={a.agent} size={17} color={C.text} />
                    <Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.body, fontWeight: '600' }}>{a.agent === 'claude' ? 'Claude' : a.agent === 'codex' ? 'Codex' : a.agent}</Text>
                    {a.at ? <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{clockText(new Date(a.at).toISOString())}</Text> : null}
                  </View>
                  {a.limits.map((l) => {
                    const tone = l.pct >= 90 ? C.error : l.pct >= 75 ? C.warn : C.text;
                    return (
                      <View key={l.id} style={{ gap: 4 }}>
                        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
                          <Text style={{ width: 40, color: C.text2, fontSize: v2.font.size.small }}>{t(l.label)}</Text>
                          <View style={{ flex: 1, height: 6, borderRadius: 3, backgroundColor: C.elevated2, overflow: 'hidden' }}><View style={{ width: `${l.pct}%`, height: 6, borderRadius: 3, backgroundColor: tone }} /></View>
                          <Text style={{ minWidth: 40, textAlign: 'right', color: C.text, fontSize: v2.font.size.small, fontVariant: ['tabular-nums'] }}>{Math.round(l.pct)}%</Text>
                        </View>
                        {l.resetsAt ? <Text style={{ marginLeft: 50, color: C.textDim, fontSize: v2.font.size.caption }}>{t('{t}에 초기화', { t: fmtReset(l.resetsAt) })}</Text> : null}
                      </View>
                    );
                  })}
                </View>
              ))}
          </View>
        );
      })}
      {!devices.length ? <Empty icon={Gauge} title={t('연결된 PC가 없어요')} body={t('PC를 연결하면 구독 사용량이 보여요.')} /> : null}
    </Scroll>
  );
}

// ── 자동화(봇별) ──────────────────────────────────────────────────────────────
function AutomationsTab() {
  const C = v2.colors;
  const st = useChannels();
  const ids = st.channels.map((c) => c.id).join(',');
  const load = useCallback(() => Promise.all(ids.split(',').filter(Boolean).map((id) => loadAutomations(Number(id)))), [ids]);
  useEffect(() => { void load(); }, [load]);
  const toggle = async (a: api.BotAutomation, enabled: boolean) => {
    putAutomation({ ...a, enabled });
    try { const r = await api.updateAutomation(a.channelId, a.id, { enabled }); putAutomation(r.automation); } catch (e: any) { putAutomation(a); showAppAlert({ title: t('바꾸지 못했어요'), message: errText(e) }); }
  };
  const run = async (a: api.BotAutomation) => {
    haptic.select();
    try { await api.runAutomation(a.channelId, a.id); showTasksToast(t('봇에게 맡겼어요')); openChannels(a.channelId); } catch (e: any) { showAppAlert({ title: t('실행하지 못했어요'), message: errText(e) }); }
  };
  const groups = st.channels.filter((c) => (st.automations[c.id] || []).length);
  const S = useWorkspaceShell();
  const pcs = (S.devices || []).filter((d: any) => Number(d.id) > 0 && d.online !== false);
  const [pc, setPc] = useState<number | null>(null);
  const host = pcs.some((d: any) => Number(d.id) === pc) ? Number(pc) : Number((pcs.find((d: any) => String(d.id) === String(S.resolvedDeviceId())) || pcs[0])?.id || 0);
  const refresh = useCallback(() => Promise.all([load(), loadAutos(host)]), [load, host]);
  return (
    <Scroll onRefresh={refresh}>
      {pcs.length > 1 ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16, paddingTop: 14 }}>
        {pcs.map((d: any) => <PressableRow key={String(d.id)} onPress={() => setPc(Number(d.id))} minHeight={34} style={{ paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1, borderColor: C.borderControl, backgroundColor: Number(d.id) === host ? C.selected : 'transparent' }}><Text style={{ color: C.text, fontSize: 12.5 }}>{String(d.name || t('PC'))}</Text></PressableRow>)}
      </View> : null}
      {host ? <><Head label={t('예약 자동화')} /><AutoList host={host} /></> : null}
      {groups.map((c) => (
        <View key={c.id}>
          <Head label={c.name} />
          {(st.automations[c.id] || []).map((a) => (
            <Row key={a.id} dim={!a.enabled} title={a.name} onPress={() => openChannels(c.id)}
              sub={a.kind === 'schedule' ? `${t('예약')} ${a.schedule?.time || ''}${a.enabled && a.nextRunAt ? ` · ${t('다음')} ${clockText(a.nextRunAt)}` : ''}` : t('알림이 오면')}
              icon={a.kind === 'schedule' ? <CalendarClock size={19} color={C.text2} strokeWidth={SW} /> : <Zap size={19} color={C.text2} strokeWidth={SW} />}
              right={<View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                <IconButton onPress={() => run(a)} accessibilityLabel={t('지금 실행')} size={34}><RotateCw size={15} color={C.text2} strokeWidth={SW} /></IconButton>
                <Toggle value={a.enabled} onValueChange={(v: boolean) => toggle(a, v)} accessibilityLabel={t('켜기')} />
              </View>} />
          ))}
        </View>
      ))}
      {!groups.length && !host ? <Empty icon={CalendarClock} title={t('자동화가 없어요')} body={t('봇 설정의 자동화에서 알림이 올 때나 정해진 시각에 할 일을 추가하세요.')} /> : null}
    </Scroll>
  );
}
