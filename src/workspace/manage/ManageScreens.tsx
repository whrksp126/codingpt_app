// ManageScreens — 설정의 AI 계정 · 사용 통계 · 정리·디스크 · 터미널 자원(묶음 F). 정본은 그 PC 의 데몬(manage.v1), 판정은 manageModel.ts(PC 와 한 벌).
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Text, View } from 'react-native';
import { v2 } from '../../theme/v2Tokens';
import { PressableRow } from '../../components/ui';
import KeyTextInput from '../../components/keyboard/KeyTextInput';
import Button from '../../components/ui/Button';
import AgentLogo, { AGENT_LOGO_BRANDS } from '../AgentLogo';
import { haptic } from '../../animations/haptics';
import { taskRpc, hostHasCap } from '../../services/taskService';
import { startErrorText } from '../start/startText';
import { inputStyle } from '../start/StartFields';
import SkillsScreen from './SkillsScreen';
import LocalLlmScreen from './LocalLlmScreen';
import SshScreen from '../ssh/SshScreen';
import PluginsScreen from '../plugins/PluginsScreen';
import { useWorkspaceShell } from '../../contexts/WorkspaceShellContext';
import { openTaskTerminal } from '../tasks/tasksUi';
import * as i18n from '../../i18n/index.ts';
import {
  AGENT_NAMES, BLOCK_TEXT, CLEAN_FAIL, STORE_TEXT, WARN_TEXT, baseOf, cleanRows, dayBars, defaultPick, fmtCost, fmtKb, fmtPct, fmtTokens, heatCells, removePlan, warnCount,
} from './manageModel';

const t = i18n.t as (s: string, v?: any) => string;
const FAIL: Record<string, string> = { ACCOUNT_NOT_FOUND: '계정을 찾을 수 없어요', CLEAN_BUSY: '이미 정리하는 중이에요', USAGE_SCAN_FAILED: '사용 기록을 읽지 못했어요', CONFIRM_REQUIRED: '확인이 필요해요' };
const errOf = (e: any) => (FAIL[e?.code] ? t(FAIL[e.code]) : startErrorText(e?.code));
const fail = (e: any) => Alert.alert(t('하지 못했어요'), errOf(e));
const call = <T = any,>(host: number, m: string, p: Record<string, unknown> = {}) => taskRpc<T>(m, p, host);
export type ManageKind = 'accounts' | 'localai' | 'usage' | 'cleanup' | 'resources' | 'plugins' | 'skills' | 'ssh';

let lastHost = 0;
/** PC 고르기 + 쓸 수 없는 이유. */
export default function ManageScreen({ kind, onClose }: { kind: ManageKind; onClose: () => void }) {
  const C = v2.colors; const S = useWorkspaceShell();
  const pcs = ((S as any).devices || []).filter((d: any) => d && d.role !== 'controller' && d.runnerKind !== 'cloud');
  const [host, setHost] = useState<number>(() => { const ok = pcs.find((d: any) => Number(d.id) === lastHost) || pcs.find((d: any) => d.online !== false) || pcs[0]; return ok ? Number(ok.id) : 0; });
  useEffect(() => { if (!host && pcs.length) setHost(Number((pcs.find((d: any) => d.online !== false) || pcs[0]).id)); }, [host, pcs]);
  useEffect(() => { if (host) lastHost = host; }, [host]);
  const d = pcs.find((x: any) => Number(x.id) === host);
  const why = !d ? t('연결된 PC 가 없어요') : d.online === false ? t('이 PC 가 꺼져 있어요') : hostHasCap(host, kind === 'plugins' ? 'plugin.v1' : kind === 'skills' ? 'notes.v1' : kind === 'ssh' ? 'ssh.v1' : kind === 'localai' ? 'llm.v1' : 'manage.v1') === false ? t('그 PC 의 CodingPT 앱을 업데이트하면 쓸 수 있어요') : null;
  const wss = S.workspaces.filter((w: any) => Number(w.hostDeviceId) === host && w.localPath != null);
  const shell = useRef(S); shell.current = S;
  const goTerm = (wsId: string, tid: number) => { onClose(); setTimeout(() => { void openTaskTerminal(() => shell.current, wsId, tid, false); }, 350); };
  const P = { host, wss, goTerm, activeWs: String((S as any).activeWsId || '') };
  return (
    <View style={{ gap: 16 }}>
      {pcs.length > 1 ? <Seg items={pcs.map((x: any) => [Number(x.id), x.name || 'PC'])} value={host} onChange={setHost} /> : null}
      {why ? <Text style={{ color: C.text3, fontSize: 14, paddingVertical: 24, textAlign: 'center' }}>{why}</Text>
        : kind === 'plugins' ? <PluginsScreen key={host} host={host} /> : kind === 'ssh' ? <SshScreen key={host} host={host} cwd={String(wss.find((w: any) => String(w.id) === P.activeWs)?.localPath || '')} /> : kind === 'skills' ? <SkillsScreen key={host} host={host} cwd={String(wss.find((w: any) => String(w.id) === P.activeWs)?.localPath || '')} /> : kind === 'accounts' ? <Accounts key={host} {...P} /> : kind === 'localai' ? <LocalLlmScreen key={host} {...P} /> : kind === 'usage' ? <Usage key={host} {...P} /> : kind === 'cleanup' ? <Cleanup key={host} {...P} /> : <Resources key={host} {...P} />}
    </View>
  );
}
type P = { host: number; wss: any[]; goTerm: (wsId: string, tid: number) => void; activeWs: string };

