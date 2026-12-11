// JumpHost — 어디든 이동의 항목을 모으는 셸 레벨 호스트(1회 마운트). 화면은 PaletteSheet, 판정은 palette/jump.ts.
import React, { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { TerminalWindow, Code, Globe, DeviceMobile, ChatCircle, Folder, Desktop, ListChecks } from '../../components/icons';
import { v2 } from '../../theme/v2Tokens';
import { useTheme } from '../../contexts/ThemeContext';
import { useWorkspaceShell } from '../../contexts/WorkspaceShellContext';
import { tx } from '../../text';
import { PALETTE_TEXT } from '../../text/palette';
import * as i18n from '../../i18n/index.ts';
import convService from '../../services/convService';
import agentStateStore from '../../services/agentStateStore';
import { isTaskWorkspace } from '../../services/taskService';
import * as T from '../tiling';
import AgentLogo, { AGENT_LOGO_BRANDS } from '../AgentLogo';
import AgentGlyph from '../orch/AgentGlyph';
import PaletteSheet, { type JumpRow } from '../PaletteSheet';
import { useChannels, openChannels, closeChannels, needsYouCount } from '../channels/channelStore';
import { BotAvatar } from '../channels/BotPanes';
import { activityLine } from '../channels/ChannelsHost';
import { getIssueBucket, refreshIssues, subscribeIssues } from '../issues/useIssues';
import { closeIssues, openIssue } from '../issues/issuesUi';
import { closeTasksDashboard, openNewTask, openTaskTerminal } from '../tasks/tasksUi';
import { closeHome, openHostScreen } from '../home/homeUi';
import { useJumpOpen, closeJump, jumpWorkspace } from './jumpUi';
import { tabKey, currentTabKey, visitedAt, noteCurrent, loadVisits } from './visits';

const TX = tx(PALETTE_TEXT);
const isVmPath = (p?: string | null) => /(?:^|\/)\.codingpt\/vm\/(macos|linux)\/ws\//.test(String(p || '') + '/');
// 로고 카탈로그 정본 = AgentLogo.tsx — 사본을 두면 새 브랜드(로컬 모델 회사 키 등)가 조용히 빠진다.
const LOGOS = AGENT_LOGO_BRANDS;
const convCache = new Map<string, { at: number; threads: any[] }>();
let issueVersion = 0;

export default function JumpHost() {
  const open = useJumpOpen();
  const S = useWorkspaceShell();
  // 지금 보이는 탭을 기록한다(최근 순서의 원천). 런타임이 바뀔 때만 돈다.
  const rt = S.activeWsId ? S.runtimes[S.activeWsId] || null : null;
  const key = currentTabKey(S.activeWsId, rt);
  useEffect(() => { void loadVisits(); }, []);
  useEffect(() => { noteCurrent(S.activeWsId, key); }, [S.activeWsId, key]);
  return <Inner open={open} />;
}

function Inner({ open }: { open: boolean }) {
  const C = v2.colors;
  useTheme();
  const S = useWorkspaceShell();
  const ch = useChannels();
  const [tick, setTick] = useState(0);
  const issuesV = useSyncExternalStore(subscribeIssues, () => issueVersion);
  useEffect(() => subscribeIssues(() => { issueVersion += 1; }), []);
  useEffect(() => {
    if (!open) return undefined;
    let alive = true;
    for (const d of S.pcDevices()) {
      if ((d as any).online === false || !Number(d.id)) continue;
      const h = Number(d.id);
      const b = getIssueBucket(h);
      if (!b || (!b.loading && Date.now() - b.at > 20000)) void refreshIssues(h);
      const c = convCache.get(String(h));
      if (c && Date.now() - c.at < 30000) continue;
      convService.list(h, { limit: 200 })
        .then((r: any) => convCache.set(String(h), { at: Date.now(), threads: Array.isArray(r?.threads) ? r.threads : [] }))
        .catch(() => convCache.set(String(h), { at: Date.now(), threads: c ? c.threads : [] })) // 채팅을 모르는 PC·꺼진 PC — 대화 줄만 없다
        .then(() => { if (alive) setTick((n) => n + 1); });
    }
    return () => { alive = false; };
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const enter = useCallback(() => { closeTasksDashboard(); closeIssues(); closeChannels(); closeHome(); }, []);
  const devices = S.pcDevices();
  const ws = S.activeWs();

  const items = useMemo<JumpRow[]>(() => {
    if (!open) return [];
    const out: JumpRow[] = [];
    const mine = devices.find((d: any) => d.isCurrent);
    const hostOf = (w: any) => w.hostDeviceId ?? (mine ? mine.id : null);
    const find = (cwd: string | null | undefined, host: any) => S.workspaces.find((w) => w.localPath === cwd && (host == null || w.hostDeviceId == null || String(w.hostDeviceId) === String(host)));
    const cur = currentTabKey(S.activeWsId, S.activeWsId ? S.runtimes[S.activeWsId] || null : null);
    const snaps = agentStateStore.listAgentSnaps();
    const seen = new Set<string>();
    const agentIcon = (a?: string | null, fb?: React.ReactNode) => (a && LOGOS.has(a) ? <AgentLogo brand={a} size={16} color={C.text2} /> : fb || <TerminalWindow size={16} color={C.textDim} />);
    const dotOf = (s?: string) => (s === 'working' ? <AgentGlyph glyph="working" size={13} /> : s === 'permission' || s === 'needsInput' ? <AgentGlyph glyph="waiting" size={13} /> : null);
    const ICON: Record<string, React.ReactNode> = {
      ide: <Code size={16} color={C.textDim} />, preview: <Globe size={16} color={C.textDim} />, emulator: <DeviceMobile size={16} color={C.textDim} />,
      chat: <ChatCircle size={16} color={C.textDim} />, terminal: <TerminalWindow size={16} color={C.textDim} />,
    };
    for (const w of S.workspaces) {
      const rt = S.runtimes[w.id];
      if (!rt || !rt.layout || isVmPath(w.localPath)) continue;
      const host = hostOf(w);
      const name = S.wsDisplayName(w);
      const push = (leaf: any, tab: any | null, index: number) => {
        const key = tabKey(w.id, leaf, tab);
        if (seen.has(key)) return;
        seen.add(key);
        const x = tab || leaf;
        const kind: string = ICON[x.kind] && x.kind !== 'terminal' ? x.kind : 'terminal';
        const win = tab && typeof tab.win === 'number' ? tab.win : null;
        const snap = win != null ? snaps.find((s: any) => s.cwd === w.localPath && s.win === win && (!s.host || host == null || Number(s.host) === Number(host))) : null;
        // 표시 브랜드(2026-12-11) — 로컬 모델 행은 push.brand/탭 agentBrand(채팅 탭은 convBrand)가 정본.
        const ag = snap?.brand || snap?.agent || (kind === 'chat' ? x.convBrand || x.agent || 'claude' : null);
        const label = kind === 'ide' ? String(x.openPath || '').split('/').pop() || i18n.t('파일')
          : kind === 'chat' ? String(x.title || '').trim() || i18n.t('새 채팅')
            : kind === 'emulator' ? x.metaName || i18n.t('모바일 화면')
              : kind === 'preview' ? x.metaTitle || x.url || i18n.t('프리뷰') : String(x.title || '').trim() || i18n.t('터미널');
        const attention = snap?.state === 'permission' || snap?.state === 'needsInput';
        out.push({
          key: 'tab:' + key, kind: 'tab', label, wsId: w.id, host, at: visitedAt(key), current: key === cur, attention,
          keywords: `${name} ${kind} ${ag || ''} ${attention ? TX.agentIdle : snap?.state === 'working' ? TX.agentWorking : ''}`,
          icon: ag ? agentIcon(ag, ICON[kind]) : ICON[kind], dot: snap ? dotOf(snap.state) : null, loc: name, color: S.wsColor(w.id),
          run: () => {
            enter();
            S.setActive(w.id, { allowTask: true });
            if (win != null) { S.focusTerminal(w.id, win); return; }
            if (kind === 'chat' && x.threadId) { S.openChatThread(w.id, x.threadId, x.title || undefined); return; }
            const now = S.runtimes[w.id];
            if (now?.layout && T.findLeaf(now.layout, leaf.id)) {
              S.replaceLayout(w.id, T.mapLeaf(now.layout, leaf.id, (l: any) => (l.kind === 'terminal' && index >= 0 && index < l.tabs.length ? { ...l, active: index } : l)), leaf.id);
            }
          },
        });
      };
      T.eachLeaf(rt.layout, (leaf: any) => {
        if (leaf.kind !== 'terminal') push(leaf, null, -1);
        else (leaf.tabs || []).forEach((t: any, i: number) => { if (t.win !== 'new') push(leaf, t, i); });
      });
    }
    // 이 기기에서 아직 안 열어 본 워크스페이스의 에이전트 — 배치를 몰라도 그 터미널로 간다.
    for (const s of snaps as any[]) {
      const w = find(s.cwd, s.host || null);
      if (!w || isVmPath(w.localPath) || seen.has(`${w.id}|t:${s.win}`)) continue;
      seen.add(`${w.id}|t:${s.win}`);
      out.push({ key: `tab:${w.id}|t:${s.win}`, kind: 'tab', wsId: w.id, host: hostOf(w), at: visitedAt(`${w.id}|t:${s.win}`) || s.at || 0, attention: s.state === 'permission' || s.state === 'needsInput',
        label: s.brand || s.agent || i18n.t('에이전트'), keywords: S.wsDisplayName(w), icon: agentIcon(s.brand || s.agent), dot: dotOf(s.state), loc: S.wsDisplayName(w), color: S.wsColor(w.id),
        run: () => { enter(); void openTaskTerminal(() => S, w.id, s.win, isTaskWorkspace(w)); } });
    }
    for (const w of S.sortedWorkspaces()) {
      if (!S.isLocal(w) || isVmPath(w.localPath)) continue;
      const missing = !!w.git?.missing;
      out.push({ key: 'ws:' + w.id, kind: 'ws', wsId: w.id, host: hostOf(w), at: visitedAt(w.id), current: w.id === S.activeWsId, label: S.wsDisplayName(w), keywords: `${w.localPath || ''} ${w.git?.branch || ''}`,
        icon: <Folder size={16} color={C.textDim} />, color: S.wsColor(w.id), sub: [w.git?.branch, w.localPath ? '~/' + w.localPath : ''].filter(Boolean).join(' · '),
        dim: w.hostOnline === false, disabled: missing, run: () => { enter(); S.setActive(w.id); } });
    }
    for (const [host, c] of convCache) {
      for (const th of c.threads) {
        const w = find(th.cwd, host);
        const label = String(th.title || th.preview || '').trim();
        if (!w || !label || seen.has(`${w.id}|c:${th.id}`)) continue;
        out.push({ key: `conv:${host}:${th.id}`, kind: 'conv', wsId: w.id, host, at: th.lastAt || th.createdAt || 0, label, keywords: `${S.wsDisplayName(w)} ${th.title ? String(th.preview || '').slice(0, 160) : ''}`,
          icon: agentIcon(th.brand || th.agent || 'claude', ICON.chat), loc: S.wsDisplayName(w), color: S.wsColor(w.id),
          run: () => { enter(); S.setActive(w.id, { allowTask: true }); S.openChatThread(w.id, th.id, th.title || undefined); } });
      }
    }
    for (const d of devices as any[]) {
      out.push({ key: 'host:' + d.id, kind: 'host', host: d.id, label: d.name || TX.pc, keywords: 'pc', tag: d.online === false ? TX.offline : TX.pc, dim: d.online === false, icon: <Desktop size={16} color={C.textDim} />,
        run: () => { closeTasksDashboard(); closeIssues(); closeChannels(); openHostScreen(String(d.id)); } });
      const b = getIssueBucket(Number(d.id));
      for (const x of b?.issues || []) {
        if (x.status === 'done') continue;
        const w = find(x.cwd, d.id);
        out.push({ key: `issue:${d.id}:${x.id}`, kind: 'issue', wsId: w ? w.id : null, host: d.id, at: Date.parse(String((x as any).updatedAt)) || 0, label: String(x.title || (x as any).body || '').trim().split('\n')[0] || i18n.t('제목 없음'),
          keywords: `${x.key || ''} ${w ? S.wsDisplayName(w) : ''} ${(x.labels || []).join(' ')}`, pre: x.key || '', loc: w ? S.wsDisplayName(w) : '', icon: <ListChecks size={16} color={C.textDim} />,
          run: () => { if (String(S.resolvedDeviceId()) !== String(d.id)) S.setActiveDevice(d.id); closeTasksDashboard(); closeChannels(); openIssue(x.id); } });
      }
    }
    for (const b of ch.channels) {
      const needs = needsYouCount(b.id);
      out.push({ key: 'bot:' + b.id, kind: 'bot', host: (b as any).deviceId ?? null, label: b.name, keywords: activityLine(b, ch.activity[b.id], needs), tag: TX.bot, attention: needs > 0,
        icon: <BotAvatar avatar={b.avatar} size={18} ring={C.base} />, run: () => { closeTasksDashboard(); closeIssues(); openChannels(b.id); } });
    }
    return out;
    // 열려 있는 동안 순서를 흔들지 않는다 — 다시 모으는 건 열 때·대화/이슈가 도착했을 때뿐이다.
  }, [open, tick, issuesV]); // eslint-disable-line react-hooks/exhaustive-deps

  const onCreate = useCallback((text: string, wsId: string | null) => {
    const w = (wsId && S.workspaces.find((x) => x.id === wsId)) || (ws && !isTaskWorkspace(ws) && S.isLocal(ws) ? ws : null);
    openNewTask({ ...(w ? { host: w.hostDeviceId ?? null, workspaceId: w.id } : {}), prompt: text });
  }, [S, ws]);
  const runCommand = useCallback((id: string) => {
    // 워크스페이스에 무언가를 더하는 명령은 그 화면이 보여야 뜻이 있다.
    if (/^(ws|pane)\./.test(id)) enter();
    jumpWorkspace()?.run(id);
  }, [enter]);
  const available = useCallback((id: string) => !!jumpWorkspace()?.available(id), []);

  return (
    <PaletteSheet
      visible={open} onClose={closeJump}
      wsPath={ws ? ws.localPath || '' : null} host={ws?.hostDeviceId != null ? Number(ws.hostDeviceId) : null} wsId={ws?.id || null}
      items={items}
      hosts={devices.map((d: any) => ({ id: String(d.id), label: d.name || TX.pc }))}
      workspaces={S.sortedWorkspaces().filter((w) => S.isLocal(w) && !isVmPath(w.localPath)).map((w) => ({ id: w.id, label: S.wsDisplayName(w), host: String(w.hostDeviceId ?? '') }))}
      onCreate={onCreate}
      onOpenFile={(rel) => { enter(); jumpWorkspace()?.openFile(rel); }}
      onRunCommand={runCommand} isCommandAvailable={available}
    />
  );
}
