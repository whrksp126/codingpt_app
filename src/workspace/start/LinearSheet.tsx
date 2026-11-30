// LinearSheet — 이슈 상세의 Linear 칸(상태·담당자·댓글). 연결·해제는 그 PC 에서만 한다.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { v2 } from '../../theme/v2Tokens';
import { Check } from '../../components/icons';
import Sheet from '../../components/ui/Sheet';
import Button from '../../components/ui/Button';
import { PressableRow } from '../../components/ui';
import * as i18n from '../../i18n/index.ts';
import { Seg, inputStyle } from './StartFields';
import { linearComment, linearDetail, linearScope, linearStatus, linearUpdate, type LinearDetail } from './startApi';
import { startErrorText } from './startText';

const t = i18n.t;
export function LinearIssueSheet({ visible, host, linId, onClose, onChanged }: { visible: boolean; host: number; linId: string; onClose: () => void; onChanged: () => void }) {
  const C = v2.colors;
  const [x, setX] = useState<LinearDetail | null>(null);
  const [err, setErr] = useState('');
  const [tab, setTab] = useState('state');
  const [body, setBody] = useState('');
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => { setErr(''); linearDetail(host, linId).then(setX).catch((e) => setErr(startErrorText(e?.code))); }, [host, linId]);
  useEffect(() => { if (visible) { setX(null); load(); } }, [visible, load]);
  const act = async (fn: () => Promise<unknown>, done?: () => void) => { if (busy) return; setBusy(true); setErr(''); try { await fn(); done?.(); load(); onChanged(); } catch (e: any) { setErr(startErrorText(e?.code)); } setBusy(false); };
  const row = (key: string, label: string, on: boolean, fn: () => void) => (
    <PressableRow key={key} onPress={fn} disabled={busy} style={{ flexDirection: 'row', alignItems: 'center', minHeight: 44, paddingHorizontal: 10 }}>
      <Text style={{ flex: 1, color: C.text, fontSize: 14 }}>{label}</Text>{on ? <Check size={16} color={C.text2} weight="bold" /> : null}
    </PressableRow>
  );
  return (
    <Sheet visible={visible} onClose={onClose} title="Linear">
      <View style={{ gap: 10 }}>
        <Seg items={[['state', '상태'], ['who', '담당자'], ['comments', '댓글']]} value={tab} onChange={setTab} />
        {!x && !err ? <ActivityIndicator color={C.text3} /> : null}
        {err ? <Text style={{ color: C.error, fontSize: 12.5 }}>{err}</Text> : null}
        {x ? (
          <ScrollView style={{ maxHeight: 340 }} nestedScrollEnabled keyboardShouldPersistTaps="handled">
            {tab === 'state' ? x.states.map((s) => row(s.id, s.name, s.id === x.state?.id, () => { void act(() => linearUpdate(host, linId, { stateId: s.id })); }))
              : tab === 'who' ? [row('none', t('없음'), !x.assigneeId, () => { void act(() => linearUpdate(host, linId, { assigneeId: null })); }), ...x.members.map((m) => row(m.id, m.name, m.id === x.assigneeId, () => { void act(() => linearUpdate(host, linId, { assigneeId: m.id })); }))]
                : x.comments.map((c) => <View key={c.id} style={{ paddingVertical: 6 }}><Text style={{ color: C.text, fontSize: 12.5, fontWeight: '600' }}>{c.by}</Text><Text selectable style={{ color: C.text2, fontSize: 13 }}>{c.body}</Text></View>)}
          </ScrollView>
        ) : null}
        {x && tab === 'comments' ? (
          <>
            <TextInput value={body} onChangeText={setBody} multiline maxLength={8000} placeholder={t('댓글 남기기')} placeholderTextColor={C.textDim} style={[inputStyle(), { maxHeight: 120 }]} />
            <Button label={t('댓글 남기기')} variant="primary" busy={busy} disabled={busy || !body.trim()} onPress={() => { void act(() => linearComment(host, linId, body.trim()), () => setBody('')); }} />
          </>
        ) : null}
      </View>
    </Sheet>
  );
}
/** 연결 상태 — 폰에서는 범위만 바꾼다. */
export function LinearStatusSheet({ visible, host, onClose, onChanged }: { visible: boolean; host: number; onClose: () => void; onChanged: () => void }) {
  const C = v2.colors;
  const [s, setS] = useState<Awaited<ReturnType<typeof linearStatus>> | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { if (visible) { setS(null); setErr(''); linearStatus(host).then(setS).catch((e) => setErr(startErrorText(e?.code))); } }, [visible, host]);
  return (
    <Sheet visible={visible} onClose={onClose} title="Linear">
      <View style={{ gap: 10 }}>
        {err ? <Text style={{ color: C.error, fontSize: 13 }}>{err}</Text> : !s ? <ActivityIndicator color={C.text3} /> : !s.connected ? (
          <Text style={{ color: C.text2, fontSize: 13.5 }}>{t('Linear 연결은 PC 의 Tasks 화면에서 할 수 있어요. 키는 그 PC 에만 저장돼요.')}</Text>
        ) : (
          <>
            <Text style={{ color: C.text2, fontSize: 13.5 }}>{[s.workspace, s.user].filter(Boolean).join(' · ')}</Text>
            <Seg items={[['all', '볼 수 있는 이슈 전부'], ['mine', '나에게 배정된 것만']]} value={s.scope}
              onChange={(v) => { const scope = v as 'all' | 'mine'; setS({ ...s, scope }); linearScope(host, scope).then(onChanged).catch((e) => setErr(startErrorText(e?.code))); }} />
          </>
        )}
      </View>
    </Sheet>
  );
}
