// 설정 > 플러그인(폰) — 그 PC 의 플러그인을 찾고 허락해 설치·켜기·끄기·지우기, 이 폰의 색 고르기. 화면 플러그인(편집기·패널)과 문법·아이콘은 PC 에서만 쓰인다.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Switch, Text, TextInput, View } from 'react-native';
import { v2 } from '../../theme/v2Tokens';
import { PressableRow } from '../../components/ui';
import Button from '../../components/ui/Button';
import { inputStyle } from '../start/StartFields';
import { taskRpc } from '../../services/taskService';
import { startErrorText } from '../start/startText';
import { dropLook, getLook, setLook, toAppColors, useLookRev, type Look } from '../../theme/pluginLook';
import * as i18n from '../../i18n/index.ts';
import * as M from './pluginModel';

const t = i18n.t as (s: string, v?: any) => string;
const FAIL = M.FAIL_TEXT as Record<string, string>; const UNS = M.UNSUPPORTED as Record<string, string>;
const errOf = (e: any) => (UNS[e?.message] ? t(UNS[e.message]) : FAIL[e?.code] ? t(FAIL[e.code]) : startErrorText(e?.code));
const hexOnly = (v: string) => (/^#[0-9a-f]{6}$/i.test(v) ? v : /^#[0-9a-f]{3}$/i.test(v) ? '#' + [...v.slice(1)].map((c) => c + c).join('') : null);

export default function PluginsScreen({ host }: { host: number }) {
  const C = v2.colors;
  const [c, setC] = useState<any>(null); const [err, setErr] = useState<any>(null); const [filter, setFilter] = useState('all'); const [q, setQ] = useState('');
  const [ask, setAsk] = useState<any>(null); const [busy, setBusy] = useState(''); const [live, setLive] = useState<any[]>([]);
  useLookRev();
  const gen = useRef(0);
  const load = useCallback(async (refresh = false) => {
    const my = ++gen.current; setErr(null);
    try {
      const r: any = await taskRpc('task.plugin.catalog', { refresh }, host); if (my !== gen.current) return;
      setC(r);
      const d: any = await taskRpc('task.plugin.data', {}, host).catch(() => ({ plugins: [] })); if (my !== gen.current) return;
      setLive(d.plugins);
      // 그 PC 에서 꺼지거나 지워진 플러그인의 색은 이 폰에서도 내린다.
      const on = new Set(d.plugins.map((p: any) => p.id)); const look = getLook();
      (Object.keys(look) as (keyof Look)[]).forEach((k) => { const v = look[k]; if (v && v.host === host && !on.has(v.plugin)) dropLook(v.plugin, host); });
    } catch (e) { if (my === gen.current) setErr(e); }
  }, [host]);
  useEffect(() => { void load(); return () => { gen.current++; }; }, [load]);
  const rows: any[] = useMemo(() => M.listRows(c?.plugins, filter, q), [c, filter, q]);
  const act = async (id: string, m: string, p: any) => { if (busy) return; setBusy(id); try { await taskRpc(m, p, host); if (m !== 'task.plugin.set' || !p.enabled) dropLook(id, host); await load(); } catch (e) { Alert.alert(t('하지 못했어요'), errOf(e)); } setBusy(''); };
  const inspect = async (p: any) => {
    if (busy) return; setBusy(p.id); const my = gen.current;
    try { let r: any = null; for (let i = 0; i < 18; i++) { r = await taskRpc('task.plugin.inspect', { id: p.id }, host); if (my !== gen.current || !r.pending) break; } if (my !== gen.current) return; if (r.pending) throw { code: 'PLUGIN_NETWORK' }; setAsk({ p, r }); } catch (e) { Alert.alert(t('하지 못했어요'), errOf(e)); } finally { setBusy(''); }
  };
  if (err && !c) return <View style={{ alignItems: 'center', gap: 12, paddingVertical: 24 }}><Text style={{ color: C.text3, textAlign: 'center' }}>{errOf(err)}</Text><Button size="sm" label={t('다시 시도')} onPress={() => { void load(true); }} /></View>;
  if (!c) return <View style={{ paddingVertical: 28 }}><ActivityIndicator color={C.text3} /></View>;
  if (ask) return <Consent ask={ask} back={() => setAsk(null)} go={async () => { const { p, r } = ask; setAsk(null); await act(p.id, 'task.plugin.install', { id: p.id, hash: r.hash, confirm: true }); }} />;
  return (
    <View style={{ gap: 12 }}>
      <LookRows live={live} host={host} />
      <TextInput value={q} onChangeText={setQ} placeholder={t('이름·확장자로 찾기')} placeholderTextColor={C.textDim} autoCapitalize="none" style={inputStyle()} />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
        {(M.FILTERS as [string, string][]).map(([k, l]) => <PressableRow key={k} onPress={() => setFilter(k)} selected={k === filter} minHeight={34} radius={v2.radius.sm} style={{ paddingHorizontal: 12 }}><Text style={{ color: k === filter ? C.text : C.text2, fontSize: 13 }}>{t(l)}</Text></PressableRow>)}
      </ScrollView>
      {c.stale ? <Note s={t('인터넷에 연결되지 않아 저장해 둔 목록이에요')} /> : null}
      {!rows.length ? <Note s={t('찾는 플러그인이 없어요')} /> : null}
      {rows.map((p) => {
        const kinds = [...new Set(p.contributes.map((x: any) => x.kind))].map((k: any) => t((M.KIND_TEXT as any)[k] || k)).join(' · ');
        const pv = p.preview?.[0];
        return (
          <View key={p.id} style={{ borderTopWidth: 1, borderTopColor: C.border, paddingVertical: 12, gap: 8, opacity: p.support.ok ? 1 : 0.6 }}>
            <View style={{ flexDirection: 'row', gap: 12, alignItems: 'center' }}>
              <View style={{ width: 36, height: 36, borderRadius: 8, backgroundColor: pv?.background || C.elevated2, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.borderControl }}><Text style={{ color: pv?.foreground || C.text, fontWeight: '600' }}>{pv ? 'A' : (p.name || '?')[0]}</Text></View>
              <View style={{ flex: 1 }}><Text style={{ color: C.text, fontSize: 15, fontWeight: '500' }}>{p.name} <Text style={{ color: C.textDim, fontSize: 12 }}>{p.installed ? p.installed.version : p.version}</Text></Text><Text style={{ color: C.text3, fontSize: 12 }}>{[kinds, p.license].filter(Boolean).join(' · ')}</Text></View>
              {p.installed ? <Switch value={!!p.installed.enabled} disabled={!!busy} onValueChange={(v) => { void act(p.id, 'task.plugin.set', { id: p.id, enabled: v }); }} accessibilityLabel={t('켜기')} /> : p.support.ok ? <Button size="sm" label={busy === p.id ? t('확인하는 중…') : t('설치')} disabled={!!busy} onPress={() => { void inspect(p); }} /> : null}
            </View>
            {p.description ? <Text style={{ color: C.text2, fontSize: 13, lineHeight: 18 }}>{p.description}</Text> : null}
            {!p.support.ok ? <Note s={t(UNS[p.support.reason] || '지원하지 않아요')} /> : null}
            {p.installed?.integrity ? <Text style={{ color: C.error, fontSize: 12 }}>{t('파일이 바뀌어 껐어요')}</Text> : null}
            {p.installed ? <View style={{ flexDirection: 'row', gap: 8 }}>
              {M.hasUpdate(p) ? <Button size="sm" label={t('업데이트')} disabled={!!busy} onPress={() => { void inspect(p); }} /> : null}
              <Button size="sm" variant="ghost" label={t('지우기')} disabled={!!busy} onPress={() => Alert.alert(t('{name} 을 지울까요?', { name: p.name }), t('그 PC 에서 플러그인 파일과 플러그인이 저장한 값을 지워요. 이 플러그인으로 고친 내 파일은 그대로예요.'), [{ text: t('취소'), style: 'cancel' }, { text: t('지우기'), style: 'destructive', onPress: () => { void act(p.id, 'task.plugin.remove', { id: p.id, confirm: true }); } }])} />
            </View> : null}
          </View>
        );
      })}
      <Note s={t('목록은 공개 저장소 stablyai/orca-plugins 에서 그 PC 가 직접 받아요. 편집기·패널·문법·아이콘은 PC 화면에서 쓰이고, 테마는 이 폰에서도 고를 수 있어요.')} />
      <Button size="sm" variant="ghost" label={t('새로고침')} style={{ alignSelf: 'flex-start' }} onPress={() => { void load(true); }} />
    </View>
  );
}
const Note = ({ s }: { s: string }) => <Text style={{ color: v2.colors.text3, fontSize: 12, lineHeight: 18 }}>{s}</Text>;

function Consent({ ask, back, go }: { ask: any; back: () => void; go: () => void }) {
  const C = v2.colors; const { p, r } = ask;
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: C.text, fontSize: 17, fontWeight: '600' }}>{t('{name} 설치', { name: p.name })}</Text>
      <Text style={{ color: C.text2, fontSize: 14 }}>{t('이 플러그인은 다음을 할 수 있어요')}</Text>
      {(M.grantLines(r.grants, t) as any[]).map((g, i) => <View key={i} style={{ borderWidth: 1, borderColor: g.warn ? C.warn : C.border, borderRadius: 8, padding: 12, gap: 4 }}><Text style={{ color: C.text, fontSize: 14, fontWeight: '500' }}>{g.text}</Text>{g.detail ? <Note s={g.detail} /> : null}</View>)}
      {r.skipped.length ? <Note s={t('CodingPT 에서 쓰지 않는 항목') + ': ' + r.skipped.join(', ')} /> : null}
      <Note s={[`${r.name} ${r.version}`, r.license || t('라이선스 표기 없음'), t('파일 {n}개', { n: r.files }), Math.max(1, Math.round(r.bytes / 1024)) + 'KB', 'sha256 ' + r.hash.slice(0, 16) + '…'].join(' · ')} />
      <View style={{ flexDirection: 'row', gap: 8 }}><Button variant="ghost" label={t('취소')} onPress={back} /><Button variant="primary" label={t(p.installed ? '허락하고 업데이트' : '허락하고 설치')} onPress={go} /></View>
    </View>
  );
}