function Seg({ items, value, onChange }: { items: [any, string][]; value: any; onChange: (v: any) => void }) {
  const C = v2.colors;
  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6 }}>
      {items.map(([k, l]) => <PressableRow key={String(k)} onPress={() => { haptic.select(); onChange(k); }} selected={k === value} minHeight={34} radius={v2.radius.sm} style={{ paddingHorizontal: 12, justifyContent: 'center', backgroundColor: k === value ? C.elevated2 : 'transparent', borderWidth: 1, borderColor: C.border }}><Text style={{ color: k === value ? C.text : C.text2, fontSize: 13 }}>{l}</Text></PressableRow>)}
    </ScrollView>
  );
}
const H = ({ s }: { s: string }) => <Text style={{ color: v2.colors.text2, fontSize: 13, fontWeight: '600', marginTop: 12 }}>{s}</Text>;
const Note = ({ s }: { s: string }) => <Text style={{ color: v2.colors.text3, fontSize: 12, lineHeight: 18 }}>{s}</Text>;
const Wait = ({ s }: { s?: string }) => <View style={{ alignItems: 'center', gap: 10, paddingVertical: 28 }}><ActivityIndicator color={v2.colors.text3} />{s ? <Note s={s} /> : null}</View>;
const Err = ({ e, again }: { e: any; again: () => void }) => <View style={{ alignItems: 'center', gap: 12, paddingVertical: 24 }}><Note s={errOf(e)} /><Button size="sm" label={t('다시 시도')} onPress={again} /></View>;
const Stat = ({ l, v, s }: { l: string; v: string; s?: string }) => <View style={{ flexGrow: 1, flexBasis: '45%', gap: 2, padding: 12, borderRadius: v2.radius.md, borderWidth: 1, borderColor: v2.colors.border }}><Text style={{ color: v2.colors.text3, fontSize: 11 }}>{l}</Text><Text style={{ color: v2.colors.text, fontSize: 18, fontWeight: '600' }}>{v}</Text>{s ? <Text style={{ color: v2.colors.text3, fontSize: 11 }}>{s}</Text> : null}</View>;
const Stats = ({ children }: { children: React.ReactNode }) => <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>{children}</View>;
const Logo = ({ a, size = 15 }: { a: string; size?: number }) => (AGENT_LOGO_BRANDS.has(a) ? <AgentLogo brand={a} size={size} /> : <Text style={{ color: v2.colors.text2, fontSize: size - 3, fontWeight: '600' }}>{(AGENT_NAMES as any)[a]?.[0] || '?'}</Text>);

