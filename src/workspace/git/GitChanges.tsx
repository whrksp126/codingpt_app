// GitChanges — 폰 Git 화면의 변경 탭. 순서는 참고 앱 폰: 브랜치 줄 → 메모 → 충돌/진행 카드 → 충돌·변경·스테이지·이 브랜치 → 바닥 다음 행동 칸.
import React, { useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, ScrollView, Text, TextInput, View, Pressable } from 'react-native';
import Swipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { CaretDown, CaretRight, Check, DotsThree, GitBranch, Minus, Plus, Sparkle, Stop, ChatCircle, Warning, X, MagnifyingGlass, PaperPlaneTilt } from '../../components/icons';
import { Button, EmptyState, IconButton, PressableRow } from '../../components/ui';
import { v2, tint, currentScheme } from '../../theme/v2Tokens';
import { haptic } from '../../animations/haptics';
import { FileTypeIcon } from '../fileIcons';
import { gitCall, gitCancel, gitOp, type GitEntry } from './gitApi';
import { genMenu, genOpts, type MenuItem, type SendSpec } from './GitSheets';
import { M } from './gitM';
import { ask, copyText, t, type Git } from './useGit';

export type DiffTarget = { scope: string; path?: string; sha?: string; base?: string; title: string; line?: number };
export type Nav = { diff: (d: DiffTarget) => void; history: (path?: string) => void; branch: (mode: 'switch' | 'base') => void; stashes: () => void; menu: (title: string, items: MenuItem[]) => void; send: (s: SendSpec) => void; pr: (create?: boolean) => void; edit: (path: string) => void };
export const statusColor = (s: string) => { const C = v2.colors; return s === 'A' || s === 'U' ? C.success : s === 'D' || s === '!' ? C.error : s === 'R' || s === 'C' ? C.info : C.warn; };

type Row = { k: string; type: 'sec'; id: string; title: string; n: number } | { k: string; type: 'file'; sec: string; e: GitEntry } | { k: string; type: 'clean'; title: string; sub: string };

