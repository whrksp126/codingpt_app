// 플로팅 터미널(묶음 H #16, 폰) — 작업공간과 따로인 그 PC 의 홈 폴더 터미널. 어느 화면에서든 ⋯ 메뉴로 띄우고 숨긴다.
//  PC 의 플로팅 터미널과 같은 홈 풀("")을 본다 — 이미 있으면 그 터미널을 잇는다. 숨기면 스트림만 닫히고 프로세스는 남는다.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Modal, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import TerminalWebView, { type TerminalHandle } from '../components/module/ide/TerminalWebView';
import { Button, IconButton, PressableRow } from '../components/ui';
import { Plus, X } from '../components/icons';
import daemonService from '../services/daemonService';
import { v2 } from '../theme/v2Tokens';
import { ask } from './git/useGit';
import * as i18n from '../i18n/index.ts';

const t = i18n.t;
type Win = { index: number; name: string };
const PANE = 'float-term';
export default function FloatTerminal({ host, onClose }: { host: number | null | undefined; onClose: () => void }) {
  const C = v2.colors;
  const open = host !== undefined;
  const [wins, setWins] = useState<Win[]>([]); const [cur, setCur] = useState<number | null>(null);
  const [url, setUrl] = useState<string | null>(null); const [err, setErr] = useState(''); const [tick, setTick] = useState(0);
  const [owner, setOwner] = useState<{ viewer: boolean; name: string } | null>(null);
  const ref = useRef<TerminalHandle>(null); const dead = useRef(0); const gen = useRef(0);
  const attach = useCallback(async (win: number) => {
    const g = ++gen.current; setCur(win); setOwner(null); setUrl(null); setErr('');
    try { const token = await daemonService.startTerminal('', PANE, win, host ?? null); if (gen.current === g) setUrl(daemonService.buildTerminalWsUrl(token)); } catch (e: any) { if (gen.current === g) setErr(String(e?.message || e)); }
  }, [host]);
  useEffect(() => {
    if (!open) { gen.current += 1; setUrl(null); setCur(null); setWins([]); return; }
    const g = ++gen.current; setErr(''); dead.current = 0;
    (async () => {
      try {
        const r: any = await daemonService.listTerminals('', host ?? null as any);
        const list: Win[] = (Array.isArray(r) ? r : r?.windows || r?.terminals || []).map((w: any) => ({ index: Number(w.index), name: String(w.name || '') })).filter((w: Win) => Number.isFinite(w.index));
        let l = list;
        if (!l.length) { const n = await daemonService.newTerminal('', PANE, host ?? null); l = [{ index: n.index, name: n.name }]; }
        if (gen.current !== g) return;
        setWins(l); void attach(l[0].index);
      } catch (e: any) { if (gen.current === g) setErr(String(e?.message || e)); }
    })();
    return () => { gen.current += 1; };
  }, [open, host, tick, attach]);
  const add = async () => { try { const n = await daemonService.newTerminal('', PANE, host ?? null); setWins((w) => [...w, { index: n.index, name: n.name }]); void attach(n.index); } catch (e: any) { setErr(String(e?.message || e)); } };
  const close = async (w: Win) => {
    if (!(await ask({ title: '터미널을 끝낼까요?', text: '{name} 과 그 안에서 돌고 있는 작업이 끝납니다.', ok: '끝내기', vars: { name: w.name || w.index } }))) return;
    try { await daemonService.closeTerminal('', w.index, host ?? null); } catch (_) { /* 이미 없을 수 있다 */ }
    const left = wins.filter((x) => x.index !== w.index); setWins(left);
    if (!left.length) onClose(); else if (cur === w.index) void attach(left[0].index);
  };
  if (!open) return null;
  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.surface }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', height: 44, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: C.border }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ flex: 1 }} contentContainerStyle={{ gap: 4, alignItems: 'center' }}>
            {wins.map((w) => (
              <PressableRow key={w.index} selected={cur === w.index} minHeight={34} onPress={() => { if (cur !== w.index) void attach(w.index); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingLeft: 10, borderRadius: v2.radius.sm }}>
                <Text numberOfLines={1} style={{ color: cur === w.index ? C.text : C.text3, fontSize: 13, maxWidth: 140 }}>{w.name || t('터미널 {n}', { n: w.index })}</Text>
                <IconButton icon={X} size={30} accessibilityLabel={t('터미널 끝내기')} onPress={() => { void close(w); }} />
              </PressableRow>
            ))}
          </ScrollView>
          <IconButton icon={Plus} accessibilityLabel={t('새 터미널')} onPress={() => { void add(); }} />
          <Button size="sm" label={t('붙여넣기')} onPress={() => ref.current?.pasteClipboard()} />
          <Button size="sm" label={t('숨기기')} onPress={onClose} />
        </View>
        {err ? <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12, padding: 24 }}><Text style={{ color: C.text2, textAlign: 'center' }}>{err}</Text><Button label={t('다시 열기')} onPress={() => setTick((n) => n + 1)} /></View>
          : <View style={{ flex: 1 }}>
            <TerminalWebView key={cur ?? 'none'} ref={ref} wsUrl={url} onWsHealthy={() => { dead.current = 0; }}
              onWsDead={() => { dead.current += 1; if (dead.current >= 3 || cur == null) { setErr(t('터미널에 다시 연결하지 못했어요.')); return; } void attach(cur); }}
              onIncompatible={(n) => setErr(n || t('앱과 PC 버전이 맞지 않아요.'))} onOwner={setOwner} />
            {owner?.viewer ? <View style={{ position: 'absolute', left: 0, right: 0, bottom: 12, alignItems: 'center' }}><Button size="sm" variant="primary" label={t('이 기기로 조작')} onPress={() => ref.current?.claim()} /></View> : null}
            {!url ? <View pointerEvents="none" style={{ position: 'absolute', left: 0, right: 0, top: 24 }}><ActivityIndicator color={C.text3} /></View> : null}
          </View>}
      </SafeAreaView>
    </Modal>
  );
}
