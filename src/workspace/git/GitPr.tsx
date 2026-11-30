// GitPr — 폰 Git 화면의 PR 탭. PR 머리 → 한눈 띠 → 검사(펼치면 로그) → 댓글(스레드·답글·해결·맡기기) → 바닥 다음 행동.
//  GitHub 에 쓰는 것은 전부 사용자가 누른 때만 한다.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Linking, Pressable, RefreshControl, ScrollView, Text, TextInput, View } from 'react-native';
import { ArrowSquareOut, CaretDown, CaretRight, CheckCircle, DotsThree, Sparkle, Stop, Warning, X } from '../../components/icons';
import { Button, EmptyState, IconButton, PressableRow } from '../../components/ui';
import { v2, tint, currentScheme } from '../../theme/v2Tokens';
import { haptic } from '../../animations/haptics';
import ChatMarkdown from '../chat/ChatMarkdown';
import { gitCall, gitCancel, gitOp } from './gitApi';
import { genMenu, genOpts } from './GitSheets';
import { M } from './gitM';
import { ask, copyText, t, type Git } from './useGit';
import type { Nav } from './GitChanges';

const openUrl = (u?: string) => { if (u) Linking.openURL(u).catch(() => {}); };
const dot = (s: string) => { const C = v2.colors; return s === 'failing' ? C.error : s === 'action' || s === 'pending' ? C.warn : s === 'passing' ? C.success : C.textDim; };
const bad = (s: string) => s === 'failing' || s === 'cancelled' || s === 'action';

