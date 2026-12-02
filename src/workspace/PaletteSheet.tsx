import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, Pressable, TextInput, ScrollView } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { MagnifyingGlass, File as FileIcon, Plus, Desktop, SlidersHorizontal, X, Check, CaretLeft, CaretRight } from '../components/icons';

import { v2, currentScheme } from '../theme/v2Tokens';
import useKeyboardHeight from '../hooks/useKeyboardHeight';
import { noteModalClosing } from '../components/modalLayer';
import { haptic } from '../animations/haptics';
import daemonService from '../services/daemonService';
import { tx } from '../text';
import { PALETTE_TEXT } from '../text/palette';
import { commandsFor } from '../palette/commands';
import * as M from '../palette/match';
import * as J from '../palette/jump';
import { Sheet, PressableRow, SectionHeader, EmptyState } from '../components/ui';

const TX = tx(PALETTE_TEXT);

// 어디든 이동 — 홈의 검색·단축키가 여는 시트(2026-11-30, 참고 앱 worktree-jump 구조. PC palette.js 의 미러).
//
// **창은 하나다**(사용자 확정). 접두어 `>` 로 두 모드가 갈린다:
//  · 그냥 치면  → 모든 PC 의 탭·워크스페이스·대화·이슈·PC·봇 + 지금 워크스페이스의 파일 + 명령 + 새 작업
//  · `>` 로 치면 → 명령만
// 비어 있으면 최근 탭·최근 워크스페이스. 판정(순위·섹션·필터)은 palette/jump.ts, 명령 표는 palette/commands.ts,
//  문구는 text/palette.ts — 셋 다 PC 와 대조 테스트로 묶여 있다. 항목을 모으는 일은 JumpHost 가 한다.
//
// 입력줄은 손가락·키보드 근처(아래)에 둔다 — 위에 두면 결과가 키보드에 가려 한두 줄만 보인다.

export type JumpRow = J.JumpItem & {
  icon?: React.ReactNode;
  sub?: string;
  /** 어느 워크스페이스인지(오른쪽 칩) */
  loc?: string;
  color?: string | null;
  /** 오른쪽 짧은 꼬리표(PC·봇 등) */
  tag?: string;
  pre?: string;
  dot?: React.ReactNode;
  disabled?: boolean;
  dim?: boolean;
  run: () => void;
};

type Line = { head: string } | { more: string; n: number } | JumpRow;
const isRow = (l: Line): l is JumpRow => (l as JumpRow).run !== undefined;