/** 이 폰의 색 — 밝은/어두운 화면과 터미널. 고르면 색 값을 베껴 둔다. */
function LookRows({ live, host }: { live: any[]; host: number }) {
  const C = v2.colors;
  const [opts, setOpts] = useState<Record<string, { plugin: string; key: string; title: string; data: any }[]>>({});
  useEffect(() => {
    let dead = false;
    (async () => {
      const out: any = { light: [], dark: [], termLight: [], termDark: [] };
      for (const p of live) {
        for (const x of p.themes) { try { const d: any = await taskRpc('task.plugin.data', { id: p.id, kind: 'theme', key: x.id }, host); const v = M.mapTheme(d, hexOnly); if (v) out[d.base].push({ plugin: p.id, key: x.id, title: x.title, data: toAppColors(v as any) }); } catch (_) { /* 그 테마만 빠진다 */ } if (dead) return; }
        for (const x of p.terminalThemes) { try { const d: any = await taskRpc('task.plugin.data', { id: p.id, kind: 'terminal', key: x.id }, host); out[d.mode === 'light' ? 'termLight' : 'termDark'].push({ plugin: p.id, key: x.id, title: x.title, data: d.colors }); } catch (_) { /* 〃 */ } if (dead) return; }
      }
      if (!dead) setOpts(out);
    })();
    return () => { dead = true; };
  }, [live, host]);
  const look = getLook();
  const rows = ([['light', '밝은 화면 색'], ['dark', '어두운 화면 색'], ['termLight', '밝은 터미널 색'], ['termDark', '어두운 터미널 색']] as [keyof Look, string][]).filter(([k]) => (opts[k] || []).length || look[k]);
  if (!rows.length) return null;
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: C.text2, fontSize: 13, fontWeight: '600' }}>{t('색과 아이콘')}</Text>
      {rows.map(([slot, label]) => (
        <View key={slot} style={{ gap: 6 }}>
          <Text style={{ color: C.text, fontSize: 14 }}>{t(label)}</Text>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
            {[null, ...(opts[slot] || [])].map((o) => { const on = o ? look[slot]?.key === o.key && look[slot]?.plugin === o.plugin : !look[slot]; return <PressableRow key={o ? o.plugin + o.key : 'none'} selected={on} minHeight={34} radius={v2.radius.sm} style={{ paddingHorizontal: 12 }} onPress={() => setLook(slot, o ? { ...o, host } : null)}><Text style={{ color: on ? C.text : C.text2, fontSize: 13 }}>{o ? o.title : t('기본')}</Text></PressableRow>; })}
          </ScrollView>
        </View>
      ))}
    </View>
  );
}
