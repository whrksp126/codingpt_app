// GitSheets — Git 화면의 시트들(메뉴 · 한 줄 입력 · 에이전트에게 보내기 · 브랜치 · 임시 보관 · 초안 에이전트).
import React, { useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Check, GitBranch, Plus, TerminalWindow, ChatCircle, DotsThree } from '../../components/icons';
import { Button, IconButton, Sheet, PressableRow } from '../../components/ui';
import { v2, currentScheme } from '../../theme/v2Tokens';
import { useWorkspaceShell } from '../../contexts/WorkspaceShellContext';
import agentStateStore, { subscribeAgentState, getAgentStateVersion } from '../../services/agentStateStore';
import convService from '../../services/convService';
import taskService from '../../services/taskService';
import AgentLogo, { AGENT_LOGO_BRANDS } from '../AgentLogo';
import { closeGit } from './gitUi';
import { gitCall, newOpId } from './gitApi';
import { M } from './gitM';
import { ask, copyText, t, type Git } from './useGit';

// 로고 카탈로그 정본 = AgentLogo.tsx — 사본을 두면 새 브랜드(로컬 모델 회사 키 등)가 조용히 빠진다.
const LOGOS = AGENT_LOGO_BRANDS;
export type MenuItem = { label: string; hint?: string; on?: boolean; danger?: boolean; disabled?: boolean; count?: string; run: () => void } | null | { head: string };

export function MenuSheet({ title, items, onClose }: { title: string; items: MenuItem[] | null; onClose: () => void }) {
  const C = v2.colors;
  return (
    <Sheet visible={!!items} onClose={onClose} title={title} paddingHorizontal={8}>
      <ScrollView style={{ maxHeight: 480 }} keyboardShouldPersistTaps="handled">
        {(items || []).map((it, i) => {
          if (!it) return <View key={i} style={{ height: 1, backgroundColor: C.border, marginVertical: 6, marginHorizontal: 12 }} />;
          if ('head' in it) return <Text key={i} style={{ color: C.textDim, fontSize: v2.font.size.caption, paddingHorizontal: 12, paddingTop: 8, paddingBottom: 2 }}>{it.head}</Text>;
          return (
            <PressableRow key={i} disabled={it.disabled} onPress={() => { onClose(); setTimeout(it.run, 260); }} minHeight={46} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, opacity: it.disabled ? 0.4 : 1 }}>
              <View style={{ flex: 1, paddingVertical: 6 }}>
                <Text style={{ color: it.danger ? C.error : C.text, fontSize: v2.font.size.body }}>{it.label}</Text>
                {it.hint ? <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, marginTop: 1 }}>{it.hint}</Text> : null}
              </View>
              {it.count ? <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{it.count}</Text> : null}
              {it.on ? <Check size={16} color={C.text2} weight="bold" /> : null}
            </PressableRow>
          );
        })}
      </ScrollView>
    </Sheet>
  );
}

export function TextSheet({ spec, onClose }: { spec: { title: string; label?: string; value?: string; placeholder?: string; ok: string; multiline?: boolean; check?: (v: string) => string; onSubmit: (v: string) => void } | null; onClose: () => void }) {
  const C = v2.colors;
  const [v, setV] = useState('');
  const [e, setE] = useState('');
  useEffect(() => { setV(spec?.value || ''); setE(''); }, [spec]);
  const go = () => { const s = v.trim(); if (!s) return; const why = spec?.check?.(s); if (why) { setE(why); return; } onClose(); spec?.onSubmit(s); };
  return (
    <Sheet visible={!!spec} onClose={onClose} title={spec?.title}>
      {spec?.label ? <Text style={{ color: C.text3, fontSize: v2.font.size.small, marginBottom: 8 }}>{spec.label}</Text> : null}
      <TextInput autoFocus value={v} onChangeText={setV} multiline={spec?.multiline} placeholder={spec?.placeholder} placeholderTextColor={C.textDim} autoCapitalize="none" autoCorrect={false} keyboardAppearance={currentScheme()}
        style={{ color: C.text, fontSize: v2.font.size.body, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12, paddingVertical: 10, minHeight: spec?.multiline ? 110 : 44, maxHeight: 240, textAlignVertical: spec?.multiline ? 'top' : 'center' }} />
      {e ? <Text style={{ color: C.error, fontSize: v2.font.size.small, marginTop: 6 }}>{e}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}><Button label={t('취소')} onPress={onClose} stretch /><Button label={spec?.ok || t('확인')} variant="primary" onPress={go} disabled={!v.trim()} stretch /></View>
    </Sheet>
  );
}

