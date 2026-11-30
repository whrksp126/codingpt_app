// CrewStrip — 지금 터미널이 코디네이터면 워커 한 줄(누르면 묶음 상세). PC crew-strip.js 의 폰 모양.
import React from 'react';
import { Text } from 'react-native';
import { CaretRight } from '../../components/icons';
import { v2 } from '../../theme/v2Tokens';
import PressableRow from '../../components/ui/PressableRow';
import * as i18n from '../../i18n/index.ts';
import { useOrchSnapshot } from '../orch/useOrch';
import { runTitle, visibleWorkers } from '../orch/orchModel';
import { openOrchSheet } from '../orch/orchUi';

export default function CrewStrip({ host, cwd, tid }: { host: number | null; cwd: string; tid: number | null }) {
  const C = v2.colors;
  const snap = useOrchSnapshot(host);
  if (host == null || tid == null) return null;
  const run: any = ((snap as any)?.runs || []).find((r: any) => r.state === 'active' && r.coordinator && r.coordinator.tid === tid && (r.coordinator.cwd || '') === cwd);
  const ws: any[] = run ? visibleWorkers(run) : [];
  if (!ws.length) return null;
  const wait = ws.filter((w) => w.question).length;
  return (
    <PressableRow onPress={() => openOrchSheet({ host, runId: run.id } as any)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36, paddingHorizontal: 12, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.border }}>
      <Text numberOfLines={1} style={{ flex: 1, color: C.text2, fontSize: 12 }}>{`${i18n.t('워커 {n}', { n: ws.length })} · ${runTitle(run)}`}</Text>
      {wait ? <Text style={{ color: C.warn, fontSize: 12 }}>{i18n.t('답 기다림 {n}', { n: wait })}</Text> : null}
      <CaretRight size={13} color={C.textDim} />
    </PressableRow>
  );
}
