// LocalLlmScreen — 설정 › 로컬 AI(작업 #36). 그 PC 의 로컬 모델(Ollama)로 Claude Code 를 돌린다.
//  정본은 그 PC 의 데몬(local-llm.js, task.llm.*). 판정은 localLlmModel.ts(PC local-llm-model.js 와 한 벌).
//  폰에서도 모델 받기·기본 모델 고르기·시험까지 된다 — 받은 모델은 새 작업·채팅의 모델 목록에 '(로컬)' 로 나온다.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, Linking, ScrollView, Text, View } from 'react-native';
import { v2 } from '../../theme/v2Tokens';
import { PressableRow } from '../../components/ui';
import Button from '../../components/ui/Button';
import { haptic } from '../../animations/haptics';
import { taskRpc } from '../../services/taskService';
import { startErrorText } from '../start/startText';
import * as i18n from '../../i18n/index.ts';
import { FIT_TEXT, activePulls, ctxLabel, engineLine, fmtGB, modelLabel, pullPct } from './localLlmModel';

const t = i18n.t as (s: string, v?: any) => string;
const FAIL: Record<string, string> = {
  LLM_NOT_INSTALLED: 'Ollama 가 설치돼 있지 않아요',
  LLM_START_FAILED: '로컬 AI 엔진을 시작하지 못했어요',
  LLM_OFFLINE: '로컬 AI 엔진이 꺼져 있어요',
  LLM_UNSUPPORTED: '이 기능은 아직 macOS·리눅스에서만 돼요',
  CONFIRM_REQUIRED: '확인이 필요해요',
};
const errOf = (e: any) => (FAIL[e?.code] ? t(FAIL[e.code]) : e?.code === 'LLM_HTTP' && e?.message ? String(e.message) : startErrorText(e?.code));

type Props = { host: number; wss: any[]; goTerm: (wsId: string, tid: number) => void; activeWs: string };