// ── AI 계정 ──
function Accounts({ host, wss, goTerm, activeWs }: P) {
  const C = v2.colors;
  const [r, setR] = useState<any>(null); const [err, setErr] = useState<any>(null); const [busy, setBusy] = useState(false);
  const [add, setAdd] = useState<string | null>(null); const [name, setName] = useState(''); const [ren, setRen] = useState<string | null>(null);
  const load = useCallback(async (refresh = false) => { setErr(null); try { setR(await call(host, 'task.acct.list', { refresh })); } catch (e) { setErr(e); } }, [host]);
  useEffect(() => { void load(); }, [load]);
  if (err) return <Err e={err} again={() => { void load(); }} />;
  if (!r) return <Wait />;
  const act = async (m: string, p: any) => { if (busy) return null; setBusy(true); haptic.select(); let x: any = null; try { x = await call(host, m, p); } catch (e) { fail(e); } setBusy(false); await load(); return x; };
  const login = async (agent: string, id: string) => {
    const ws = wss.find((w) => String(w.id) === activeWs) || wss[0];
    if (!ws) { Alert.alert(t('먼저 그 PC 에 워크스페이스를 하나 여세요')); return; }
    try { const x = await call(host, 'task.acct.login', { agent, id, cwd: ws.localPath || '', device: true }); if (x?.tid != null) goTerm(String(ws.id), x.tid); } catch (e) { fail(e); }
  };
  return (
    <View style={{ gap: 10 }}>
      {r.agents.map((g: any) => (
        <View key={g.agent} style={{ gap: 4 }}>
          <H s={g.name} />
          {!g.installed ? <Note s={t('이 PC 에 설치돼 있지 않아요')} /> : g.accounts.map((a: any) => {
            const st = a.login === 'in' ? [a.who, a.plan].filter(Boolean).join(' · ') || t('로그인됨') : a.login === 'out' ? t('로그인이 필요해요') : t('로그인 상태를 알 수 없어요');
            const label = a.builtin ? t('기본 계정') : a.label;
            const menu = () => Alert.alert(label, undefined, [
              { text: t('이름 바꾸기'), onPress: () => { setRen(a.id); setName(a.label); } },
              { text: t('지우기'), style: 'destructive', onPress: () => Alert.alert(t('이 계정을 이 PC 에서 지울까요?'), t('{agent} 에서 로그아웃하고 계정 폴더를 지워요. 대화 기록은 남아요. 이 계정만의 설정 파일과 MCP 서버는 함께 지워져요.', { agent: g.name }), [{ text: t('취소'), style: 'cancel' }, { text: t('지우기'), style: 'destructive', onPress: () => { void act('task.acct.remove', { agent: g.agent, id: a.id, confirm: true }); } }]) },
              { text: t('취소'), style: 'cancel' },
            ]);
            return (
              <View key={a.id} style={{ borderTopWidth: 1, borderTopColor: C.border }}>
                <PressableRow disabled={busy || !g.switchable} onPress={() => { if (!a.selected) void act('task.acct.select', { agent: g.agent, id: a.id }); }} onLongPress={a.builtin ? undefined : menu} minHeight={56} style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }} accessibilityRole="radio" selected={a.selected}>
                  <View style={{ width: 18, height: 18, borderRadius: 9, borderWidth: a.selected ? 5 : 1.5, borderColor: a.selected ? C.text : C.text3 }} />
                  <View style={{ flex: 1 }}><Text style={{ color: C.text, fontSize: 15 }}>{label}</Text><Text numberOfLines={1} style={{ color: C.text3, fontSize: 12 }}>{st}</Text></View>
                  {a.login !== 'in' ? <Button size="sm" label={t('로그인')} onPress={() => { void login(g.agent, a.id); }} /> : null}
                  {!a.builtin ? <Button size="sm" variant="ghost" label="⋯" accessibilityLabel={t('더 보기')} onPress={menu} /> : null}
                </PressableRow>
                {ren === a.id ? <View style={{ flexDirection: 'row', gap: 8, paddingBottom: 10 }}><KeyTextInput value={name} onChangeText={setName} style={[inputStyle(), { flex: 1 }]} /><Button size="sm" variant="primary" label={t('저장')} disabled={!name.trim()} onPress={() => { setRen(null); void act('task.acct.rename', { agent: g.agent, id: a.id, label: name.trim() }); }} /></View> : null}
              </View>
            );
          })}
          {g.installed && g.switchable ? (add === g.agent ? (
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <KeyTextInput value={name} onChangeText={setName} placeholder={t('구분할 이름(회사, 개인 …)')} placeholderTextColor={C.textDim} style={[inputStyle(), { flex: 1 }]} autoFocus />
              <Button size="sm" variant="primary" label={t('더하고 로그인')} disabled={!name.trim() || busy} onPress={() => { const label = name.trim(); setAdd(null); void act('task.acct.add', { agent: g.agent, label }).then((x) => { if (x?.id) void login(g.agent, x.id); }); }} />
            </View>
          ) : <Button size="sm" label={t('계정 더하기')} style={{ alignSelf: 'flex-start' }} onPress={() => { setAdd(g.agent); setName(''); }} />) : null}
          {g.ownEnv ? <Note s={t('이 PC 에 계정 폴더가 환경 변수로 정해져 있어 그 값이 먼저예요.')} /> : null}
        </View>
      ))}
      <Note s={t('로그인은 그 PC 의 터미널에서 에이전트가 직접 해요. CodingPT 는 토큰을 읽거나 옮기지 않아요. 대화 기록·설정·스킬은 모든 계정이 같이 쓰고, 이미 돌고 있는 에이전트는 시작할 때의 계정을 그대로 써요.')} />
      <Button size="sm" variant="ghost" label={t('상태 새로고침')} style={{ alignSelf: 'flex-start' }} onPress={() => { void load(true); }} />
    </View>
  );
}

