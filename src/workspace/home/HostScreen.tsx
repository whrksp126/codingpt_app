// HostScreen — 한 PC 의 워크스페이스 목록(2026-11-30, 참고 앱 mobile host-screen 구조).
//  위: [‹][이름·상태][⋯] · 가운데: 워크스페이스(상태·이름·브랜치·에이전트 줄·작업) · 아래: [보기 설정][검색][+].
//  워크스페이스를 누르면 그 워크스페이스 전체(터미널·파일·브라우저)가 열린다 — 우리 폰의 강점이라 그대로 둔다.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  ArrowDown, ArrowUp, Bell, CalendarClock, Check, ChevronDown, ChevronLeft, ChevronRight, Ellipsis, Folder, GitBranch, ListChecks, Pencil, Pin, Plus, Search, Settings, SlidersHorizontal, SquareTerminal, Trash2, X,
} from 'lucide-react-native';
import { v2, currentScheme } from '../../theme/v2Tokens';
import { useTheme } from '../../contexts/ThemeContext';
import { useWorkspaceShell } from '../../contexts/WorkspaceShellContext';
import { Button, EmptyState, IconButton, PressableRow, Sheet } from '../../components/ui';
import { showAppAlert } from '../../components/AppAlert';
import { noteModalClosing } from '../../components/modalLayer';
import { openPcSettings } from '../../components/PcSettingsSheet';
import { haptic } from '../../animations/haptics';
import * as i18n from '../../i18n/index.ts';
import workspaceService, { type WorkspaceMeta } from '../../services/workspaceService';
import lanLink from '../../services/lanLink';
import { useOrchSnapshot, refreshOrchHost } from '../orch/useOrch';
import { sessionTree, attentionCount, noteFor, shortAgo, type AgentGlyphKind, type SessionRow } from '../orch/orchModel';
import { openOrchSheet } from '../orch/orchUi';
import AgentGlyph from '../orch/AgentGlyph';
import AgentLogo, { AGENT_LOGO_BRANDS } from '../AgentLogo';
import { agentDisplayName } from '../chat/composer';
import { AGENT_NAMES } from '../manage/manageModel';
import { useTasksModel, getBucket, refreshAllTasks } from '../tasks/useTasks';
import { buildSidebarTasks, type SidebarTask } from '../tasks/sidebarTasks';
import { openGit, gitTargetOf } from '../git/gitUi';
import { openNewTask, openTaskTerminal, openTasksDashboard } from '../tasks/tasksUi';
import { openIssues } from '../issues/issuesUi';
import { visitedAt, loadVisits } from '../jump/visits';
import { TASKS_TEXT } from '../../text/tasks';
import { tx } from '../../text';
import { closeHome, closeHostScreen, selectHomeTab } from './homeUi';
import { activeFilters, viewList, type WsSort } from './wsView';
import { setWsView, useWsView } from './wsViewStore';

const t = i18n.t;
const TASKS_TX = tx(TASKS_TEXT);
const SW = 1.8;
const isVmPath = (p?: string | null) => /(?:^|\/)\.codingpt\/vm\/(macos|linux)\/ws\//.test(String(p || '') + '/');
// 로고 카탈로그 정본 = AgentLogo.tsx — 사본을 두면 새 브랜드(로컬 모델 회사 키 등)가 조용히 빠진다.
const LOGOS = AGENT_LOGO_BRANDS;
const PRESS: AgentGlyphKind[] = ['blocked', 'waiting', 'failed', 'working', 'done'];
const SORT_LABEL: Record<WsSort, string> = { manual: '직접 정렬', activity: '에이전트 활동', recent: '최근에 본 순', name: '이름' };

