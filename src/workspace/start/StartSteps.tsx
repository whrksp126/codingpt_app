// StartSteps — 작업 상세의 시작 단계(가져오기 → 폴더 → 셋업 → 에이전트)와 셋업 로그·재시도. PC start-steps.js 와 같은 규칙.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { Check, X } from '../../components/icons';
import { v2 } from '../../theme/v2Tokens';
import * as i18n from '../../i18n/index.ts';
import type { Run } from '../../services/taskService';
import { Btn } from '../tasks/TaskCard';
import { fmtMs, setupStuck, showSteps, stepRows } from './startModel';
import { runLog, runSetup, type RunLog } from './startApi';
import { startErrorText } from './startText';

const t = i18n.t;
export default function StartSteps({ host, taskId, run, onChanged }: { host: number; taskId: string; run: Run; onChanged: () => void }) {
  const C = v2.colors;
  const show = showSteps(run);
  const live = show && (run.state === 'creating' || run.state === 'launching');
  const [now, setNow] = useState(Date.now());
  const [log, setLog] = useState<RunLog | null>(null);
  const [err, setErr] = useState('');
  const hasSetup = !!run.setup && run.setup.state !== 'skipped';
  useEffect(() => {
    if (!live) return;
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, [live]);
  const setupState = run.setup?.state;
  useEffect(() => {
    if (!show || !hasSetup) return;
    let alive = true;
    const load = () => { runLog(host, taskId, run.id).then((r) => { if (alive) setLog(r); }).catch(() => {}); };
    load();
    const id = setupState === 'running' ? setInterval(load, 2000) : null;
    return () => { alive = false; if (id) clearInterval(id); };
  }, [show, hasSetup, setupState, host, taskId, run.id]);
  if (!show) return null;
  const act = async (a: 'retry' | 'trust' | 'skip' | 'stop') => { setErr(''); try { await runSetup(host, taskId, run.id, a, log?.script?.hash); } catch (e: any) { setErr(startErrorText(e?.code)); } onChanged(); };
  const stuck = setupStuck(run);
  const text = log?.script ? log.script.text : log?.text || '';
  return (
    <View style={{ gap: 8, padding: 12, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.border }}>
      {stepRows(run, now).map((r: any) => (
        <View key={r.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ width: 16, alignItems: 'center' }}>
            {r.state === 'running' ? <ActivityIndicator size="small" color={C.text2} style={{ transform: [{ scale: 0.7 }] }} /> : r.state === 'done' ? <Check size={13} color={C.text2} /> : r.state === 'failed' ? <X size={13} color={C.error} /> : <Text style={{ color: C.textDim }}>–</Text>}
          </View>
          <Text style={{ flex: 1, color: r.state === 'failed' ? C.error : r.state === 'running' ? C.text : r.state === 'done' ? C.text2 : C.textDim, fontSize: 12.5 }}>{t(r.label)}</Text>
          <Text style={{ color: C.textDim, fontSize: 11.5 }}>{fmtMs(r.ms)}</Text>
        </View>
      ))}
      {text ? (
        <ScrollView nestedScrollEnabled style={{ maxHeight: 200, borderRadius: v2.radius.sm, borderWidth: 1, borderColor: C.border, backgroundColor: C.elevated }} contentContainerStyle={{ padding: 10 }}>
          <Text selectable style={{ color: C.text2, fontFamily: v2.font.mono, fontSize: 11.5 }}>{log?.script ? text : text.slice(-6000)}</Text>
        </ScrollView>
      ) : null}
      {stuck || setupState === 'running' ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {stuck === 'blocked' ? <Btn kind="primary" label={t('이 내용으로 실행')} disabled={!log?.script} onPress={() => { void act('trust'); }} /> : null}
          {stuck === 'failed' ? <Btn kind="primary" label={t('다시 실행')} onPress={() => { void act('retry'); }} /> : null}
          {stuck ? <Btn label={t('건너뛰고 시작')} onPress={() => { void act('skip'); }} /> : null}
          {setupState === 'running' ? <Btn label={t('셋업 멈추기')} onPress={() => { void act('stop'); }} /> : null}
        </View>
      ) : null}
      {err ? <Text style={{ color: C.error, fontSize: 12 }}>{err}</Text> : null}
    </View>
  );
}
