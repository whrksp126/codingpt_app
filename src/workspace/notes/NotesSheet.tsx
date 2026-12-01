// 작업공간 메모(묶음 H #18) — 정본은 그 PC 의 데몬(task.notes.*). PC 패널·`cpt note` 와 같은 것.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, IconButton, PressableRow, Sheet } from '../../components/ui';
import { Check, CheckCircle, Circle, X } from '../../components/icons';
import { v2, currentScheme } from '../../theme/v2Tokens';
import { taskRpc, hostHasCap } from '../../services/taskService';
import { SendSheet, type SendSpec } from '../git/GitSheets';
import { showAppAlert } from '../../components/AppAlert';
import { ask } from '../git/useGit';
import { startErrorText } from '../start/startText';
import * as i18n from '../../i18n/index.ts';

const t = i18n.t;
type Note = { id: string; text: string; done: boolean; by: 'user' | 'agent'; createdAt: number };
export type NotesTarget = { wsId: string; cwd: string; host: number | null };
export const hostHasNotes = (h: number | null) => hostHasCap(h as any, 'notes.v1');

export default function NotesSheet({ target, onClose }: { target: NotesTarget | null; onClose: () => void }) {
  const C = v2.colors;
  const [items, setItems] = useState<Note[] | null>(null);
  const [err, setErr] = useState(''); const [draft, setDraft] = useState(''); const [edit, setEdit] = useState<Note | null>(null);
  const [sel, setSel] = useState<Set<string>>(new Set()); const [showDone, setShowDone] = useState(false);
  const [send, setSend] = useState<SendSpec | null>(null); const [msg, setMsg] = useState('');
  const key = target ? `${target.host}|${target.cwd}` : '';
  const keyRef = useRef(key); keyRef.current = key;
  const call = useCallback(async (method: string, params: Record<string, unknown> = {}): Promise<any> => {
    if (!target) return null;
    const k = `${target.host}|${target.cwd}`;
    try { const r: any = await taskRpc(method, { cwd: target.cwd, ...params }, target.host as any); if (keyRef.current === k) { setItems(r.items || []); setErr(''); } return r; }
    catch (e: any) { setMsg(e?.code === 'NOTE_GONE' ? t('다른 곳에서 지운 메모예요') : e?.code === 'NOTE_LIMIT' ? t('메모는 200개까지예요') : startErrorText(e?.code)); if (method === 'task.notes.list') setErr(startErrorText(e?.code)); return null; }
  }, [target]);
  useEffect(() => { setItems(null); setErr(''); setSel(new Set()); setEdit(null); setDraft(''); setMsg(''); if (target) void call('task.notes.list'); }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!target) return null;
  const all = items || []; const open = all.filter((x) => !x.done); const done = all.filter((x) => x.done);
  const chosen = all.filter((x) => sel.has(x.id)); const out = chosen.length ? chosen : open;
  const add = async () => {
    const text = draft.trim(); if (!text) return;
    if (edit) { const r = await call('task.notes.save', { note: { id: edit.id, text } }); if (r) { setEdit(null); setDraft(''); } return; }
    if (await call('task.notes.save', { note: { text } })) setDraft('');
  };
  const remove = async (ids: string[]) => {
    if (!(await ask({ title: '메모를 지울까요?', text: '메모 {n}개를 그 PC 에서 지웁니다. PC 화면에서도 사라져요.', ok: '지우기', vars: { n: ids.length } }))) return;
    const r = await call('task.notes.remove', { ids, confirm: true });
    if (r) { setSel(new Set()); if (edit && ids.includes(edit.id)) { setEdit(null); setDraft(''); } }
    if (r?.removed?.length) showAppAlert({ title: t('메모 {n}개를 지웠어요', { n: r.removed.length }), buttons: [{ text: t('되돌리기'), onPress: () => { void (async () => { for (const n of r.removed) await call('task.notes.save', { note: { ...n, restore: true } }); })(); } }, { text: t('확인'), style: 'cancel' }] });
  };
  const Row = (x: Note) => (
    <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
      <IconButton icon={x.done ? CheckCircle : Circle} accessibilityLabel={x.done ? t('다시 열기') : t('끝냄')} onPress={() => { void call('task.notes.save', { note: { id: x.id, done: !x.done } }); }} />
      <PressableRow minHeight={44} onPress={() => { setEdit(x); setDraft(x.text); }} style={{ flex: 1, justifyContent: 'center', paddingVertical: 6 }}>
        <Text style={{ color: x.done ? C.textDim : C.text, fontSize: 14, lineHeight: 20, textDecorationLine: x.done ? 'line-through' : 'none' }}>{x.text}</Text>
        {x.by === 'agent' ? <Text style={{ color: C.textDim, fontSize: 11 }}>{t('에이전트가 남김')}</Text> : null}
      </PressableRow>
      <PressableRow minHeight={40} accessibilityRole="checkbox" accessibilityState={{ checked: sel.has(x.id) }} accessibilityLabel={t('보낼 메모로 고르기')} onPress={() => setSel((s) => { const n = new Set(s); if (n.has(x.id)) n.delete(x.id); else n.add(x.id); return n; })} style={{ width: 40, alignItems: 'center', justifyContent: 'center' }}>
        <View style={{ width: 18, height: 18, borderRadius: 4, borderWidth: 1, borderColor: C.borderControl, alignItems: 'center', justifyContent: 'center', backgroundColor: sel.has(x.id) ? C.text : 'transparent' }}>{sel.has(x.id) ? <Check size={12} color={C.base} weight="bold" /> : null}</View>
      </PressableRow>
      <IconButton icon={X} accessibilityLabel={t('지우기')} onPress={() => { void remove([x.id]); }} />
    </View>
  );
  return (
    <>
      <Sheet visible={!!target && !send} onClose={onClose} title={t('메모')}>
        <View style={{ flexDirection: 'row', gap: 8, alignItems: 'flex-end' }}>
          <TextInput value={draft} onChangeText={setDraft} multiline maxLength={4000} placeholder={t('메모 적기')} placeholderTextColor={C.textDim} keyboardAppearance={currentScheme()} style={{ flex: 1, color: C.text, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12, paddingVertical: 8, fontSize: 14, minHeight: 42, maxHeight: 140 }} />
          {edit ? <Button size="sm" label={t('취소')} onPress={() => { setEdit(null); setDraft(''); }} /> : null}
          <Button size="sm" variant="primary" label={edit ? t('저장') : t('더하기')} disabled={!draft.trim()} onPress={() => { void add(); }} />
        </View>
        {msg ? <Text onPress={() => setMsg('')} style={{ color: C.error, fontSize: 12, marginTop: 6 }}>{msg}</Text> : null}
        <ScrollView style={{ maxHeight: 380, marginTop: 8 }} keyboardShouldPersistTaps="handled">
          {err && !items ? <Text style={{ color: C.text3, fontSize: 13, padding: 10 }}>{err}</Text> : !items ? <ActivityIndicator color={C.text3} style={{ margin: 20 }} />
            : !all.length ? <Text style={{ color: C.textDim, fontSize: 13, lineHeight: 20, padding: 10 }}>{t('이 작업공간에 남길 메모를 적어 두고, 골라서 에이전트에게 보낼 수 있어요. 에이전트도 cpt note 로 읽어요.')}</Text> : null}
          {open.map(Row)}
          {done.length ? <PressableRow minHeight={38} onPress={() => setShowDone((v) => !v)} style={{ justifyContent: 'center' }}><Text style={{ color: C.text3, fontSize: 12 }}>{showDone ? '▾' : '▸'} {t('끝낸 메모')} {done.length}</Text></PressableRow> : null}
          {showDone ? done.map(Row) : null}
        </ScrollView>
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 10 }}>
          {chosen.length || done.length ? <Button stretch label={chosen.length ? t('고른 것 지우기') : t('끝낸 것 지우기')} onPress={() => { void remove((chosen.length ? chosen : done).map((x) => x.id)); }} /> : null}
          <Button stretch variant="primary" disabled={!out.length} label={chosen.length ? t('고른 {n}개 보내기', { n: chosen.length }) : t('모두 보내기')}
            onPress={() => setSend({ title: t('메모 보내기'), load: async () => `${t('아래 메모를 처리해 줘.')}\n\n${out.map((x) => '- ' + x.text.replace(/\n/g, '\n  ')).join('\n')}\n`, onSent: () => setSel(new Set()) })} />
        </View>
      </Sheet>
      <SendSheet git={{ ctx: { cwd: target.cwd, host: target.host }, say: () => { /* 시트가 닫히면 끝 */ } } as any} wsId={target.wsId} spec={send} onClose={() => setSend(null)} />
    </>
  );
}
