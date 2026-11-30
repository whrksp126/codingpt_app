// GitHost — 폰·태블릿의 Git 화면(셸에 1회 마운트). 허브(변경 | PR) 위에 diff·커밋 기록이 겹으로 올라온다. 여는 쪽은 gitUi.openGit.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Keyboard, Platform, Pressable, Text, View } from 'react-native';
import ReAnimated, { FadeIn, FadeInDown, SlideInRight, SlideOutRight } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ArrowsClockwise, CaretLeft } from '../../components/icons';
import { EmptyState, IconButton, Seg } from '../../components/ui';
import { v2 } from '../../theme/v2Tokens';
import { useTheme } from '../../contexts/ThemeContext';
import { useDrawer } from '../../contexts/DrawerContext';
import { useResponsive } from '../../hooks/useResponsive';
import { useKeyboardHeight } from '../../hooks/useKeyboardHeight';
import { useWorkspaceShell } from '../../contexts/WorkspaceShellContext';
import { subscribeHostCaps, refreshHostCaps } from '../../services/taskService';
import { jumpWorkspace } from '../jump/jumpUi';
import { closeHome } from '../home/homeUi';
import { closeTasksDashboard } from '../tasks/tasksUi';
import { closeIssues } from '../issues/issuesUi';
import { closeChannels } from '../channels/channelStore';
import { closeGit, setGitBackHandler, setGitTab, useGitUi } from './gitUi';
import { hostHasGit } from './gitApi';
import { useGit, t } from './useGit';
import { M } from './gitM';
import GitChanges, { type DiffTarget, type Nav } from './GitChanges';
import GitPr from './GitPr';
import GitDiff from './GitDiff';
import GitHistory from './GitHistory';
import { BranchSheet, MenuSheet, SendSheet, StashSheet, TextSheet, branchNameError, type MenuItem, type SendSpec } from './GitSheets';

