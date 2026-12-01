// ShareSheet — 파일을 링크로 공유(묶음 I #22) + 설정 > 공유한 파일(SharesScreen). PC share-ui.js 와 같은 흐름.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, Linking, Share, Text, TextInput, View } from 'react-native';
import { Button, PressableRow, Sheet, Toggle } from '../../components/ui';
import { v2 } from '../../theme/v2Tokens';
import daemonService from '../../services/daemonService';
import * as api from '../../services/shareService';
import { ask, copyText } from '../git/useGit';
import { showAppAlert } from '../../components/AppAlert';
import { SHARE_DAYS, SHARE_MAX, SECRET_LABEL, scanSecrets, shareKind, localRefs, shareTitle, leftText, sizeText } from './shareModel';
import * as i18n from '../../i18n/index.ts';

const t = i18n.t;
export interface ShareTarget { path: string; host: number | null; label: string }
export const shareable = (p: string) => !!shareKind(p || '');
const why = (e: any) => (e?.code === 'TOO_LARGE' ? t('2MB 까지 공유할 수 있어요') : e?.code === 'TOO_MANY' ? t('공유 중인 것이 너무 많아요. 먼저 거두세요') : e?.code === 'RATE_LIMITED' ? t('잠시 뒤 다시 시도해 주세요') : t('하지 못했어요'));
const left = (x: api.SharedItem) => { const l = leftText(x.expiresAt, Date.now()); return t(l.key, l.vars as any); };
const bytesOf = (s: string) => { try { return unescape(encodeURIComponent(s)).length; } catch (_) { return s.length * 3; } };
async function revoke(x: api.SharedItem): Promise<boolean> {
  if (!(await ask({ title: '공유를 거둘까요?', text: '「{n}」 링크를 바로 볼 수 없게 되고, 서버에 올라간 사본을 지웁니다. 내 파일은 그대로예요.', ok: '거두기', vars: { n: x.title } }))) return false;
  try { await api.revokeShare(x.id); return true; } catch (e) { showAppAlert({ title: t('하지 못했어요'), message: why(e) }); return false; }
}

export default function ShareSheet({ target, onClose }: { target: ShareTarget | null; onClose: () => void }) {
  const C = v2.colors;
  const [text, setText] = useState<string | null>(null); const [item, setItem] = useState<api.SharedItem | null>(null); const [err, setErr] = useState('');
  const [days, setDays] = useState(7); const [ack, setAck] = useState(false); const [busy, setBusy] = useState(false);
  const key = useMemo(() => (target ? api.shareKeyOf(target.host, target.path) : ''), [target]);
  useEffect(() => {
    setText(null); setItem(null); setErr(''); setAck(false); setDays(7);
    if (!target) return undefined;
    let on = true;
    Promise.all([daemonService.fsRead(target.path, { host: target.host }), api.shareOf(key)])
      .then(([f, r]) => { if (!on) return; if (f.binary || f.tooLarge || typeof f.content !== 'string') setErr(t('2MB 까지 공유할 수 있어요')); else { setText(f.content); setItem(r.item); } })
      .catch((e) => { if (on) setErr(why(e)); });
    return () => { on = false; };
  }, [target, key]);
  const name = (target?.path || '').split('/').pop() || ''; const kind = shareKind(name);
  const found = useMemo(() => (text ? scanSecrets(text) : []), [text]);
  const refs = useMemo(() => (text ? localRefs(text, kind) : 0), [text, kind]);
  const bytes = useMemo(() => bytesOf(text || ''), [text]);
  const publish = async () => {
    setBusy(true); setErr('');
    try {
      const r = await api.publishShare({ sourceKey: key, title: shareTitle(text!, kind, name), fileName: name, sourceLabel: target!.label, kind, content: text, days, confirm: true });
      setItem(r.item); if (r.change === 'created') copyText(r.item.url);
    } catch (e) { setErr(why(e)); } finally { setBusy(false); }
  };
  const row = (a: string, b: string) => <View key={a} style={{ flexDirection: 'row', gap: 10 }}><Text style={{ width: 96, color: C.textDim, fontSize: 13 }}>{a}</Text><Text style={{ flex: 1, color: C.text, fontSize: 13 }}>{b}</Text></View>;
  const bad = text != null && (!text || bytes > SHARE_MAX);
  return (
    <Sheet visible={!!target} onClose={onClose} title={t('링크로 공유')}>
      {text == null ? (err ? null : <ActivityIndicator color={C.text3} />) : bad ? <Text style={{ color: C.text3 }}>{text ? t('2MB 까지 공유할 수 있어요') : t('빈 파일이에요')}</Text> : (
        <View style={{ gap: 10 }}>
          <Text style={{ color: C.text2, fontSize: 13, lineHeight: 19 }}>{item ? t('이 링크를 아는 사람은 누구나 공유한 사본을 볼 수 있어요. 파일을 고쳐도 [새 내용으로 바꾸기] 를 누를 때까지 사본은 그대로예요.') : t('지금 이 파일의 사본을 링크로 올려요. 링크를 아는 사람은 로그인 없이 누구나 볼 수 있어요.')}</Text>
          {row(t('공개되는 것'), `${name} · ${kind === 'html' ? 'HTML' : 'Markdown'} · ${sizeText(bytes)}`)}
          {row(t('볼 수 있는 사람'), t('링크를 아는 누구나'))}
          {item ? row(t('끝나는 때'), `${new Date(item.expiresAt).toLocaleString()} · ${left(item)}`) : null}
          {item ? row(t('본 횟수'), String(item.views)) : null}
          {refs ? <Text style={{ color: C.text3, fontSize: 12 }}>{t('옆에 있는 파일 {n}개(그림·스타일 등)는 함께 올라가지 않아요.', { n: refs })}</Text> : null}
          {found.length ? (
            <View style={{ flexDirection: 'row', gap: 10, alignItems: 'center', padding: 10, borderWidth: 1, borderColor: C.borderControl, borderRadius: v2.radius.md }}>
              <Text style={{ flex: 1, color: C.error, fontSize: 12, lineHeight: 18 }}>{t('비밀값처럼 보이는 것이 있어요')}: {found.map((f: any) => `${t((SECRET_LABEL as any)[f.kind])} ${t('({n}번째 줄)', { n: f.line })}`).join(', ')}. {t('그래도 공개합니다')}</Text>
              <Toggle value={ack} onValueChange={setAck} accessibilityLabel={t('그래도 공개합니다')} />
            </View>
          ) : null}
          <Text style={{ color: C.textDim, fontSize: 12 }}>{item ? t('바꾸면 끝나는 때') : t('끝나는 때')}</Text>
          <View style={{ flexDirection: 'row', gap: 6 }}>{SHARE_DAYS.map((d: number) => <PressableRow key={d} selected={d === days} onPress={() => setDays(d)} minHeight={34} radius={v2.radius.sm} style={{ paddingHorizontal: 12, justifyContent: 'center' }}><Text style={{ color: d === days ? C.text : C.text3, fontSize: 13 }}>{t('{n}일 뒤', { n: d })}</Text></PressableRow>)}</View>
          {item ? <Text selectable numberOfLines={2} style={{ color: C.text2, fontFamily: v2.font.mono, fontSize: 11 }}>{item.url}</Text> : null}
          {item ? <View style={{ flexDirection: 'row', gap: 8 }}>
            <Button size="sm" label={t('링크 복사')} onPress={() => { copyText(item.url); }} />
            <Button size="sm" label={t('보내기')} onPress={() => { Share.share({ message: item.url }).catch(() => {}); }} />
            <Button size="sm" variant="ghost" label={t('거두기')} onPress={() => { void revoke(item).then((ok) => { if (ok) setItem(null); }); }} />
          </View> : null}
          <Button variant="primary" label={item ? t('새 내용으로 바꾸기') : t('링크 만들기')} busy={busy} disabled={busy || (found.length > 0 && !ack)} onPress={() => { void publish(); }} />
        </View>
      )}
      {err ? <Text style={{ color: C.error, fontSize: 13, marginTop: 8 }}>{err}</Text> : null}
    </Sheet>
  );
}

