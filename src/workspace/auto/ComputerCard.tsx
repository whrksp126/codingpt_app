// ComputerCard — PC 설정 시트의 Computer Use(켜기·멈춤·권한 상태·예약 실행에서 쓸 앱·최근 조작). macOS 권한 허용은 그 Mac 앞에서만.
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Text, View } from 'react-native';
import { v2 } from '../../theme/v2Tokens';
import { PressableRow, Toggle } from '../../components/ui';
import Button from '../../components/ui/Button';
import { haptic } from '../../animations/haptics';
import * as i18n from '../../i18n/index.ts';
import { hostSupportsComputer } from '../../services/automationService';
import { useAuto, loadComputer, call } from './autoApi';
import { ACT_TEXT, COMPUTER_CONFIRM, autoErr, computerSummary, whenText } from './autoModel';

const t = i18n.t as (s: string, v?: any) => string;
export async function stopComputer(host: number) {
  haptic.light();
  try { await call('computer.stop', {}, host); } catch (e) { Alert.alert(t('멈추지 못했어요'), t(autoErr(e))); }
  void loadComputer(host);
}
export default function ComputerCard({ host }: { host: number }) {
  const C = v2.colors; const { computer } = useAuto(); const s = computer[host];
  const [busy, setBusy] = useState(false); const [apps, setApps] = useState<{ id: string; name: string }[] | null>(null); const [pick, setPick] = useState(false);
  const off = hostSupportsComputer(host) === false;
  useEffect(() => { if (!off) void loadComputer(host, { permissions: true, log: true }); }, [host, off]);
  if (off) return null;
  const set = async (p: any, m = 'computer.set') => { setBusy(true); try { await call(m, p, host); } catch (e) { Alert.alert(t('바꾸지 못했어요'), t(autoErr(e))); } await loadComputer(host, { log: true }); setBusy(false); };
  const toggle = (on: boolean) => {
    if (!on) { void set({ enabled: false }); return; }
    Alert.alert(t('Computer Use 를 켤까요?'), t(COMPUTER_CONFIRM), [{ text: t('취소'), style: 'cancel' }, { text: t('켜기'), onPress: () => { void set({ enabled: true, confirm: true }); } }]);
  };
  const sum = computerSummary(s);
  const P = ({ n, v }: { n: string; v?: string }) => <View style={{ flexDirection: 'row' }}><Text style={{ flex: 1, color: C.text2, fontSize: 13 }}>{t(n)}</Text><Text style={{ color: v === 'granted' ? C.success : C.textDim, fontSize: 13 }}>{t(v === 'granted' ? '허용됨' : v === 'not-granted' ? '허용 안 됨' : '확인 중')}</Text></View>;
  const list = s?.apps || [];
  const scope: 'all' | 'list' = s?.appScope === 'list' ? 'list' : 'all';
  return (
    <View style={{ gap: 10, marginTop: 18 }}>
      <Text style={{ color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>Computer Use</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <View style={{ flex: 1, gap: 2 }}><Text style={{ color: C.text, fontSize: v2.font.size.small, fontWeight: '600' }}>{t(sum.title)}</Text><Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{t(sum.desc)}</Text></View>
        {s ? <Toggle value={s.enabled} onValueChange={toggle} disabled={busy} accessibilityLabel="Computer Use" /> : <ActivityIndicator color={C.text3} />}
      </View>
      {s?.enabled ? <>
        {s.stopped ? <Button size="sm" label={t('다시 시작')} busy={busy} onPress={() => { void set({}, 'computer.resume'); }} /> : <Button size="sm" label={t('멈춤')} busy={busy} onPress={() => { void stopComputer(host); }} />}
        <P n="손쉬운 사용" v={s.permissions?.accessibility} /><P n="화면 기록" v={s.permissions?.screenshots} />
        <Text style={{ color: C.textDim, fontSize: 12 }}>{t('권한은 그 Mac 의 설정 > Computer Use 에서 허용해요.')}</Text>
        <Text style={{ color: C.text3, fontSize: 12, fontWeight: '600' }}>{t('예약 실행에서 쓸 앱')}</Text>
        <View style={{ flexDirection: 'row', gap: 8 }}>
          {(['all', 'list'] as const).map((k) => <Button key={k} size="sm" variant={scope === k ? 'primary' : 'secondary'} label={t(k === 'all' ? '모든 앱' : '고른 앱만')} onPress={() => { if (scope !== k) void set({ appScope: k }); }} />)}
        </View>
        <Text style={{ color: C.textDim, fontSize: 12 }}>{t(scope === 'all' ? '따로 고르지 않아도 모든 앱을 써요. 암호 앱·키체인·시스템 설정·터미널은 언제나 막혀요.' : '아래에 더한 앱만 써요.')}</Text>
        {scope === 'list' ? <>
        {list.map((a) => <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center' }}><Text style={{ flex: 1, color: C.text, fontSize: 13.5 }}>{a.name}</Text><Button size="sm" label={t('빼기')} onPress={() => { void set({ apps: list.filter((x) => x.id !== a.id) }); }} /></View>)}
        <Button size="sm" label={t(pick ? '닫기' : '앱 추가')} onPress={() => { setPick(!pick); if (!apps) call('computer.apps', {}, host).then((r) => setApps(r.apps), (e) => Alert.alert(t('읽지 못했어요'), t(autoErr(e)))); }} />
        {pick ? (apps || []).filter((a) => !list.some((x) => x.id === a.id)).map((a) => <PressableRow key={a.id} onPress={() => { void set({ apps: [...list, a] }); }} style={{ minHeight: 42, justifyContent: 'center', paddingHorizontal: 8 }}><Text style={{ color: C.text, fontSize: 13.5 }}>{a.name}</Text></PressableRow>) : null}
        </> : null}
        {s.log?.length ? <Text style={{ color: C.text3, fontSize: 12, fontWeight: '600' }}>{t('최근 조작')}</Text> : null}
        {(s.log || []).slice(0, 15).map((l, i) => <Text key={i} numberOfLines={1} style={{ color: C.textDim, fontSize: 12 }}>{whenText(l.at, Date.now(), i18n.getLang())} · {l.app} · {t((ACT_TEXT as any)[l.method] || l.method)}{l.ok ? '' : ` · ${l.code || t('실패')}`}</Text>)}
      </> : null}
    </View>
  );
}
/** 홈 피드 띠 — 지금 조작 중인 PC 만. */
export function ComputerBanner({ devices }: { devices: any[] }) {
  const C = v2.colors; const { computer } = useAuto(); const [now, setNow] = useState(Date.now());
  const ids = devices.filter((d) => d.online !== false).map((d) => Number(d.id)).filter((x) => x > 0).join(',');
  useEffect(() => { const go = () => { setNow(Date.now()); ids.split(',').filter(Boolean).forEach((h) => { void loadComputer(Number(h)); }); }; go(); const tm = setInterval(go, 30000); return () => clearInterval(tm); }, [ids]);
  const live = devices.filter((d) => { const s = computer[Number(d.id)]; return s?.enabled && !s.stopped && s.active && Math.max(now, Date.now()) - s.active.at < 60000; });
  return <>{live.map((d) => <View key={String(d.id)} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginHorizontal: 16, marginTop: 12, padding: 12, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.warn }}>
    <View style={{ flex: 1 }}><Text style={{ color: C.text, fontSize: 14, fontWeight: '600' }}>{t('{app} 조작 중', { app: computer[Number(d.id)].active!.app })}</Text><Text style={{ color: C.textDim, fontSize: 12 }}>{String(d.name || 'PC')}</Text></View>
    <Button size="sm" label={t('멈춤')} onPress={() => { void stopComputer(Number(d.id)); }} /></View>)}</>;
}