export default function HostScreen({ hostId }: { hostId: string }) {
  const C = v2.colors;
  useTheme();
  const S = useWorkspaceShell();
  const insets = useSafeAreaInsets();
  const view = useWsView();
  const dev: any = S.pcDevices().find((d) => String(d.id) === hostId);
  const host = Number(hostId) || 0;
  const online = !!dev && dev.online !== false;
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [menu, setMenu] = useState<null | 'more' | 'view'>(null);
  const [wsMenu, setWsMenu] = useState<WorkspaceMeta | null>(null);
  const [rename, setRename] = useState<{ id: string; text: string } | null>(null);
  const [folded, setFolded] = useState<Set<string>>(() => new Set());
  const [now, setNow] = useState(() => Date.now());
  const [, bump] = useState(0);
  useEffect(() => lanLink.subscribe(() => bump((n) => n + 1)), []);
  useEffect(() => { const x = setInterval(() => setNow(Date.now()), 30000); return () => clearInterval(x); }, []);
  useEffect(() => { void loadVisits().then(() => bump((n) => n + 1)); if (host) void refreshOrchHost(host); void refreshAllTasks(); }, [host]);

  const orch = useOrchSnapshot(host || null);
  const slice = useMemo(() => ({ devices: S.devices, approvals: S.approvals, notifications: S.notifications, workspaces: S.workspaces }), [S.devices, S.approvals, S.notifications, S.workspaces]);
  const model = useTasksModel(slice);
  const all = S.workspacesForDevice(hostId).filter((w) => !isVmPath(w.localPath));
  const wsKey = all.map((w) => `${w.id}\u0001${w.localPath || ''}`).join('\u0002');
  const groups = useMemo(() => buildSidebarTasks({
    host, workspaces: all.map((w) => ({ id: w.id, localPath: w.localPath || '' })), tasks: host ? getBucket(host)?.items || [] : [],
    rows: model.rows.map((r) => ({ k: r.k, kind: r.kind, group: r.group, reason: r.reason, run: r.run ? { id: r.run.id } : null, task: r.task ? { id: r.task.id } : null, sortAt: r.activityAt })),
  }).groups, [model, host, wsKey]); // eslint-disable-line react-hooks/exhaustive-deps

  const items = all.map((w) => {
    const g = groups[w.id];
    const tree = orch ? sessionTree(orch as any, w.localPath || '') : [];
    const att = orch ? attentionCount(orch as any, w.localPath || '') : 0;
    const glyphs = [...tree, ...tree.flatMap((r) => r.children as any[])].map((r: any) => r.glyph as AgentGlyphKind);
    const rt = S.runtimes[w.id];
    return {
      id: w.id, w, g, tree, name: S.wsDisplayName(w), pinned: S.wsPinned(w.id), at: visitedAt(w.id), unread: S.unreadForWs(w.id) > 0, attention: att > 0 || !!g?.needsInput,
      online: w.hostOnline !== false, live: tree.length > 0 || !!g?.openCount || !!(rt as any)?.ports?.length, active: w.id === S.activeWsId, glyph: PRESS.find((k) => glyphs.includes(k)) || (g?.needsInput ? 'waiting' as AgentGlyphKind : null),
    };
  });
  const needle = q.trim().toLowerCase();
  const found = needle ? items.filter((x) => `${x.name} ${x.w.localPath || ''} ${x.w.git?.branch || ''} ${x.tree.map((r) => r.lead).join(' ')} ${(x.g?.tasks || []).map((k) => k.title).join(' ')}`.toLowerCase().includes(needle)) : items;
  const shown = viewList(found, needle ? { ...view, hideIdle: false, hideOffline: false, unreadOnly: false } : view);
  const nFilter = activeFilters(view);
  const needs = items.filter((x) => x.attention).length;

  const openWs = useCallback((w: WorkspaceMeta) => {
    haptic.select();
    if (w.git?.missing) { confirmDelete(w, true); return; }
    closeHome();
    requestAnimationFrame(() => { S.setActive(w.id); setTimeout(() => S.activateNotifTerminal(w.id), 350); });
  }, [S]); // eslint-disable-line react-hooks/exhaustive-deps
  const openSession = (w: WorkspaceMeta, r: SessionRow) => {
    haptic.select();
    if (r.chat && r.threadId) { closeHome(); S.setActive(w.id); S.openChatThread(w.id, r.threadId, r.lead || undefined); return; }
    if (r.tid != null) { void openTaskTerminal(() => S, w.id, r.tid, false); return; }
    if (r.runIds.length) openOrchSheet({ host, runId: r.runIds[0] });
  };
  const doDelete = (w: WorkspaceMeta) => { workspaceService.deleteWorkspace(w.id).then(() => S.loadWorkspaces()).catch((e: any) => showAppAlert({ title: t('삭제 실패'), message: String(e?.message || e) })); };
  function confirmDelete(w: WorkspaceMeta, missing?: boolean) {
    showAppAlert({
      title: missing ? t('폴더를 찾을 수 없습니다') : t('워크스페이스 삭제'),
      message: missing ? `${w.localPath ? `~/${w.localPath}\n` : ''}${t('폴더가 이동되었거나 삭제된 것 같습니다. 목록에서 삭제해도 폴더/파일에는 영향이 없습니다.')}` : t('‘{name}’을(를) 목록에서 삭제할까요? PC의 폴더와 파일은 그대로 유지됩니다.', { name: S.wsDisplayName(w) }),
      buttons: [{ text: missing ? t('목록에서 삭제') : t('삭제'), style: 'destructive', onPress: () => doDelete(w) }, { text: t('취소'), style: 'cancel' }],
    });
  }
  const closeMenuThen = (fn: () => void) => { setMenu(null); setWsMenu(null); noteModalClosing(); fn(); };
  const onAddWs = () => { haptic.select(); if (String(S.resolvedDeviceId()) !== hostId) S.setActiveDevice(dev.id); S.openNewWs(); };
  const onTasks = () => { if (String(S.resolvedDeviceId()) !== hostId) S.setActiveDevice(dev.id); openIssues(); };
  const refresh = () => { setBusy(true); Promise.all([S.loadWorkspaces(), refreshAllTasks(), host ? refreshOrchHost(host) : null]).catch(() => {}).finally(() => setBusy(false)); };
  const toggle = (id: string) => { haptic.select(); setFolded((p) => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; }); };

  const direct = all.some((w) => lanLink.badgeFor(w.hostDeviceId ?? null) !== null);
  const status = !dev ? t('연결이 끊긴 PC') : !online ? t('꺼짐') : direct ? t('켜짐 · 직결') : t('켜짐');

  return (
    <View style={{ flex: 1, backgroundColor: C.base }}>
      {/* 머리 */}
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 52, paddingHorizontal: 6, gap: 2, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.border }}>
        <IconButton onPress={closeHostScreen} accessibilityLabel={t('홈으로')} size={38}><ChevronLeft size={22} color={C.text2} strokeWidth={SW} /></IconButton>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '600' }}>{dev?.name || t('PC')}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: online ? C.success : C.textDim }} />
            <Text numberOfLines={1} style={{ color: C.text3, fontSize: v2.font.size.caption }}>{[status, t('워크스페이스 {n}', { n: all.length }), needs ? t('확인 필요 {n}', { n: needs }) : ''].filter(Boolean).join(' · ')}</Text>
          </View>
        </View>
        {!online ? <Button variant="ghost" size="sm" label={t('다시 확인')} onPress={refresh} /> : null}
        <IconButton onPress={() => setMenu('more')} accessibilityLabel={t('더 보기')} size={38}><Ellipsis size={20} color={C.text2} strokeWidth={SW} /></IconButton>
      </View>

      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView style={{ flex: 1 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: 16, flexGrow: 1 }}
          refreshControl={<RefreshControl refreshing={busy} onRefresh={refresh} tintColor={C.text3} colors={[C.text3]} />}>
          {!online && all.length ? (
            <View style={{ marginHorizontal: 16, marginTop: 12, padding: 12, borderRadius: v2.radius.md, backgroundColor: C.elevated }}>
              <Text style={{ color: C.text2, fontSize: v2.font.size.small, lineHeight: 19 }}>{t('이 PC 가 꺼져 있어 마지막으로 본 목록이에요. 켜면 바로 이어서 쓸 수 있어요.')}</Text>
            </View>
          ) : null}
          {shown.map((x) => (
            <WsRow key={x.id} x={x} compact={view.compact} now={now} open={!folded.has(x.id)} note={orch ? noteFor(orch as any, x.w.localPath || '')?.comment || '' : ''} color={S.wsColor(x.id)} unreadN={S.unreadForWs(x.id)}
              renaming={rename?.id === x.id ? rename.text : null} onRenameText={(v) => setRename({ id: x.id, text: v })}
              onRenameDone={(save) => { if (save && rename) S.renameWs(rename.id, rename.text); setRename(null); }}
              onPress={() => openWs(x.w)} onLongPress={() => { haptic.keyPress(); setWsMenu(x.w); }} onToggle={() => toggle(x.id)}
              onSession={(r) => openSession(x.w, r)} onTask={(k) => openTasksDashboard({ taskId: k.taskId, host })} />
          ))}
          {!shown.length ? (
            needle ? <EmptyState centered title={t('찾는 워크스페이스가 없어요')} sub={t('이름, 폴더, 브랜치, 에이전트가 하는 일로 찾아보세요')} style={{ paddingTop: 72 }} />
              : nFilter ? <EmptyState centered title={t('필터에 맞는 워크스페이스가 없어요')} action={{ label: t('필터 지우기'), onPress: () => setWsView({ hideIdle: false, hideOffline: false, unreadOnly: false }) }} style={{ paddingTop: 72 }} />
                : S.loading ? <EmptyState centered title={t('불러오는 중…')} style={{ paddingTop: 72 }} />
                  : S.wsError && !S.workspaces.length ? <EmptyState centered title={t('목록을 불러오지 못했습니다')} action={{ label: t('다시 시도'), onPress: refresh }} style={{ paddingTop: 72 }} />
                    : <EmptyState centered title={t('워크스페이스가 없어요')} sub={t('이 PC 의 폴더를 하나 골라 시작하세요.')} action={online ? { label: t('워크스페이스 추가'), onPress: onAddWs } : undefined} style={{ paddingTop: 72 }} />
          ) : null}
        </ScrollView>

        {/* 바닥 — 보기 설정 · 검색 · 추가 */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 + insets.bottom, backgroundColor: C.surface, borderTopWidth: 1, borderTopColor: C.border }}>
          <View>
            <IconButton onPress={() => setMenu('view')} accessibilityLabel={nFilter ? t('보기 설정(필터 {n}개)', { n: nFilter }) : t('보기 설정')} size={40}><SlidersHorizontal size={19} color={nFilter ? C.text : C.text2} strokeWidth={SW} /></IconButton>
            {nFilter ? <View pointerEvents="none" style={{ position: 'absolute', top: 2, right: 0, minWidth: 16, height: 16, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: C.text }}><Text style={{ color: C.base, fontSize: 10, fontWeight: '700' }}>{nFilter}</Text></View> : null}
          </View>
          <View style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 40, paddingHorizontal: 12, borderRadius: 20, backgroundColor: C.elevated2 }}>
            <Search size={16} color={C.textDim} strokeWidth={SW} />
            <TextInput value={q} onChangeText={setQ} placeholder={t('워크스페이스 검색')} placeholderTextColor={C.textDim} keyboardAppearance={currentScheme()} autoCapitalize="none" autoCorrect={false} returnKeyType="search"
              accessibilityLabel={t('워크스페이스 검색')} style={{ flex: 1, minWidth: 0, padding: 0, color: C.text, fontSize: v2.font.size.body }} />
            {q ? <Pressable hitSlop={10} accessibilityRole="button" accessibilityLabel={t('지우기')} onPress={() => setQ('')}><X size={15} color={C.text3} strokeWidth={SW} /></Pressable> : null}
          </View>
          <IconButton disabled={!online} onPress={onAddWs} accessibilityLabel={t('워크스페이스 추가')} size={40} style={{ backgroundColor: C.text, opacity: online ? 1 : 0.34, borderRadius: 20 }}><Plus size={20} color={C.base} strokeWidth={2.2} /></IconButton>
        </View>
      </KeyboardAvoidingView>

      {/* ⋯ */}
      <Sheet visible={menu === 'more'} onClose={() => setMenu(null)} title={dev?.name || t('PC')}>
        <SheetRow icon={<ListChecks size={19} color={C.text2} strokeWidth={SW} />} label={t('Tasks')} disabled={!online} onPress={() => closeMenuThen(onTasks)} />
        <SheetRow icon={<SquareTerminal size={19} color={C.text2} strokeWidth={SW} />} label={t('새 작업')} disabled={!online} onPress={() => closeMenuThen(() => openNewTask({ host }))} />
        <SheetRow icon={<CalendarClock size={19} color={C.text2} strokeWidth={SW} />} label={t('자동화')} onPress={() => closeMenuThen(() => selectHomeTab('automations'))} />
        <SheetRow icon={<Settings size={19} color={C.text2} strokeWidth={SW} />} label={t('PC 설정')} disabled={!host} onPress={() => closeMenuThen(() => openPcSettings(host))} />
      </Sheet>
      {/* 보기 설정 */}
      <Sheet visible={menu === 'view'} onClose={() => setMenu(null)} title={t('보기 설정')}>
        <SheetLabel>{t('정렬')}</SheetLabel>
        {(Object.keys(SORT_LABEL) as WsSort[]).map((k) => <CheckRow key={k} on={view.sort === k} label={t(SORT_LABEL[k])} onPress={() => setWsView({ sort: k })} />)}
        <SheetLabel>{t('필터')}</SheetLabel>
        <CheckRow on={view.unreadOnly} label={t('알림 있는 것만')} onPress={() => setWsView({ unreadOnly: !view.unreadOnly })} />
        <CheckRow on={view.hideIdle} label={t('쉬는 것 숨기기')} onPress={() => setWsView({ hideIdle: !view.hideIdle })} />
        <SheetLabel>{t('카드')}</SheetLabel>
        <CheckRow on={!view.compact} label={t('자세히')} onPress={() => setWsView({ compact: false })} />
        <CheckRow on={view.compact} label={t('간단히')} onPress={() => setWsView({ compact: true })} />
      </Sheet>
      {/* 길게 눌러 메뉴 */}
      <Sheet visible={!!wsMenu} onClose={() => setWsMenu(null)} title={wsMenu ? S.wsDisplayName(wsMenu) : ''}>
        {wsMenu ? (
          <>
            <SheetRow icon={<SquareTerminal size={19} color={C.text2} strokeWidth={SW} />} label={t('새 작업')} disabled={!online} onPress={() => { const w = wsMenu; closeMenuThen(() => openNewTask({ host, workspaceId: w.id })); }} />
            <SheetRow icon={<GitBranch size={19} color={C.text2} strokeWidth={SW} />} label={t('Git 변경 보기')} disabled={!online || !gitTargetOf(wsMenu)} onPress={() => { const g = gitTargetOf(wsMenu, S.wsDisplayName(wsMenu)); closeMenuThen(() => { if (g) openGit(g); }); }} />
            <SheetRow icon={<Pencil size={19} color={C.text2} strokeWidth={SW} />} label={t('이름 변경')} onPress={() => { const w = wsMenu; closeMenuThen(() => setRename({ id: w.id, text: S.wsDisplayName(w) })); }} />
            <SheetRow icon={<Pin size={19} color={C.text2} strokeWidth={SW} />} label={S.wsPinned(wsMenu.id) ? t('고정 해제') : t('고정')} onPress={() => { S.togglePinWs(wsMenu.id); setWsMenu(null); }} />
            {wsMenu.localPath && S.unreadForWs(wsMenu.id) ? <SheetRow icon={<Bell size={19} color={C.text2} strokeWidth={SW} />} label={t('알림 모두 읽음')} onPress={() => { S.markScopeRead(wsMenu.localPath, null); setWsMenu(null); }} /> : null}
            {view.sort === 'manual' ? (
              <>
                <SheetRow icon={<ArrowUp size={19} color={C.text2} strokeWidth={SW} />} label={t('위로 이동')} onPress={() => { S.moveWs(wsMenu.id, 'up'); setWsMenu(null); }} />
                <SheetRow icon={<ArrowDown size={19} color={C.text2} strokeWidth={SW} />} label={t('아래로 이동')} onPress={() => { S.moveWs(wsMenu.id, 'down'); setWsMenu(null); }} />
              </>
            ) : null}
            <SheetRow icon={<Trash2 size={19} color={C.error} strokeWidth={SW} />} label={t('워크스페이스 삭제')} danger onPress={() => { const w = wsMenu; closeMenuThen(() => confirmDelete(w)); }} />
          </>
        ) : null}
      </Sheet>
    </View>
  );
}