export default function GitChanges({ git, nav, bottomPad }: { git: Git; nav: Nav; bottomPad: number }) {
  const C = v2.colors;
  const { st, busy } = git;
  const [filter, setFilter] = useState('');
  const [filterOpen, setFilterOpen] = useState(false);
  const [shut, setShut] = useState<Record<string, boolean>>({});
  const [pulling, setPulling] = useState(false);
  const secs = useMemo(() => M.buildSections(st, { filter }), [st, filter]);
  const branchFiles: GitEntry[] = useMemo(() => {
    const q = filter.trim().toLowerCase();
    return ((git.branchDiff?.files || []) as any[]).filter((f) => !q || f.path.toLowerCase().includes(q)).map((f) => ({ ...f, area: 'branch' }));
  }, [git.branchDiff, filter]);
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    const add = (id: string, title: string, items: GitEntry[]) => { out.push({ k: 's:' + id, type: 'sec', id, title, n: items.length }); if (!shut[id]) for (const e of items) out.push({ k: `${id}:${e.area}:${e.path}`, type: 'file', sec: id, e }); };
    for (const s of secs) add(s.id, s.title, s.items);
    if (branchFiles.length) add('branch', '이 브랜치에서 커밋함', branchFiles);
    if (!out.length && st && !st.operation) out.push({ k: 'clean', type: 'clean', title: filter.trim() ? t('맞는 파일이 없습니다') : t('변경이 없습니다'), sub: filter.trim() ? '' : st.base ? t('작업 폴더가 깨끗하고 {base} 보다 앞선 커밋이 없습니다', { base: M.shortBase(st.base) }) : t('작업 폴더가 깨끗합니다') });
    return out;
  }, [secs, branchFiles, shut, st, filter]);
  if (!st) return null;
  const counts = M.countsOf(st);

  const openFile = (e: GitEntry) => {
    if (e.area === 'branch') { nav.diff({ scope: 'branch', base: st.base!, path: e.path, title: t('{base} 와 비교', { base: M.shortBase(st.base) }) }); return; }
    const scope = e.area === 'conflict' ? 'worktree' : e.area === 'staged' ? 'staged' : 'unstaged';
    nav.diff({ scope, path: e.path, title: scope === 'staged' ? t('스테이지한 변경') : t('변경') });
  };
  const openSec = (id: string) => nav.diff(id === 'branch' ? { scope: 'branch', base: st.base!, title: t('{base} 와 비교', { base: M.shortBase(st.base) }) } : id === 'staged' ? { scope: 'staged', title: t('스테이지한 변경') } : id === 'conflicts' ? { scope: 'worktree', title: t('커밋하지 않은 모든 변경') } : { scope: 'unstaged', title: t('변경') });
  const fileMenu = (e: GitEntry) => {
    haptic.keyPress();
    const un = e.area === 'unstaged' || e.area === 'untracked';
    nav.menu(M.baseName(e.path), [
      { label: t('변경 보기'), run: () => openFile(e) }, { label: t('편집기에서 열기'), disabled: e.status === 'D', run: () => nav.edit(e.path) }, null,
      ...(e.area === 'conflict' ? [{ label: t('내 것으로'), hint: t('지금 브랜치의 내용을 씁니다'), run: () => { void git.resolve(e, 'ours'); } }, { label: t('상대 것으로'), hint: t('들어오는 내용을 씁니다'), run: () => { void git.resolve(e, 'theirs'); } }, { label: t('해결됨으로 표시'), run: () => { void git.resolve(e, 'mark'); } }, null] : []),
      ...(un ? [{ label: t('스테이지'), disabled: !!busy, run: () => { void git.stage([e.path]); } }] : []),
      ...(e.area === 'staged' ? [{ label: t('스테이지 해제'), disabled: !!busy, run: () => { void git.unstage([e.path]); } }] : []),
      ...(un || e.area === 'staged' ? [{ label: e.area === 'untracked' ? t('새 파일 지우기…') : e.status === 'D' ? t('파일 복원…') : t('변경 버리기…'), danger: true, disabled: !!busy || !!e.submodule, run: () => { void git.discard([e]); } }, null] : []),
      ...(e.area === 'untracked' ? [{ label: t('.gitignore 에 추가'), disabled: !!busy, run: () => { void git.act('ignore', 'git.repo.ignore', { paths: [e.path] }); } }] : []),
      { label: t('이 파일의 커밋 기록'), run: () => nav.history(e.path) }, { label: t('상대 경로 복사'), run: () => { copyText(e.path); git.say(t('복사했습니다')); } },
    ]);
  };
  const sync = st.upstream && !st.upstreamGone ? (st.ahead && st.behind ? t('{a}개 앞, {b}개 뒤', { a: st.ahead, b: st.behind }) : st.ahead ? t('{n}개 올리지 않음', { n: st.ahead }) : st.behind ? t('{n}개 뒤처짐', { n: st.behind }) : t('원격과 같음')) : (st.remotes || []).length ? t('올리지 않은 브랜치') : t('원격 없음');

  const header = (
    <View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 12, paddingVertical: 8 }}>
        <PressableRow onPress={() => nav.branch('switch')} minHeight={36} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 8, flexShrink: 1 }}>
          <GitBranch size={15} color={C.text2} />
          <Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.small, fontFamily: v2.font.mono, flexShrink: 1 }}>{st.branch || (st.head ? st.head.slice(0, 7) : t('커밋 없음'))}</Text>
          <CaretDown size={13} color={C.textDim} />
        </PressableRow>
        <View style={{ flex: 1 }} />
        {busy ? <ActivityIndicator size="small" color={C.text3} /> : null}
        <IconButton icon={MagnifyingGlass} accessibilityLabel={t('파일 거르기')} selected={filterOpen} onPress={() => { setFilterOpen((v) => !v); setFilter(''); }} />
        <IconButton icon={DotsThree} accessibilityLabel={t('더 보기')} onPress={() => nav.menu(t('Git'), [
          { label: t('모든 변경 한 화면에서 보기'), run: () => nav.diff({ scope: 'worktree', title: t('커밋하지 않은 모든 변경') }) }, { label: t('커밋 기록'), run: () => nav.history() }, { label: t('임시 보관 목록…'), count: st.stashes ? String(st.stashes) : '', run: nav.stashes },
          { label: t('기준 브랜치 바꾸기…'), hint: M.shortBase(st.base), run: () => nav.branch('base') }, { label: t('원격 상태 가져오기'), disabled: !!busy || !(st.remotes || []).length, run: () => { void git.run('fetch'); } },
        ])} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 20, paddingBottom: 8 }}>
        <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{sync}</Text>
        {st.base && st.branch !== M.shortBase(st.base) ? <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{`${M.shortBase(st.base)} ${st.baseAhead ? `↑${st.baseAhead}` : ''} ${st.baseBehind ? `↓${st.baseBehind}` : ''}`}</Text> : null}
        <View style={{ flex: 1 }} />
        <Pressable hitSlop={10} onPress={() => nav.history()} accessibilityRole="button"><Text style={{ color: C.text3, fontSize: v2.font.size.caption }}>{t('커밋 기록')}</Text></Pressable>
      </View>
      {filterOpen ? <TextInput autoFocus value={filter} onChangeText={setFilter} placeholder={t('파일 거르기…')} placeholderTextColor={C.textDim} autoCapitalize="none" autoCorrect={false} keyboardAppearance={currentScheme()} style={{ marginHorizontal: 16, marginBottom: 8, height: 40, color: C.text, fontSize: v2.font.size.body, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12 }} /> : null}
      {git.notes.length ? <NotesBar git={git} nav={nav} /> : null}
      <Cards git={git} nav={nav} />
      {git.err ? <Card warn title={t('저장소를 읽지 못했습니다')} text={t(M.errorText(git.err))}><Button size="sm" label={t('다시 시도')} onPress={() => { void git.refresh(true); }} /></Card> : null}
      {st.truncated ? <Card title={t('변경이 너무 많습니다')} text={t('앞의 {n}개만 보입니다', { n: st.entries.length })} /> : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <FlatList
        data={rows} keyExtractor={(r) => r.k} keyboardShouldPersistTaps="handled" initialNumToRender={24} windowSize={9} removeClippedSubviews
        ListHeaderComponent={header} contentContainerStyle={{ paddingBottom: 24 }}
        refreshControl={<RefreshControl refreshing={pulling} tintColor={C.text3} onRefresh={() => { setPulling(true); void Promise.all([git.refresh(true), git.loadPr()]).finally(() => setPulling(false)); }} />}
        renderItem={({ item }) => item.type === 'clean' ? <EmptyState centered title={item.title} sub={item.sub} style={{ paddingVertical: 56 }} />
          : item.type === 'sec' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 8, paddingTop: 10 }}>
              <Pressable onPress={() => setShut((m) => ({ ...m, [item.id]: !m[item.id] }))} accessibilityRole="button" accessibilityState={{ expanded: !shut[item.id] }} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 40 }}>
                {shut[item.id] ? <CaretRight size={14} color={C.textDim} /> : <CaretDown size={14} color={C.textDim} />}
                <Text style={{ color: C.text2, fontSize: v2.font.size.small, fontWeight: '600' }}>{t(item.title)}</Text>
                <Text style={{ color: item.id === 'conflicts' ? C.error : C.textDim, fontSize: v2.font.size.caption }}>{item.n}</Text>
              </Pressable>
              <Pressable hitSlop={8} onPress={() => openSec(item.id)} style={{ paddingHorizontal: 8, minHeight: 40, justifyContent: 'center' }}><Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('모두 보기')}</Text></Pressable>
              {item.id === 'changes' && !filter ? <><IconButton size={36} accessibilityLabel={t('모두 버리기')} icon={DotsThree} onPress={() => nav.menu(t('변경'), [{ label: t('모두 스테이지'), disabled: !!busy, run: () => { void git.run('stage'); } }, { label: t('모두 버리기…'), danger: true, disabled: !!busy, run: () => { void git.discard(secs.find((s: any) => s.id === 'changes')?.items || []); } }])} /><IconButton size={36} icon={Plus} accessibilityLabel={t('모두 스테이지')} disabled={!!busy} onPress={() => { void git.run('stage'); }} /></> : null}
              {item.id === 'staged' && !filter ? <><IconButton size={36} icon={DotsThree} accessibilityLabel={t('더 보기')} onPress={() => nav.menu(t('스테이지'), [{ label: t('모두 스테이지 해제'), disabled: !!busy, run: () => { void git.run('unstage_all'); } }, { label: t('모두 버리기…'), danger: true, disabled: !!busy, run: () => { void git.discard(secs.find((s: any) => s.id === 'staged')?.items || []); } }])} /><IconButton size={36} icon={Minus} accessibilityLabel={t('모두 스테이지 해제')} disabled={!!busy} onPress={() => { void git.run('unstage_all'); }} /></> : null}
            </View>
          ) : <FileRow e={item.e} git={git} onPress={() => openFile(item.e)} onMenu={() => fileMenu(item.e)} />}
      />
      <NextStep git={git} nav={nav} counts={counts} bottomPad={bottomPad} />
    </View>
  );
}

