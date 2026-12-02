// GitDiff — 폰 diff 리뷰(한 파일씩). 참고 앱 폰: 머리(뒤로·파일 칩·앞뒤) → 줄 → 바닥(스테이지·다음 파일 / 봤음·다음 파일).
//  줄을 누르면 메모, 길게 누르면 범위의 시작(끝 줄을 누르면 그 범위에 메모). 메모는 PC 와 같은 데몬 저장소다.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, FlatList, Image, Pressable, ScrollView, Text, TextInput, View } from 'react-native';
import { CaretLeft, CaretRight, Check, DotsThree, PaperPlaneTilt, PencilSimple, Trash, X } from '../../components/icons';
import { Button, EmptyState, IconButton, PressableRow, Sheet } from '../../components/ui';
import { v2, tint, currentScheme } from '../../theme/v2Tokens';
import { haptic } from '../../animations/haptics';
import { FileTypeIcon } from '../fileIcons';
import { parseHunks, type DiffLine } from '../ide/diffParse';
import { gitCall, newOpId, type GitFile, type GitNote } from './gitApi';
import { M } from './gitM';
import { copyText, t, type Git } from './useGit';
import { sendNotesSpec, statusColor, type DiffTarget, type Nav } from './GitChanges';

const viewed = new Map<string, string>();
const sigOf = (f: GitFile) => `${f.status}${f.additions}.${f.deletions}.${(f.diffText || '').length}`;
type Row = { k: string; type: 'hunk'; text: string; sub: string } | { k: string; type: 'line'; ln: DiffLine; mate: DiffLine | null } | { k: string; type: 'note'; n: GitNote; stale: boolean } | { k: string; type: 'hint'; text: string; btn?: string };
type Draft = { side: 'old' | 'new'; a: number; b: number; id?: string; quote: string; newId: string };