export default function LocalLlmScreen({ host, wss, goTerm, activeWs }: Props) {
  const C = v2.colors;
  const [r, setR] = useState<any>(null);
  const [err, setErr] = useState<any>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const alive = useRef(true);
  useEffect(() => () => { alive.current = false; }, []);
  const load = useCallback(async () => {
    try { const x = await taskRpc<any>('task.llm.status', {}, host); if (alive.current) { setR(x); setErr(null); } } catch (e) { if (alive.current) setErr(e); }
  }, [host]);
  useEffect(() => { void load(); }, [load]);
  // 받는 중이면 진행률을 다시 읽는다.
  const pulling = r ? activePulls(r).length > 0 : false;
  useEffect(() => {
    if (!pulling) return undefined;
    const id = setInterval(() => { void load(); }, 2000);
    return () => clearInterval(id);
  }, [pulling, load]);

  const act = async (key: string, m: string, p: any = {}, okMsg?: string) => {
    if (busy) return null;
    setBusy(key); haptic.select();
    let x: any = null;
    try { x = await taskRpc<any>(m, p, host); if (okMsg) Alert.alert(okMsg); } catch (e) { Alert.alert(t('하지 못했어요'), errOf(e)); }
    if (alive.current) setBusy(null);
    await load();
    return x;
  };

  if (err && !r) return <View style={{ alignItems: 'center', gap: 12, paddingVertical: 24 }}><Note s={t('로컬 AI 상태를 읽지 못했어요')} /><Button size="sm" label={t('다시 시도')} onPress={() => { void load(); }} /></View>;
  if (!r) return <View style={{ alignItems: 'center', paddingVertical: 28 }}><ActivityIndicator color={C.text3} /></View>;

  const ws = wss.find((w) => String(w.id) === activeWs) || wss[0];
  const install = async () => {
    if (!r.engine.canBrew) { void Linking.openURL(r.engine.download); return; }
    if (!ws) { Alert.alert(t('먼저 그 PC 에 워크스페이스를 하나 여세요')); return; }
    const x = await act('install', 'task.llm.install', { cwd: ws.localPath || '' });
    if (x?.url) void Linking.openURL(x.url);
    else if (x?.tid != null) goTerm(String(ws.id), x.tid);
  };

  return (
    <View style={{ gap: 10 }}>
      <H s={t('이 PC')} />
      <Line label={t('기기')} value={[r.chip, `${t('메모리')} ${r.ram}GB`].filter(Boolean).join(' · ')} />
      <Line label={t('엔진')} value={engineLine(r, t)}>
        {!r.supported ? null
          : !r.engine.installed ? <Button size="sm" variant="primary" label={r.engine.canBrew ? t('Ollama 설치') : t('내려받기 페이지')} disabled={!!busy} onPress={() => { void install(); }} />
            : !r.engine.running ? <Button size="sm" label={t('시작')} disabled={!!busy} onPress={() => { void act('start', 'task.llm.start'); }} />
              : r.engine.managed ? <Button size="sm" variant="ghost" label={t('멈추기')} disabled={!!busy} onPress={() => { void act('stop', 'task.llm.stop'); }} /> : null}
      </Line>
      {!r.supported ? <Note s={t('이 기능은 아직 macOS·리눅스에서만 돼요')} /> : null}
      {!r.claude.installed ? <Note s={t('로컬 모델은 Claude Code 로 실행해요. 설정 › 에이전트에서 Claude 를 먼저 설치하세요(로그인·구독은 필요 없어요).')} /> : null}

      {r.engine.running ? (
        <>
          <H s={t('받은 모델')} />
          {!r.models.length ? <Note s={t('아직 받은 모델이 없어요. 아래 추천 모델에서 받으세요.')} /> : r.models.map((m: any) => {
            const main = r.config.mainModel === m.tag;
            const ld = r.loaded.find((x: any) => x.tag === m.tag);
            const desc = [fmtGB(m.sizeGB), m.params, t(FIT_TEXT[m.fit]), ld ? t('메모리에 올라감 · GPU {n}%', { n: ld.gpuPct ?? '?' }) : null].filter(Boolean).join(' · ');
            const menu = () => Alert.alert(modelLabel(m.tag, r.catalog), undefined, [
              { text: t('시험'), onPress: () => { void act('test:' + m.tag, 'task.llm.test', { tag: m.tag }).then((x) => { if (x) Alert.alert(t('응답 확인 · 초당 {n}토큰 · 적재 {s}초', { n: x.tokensPerSec ?? '?', s: x.loadSec ?? '?' })); }); } },
              { text: t('지우기'), style: 'destructive', onPress: () => Alert.alert(t('이 모델을 지울까요?'), t('{model} 파일을 이 PC 에서 지워요. 다시 쓰려면 다시 받아야 해요.', { model: m.tag }), [{ text: t('취소'), style: 'cancel' }, { text: t('지우기'), style: 'destructive', onPress: () => { void act('rm', 'task.llm.remove', { tag: m.tag, confirm: true }); } }]) },
              { text: t('취소'), style: 'cancel' },
            ]);
            return (
              <View key={m.tag} style={{ borderTopWidth: 1, borderTopColor: C.border }}>
                <PressableRow disabled={!!busy} onPress={() => { if (!main) void act('main', 'task.llm.config', { mainModel: m.tag }); }} onLongPress={menu} minHeight={56} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }} accessibilityRole="radio" selected={main}>
                  <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: main ? 5 : 1.5, borderColor: main ? C.text : C.text3 }} />
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.text, fontSize: 15 }}>{modelLabel(m.tag, r.catalog)}{main ? <Text style={{ color: C.text3, fontSize: 12 }}>{'  ' + t('기본')}</Text> : null}</Text>
                    <Text numberOfLines={2} style={{ color: C.text3, fontSize: 12 }}>{desc}</Text>
                  </View>
                  {busy === 'test:' + m.tag ? <ActivityIndicator color={C.text3} /> : <Button size="sm" variant="ghost" label="⋯" accessibilityLabel={t('더 보기')} onPress={menu} />}
                </PressableRow>
              </View>
            );
          })}
        </>
      ) : null}

      {r.engine.installed && r.supported ? (
        <>
          <H s={t('추천 모델')} />
          {r.catalog.map((c: any) => {
            const job = r.pulls.find((p: any) => p.tag === c.tag && !p.done);
            const lastFail = r.pulls.find((p: any) => p.tag === c.tag && p.done && p.error);
            const pct = job ? pullPct(job) : null;
            const tags = [fmtGB(c.sizeGB), t(FIT_TEXT[c.fit]), c.recommended ? t('이 PC 추천') : null].filter(Boolean).join(' · ');
            const go = () => {
              if (c.fit !== 'no') { void act('pull', 'task.llm.pull', { tag: c.tag }); return; }
              Alert.alert(t('이 PC 메모리로는 부족해요'), t('{model} 은 약 {gb}GB 라 이 PC({ram}GB)에서는 매우 느리거나 실행되지 않을 수 있어요. 그래도 받을까요?', { model: c.name, gb: c.sizeGB, ram: r.ram }), [{ text: t('취소'), style: 'cancel' }, { text: t('받기'), onPress: () => { void act('pull', 'task.llm.pull', { tag: c.tag }); } }]);
            };
            return (
              <View key={c.tag} style={{ borderTopWidth: 1, borderTopColor: C.border, paddingVertical: 10, gap: 6 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
                  <View style={{ flex: 1 }}>
                    <Text style={{ color: C.text, fontSize: 15 }}>{c.name}</Text>
                    <Text style={{ color: C.text3, fontSize: 12 }}>{t(c.desc)}</Text>
                    <Text style={{ color: C.text3, fontSize: 12 }}>{tags}</Text>
                  </View>
                  {job ? <Button size="sm" variant="ghost" label={t('취소')} onPress={() => { void act('cancel', 'task.llm.cancel', { tag: c.tag }); }} />
                    : c.installed ? <Text style={{ color: C.text3, fontSize: 12 }}>{t('받음')}</Text>
                      : <Button size="sm" variant={c.recommended ? 'primary' : undefined} label={t('받기')} disabled={!!busy} onPress={go} />}
                </View>
                {job ? (
                  <View style={{ gap: 4 }}>
                    <View style={{ height: 4, borderRadius: 2, backgroundColor: C.border, overflow: 'hidden' }}><View style={{ width: `${pct ?? 0}%`, height: '100%', backgroundColor: C.text2 }} /></View>
                    <Text style={{ color: C.text3, fontSize: 11 }}>{`${t(job.status)} ${pct == null ? '' : pct + '%'}`}</Text>
                  </View>
                ) : null}
                {lastFail && !job ? <Note s={t('받기 실패: {e}', { e: lastFail.error || '' })} /> : null}
              </View>
            );
          })}
        </>
      ) : null}

      {r.models.length ? (
        <>
          <H s={t('실행 설정')} />
          <Text style={{ color: C.text, fontSize: 14 }}>{t('서브에이전트 모델')}</Text>
          <Note s={t('Claude 가 일을 나눠 맡기는 서브에이전트가 쓸 모델이에요. 메모리가 넉넉하지 않으면 메인과 같게 두세요.')} />
          <Seg items={[['', t('메인 모델과 같게')], ...r.models.map((m: any) => [m.tag, modelLabel(m.tag, r.catalog)] as [string, string])]} value={r.config.subModel || ''} onChange={(v) => { void act('sub', 'task.llm.config', { subModel: v || null }); }} />
          <Text style={{ color: C.text, fontSize: 14, marginTop: 8 }}>{t('컨텍스트 길이')}</Text>
          <Note s={t('한 번에 기억하는 대화 길이예요. 길수록 메모리를 더 써요. 이 PC 기본값: {n}', { n: ctxLabel(r.config.contextDefault) })} />
          <Seg items={r.config.contextChoices.map((n: number) => [n, ctxLabel(n)] as [number, string])} value={r.config.contextLength} onChange={(v) => { void act('ctx', 'task.llm.config', { contextLength: v }); }} />
        </>
      ) : null}

      <Note s={t("새 작업·채팅·터미널 추가에서 모델을 '(로컬)' 로 고르면 이 PC 의 모델로 Claude Code 가 돌아요. 원격 승인·알림·서브에이전트가 그대로 되고, 로그인·구독 없이 대화가 이 PC 밖으로 나가지 않아요.")} />
      <Button size="sm" variant="ghost" label={t('상태 새로고침')} style={{ alignSelf: 'flex-start' }} onPress={() => { void load(); }} />
    </View>
  );
}