// ── 에이전트에게 보내기 ───────────────────────────────────────────────────────
export type SendSpec = { title: string; load: () => Promise<string>; onSent?: () => void };
type Target = { id: string; kind: 'term' | 'chat' | 'new'; label: string; agent?: string; brand?: string | null; state?: string; cwd?: string; win?: number; threadId?: string };
/** 글을 보여 주고(고칠 수 있다) 고른 에이전트에게 보낸다. 자동으로 보내지 않는다. */
export function SendSheet({ git, wsId, spec, onClose }: { git: Git; wsId: string; spec: SendSpec | null; onClose: () => void }) {
  const C = v2.colors;
  const S = useWorkspaceShell();
  const ver = useSyncExternalStore(subscribeAgentState, getAgentStateVersion);
  const [text, setText] = useState('');
  const [loading, setLoading] = useState(false);
  const [err, setErr] = useState('');
  const [pick, setPick] = useState<string | null>(null);
  const [chats, setChats] = useState<Target[]>([]);
  const [sending, setSending] = useState(false);
  const ctx = git.ctx;
  const terms = useMemo<Target[]>(() => (ctx ? agentStateStore.listAgentSnaps() : [])
    .filter((s: any) => s.agent && (s.host === 0 || s.host === ctx!.host) && (s.cwd === ctx!.cwd || String(s.cwd).startsWith(ctx!.cwd + '/')))
    .map((s: any) => ({ id: `t:${s.cwd}|${s.win}`, kind: 'term' as const, label: t('터미널 {n}', { n: s.win }), agent: s.agent, brand: s.brand || null, state: s.state, cwd: s.cwd, win: s.win })), [ver, ctx?.cwd, ctx?.host]); // eslint-disable-line react-hooks/exhaustive-deps
  const convOk = ctx ? convService.hostSupportsConv(ctx.host) === true : false;
  const all: Target[] = [...terms, ...chats, ...(convOk ? [{ id: 'new', kind: 'new' as const, label: t('새 채팅에서 시작') }] : [])];
  useEffect(() => {
    if (!spec || !ctx) return;
    let on = true;
    setText(''); setErr(''); setPick(null); setChats([]); setLoading(true); setSending(false);
    spec.load().then((s) => { if (on) setText(s); }).catch((e) => { if (on) setErr(t(M.errorText(e))); }).finally(() => { if (on) setLoading(false); });
    if (convOk) convService.list(ctx.host, { cwd: ctx.cwd, limit: 8 }).then((r: any) => { if (on) setChats((r?.threads || []).map((x: any) => ({ id: 'c:' + x.id, kind: 'chat' as const, label: x.title || t('채팅'), agent: x.agent, brand: x.brand || null, threadId: x.id }))); }).catch(() => {});
    return () => { on = false; };
  }, [spec]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (spec && !pick && all.length) setPick((terms.find((x) => x.state !== 'working') || all[0]).id); }, [spec, all.length]); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async () => {
    const x = all.find((y) => y.id === pick); const body = text.trim();
    if (!x || !body || !ctx) return;
    setSending(true); setErr('');
    try {
      if (x.kind === 'term') await taskService.runInput(ctx.host, x.cwd!, x.win!, body);
      else if (x.kind === 'chat') await convService.send(ctx.host, { threadId: x.threadId!, clientId: newOpId(), text: body, hold: true });
      else {
        const r: any = await convService.create(ctx.host, { cwd: ctx.cwd, text: body, clientId: newOpId() });
        const id = r?.thread?.id;
        if (id) git.say(t('새 채팅에서 시작했습니다'), { label: t('열기'), run: () => { closeGit(); S.openChatThread(wsId, id, r.thread.title || ''); } });
      }
      onClose(); if (x.kind !== 'new') git.say(t('에이전트에게 보냈습니다'));
      spec?.onSent?.();
    } catch (e: any) { setErr(`${t('보내지 못했습니다')} — ${String(e?.message || e)}`); }
    setSending(false);
  };
  return (
    <Sheet visible={!!spec} onClose={onClose} title={spec?.title}>
      <Text style={{ color: C.text3, fontSize: v2.font.size.small, marginBottom: 8 }}>{t('보낼 글을 확인하고 받을 에이전트를 고르세요')}</Text>
      {loading ? <View style={{ height: 140, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.text3} /></View> : (
        <TextInput value={text} onChangeText={setText} multiline keyboardAppearance={currentScheme()} autoCapitalize="none" autoCorrect={false}
          style={{ color: C.text, fontSize: v2.font.size.small, fontFamily: v2.font.mono, backgroundColor: C.elevated2, borderRadius: v2.radius.md, padding: 10, minHeight: 120, maxHeight: 220, textAlignVertical: 'top' }} />
      )}
      <ScrollView style={{ maxHeight: 220, marginTop: 8 }} keyboardShouldPersistTaps="handled">
        {all.map((x) => (
          <PressableRow key={x.id} selected={pick === x.id} onPress={() => setPick(x.id)} minHeight={44} accessibilityRole="radio" accessibilityState={{ selected: pick === x.id }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 }}>
            {LOGOS.has(x.brand || x.agent || '') ? <AgentLogo brand={(x.brand || x.agent) as any} size={16} color={C.text2} /> : x.kind === 'new' ? <Plus size={16} color={C.text2} /> : x.kind === 'chat' ? <ChatCircle size={16} color={C.text2} /> : <TerminalWindow size={16} color={C.text2} />}
            <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.body }}>{x.label}</Text>
            <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{x.kind === 'chat' ? t('채팅') : x.kind === 'new' ? '' : x.state === 'working' ? t('작업 중') : x.state === 'permission' ? t('승인 대기') : t('입력 대기')}</Text>
            {pick === x.id ? <Check size={16} color={C.text} weight="bold" /> : null}
          </PressableRow>
        ))}
        {!all.length ? <Text style={{ color: C.textDim, fontSize: v2.font.size.small, padding: 10 }}>{t('이 폴더에서 돌고 있는 에이전트가 없습니다. 터미널에서 에이전트를 켜거나 글을 복사하세요')}</Text> : null}
      </ScrollView>
      {err ? <Text style={{ color: C.error, fontSize: v2.font.size.small, marginTop: 6 }}>{err}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <Button label={t('글 복사')} onPress={() => { if (copyText(text)) git.say(t('복사했습니다')); }} disabled={!text} stretch />
        <Button label={t('보내기')} variant="primary" busy={sending} disabled={!pick || !text.trim() || loading} onPress={send} stretch />
      </View>
    </Sheet>
  );
}