export default function GitDiff({ git, target, nav, onClose, bottomPad }: { git: Git; target: DiffTarget; nav: Nav; onClose: () => void; bottomPad: number }) {
  const C = v2.colors;
  const ctx = git.ctx!;
  const [files, setFiles] = useState<GitFile[] | null>(null);
  const [meta, setMeta] = useState<any>(null);
  const [err, setErr] = useState('');
  const [idx, setIdx] = useState(0);
  const [filesOpen, setFilesOpen] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [body, setBody] = useState('');
  const [anchor, setAnchor] = useState<{ side: 'old' | 'new'; no: number } | null>(null);
  const [saving, setSaving] = useState(false);
  const [ws, setWs] = useState(false);
  const [wide, setWide] = useState<Record<string, number>>({});
  const [, bump] = useState(0);
  const list = useRef<FlatList<Row>>(null);
  const jumped = useRef('');
  const params = useCallback((x: any = {}) => ({ scope: target.scope, ...(target.sha ? { sha: target.sha } : {}), ...(target.base ? { base: target.base } : {}), ...(ws ? { ignoreWs: true } : {}), ...x }), [target, ws]);
  const load = useCallback(async (keepPath?: string) => {
    try {
      const r: any = await gitCall(ctx, 'git.repo.diff', params());
      setFiles(r.files); setMeta(r); setErr('');
      const want = keepPath || target.path;
      const i = want ? r.files.findIndex((f: GitFile) => f.path === want) : 0;
      if (want && i < 0 && !keepPath) git.say(t('그 파일의 변경이 이미 없습니다'));
      setIdx((cur) => (i >= 0 ? i : Math.max(0, Math.min(cur, r.files.length - 1))));
    } catch (e: any) { setErr(t(M.errorText(e))); }
  }, [ctx, params, target.path]); // eslint-disable-line react-hooks/exhaustive-deps
  const curPath = files?.[idx]?.path;
  const curRef = useRef<string | undefined>(undefined); curRef.current = curPath;
  useEffect(() => { setFiles(null); jumped.current = ''; void load(); }, [target]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (files) void load(curRef.current); }, [ws]); // eslint-disable-line react-hooks/exhaustive-deps
  // 저장소가 바뀌면(스테이지·에이전트 수정) 다시 — 메모를 쓰는 중이면 건드리지 않는다.
  const rev = git.st?.rev;
  const revRef = useRef(rev);
  useEffect(() => { if (rev && rev !== revRef.current) { revRef.current = rev; if (files && !draft && target.scope !== 'commit' && target.scope !== 'stash') void load(curRef.current); } }, [rev, draft]); // eslint-disable-line react-hooks/exhaustive-deps

  const f = files?.[idx] || null;
  const fetchOne = useCallback(async (g: GitFile, context?: number) => {
    try { const r: any = await gitCall(ctx, 'git.repo.diff', params({ path: g.path, ...(context ? { context } : {}) })); const x = r.files[0]; setFiles((l) => (l || []).map((y) => (y.path === g.path ? { ...y, diffText: x.diffText || '', omitted: false, truncated: !!x.truncated } : y))); } catch (e: any) { git.say(t(M.errorText(e))); }
  }, [ctx, params]); // eslint-disable-line react-hooks/exhaustive-deps
  const here = (n: GitNote) => (n.sha ? n.sha === target.sha : target.scope !== 'commit' && target.scope !== 'stash');
  const rows = useMemo<Row[]>(() => {
    const out: Row[] = [];
    if (!f) return out;
    const mine = git.notes.filter((n) => n.path === f.path && here(n));
    const hunks = f.binary || (f.omitted && f.diffText == null) ? [] : parseHunks(f.diffText || '');
    const text = new Map<string, string>();
    for (const h of hunks) for (const ln of h.lines) { if (ln.newNo != null) text.set(`new:${ln.newNo}`, ln.text); if (ln.oldNo != null) text.set(`old:${ln.oldNo}`, ln.text); }
    const stale = (n: GitNote) => M.noteStale(n, (s: string, l: number) => text.get(`${s}:${l}`) ?? null);
    for (const n of mine) if (!n.line) out.push({ k: 'n' + n.id, type: 'note', n, stale: false });
    if (f.oldPath) out.push({ k: 'ren', type: 'hint', text: t('{path} 에서 이름이 바뀌었습니다', { path: f.oldPath }) });
    if (f.binary) { out.push({ k: 'bin', type: 'hint', text: t('바이너리 파일입니다') }); return out; }
    if (f.omitted && f.diffText == null) { out.push({ k: 'om', type: 'hint', text: t('큰 변경은 눌러야 불러옵니다'), btn: t('diff 불러오기') }); return out; }
    if (!hunks.length) { out.push({ k: 'none', type: 'hint', text: f.status === 'R' ? t('이름만 바뀌었습니다') : f.status === 'U' || f.status === 'A' ? t('빈 파일입니다') : ws ? t('공백만 바뀌었습니다') : t('내용 변경이 없습니다(권한 등)') }); return out; }
    const placed = new Set<string>();
    hunks.forEach((h, hi) => {
      out.push({ k: 'h' + hi, type: 'hunk', text: h.header.replace(/^(@@ [^@]* @@).*$/, '$1'), sub: h.header.replace(/^@@ [^@]* @@ ?/, '') });
      const mate = new Map<DiffLine, DiffLine>();
      for (const p of M.pairLines(h.lines)) if (p.left && p.right && p.left !== p.right) { mate.set(p.left, p.right); mate.set(p.right, p.left); }
      h.lines.forEach((ln, li) => {
        out.push({ k: `${hi}.${li}`, type: 'line', ln, mate: mate.get(ln) || null });
        for (const n of mine) if (n.line && !placed.has(n.id) && ((n.side === 'old' && ln.type !== 'add' && ln.oldNo === n.line) || (n.side === 'new' && ln.type !== 'del' && ln.newNo === n.line))) { placed.add(n.id); out.push({ k: 'n' + n.id, type: 'note', n, stale: stale(n) }); }
      });
    });
    const lost = mine.filter((n) => n.line && !placed.has(n.id));
    if (lost.length) { out.push({ k: 'lost', type: 'hint', text: t('지금 diff 에 없는 줄의 메모') }); for (const n of lost) out.push({ k: 'n' + n.id, type: 'note', n, stale: true }); }
    if (f.truncated) out.push({ k: 'tr', type: 'hint', text: t('파일이 커서 앞부분만 보입니다'), btn: t('더 불러오기') });
    return out;
  }, [f, git.notes, ws]); // eslint-disable-line react-hooks/exhaustive-deps
  // 메모에서 왔으면 그 줄로.
  useEffect(() => {
    if (!f || !target.line || f.path !== target.path) return;
    const key = `${target.path}:${target.line}`; if (jumped.current === key) return;
    const i = rows.findIndex((r) => r.type === 'line' && (r.ln.newNo === target.line || r.ln.oldNo === target.line));
    if (i > 0) { jumped.current = key; setTimeout(() => list.current?.scrollToIndex({ index: Math.max(0, i - 4), animated: false }), 200); }
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const go = (d: number) => { if (!files) return; const n = idx + d; if (n < 0 || n >= files.length) return; haptic.keyPress(); setIdx(n); setAnchor(null); list.current?.scrollToOffset({ offset: 0, animated: false }); };
  const pickLine = (ln: DiffLine, long: boolean) => {
    if (ln.type === 'meta') return;
    const side = ln.type === 'del' ? 'old' as const : 'new' as const; const no = side === 'old' ? ln.oldNo : ln.newNo;
    if (no == null) return;
    if (long) { haptic.keyPress(); setAnchor({ side, no }); return; }
    const a = anchor && anchor.side === side ? anchor.no : no;
    setAnchor(null); setBody(''); setDraft({ side, a: Math.min(a, no), b: Math.max(a, no), quote: ln.text, newId: newOpId() });
  };
  const save = async () => {
    if (!draft || !f || !body.trim()) return;
    setSaving(true);
    try {
      const r: any = await gitCall(ctx, 'git.note.save', draft.id ? { id: draft.id, body: body.trim() } : { newId: draft.newId, path: f.path, side: draft.side, startLine: draft.a, line: draft.b, body: body.trim(), quote: draft.quote, scope: target.scope === 'stash' ? 'commit' : target.scope, ...(target.sha ? { sha: target.sha } : {}) });
      git.setNotes((l: GitNote[]) => [...l.filter((n) => n.id !== r.note.id), r.note]); setDraft(null);
    } catch (e: any) { git.say(t(M.errorText(e))); }
    setSaving(false);
  };
  const vKey = (g: GitFile) => `${ctx.host}|${ctx.cwd}|${target.scope}|${target.sha || ''}|${g.path}`;
  const isViewed = (g: GitFile) => viewed.get(vKey(g)) === sigOf(g);
  const next = () => { const n = (files || []).findIndex((g, i) => i > idx && !isViewed(g)); const m = n >= 0 ? n : (files || []).findIndex((g) => !isViewed(g)); if (m >= 0) { setIdx(m); list.current?.scrollToOffset({ offset: 0, animated: false }); } else git.say(t('모든 파일을 봤습니다')); };
  const entry = f ? git.st?.entries.find((e) => e.path === f.path && (target.scope === 'staged' ? e.area === 'staged' : e.area === 'unstaged' || e.area === 'untracked')) : null;

  const header = (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 6, minHeight: 48, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: C.surface }}>
      <IconButton icon={CaretLeft} accessibilityLabel={t('뒤로')} onPress={onClose} />
      <PressableRow onPress={() => setFilesOpen(true)} minHeight={40} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 8 }}>
        {f ? <FileTypeIcon name={M.baseName(f.path)} size={16} /> : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.label, fontWeight: '500' }}>{f ? M.baseName(f.path) : target.title}</Text>
          <Text numberOfLines={1} style={{ color: C.textDim, fontSize: 11.5 }}>{files ? `${files.length ? idx + 1 : 0}/${meta?.total ?? files.length} · ${target.title}` : target.title}</Text>
        </View>
        {f ? <Text style={{ fontSize: 11 }}><Text style={{ color: C.success }}>{`+${f.additions} `}</Text><Text style={{ color: C.error }}>{`−${f.deletions}`}</Text></Text> : null}
      </PressableRow>
      <IconButton size={34} icon={CaretLeft} accessibilityLabel={t('이전 파일')} disabled={idx <= 0} onPress={() => go(-1)} />
      <IconButton size={34} icon={CaretRight} accessibilityLabel={t('다음 파일')} disabled={!files || idx >= files.length - 1} onPress={() => go(1)} />
      <IconButton size={34} icon={DotsThree} accessibilityLabel={t('더 보기')} onPress={() => nav.menu(f ? M.baseName(f.path) : t('변경'), [
        { label: t('파일 전체에 메모'), disabled: !f, run: () => { setBody(''); setDraft({ side: 'new', a: 0, b: 0, quote: '', newId: newOpId() }); } },
        { label: t('메모 {n}개 보내기', { n: git.notes.length }), disabled: !git.notes.length, run: () => nav.send(sendNotesSpec(git)) }, null,
        { label: f && wide[f.path] ? t('앞뒤 줄이기') : t('앞뒤 더 보기'), disabled: !f || !!f.binary, run: () => { const w = wide[f!.path] ? 0 : 25; setWide((m) => ({ ...m, [f!.path]: w })); void fetchOne(f!, w || undefined); } },
        { label: t('공백 변경 무시'), on: ws, run: () => setWs((v) => !v) }, null,
        { label: t('편집기에서 열기'), disabled: !f || f.status === 'D', run: () => nav.edit(f!.path) }, { label: t('diff 복사'), disabled: !f?.diffText, run: () => { copyText(f!.diffText || ''); git.say(t('복사했습니다')); } }, { label: t('경로 복사'), disabled: !f, run: () => { copyText(f!.path); git.say(t('복사했습니다')); } },
        ...(entry ? [null, { label: t('변경 버리기…'), danger: true, disabled: !!git.busy || !!entry.submodule, run: () => { void git.discard([entry]); } }] : []),
      ])} />
    </View>
  );
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.base }}>
      {header}
      {err ? <EmptyState centered title={err} action={{ label: t('다시 시도'), onPress: () => { void load(); } }} /> : !files ? <ActivityIndicator style={{ marginTop: 60 }} color={C.text3} /> : !f ? <EmptyState centered title={t('볼 변경이 없습니다')} /> : (
        <FlatList ref={list} data={rows} keyExtractor={(r) => r.k} initialNumToRender={40} maxToRenderPerBatch={60} windowSize={11} contentContainerStyle={{ paddingBottom: 60 }}
          onScrollToIndexFailed={(i) => { list.current?.scrollToOffset({ offset: i.averageItemLength * i.index, animated: false }); }}
          ListFooterComponent={f.binary ? <ImagePair git={git} f={f} target={target} mergeBase={meta?.mergeBase} /> : null}
          renderItem={({ item }) => item.type === 'hunk' ? (
            <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingVertical: 4, backgroundColor: tint(C.info, 0.08) }}><Text style={{ color: C.textDim, fontSize: 11, fontFamily: v2.font.mono }}>{item.text}</Text><Text numberOfLines={1} style={{ flex: 1, color: C.textDim, fontSize: 11, fontFamily: v2.font.mono }}>{item.sub}</Text></View>
          ) : item.type === 'hint' ? (
            <View style={{ padding: 16, alignItems: 'center', gap: 10 }}><Text style={{ color: C.textDim, fontSize: v2.font.size.small, textAlign: 'center' }}>{item.text}</Text>{item.btn ? <Button size="sm" label={item.btn} style={{ alignSelf: 'center' }} onPress={() => { void fetchOne(f); }} /> : null}</View>
          ) : item.type === 'note' ? <NoteCard n={item.n} stale={item.stale} onEdit={() => { setBody(item.n.body); setDraft({ side: item.n.side, a: item.n.startLine, b: item.n.line, id: item.n.id, quote: '', newId: '' }); }} onSend={() => nav.send(sendNotesSpec(git, [item.n.id]))} onDelete={() => { gitCall(ctx, 'git.note.remove', { ids: [item.n.id] }).then((r: any) => git.setNotes(r.items || [])).catch((e) => git.say(t(M.errorText(e)))); }} />
            : <Line ln={item.ln} mate={item.mate} marked={!!anchor && (anchor.side === 'old' ? item.ln.oldNo : item.ln.newNo) === anchor.no && (anchor.side === 'old') === (item.ln.type === 'del')} onPress={() => pickLine(item.ln, false)} onLongPress={() => pickLine(item.ln, true)} />}
        />
      )}
      {anchor ? <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 16, paddingRight: 6, backgroundColor: C.elevated2 }}><Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.small }}>{t('{n}번째 줄부터 — 끝 줄을 누르세요', { n: anchor.no })}</Text><IconButton icon={X} accessibilityLabel={t('취소')} onPress={() => setAnchor(null)} /></View> : null}
      {f ? (
        <View style={{ flexDirection: 'row', gap: 8, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 8 + bottomPad, borderTopWidth: 1, borderTopColor: C.border, backgroundColor: C.surface }}>
          {entry && target.scope === 'unstaged' ? <Button stretch variant="primary" label={t('스테이지 · 다음 파일')} disabled={!!git.busy} onPress={async () => { await git.stage([f.path]); }} /> : entry && target.scope === 'staged' ? <Button stretch label={t('스테이지 해제')} disabled={!!git.busy} onPress={() => { void git.unstage([f.path]); }} /> : null}
          <Button stretch label={isViewed(f) ? t('봤음 취소') : t('봤음 · 다음 파일')} icon={isViewed(f) ? <Check size={15} color={C.text} /> : undefined} onPress={() => { if (isViewed(f)) { viewed.delete(vKey(f)); bump((n) => n + 1); } else { viewed.set(vKey(f), sigOf(f)); next(); bump((n) => n + 1); } }} />
        </View>
      ) : null}
      <Sheet visible={filesOpen} onClose={() => setFilesOpen(false)} title={t('파일 {n}개', { n: files?.length || 0 })} paddingHorizontal={8}>
        <FlatList data={files || []} style={{ maxHeight: 480 }} keyExtractor={(g) => g.path} renderItem={({ item: g, index }) => (
          <PressableRow selected={index === idx} minHeight={46} onPress={() => { setIdx(index); setFilesOpen(false); list.current?.scrollToOffset({ offset: 0, animated: false }); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 }}>
            <FileTypeIcon name={M.baseName(g.path)} size={16} /><View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: isViewed(g) ? C.text3 : C.text, fontSize: v2.font.size.label }}>{M.baseName(g.path)}</Text><Text numberOfLines={1} style={{ color: C.textDim, fontSize: 11 }}>{M.dirName(g.path)}</Text></View>
            {isViewed(g) ? <Check size={14} color={C.text3} /> : null}<Text style={{ color: C.success, fontSize: 11 }}>{g.additions ? `+${g.additions}` : ''}</Text><Text style={{ color: C.error, fontSize: 11 }}>{g.deletions ? `−${g.deletions}` : ''}</Text><Text style={{ color: statusColor(g.status), fontSize: 12, fontWeight: '700', width: 16, textAlign: 'center' }}>{g.status}</Text>
          </PressableRow>
        )} />
      </Sheet>
      <Sheet visible={!!draft} onClose={() => setDraft(null)} dismissable={!body.trim() || saving} title={draft ? `${draft.id ? t('메모 고치기') : t('메모')} · ${t(M.noteWhere({ line: draft.b, startLine: draft.a }).text, M.noteWhere({ line: draft.b, startLine: draft.a }).vars)}` : ''}>
        {draft?.quote ? <ScrollView horizontal style={{ backgroundColor: C.elevated2, borderRadius: v2.radius.sm, marginBottom: 8, maxHeight: 34 }}><Text style={{ color: C.text3, fontFamily: v2.font.mono, fontSize: 12, padding: 8 }}>{draft.quote}</Text></ScrollView> : null}
        <TextInput autoFocus multiline value={body} onChangeText={setBody} placeholder={t('에이전트에게 전할 메모')} placeholderTextColor={C.textDim} keyboardAppearance={currentScheme()} style={{ color: C.text, fontSize: v2.font.size.body, backgroundColor: C.elevated2, borderRadius: v2.radius.md, padding: 12, minHeight: 96, maxHeight: 220, textAlignVertical: 'top' }} />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}><Button stretch label={t('취소')} onPress={() => setDraft(null)} /><Button stretch variant="primary" label={draft?.id ? t('저장') : t('메모 달기')} busy={saving} disabled={!body.trim()} onPress={() => { void save(); }} /></View>
      </Sheet>
    </View>
  );
}

