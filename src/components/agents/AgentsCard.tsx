// AgentsCard — 연결된 PC 에 설치된 AI 에이전트 목록·연동 토글·**행 아래 인라인 설치 패널**.
//
// PC(`codingpt_pc/src/js/agents-view.js`)의 미러다. **등급 라벨은 글자까지 같아야 한다** — 상세
//  설명문을 걷어낸 뒤로는 이 라벨이 "codex 는 원격 승인이 안 된다" 를 전하는 **유일한 채널**이다.
//   full    claude — 상태 감지 · 원격 승인 · 알림 (실행 인자 --settings 주입)
//   partial codex  — 알림만. **원격 승인 없음** (실행 인자 -c notify)
//   launch  그 외  — 실행 · 탭 표시까지만
//
// 사용자 확정(2026-07-27 2차): 좌측 상태 점 제거 · 에이전트별 설명문 제거 · 하단 요약 문단 제거 ·
//  설치는 모달 위 모달을 만들지 않고 **그 행 아래에서 펼친다** · 이 영역에 포인트 컬러 금지.
import React, { useCallback, useEffect, useState } from 'react';
import { View, Text, ActivityIndicator } from 'react-native';

import { v2 } from '../../theme/v2Tokens';
import Toggle from '../ui/Toggle';
import Button from '../ui/Button';
import EmptyState from '../ui/EmptyState';
import { splitAgents } from '../../workspace/manage/manageModel';
import AgentLogo, { AGENT_LOGO_BRANDS } from '../../workspace/AgentLogo';
import daemonService, { DaemonAgent } from '../../services/daemonService';
import AgentInstallPanel from './AgentInstallPanel';
import * as i18n from '../../i18n/index.ts';

const C = v2.colors;

export const TIER_LABEL: Record<string, string> = {
  full: '완전 연동',
  partial: '알림+승인 연동',
  launch: '실행 전용',
};

export default function AgentsCard({ host }: { host?: number | null }) {
  const [agents, setAgents] = useState<DaemonAgent[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async (refresh?: boolean) => {
    try {
      const r = await daemonService.listAgents(host ?? null, !!refresh);
      setAgents(r.agents.filter((a) => a.id !== 'local'));   // 로컬 모델은 설치할 CLI 가 아니다(설정 › 로컬 AI)
      setErr(null);
    } catch (e: any) {
      // 빈 목록으로 뭉개지 않는다 — 오프라인/구 데몬을 그대로 말한다.
      setErr(String(e?.message || e));
    }
  }, [host]);

  useEffect(() => { void load(true); }, [load]);

  const toggle = useCallback(async (a: DaemonAgent, on: boolean) => {
    setBusy(a.id);
    try {
      const r = await daemonService.wireAgent(a.id, on, host ?? null);
      setAgents(r.agents.filter((a) => a.id !== 'local'));   // 로컬 모델은 설치할 CLI 가 아니다(설정 › 로컬 AI)
    } catch (e: any) {
      setErr(String(e?.message || e));
      void load();                       // 실패 시 서버 상태로 되돌린다(켠 척 금지)
    }
    setBusy(null);
  }, [host, load]);

  const [more, setMore] = useState(false);
  const split = splitAgents(agents || [], '');
  if (err && !agents) {
    return (
      <EmptyState
        title={err}
        action={{ label: i18n.t('다시 시도'), onPress: () => void load(true) }}
        centered
        style={{ paddingVertical: 14 }}
      />
    );
  }
  if (!agents) {
    return <View style={{ paddingVertical: 18, alignItems: 'center' }}><ActivityIndicator color={C.text3} /></View>;
  }

  return (
    <View>
      {[...split.main, ...(more ? split.more : [])].map((a: DaemonAgent, i: number) => (
        <View key={a.id} style={{ borderTopWidth: i === 0 ? 0 : 1, borderTopColor: C.border }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 11, paddingVertical: 11 }}>
            <View style={{ width: 20, alignItems: 'center' }}>{AGENT_LOGO_BRANDS.has(a.id) ? <AgentLogo brand={a.id} size={17} /> : <Text style={{ color: v2.colors.text2, fontSize: 13, fontWeight: '600' }}>{a.name[0]}</Text>}</View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={{ fontSize: v2.font.size.body, color: a.installed ? C.text : C.textDim }}>{a.name}</Text>
              <Text style={{ fontSize: v2.font.size.caption, color: C.textDim, marginTop: 2 }}>
                {a.installed
                  ? `${a.version ? a.version + ' · ' : ''}${i18n.t(TIER_LABEL[a.tier] || a.tier)}`
                  : i18n.t('미설치 · {tier}', { tier: i18n.t(TIER_LABEL[a.tier] || a.tier) })}
              </Text>
            </View>
            {!a.installed ? (
              <Button
                label={openId === a.id ? i18n.t('닫기') : i18n.t('설치')}
                variant="secondary"
                size="sm"
                onPress={() => setOpenId(openId === a.id ? null : a.id)}
              />
            ) : a.wirable ? (
              <Toggle value={a.wired} onValueChange={(v) => void toggle(a, v)} disabled={busy === a.id} />
            ) : null}
          </View>
          {openId === a.id ? (
            <AgentInstallPanel
              agent={a}
              host={host ?? null}
              onInstalled={(list) => { setAgents(list); setOpenId(null); }}
            />
          ) : null}
        </View>
      ))}
      {split.more.length ? <Button size="sm" variant="ghost" label={more ? i18n.t('접기') : i18n.t('에이전트 {n}개 더 보기', { n: split.more.length })} style={{ alignSelf: 'flex-start' }} onPress={() => setMore(!more)} /> : null}
      {err ? <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, marginTop: 6 }}>{err}</Text> : null}
    </View>
  );
}