// ── 사용 통계 ──
function Usage({ host }: P) {
  const C = v2.colors;
  const [days, setDays] = useState(30); const [r, setR] = useState<any>(null); const [err, setErr] = useState<any>(null); const gen = useRef(0);
  const load = useCallback(async (d: number, refresh = false) => {
    const my = ++gen.current; setErr(null);
    for (let i = 0; i < 60; i += 1) {
      let x: any; try { x = await call(host, 'task.usage.stats', { days: d, refresh: refresh && i === 0 }); } catch (e) { if (my === gen.current) setErr(e); return; }
      if (my !== gen.current) return;
      if (x.totals) { setR(x); return; }
      await new Promise<void>((ok) => { setTimeout(() => ok(), 2500); });
      if (my !== gen.current) return;
    }
    setErr({ code: 'USAGE_SCAN_FAILED' });
  }, [host]);
  useEffect(() => { void load(days); const g = gen; return () => { g.current += 1; }; }, [load, days]);
  const bars = useMemo(() => (r ? dayBars(r.daily, days, Date.now()) : []), [r, days]);
  const heat = useMemo(() => (r ? heatCells(r.daily, 14, Date.now()) : []), [r]);
  const weeks: any[][] = []; heat.forEach((c: any, i: number) => { if (i % 7 === 0) weeks.push([]); weeks[weeks.length - 1].push(c); });
  const max = bars.reduce((m: number, d: any) => Math.max(m, d.total), 1);
  const T = r?.totals;
  const Row = ({ a, l, v, s }: { a?: string; l: string; v: string; s?: string }) => <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, borderTopWidth: 1, borderTopColor: C.border }}>{a ? <Logo a={a} /> : null}<Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: 13 }}>{l}</Text>{s ? <Text style={{ color: C.text3, fontSize: 12 }}>{s}</Text> : null}<Text style={{ width: 64, textAlign: 'right', color: C.text2, fontSize: 13 }}>{v}</Text></View>;
  return (
    <View style={{ gap: 12 }}>
      <Seg items={[[7, t('7일')], [30, t('30일')], [90, t('90일')], [0, t('전체')]]} value={days} onChange={setDays} />
      {err ? <Err e={err} again={() => { void load(days, true); }} /> : !T ? <Wait s={t('이 PC 의 대화 기록에서 토큰 수를 세는 중…')} /> : !T.total ? <Note s={t('이 기간에 쓴 기록이 없어요')} /> : <>
        <Stats>
          <Stat l={t('전체 토큰')} v={fmtTokens(T.total)} s={t('응답 {n}번', { n: T.turns.toLocaleString() })} />
          <Stat l={t('API 로 썼다면')} v={fmtCost(T.cost)} s={T.unpriced ? t('단가를 모르는 {n} 제외', { n: fmtTokens(T.unpriced) }) : t('추정치 · 구독 요금과 달라요')} />
          <Stat l={t('쓴 날')} v={t('{n}일', { n: r.activeDays })} s={r.streak > 1 ? t('{n}일째 이어서', { n: r.streak }) : undefined} />
          <Stat l={t('캐시 재사용')} v={fmtPct(r.cacheRate)} s={t('대화 {n}개', { n: r.sessionCount.toLocaleString() })} />
        </Stats>
        <H s={t('하루 사용량')} />
        <View style={{ flexDirection: 'row', alignItems: 'flex-end', height: 100, gap: 1, borderBottomWidth: 1, borderBottomColor: C.border }}>
          {bars.map((d: any) => <View key={d.day} style={{ flex: 1, height: '100%', justifyContent: 'flex-end' }}>{r.agents.map((a: any) => { const v = d.by?.[a.agent] || 0; return v ? <View key={a.agent} style={{ height: `${Math.max(1, (v / max) * 100)}%`, backgroundColor: a.agent === 'claude' ? C.text2 : C.textDim }} /> : null; })}</View>)}
        </View>
        <View style={{ flexDirection: 'row', gap: 14 }}>{r.agents.map((a: any) => <View key={a.agent} style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><View style={{ width: 8, height: 8, borderRadius: 2, backgroundColor: a.agent === 'claude' ? C.text2 : C.textDim }} /><Text style={{ color: C.text3, fontSize: 11 }}>{(AGENT_NAMES as any)[a.agent] || a.agent} {fmtTokens(a.total)}</Text></View>)}</View>
        <H s={t('날마다')} />
        <View style={{ flexDirection: 'row', gap: 3 }}>{weeks.map((w, i) => <View key={i} style={{ gap: 3 }}>{w.map((c: any) => <View key={c.day} style={{ width: 13, height: 13, borderRadius: 3, backgroundColor: c.lv ? C.text : C.hover, opacity: c.lv ? [0, 0.2, 0.4, 0.62, 0.88][c.lv] : 1 }} />)}</View>)}</View>
        <H s={t('토큰 구성')} />
        <View>{[['새 입력', T.input], ['출력', T.output], ['캐시 읽기', T.cacheRead], ['캐시 쓰기', T.cacheWrite]].map(([l, v]) => <Row key={l as string} l={t(l as string)} v={fmtTokens(v)} s={fmtPct((v as number) / T.total)} />)}</View>
        <H s={t('모델')} /><View>{r.models.map((x: any) => <Row key={x.agent + x.model} a={x.agent} l={x.model || t('알 수 없음')} v={fmtTokens(x.total)} s={x.cost ? fmtCost(x.cost) : undefined} />)}</View>
        <H s={t('폴더')} /><View>{r.projects.map((x: any) => <Row key={x.path} l={x.path ? baseOf(x.path) : t('알 수 없음')} v={fmtTokens(x.total)} s={x.cost ? fmtCost(x.cost) : undefined} />)}</View>
        <H s={t('최근 대화')} /><View>{r.sessions.slice(0, 10).map((x: any) => <Row key={x.agent + x.id} a={x.agent} l={baseOf(x.path) || x.id.slice(0, 8)} v={fmtTokens(x.total)} s={new Date(x.at).toLocaleDateString()} />)}</View>
        <Note s={t('이 PC 에 있는 Claude · Codex 대화 기록의 숫자만 세요. 대화 내용은 보내지 않아요.')} />
        <Button size="sm" variant="ghost" label={r.state === 'scanning' ? t('새로 세는 중…') : t('새로고침')} style={{ alignSelf: 'flex-start' }} onPress={() => { void load(days, true); }} />
      </>}
    </View>
  );
}

