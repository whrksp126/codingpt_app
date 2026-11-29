// HomeHost — 폰 홈: 하단 탭바 [피드][봇][에이전트][사용량][자동화] (2026-11-30, Orca mobile/src/home/tabs 구조).
//  · 워크스페이스 바로 위 형제로 1회 마운트. 작업 현황·이슈·봇 방은 그 위 형제라 자연히 덮는다.
//  · 봇 탭 = ChannelsHost 목록(같은 화면) + 이 탭바. 방에 들어가면 탭바가 빠진다.
//  · 태블릿은 도킹 사이드바가 이 역할이라 그리지 않는다. 색은 상태 신호(결정 필요=주황, 오류=빨강)만.
import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, Keyboard, Pressable, RefreshControl, ScrollView, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  Bot, CalendarClock, ChevronRight, CircleCheck, Folder, Gauge, LayoutList, Monitor, PanelLeft, Bell, Plus, SquareTerminal, Zap, RotateCw, type LucideIcon,
} from 'lucide-react-native';
import { v2 } from '../../theme/v2Tokens';
import { IconButton, PressableRow, Toggle } from '../../components/ui';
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
import { useIssuesOpen } from '../issues/issuesUi';
import AgentLogo from '../AgentLogo';
import AgentGlyph from '../orch/AgentGlyph';
import { fmtReset } from '../conv/convModel';
import { useHome, closeHome, selectHomeTab, HOME_TAB_BAR_HEIGHT, type HomeTab } from './homeUi';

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
  if (isWide || !home.open || tasksOpen || issuesOpen || (ch.open && ch.selected != null)) return null;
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
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, paddingTop: insets.top, paddingLeft: insets.left, paddingRight: insets.right, backgroundColor: C.surface }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 48, paddingHorizontal: 6, gap: 2, borderBottomWidth: 1, borderBottomColor: C.border }}>
        <IconButton onPress={openDrawer} accessibilityLabel={t('메뉴')} size={38}><PanelLeft size={19} color={C.text2} strokeWidth={SW} /></IconButton>
        <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.h2, fontWeight: '600', marginLeft: 2 }}>{tab === 'feed' ? t('홈') : t(TABS.find((x) => x.id === tab)!.label)}</Text>
        {tab === 'agents' ? <IconButton onPress={() => openNewTask()} accessibilityLabel={t('새 작업')} size={38}><Plus size={20} color={C.text2} strokeWidth={SW} /></IconButton> : null}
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
    </View>
  );
}

// ── 공용 조각 ─────────────────────────────────────────────────────────────────
function Head({ label, right }: { label: string; right?: string }) {
  const C = v2.colors;
  return (
    <View style={{ flexDirection: 'row', paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 }}>
      <Text style={{ flex: 1, color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>{label}</Text>
      {right ? <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{right}</Text> : null}
    </View>
  );
}
function Row({ icon, title, sub, right, onPress, dim }: { icon: React.ReactNode; title: string; sub?: string; right?: React.ReactNode; onPress: () => void; dim?: boolean }) {
  const C = v2.colors;
  return (
    <PressableRow onPress={onPress} minHeight={56} radius={0} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 16, paddingVertical: 8, opacity: dim ? 0.5 : 1 }}>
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
    <ScrollView contentContainerStyle={{ paddingBottom: 24, flexGrow: 1 }}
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
function AgentRow({ r, onPress }: { r: TaskRow; onPress: () => void }) {
  const C = v2.colors;
  const glyph = r.group === 'needs_input' ? 'waiting' : r.group === 'working' ? 'working' : r.group === 'review_ready' || r.group === 'done' ? 'done' : 'idle';
  return (
    <Row onPress={onPress} title={rowTitle(r)} sub={[r.agent, r.hostName].filter(Boolean).join(' · ')}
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
  return (
    <Scroll onRefresh={() => Promise.all([S.loadWorkspaces(), refreshAllTasks()])}>
      {asks.length || needs.length ? (
        <>
          <Head label={t('확인이 필요해요')} right={String(asks.length + needs.length)} />
          {asks.map((c) => <Row key={c.id} title={c.name} sub={activityLine(c, ch.activity[c.id], needsYouCount(c.id))} icon={<BotAvatar avatar={c.avatar} size={34} badge="needs" ring={C.base} />} onPress={() => openChannels(c.id)} />)}
          {needs.map((r) => <AgentRow key={r.k} r={r} onPress={() => openRow(r)} />)}
        </>
      ) : (
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 18 }}>
          <CircleCheck size={16} color={C.text3} strokeWidth={SW} />
          <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('지금 확인할 일이 없어요')}</Text>
        </View>
      )}
      {working.length || bots.length ? (
        <>
          <Head label={t('진행 중')} />
          {working.map((r) => <AgentRow key={r.k} r={r} onPress={() => openRow(r)} />)}
          {bots.map((c) => <Row key={c.id} title={c.name} sub={activityLine(c, ch.activity[c.id], 0)} icon={<BotAvatar avatar={c.avatar} size={34} badge={badgeOf(c, ch.activity[c.id], 0)} ring={C.base} />} onPress={() => openChannels(c.id)} />)}
        </>
      ) : null}
      {devices.map((d: any) => (
        <View key={String(d.id)}>
          <Head label={String(d.name || t('PC'))} right={d.online === false ? t('꺼짐') : undefined} />
          {S.workspacesForDevice(d.id).filter((w) => !isVmPath(w.localPath)).map((w) => (
            <Row key={w.id} title={S.wsDisplayName(w)} sub={w.localPath ? `~/${w.localPath}` : undefined} dim={w.hostOnline === false}
              icon={<Folder size={19} color={C.text2} strokeWidth={SW} />}
              onPress={() => { haptic.select(); S.setActive(w.id); closeHome(); }} />
          ))}
        </View>
      ))}
      {!devices.length ? <Empty icon={Monitor} title={t('연결된 PC가 없어요')} body={t('메뉴에서 PC를 연결하면 여기에 폴더가 보여요.')} /> : null}
    </Scroll>
  );
}

// ── 에이전트 ─────────────────────────────────────────────────────────────────
function AgentsTab() {
  const model = useModel();
  const openRow = useOpenRow();
  useEffect(() => { void refreshAllTasks(); const x = setInterval(() => { void refreshAllTasks(); }, 60000); return () => clearInterval(x); }, []);
  const groups = (['needs_input', 'working', 'review_ready', 'idle', 'done'] as const).filter((g) => model.groups[g].length);
  return (
    <Scroll onRefresh={() => refreshAllTasks()}>
      {groups.map((g) => (
        <View key={g}>
          <Head label={t(GROUP_LABEL[g])} right={String(model.groups[g].length)} />
          {model.groups[g].map((r) => <AgentRow key={r.k} r={r} onPress={() => openRow(r)} />)}
        </View>
      ))}
      {!groups.length ? <Empty icon={SquareTerminal} title={t('돌고 있는 에이전트가 없어요')} body={t('워크스페이스에서 에이전트를 켜거나 오른쪽 위 + 로 작업을 맡기세요.')} /> : null}
    </Scroll>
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
  return (
    <Scroll onRefresh={load}>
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
      {!groups.length ? <Empty icon={CalendarClock} title={t('자동화가 없어요')} body={t('봇 설정의 자동화에서 알림이 올 때나 정해진 시각에 할 일을 추가하세요.')} /> : null}
    </Scroll>
  );
}