// ── 조각 ─────────────────────────────────────────────────────────────────────
function SheetLabel({ children }: { children: React.ReactNode }) {
  const C = v2.colors;
  return <Text style={{ color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600', paddingTop: 12, paddingBottom: 2 }}>{children}</Text>;
}
export function SheetRow({ icon, label, onPress, disabled, danger }: { icon: React.ReactNode; label: string; onPress: () => void; disabled?: boolean; danger?: boolean }) {
  const C = v2.colors;
  return (
    <PressableRow onPress={onPress} disabled={disabled} minHeight={48} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, opacity: disabled ? 0.34 : 1 }}>
      <View style={{ width: 24, alignItems: 'center' }}>{icon}</View>
      <Text style={{ flex: 1, color: danger ? C.error : C.text, fontSize: v2.font.size.body }}>{label}</Text>
    </PressableRow>
  );
}
export function CheckRow({ on, label, onPress }: { on: boolean; label: string; onPress: () => void }) {
  const C = v2.colors;
  return (
    <PressableRow onPress={() => { haptic.select(); onPress(); }} minHeight={44} accessibilityState={{ checked: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <View style={{ width: 24, alignItems: 'center' }}>{on ? <Check size={17} color={C.text} strokeWidth={2.2} /> : null}</View>
      <Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.body }}>{label}</Text>
    </PressableRow>
  );
}