// ── 정리·디스크 ──
function Cleanup({ host, wss }: P) {
  const C = v2.colors; const S = useWorkspaceShell();
  const [r, setR] = useState<any>(null); const [err, setErr] = useState<any>(null); const [pick, setPick] = useState<string[] | null>(null);
  const [filter, setFilter] = useState('all'); const [sort, setSort] = useState('size'); const [step, setStep] = useState<'list' | 'confirm' | 'job'>('list'); const [risk, setRisk] = useState(false); const [job, setJob] = useState<any>(null);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const repos = useMemo(() => wss.map((w) => w.localPath).filter(Boolean), [wss]); const reposRef = useRef(repos); reposRef.current = repos;
  const load = useCallback(async (refresh = false) => { try { const x = await call(host, 'task.clean.scan', { repos: reposRef.current, refresh }); if (!alive.current) return; setErr(null); setR(x); setPick((p) => p || defaultPick(x.rows)); } catch (e) { if (alive.current) setErr(e); } }, [host]);
  useEffect(() => { void load(); }, [load]);
  const sizing = !!r && (r.sizing > 0 || r.stores.some((s: any) => s.kb == null));
  useEffect(() => { if (!sizing || step !== 'list') return undefined; const x = setTimeout(() => { void load(); }, 3000); return () => clearTimeout(x); }, [r, sizing, step, load]);
  if (err && !r) return <Err e={err} again={() => { void load(); }} />;
  if (!r) return <Wait s={t('작업 폴더를 살펴보는 중…')} />;
  const keys = pick || []; const plan = removePlan(r.rows, keys);
  const tag = (x: any) => [...x.blockers.map((b: string) => t((BLOCK_TEXT as any)[b] || b)), ...x.warns.map((w: string) => t((WARN_TEXT as any)[w] || w, { n: warnCount(x, w) })), ...(x.tier === 'ready' ? [t('깨끗함 · {n}일 안 씀', { n: x.idleDays })] : [])];
  const run = async () => {
    setStep('job'); setJob({ state: 'running', done: 0, total: plan.items.length, results: [] });
    try {
      const j = await call(host, 'task.clean.remove', { items: plan.items, confirm: true });
      for (;;) {
        const s = await call(host, 'task.clean.job', { jobId: j.jobId });
        if (!alive.current) return;
        setJob(s);
        if (s.state !== 'running') break;
        await new Promise<void>((ok) => { setTimeout(() => ok(), 1200); });
      }
    } catch (e) { if (alive.current) { fail(e); setStep('list'); } return; }
    setPick(null); void load(true); void (S as any).loadWorkspaces?.();
  };
  if (step === 'job' && job) {
    const bad = job.results.filter((x: any) => !x.ok);
    return (
      <View style={{ gap: 12 }}>
        {job.state === 'running' ? <Wait s={t('{a}/{n} 지우는 중 · {t}', { a: job.done + 1, n: job.total, t: job.current || '' }) + '\n' + t('닫아도 계속돼요')} /> : <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{t('{n}개를 지웠어요', { n: job.results.filter((x: any) => x.ok).length })}</Text>}
        {bad.map((x: any) => <Text key={x.key} style={{ color: C.text2, fontSize: 13 }}>{x.title} — {(CLEAN_FAIL as any)[x.code] ? t((CLEAN_FAIL as any)[x.code]) : x.message || t('지우지 못했어요')}</Text>)}
        {job.state !== 'running' ? <Button label={t('확인')} onPress={() => setStep('list')} /> : null}
      </View>
    );
  }
  if (step === 'confirm') {
    return (
      <View style={{ gap: 12 }}>
        <Text style={{ color: C.text, fontSize: 16, fontWeight: '600' }}>{t('작업 폴더 {n}개를 지울까요?', { n: plan.picked.length })}</Text>
        {plan.picked.map((x: any) => (
          <View key={x.key} style={{ gap: 2, paddingTop: 8, borderTopWidth: 1, borderTopColor: C.border }}>
            <Text style={{ color: C.text, fontSize: 14 }}>{x.title} · {fmtKb(x.kb)}</Text>
            <Text style={{ color: C.text3, fontSize: 12 }}>~/{x.path}</Text>
            {x.branch ? <Text style={{ color: C.text3, fontSize: 12 }}>{x.kind === 'task' ? t('브랜치 {b} 도 지움', { b: x.branch }) : t('브랜치 {b} 는 남김', { b: x.branch })}</Text> : null}
            {x.needsForce ? <Text style={{ color: C.warn, fontSize: 12 }}>{x.warns.filter((w: string) => w === 'dirty' || w === 'unpushed').map((w: string) => t((WARN_TEXT as any)[w], { n: warnCount(x, w) })).join(' · ')}</Text> : null}
          </View>
        ))}
        <Note s={t('폴더 안의 모든 파일이 지워져요(.env · node_modules 처럼 git 이 무시하는 파일 포함).') + (plan.terminals ? ' ' + t('열린 터미널 {n}개도 닫힐 수 있어요.', { n: plan.terminals }) : '')} />
        {plan.risky.length ? <Check on={risk} onPress={() => setRisk(!risk)} l={t('저장 안 한 변경이나 푸시 안 한 커밋이 있는 {n}개도 지워요. 커밋과 변경은 저장소 안에 복구용으로 남지만 git 이 무시하는 파일은 남지 않아요.', { n: plan.risky.length })} /> : null}
        <View style={{ flexDirection: 'row', gap: 8 }}><Button stretch label={t('취소')} onPress={() => setStep('list')} /><Button stretch variant="danger" label={t('지우기')} disabled={!plan.picked.length || (plan.risky.length > 0 && !risk)} onPress={() => { haptic.light(); void run(); }} /></View>
      </View>
    );
  }
  const rows = cleanRows(r.rows, { q: '', filter, sort });
  const ready = r.rows.filter((x: any) => x.tier === 'ready');
  const store = (s: any) => {
    const [l, d] = (STORE_TEXT as any)[s.id] || [s.id, ''];
    const clear = () => Alert.alert(t('{name} 을(를) 비울까요?', { name: t(l) }), `${s.names.map((n: string) => '~/.codingpt/' + n).join('\n')}\n\n${t(d)} ${t('되돌릴 수 없어요.')}`, [{ text: t('취소'), style: 'cancel' }, { text: t('비우기'), style: 'destructive', onPress: () => { call(host, 'task.clean.store', { id: s.id, confirm: true }).then(() => load(true), fail); } }]);
    return <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, borderTopWidth: 1, borderTopColor: C.border }}><View style={{ flex: 1 }}><Text style={{ color: C.text, fontSize: 14 }}>{t(l)} · {s.kb == null ? '…' : fmtKb(s.kb)}</Text><Note s={t(d)} /></View>{s.clear ? <Button size="sm" label={t('비우기')} onPress={clear} /> : null}</View>;
  };
  return (
    <View style={{ gap: 12 }}>
      <Stats>
        <Stat l={t('작업 폴더')} v={String(r.rows.length)} s={fmtKb(r.total) + (r.sizing ? ` · ${t('크기 재는 중')}` : '')} />
        <Stat l={t('지워도 안전')} v={String(ready.length)} s={fmtKb(ready.reduce((a: number, b: any) => a + (b.kb || 0), 0))} />
        {r.disk ? <Stat l={t('남은 디스크')} v={fmtKb(r.disk.freeKb)} s={t('전체 {n}', { n: fmtKb(r.disk.totalKb) })} /> : null}
      </Stats>
      <Seg items={[['all', t('모두')], ['ready', t('지워도 안전')], ['review', t('확인 필요')], ['blocked', t('지울 수 없음')]]} value={filter} onChange={setFilter} />
      <Seg items={[['size', t('큰 것부터')], ['old', t('오래된 것부터')], ['name', t('이름순')]]} value={sort} onChange={setSort} />
      {!rows.length ? <Note s={r.rows.length ? t('맞는 작업 폴더가 없어요') : t('정리할 작업 폴더가 없어요')} /> : null}
      {rows.map((x: any) => {
        const off = x.tier === 'blocked'; const on = !off && keys.includes(x.key);
        return (
          <PressableRow key={x.key} disabled={off} onPress={() => { haptic.select(); setPick(on ? keys.filter((k) => k !== x.key) : [...keys, x.key]); }} style={{ flexDirection: 'row', gap: 12, paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border, opacity: off ? 0.55 : 1 }}>
            <Box on={on} />
            <View style={{ flex: 1, gap: 2 }}>
              <Text numberOfLines={1} style={{ color: C.text, fontSize: 14 }}>{x.title}</Text>
              <Text numberOfLines={1} style={{ color: C.text3, fontSize: 12 }}>{[x.repo, x.branch, x.kind === 'linked' ? t('직접 만든 작업 폴더') : x.kind === 'orphan' ? t('기록이 없는 작업 폴더') : null].filter(Boolean).join(' · ')}</Text>
              <Text style={{ color: x.needsForce ? C.warn : C.text3, fontSize: 12 }}>{tag(x).join(' · ')}</Text>
            </View>
            <Text style={{ color: C.text2, fontSize: 13 }}>{x.sized ? fmtKb(x.kb) : '…'}</Text>
          </PressableRow>
        );
      })}
      {r.rows.length ? <View style={{ flexDirection: 'row', gap: 8 }}><Button size="sm" variant="ghost" label={t('안전한 것만 고르기')} onPress={() => setPick(defaultPick(r.rows))} /><Button size="sm" variant="ghost" label={t('모두 해제')} onPress={() => setPick([])} /></View> : null}
      {plan.picked.length ? <Button variant="danger" label={`${t('{n}개 지우기…', { n: plan.picked.length })} · ${fmtKb(plan.kb)}`} onPress={() => { setRisk(false); setStep('confirm'); }} /> : null}
      <H s={t('CodingPT 가 쓰는 공간')} />
      <View>{r.stores.map(store)}</View>
      <Button size="sm" variant="ghost" label={t('다시 훑기')} style={{ alignSelf: 'flex-start' }} onPress={() => { setR(null); void load(true); }} />
    </View>
  );
}
const Box = ({ on }: { on: boolean }) => <View style={{ width: 18, height: 18, marginTop: 2, borderRadius: 4, borderWidth: 1.5, borderColor: on ? v2.colors.text : v2.colors.text3, backgroundColor: on ? v2.colors.text : 'transparent' }} />;
const Check = ({ on, l, onPress }: { on: boolean; l: string; onPress: () => void }) => <PressableRow onPress={onPress} style={{ flexDirection: 'row', gap: 10, paddingVertical: 8 }} accessibilityRole="checkbox"><Box on={on} /><Text style={{ flex: 1, color: v2.colors.text2, fontSize: 13, lineHeight: 19 }}>{l}</Text></PressableRow>;