// ── 브랜치 ────────────────────────────────────────────────────────────────────
const BAD_NAME = /[\s~^:?*[\\]|\.\.|^-|^\/|\/$|\.lock$|@\{/;
export function BranchSheet({ git, open, mode, onClose, onRename }: { git: Git; open: boolean; mode: 'switch' | 'base'; onClose: () => void; onRename: (name: string) => void }) {
  const C = v2.colors;
  const [q, setQ] = useState('');
  const [B, setB] = useState<any>(null);
  const [err, setErr] = useState('');
  const [menu, setMenu] = useState<{ name: string; items: MenuItem[] } | null>(null);
  useEffect(() => { if (!open || !git.ctx) return; setQ(''); setB(null); setErr(''); gitCall(git.ctx, 'git.repo.branches').then(setB).catch((e) => setErr(t(M.errorText(e)))); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const st = git.st;
  const block = mode === 'base' ? '' : st?.operation ? t('{name} 을(를) 끝내거나 중단한 뒤 바꿀 수 있습니다', { name: t(M.OP_NAME[st.operation.kind] || '작업') }) : M.countsOf(st).conflicts ? t('충돌을 먼저 해결해 주세요') : '';
  const checkout = async (branch: string) => {
    onClose();
    const go = (dirty?: string) => git.act('checkout', 'git.repo.checkout', { branch, ...(dirty ? { dirty } : {}) }, true);
    try { await go(); } catch (e: any) {
      if (e.code !== 'DIRTY_OVERWRITE') { git.say(t(M.errorText(e))); return; }
      const n = M.countsOf(git.st);
      if (!await ask({ title: '변경을 임시 보관하고 바꿀까요?', text: '커밋하지 않은 변경 {n}개가 "{branch}" 의 파일과 겹칩니다. 임시 보관 목록에 넣고 브랜치를 바꿉니다.', ok: '보관하고 바꾸기' }, { n: n.changes + n.staged, branch }, false)) return;
      try { await go('stash'); git.say(t('변경을 임시 보관했습니다')); } catch (er: any) { git.say(t(M.errorText(er))); }
    }
  };
  const del = async (b: any) => {
    onClose();
    if (!await ask(M.CONFIRM.branch_delete, { name: b.name })) return;
    const go = (force: boolean) => git.act('branch', 'git.repo.branch.delete', { name: b.name, force, confirm: true }, true);
    try {
      let r: any;
      try { r = await go(false); } catch (e: any) { if (e.code !== 'NOT_MERGED') throw e; if (!await ask(M.CONFIRM.branch_force, { name: b.name })) return; r = await go(true); }
      if (r) git.say(t('브랜치를 지웠습니다'), { label: t('되살리기'), run: () => { void git.act('branch', 'git.repo.branch.create', { name: r.name, from: r.sha, checkout: false }); } });
    } catch (e: any) { git.say(t(M.errorText(e))); }
  };
  const k = q.trim(); const lk = k.toLowerCase();
  const names = new Set((B?.local || []).map((b: any) => b.name));
  const local = (B?.local || []).filter((b: any) => !lk || b.name.toLowerCase().includes(lk)).slice(0, 60);
  const remote = (B?.remote || []).filter((b: any) => (!lk || b.name.toLowerCase().includes(lk)) && (mode === 'base' || !names.has(b.name.slice(b.name.indexOf('/') + 1)))).slice(0, 60);
  const row = (b: any, sub: string, fn: (() => void) | null, more?: () => void) => (
    <PressableRow key={b.name} disabled={!fn} onPress={fn || undefined} onLongPress={more} minHeight={46} selected={mode === 'base' ? b.name === st?.base : b.current} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 10, opacity: fn || b.current ? 1 : 0.45 }}>
      {(mode === 'base' ? b.name === st?.base : b.current) ? <Check size={16} color={C.text} weight="bold" /> : <GitBranch size={16} color={C.text3} />}
      <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.body }}>{b.name}</Text>
      <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{sub}</Text>
      {more ? <IconButton icon={DotsThree} accessibilityLabel={t('더 보기')} onPress={more} /> : <View style={{ width: 10 }} />}
    </PressableRow>
  );
  return (
    <>
      <Sheet visible={open} onClose={onClose} title={mode === 'base' ? t('기준 브랜치') : t('브랜치')}>
        <TextInput value={q} onChangeText={setQ} placeholder={mode === 'base' ? t('브랜치 찾기') : t('브랜치 찾기 또는 새 이름')} placeholderTextColor={C.textDim} autoCapitalize="none" autoCorrect={false} keyboardAppearance={currentScheme()}
          style={{ color: C.text, fontSize: v2.font.size.body, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12, height: 44 }} />
        {block ? <Text style={{ color: C.warn, fontSize: v2.font.size.small, marginTop: 8 }}>{block}</Text> : null}
        <ScrollView style={{ height: 380, marginTop: 8 }} keyboardShouldPersistTaps="handled">
          {err ? <Text style={{ color: C.textDim, padding: 12 }}>{err}</Text> : !B ? <ActivityIndicator style={{ margin: 20 }} color={C.text3} /> : null}
          {mode === 'switch' ? local.map((b: any) => row(b, b.worktree ? t('{dir} 에서 사용 중', { dir: b.worktree }) : b.current ? t('지금') : [b.ahead ? `↑${b.ahead}` : '', b.behind ? `↓${b.behind}` : ''].filter(Boolean).join(' '), b.current || b.worktree || block ? null : () => { void checkout(b.name); },
            () => setMenu({ name: b.name, items: [
              { label: t('이름 복사'), run: () => { copyText(b.name); git.say(t('복사했습니다')); } },
              { label: t('이름 바꾸기…'), disabled: !!b.worktree, run: () => { onClose(); setTimeout(() => onRename(b.name), 300); } },
              { label: t('이 브랜치를 여기로 병합'), disabled: b.current || !!block, run: () => { onClose(); void git.act('merge', 'git.repo.merge', { ref: b.name }); } },
              { label: t('지우기…'), danger: true, disabled: b.current || !!b.worktree, run: () => { void del(b); } },
            ] }))) : local.filter((b: any) => !b.current).map((b: any) => row(b, '', () => { git.setBase(b.name); onClose(); }))}
          {remote.map((b: any) => row(b, t('원격'), mode === 'base' ? () => { git.setBase(b.name); onClose(); } : block ? null : () => { void checkout(b.name); }))}
          {mode === 'switch' && k && B && !names.has(k) && !BAD_NAME.test(k) ? (
            <PressableRow onPress={() => { onClose(); void git.act('branch', 'git.repo.branch.create', { name: k }); }} minHeight={46} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 }}>
              <Plus size={16} color={C.text2} /><Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.body }}>{t('"{name}" 브랜치 만들기', { name: k })}</Text>
            </PressableRow>
          ) : null}
        </ScrollView>
        <MenuSheet title={menu?.name || ''} items={menu?.items || null} onClose={() => setMenu(null)} />
      </Sheet>
    </>
  );
}
export const branchNameError = (v: string) => (BAD_NAME.test(v) ? t('브랜치 이름으로 쓸 수 없습니다') : '');

