// AutoHost — 폰 자동화 시트(목록 → 상세 → 실행 / 편집). 참고 앱 mobile/src/automations 의 AutomationManager 흐름.
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, TextInput, View } from 'react-native';
import { CalendarClock, ChevronRight, Pause, Pencil, Play, Square, Trash2 } from 'lucide-react-native';
import { v2 } from '../../theme/v2Tokens';
import { IconButton, PressableRow, Sheet, Toggle } from '../../components/ui';
import Button from '../../components/ui/Button';
import { haptic } from '../../animations/haptics';
import * as i18n from '../../i18n/index.ts';
import { useWorkspaceShell } from '../../contexts/WorkspaceShellContext';
import { hostSupportsComputer } from '../../services/automationService';
import AgentLogo from '../AgentLogo';
import daemonService, { type DaemonAgent } from '../../services/daemonService';
import { CheckRow, Seg, inputStyle } from '../start/StartFields';
import { openTasksDashboard, openTaskTerminal } from '../tasks/tasksUi';
import { useAuto, autosOf, loadAutos, closeAuto, openAuto, call, type Auto, type AutoRun } from './autoApi';
import { PRESETS, DAYS, GRACE, TEMPLATES, RUN_FILTERS, filterRuns, runCounts, autoErr, autoState, cronHint, cronOf, draftOf, draftReady, isLive, runReason, runState, scheduleText, sortAutos, toDraft, whenText } from './autoModel';

const t = i18n.t as (s: string, v?: any) => string;
const when = (ms?: number | null) => whenText(ms, Date.now(), i18n.getLang());
const isSeat = (p?: string | null) => /(?:^|\/)\.codingpt\//.test(String(p || '') + '/');
const fail = (e: any) => Alert.alert(t('하지 못했어요'), t(autoErr(e)));

