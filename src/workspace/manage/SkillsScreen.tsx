// 설정 > 스킬(묶음 H #36) — 그 PC 에 설치된 SKILL.md 보기·지우기.
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, PressableRow, Sheet } from '../../components/ui';
import { v2 } from '../../theme/v2Tokens';
import { taskRpc } from '../../services/taskService';
import { showAppAlert } from '../../components/AppAlert';
import { ask } from '../git/useGit';
import { startErrorText } from '../start/startText';
import * as i18n from '../../i18n/index.ts';

const t = i18n.t;
const AGENT: Record<string, string> = { claude: 'Claude Code', codex: 'Codex', gemini: 'Gemini', shared: '~/.agents' };
export default function SkillsScreen({ host, cwd }: { host: number; cwd: string }) {
  const C = v2.colors;
  const [items, setItems] = useState<any[] | null>(null); const [err, setErr] = useState(''); const [q, setQ] = useState(''); const [open, setOpen] = useState<any | null>(null); const [text, setText] = useState('');
  const load = useCallback(() => { setErr(''); taskRpc<any>('task.skill.list', { cwd }, host).then((r) => setItems(r.items || [])).catch((e) => setErr(startErrorText(e?.code))); }, [host, cwd]);
  useEffect(() => { setItems(null); load(); }, [load]);
  const show = (x: any) => { setOpen(x); setText(t('여는 중…')); taskRpc<any>('task.skill.get', { cwd, id: x.id }, host).then((r) => setText(r.text)).catch((e) => setText(startErrorText(e?.code))); };
  const remove = async (x: any) => {
    const ok = await ask({ title: '이 스킬을 지울까요?', text: x.link ? '{p} 링크만 없앱니다. 가리키는 폴더는 그대로예요.' : '{p} 폴더(파일 {n}개)를 치웁니다. 30일 동안 ~/.codingpt/skill-trash 에 남아요.', ok: '지우기', vars: { p: x.path, n: x.files } });
    if (!ok) return;
    try { await taskRpc('task.skill.remove', { cwd, id: x.id, confirm: true }, host); setOpen(null); load(); } catch (e: any) { showAppAlert({ title: t('하지 못했어요'), message: startErrorText(e?.code) }); }
  };
  const s = q.trim().toLowerCase(); const rows = (items || []).filter((x) => !s || `${x.name} ${x.description}`.toLowerCase().includes(s));
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: C.text3, fontSize: 13, lineHeight: 19 }}>{t('에이전트가 읽는 스킬(SKILL.md)이에요. 새 스킬은 각 에이전트의 방법으로 더하고, 여기서는 보고 정리합니다.')}</Text>
      <TextInput value={q} onChangeText={setQ} placeholder={t('스킬 찾기')} placeholderTextColor={C.textDim} autoCapitalize="none" style={{ color: C.text, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12, height: 42 }} />
      {err ? <Text style={{ color: C.text3 }}>{err}</Text> : !items ? <ActivityIndicator color={C.text3} /> : !rows.length ? <Text style={{ color: C.text3, fontSize: 13 }}>{items.length ? t('맞는 스킬이 없어요') : t('설치된 스킬이 없어요')}</Text> : null}
      {([['project', t('이 작업공간')], ['user', t('내 PC')]] as const).map(([k, l]) => {
        const g = rows.filter((x) => x.scope === k);
        return g.length ? <View key={k}><Text style={{ color: C.textDim, fontSize: 12, marginBottom: 2 }}>{l}</Text>{g.map((x) => (
          <PressableRow key={x.id} minHeight={54} onPress={() => show(x)} style={{ justifyContent: 'center', paddingVertical: 6 }}>
            <Text style={{ color: C.text, fontSize: 14, fontWeight: '500' }}>{x.name}  <Text style={{ color: C.text3, fontSize: 11 }}>{AGENT[x.agent] || x.agent}{x.ours ? ' · CodingPT' : ''}</Text></Text>
            <Text numberOfLines={2} style={{ color: C.text3, fontSize: 12 }}>{x.description}</Text>
          </PressableRow>
        ))}</View> : null;
      })}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open?.name}>
        <Text style={{ color: C.textDim, fontSize: 12 }}>{open?.path}</Text>
        <ScrollView style={{ maxHeight: 380, marginTop: 8 }}><Text selectable style={{ color: C.text, fontFamily: v2.font.mono, fontSize: 12, lineHeight: 18 }}>{text}</Text></ScrollView>
        {open && !open.ours ? <View style={{ flexDirection: 'row', marginTop: 10 }}><Button stretch label={t('지우기')} onPress={() => { void remove(open); }} /></View> : null}
      </Sheet>
    </View>
  );
}
