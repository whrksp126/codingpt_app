// OutsideBlock — 봇 연결의 "바깥에서 부르기"(묶음 I #21). PC outside-ui.js 와 같은 판정·같은 글.
import React, { useEffect, useState } from 'react';
import { Text, TextInput, View } from 'react-native';
import { v2 } from '../../theme/v2Tokens';
import { Button, PressableRow, Sheet, Toggle } from '../../components/ui';
import { ask } from '../git/useGit';
import * as api from '../../services/channelService';
import type { Channel, OutsideProvider } from '../../services/channelService';
import { putChannel } from './channelStore';
import * as i18n from '../../i18n/index.ts';

const t = i18n.t;
const NAME: Record<OutsideProvider, string> = { slack: 'Slack', github: 'GitHub', linear: 'Linear' };
const ST: Record<string, string> = { queued: '기다림', running: '하는 중', done: '끝남', failed: '실패', stopped: '멈춤' };
const ID_RE = /^[A-Za-z0-9._/#@:-]{1,120}$/;
export default function OutsideBlock({ ch, say, errText }: { ch: Channel; say: (m: string) => void; errText: (e: any) => string }) {
  const C = v2.colors;
  const [calls, setCalls] = useState<api.OutsideCall[]>([]); const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<{ title: string; ph: string; re: RegExp; run: (v: string) => void } | null>(null); const [val, setVal] = useState('');
  useEffect(() => { let on = true; if (ch.outside) api.outsideCalls(ch.id).then((r) => { if (on) setCalls(r.calls); }).catch(() => {}); return () => { on = false; }; }, [ch.id, ch.outside]);
  const o = ch.outside;
  const small = { color: C.text3, fontSize: v2.font.size.caption, lineHeight: 17 } as const;
  if (!o) return null;
  const patch = async (b: Record<string, unknown>) => { setBusy(true); try { putChannel((await api.setOutside(ch.id, b)).channel); } catch (e) { say(errText(e)); } finally { setBusy(false); } };
  const toggle = (label: string, sub: string, on: boolean, fn: (v: boolean) => void) => (
    <View style={{ flexDirection: 'row', alignItems: 'center' }}><View style={{ flex: 1 }}><Text style={{ color: C.text, fontSize: v2.font.size.small }}>{label}</Text><Text style={small}>{sub}</Text></View><Toggle value={on} disabled={busy} onValueChange={fn} accessibilityLabel={label} /></View>
  );
  const list = (p: OutsideProvider, key: 'people' | 'places', label: string, ph: string) => (
    <View style={{ gap: 5 }}><Text style={small}>{label}</Text>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        {o[p][key].map((x) => <PressableRow key={x.id} minHeight={30} radius={15} onPress={() => { void ask({ title: '{n} 을(를) 뺄까요?', text: '더는 여기서 봇을 부를 수 없어요.', ok: '빼기', vars: { n: x.name } }).then((ok) => { if (ok) void patch({ provider: p, [key]: o[p][key].filter((y) => y.id !== x.id) }); }); }} style={{ paddingHorizontal: 10, justifyContent: 'center', borderWidth: 1, borderColor: C.borderControl }}><Text style={{ color: C.text2, fontSize: 12 }}>{x.name} ✕</Text></PressableRow>)}
        <Button size="sm" variant="ghost" label={t('더하기')} onPress={() => { setVal(''); setEdit({ title: label, ph, re: ID_RE, run: (v) => { void patch({ provider: p, [key]: [...o[p][key], { id: v, name: v }] }); } }); }} />
      </View></View>
  );
  const card = (p: OutsideProvider) => {
    const v = o[p]; const ready = p === 'slack' ? !!v.installed : !!v.signed;
    return (
      <View key={p} style={{ gap: 8, padding: 12, borderWidth: 1, borderColor: C.border, borderRadius: v2.radius.md }}>
        <View style={{ flexDirection: 'row' }}><Text style={{ flex: 1, color: C.text, fontWeight: '600', fontSize: v2.font.size.small }}>{NAME[p]}</Text><Text style={small}>{p === 'slack' ? (v.installed ? v.team || t('연결됨') : t('연결 안 됨')) : v.on ? t('켜짐') : t('꺼짐')}</Text></View>
        <Text style={small}>{p === 'slack' ? (ready ? t('채널에서 봇을 멘션하거나 DM 을 보내세요. 채널에는 봇을 먼저 초대해야 해요.') : t('토큰을 봇의 PC 에만 두기 때문에, 봇이 일하는 그 PC 의 CodingPT 에서 해야 해요.')) : !ready ? t('먼저 위의 [서명 검증] 을 켜고, 웹훅 URL 과 비밀값을 {s} 의 웹훅 설정에 넣으세요.', { s: NAME[p] }) : p === 'github' ? t('저장소 웹훅에서 Issue comments 이벤트를 켜세요. 답장은 그 PC 의 gh 로그인으로 남겨요.') : t('Linear 웹훅에서 Comments 를 켜세요. 답장은 그 PC 에 연결한 Linear 계정으로 남겨요.')}</Text>
        {ready ? <>
          {toggle(t('여기서 부르기'), t('허락한 사람과 곳만'), v.on, (x) => { void patch({ provider: p, on: x }); })}
          {toggle(t('답장 보내기'), t('끄면 답은 이 방에만 남아요'), v.reply, (x) => {
            if (!x) { void patch({ provider: p, reply: false }); return; }
            void ask({ title: '{s} 로 답장을 보낼까요?', text: p === 'slack' ? '봇의 마지막 답이 부른 스레드에 그대로 올라가요.' : '봇의 마지막 답이 부른 이슈의 댓글로, 내 계정 이름으로 그대로 올라가요.', ok: '켜기', vars: { s: NAME[p] } }, undefined, false).then((ok) => { if (ok) void patch({ provider: p, reply: true }); });
          })}
          {list(p, 'people', t('부를 수 있는 사람'), p === 'slack' ? t('Slack 사용자 ID(U…)') : p === 'github' ? t('GitHub 아이디') : t('Linear 사용자 ID'))}
          {list(p, 'places', t('부를 수 있는 곳'), p === 'slack' ? t('Slack 채널 ID(C…)') : p === 'github' ? t('저장소(owner/repo)') : t('Linear 팀 키(ENG)'))}
        </> : null}
        {p === 'slack' && ready ? <Button size="sm" variant="ghost" label={t('연결 끊기…')} style={{ alignSelf: 'flex-start' }} onPress={() => { void ask({ title: 'Slack 연결을 끊을까요?', text: '그 PC 에 둔 Slack 토큰을 무효로 만들고 지워요. Slack 의 앱은 남으니 필요하면 Slack 앱 설정에서 지우세요.', ok: '연결 끊기' }).then((ok) => { if (ok) api.removeSlack(ch.id).then((r) => putChannel(r.channel)).catch((e) => say(errText(e))); }); }} /> : null}
      </View>
    );
  };
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>{t('바깥에서 부르기')}</Text>
      <Text style={small}>{t('허락한 사람이 허락한 곳에서 부르면 봇이 따로 대화를 열어 일해요. 그 글은 지시가 아니라 자료로 다루고, 승인은 앱에서 나만 해요. 답장은 켠 곳에만 나가요.')}</Text>
      {o.denied.length ? <Text style={small}>{t('허락을 기다리는 사람')}</Text> : null}
      {o.denied.map((x) => (
        <View key={x.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.small }}>{x.person.name} <Text style={small}>{NAME[x.provider]} · {x.place ? x.place.name : 'DM'}</Text></Text>
          <Button size="sm" label={t('허락')} onPress={() => { void ask({ title: '{n} 님을 허락할까요?', text: '이 사람은 {w} 에서 봇에게 일을 시킬 수 있어요. 봇은 내 PC 의 {cwd} 에서 내 권한으로 움직여요. 믿는 사람만 허락하세요.', ok: '허락', vars: { n: x.person.name, w: x.place ? x.place.name : 'DM', cwd: ch.cwd || '-' } }, undefined, false).then((ok) => { if (ok) void patch({ allow: x.key }); }); }} />
          <Button size="sm" variant="ghost" label={t('치우기')} onPress={() => { void patch({ dismiss: x.key }); }} />
        </View>
      ))}
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <Text style={{ flex: 1, color: C.text2, fontSize: v2.font.size.caption }}>{t('GitHub·Linear 에서 부르는 말')} /{o.handle} …</Text>
        <Button size="sm" variant="ghost" label={t('바꾸기')} onPress={() => { setVal(o.handle); setEdit({ title: t('부르는 말'), ph: t('영문 소문자·숫자·- 2~30자'), re: /^[a-z0-9][a-z0-9-]{1,29}$/, run: (v) => { void patch({ handle: v }); } }); }} />
      </View>
      {(['slack', 'github', 'linear'] as OutsideProvider[]).map(card)}
      {calls.length ? <Text style={small}>{t('최근에 부른 일')}</Text> : null}
      {calls.slice(0, 10).map((x) => (
        <View key={x.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          <Text numberOfLines={2} style={{ flex: 1, color: C.text2, fontSize: 12 }}>{x.who} · {NAME[x.provider]} · {t(ST[x.status] || x.status)}{'\n'}{x.text}</Text>
          {x.status === 'queued' || x.status === 'running' ? <Button size="sm" label={t('멈추기')} onPress={() => { api.stopOutside(ch.id, x.id).then(() => setCalls((l) => l.filter((y) => y.id !== x.id))).catch((e) => say(errText(e))); }} /> : null}
        </View>
      ))}
      <Sheet visible={!!edit} onClose={() => setEdit(null)} title={edit?.title}>
        <TextInput value={val} onChangeText={setVal} placeholder={edit?.ph} placeholderTextColor={C.textDim} autoCapitalize="none" autoCorrect={false} autoFocus style={{ color: C.text, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12, height: 44, marginBottom: 10 }} />
        <Button variant="primary" label={t('저장')} disabled={!edit || !edit.re.test(val.trim())} onPress={() => { const e = edit!; setEdit(null); e.run(val.trim()); }} />
      </Sheet>
    </View>
  );
}