const H = ({ s }: { s: string }) => <Text style={{ color: v2.colors.text2, fontSize: 13, fontWeight: '600', marginTop: 12 }}>{s}</Text>;
const Note = ({ s }: { s: string }) => <Text style={{ color: v2.colors.text3, fontSize: 12, lineHeight: 18 }}>{s}</Text>;
function Line({ label, value, children }: { label: string; value: string; children?: React.ReactNode }) {
  const C = v2.colors;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 44, borderTopWidth: 1, borderTopColor: C.border }}>
      <View style={{ flex: 1 }}><Text style={{ color: C.text, fontSize: 14 }}>{label}</Text><Text style={{ color: C.text3, fontSize: 12 }}>{value}</Text></View>
      {children}
    </View>
  );
}
function Seg<K>({ items, value, onChange }: { items: [K, string][]; value: K; onChange: (v: K) => void }) {
  const C = v2.colors;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
      {items.map(([k, l]) => <PressableRow key={String(k)} onPress={() => { haptic.select(); if (k !== value) onChange(k); }} selected={k === value} minHeight={34} radius={v2.radius.sm} style={{ paddingHorizontal: 12, justifyContent: 'center', backgroundColor: k === value ? C.elevated2 : 'transparent', borderWidth: 1, borderColor: C.border }}><Text style={{ color: k === value ? C.text : C.text2, fontSize: 13 }}>{l}</Text></PressableRow>)}
    </ScrollView>
  );
}