// ── 터미널 자원 ──
function Resources({ host, wss, goTerm }: P) {
  const C = v2.colors; const [r, setR] = useState<any>(null); const [err, setErr] = useState<any>(null);
  const load = useCallback(async () => { try { setR(await call(host, 'task.res.list')); setErr(null); } catch (e) { setErr(e); } }, [host]);
  useEffect(() => { void load(); const x = setInterval(() => { void load(); }, 6000); return () => clearInterval(x); }, [load]);
  if (err && !r) return <Err e={err} again={() => { void load(); }} />;
  if (!r) return <Wait />;
  if (!r.supported) return <Note s={t('이 PC 에서는 볼 수 없어요')} />;
  return (
    <View style={{ gap: 12 }}>
      <Stats><Stat l={t('터미널 메모리')} v={fmtKb(r.totalKb)} s={t('터미널 {n}개', { n: r.rows.length })} /><Stat l={t('PC 메모리')} v={fmtKb(r.memKb)} />{r.daemonKb ? <Stat l={t('CodingPT 백그라운드')} v={fmtKb(r.daemonKb)} /> : null}</Stats>
      <View>{r.rows.map((x: any) => {
        const ws = wss.filter((w) => x.cwd === w.localPath || String(x.cwd).startsWith(w.localPath + '/')).sort((a, b) => b.localPath.length - a.localPath.length)[0];
        return (
          <PressableRow key={x.session} disabled={!ws || x.tid == null} onPress={() => goTerm(String(ws.id), x.tid)} minHeight={52} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, borderTopWidth: 1, borderTopColor: C.border }}>
            <View style={{ flex: 1 }}><Text numberOfLines={1} style={{ color: C.text, fontSize: 14 }}>{x.name || x.cmd}</Text><Text numberOfLines={1} style={{ color: C.text3, fontSize: 12 }}>{[ws ? ws.name || baseOf(ws.localPath) : x.cwd, x.top || x.cmd, t('프로세스 {n}', { n: x.procs })].join(' · ')}</Text></View>
            <View style={{ alignItems: 'flex-end' }}><Text style={{ color: C.text2, fontSize: 13 }}>{fmtKb(x.kb)}</Text><Text style={{ color: C.text3, fontSize: 11 }}>{x.cpu}%</Text></View>
          </PressableRow>
        );
      })}</View>
    </View>
  );
}