type Item = { id: string; w: WorkspaceMeta; g?: { tasks: SidebarTask[]; openCount: number } | undefined; tree: SessionRow[]; name: string; pinned: boolean; unread: boolean; active: boolean; online: boolean; glyph: AgentGlyphKind | null };
function WsRow({ x, compact, now, open, note, color, unreadN, renaming, onRenameText, onRenameDone, onPress, onLongPress, onToggle, onSession, onTask }: {
  x: Item; compact: boolean; now: number; open: boolean; note: string; color: string | null; unreadN: number; renaming: string | null; onRenameText: (v: string) => void; onRenameDone: (save: boolean) => void;
  onPress: () => void; onLongPress: () => void; onToggle: () => void; onSession: (r: SessionRow) => void; onTask: (k: SidebarTask) => void;
}) {
  const C = v2.colors;
  const tasks = x.g?.tasks || [];
  const n = x.tree.length + tasks.length;
  const meta = x.w.git?.missing ? t('폴더를 찾을 수 없음') : [x.w.git?.branch, x.w.localPath != null ? `~/${x.w.localPath}` : ''].filter(Boolean).join(' · ');
  return (
    <View style={{ borderBottomWidth: 1, borderBottomColor: C.border, opacity: x.online ? 1 : 0.5 }}>
      <PressableRow onPress={renaming == null ? onPress : undefined} onLongPress={onLongPress} delayLongPress={400} accessibilityRole="button" accessibilityLabel={x.name} radius={0} selected={x.active}
        style={{ flexDirection: 'row', paddingVertical: 12, paddingRight: 8, paddingLeft: 14, borderLeftWidth: 2, borderLeftColor: x.active ? C.text2 : 'transparent' }}>
        <View style={{ width: 22, paddingTop: 3, alignItems: 'center', gap: 5 }}>
          {x.glyph ? <AgentGlyph glyph={x.glyph} size={13} /> : <Folder size={15} color={C.textDim} strokeWidth={SW} />}
          {x.unread ? <Bell size={10} color={C.warn} strokeWidth={2.4} /> : null}
        </View>
        <View style={{ flex: 1, minWidth: 0, marginLeft: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            {x.pinned ? <Pin size={12} color={C.text3} strokeWidth={SW} /> : null}
            {color ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} /> : null}
            {renaming != null ? (
              <TextInput autoFocus selectTextOnFocus value={renaming} onChangeText={onRenameText} onSubmitEditing={() => onRenameDone(true)} onBlur={() => onRenameDone(true)} returnKeyType="done" keyboardAppearance={currentScheme()}
                style={{ flex: 1, padding: 0, paddingVertical: 2, color: C.text, fontSize: 15, fontWeight: '600', borderBottomWidth: 1, borderBottomColor: C.borderStrong }} />
            ) : <Text numberOfLines={1} style={{ flexShrink: 1, color: C.text, fontSize: 15, fontWeight: x.unread ? '700' : '600' }}>{x.name}</Text>}
            {unreadN ? <View style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: v2.radius.xs, backgroundColor: C.elevated2, alignItems: 'center', justifyContent: 'center' }}><Text style={{ color: C.text, fontSize: 11, fontWeight: '600' }}>{unreadN > 9 ? '9+' : unreadN}</Text></View> : null}
          </View>
          {meta ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 2 }}>
            {x.w.git?.branch && !x.w.git?.missing ? <GitBranch size={11} color={C.textDim} strokeWidth={SW} /> : null}
            <Text numberOfLines={1} style={{ flex: 1, color: C.textDim, fontSize: v2.font.size.caption }}>{meta}</Text>
          </View> : null}
          {note && !compact ? <Text numberOfLines={2} style={{ marginTop: 3, color: C.text3, fontSize: v2.font.size.caption }}>{note}</Text> : null}
        </View>
        {n ? (
          <Pressable hitSlop={10} onPress={onToggle} accessibilityRole="button" accessibilityLabel={t('에이전트 {n}개', { n })} accessibilityState={{ expanded: open }} style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingLeft: 8, alignSelf: 'flex-start', paddingTop: 2 }}>
            <Text style={{ color: C.text3, fontSize: v2.font.size.caption }}>{n}</Text>
            {open ? <ChevronDown size={15} color={C.text3} strokeWidth={SW} /> : <ChevronRight size={15} color={C.text3} strokeWidth={SW} />}
          </Pressable>
        ) : null}
      </PressableRow>
      {n && open ? (
        <View style={{ paddingBottom: 8 }}>
          {x.tree.map((r) => (
            <PressableRow key={r.key} onPress={() => onSession(r)} minHeight={40} radius={0} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 46, paddingRight: 14 }}>
              <AgentGlyph glyph={r.glyph as AgentGlyphKind} size={12} />
              {LOGOS.has(r.brand || r.agent || '') ? <AgentLogo brand={r.brand || r.agent || ''} size={14} color={C.text2} /> : <SquareTerminal size={14} color={C.text3} strokeWidth={SW} />}
              <Text numberOfLines={1} style={{ flex: 1, color: C.text2, fontSize: v2.font.size.small }}>
                {r.lead || (AGENT_NAMES as Record<string, string>)[r.brand || r.agent || ''] || agentDisplayName(r.brand || r.agent || '')}{r.trail && !compact ? <Text style={{ color: C.textDim }}>{` - ${r.trail}`}</Text> : null}
              </Text>
              {r.children.length ? <Text style={{ color: C.text3, fontSize: v2.font.size.caption }}>{`+${r.children.length}`}</Text> : null}
              <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{shortAgo(r.at, now)}</Text>
            </PressableRow>
          ))}
          {tasks.map((k) => (
            <PressableRow key={k.taskId} onPress={() => onTask(k)} minHeight={40} radius={0} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 46, paddingRight: 14 }}>
              <GitBranch size={14} color={C.text3} strokeWidth={SW} />
              <Text numberOfLines={1} style={{ flex: 1, color: C.text2, fontSize: v2.font.size.small }}>{k.title || TASKS_TX.title as string}</Text>
              <Text style={{ color: k.dot === 'error' ? C.error : k.dot === 'warn' ? C.warn : C.textDim, fontSize: v2.font.size.caption }}>{TASKS_TX[k.sub.key] as string}</Text>
            </PressableRow>
          ))}
        </View>
      ) : null}
    </View>
  );
}