function FileRow({ e, git, onPress, onMenu }: { e: GitEntry; git: Git; onPress: () => void; onMenu: () => void }) {
  const C = v2.colors;
  const ref = useRef<SwipeableMethods>(null);
  const n = git.notes.filter((x) => x.path === e.path).length;
  const un = e.area === 'unstaged' || e.area === 'untracked';
  const canDiscard = (un || e.area === 'staged') && !e.submodule;
  const body = (
    <PressableRow onPress={onPress} onLongPress={onMenu} delayLongPress={350} minHeight={48} radius={0} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 20, paddingRight: 4, backgroundColor: C.base }}>
      <FileTypeIcon name={M.baseName(e.path)} size={16} />
      <View style={{ flex: 1, minWidth: 0, paddingVertical: 6 }}>
        <Text numberOfLines={1} style={{ color: e.status === 'D' ? C.text3 : C.text, fontSize: v2.font.size.label, textDecorationLine: e.status === 'D' ? 'line-through' : 'none' }}>{M.baseName(e.path)}</Text>
        {e.conflict || e.oldPath || M.dirName(e.path) ? <Text numberOfLines={1} style={{ color: C.textDim, fontSize: 11.5 }}>{e.conflict ? t(M.CONFLICT_NAME[e.conflict] || '충돌') : e.oldPath ? t('{path} 에서', { path: e.oldPath }) : M.dirName(e.path)}</Text> : null}
      </View>
      {n ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2 }}><ChatCircle size={12} color={C.textDim} /><Text style={{ color: C.textDim, fontSize: 11 }}>{n}</Text></View> : null}
      {e.additions ? <Text style={{ color: C.success, fontSize: 11 }}>{`+${e.additions}`}</Text> : null}
      {e.deletions ? <Text style={{ color: C.error, fontSize: 11 }}>{`−${e.deletions}`}</Text> : null}
      <Text accessibilityLabel={t(M.STATUS_NAME[e.status] || '')} style={{ width: 16, textAlign: 'center', color: statusColor(e.status), fontSize: 12, fontWeight: '700' }}>{e.status}</Text>
      {un ? <IconButton size={40} icon={Plus} accessibilityLabel={t('{name} 스테이지', { name: M.baseName(e.path) })} disabled={!!git.busy} onPress={() => { haptic.keyPress(); void git.stage([e.path]); }} />
        : e.area === 'staged' ? <IconButton size={40} icon={Minus} accessibilityLabel={t('{name} 스테이지 해제', { name: M.baseName(e.path) })} disabled={!!git.busy} onPress={() => { haptic.keyPress(); void git.unstage([e.path]); }} />
          : e.area === 'conflict' ? <IconButton size={40} icon={Check} accessibilityLabel={t('해결됨으로 표시')} disabled={!!git.busy} onPress={() => { void git.resolve(e, 'mark'); }} /> : <View style={{ width: 10 }} />}
    </PressableRow>
  );
  if (!canDiscard) return body;
  return (
    <Swipeable ref={ref} friction={1.6} rightThreshold={42} overshootRight={false} enabled={!git.busy}
      renderRightActions={() => (
        <Pressable onPress={() => { ref.current?.close(); void git.discard([e]); }} accessibilityRole="button" accessibilityLabel={t('변경 버리기')} style={{ width: 84, alignItems: 'center', justifyContent: 'center', backgroundColor: C.error }}>
          <Text style={{ color: '#fff', fontSize: v2.font.size.small, fontWeight: '600' }}>{e.area === 'untracked' ? t('지우기') : e.status === 'D' ? t('복원') : t('버리기')}</Text>
        </Pressable>
      )}>{body}</Swipeable>
  );
}
export function Card({ title, text, warn, children }: { title: string; text?: string; warn?: boolean; children?: React.ReactNode }) {
  const C = v2.colors;
  return (
    <View style={{ marginHorizontal: 16, marginBottom: 10, padding: 12, gap: 8, borderRadius: v2.radius.lg, borderWidth: 1, borderColor: warn ? tint(C.warn, 0.35) : C.borderControl, backgroundColor: warn ? tint(C.warn, 0.07) : C.elevated }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>{warn ? <Warning size={16} color={C.warn} /> : null}<Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.label, fontWeight: '500' }}>{title}</Text></View>
      {text ? <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{text}</Text> : null}
      {children ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View> : null}
    </View>
  );
}
function Cards({ git, nav }: { git: Git; nav: Nav }) {
  const st = git.st!; const c = M.countsOf(st); const op = st.operation; const off = !!git.busy;
  const name = op ? t(M.OP_NAME[op.kind] || '작업') : ''; const step = op?.total ? ` ${op.step || 1}/${op.total}` : '';
  const abort = <Button key="a" size="sm" variant="danger" label={t('{name} 중단', { name })} disabled={off} onPress={() => { void git.run('op_abort'); }} />;
  const skip = op?.kind === 'rebase' ? <Button key="s" size="sm" label={t('이 커밋 건너뛰기')} disabled={off} onPress={() => { void git.run('op_skip'); }} /> : null;
  if (c.conflicts) return (
    <Card warn title={`${op ? t('{name} 충돌', { name }) + step : t('충돌')}: ${t('{n}개 남음', { n: c.conflicts })}`} text={t('푼 파일은 충돌 목록에서 빠져 스테이지로 옮겨집니다')}>
      <Button size="sm" variant="primary" label={t('에이전트에게 맡기기')} onPress={() => nav.send({ title: t('충돌 해결을 에이전트에게 맡기기'), load: async () => (await gitCall(git.ctx!, 'git.repo.agentText', { kind: 'conflicts' })).text })} />
      {op ? abort : null}{skip}
    </Card>
  );
  if (op) return <Card title={t('{name} 진행 중', { name }) + step}><Button size="sm" variant="primary" label={op.kind === 'merge' ? t('병합 마치기') : t('{name} 계속', { name })} disabled={off} onPress={() => { void git.run('op_continue'); }} />{skip}{abort}</Card>;
  return null;
}
export function sendNotesSpec(git: Git, ids?: string[]): SendSpec {
  let pack: any = null;
  return {
    title: t('메모를 에이전트에게 보내기'),
    load: async () => { pack = await gitCall(git.ctx!, 'git.note.text', ids ? { ids } : {}); return pack.text; },
    // 보낸 메모는 치운다 — 보내는 사이 고친 메모는 데몬이 남긴다.
    onSent: () => { if (pack) gitCall(git.ctx!, 'git.note.remove', { ids: pack.ids, stamps: pack.stamps }).then((r: any) => git.setNotes(r.items || [])).catch(() => {}); },
  };
}
function NotesBar({ git, nav }: { git: Git; nav: Nav }) {
  const C = v2.colors;
  const [open, setOpen] = useState(false);
  return (
    <View style={{ marginHorizontal: 16, marginBottom: 10, borderRadius: v2.radius.lg, borderWidth: 1, borderColor: C.borderControl, backgroundColor: C.elevated }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', paddingLeft: 12, paddingRight: 4 }}>
        <Pressable onPress={() => setOpen((v) => !v)} accessibilityRole="button" accessibilityState={{ expanded: open }} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 6, minHeight: 44 }}>
          {open ? <CaretDown size={14} color={C.textDim} /> : <CaretRight size={14} color={C.textDim} />}<Text style={{ color: C.text, fontSize: v2.font.size.label }}>{t('메모 {n}개', { n: git.notes.length })}</Text>
        </Pressable>
        <IconButton icon={PaperPlaneTilt} accessibilityLabel={t('메모를 에이전트에게 보내기')} onPress={() => nav.send(sendNotesSpec(git))} />
        <IconButton icon={DotsThree} accessibilityLabel={t('더 보기')} onPress={() => nav.menu(t('메모'), [
          { label: t('메모 모두 복사'), run: () => { gitCall(git.ctx!, 'git.note.text').then((r: any) => { copyText(r.text); git.say(t('메모를 복사했습니다')); }).catch(() => {}); } },
          { label: t('메모 모두 지우기…'), danger: true, run: async () => { if (await ask(M.CONFIRM.notes_clear, { n: git.notes.length })) gitCall(git.ctx!, 'git.note.remove', { all: true, confirm: true }).then(() => git.setNotes([])).catch((e) => git.say(t(M.errorText(e)))); } },
        ])} />
      </View>
      {open ? git.notes.map((n) => { const w = M.noteWhere(n); return (
        <View key={n.id} style={{ flexDirection: 'row', alignItems: 'center', borderTopWidth: 1, borderTopColor: C.border, paddingLeft: 12 }}>
          <PressableRow minHeight={44} style={{ flex: 1, paddingVertical: 8 }} onPress={() => nav.diff({ scope: n.scope === 'conflict' ? 'worktree' : n.scope, sha: n.sha, base: n.scope === 'branch' ? git.st!.base || undefined : undefined, path: n.path, line: n.line, title: t('메모') })}>
            <Text numberOfLines={1} style={{ color: C.textDim, fontSize: 11.5 }}>{`${M.baseName(n.path)} · ${t(w.text, w.vars)}`}</Text><Text numberOfLines={2} style={{ color: C.text, fontSize: v2.font.size.small }}>{n.body}</Text>
          </PressableRow>
          <IconButton icon={X} iconSize={16} accessibilityLabel={t('메모 지우기')} onPress={() => { gitCall(git.ctx!, 'git.note.remove', { ids: [n.id] }).then((r: any) => git.setNotes(r.items || [])).catch((e) => git.say(t(M.errorText(e)))); }} />
        </View>
      ); }) : null}
    </View>
  );
}