const Line = React.memo(function Line({ ln, mate, marked, onPress, onLongPress }: { ln: DiffLine; mate: DiffLine | null; marked: boolean; onPress: () => void; onLongPress: () => void }) {
  const C = v2.colors;
  const bg = marked ? tint(C.info, 0.35) : ln.type === 'add' ? tint(C.success, 0.13) : ln.type === 'del' ? tint(C.error, 0.13) : 'transparent';
  const r = !mate ? null : ln.type === 'del' ? M.changedRange(ln.text, mate.text) : M.changedRange(mate.text, ln.text);
  const [a, z] = r ? (ln.type === 'del' ? r[0] : r[1]) : [0, 0];
  const hl = tint(ln.type === 'del' ? C.error : C.success, 0.34);
  return (
    <Pressable onPress={onPress} onLongPress={onLongPress} delayLongPress={300} disabled={ln.type === 'meta'} accessibilityLabel={`${ln.type === 'add' ? t('추가') : ln.type === 'del' ? t('삭제') : ''} ${ln.newNo ?? ln.oldNo ?? ''} ${ln.text}`} android_ripple={{ color: C.pressed }} style={{ flexDirection: 'row', paddingRight: 8, backgroundColor: bg }}>
      <Text style={{ width: 42, textAlign: 'right', paddingRight: 6, color: C.textDim, fontSize: 10.5, lineHeight: 18, fontFamily: v2.font.mono }}>{ln.type === 'del' ? ln.oldNo : ln.newNo}</Text>
      <Text style={{ width: 12, color: C.textDim, fontSize: 11, lineHeight: 18, fontFamily: v2.font.mono }}>{ln.type === 'add' ? '+' : ln.type === 'del' ? '−' : ''}</Text>
      <Text style={{ flex: 1, color: ln.type === 'meta' ? C.textDim : C.text, fontSize: 12, lineHeight: 18, fontFamily: v2.font.mono }}>{r && z > a ? <>{ln.text.slice(0, a)}<Text style={{ backgroundColor: hl }}>{ln.text.slice(a, z)}</Text>{ln.text.slice(z)}</> : ln.text || ' '}</Text>
    </Pressable>
  );
});
function NoteCard({ n, stale, onEdit, onSend, onDelete }: { n: GitNote; stale: boolean; onEdit: () => void; onSend: () => void; onDelete: () => void }) {
  const C = v2.colors; const w = M.noteWhere(n);
  return (
    <View style={{ marginLeft: 42, marginRight: 12, marginVertical: 6, paddingLeft: 12, paddingVertical: 6, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.borderControl, backgroundColor: C.elevated }}>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ flex: 1, color: C.textDim, fontSize: 11.5 }}>{t(w.text, w.vars)}{n.side === 'old' ? ` · ${t('이전 내용')}` : ''}{stale ? <Text style={{ color: C.warn }}>{` · ${t('줄이 바뀜')}`}</Text> : null}</Text>
        <IconButton size={30} iconSize={15} icon={PaperPlaneTilt} accessibilityLabel={t('이 메모만 보내기')} onPress={onSend} /><IconButton size={30} iconSize={15} icon={PencilSimple} accessibilityLabel={t('메모 고치기')} onPress={onEdit} /><IconButton size={30} iconSize={15} icon={Trash} accessibilityLabel={t('메모 지우기')} onPress={onDelete} />
      </View>
      <Text selectable style={{ color: C.text, fontSize: v2.font.size.label, paddingRight: 12, paddingBottom: 4 }}>{n.body}</Text>
    </View>
  );
}
const MIME: Record<string, string> = { png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif', webp: 'image/webp', bmp: 'image/bmp' };
function ImagePair({ git, f, target, mergeBase }: { git: Git; f: GitFile; target: DiffTarget; mergeBase?: string }) {
  const C = v2.colors;
  const mime = MIME[(f.path.split('.').pop() || '').toLowerCase()];
  const [uri, setUri] = useState<(string | null)[]>([null, null]);
  useEffect(() => {
    if (!mime) return undefined;
    let on = true;
    const refs = target.scope === 'commit' || target.scope === 'stash' ? [null, target.sha] : target.scope === 'staged' ? ['HEAD', 'index'] : target.scope === 'branch' ? [mergeBase, 'HEAD'] : ['HEAD', 'worktree'];
    refs.forEach((ref, i) => {
      if (!ref || (i === 0 && (f.status === 'A' || f.status === 'U')) || (i === 1 && f.status === 'D')) return;
      gitCall(git.ctx!, 'git.repo.blob', { path: i === 0 && f.oldPath ? f.oldPath : f.path, ref }).then((r: any) => { if (on && r.base64) setUri((u) => { const x = u.slice(); x[i] = `data:${mime};base64,${r.base64}`; return x; }); }).catch(() => {});
    });
    return () => { on = false; };
  }, [f.path]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!mime) return null;
  return <View style={{ flexDirection: 'row', gap: 10, padding: 12 }}>{[t('이전'), t('지금')].map((l, i) => <View key={l} style={{ flex: 1 }}><Text style={{ color: C.textDim, fontSize: 11.5, marginBottom: 6 }}>{l}</Text>{uri[i] ? <Image source={{ uri: uri[i]! }} resizeMode="contain" style={{ width: '100%', height: 220, borderWidth: 1, borderColor: C.border }} /> : <Text style={{ color: C.textDim }}>{t('없음')}</Text>}</View>)}</View>;
}