export default function GitPr({ git, nav, active, bottomPad, create, setCreate }: { git: Git; nav: Nav; active: boolean; bottomPad: number; create: boolean; setCreate: (v: boolean) => void }) {
  const C = v2.colors;
  const d = git.pr; const pr = d?.pr;
  const [busy, setBusy] = useState(false);
  const [audience, setAudience] = useState<'all' | 'human' | 'bot'>('all');
  const [doneOpen, setDoneOpen] = useState(false);
  const [descOpen, setDescOpen] = useState(false);
  const [queue, setQueue] = useState<Set<string>>(new Set());
  const [reply, setReply] = useState<Record<string, string>>({});
  const [add, setAdd] = useState('');
  const [openCheck, setOpenCheck] = useState<Record<string, any>>({});
  const [pull, setPull] = useState(false);
  const gitRef = useRef(git); gitRef.current = git;
  // 보이는 동안만 다시 묻는다(진행 중이면 20초, 조용하면 60초, 끝난 PR 은 안 묻는다).
  const ms = M.prPollMs(d);
  useEffect(() => {
    if (!active || !ms || git.prErr) return undefined;
    const timer = setInterval(() => { if (AppState.currentState === 'active') void gitRef.current.loadPr(); }, ms);
    return () => clearInterval(timer);
  }, [active, ms, !!git.prErr]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (active) void gitRef.current.loadPr(); }, [active]);

  const run = async (method: string, params: any, msg?: string): Promise<any> => {
    if (busy) return null;
    setBusy(true);
    try { const r = await gitOp(git.ctx!, method, params); if (msg) git.say(msg); haptic.success?.(); return r || {}; } catch (e: any) { git.say(t(M.errorText(e))); return null; } finally { setBusy(false); void git.loadPr(); void git.refresh(true); }
  };
  const agent = (title: string, params: any, after?: () => void) => nav.send({ title, load: async () => (await gitCall(git.ctx!, 'git.repo.agentText', { number: pr?.number, ...params })).text, onSent: after });

  if (create) return <CreatePr git={git} nav={nav} bottomPad={bottomPad} onClose={() => setCreate(false)} />;
  if (!d) {
    if (git.prErr) return <EmptyState centered title={t(M.errorText(git.prErr))} sub={git.prErr.code === 'GH_NOT_AUTHED' ? 'gh auth login' : git.prErr.code === 'GH_MISSING' ? 'brew install gh' : undefined} action={{ label: t('다시 확인'), onPress: () => { void git.loadPr(); } }} />;
    return <ActivityIndicator style={{ marginTop: 60 }} color={C.text3} />;
  }
  if (!pr) return !d.branch ? <EmptyState centered title={t('브랜치가 아닌 커밋 위에 있습니다')} sub={t('브랜치를 만들면 PR 을 열 수 있습니다')} /> : d.onBase ? <EmptyState centered title={t('기준 브랜치입니다')} sub={t('기능 브랜치로 바꾸면 PR 을 열 수 있습니다')} /> : <EmptyState centered title={t('아직 PR 이 없습니다')} sub={t('{branch} 의 변경으로 PR 을 만들 수 있습니다', { branch: d.branch })} action={{ label: t('PR 만들기'), variant: 'primary', onPress: () => setCreate(true) }} />;

  const c = M.checkCounts(d.checks); const m = M.mergeState(d); const live = pr.state === 'open';
  const threads = M.filterThreads(d.threads, audience); const open = threads.filter((x: any) => !x.resolved); const done = threads.filter((x: any) => x.resolved);
  const talk = (d.comments || []).filter((x: any) => audience === 'all' || (audience === 'bot') === !!x.bot);
  const rerun = [...new Set((d.checks || []).filter((x: any) => (x.status === 'failing' || x.status === 'cancelled') && x.runId).map((x: any) => x.runId))];
  const merge = () => {
    const auto = m.kind === 'auto';
    nav.menu(t('병합 방식'), [['squash', t('하나로 합쳐서')], ['merge', t('병합 커밋으로')], ['rebase', t('리베이스로')]].map(([id, label]) => ({ label, hint: id, run: async () => {
      if (await ask(auto ? M.CONFIRM.pr_auto : M.CONFIRM.pr_merge, { n: pr.number, base: pr.base }, false)) await run('git.repo.pr.action', { action: auto ? 'auto' : 'merge', number: pr.number, method: id, confirm: true }, auto ? t('준비되면 병합됩니다') : t('병합했습니다'));
    } })));
  };
  const toggleCheck = async (x: any) => {
    const key = `${x.name}|${x.url || ''}`;
    if (key in openCheck) { setOpenCheck((o) => { const n = { ...o }; delete n[key]; return n; }); return; }
    setOpenCheck((o) => ({ ...o, [key]: null }));
    let v: any = { available: false };
    if (x.runId) { try { v = await gitCall(git.ctx!, 'git.repo.pr.check', { runId: x.runId, ...(x.jobId ? { jobId: x.jobId } : {}) }); } catch (e: any) { v = { err: e }; } }
    setOpenCheck((o) => (key in o ? { ...o, [key]: v } : o));
  };
  const toggleQ = (id: string) => setQueue((q) => { const n = new Set(q); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const strip = (color: string, title: string, text: string, btn?: { label: string; run: () => void }) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginBottom: 10, padding: 12, borderRadius: v2.radius.lg, backgroundColor: tint(color, 0.1) }}>
      {color === C.success ? <CheckCircle size={18} color={color} /> : <Warning size={18} color={color} />}
      <View style={{ flex: 1 }}><Text style={{ color: C.text, fontSize: v2.font.size.label, fontWeight: '500' }}>{title}</Text><Text style={{ color: C.text3, fontSize: v2.font.size.caption }}>{text}</Text></View>
      {btn ? <Button size="sm" label={btn.label} onPress={btn.run} /> : null}
    </View>
  );
  const comment = (x: any, extra?: string) => (
    <View key={x.id} style={{ gap: 2 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><Text style={{ color: C.text, fontSize: v2.font.size.small, fontWeight: '600' }}>{x.author}</Text>{x.bot ? <Tag text={t('봇')} /> : null}{extra ? <Tag text={extra} /> : null}<Text style={{ color: C.textDim, fontSize: 11 }}>{x.at ? new Date(x.at).toLocaleString() : ''}</Text></View>
      <ChatMarkdown text={x.body || ''} />
    </View>
  );
  const thread = (x: any) => (
    <View key={x.id} style={{ marginHorizontal: 16, marginBottom: 10, padding: 12, gap: 8, borderRadius: v2.radius.lg, borderWidth: 1, borderColor: queue.has(x.id) ? C.borderStrong : C.border, backgroundColor: C.elevated, opacity: x.resolved ? 0.75 : 1 }}>
      {x.path ? <Pressable onPress={() => nav.diff({ scope: 'branch', base: git.st?.base || pr.base, path: x.path, line: x.outdated ? undefined : x.line, title: `PR #${pr.number}` })}><Text numberOfLines={1} style={{ color: C.text3, fontSize: 11.5, fontFamily: v2.font.mono }}>{`${x.path}${x.line ? ':' + x.line : ''}`}{x.outdated ? ` · ${t('오래됨')}` : ''}</Text></Pressable> : null}
      {x.comments.map((y: any) => comment(y))}
      {x.id in reply ? <ReplyBox value={reply[x.id]} onChange={(v) => setReply((r) => ({ ...r, [x.id]: v }))} placeholder={t('{name} 에게 답글', { name: x.comments[0].author })} label={t('답글 달기')} busy={busy} onCancel={() => setReply((r) => { const n = { ...r }; delete n[x.id]; return n; })} onSend={async () => { if (await run('git.repo.pr.thread', { action: 'reply', number: pr.number, commentId: x.comments[0].id, body: reply[x.id] }, t('답글을 달았습니다'))) setReply((r) => { const n = { ...r }; delete n[x.id]; return n; }); }} /> : (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <Button size="sm" label={queue.has(x.id) ? t('골랐음') : t('맡길 것으로 고르기')} onPress={() => toggleQ(x.id)} />
          <Button size="sm" label={t('답글')} onPress={() => setReply((r) => ({ ...r, [x.id]: '' }))} />
          {x.canResolve ? <Button size="sm" disabled={busy} label={x.resolved ? t('다시 열기') : t('해결')} onPress={() => { void run('git.repo.pr.thread', { action: x.resolved ? 'unresolve' : 'resolve', number: pr.number, threadId: x.id }); }} /> : null}
          {x.comments[0].url ? <IconButton icon={ArrowSquareOut} iconSize={16} accessibilityLabel={t('GitHub 에서 열기')} onPress={() => openUrl(x.comments[0].url)} /> : null}
        </View>
      )}
    </View>
  );
  return (
    <View style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 24 }} refreshControl={<RefreshControl refreshing={pull} tintColor={C.text3} onRefresh={() => { setPull(true); void git.loadPr().finally(() => setPull(false)); }} />}>
        <View style={{ padding: 16, gap: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <Text style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '600' }}>{`#${pr.number}`}</Text>
            <Tag text={pr.state === 'merged' ? t('병합됨') : pr.state === 'closed' ? t('닫힘') : pr.isDraft ? t('초안') : t('열림')} color={pr.state === 'merged' ? C.info : pr.state === 'closed' ? C.error : pr.isDraft ? undefined : C.success} />
            <View style={{ flex: 1 }} />
            {git.prLoading || busy ? <ActivityIndicator size="small" color={C.text3} /> : null}
            <IconButton icon={ArrowSquareOut} accessibilityLabel={t('GitHub 에서 열기')} onPress={() => openUrl(pr.url)} />
            <IconButton icon={DotsThree} accessibilityLabel={t('더 보기')} onPress={() => nav.menu(`PR #${pr.number}`, [
              { label: t('주소 복사'), run: () => { copyText(pr.url); git.say(t('복사했습니다')); } }, { label: t('새로고침'), run: () => { void git.loadPr(); } },
              ...(rerun.length && live ? [{ label: t('실패한 검사 다시 돌리기'), run: () => { void run('git.repo.pr.action', { action: 'rerun', number: pr.number, runIds: rerun }, t('다시 돌립니다')); } }] : []),
              ...(!live ? [{ label: t('새 PR 만들기'), run: () => setCreate(true) }] : []), null,
              { label: t('PR 닫기…'), danger: true, disabled: !live || busy, run: async () => { if (await ask(M.CONFIRM.pr_close, { n: pr.number })) await run('git.repo.pr.action', { action: 'close', number: pr.number, confirm: true }, t('PR 을 닫았습니다')); } },
            ])} />
          </View>
          <Text style={{ color: C.text, fontSize: v2.font.size.h2, fontWeight: '600', lineHeight: 22 }}>{pr.title}</Text>
          <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{`${pr.head} → ${pr.base} · +${pr.additions} −${pr.deletions} · ${t('파일 {n}개', { n: pr.changedFiles })}`}</Text>
          {pr.reviewers?.length ? <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{t('리뷰 요청: {names}', { names: pr.reviewers.join(', ') })}</Text> : null}
          {pr.body ? <><Pressable onPress={() => setDescOpen((v) => !v)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 5, minHeight: 36 }}>{descOpen ? <CaretDown size={13} color={C.textDim} /> : <CaretRight size={13} color={C.textDim} />}<Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('설명')}</Text></Pressable>{descOpen ? <ChatMarkdown text={pr.body} /> : null}</> : null}
          {live && m?.reasons.length ? <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>{m.reasons.map((x: string) => <Tag key={x} text={t(x)} />)}</View> : null}
        </View>
        {git.prErr ? strip(C.warn, t('새로고침하지 못했습니다'), t(M.errorText(git.prErr))) : null}
        {live && pr.mergeable === 'CONFLICTING' ? strip(C.error, t('충돌이 이 PR 을 막고 있습니다'), t('기준 브랜치를 가져와 충돌을 풀어야 병합할 수 있습니다'), { label: t('맡기기'), run: () => agent(t('PR 충돌을 에이전트에게 맡기기'), { kind: 'conflicts' }) }) : null}
        {live && c.failing ? strip(C.error, t('실패한 검사 {n}개', { n: c.failing }), t('로그를 보거나 에이전트에게 고치기를 맡기세요'), { label: t('맡기기'), run: () => agent(t('실패한 검사를 에이전트에게 맡기기'), { kind: 'checks' }) }) : live && c.pending ? strip(C.warn, t('진행 중인 검사 {n}개', { n: c.pending }), t('이 화면을 열어 두면 알아서 새로고침합니다')) : live && pr.mergeable !== 'CONFLICTING' && !c.cancelled ? strip(C.success, t('막고 있는 것이 없습니다'), t('아래에서 검사와 댓글을 볼 수 있습니다')) : null}
        <Head title={t('검사')} sub={[[c.passing, t('통과')], [c.failing, t('실패')], [c.pending, t('진행 중')], [c.cancelled, t('취소됨')]].filter(([n]) => n).map(([n, l]) => `${n} ${l}`).join(' · ')} />
        {(d.checks || []).length ? d.checks.map((x: any) => { const key = `${x.name}|${x.url || ''}`; const op = key in openCheck; return (
          <View key={key}>
            <PressableRow onPress={() => { void toggleCheck(x); }} minHeight={46} radius={0} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingLeft: 16, paddingRight: 4 }}>
              {op ? <CaretDown size={13} color={C.textDim} /> : <CaretRight size={13} color={C.textDim} />}<View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: dot(x.status) }} />
              <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.label }}>{x.name}</Text><Text style={{ color: C.textDim, fontSize: 11.5 }}>{`${x.status === 'passing' ? '' : t(M.CHECK_NAME[x.status] || '')} ${M.took(x.startedAt, x.completedAt)}`.trim()}</Text>
              {x.url ? <IconButton size={36} iconSize={15} icon={ArrowSquareOut} accessibilityLabel={t('검사 화면 열기')} onPress={() => openUrl(x.url)} /> : <View style={{ width: 12 }} />}
            </PressableRow>
            {op ? <CheckBody v={openCheck[key]} x={x} nav={nav} onFix={() => agent(t('실패한 검사를 에이전트에게 맡기기'), { kind: 'checks', names: [x.name] })} /> : null}
          </View>
        ); }) : <Text style={{ color: C.textDim, fontSize: v2.font.size.small, paddingHorizontal: 16, paddingVertical: 10 }}>{t('설정된 검사가 없습니다')}</Text>}
        <View style={{ flexDirection: 'row', alignItems: 'center', paddingRight: 8 }}>
          <View style={{ flex: 1 }}><Head title={t('댓글')} sub={open.length ? t('미해결 {n}개', { n: open.length }) : ''} /></View>
          <IconButton icon={DotsThree} accessibilityLabel={t('보기')} onPress={() => nav.menu(t('댓글'), [...([['all', t('모두')], ['human', t('사람만')], ['bot', t('봇만')]] as const).map(([v, label]) => ({ label, on: audience === v, run: () => setAudience(v) })), ...(open.length ? [null, { label: t('미해결 모두 맡기기'), run: () => agent(t('리뷰 댓글을 에이전트에게 맡기기'), { kind: 'comments' }) }] : [])])} />
        </View>
        {open.map(thread)}
        {talk.map((x: any) => <View key={x.id} style={{ marginHorizontal: 16, marginBottom: 10, padding: 12, gap: 8, borderRadius: v2.radius.lg, borderWidth: 1, borderColor: queue.has(x.id) ? C.borderStrong : C.border, backgroundColor: C.elevated }}>{comment(x, x.kind === 'review' ? ({ APPROVED: t('승인'), CHANGES_REQUESTED: t('변경 요청') } as any)[x.state] || t('리뷰') : undefined)}<Button size="sm" label={queue.has(x.id) ? t('골랐음') : t('맡길 것으로 고르기')} onPress={() => toggleQ(x.id)} /></View>)}
        {!threads.length && !talk.length ? <Text style={{ color: C.textDim, fontSize: v2.font.size.small, paddingHorizontal: 16, paddingVertical: 10 }}>{t('댓글이 없습니다')}</Text> : null}
        {done.length ? <><Pressable onPress={() => setDoneOpen((v) => !v)} accessibilityRole="button" style={{ flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 16, minHeight: 44 }}>{doneOpen ? <CaretDown size={13} color={C.textDim} /> : <CaretRight size={13} color={C.textDim} />}<Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{`${t('해결됨')} · ${done.length}`}</Text></Pressable>{doneOpen ? done.map(thread) : null}</> : null}
        {live ? <View style={{ paddingHorizontal: 16, paddingTop: 8 }}><ReplyBox value={add} onChange={setAdd} placeholder={t('#{n} 에 댓글…', { n: pr.number })} label={t('댓글 달기')} busy={busy} onSend={async () => { if (await run('git.repo.pr.thread', { action: 'comment', number: pr.number, body: add }, t('댓글을 달았습니다'))) setAdd(''); }} /></View> : null}
      </ScrollView>
      {queue.size || (live && m) ? (
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 + bottomPad, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.surface }}>
          {queue.size ? <><Button stretch variant="primary" label={t('고른 {n}개 맡기기', { n: queue.size })} onPress={() => { const ids = [...queue]; agent(t('리뷰 댓글을 에이전트에게 맡기기'), { kind: 'comments', ids }, () => setQueue(new Set())); }} /><IconButton icon={X} size={44} accessibilityLabel={t('고르기 해제')} onPress={() => setQueue(new Set())} /></>
            : m.kind === 'ready' ? <Button stretch variant="primary" busy={busy} label={t(m.label)} onPress={() => { void run('git.repo.pr.action', { action: 'ready', number: pr.number }, t('리뷰 준비 완료로 바꿨습니다')); }} />
              : <Button stretch variant="primary" busy={busy} disabled={!m.enabled} label={t(m.label)} onPress={merge} />}
        </View>
      ) : null}
    </View>
  );
}
function Tag({ text, color }: { text: string; color?: string }) { const C = v2.colors; return <View style={{ paddingHorizontal: 8, paddingVertical: 2, borderRadius: 999, backgroundColor: color ? tint(color) : C.elevated2 }}><Text style={{ color: color || C.text2, fontSize: 11 }}>{text}</Text></View>; }
function Head({ title, sub }: { title: string; sub?: string }) { const C = v2.colors; return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 6 }}><Text style={{ color: C.text2, fontSize: v2.font.size.small, fontWeight: '600' }}>{title}</Text><Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{sub}</Text></View>; }
function ReplyBox({ value, onChange, placeholder, label, busy, onSend, onCancel }: { value: string; onChange: (v: string) => void; placeholder: string; label: string; busy: boolean; onSend: () => void; onCancel?: () => void }) {
  const C = v2.colors;
  return <View style={{ gap: 8 }}><TextInput value={value} onChangeText={onChange} multiline placeholder={placeholder} placeholderTextColor={C.textDim} keyboardAppearance={currentScheme()} style={{ color: C.text, fontSize: v2.font.size.label, backgroundColor: C.elevated2, borderRadius: v2.radius.md, padding: 10, minHeight: 44, maxHeight: 140, textAlignVertical: 'top' }} /><View style={{ flexDirection: 'row', gap: 8, justifyContent: 'flex-end' }}>{onCancel ? <Button size="sm" label={t('취소')} onPress={onCancel} /> : null}<Button size="sm" variant="primary" busy={busy} disabled={!value.trim()} label={label} onPress={onSend} /></View></View>;
}
function CheckBody({ v, x, nav, onFix }: { v: any; x: any; nav: Nav; onFix: () => void }) {
  const C = v2.colors; const [log, setLog] = useState(true);
  const box = { paddingLeft: 38, paddingRight: 16, paddingBottom: 12, gap: 4 } as const;
  if (!v) return <ActivityIndicator style={{ margin: 12 }} size="small" color={C.text3} />;
  if (v.err) return <View style={box}><Text style={{ color: C.textDim, fontSize: v2.font.size.small }}>{t(M.errorText(v.err))}</Text></View>;
  return (
    <View style={box}>
      {!v.available ? <Text style={{ color: C.textDim, fontSize: v2.font.size.small }}>{x.status === 'action' ? t('GitHub 에서 직접 승인해야 하는 검사입니다') : t('여기서 볼 상세가 없습니다. 검사 화면을 열어 주세요')}</Text> : null}
      {(v.jobs || []).map((j: any) => <View key={j.id} style={{ gap: 2 }}><Text style={{ color: C.text2, fontSize: v2.font.size.small, fontWeight: '500' }}>{j.name}</Text>{j.steps.map((s: any, i: number) => <View key={i} style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}><View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: s.conclusion === 'success' ? C.success : s.conclusion === 'failure' ? C.error : C.textDim }} /><Text numberOfLines={1} style={{ flex: 1, color: C.text3, fontSize: 12 }}>{s.name}</Text></View>)}</View>)}
      {(v.annotations || []).map((a: any, i: number) => <PressableRow key={i} minHeight={36} style={{ paddingVertical: 4 }} onPress={() => { if (a.path) nav.edit(a.path); }}><Text style={{ color: C.text2, fontSize: 11.5, fontFamily: v2.font.mono }}>{`${a.path || ''}${a.line ? ':' + a.line : ''}`}</Text><Text style={{ color: C.text3, fontSize: 12 }}>{a.message}</Text></PressableRow>)}
      {v.log?.text ? <><Pressable onPress={() => setLog((z) => !z)} style={{ minHeight: 36, justifyContent: 'center' }}><Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{log ? t('로그 숨기기') : t('로그 보기')}</Text></Pressable>{log ? <ScrollView nestedScrollEnabled style={{ maxHeight: 260, backgroundColor: C.elevated, borderRadius: v2.radius.sm }}><Text selectable style={{ color: C.text2, fontSize: 10.5, lineHeight: 15, fontFamily: v2.font.mono, padding: 8 }}>{v.log.text}</Text></ScrollView> : null}</> : null}
      {bad(x.status) ? <Button size="sm" label={t('이 검사만 에이전트에게 맡기기')} onPress={onFix} style={{ marginTop: 6 }} /> : null}
    </View>
  );
}
function CreatePr({ git, nav, bottomPad, onClose }: { git: Git; nav: Nav; bottomPad: number; onClose: () => void }) {
  const C = v2.colors; const st = git.st!;
  const one = st.baseAhead === 1 ? st.lastCommit : null;
  const [title, setTitle] = useState(one?.subject || '');
  const [body, setBody] = useState(one?.body || '');
  const [base, setBase] = useState(M.shortBase(st.base).replace(/^[^/]+\//, '') || git.pr?.base || 'main');
  const [draft, setDraft] = useState(false);
  const [gen, setGen] = useState<{ opId: string | null } | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const c = M.countsOf(st);
  const write = async () => {
    if (gen) { if (gen.opId) void gitCancel(git.ctx!, gen.opId); return; }
    setGen({ opId: null }); setErr('');
    try { const r: any = await gitOp(git.ctx!, 'git.repo.generate', { kind: 'pr', base: st.base || base, title, body, ...genOpts() }, (id) => setGen({ opId: id })); setTitle(r.title || title); setBody(r.body || body); if (r.draft) setDraft(true); } catch (e: any) { if (e.code !== 'CANCELLED') setErr(t(M.errorText(e))); }
    setGen(null);
  };
  const go = async () => {
    setBusy(true); setErr('');
    try { const r: any = await gitOp(git.ctx!, 'git.repo.pr.create', { title: title.trim(), body, base: base.trim(), draft }); await git.loadPr(); onClose(); git.say(r.existed ? t('이미 있던 PR #{n} 을 열었습니다', { n: r.number }) : t('PR #{n} 을 만들었습니다', { n: r.number }), { label: t('GitHub 에서 열기'), run: () => openUrl(r.url) }); } catch (e: any) { setErr(t(M.errorText(e))); }
    setBusy(false); void git.refresh(true);
  };
  const input = { color: C.text, fontSize: v2.font.size.body, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12, paddingVertical: 10 } as const;
  return (
    <View style={{ flex: 1 }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 16, gap: 10 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center' }}><Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.h2, fontWeight: '600' }}>{t('PR 만들기')}</Text><IconButton accessibilityLabel={gen ? t('쓰기 멈추기') : t('AI 로 제목·설명 쓰기')} onPress={() => { void write(); }} onLongPress={() => nav.menu(t('초안'), genMenu())}>{gen ? <Stop size={16} color={C.text} weight="fill" /> : <Sparkle size={18} color={C.text2} />}</IconButton><IconButton icon={X} accessibilityLabel={t('닫기')} onPress={onClose} /></View>
        <TextInput value={title} onChangeText={setTitle} editable={!gen} placeholder={t('제목')} placeholderTextColor={C.textDim} keyboardAppearance={currentScheme()} style={input} />
        <TextInput value={body} onChangeText={setBody} editable={!gen} multiline placeholder={t('설명 (마크다운)')} placeholderTextColor={C.textDim} keyboardAppearance={currentScheme()} style={[input, { minHeight: 180, textAlignVertical: 'top' }]} />
        <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('기준 브랜치')}</Text>
        <TextInput value={base} onChangeText={setBase} autoCapitalize="none" autoCorrect={false} keyboardAppearance={currentScheme()} style={[input, { fontFamily: v2.font.mono }]} />
        <PressableRow onPress={() => setDraft((v) => !v)} minHeight={44} accessibilityRole="checkbox" accessibilityState={{ checked: draft }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><View style={{ width: 20, height: 20, borderRadius: 5, borderWidth: 1.5, borderColor: draft ? C.text : C.borderStrong, backgroundColor: draft ? C.text : 'transparent' }} /><Text style={{ color: C.text, fontSize: v2.font.size.body }}>{t('초안으로 만들기')}</Text></PressableRow>
        {c.changes + c.staged ? <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('커밋하지 않은 변경 {n}개는 들어가지 않습니다', { n: c.changes + c.staged })}</Text> : null}
        {!st.upstream || st.ahead > 0 ? <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('만들기 전에 이 브랜치를 올립니다')}</Text> : null}
        {err ? <Text style={{ color: C.error, fontSize: v2.font.size.small }}>{err}</Text> : null}
      </ScrollView>
      <View style={{ paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 + bottomPad, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.surface, flexDirection: 'row' }}><Button stretch variant="primary" busy={busy} disabled={!title.trim() || !base.trim() || !!gen} label={t('PR 만들기')} onPress={() => { void go(); }} /></View>
    </View>
  );
}