export function StateText({ s }: { s: { text: string; tone: string } }) {
  const C = v2.colors;
  const color = s.tone === 'ok' ? C.success : s.tone === 'err' ? C.error : s.tone === 'need' ? C.warn : C.textDim;
  return <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}><View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: color }} /><Text style={{ color: C.text2, fontSize: 12 }}>{t(s.text)}</Text></View>;
}
/** 카드 목록 — 홈 자동화 탭과 시트가 같이 쓴다. 위 [자동화 | 실행 기록] 은 참고 앱 AutomationControls 의 세그먼트. */
export function AutoList({ host, onRun }: { host: number; onRun?: (r: AutoRun) => void }) {
  const C = v2.colors; useAuto();
  const d = autosOf(host);
  const [seg, setSeg] = useState('list');
  useEffect(() => { void loadAutos(host); }, [host]);
  if (d.error) return <Text style={{ color: C.text2, fontSize: 13, padding: 16 }}>{t(autoErr({ code: d.error }))}</Text>;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ paddingHorizontal: 16 }}><Seg items={[['list', '자동화'], ['runs', '실행 기록']]} value={seg} onChange={setSeg} /></View>
      {seg === 'runs' ? <RunsList host={host} onRun={onRun} /> : <AutoCards host={host} />}
    </View>
  );
}
/** 실행 기록(참고 앱 AutomationRunList + 대시보드 요약 카드) — 모든 자동화의 최근 실행. */
function RunsList({ host, onRun }: { host: number; onRun?: (r: AutoRun) => void }) {
  const C = v2.colors;
  const [runs, setRuns] = useState<AutoRun[] | null>(null); const [st, setSt] = useState('all'); const [err, setErr] = useState('');
  const load = useCallback(() => { call('auto.runs', { limit: 100 }, host).then((r) => { setRuns(r.runs || []); setErr(''); }, (e) => setErr(t(autoErr(e)))); }, [host]);
  useEffect(() => { load(); const tm = setInterval(load, 15000); return () => clearInterval(tm); }, [load]);
  if (err && !runs) return <Text style={{ color: C.text2, fontSize: 13, paddingHorizontal: 16 }}>{err}</Text>;
  if (!runs) return <ActivityIndicator color={C.text3} style={{ margin: 16 }} />;
  const c = runCounts(runs, Date.now());
  const list = filterRuns(runs, { status: st });
  const Card = ({ l, v }: { l: string; v: number }) => <View style={{ flexBasis: '47%', flexGrow: 1, padding: 10, borderWidth: 1, borderColor: C.border, borderRadius: v2.radius.md }}><Text style={{ color: C.textDim, fontSize: 11.5 }}>{t(l)}</Text><Text style={{ color: C.text, fontSize: 17, fontWeight: '500', marginTop: 2, fontVariant: ['tabular-nums'] }}>{v}</Text></View>;
  return (
    <View style={{ gap: 10 }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, paddingHorizontal: 16 }}><Card l="성공 · 24시간" v={c.ok24} /><Card l="실패 · 24시간" v={c.fail24} /><Card l="성공 · 7일" v={c.ok7} /><Card l="실패 · 7일" v={c.fail7} /></View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingHorizontal: 16 }}>
        {(RUN_FILTERS as [string, string][]).map(([v, n]) => <PressableRow key={v} onPress={() => { haptic.select(); setSt(v); }} style={{ height: 32, paddingHorizontal: 12, justifyContent: 'center', borderRadius: 16, borderWidth: 1, borderColor: C.border, backgroundColor: st === v ? C.selected : 'transparent' }}><Text style={{ color: st === v ? C.text : C.text2, fontSize: 12.5, fontWeight: st === v ? '600' : '400' }}>{t(n)}</Text></PressableRow>)}
      </ScrollView>
      {!list.length ? <Text style={{ color: C.textDim, fontSize: 13, paddingHorizontal: 16, paddingVertical: 12 }}>{t(runs.length ? '조건에 맞는 실행이 없어요' : '아직 실행한 적이 없어요')}</Text> : null}
      {list.map((r: any) => (
        <PressableRow key={r.id} onPress={() => (onRun ? onRun(r) : openAuto(host, r.automationId))} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 52, paddingHorizontal: 16 }}>
          <View style={{ flex: 1, gap: 2 }}><Text numberOfLines={1} style={{ color: C.text, fontSize: 14, fontWeight: '500' }}>{r.name}</Text><Text numberOfLines={1} style={{ color: C.textDim, fontSize: 12 }}>{when(r.startedAt)} · {t(r.trigger === 'manual' ? '직접 실행' : '예약 실행')}</Text></View>
          <StateText s={runState(r)} /><ChevronRight size={15} color={C.textDim} />
        </PressableRow>
      ))}
    </View>
  );
}
function AutoCards({ host }: { host: number }) {
  const C = v2.colors;
  const d = autosOf(host);
  const toggle = async (a: Auto, on: boolean) => { haptic.select(); try { await call(on ? 'auto.resume' : 'auto.pause', { id: a.id }, host); } catch (e) { fail(e); } void loadAutos(host); };
  return (
    <View style={{ gap: 10, paddingHorizontal: 16 }}>
      <Button label={t('새 자동화')} onPress={() => openAuto(host, null, { edit: true })} />
      {d.paused ? <PressableRow onPress={async () => { try { await call('auto.pauseAll', { paused: false }, host); } catch (e) { fail(e); } void loadAutos(host); }} style={{ padding: 12 }}><Text style={{ color: C.warn, fontSize: 13 }}>{t('모든 자동화가 멈춰 있어요. 눌러서 다시 시작')}</Text></PressableRow> : null}
      {!d.at ? <ActivityIndicator color={C.text3} style={{ margin: 16 }} /> : null}
      {d.at && !d.items.length ? <View style={{ alignItems: 'center', gap: 6, paddingVertical: 20 }}><CalendarClock size={28} color={C.textDim} /><Text style={{ color: C.text, fontSize: 15, fontWeight: '600' }}>{t('에이전트에게 정해진 때에 일을 시켜요')}</Text><Text style={{ color: C.textDim, fontSize: 13, textAlign: 'center' }}>{t('이 PC 에서 돌 자동화를 만들어 보세요.')}</Text></View> : null}
      {sortAutos([...d.items]).map((a: Auto) => (
        <View key={a.id} style={{ borderWidth: 1, borderColor: C.border, borderRadius: v2.radius.md, padding: 12, gap: 4, opacity: a.enabled ? 1 : 0.6 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
            <PressableRow onPress={() => openAuto(host, a.id)} style={{ flex: 1, flexDirection: 'row', alignItems: 'center', minHeight: 36, gap: 8 }}>
              <AgentLogo brand={/^local:/.test(String(a.model || '')) ? 'local' : a.agent} size={16} /><Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: 15, fontWeight: '600' }}>{a.name}</Text><ChevronRight size={16} color={C.textDim} />
            </PressableRow>
            <Toggle value={a.enabled} onValueChange={(v: boolean) => { void toggle(a, v); }} accessibilityLabel={t('켜기')} />
          </View>
          <Text style={{ color: C.text2, fontSize: 12.5 }}>{scheduleText(a.schedule.cron, t)} · {a.workspaceName}</Text>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}><StateText s={autoState(a, d.paused)} /><Text style={{ color: C.textDim, fontSize: 12 }}>{a.enabled && a.nextRunAt ? t('다음 {t}', { t: when(a.nextRunAt) }) : ''}</Text></View>
          {a.lastRun ? <Text numberOfLines={1} style={{ color: a.lastRun.status === 'failed' ? C.error : C.textDim, fontSize: 12 }}>{t('지난: {s} · {t}', { s: t(runState(a.lastRun).text), t: when(a.lastRun.startedAt) })}</Text> : null}
        </View>
      ))}
    </View>
  );
}