// ── 바닥: 다음 행동 ───────────────────────────────────────────────────────────
function NextStep({ git, nav, counts, bottomPad }: { git: Git; nav: Nav; counts: any; bottomPad: number }) {
  const C = v2.colors;
  const { st, primary: a, opErr: e } = git;
  const clean = !counts.conflicts && !counts.changes && !counts.staged;
  const hidden = !!st!.operation || !!counts.conflicts;
  const genCommit = async () => {
    if (git.gen) { if (git.gen.opId) void gitCancel(git.ctx!, git.gen.opId); return; }
    git.setGenErr(''); git.setGen({ opId: null });
    try { const r: any = await gitOp(git.ctx!, 'git.repo.generate', { kind: 'commit', ...genOpts() }, (id) => git.setGen({ opId: id })); git.setMsg((m: string) => (m.trim() ? m : r.message)); } catch (er: any) { if (er.code !== 'CANCELLED') git.setGenErr(M.errorText(er)); }
    git.setGen(null);
  };
  const exec = (id: string) => { void git.run(id, (to) => { if (to === 'create_pr') nav.pr(true); else if (to === 'stashes') nav.stashes(); }); };
  const hook = e && (e.code === 'COMMIT_HOOK_FAILED' || e.code === 'PUSH_DENIED' || (e.kind === 'push' && e.code === 'GIT_FAILED'));
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.surface, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 + bottomPad, gap: 8 }}>
      {e ? (
        <ScrollView style={{ maxHeight: 200 }} keyboardShouldPersistTaps="handled">
          <Text accessibilityRole="alert" style={{ color: C.error, fontSize: v2.font.size.small }}>{e.code === 'COMMIT_HOOK_FAILED' ? t('커밋이 훅에서 막혔습니다') : `${e.committed ? t('커밋은 됐고, 푸시가 실패했습니다') + ' — ' : ''}${t(e.message)}`}</Text>
          {e.detail?.files?.length ? <Text style={{ color: C.text3, fontSize: 11.5, fontFamily: v2.font.mono, marginTop: 4 }}>{e.detail.files.slice(0, 6).join('\n')}</Text> : null}
          {e.detail?.stderrTail ? <Text numberOfLines={8} style={{ color: C.text3, fontSize: 11, fontFamily: v2.font.mono, marginTop: 4 }}>{String(e.detail.stderrTail).slice(-900)}</Text> : null}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 8 }}>
            {hook && e.detail?.stderrTail ? <Button size="sm" label={t('에이전트에게 맡기기')} onPress={() => nav.send({ title: t('막힌 원인을 에이전트에게 맡기기'), load: async () => (await gitCall(git.ctx!, 'git.repo.agentText', { kind: 'recovery', what: e.kind === 'push' ? 'push' : 'commit', output: e.detail.stderrTail, files: st!.entries.filter((x) => x.area === 'staged').map((x) => x.path).slice(0, 40) })).text })} /> : null}
            {e.code === 'COMMIT_HOOK_FAILED' ? <Button size="sm" label={t('훅 건너뛰고 커밋')} onPress={async () => { if (await git.act('commit', 'git.repo.commit', { message: git.msg, noVerify: true })) git.setMsg(''); }} /> : null}
            {e.code === 'PUSH_REJECTED' ? <Button size="sm" label={t('받고 다시 올리기')} onPress={() => exec('sync')} /> : null}
            {e.code === 'DIVERGED' ? <><Button size="sm" label={t('병합으로 받기')} onPress={() => exec(e.kind === 'sync' ? 'sync_merge' : 'pull_merge')} /><Button size="sm" label={t('리베이스로 받기')} onPress={() => exec(e.kind === 'sync' ? 'sync_rebase' : 'pull_rebase')} /></> : null}
            {e.code === 'LEASE_STALE' ? <Button size="sm" label={t('원격 상태 가져오기')} onPress={() => exec('fetch')} /> : null}
            <Button size="sm" label={t('닫기')} onPress={() => git.setOpErr(null)} />
          </View>
        </ScrollView>
      ) : null}
      {git.genErr ? <Text style={{ color: C.error, fontSize: v2.font.size.small }}>{t(git.genErr)}</Text> : null}
      {hidden ? null : (
        <>
          {clean ? null : (
            <View style={{ flexDirection: 'row', alignItems: 'flex-end', backgroundColor: C.elevated2, borderRadius: v2.radius.lg, paddingRight: 2 }}>
              <TextInput value={git.msg} onChangeText={git.setMsg} multiline placeholder={t('커밋 메시지')} placeholderTextColor={C.textDim} keyboardAppearance={currentScheme()} accessibilityLabel={t('커밋 메시지')}
                style={{ flex: 1, color: C.text, fontSize: v2.font.size.body, paddingHorizontal: 12, paddingTop: 10, paddingBottom: 10, minHeight: 42, maxHeight: 140, textAlignVertical: 'top' }} />
              <IconButton size={40} accessibilityLabel={git.gen ? t('커밋 메시지 쓰기 멈추기') : t('AI 로 커밋 메시지 쓰기')} disabled={!git.gen && (!!git.busy || !!git.msg.trim())} onPress={() => { void genCommit(); }} onLongPress={() => nav.menu(t('초안'), genMenu())}>
                {git.gen ? <Stop size={16} color={C.text} weight="fill" /> : <Sparkle size={18} color={C.text2} />}
              </IconButton>
            </View>
          )}
          <View style={{ flexDirection: 'row', gap: 1 }}>
            <Button stretch variant="primary" busy={!!a.busy} disabled={!a.enabled} accessibilityHint={t(a.title || '', a.vars)} label={`${t(a.label, a.vars)}${a.kind === 'push' && st!.ahead ? ` ${st!.ahead}` : a.kind === 'pull' && st!.behind ? ` ${st!.behind}` : a.kind === 'commit' && counts.staged ? ` ${counts.staged}` : ''}`} onPress={() => { haptic.keyPress(); exec(a.kind); }} style={{ borderTopRightRadius: 0, borderBottomRightRadius: 0 }} />
            <Pressable onPress={() => nav.menu(t('커밋·원격 동작'), git.menu.map((m: any) => (m ? { label: t(m.label, m.vars), hint: m.hint ? t(m.hint) : '', danger: m.danger, disabled: !m.enabled, count: m.n ? String(m.n) : '', run: () => exec(m.id) } : null)))} accessibilityRole="button" accessibilityLabel={t('커밋·원격 동작 더 보기')}
              style={{ width: 46, height: 44, alignItems: 'center', justifyContent: 'center', backgroundColor: C.text, borderTopRightRadius: v2.radius.md, borderBottomRightRadius: v2.radius.md }}><CaretDown size={16} color={C.base} /></Pressable>
          </View>
          {!a.enabled && a.title ? <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, textAlign: 'center' }}>{t(a.title, a.vars)}</Text> : null}
        </>
      )}
    </View>
  );
}
