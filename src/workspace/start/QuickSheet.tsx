// QuickSheet — 빠른 명령(폰). 정본은 그 PC 의 데몬 — PC 화면과 같은 목록이다.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, TextInput, View } from 'react-native';
import { DotsThree, Plus } from '../../components/icons';
import { v2 } from '../../theme/v2Tokens';
import Sheet from '../../components/ui/Sheet';
import Button from '../../components/ui/Button';
import { IconButton, PressableRow } from '../../components/ui';
import { haptic } from '../../animations/haptics';
import * as i18n from '../../i18n/index.ts';
import { CheckRow, Seg, inputStyle } from './StartFields';
import { quickBody, quickReady, QUICK_TEXT_MAX } from './startModel';
import { quickList, quickRemove, quickRun, quickSave, type QuickCommand } from './startApi';
import { startErrorText } from './startText';

const t = i18n.t;
const AGENTS: [string, string][] = [['claude', 'Claude'], ['codex', 'Codex'], ['gemini', 'Gemini']];
type Draft = { id?: string; label: string; action: 'terminal-command' | 'agent-prompt'; command: string; appendEnter: boolean; agent: string; prompt: string; repo: boolean; cwd: string };

export default function QuickSheet({ visible, host, cwd, tid, onClose, onOpened }: {
  visible: boolean; host: number; cwd: string; tid: number | null; onClose: () => void; onOpened: (tid: number) => void;
}) {
  const C = v2.colors;
  const [items, setItems] = useState<QuickCommand[] | null>(null);
  const [repo, setRepo] = useState(cwd);
  const [err, setErr] = useState('');
  const [d, setD] = useState<Draft | null>(null);
  const [busy, setBusy] = useState('');
  const load = useCallback(() => {
    setErr('');
    quickList(host, cwd).then((r) => { setItems(r.items); setRepo(r.repo); }).catch((e) => { setItems([]); setErr(startErrorText(e?.code)); });
  }, [host, cwd]);
  useEffect(() => { if (visible) { setItems(null); setD(null); load(); } }, [visible, load]);
  const run = async (c: QuickCommand) => {
    setBusy(c.id!); setErr('');
    try { const r = await quickRun(host, c.id!, cwd, tid); haptic.light(); onClose(); if (r.created) onOpened(r.tid); } catch (e: any) { setErr(startErrorText(e?.code)); }
    setBusy('');
  };
  const edit = (c: QuickCommand | null) => setD({ id: c?.id, label: c?.label || '', action: c?.action || 'terminal-command', command: c?.command || '', appendEnter: c?.appendEnter !== false, agent: c?.agent || 'claude', prompt: c?.prompt || '',
    repo: c ? c.scope.type === 'repo' : true, cwd: c && c.scope.type === 'repo' ? c.scope.cwd : repo });
  const save = async () => {
    if (!d) return;
    setBusy('save'); setErr('');
    try { await quickSave(host, { ...d, scope: d.repo ? { type: 'repo', cwd: d.cwd } : { type: 'global' } }); setD(null); load(); } catch (e: any) { setErr(startErrorText(e?.code)); }
    setBusy('');
  };
  const more = (c: QuickCommand) => Alert.alert(c.label, quickBody(c), [
    { text: t('고치기'), onPress: () => edit(c) },
    { text: t('지우기'), style: 'destructive', onPress: () => { quickRemove(host, c.id!).then(load).catch((e) => setErr(startErrorText(e?.code))); } },
    { text: t('취소'), style: 'cancel' },
  ]);
  const prompt = d?.action === 'agent-prompt';
  return (
    <Sheet visible={visible} onClose={() => { if (d) setD(null); else onClose(); }} title={d ? (d.id ? t('빠른 명령 고치기') : t('빠른 명령 추가')) : t('빠른 명령')}>
      {d ? (
        <View style={{ gap: 10 }}>
          <Seg items={[['terminal-command', '터미널 명령'], ['agent-prompt', '에이전트 프롬프트']]} value={d.action} onChange={(v) => setD({ ...d, action: v as Draft['action'] })} />
          <TextInput value={d.label} onChangeText={(label) => setD({ ...d, label })} maxLength={80} placeholder={t('이름')} placeholderTextColor={C.textDim} style={inputStyle()} />
          {prompt ? <Seg items={AGENTS} value={d.agent} onChange={(agent) => setD({ ...d, agent })} /> : null}
          <TextInput value={prompt ? d.prompt : d.command} onChangeText={(x) => setD(prompt ? { ...d, prompt: x } : { ...d, command: x })} multiline autoCapitalize="none" autoCorrect={!!prompt} maxLength={QUICK_TEXT_MAX}
            placeholder={prompt ? t('프롬프트') : t('명령')} placeholderTextColor={C.textDim} style={[inputStyle(), { minHeight: 90, maxHeight: 200, textAlignVertical: 'top', ...(prompt ? {} : { fontFamily: v2.font.mono }) }]} />
          {prompt ? null : <CheckRow label={t('바로 실행(Enter 까지 보내기)')} on={d.appendEnter} onPress={() => setD({ ...d, appendEnter: !d.appendEnter })} />}
          <CheckRow label={t('이 폴더에서만 보이기')} on={d.repo} onPress={() => setD({ ...d, repo: !d.repo })} />
          {err ? <Text style={{ color: C.error, fontSize: 12.5 }}>{err}</Text> : null}
          <Button label={t('저장')} variant="primary" busy={busy === 'save'} disabled={!quickReady(d) || !!busy} onPress={() => { void save(); }} />
        </View>
      ) : (
        <View style={{ gap: 4 }}>
          {!items ? <ActivityIndicator color={C.text3} style={{ marginVertical: 16 }} /> : null}
          {items && !items.length && !err ? <Text style={{ color: C.textDim, fontSize: 13, paddingVertical: 8 }}>{t('저장한 빠른 명령이 없어요')}</Text> : null}
          {(items || []).map((c) => (
            <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center' }}>
              <PressableRow onPress={() => { if (!busy) void run(c); }} style={{ flex: 1, minHeight: 48, justifyContent: 'center', paddingHorizontal: 10 }}>
                <Text numberOfLines={1} style={{ color: C.text, fontSize: 14 }}>{c.label}</Text>
                <Text numberOfLines={1} style={{ color: C.textDim, fontSize: 11.5, fontFamily: c.action === 'agent-prompt' ? undefined : v2.font.mono }}>{(c.action === 'agent-prompt' ? `${c.agent} · ` : '') + quickBody(c)}</Text>
              </PressableRow>
              {busy === c.id ? <ActivityIndicator size="small" color={C.text3} /> : <IconButton onPress={() => more(c)} accessibilityLabel={t('더 보기')} size={40}><DotsThree size={18} color={C.text2} /></IconButton>}
            </View>
          ))}
          {err ? <Text style={{ color: C.error, fontSize: 12.5 }}>{err}</Text> : null}
          <PressableRow onPress={() => edit(null)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 46, paddingHorizontal: 10 }}>
            <Plus size={16} color={C.text2} /><Text style={{ color: C.text2, fontSize: 13.5 }}>{t('빠른 명령 추가')}</Text>
          </PressableRow>
        </View>
      )}
    </Sheet>
  );
}