export function StashSheet({ git, open, onClose, onView }: { git: Git; open: boolean; onClose: () => void; onView: (sha: string, title: string) => void }) {
  const C = v2.colors;
  const [items, setItems] = useState<any[] | null>(null);
  const load = () => { if (git.ctx) gitCall(git.ctx, 'git.repo.stashes').then((r: any) => setItems(r.items)).catch((e) => { setItems([]); git.say(t(M.errorText(e))); }); };
  useEffect(() => { if (open) { setItems(null); load(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const run = async (action: string, sha: string) => {
    if (action === 'drop' && !await ask(M.CONFIRM.stash_drop)) return;
    const r = await git.act('stash', 'git.repo.stash', { action, sha, ...(action === 'drop' ? { confirm: true } : {}) });
    if (r) git.say(action === 'drop' ? t('버렸습니다') : t('꺼냈습니다'));
    if (action === 'drop') load(); else onClose();
  };
  return (
    <Sheet visible={open} onClose={onClose} title={t('임시 보관')}>
      <ScrollView style={{ maxHeight: 420 }}>
        {!items ? <ActivityIndicator style={{ margin: 20 }} color={C.text3} /> : !items.length ? <Text style={{ color: C.textDim, padding: 12, textAlign: 'center' }}>{t('보관한 변경이 없습니다')}</Text> : items.map((x) => (
          <View key={x.sha} style={{ paddingVertical: 10, borderBottomWidth: 1, borderBottomColor: C.border }}>
            <PressableRow onPress={() => { onClose(); onView(x.sha, x.subject); }} minHeight={40}><Text numberOfLines={2} style={{ color: C.text, fontSize: v2.font.size.body }}>{x.subject}</Text><Text style={{ color: C.textDim, fontSize: v2.font.size.caption, marginTop: 2 }}>{new Date(x.at).toLocaleString()}</Text></PressableRow>
            <View style={{ flexDirection: 'row', gap: 8, marginTop: 8 }}><Button size="sm" label={t('꺼내기')} onPress={() => { void run('pop', x.sha); }} /><Button size="sm" label={t('적용만')} onPress={() => { void run('apply', x.sha); }} /><Button size="sm" variant="danger" label={t('버리기')} onPress={() => { void run('drop', x.sha); }} /></View>
          </View>
        ))}
      </ScrollView>
    </Sheet>
  );
}

// 초안을 쓸 에이전트·언어(기기별 기억).
const GEN_KEY = 'cpt.git.agent';
let genCache: { agent?: string; lang?: string } = {};
void AsyncStorage.getItem(GEN_KEY).then((v) => { try { genCache = JSON.parse(v || '{}') || {}; } catch (_) { genCache = {}; } }).catch(() => {});
export const genOpts = () => ({ ...(genCache.agent ? { agent: genCache.agent } : {}), ...(genCache.lang ? { lang: genCache.lang } : {}) });
export function genMenu(): MenuItem[] {
  const set = (p: any) => { genCache = { ...genCache, ...p }; void AsyncStorage.setItem(GEN_KEY, JSON.stringify(genCache)).catch(() => {}); };
  return [{ head: t('초안을 쓸 에이전트') }, ...[['', t('자동')], ['claude', 'Claude'], ['codex', 'Codex'], ['gemini', 'Gemini']].map(([v, label]) => ({ label, on: (genCache.agent || '') === v, run: () => set({ agent: v }) })), null,
    { head: t('언어') }, ...[['', t('최근 커밋과 같게')], ['ko', '한국어'], ['en', 'English']].map(([v, label]) => ({ label, on: (genCache.lang || '') === v, run: () => set({ lang: v }) }))];
}
