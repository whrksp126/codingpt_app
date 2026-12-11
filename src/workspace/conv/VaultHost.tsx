// VaultHost — 세션 보관함(참고 앱 Agent History). 이 PC 의 모든 대화(채팅·터미널·여러 에이전트)를 찾고 이어 간다.
//  셸에 1회 마운트. 여는 쪽 = 워크스페이스 헤더 ⋯ · 채팅 ⋯ · 팔레트(convUi.openVault).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Clipboard, Modal, SectionList, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { CaretLeft, MagnifyingGlass, X, SlidersHorizontal } from '../../components/icons';
import { Button, EmptyState, IconButton, MODAL_ORIENTATIONS, PressableRow } from '../../components/ui';
import { v2 } from '../../theme/v2Tokens';
import { useTheme } from '../../contexts/ThemeContext';
import { useWorkspaceShell } from '../../contexts/WorkspaceShellContext';
import KeyTextInput from '../../components/keyboard/KeyTextInput';
import { haptic } from '../../animations/haptics';
import convService, { toConvError, type VaultItem } from '../../services/convService';
import AgentLogo from '../AgentLogo';
import { agentDisplayName } from '../chat/composer';
import { MenuSheet, type MenuItem } from '../git/GitSheets';
import { errorText, fmtAgo } from './convModel';
import { dayBucket, hitParts } from './convExtra';
import { closeVault, useConvUi, type HandoffSrc, type VaultTarget } from './convUi';
import HandoffSheet from './HandoffSheet';
import * as i18n from '../../i18n/index.ts';

const PAGE = 60;
const BUCKET: Record<string, string> = { today: '오늘', yesterday: '어제', week: '지난 7일', month: '지난 30일', older: '그 이전' };
const pref = { scope: 'all', agent: '', sort: 'recent' };   // 앱이 떠 있는 동안 기억

export default function VaultHost() {
  const ui = useConvUi();
  return ui.vault ? <Inner key={`${ui.vault.host}|${ui.vault.wsId}`} target={ui.vault} /> : null;
}

function Hit({ text, q, style, lines }: { text: string; q: string; style: object; lines: number }) {
  const C = v2.colors;
  return (
    <Text numberOfLines={lines} style={style}>
      {hitParts(text, q).map((p: { text: string; hit: boolean }, i: number) => <Text key={i} style={p.hit ? { backgroundColor: C.selected, color: C.text, fontWeight: '600' } : undefined}>{p.text}</Text>)}
    </Text>
  );
}