type Layer = { kind: 'history'; path?: string } | { kind: 'diff'; target: DiffTarget };
export default function GitHost() {
  const ui = useGitUi();
  if (!ui.target) return null;
  return <Inner key={`${ui.target.host}|${ui.target.cwd}`} />;
}
function Inner() {
  const C = v2.colors;
  useTheme();
  const ui = useGitUi();
  const target = ui.target!;
  const insets = useSafeAreaInsets();
  const { isWide } = useResponsive();
  const { dockedOpen } = useDrawer();
  const kb = useKeyboardHeight();
  const S = useWorkspaceShell();
  const ctx = useMemo(() => ({ cwd: target.cwd, host: target.host }), [target.cwd, target.host]);
  const git = useGit(ctx);
  const [layers, setLayers] = useState<Layer[]>([]);
  const [menu, setMenu] = useState<{ title: string; items: MenuItem[] } | null>(null);
  const [send, setSend] = useState<SendSpec | null>(null);
  const [branch, setBranch] = useState<'switch' | 'base' | null>(null);
  const [stashes, setStashes] = useState(false);
  const [text, setText] = useState<any>(null);
  const [create, setCreate] = useState(false);
  const [, bump] = useState(0);
  useEffect(() => { const off = subscribeHostCaps(() => bump((n) => n + 1)); if (hostHasGit(target.host) == null) void refreshHostCaps(); return off; }, [target.host]);
  // 시트 안 시트는 앞의 것이 닫힌 뒤에 연다(iOS 는 모달이 겹치면 뒤의 것이 안 뜬다).
  const later = (f: () => void) => setTimeout(f, 280);
  const nav: Nav = useMemo(() => ({
    diff: (d) => { Keyboard.dismiss(); setLayers((l) => [...l.filter((x) => x.kind !== 'diff'), { kind: 'diff', target: d }]); },
    history: (path) => { Keyboard.dismiss(); setLayers((l) => [...l.filter((x) => x.kind !== 'history'), { kind: 'history', path }]); },
    branch: (m) => setBranch(m), stashes: () => setStashes(true), menu: (title, items) => { Keyboard.dismiss(); setMenu({ title, items }); },
    send: (s) => { Keyboard.dismiss(); setSend(s); }, pr: (c) => { setLayers([]); setGitTab('pr'); if (c) setCreate(true); },
    edit: (path) => {
      const top = String(gitRef.current.st?.top || target.cwd);
      const go = () => { const p = `${top}/${path}`.replace(/^\.\//, ''); closeGit(); closeHome(); closeTasksDashboard(); closeIssues(); closeChannels(); later(() => jumpWorkspace()?.openFile(p)); };
      if (SRef.current.activeWsId !== target.wsId) { SRef.current.setActive(target.wsId, { allowTask: true } as any); later(go); } else go();
    },
  }), [target.wsId, target.cwd]); // eslint-disable-line react-hooks/exhaustive-deps
  const gitRef = useRef(git); gitRef.current = git;
  const SRef = useRef(S); SRef.current = S;
  useEffect(() => {
    setGitBackHandler(() => { if (layers.length) { setLayers((l) => l.slice(0, -1)); return true; } if (create) { setCreate(false); return true; } closeGit(); return true; });
    return () => setGitBackHandler(null);
  }, [layers.length, create]);

  const st = git.st;
  const gate = hostHasGit(target.host) === false && !st ? <EmptyState centered title={t('이 PC 앱을 업데이트해 주세요')} sub={t('Git 화면은 새 버전에서 쓸 수 있습니다')} />
    : st && st.repo === false ? <EmptyState centered title={t('git 저장소가 아닙니다')} sub={t('이 폴더를 저장소로 만들면 변경을 기록할 수 있습니다')} action={{ label: t('저장소 만들기'), onPress: async () => { await git.act('init', 'git.repo.init'); } }} />
      : !st && git.err ? <EmptyState centered title={t(M.errorText(git.err))} action={{ label: t('다시 시도'), onPress: () => { void git.refresh(true); void git.loadPr(); } }} />
        : !st ? <ActivityIndicator style={{ marginTop: 80 }} color={C.text3} /> : null;
  const n = st?.entries ? new Set(st.entries.map((e) => e.path)).size : 0;
  const pr = git.pr?.pr;
  // 키보드가 뜨면 그만큼, 아니면 하단 안전 영역만큼.
  //  Android 는 창(콘텐츠 뷰)이 이미 키보드만큼 줄어든다(MainActivity) — 여기서 또 비우면 이중이다.
  const pad = Platform.OS === 'ios' ? kb : 0;
  const bottomPad = kb > 0 ? 0 : insets.bottom;
  return (
    <ReAnimated.View entering={FadeIn.duration(140)} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.surface, paddingTop: insets.top, paddingLeft: isWide && dockedOpen ? 0 : insets.left, paddingRight: insets.right, paddingBottom: pad }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 6 }}>
        <IconButton icon={CaretLeft} accessibilityLabel={t('닫기')} onPress={closeGit} />
        <View style={{ flex: 1, minWidth: 0, marginLeft: 4 }}><Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.h2, fontWeight: '600' }}>Git</Text><Text numberOfLines={1} style={{ color: C.textDim, fontSize: 11.5 }}>{target.name || st?.name || ''}</Text></View>
        <IconButton icon={ArrowsClockwise} accessibilityLabel={t('새로고침')} onPress={() => { void git.refresh(true); void git.loadPr(); }} />
      </View>
      <View style={{ paddingHorizontal: 12, paddingBottom: 8, borderBottomWidth: 1, borderBottomColor: C.border, flexDirection: 'row' }}>
        <Seg value={ui.tab} onChange={(v) => setGitTab(v)} options={[{ v: 'changes', label: `${t('변경')}${n ? ` ${n}` : ''}` }, { v: 'pr', label: pr ? `PR #${pr.number}` : 'PR' }]} />
      </View>
      <View style={{ flex: 1, backgroundColor: C.base }}>
        {gate || (ui.tab === 'changes' ? <GitChanges git={git} nav={nav} bottomPad={bottomPad} /> : <GitPr git={git} nav={nav} active={!layers.length} bottomPad={bottomPad} create={create} setCreate={setCreate} />)}
      </View>
      {layers.map((l, i) => (
        <ReAnimated.View key={l.kind} entering={SlideInRight.duration(200)} exiting={SlideOutRight.duration(160)} style={{ position: 'absolute', top: insets.top, left: isWide && dockedOpen ? 0 : insets.left, right: insets.right, bottom: pad, zIndex: 5 + i, backgroundColor: C.base }}>
          {l.kind === 'diff' ? <GitDiff git={git} target={l.target} nav={nav} bottomPad={bottomPad} onClose={() => setLayers((x) => x.filter((y) => y !== l))} /> : <GitHistory git={git} path={l.path} nav={nav} bottomPad={bottomPad} onClose={() => setLayers((x) => x.filter((y) => y !== l))} onBranch={(sha) => setText({ title: t('새 브랜치'), label: t('{sha} 에서 만듭니다', { sha: sha.slice(0, 7) }), placeholder: 'feat/…', ok: t('만들기'), check: branchNameError, onSubmit: (name: string) => { void git.act('branch', 'git.repo.branch.create', { name, from: sha }); } })} />}
        </ReAnimated.View>
      ))}
      <MenuSheet title={menu?.title || ''} items={menu?.items || null} onClose={() => setMenu(null)} />
      <TextSheet spec={text} onClose={() => setText(null)} />
      <SendSheet git={git} wsId={target.wsId} spec={send} onClose={() => setSend(null)} />
      <BranchSheet git={git} open={!!branch} mode={branch || 'switch'} onClose={() => setBranch(null)} onRename={(name) => setText({ title: t('브랜치 이름 바꾸기'), label: name, value: name, ok: t('바꾸기'), check: branchNameError, onSubmit: (to: string) => { if (to !== name) void git.act('branch', 'git.repo.branch.rename', { name, to }); } })} />
      <StashSheet git={git} open={stashes} onClose={() => setStashes(false)} onView={(sha, title) => later(() => nav.diff({ scope: 'stash', sha, title }))} />
      {git.toast ? (
        <View pointerEvents="box-none" style={{ position: 'absolute', left: 16, right: 16, bottom: 96 + insets.bottom + pad, alignItems: 'center', zIndex: 50 }}>
          <ReAnimated.View entering={FadeInDown.duration(150)} style={{ flexDirection: 'row', alignItems: 'center', gap: 14, paddingHorizontal: 14, paddingVertical: 10, borderRadius: v2.radius.lg, backgroundColor: C.elevated2, elevation: 8, maxWidth: '100%' }}>
            <Text style={{ color: C.text, fontSize: 13, flexShrink: 1 }}>{git.toast.text}</Text>
            {git.toast.action ? <Pressable hitSlop={12} accessibilityRole="button" onPress={() => { const a = git.toast!.action!; git.setToast(null); a.run(); }}><Text style={{ color: C.text, fontSize: 13, fontWeight: '700', textDecorationLine: 'underline' }}>{git.toast.action.label}</Text></Pressable> : null}
          </ReAnimated.View>
        </View>
      ) : null}
    </ReAnimated.View>
  );
}
