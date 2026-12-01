// SshScreen — 설정 > SSH 호스트(묶음 I #20). PC ssh-view.js 와 같은 흐름(그 PC 의 ssh 로만 연결한다).
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TextInput, View } from 'react-native';
import { Button, PressableRow, Sheet } from '../../components/ui';
import { v2 } from '../../theme/v2Tokens';
import { taskRpc } from '../../services/taskService';
import daemonService from '../../services/daemonService';
import { showAppAlert } from '../../components/AppAlert';
import { ask } from '../git/useGit';
import { startErrorText } from '../start/startText';
import { sshStateText, sshErrText } from './sshModel';
import * as i18n from '../../i18n/index.ts';

const t = i18n.t;
const HOST_RE = /^[\p{L}\p{N}_][\p{L}\p{N}._@:%+-]{0,199}$/u;
const msg = (e: any) => { const m = sshErrText(e?.code, e?.message); return m ? t(m) : startErrorText(e?.code); };
const fail = (e: any) => showAppAlert({ title: t('하지 못했어요'), message: msg(e) });
export default function SshScreen({ host, cwd }: { host: number; cwd: string }) {
  const C = v2.colors;
  const [data, setData] = useState<any>(null); const [err, setErr] = useState(''); const [q, setQ] = useState(''); const [add, setAdd] = useState<string | null>(null);
  const [open, setOpen] = useState<any>(null); const [checks, setChecks] = useState<Record<string, any>>({}); const [busy, setBusy] = useState('');
  const [plan, setPlan] = useState<any>(null); const [op, setOp] = useState<any>(null); const [log, setLog] = useState<string | null>(null);
  const alive = useRef(true); useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const rpc = useCallback((m: string, p: Record<string, unknown> = {}) => taskRpc<any>('task.ssh.' + m, p, host), [host]);
  const load = useCallback(() => { rpc('list').then((r) => { setData(r); setErr(''); }).catch((e) => setErr(msg(e))); }, [rpc]);
  useEffect(load, [load]);
  const check = async (h: string) => {
    setBusy('check');
    let c: any = null;
    try {
      c = await rpc('check', { host: h });
      if ((c.state === 'unknown' || c.state === 'changed') && c.key) {
        const ch = c.state === 'changed';
        const ok = await ask({ title: ch ? '호스트 키가 바뀌었어요' : '처음 보는 호스트예요', text: ch ? '{h} 의 키가 전에 저장한 것과 달라요. 서버를 새로 만들었을 때도 그렇지만, 누군가 가로채는 것일 수도 있어요. 서버 관리자에게 지문을 확인하기 전에는 받아들이지 마세요. 받아들이면 known_hosts 의 옛 키를 새 키로 바꿉니다(옛 파일은 .old 로 남아요).\n\n{k}' : '{h} 에 처음 연결해요. 서버의 지문이 아래와 같은지 확인하세요. 맞으면 known_hosts 에 더합니다.\n\n{k}', ok: ch ? '새 키로 바꾸기' : '이 지문이 맞아요', vars: { h, k: `${c.key.type} ${c.key.fp}` } }, undefined, ch);
        if (ok) c = await rpc('trust', { host: h, fp: c.key.fp, confirm: true, replace: ch });
      }
      setChecks((m) => ({ ...m, [h]: c }));
    } catch (e) { fail(e); c = null; } finally { setBusy(''); }
    return c;
  };
  const showPlan = async (h: string) => {
    const c = await check(h); if (!c || c.state !== 'ok') return;
    setBusy('plan'); try { setPlan({ host: h, ...(await rpc('plan', { host: h })) }); } catch (e) { fail(e); } finally { setBusy(''); }
  };
  const follow = async (o: any) => {
    setPlan(null); setOp(o);
    let cur = o;
    while (alive.current && cur.state === 'running') {
      await new Promise((ok) => setTimeout(ok, 1500));
      try { cur = await rpc('op', { opId: o.opId }); if (alive.current) setOp((x: any) => (x && x.opId === o.opId ? cur : x)); } catch (e: any) { if (e?.code === 'NOT_FOUND') return; }
    }
    load();
  };
  const run = (m: string, p: Record<string, unknown>) => { rpc(m, p).then((o) => { void follow(o); }).catch(fail); };
  const s = q.trim().toLowerCase(); const rows = ((data && data.items) || []).filter((x: any) => !x.hidden && (!s || `${x.host} ${x.label}`.toLowerCase().includes(s)));
  const dim = { color: C.text3, fontSize: 12, lineHeight: 18 } as const;
  const ck = open ? checks[open.host] : null;
  return (
    <View style={{ gap: 10 }}>
      <Text style={{ color: C.text3, fontSize: 13, lineHeight: 19 }}>{t('그 PC 의 ssh 설정과 키·에이전트로 연결해요. 키와 비밀번호는 읽거나 옮기지 않아요. 리눅스 서버에는 CodingPT 서버를 두어 PC·폰에서 바로 쓸 수 있어요.')}</Text>
      <TextInput value={q} onChangeText={setQ} placeholder={t('호스트 찾기')} placeholderTextColor={C.textDim} autoCapitalize="none" style={{ color: C.text, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12, height: 42 }} />
      {err ? <Text style={{ color: C.text3 }}>{err}</Text> : !data ? <ActivityIndicator color={C.text3} /> : !data.hasSsh ? <Text style={dim}>{t('이 PC 에 ssh 가 없어요')}</Text> : !rows.length ? <Text style={dim}>{t('호스트가 없어요. ~/.ssh/config 에 적힌 것이 자동으로 보이고, 직접 더할 수도 있어요.')}</Text> : null}
      {rows.map((x: any) => (
        <PressableRow key={x.host} minHeight={54} onPress={() => setOpen(x)} style={{ justifyContent: 'center', paddingVertical: 6 }}>
          <Text style={{ color: C.text, fontSize: 14, fontWeight: '500' }}>{x.label}</Text>
          <Text style={dim}>{x.source === 'config' ? '~/.ssh/config' : t('직접 더함')}{x.server ? ' · ' + (x.server.active ? t('CodingPT 서버 {v} 켜짐', { v: x.server.version || '' }) : t('CodingPT 서버 꺼짐')) : ''}</Text>
        </PressableRow>
      ))}
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <Button size="sm" label={t('호스트 더하기')} onPress={() => setAdd('')} />
        {data && data.items.some((x: any) => x.hidden) ? <Button size="sm" variant="ghost" label={t('숨긴 호스트 되살리기')} onPress={() => { rpc('restore').then(setData).catch(fail); }} /> : null}
      </View>
      <Sheet visible={add != null} onClose={() => setAdd(null)} title={t('호스트 더하기')}>
        <TextInput value={add || ''} onChangeText={setAdd} placeholder="me@example.com" placeholderTextColor={C.textDim} autoCapitalize="none" autoCorrect={false} autoFocus style={{ color: C.text, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12, height: 44, marginBottom: 10 }} />
        <Button variant="primary" label={t('더하기')} disabled={!HOST_RE.test((add || '').trim())} onPress={() => { const h = (add || '').trim(); setAdd(null); rpc('add', { host: h }).then(setData).catch(fail); }} />
      </Sheet>
      <Sheet visible={!!open} onClose={() => { setOpen(null); setPlan(null); setOp(null); setLog(null); }} title={open?.label}>
        {open ? <ScrollView style={{ maxHeight: 520 }} contentContainerStyle={{ gap: 8 }}>
          {ck ? <Text style={{ color: ck.state === 'changed' || ck.state === 'revoked' ? C.error : C.text2, fontSize: 13 }}>{t(sshStateText(ck.state))}</Text> : null}
          {ck && ck.detail && ck.state !== 'ok' ? <Text selectable style={{ ...dim, fontFamily: v2.font.mono, fontSize: 11 }}>{ck.detail}</Text> : null}
          {op ? <>
            <Text style={{ color: C.text, fontSize: 14 }}>{op.state === 'running' ? t('하는 중: {s}', { s: t(op.step || '준비') }) : op.state === 'done' ? t('끝났어요') : op.state === 'stopped' ? t('멈췄어요') : t('실패했어요: {m}', { m: op.error?.message || '' })}</Text>
            {op.pair ? <>
              <Text style={dim}>{t('이 계정에 연결을 승인해 주세요. 코드 {c}', { c: op.pair.code })}</Text>
              <Button variant="primary" label={t('이 폰에서 승인')} onPress={() => { const c = op.pair.code; void ask({ title: '이 서버를 내 계정에 연결할까요?', text: '{h} 가 내 계정의 새 기기가 되고, 내 PC·폰에서 그 서버의 터미널과 파일을 쓸 수 있게 됩니다.', ok: '연결', vars: { h: open.label } }, undefined, false).then((ok) => { if (ok) daemonService.approvePairSession(c).catch((e: any) => showAppAlert({ title: t('하지 못했어요'), message: e?.message || '' })); }); }} />
            </> : null}
            <Text selectable style={{ color: C.text3, fontFamily: v2.font.mono, fontSize: 11 }}>{(op.log || []).slice(-30).join('\n')}</Text>
            {op.state === 'running' ? <Button label={t('멈추기')} onPress={() => { rpc('op', { opId: op.opId, cancel: true }).catch(() => {}); }} /> : <Button label={t('돌아가기')} onPress={() => setOp(null)} />}
          </> : plan ? <>
            <Text style={dim}>{[`${plan.facts.user}@${plan.facts.name}`, `${plan.facts.os} ${plan.facts.arch}`, plan.facts.installed ? t('설치됨 {v}', { v: plan.facts.version || '' }) : t('설치 안 됨'), plan.facts.installed ? (plan.facts.active ? t('켜짐') : t('꺼짐')) : ''].filter(Boolean).join(' · ')}</Text>
            {plan.blockers.length ? <Text style={{ color: C.text, fontSize: 13 }}>{t('먼저 할 일')}{'\n'}{plan.blockers.map((b: string) => '· ' + t(b)).join('\n')}</Text> : null}
            <Text style={{ color: C.text, fontSize: 13, lineHeight: 20 }}>{plan.update ? t('업데이트하면 그 서버에서 하는 일') : t('설치하면 그 서버에서 하는 일')}{'\n'}{plan.steps.map((x: any, i: number) => `${i + 1}. ${t(x.text)}`).join('\n')}</Text>
            <Button variant="primary" label={plan.update ? t('업데이트') : t('확인했어요, 설치')} disabled={!!plan.blockers.length} onPress={() => run('install', { host: open.host, planId: plan.planId, confirm: true })} />
            {plan.facts.installed ? <>
              <Button label={plan.facts.active ? t('멈추기') : t('켜기')} onPress={() => { const stop = plan.facts.active; void (stop ? ask({ title: 'CodingPT 서버를 멈출까요?', text: '이 서버가 PC·폰에서 오프라인이 됩니다. 돌고 있는 터미널(tmux)은 그대로예요.', ok: '멈추기' }) : Promise.resolve(true)).then((ok) => { if (ok) rpc('service', { host: open.host, action: stop ? 'stop' : 'start', confirm: true }).then(() => { load(); void showPlan(open.host); }).catch(fail); }); }} />
              <Button label={t('기록')} onPress={() => { rpc('service', { host: open.host, action: 'log' }).then((r) => setLog(r.log || t('비어 있음'))).catch(fail); }} />
              {log != null ? <Text selectable style={{ color: C.text3, fontFamily: v2.font.mono, fontSize: 11 }}>{log}</Text> : null}
              <Button variant="ghost" label={t('지우기…')} onPress={() => { void ask({ title: '그 서버에서 CodingPT 서버를 지울까요?', text: '멈춘 뒤 ~/.codingpt-server 폴더와 사용자 서비스, 연결 정보(~/.codingpt/daemon.json)를 지워요. 작업 폴더·기록(~/.codingpt 의 나머지)과 돌고 있는 터미널은 남아요. 계정의 기기 목록에서는 따로 빼야 해요.', ok: '지우기' }).then((ok) => { if (ok) run('uninstall', { host: open.host, confirm: true }); }); }} />
            </> : null}
            <Button variant="ghost" label={t('돌아가기')} onPress={() => { setPlan(null); setLog(null); }} />
          </> : <>
            <Button label={t('연결 확인')} busy={busy === 'check'} disabled={!!busy} onPress={() => { void check(open.host); }} />
            <Button label={t('터미널')} onPress={() => { rpc('open', { host: open.host, cwd }).then(() => showAppAlert({ title: t('열었어요'), message: cwd ? t('이 작업공간에 ssh 터미널을 열었어요') : t('홈 폴더에 ssh 터미널을 열었어요(플로팅 터미널에서 볼 수 있어요)') })).catch(fail); }} />
            <Button label={open.server ? t('서버 관리') : t('CodingPT 서버 두기')} busy={busy === 'plan'} disabled={!!busy} onPress={() => { void showPlan(open.host); }} />
            <Button variant="ghost" label={t('빼기')} onPress={() => { void ask({ title: '목록에서 뺄까요?', text: '{h} 를 이 목록에서만 빼요. ssh 설정 파일과 그 서버에 설치한 것은 그대로예요.', ok: '빼기', vars: { h: open.host } }).then((ok) => { if (ok) rpc('remove', { host: open.host }).then((r) => { setData(r); setOpen(null); }).catch(fail); }); }} />
          </>}
        </ScrollView> : null}
      </Sheet>
    </View>
  );
}