export default function PaletteSheet({
  visible, onClose, wsPath, host, wsId, items, hosts, workspaces, onCreate,
  onOpenFile, onRunCommand, isCommandAvailable,
}: {
  visible: boolean;
  onClose: () => void;
  /** 지금 워크스페이스의 홈-상대 경로. null = 워크스페이스가 없다(파일 줄 없음). ''(홈 루트)도 유효한 값이다. */
  wsPath: string | null;
  host: number | null;
  wsId?: string | null;
  /** 탭·워크스페이스·대화·이슈·PC·봇 */
  items: JumpRow[];
  hosts?: { id: string; label: string }[];
  workspaces?: { id: string; label: string; host: string }[];
  /** 새 작업 — 친 글(또는 이슈 주소)과 필터로 고른 워크스페이스(하나일 때). */
  onCreate?: (text: string, wsId: string | null) => void;
  onOpenFile: (rel: string) => void;
  onRunCommand: (id: string) => void;
  isCommandAvailable: (id: string) => boolean;
}) {
  const C = v2.colors;
  const insets = useSafeAreaInsets();
  // ★ Android(targetSdk 35 edge-to-edge)에서는 adjustResize 가 Modal 창을 줄이지 않는다 →
  //   입력줄이 키보드에 통째로 가린다(실기기에서 확인한 결함). 가린 높이만큼 시트 바닥을 올린다.
  const kb = useKeyboardHeight();
  const [q, setQ] = useState('');
  const [files, setFiles] = useState<string[] | null>(null);
  const [filesErr, setFilesErr] = useState<string | null>(null);
  const [truncated, setTruncated] = useState(false);
  const [more, setMore] = useState<J.JumpMore>({});
  const [filter, setFilter] = useState<J.JumpFilter>({ hosts: [], wsIds: [] });
  const [axis, setAxis] = useState<null | 'root' | 'hosts' | 'wsIds'>(null);
  const [now, setNow] = useState(() => Date.now());
  const inputRef = useRef<TextInput | null>(null);

  useEffect(() => {
    if (!visible) return undefined;
    setQ(''); setMore({}); setFilter({ hosts: [], wsIds: [] }); setAxis(null); setNow(Date.now());
    setFiles(null); setFilesErr(null); setTruncated(false);
    let alive = true;
    if (wsPath == null) setFiles([]);
    else {
      daemonService.fsTree(wsPath, host)
        .then((r) => {
          if (!alive) return;
          // .DS_Store 는 검색 결과에서 제외(설계 §0.7·§0.8).
          setFiles((r.items || []).map((i) => i.path).filter((p) => p.split('/').pop() !== '.DS_Store'));
          setTruncated(!!r.truncated);
        })
        .catch((e: any) => { if (!alive) return; setFiles([]); setFilesErr(e?.message || TX.empty); });
    }
    const t = setTimeout(() => inputRef.current?.focus(), 220);
    return () => { alive = false; clearTimeout(t); };
  }, [visible, wsPath, host]);

  const { mode, term } = useMemo(() => M.parseQuery(q), [q]);
  const type = useCallback((v: string) => { setQ(v); setMore({}); }, []);
  const url = J.isTaskUrl(term);
  const canFilter = (hosts || []).length >= 2 || (workspaces || []).length >= 2;
  const nFilter = J.filterCount(filter);

  const cmds = useMemo<JumpRow[]>(() => commandsFor('app').filter((c) => c.palette).map((c) => ({
    key: 'cmd:' + c.id, kind: 'cmd', label: TX.cmd[c.id] || c.id, keywords: `${TX.group[c.group] || c.group} ${c.id}`,
    sub: TX.group[c.group] || c.group, disabled: !isCommandAvailable(c.id), run: () => onRunCommand(c.id),
  })), [isCommandAvailable, onRunCommand]);

  const lines = useMemo<Line[]>(() => {
    const out: Line[] = [];
    if (mode === M.MODE_COMMAND) {
      const list = cmds.map((r) => ({ r, score: M.scoreLabeled(r.label, r.keywords || '', term), sortKey: r.label }))
        .filter((x): x is { r: JumpRow; score: number; sortKey: string } => x.score != null);
      const ranked = M.rankRows(list, term, 40) as typeof list;
      if (ranked.length) out.push({ head: TX.secCommands }, ...ranked.map((x) => x.r));
      return out;
    }
    const all: JumpRow[] = [...items];
    if (term) {
      all.push(...cmds);
      for (const p of M.rankPaths(files || [], term, 40)) {
        const dir = p.includes('/') ? p.slice(0, p.lastIndexOf('/')) : '';
        all.push({ key: 'file:' + p, kind: 'file', label: p.split('/').pop() || p, keywords: dir, sub: dir, host, wsId: wsId || null,
          icon: <FileIcon size={16} color={C.textDim} />, run: () => onOpenFile(p) });
      }
    }
    const list = all.filter((x) => J.passFilter(x, filter));
    const SEC: Record<string, string> = term
      ? { tab: TX.secOpenTabs, ws: TX.secWorkspaces, conv: TX.secConvs, file: TX.secFiles, place: TX.secPlaces, cmd: TX.secCommands, issue: TX.secIssues }
      : { tab: TX.secRecentTabs, ws: TX.secRecentWs };
    for (const s of term ? J.querySections(list, term, now, more) : J.recentSections(list, more)) {
      out.push({ head: SEC[s.id] }, ...s.items);
      if (s.hidden > 0) out.push({ more: s.id, n: s.hidden });
    }
    if (term && term.length <= 400 && onCreate) {
      const one = filter.wsIds.length === 1 ? filter.wsIds[0] : null;
      const make: JumpRow = { key: 'create', kind: 'cmd', label: url ? TX.createFromUrl : `${TX.createTask} “${term}”`, icon: <Plus size={16} color={C.text2} />, run: () => onCreate(term, one) };
      if (url) out.unshift(make); else out.push({ head: '' }, make);
    }
    return out;
  }, [mode, term, url, items, cmds, files, filter, more, now, host, wsId, onCreate, onOpenFile, C.textDim, C.text2]);

  const choose = useCallback((r: JumpRow) => {
    if (r.disabled) return;
    haptic.keyPress();
    noteModalClosing(); // 명령이 다른 모달(현황판 등)을 열면 이 팔레트가 내려간 뒤에 뜨게(iOS)
    onClose();
    try { r.run(); } catch (_) { /* 실행부가 자기 방식으로 알린다 */ }
  }, [onClose]);
  const firstRow = lines.find((l): l is JumpRow => isRow(l) && !l.disabled && (l.key !== 'create' || url));

  const foot = mode === M.MODE_FILE
    ? (filesErr || (files === null ? TX.loading : truncated ? TX.truncated : ''))
    : '';
  const hostName = (id: string | number | null | undefined) => (hosts || []).find((h) => h.id === String(id))?.label || '';
  const manyPc = (hosts || []).length >= 2;
  const hasRows = lines.some(isRow);
  const [eTitle, eSub] = nFilter ? [TX.emptyFilter, TX.emptyFilterSub] : mode === M.MODE_COMMAND || term ? [TX.empty, TX.emptySub] : [TX.emptyRecent, TX.emptyRecentSub];

  // ── 필터 고르기(같은 시트 안의 한 겹 — 시트 위에 시트를 띄우지 않는다) ──
  const axes = [...(manyPc ? [{ id: 'hosts' as const, label: TX.axisHosts }] : []), ...((workspaces || []).length >= 2 ? [{ id: 'wsIds' as const, label: TX.axisWs }] : [])];
  const filterBody = axis ? (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 8 }}>
        <Pressable hitSlop={8} accessibilityRole="button" accessibilityLabel={TX.fClose} onPress={() => setAxis(axis === 'root' || axes.length === 1 ? null : 'root')} style={{ padding: 8 }}><CaretLeft size={18} color={C.text2} /></Pressable>
        <Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.body, fontWeight: '600' }}>{axis === 'root' ? TX.filter : axes.find((a) => a.id === axis)?.label}</Text>
        {nFilter ? <Pressable hitSlop={8} onPress={() => setFilter({ hosts: [], wsIds: [] })} style={{ padding: 8 }}><Text style={{ color: C.text2, fontSize: v2.font.size.small }}>{TX.clearAll}</Text></Pressable> : null}
      </View>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 12 }}>
        {axis === 'root' ? axes.map((a) => (
          <PressableRow key={a.id} onPress={() => setAxis(a.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 }}>
            <Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.body }}>{a.label}</Text>
            {filter[a.id].length ? <Text style={{ color: C.text2, fontSize: v2.font.size.small }}>{filter[a.id].length}</Text> : null}
            <CaretRight size={14} color={C.textDim} />
          </PressableRow>
        )) : (axis === 'hosts' ? (hosts || []) : (workspaces || []).filter((w) => !filter.hosts.length || filter.hosts.includes(w.host))).map((o) => {
          const on = filter[axis].includes(o.id);
          return (
            <PressableRow key={o.id} onPress={() => setFilter((f) => J.toggleFilter(f, axis, o.id))} accessibilityState={{ checked: on }}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 10 }}>
              <View style={{ width: 18 }}>{on ? <Check size={16} color={C.text} /> : null}</View>
              <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.body }}>{o.label}</Text>
              {axis === 'wsIds' && manyPc ? <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{hostName((o as { host?: string }).host)}</Text> : null}
            </PressableRow>
          );
        })}
      </ScrollView>
    </View>
  ) : null;

  return (
    <Sheet
      visible={visible}
      onClose={onClose}
      maxHeightPct={0.92}
      style={{ height: '92%' }}
      paddingHorizontal={0}
      padBottom={false}
    >
      <View style={{ flex: 1 }}>
        {filterBody || (
          <ScrollView
            style={{ flex: 1 }}
            contentContainerStyle={{ paddingHorizontal: 10, paddingBottom: 8 }}
            keyboardShouldPersistTaps="handled"
            showsVerticalScrollIndicator={false}
          >
            {!hasRows ? <EmptyState title={eTitle} sub={eSub} centered style={{ paddingTop: 40 }} /> : lines.map((l, i) => {
              if (!isRow(l)) {
                if ('more' in l) {
                  return (
                    <PressableRow key={'more:' + l.more + i} onPress={() => setMore((m) => ({ ...m, [l.more]: (m[l.more] || 0) + J.CAPS.step, ...(l.more === 'tab' && !term ? { tabs: (m.tabs || 0) + J.CAPS.section } : {}) }))}
                      minHeight={40} style={{ flexDirection: 'row', alignItems: 'center', paddingHorizontal: 10 }}>
                      <Text style={{ flex: 1, color: C.text3, fontSize: v2.font.size.small }}>{TX.moreN.replace('{n}', String(l.n))}</Text>
                      <Text style={{ color: C.text2, fontSize: v2.font.size.small }}>{TX.seeMore}</Text>
                    </PressableRow>
                  );
                }
                return l.head ? <SectionHeader key={'h:' + l.head + i} title={l.head} style={{ paddingHorizontal: 8, minHeight: 32 }} />
                  : <View key={'d' + i} style={{ height: 1, backgroundColor: C.border, marginVertical: 6, marginHorizontal: 8 }} />;
              }
              const r = l;
              const age = r.kind === 'cmd' ? '' : J.ageToken(r.at, now);
              const side = r.disabled ? (r.kind === 'cmd' ? TX.unavailable : TX.missing) : r.tag || '';
              const under = [r.loc, manyPc && r.host != null && r.kind !== 'host' ? hostName(r.host) : '', r.sub].filter(Boolean).join(' · ');
              return (
                <PressableRow
                  key={r.key}
                  onPress={() => choose(r)}
                  disabled={r.disabled}
                  selected={r.current}
                  radius={v2.radius.sm}
                  minHeight={48}
                  style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 8, paddingVertical: 6, opacity: r.dim ? 0.5 : 1 }}
                >
                  <View style={{ width: 20, alignItems: 'center' }}>{r.icon || null}</View>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                      {r.pre ? <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{r.pre}</Text> : null}
                      <Text numberOfLines={1} style={{ flexShrink: 1, color: C.text, fontSize: v2.font.size.body, fontWeight: '500' }}>{r.label}</Text>
                      {age ? <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{age}</Text> : null}
                      {r.current ? <Text style={{ color: C.text3, fontSize: v2.font.size.caption }}>{TX.nowTab}</Text> : null}
                    </View>
                    {under ? (
                      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, marginTop: 1 }}>
                        {r.color ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: r.color }} /> : null}
                        <Text numberOfLines={1} style={{ flex: 1, color: C.textDim, fontSize: v2.font.size.small }}>{under}</Text>
                      </View>
                    ) : null}
                  </View>
                  {r.dot || null}
                  {side ? <Text style={{ color: C.textDim, fontSize: v2.font.size.small }}>{side}</Text> : null}
                </PressableRow>
              );
            })}
          </ScrollView>
        )}

        {foot && !axis ? (
          <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, paddingHorizontal: 18, paddingBottom: 6 }}>{foot}</Text>
        ) : null}

        {nFilter && !axis ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled" style={{ flexGrow: 0 }} contentContainerStyle={{ gap: 6, paddingHorizontal: 14, paddingBottom: 8, alignItems: 'center' }}>
            {(['hosts', 'wsIds'] as const).flatMap((ax) => filter[ax].map((id) => (
              <Pressable key={ax + id} hitSlop={6} onPress={() => setFilter((f) => J.toggleFilter(f, ax, id))}
                style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 28, paddingHorizontal: 9, borderRadius: v2.radius.sm, backgroundColor: C.elevated2 }}>
                {ax === 'hosts' ? <Desktop size={12} color={C.text2} /> : null}
                <Text numberOfLines={1} style={{ maxWidth: 140, color: C.text, fontSize: v2.font.size.caption }}>{ax === 'hosts' ? hostName(id) : (workspaces || []).find((w) => w.id === id)?.label || id}</Text>
                <X size={11} color={C.text3} />
              </Pressable>
            )))}
            <Pressable hitSlop={6} onPress={() => setFilter({ hosts: [], wsIds: [] })}><Text style={{ color: C.text3, fontSize: v2.font.size.caption, paddingHorizontal: 4 }}>{TX.clearAll}</Text></Pressable>
          </ScrollView>
        ) : null}

        <View style={{
          flexDirection: 'row', alignItems: 'center', gap: 8,
          paddingHorizontal: 14, paddingTop: 10,
          paddingBottom: (kb > 0 ? kb : Math.max(insets.bottom, 12)),
          borderTopWidth: 1, borderTopColor: C.border,
        }}>
          <View style={{
            flex: 1, flexDirection: 'row', alignItems: 'center', gap: 9,
            backgroundColor: C.elevated2, borderRadius: v2.radius.md,
            borderWidth: 1, borderColor: C.border,
            paddingHorizontal: 10, height: 40,
          }}>
            <MagnifyingGlass size={16} color={C.textDim} />
            <TextInput
              ref={inputRef}
              keyboardAppearance={currentScheme()}
              value={q}
              onChangeText={type}
              onFocus={() => setAxis(null)}
              placeholder={mode === M.MODE_COMMAND ? TX.placeholderCommand : TX.placeholder}
              placeholderTextColor={C.textDim}
              autoCapitalize="none"
              autoCorrect={false}
              spellCheck={false}
              returnKeyType="go"
              onSubmitEditing={() => { if (firstRow) choose(firstRow); }}
              style={{ flex: 1, minWidth: 0, color: C.text, fontSize: v2.font.size.body, padding: 0 }}
            />
          </View>
          {canFilter ? (
            <Pressable hitSlop={6} accessibilityRole="button" accessibilityLabel={TX.filter} onPress={() => { inputRef.current?.blur(); setAxis(axis ? null : axes.length === 1 ? axes[0].id : 'root'); }}
              style={{ width: 36, height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: v2.radius.sm, borderWidth: 1, borderColor: C.borderControl, backgroundColor: nFilter || axis ? C.elevated2 : 'transparent' }}>
              <SlidersHorizontal size={16} color={nFilter ? C.text : C.text2} />
            </Pressable>
          ) : null}
          {/* `>` 를 손으로 치기 번거로우니 한 번에 넣는 칩. 창을 하나로 둔 대가를 여기서 갚는다. */}
          <Pressable
            onPress={() => type(mode === M.MODE_COMMAND ? '' : '> ')}
            hitSlop={8}
            style={{
              height: 36, justifyContent: 'center', paddingHorizontal: 11, borderRadius: v2.radius.sm,
              borderWidth: 1, borderColor: C.borderControl,
              backgroundColor: mode === M.MODE_COMMAND ? C.elevated2 : 'transparent',
            }}
          >
            <Text style={{ color: mode === M.MODE_COMMAND ? C.text : C.text2, fontSize: v2.font.size.caption }}>{'>'}</Text>
          </Pressable>
        </View>
      </View>
    </Sheet>
  );
}