export default function AutoHost() {
  const { ui } = useAuto(); const C = v2.colors; const S = useWorkspaceShell();
  const [run, setRun] = useState<AutoRun | null>(null);
  const [det, setDet] = useState<{ automation: Auto; runs: AutoRun[] } | null>(null);
  const [edit, setEdit] = useState<Auto | 'new' | null>(null);
  const [busy, setBusy] = useState(false);
  const { open, host, id } = ui;
  const alive = useRef(0);
  const shell = useRef(S); shell.current = S;
  const load = useCallback(async () => {
    if (!open || !id) return;
    const n = ++alive.current;
    try { const r = await call('auto.get', { id }, host); if (n === alive.current) setDet(r); } catch (e: any) { if (n === alive.current && e?.code === 'NOT_FOUND') closeAuto(); }
  }, [open, host, id]);
  useEffect(() => { if (open) { setRun(null); setDet(null); setEdit(ui.edit ? 'new' : null); void load(); } }, [open, host, id, ui.edit]);   // eslint-disable-line
  useEffect(() => { if (!open) return undefined; const tm = setInterval(() => { void load(); }, 10000); return () => clearInterval(tm); }, [open, load]);
  const act = async (m: string, p: any) => { if (busy) return; setBusy(true); haptic.select(); try { await call(m, p, host); } catch (e) { fail(e); } setBusy(false); void load(); void loadAutos(host); };
  const openRun = async (r: AutoRun) => { setRun(r); try { setRun((await call('auto.run', { runId: r.id }, host)).run); } catch (_) { /* 목록 값으로 보인다 */ } };
  const goTerm = (r: AutoRun) => {
    closeAuto();
    if (r.taskId) { openTasksDashboard({ taskId: r.taskId, host }); return; }
    const w = S.workspaces.find((x: any) => Number(x.hostDeviceId) === host && x.localPath === r.cwd);
    if (w && r.tid != null) setTimeout(() => { void openTaskTerminal(() => shell.current, String(w.id), r.tid, false); }, 350);
  };
  const a = det?.automation || autosOf(host).items.find((x) => x.id === id) || null;
  const back = () => { if (run) setRun(null); else if (edit && !ui.edit) setEdit(null); else closeAuto(); };
  const M = ({ l, v }: { l: string; v: string }) => <View style={{ flexDirection: 'row', gap: 12 }}><Text style={{ width: 92, color: C.textDim, fontSize: 12.5 }}>{t(l)}</Text><Text style={{ flex: 1, color: C.text, fontSize: 13 }}>{v}</Text></View>;
  const title = edit ? t(edit === 'new' ? '새 자동화' : '자동화 고치기') : run ? t('실행') : ui.list ? t('자동화') : a?.name || t('자동화');
  return (
    <Sheet visible={open} onClose={back} title={title} maxHeightPct={0.94}>
      {edit ? <Editor host={host} a={edit === 'new' ? null : edit} onDone={(x) => { void loadAutos(host); if (ui.edit) openAuto(host, x.id); else { setEdit(null); void load(); } }} />
        : run ? (
            <ScrollView contentContainerStyle={{ gap: 10, paddingBottom: 20 }}>
              <StateText s={runState(run)} />
              <Text style={{ color: C.textDim, fontSize: 12.5 }}>{when(run.startedAt)}{run.endedAt ? ` → ${when(run.endedAt)}` : ''} · {t(run.trigger === 'manual' ? '직접 실행' : '예약 실행')}</Text>
              {runReason(run) ? <Text style={{ color: C.text2, fontSize: 13 }}>{t(runReason(run))}</Text> : null}
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {run.tid != null || run.taskId ? <Button size="sm" label={t(run.taskId ? '작업 보기' : '터미널 열기')} onPress={() => goTerm(run)} /> : null}
                {isLive(run) ? <Button size="sm" label={t('멈추기')} busy={busy} onPress={() => { void act('auto.stop', { runId: run.id }).then(() => openRun(run)); }} /> : null}
              </View>
              {run.precheck && run.precheck.command ? <Out title={`${t('검사 명령')} · ${run.precheck.timedOut ? t('시간 초과') : 'exit ' + run.precheck.exitCode}`} text={`${run.precheck.command}\n\n${run.precheck.output || ''}`} /> : null}
              {run.output ? <Out title={t('끝났을 때의 화면')} text={run.output} /> : null}
            </ScrollView>
          ) : ui.list ? <ScrollView><AutoList host={host} onRun={(r) => { void openRun(r); }} /></ScrollView>
          : !a ? <ActivityIndicator color={C.text3} style={{ margin: 20 }} /> : (
            <ScrollView contentContainerStyle={{ gap: 12, paddingBottom: 20 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <StateText s={autoState(a, autosOf(host).paused)} /><View style={{ flex: 1 }} />
                <IconButton onPress={() => setEdit(a)} accessibilityLabel={t('고치기')} size={40}><Pencil size={17} color={C.text2} /></IconButton>
                <IconButton onPress={() => { void act(a.enabled ? 'auto.pause' : 'auto.resume', { id: a.id }); }} accessibilityLabel={t(a.enabled ? '끄기' : '켜기')} size={40}>{a.enabled ? <Pause size={17} color={C.text2} /> : <Play size={17} color={C.text2} />}</IconButton>
                <IconButton onPress={() => Alert.alert(t("'{name}' 을 지울까요?", { name: a.name }), t('실행 기록도 함께 지워져요. 실행이 만든 작업과 터미널은 그대로 남아요.'), [{ text: t('취소'), style: 'cancel' }, { text: t('삭제'), style: 'destructive', onPress: () => { call('auto.remove', { id: a.id, confirm: true }, host).then(() => { closeAuto(); void loadAutos(host); }, fail); } }])} accessibilityLabel={t('삭제')} size={40}><Trash2 size={17} color={C.error} /></IconButton>
              </View>
              {a.lastRun && a.lastRun.status === 'failed' && a.offReason !== 'failures' ? <PressableRow onPress={() => { void openRun(a.lastRun as AutoRun); }} style={{ padding: 12, borderWidth: 1, borderColor: C.border, borderRadius: v2.radius.md, gap: 2 }}><Text style={{ color: C.error, fontSize: 13, fontWeight: '500' }}>{t('지난 실행이 실패했어요.')}</Text>{runReason(a.lastRun) ? <Text numberOfLines={2} style={{ color: C.text2, fontSize: 12.5 }}>{t(runReason(a.lastRun))}</Text> : null}<Text style={{ color: C.textDim, fontSize: 12 }}>{t('실행 보기')}</Text></PressableRow> : null}
              {a.offReason === 'failures' ? <Text style={{ color: C.text2, fontSize: 13 }}>{t('5번 잇달아 실패해서 꺼졌어요. 원인을 고친 뒤 다시 켜 주세요.')}</Text> : null}
              <Button variant="primary" label={t('지금 실행')} busy={busy} disabled={a.live} onPress={() => { void act('auto.runNow', { id: a.id }); }} />
              <View style={{ gap: 8 }}>
                <M l="일정" v={`${scheduleText(a.schedule.cron, t)} (${a.schedule.tz})`} /><M l="다음 실행" v={a.enabled && a.nextRunAt ? when(a.nextRunAt) : t('꺼짐')} /><M l="에이전트" v={/^local:/.test(String(a.model || '')) ? `${t('로컬 모델')} · ${String(a.model).replace(/^local:/, '')}` : a.agent + (a.model ? ` · ${a.model}` : '')} /><M l="워크스페이스" v={a.workspaceName} />
                <M l="실행 위치" v={t(a.mode === 'new' ? '매번 새 작업 폴더' : '이 폴더에서') + (a.mode === 'new' && a.base ? ` · ${a.base}` : '')} />{a.mode === 'existing' ? <M l="세션" v={t(a.reuse ? '살아 있으면 이어서' : '매번 새로')} /> : null}
                <M l="놓친 실행" v={a.graceMin ? t('{n}분까지', { n: a.graceMin }) : t('바로 건너뜀')} /><M l="검사 명령" v={a.precheck ? a.precheck.command : t('없음')} /><M l="Computer Use" v={t(a.computer ? '허용' : '안 씀')} />
              </View>
              <Out title={t('프롬프트')} text={a.prompt} />
              <Text style={{ color: C.text3, fontSize: 12, fontWeight: '600' }}>{t('실행 기록')}</Text>
              {det && !det.runs.length ? <Text style={{ color: C.textDim, fontSize: 13 }}>{t('아직 실행한 적이 없어요')}</Text> : null}
              {(det?.runs || []).map((r) => (
                <PressableRow key={r.id} onPress={() => { void openRun(r); }} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 46 }}>
                  <View style={{ flex: 1, gap: 2 }}><Text style={{ color: C.text, fontSize: 13.5 }}>{when(r.startedAt)}</Text>{runReason(r) ? <Text numberOfLines={1} style={{ color: C.textDim, fontSize: 12 }}>{t(runReason(r))}</Text> : null}</View>
                  <StateText s={runState(r)} />
                  {isLive(r) ? <IconButton onPress={() => { void act('auto.stop', { runId: r.id }); }} accessibilityLabel={t('멈추기')} size={38}><Square size={15} color={C.text2} /></IconButton> : <ChevronRight size={15} color={C.textDim} />}
                </PressableRow>
              ))}
            </ScrollView>
          )}
    </Sheet>
  );
}
function Out({ title, text }: { title: string; text: string }) {
  const C = v2.colors; const [all, setAll] = useState(false);
  return <View style={{ gap: 6 }}><Text style={{ color: C.text3, fontSize: 12, fontWeight: '600' }}>{title}</Text><Text selectable numberOfLines={all ? undefined : 8} onPress={() => setAll(!all)} style={{ color: C.text2, fontSize: 12, lineHeight: 18, fontFamily: v2.font.mono, padding: 10, borderWidth: 1, borderColor: C.border, borderRadius: v2.radius.md }}>{text}</Text></View>;
}
/** 고르기 한 줄 — 누르면 목록(긴 목록도 되는 시트 안 펼침). */
function Pick({ label, value, items, onChange }: { label: string; value: any; items: [any, string][]; onChange: (v: any) => void }) {
  const C = v2.colors; const [o, setO] = useState(false);
  const cur = items.find(([v]) => String(v) === String(value));
  return (
    <View style={{ gap: 5 }}>
      <Text style={{ color: C.textDim, fontSize: 12 }}>{t(label)}</Text>
      <PressableRow onPress={() => setO(!o)} style={{ minHeight: 42, paddingHorizontal: 12, justifyContent: 'center', borderWidth: 1, borderColor: C.borderControl, borderRadius: v2.radius.md }}><Text numberOfLines={1} style={{ color: C.text, fontSize: 14 }}>{cur ? cur[1] : String(value || '')}</Text></PressableRow>
      {o ? <View style={{ borderWidth: 1, borderColor: C.border, borderRadius: v2.radius.md }}>{items.map(([v, n]) => <PressableRow key={String(v)} onPress={() => { onChange(v); setO(false); }} style={{ minHeight: 42, paddingHorizontal: 12, justifyContent: 'center', backgroundColor: String(v) === String(value) ? C.selected : 'transparent' }}><Text style={{ color: C.text, fontSize: 14 }}>{n}</Text></PressableRow>)}</View> : null}
    </View>
  );
}
function Field({ label, ...p }: { label: string } & React.ComponentProps<typeof TextInput>) {
  return <View style={{ gap: 5 }}><Text style={{ color: v2.colors.textDim, fontSize: 12 }}>{t(label)}</Text><TextInput placeholderTextColor={v2.colors.textDim} {...p} style={[inputStyle(), p.style]} /></View>;
}
function Editor({ host, a, onDone }: { host: number; a: Auto | null; onDone: (x: Auto) => void }) {
  const C = v2.colors; const S = useWorkspaceShell();
  const wss = S.workspaces.filter((w: any) => Number(w.hostDeviceId) === host && w.localPath && !isSeat(w.localPath)).map((w: any) => ({ id: String(w.id), localPath: w.localPath as string, name: S.wsDisplayName(w) }));
  const [d, setD] = useState<any>(() => {
    const x = draftOf(a, null, wss.find((w) => w.id === String(S.activeWsId)) || wss[0], autosOf(host).tz);
    // 로컬 모델 자동화는 claude + local:… 로 저장돼 있다 — 편집 화면에서는 '로컬 모델' 로 보인다(저장 시 데몬이 되돌린다).
    return x.agent === 'claude' && /^local:/.test(String(x.model || '')) ? { ...x, agent: 'local' } : x;
  });
  // 그 PC 의 에이전트·모델 목록(Claude·Codex·Gemini·로컬 모델)
  const [agList, setAgList] = useState<DaemonAgent[] | null>(null);
  useEffect(() => { let on = true; daemonService.listAgents(host, false).then((r) => { if (on) setAgList(r.agents.filter((x) => x.installed && ['claude', 'codex', 'gemini', 'local'].includes(x.id))); }).catch(() => {}); return () => { on = false; }; }, [host]);
  const agName = (v: string) => (v === 'local' ? t('로컬 모델') : v === 'codex' ? 'Codex' : v === 'gemini' ? 'Gemini' : 'Claude');
  const agItems: [string, string][] = (agList && agList.length ? agList.map((x) => x.id) : ['claude', 'codex', 'gemini']).map((v) => [v, agName(v)]);
  if (!agItems.some(([v]) => v === d.agent)) agItems.unshift([d.agent, agName(d.agent)]);
  const agModels = ((agList || []).find((x) => x.id === d.agent)?.models) || [];
  const modelItems: [string, string][] = [...(d.agent === 'local' ? [] : [['', t('기본 모델')] as [string, string]]),
    ...(d.model && !agModels.some((m) => m.id === d.model) ? [[d.model, String(d.model).replace(/^local:/, '')] as [string, string]] : []),
    ...agModels.map((m) => [m.id, m.label] as [string, string])];
  const [more, setMore] = useState(false); const [busy, setBusy] = useState(false); const [err, setErr] = useState(''); const [next, setNext] = useState('');
  const op = useRef('app-' + Math.random().toString(36).slice(2)).current;
  const up = (p: any) => setD((x: any) => ({ ...x, ...p }));
  const cron = cronOf(d);
  useEffect(() => {
    if (!cronHint(cron)) { setNext(t('다섯 칸(분 시 일 월 요일)으로 적어 주세요')); return undefined; }
    let on = true;
    const tm = setTimeout(() => { call('auto.validate', { cron, tz: d.tz }, host).then((r) => { if (on) setNext(t('다음: {list}', { list: r.next.map(when).join(' · ') })); }, (e) => { if (on) setNext(t(autoErr(e))); }); }, 400);
    return () => { on = false; clearTimeout(tm); };
  }, [cron, d.tz, host]);
  const save = async () => {
    setBusy(true); setErr('');
    try { const r = a ? await call('auto.update', { id: a.id, patch: toDraft(d) }, host) : await call('auto.create', { opId: op, draft: toDraft(d) }, host); haptic.light(); onDone(r.automation); } catch (e) { setErr(t(autoErr(e))); }
    setBusy(false);
  };
  return (
    <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 24 }}>
      {!a ? <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>{TEMPLATES.map((x: any) => <Button key={x.id} size="sm" label={t(x.label)} onPress={() => up({ name: t(x.label), prompt: t(x.prompt), preset: x.preset, time: x.time, graceMin: x.graceMin, ...(x.day != null ? { day: x.day } : {}) })} />)}</ScrollView> : null}
      <Field label="이름" value={d.name} onChangeText={(name) => up({ name })} maxLength={200} />
      <Field label="시킬 일" value={d.prompt} onChangeText={(prompt) => up({ prompt })} multiline style={{ minHeight: 120, maxHeight: 260, textAlignVertical: 'top' }} />
      <Pick label="워크스페이스" value={d.repo} items={[...(d.repo && !wss.some((w) => w.localPath === d.repo) ? [[d.repo, d.workspaceName] as [string, string]] : []), ...wss.map((w) => [w.localPath, w.name] as [string, string])]} onChange={(v) => { const w = wss.find((x) => x.localPath === v); up({ repo: v, ...(w ? { workspaceId: w.id, workspaceName: w.name } : {}) }); }} />
      <Seg items={agItems} value={d.agent} onChange={(agent) => { const ms = ((agList || []).find((x) => x.id === agent)?.models) || []; up({ agent, model: agent === 'local' && ms[0] ? ms[0].id : '' }); }} />
      {agModels.length ? <Pick label="모델" value={d.model || (d.agent === 'local' && agModels[0] ? agModels[0].id : '')} items={modelItems} onChange={(model) => up({ model })} /> : null}
      <Pick label="일정" value={d.preset} items={PRESETS.map(([v, n]: any) => [v, t(n)])} onChange={(preset) => up({ preset })} />
      {d.preset === 'weekly' ? <Pick label="요일" value={d.day} items={DAYS.map((x: string, i: number) => [i, t(x + '요일')])} onChange={(day) => up({ day })} /> : null}
      {d.preset === 'custom' ? <Field label="cron (분 시 일 월 요일)" value={d.custom} onChangeText={(custom) => up({ custom })} autoCapitalize="none" autoCorrect={false} style={{ fontFamily: v2.font.mono }} />
        : d.preset === 'hourly' ? <Field label="몇 분에" value={String(Number(d.time.slice(3)))} keyboardType="number-pad" onChangeText={(x) => up({ time: '00:' + String(Math.max(0, Math.min(59, Number(x.replace(/\D/g, '')) || 0))).padStart(2, '0') })} />
          : <TimeField value={d.time} onChange={(time) => up({ time })} />}
      <Text style={{ color: C.textDim, fontSize: 12 }}>{next}</Text>
      <Pick label="실행 위치" value={d.mode} items={[['new', t('매번 새 작업 폴더')], ['existing', t('이 폴더에서')]]} onChange={(mode) => up({ mode })} />
      <PressableRow onPress={() => setMore(!more)} style={{ minHeight: 40, justifyContent: 'center' }}><Text style={{ color: C.text2, fontSize: 13 }}>{t(more ? '더 적은 설정 접기' : '더 많은 설정')}</Text></PressableRow>
      {more ? <>
        {!agModels.length ? <Field label="모델(비우면 기본값)" value={d.model} onChangeText={(model) => up({ model })} autoCapitalize="none" /> : null}
        {d.mode === 'new' ? <><Field label="시작 브랜치(비우면 현재 브랜치)" value={d.base} onChangeText={(base) => up({ base })} autoCapitalize="none" /><Pick label="셋업 스크립트" value={d.setup} items={[['auto', t('허락한 것만 실행')], ['skip', t('실행 안 함')]]} onChange={(setup) => up({ setup })} /></>
          : <CheckRow label={t('세션이 살아 있으면 이어서')} on={d.reuse} onPress={() => up({ reuse: !d.reuse })} />}
        <Pick label="놓친 실행을 따라잡는 시간" value={d.graceMin} items={GRACE.map(([v, n]: any) => [v, t(n)])} onChange={(graceMin) => up({ graceMin })} />
        <Field label="먼저 돌릴 검사 명령(실패하면 건너뜀)" value={d.precheck} onChangeText={(precheck) => up({ precheck })} multiline autoCapitalize="none" autoCorrect={false} style={{ fontFamily: v2.font.mono }} />
        {hostSupportsComputer(host) !== false ? <CheckRow label={t('이 자동화에서 Computer Use 허용')} on={d.computer} onPress={() => up({ computer: !d.computer })} /> : null}
      </> : null}
      {err ? <Text style={{ color: C.error, fontSize: 12.5 }}>{err}</Text> : null}
      <Button variant="primary" label={t(a ? '저장' : '만들기')} busy={busy} disabled={busy || !draftReady(d)} onPress={() => { void save(); }} />
    </ScrollView>
  );
}
/** 시:분 — 다 적은 값만 올린다(도중의 "9:" 를 9시로 읽지 않게). */
function TimeField({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const [x, setX] = useState(value);
  useEffect(() => { setX(value); }, [value]);
  return <Field label="시각 (예 09:00)" value={x} keyboardType="numbers-and-punctuation" onChangeText={(v) => { setX(v); const m = /^(\d{1,2}):(\d{2})$/.exec(v); if (m && Number(m[1]) < 24 && Number(m[2]) < 60) onChange(`${m[1].padStart(2, '0')}:${m[2]}`); }} onEndEditing={() => setX(value)} />;
}