export function SharesScreen() {
  const C = v2.colors;
  const [items, setItems] = useState<api.SharedItem[] | null>(null); const [err, setErr] = useState(''); const [q, setQ] = useState(''); const [open, setOpen] = useState<api.SharedItem | null>(null);
  const load = useCallback(() => { api.listShares().then((r) => { setItems(r.items); setErr(''); }).catch((e) => setErr(why(e))); }, []);
  useEffect(load, [load]);
  const s = q.trim().toLowerCase(); const rows = (items || []).filter((x) => !s || `${x.title} ${x.fileName} ${x.sourceLabel || ''}`.toLowerCase().includes(s));
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: C.text3, fontSize: 13, lineHeight: 19 }}>{t('HTML·Markdown 파일에서 [링크로 공유] 를 누르면 여기 쌓여요. 링크를 아는 사람은 누구나 볼 수 있고, 언제든 거둘 수 있어요.')}</Text>
      <TextInput value={q} onChangeText={setQ} placeholder={t('공유한 파일 찾기')} placeholderTextColor={C.textDim} autoCapitalize="none" style={{ color: C.text, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12, height: 42 }} />
      {err ? <Text style={{ color: C.text3 }}>{err}</Text> : !items ? <ActivityIndicator color={C.text3} /> : !rows.length ? <Text style={{ color: C.text3, fontSize: 13 }}>{items.length ? t('맞는 것이 없어요') : t('공유한 파일이 없어요')}</Text> : null}
      {rows.map((x) => (
        <PressableRow key={x.id} minHeight={53} onPress={() => setOpen(x)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, opacity: x.expired ? 0.55 : 1 }}>
          <View style={{ flex: 1 }}><Text numberOfLines={1} style={{ color: C.text, fontSize: 14, fontWeight: '500' }}>{x.title}</Text><Text numberOfLines={1} style={{ color: C.text3, fontSize: 12 }}>{[x.sourceLabel, sizeText(x.bytes), t('{n}번 봄', { n: x.views })].filter(Boolean).join(' · ')}</Text></View>
          <Text style={{ color: C.text3, fontSize: 12 }}>{x.expired ? t('끝남') : left(x)}</Text>
        </PressableRow>
      ))}
      <Sheet visible={!!open} onClose={() => setOpen(null)} title={open?.title}>
        {open ? <View style={{ gap: 8 }}>
          {!open.expired ? <>
            <Text selectable style={{ color: C.text2, fontFamily: v2.font.mono, fontSize: 11 }}>{open.url}</Text>
            <Button label={t('링크 복사')} onPress={() => { copyText(open.url); setOpen(null); }} />
            <Button label={t('링크 열기')} onPress={() => { Linking.openURL(open.url).catch(() => {}); }} />
            <Button label={t('7일 뒤로 늘리기')} onPress={() => { api.extendShare(open.id, 7).then(() => { setOpen(null); load(); }).catch((e) => showAppAlert({ title: t('하지 못했어요'), message: why(e) })); }} />
          </> : null}
          <Button variant="ghost" label={open.expired ? t('기록 지우기') : t('거두기')} onPress={() => { const x = open; setOpen(null); setTimeout(() => { void revoke(x).then((ok) => { if (ok) load(); }); }, 350); }} />
        </View> : null}
      </Sheet>
    </View>
  );
}