function Inner({ target }: { target: VaultTarget }) {
  const C = v2.colors;
  useTheme();
  const insets = useSafeAreaInsets();
  const S = useWorkspaceShell();
  const [q, setQ] = useState('');
  const [view, setView] = useState({ ...pref });
  const [items, setItems] = useState<VaultItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [left, setLeft] = useState(0);
  const [err, setErr] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [menu, setMenu] = useState<MenuItem[] | null>(null);
  const [hand, setHand] = useState<{ src: HandoffSrc; cwd: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const seq = useRef(0);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const itemsRef = useRef<VaultItem[]>([]); itemsRef.current = items || [];

  const load = useCallback(async (more?: boolean) => {
    const my = ++seq.current;
    if (timer.current) clearTimeout(timer.current);
    try {
      const c = await convService.loadConvCaps(target.host);
      if (c && !(c.features || []).includes('vault')) { if (my === seq.current) { setItems([]); setErr(i18n.t('이 PC 의 앱을 업데이트하면 보관함을 쓸 수 있어요.')); } return; }
      const r = await convService.vault(target.host, { ...(q.trim() ? { q: q.trim() } : {}), ...(view.scope === 'here' ? { cwd: target.cwd } : {}), ...(view.agent ? { agent: view.agent } : {}), sort: view.sort, limit: PAGE, offset: more ? itemsRef.current.length : 0 });
      if (my !== seq.current) return;
      setItems(more ? [...itemsRef.current, ...r.items.filter((x) => !itemsRef.current.some((y) => y.sid === x.sid))] : r.items);
      setTotal(r.total); setCounts(r.counts || {}); setErr(''); setLeft(r.indexing ? r.indexing.left : 0);
      if (r.indexing && !more) timer.current = setTimeout(() => { void load(); }, 2500);
    } catch (e) {
      if (my !== seq.current) return;
      const code = toConvError(e).code;
      setErr(code === 'BAD_REQUEST' || code === 'SERVER_NEEDS_UPDATE' ? i18n.t('이 PC 의 앱을 업데이트하면 보관함을 쓸 수 있어요.') : errorText(code));
      setItems((x) => x || []);
    }
  }, [q, view, target]);
  useEffect(() => { const t = setTimeout(() => { void load(); }, q ? 260 : 0); return () => clearTimeout(t); }, [load, q]);
  useEffect(() => () => { seq.current++; if (timer.current) clearTimeout(timer.current); }, []);
  const change = (p: Partial<typeof pref>) => { Object.assign(pref, p); setView((v) => ({ ...v, ...p })); };

  const sections = useMemo(() => {
    const now = Date.now();
    const out: { title: string; data: VaultItem[] }[] = [];
    for (const it of items || []) {
      const b = dayBucket((view.sort === 'created' ? it.createdAt : it.lastAt) || 0, now) as string;
      const last = out[out.length - 1];
      if (last && last.title === b) last.data.push(it); else out.push({ title: b, data: [it] });
    }
    return out;
  }, [items, view.sort]);

  const goThread = (cwd: string, id: string, title: string) => {
    const w = (S.workspaces || []).find((x: any) => Number(x.hostDeviceId) === target.host && (x.localPath || '') === cwd);
    const wsId = w ? w.id : target.wsId;
    closeVault();
    if (S.activeWsId !== wsId) S.setActive(wsId, { allowTask: true });
    S.openChatThread(wsId, id, title);
  };
  const openItem = async (it: VaultItem) => {
    if (busy || !it.openable || it.cwd == null) return;
    setBusy(true);
    try {
      const r = await convService.open(target.host, it.id, { cwd: it.cwd, agent: it.agent, limit: 1 });
      const th = (r as any).thread;
      goThread(it.cwd, (th && th.id) || it.id, (th && th.title) || it.title);
    } catch (e) { setErr(errorText(toConvError(e).code)); } finally { setBusy(false); }
  };
  const showMenu = () => {
    haptic.select();
    const agents = [...new Set([...Object.keys(counts), ...(view.agent ? [view.agent] : [])])];
    setMenu([
      { head: i18n.t('범위') },
      { label: i18n.t('모든 폴더'), on: view.scope === 'all', run: () => change({ scope: 'all' }) },
      { label: i18n.t('이 폴더만'), hint: target.cwd || '~', on: view.scope === 'here', run: () => change({ scope: 'here' }) },
      null,
      { head: i18n.t('에이전트') },
      { label: i18n.t('모든 에이전트'), on: !view.agent, run: () => change({ agent: '' }) },
      ...agents.map((a) => ({ label: agentDisplayName(a) || a, count: counts[a] ? String(counts[a]) : undefined, on: view.agent === a, run: () => change({ agent: a }) })),
      null,
      { head: i18n.t('정렬') },
      { label: i18n.t('최근 활동순'), on: view.sort === 'recent', run: () => change({ sort: 'recent' }) },
      { label: i18n.t('만든 순'), on: view.sort === 'created', run: () => change({ sort: 'created' }) },
    ]);
  };

  const now = Date.now();
  const part = (label: string, text?: string) => (text ? (
    <View style={{ marginTop: 8 }}>
      <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{label}</Text>
      <Hit text={text} q={q} lines={5} style={{ color: C.text2, fontSize: v2.font.size.small, lineHeight: 19, marginTop: 1 }} />
    </View>
  ) : null);
  return (
    <Modal visible animationType="slide" onRequestClose={closeVault} statusBarTranslucent navigationBarTranslucent supportedOrientations={MODAL_ORIENTATIONS}>
      <View style={{ flex: 1, backgroundColor: C.base, paddingTop: insets.top }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', height: 48, paddingHorizontal: 6, gap: 4 }}>
          <IconButton icon={CaretLeft} onPress={closeVault} accessibilityLabel={i18n.t('뒤로')} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.h2, fontWeight: '600' }}>{i18n.t('세션 보관함')}</Text>
          </View>
          <IconButton icon={SlidersHorizontal} selected={view.scope !== 'all' || !!view.agent || view.sort !== 'recent'} onPress={showMenu} accessibilityLabel={i18n.t('보기 설정')} />
        </View>
        <View style={{ marginHorizontal: 12, marginBottom: 8, flexDirection: 'row', alignItems: 'center', gap: 8, height: 42, paddingLeft: 12, paddingRight: 4, borderRadius: v2.radius.lg, backgroundColor: C.elevated, borderWidth: 1, borderColor: C.border }}>
          <MagnifyingGlass size={16} color={C.text3} />
          <KeyTextInput value={q} onChangeText={setQ} noBar placeholder={i18n.t('모든 대화에서 찾기')} placeholderTextColor={C.textDim} returnKeyType="search" autoCorrect={false} autoCapitalize="none" style={{ flex: 1, color: C.text, fontSize: v2.font.size.body, paddingVertical: 0 }} />
          {q ? <IconButton icon={X} size={32} onPress={() => setQ('')} accessibilityLabel={i18n.t('지우기')} /> : null}
        </View>
        {left > 0 ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingBottom: 8 }}>
            <ActivityIndicator size="small" color={C.text3} />
            <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{i18n.t('대화를 읽는 중 · {n}개 남음', { n: left })}</Text>
          </View>
        ) : null}
        {err && items?.length ? <Text style={{ color: C.error, fontSize: v2.font.size.small, paddingHorizontal: 16, paddingBottom: 6 }}>{err}</Text> : null}
        {items === null ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }}><ActivityIndicator color={C.text3} /></View> : (
          <SectionList
            sections={sections}
            keyExtractor={(it) => it.agent + it.sid}
            stickySectionHeadersEnabled={false}
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag"
            contentContainerStyle={{ paddingHorizontal: 8, paddingBottom: Math.max(insets.bottom, 12) + 12, flexGrow: 1 }}
            extraData={open}
            renderSectionHeader={({ section }) => (
              <Text style={{ color: C.text3, fontSize: v2.font.size.small, fontWeight: '600', paddingHorizontal: 12, paddingTop: 12, paddingBottom: 4 }}>{i18n.t(BUCKET[section.title])}</Text>
            )}
            renderItem={({ item: it }) => {
              const on = open === it.agent + it.sid;
              return (
                <View style={{ borderRadius: v2.radius.lg, backgroundColor: on ? C.elevated : 'transparent', marginVertical: on ? 3 : 0 }}>
                  <PressableRow onPress={() => { haptic.select(); setOpen(on ? null : it.agent + it.sid); }} onLongPress={() => { void openItem(it); }} minHeight={58} accessibilityLabel={it.title}
                    style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingHorizontal: 12, paddingVertical: 9 }}>
                    <View style={{ marginTop: 2 }}><AgentLogo brand={it.brand || it.agent} color={C.text2} size={17} /></View>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                        <Hit text={it.title || it.first || i18n.t('새 대화')} q={q} lines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.body, fontWeight: '500' }} />
                        {it.state === 'waiting' ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.warn }} /> : it.state === 'working' ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.text3 }} /> : null}
                        <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{fmtAgo(it.lastAt, now)}</Text>
                      </View>
                      <Text numberOfLines={1} style={{ color: C.textDim, fontSize: v2.font.size.small, marginTop: 2 }}>
                        {[it.folder || it.dir, it.branch, it.msgs ? i18n.t('말 {n}개', { n: it.msgs }) : '', it.owner === 'terminal' ? i18n.t('터미널에서 사용 중') : ''].filter(Boolean).join(' · ')}
                      </Text>
                      {it.snippet ? <Hit text={`${it.snippet.role === 'user' ? i18n.t('나') : agentDisplayName(it.agent) || it.agent}: ${it.snippet.text}`} q={q} lines={2} style={{ color: C.text3, fontSize: v2.font.size.small, lineHeight: 18, marginTop: 4 }} /> : null}
                    </View>
                  </PressableRow>
                  {on ? (
                    <View style={{ paddingLeft: 39, paddingRight: 12, paddingBottom: 12 }}>
                      {part(i18n.t('처음 한 말'), it.first)}
                      {it.last !== it.first ? part(i18n.t('마지막으로 한 말'), it.last) : null}
                      <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, fontFamily: v2.font.mono as string, marginTop: 8 }}>{it.dir}</Text>
                      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 10 }}>
                        <Button label={it.openable ? i18n.t('채팅으로 열기') : i18n.t('열 수 없는 폴더')} size="sm" variant="primary" disabled={!it.openable || busy} onPress={() => { void openItem(it); }} />
                        {it.openable ? <Button label={i18n.t('다른 에이전트로')} size="sm" onPress={() => setHand({ src: { id: it.id, agent: it.agent, title: it.title || it.first || '', cwd: it.cwd }, cwd: it.cwd || '' })} /> : null}
                        <Button label={i18n.t('세션 ID 복사')} size="sm" variant="ghost" onPress={() => { try { Clipboard.setString(it.sid); haptic.light(); } catch (_) { /* noop */ } }} />
                      </View>
                    </View>
                  ) : null}
                </View>
              );
            }}
            ListEmptyComponent={<EmptyState centered style={{ flex: 1 }} title={err || (q ? i18n.t("'{q}' 이(가) 들어간 대화가 없어요.", { q: q.trim() }) : i18n.t('아직 대화가 없어요.'))} />}
            ListFooterComponent={items.length < total ? <View style={{ padding: 12 }}><Button label={i18n.t('{n}개 더 보기', { n: total - items.length })} variant="ghost" onPress={() => { void load(true); }} /></View> : null}
          />
        )}
        <MenuSheet title={i18n.t('보기 설정')} items={menu} onClose={() => setMenu(null)} />
        <HandoffSheet src={hand ? hand.src : null} host={target.host} cwd={hand ? hand.cwd : ''} onClose={() => setHand(null)} onDone={(id, title) => goThread(hand ? hand.cwd : '', id, title)} />
      </View>
    </Modal>
  );
}
