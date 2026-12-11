// HandoffSheet — 다른 에이전트로 이어가기(참고 앱 agent-session-continuation). 원본 대화는 그대로다.
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { ScrollView, Text, View } from 'react-native';
import { v2 } from '../../theme/v2Tokens';
import { useTheme } from '../../contexts/ThemeContext';
import { Button, PressableRow, Seg, Sheet } from '../../components/ui';
import { Check } from '../../components/icons';
import KeyTextInput from '../../components/keyboard/KeyTextInput';
import { haptic } from '../../animations/haptics';
import convService, { toConvError } from '../../services/convService';
import AgentLogo from '../AgentLogo';
import { agentDisplayName } from '../chat/composer';
import { AGENT_NAMES } from '../manage/manageModel';
import { errorText, newClientId, pickableAgents } from './convModel';
import type { HandoffSrc } from './convUi';
import * as i18n from '../../i18n/index.ts';

export default function HandoffSheet({ src, host, cwd, onClose, onDone }: { src: HandoffSrc | null; host: number; cwd: string; onClose: () => void; onDone: (threadId: string, title: string) => void }) {
  useTheme();
  const C = v2.colors;
  const caps = useSyncExternalStore(convService.subscribeConvCaps, () => convService.peekConvCaps(host));
  const agents = pickableAgents(caps);
  const [agent, setAgent] = useState('');
  const [mode, setMode] = useState('focused');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const cid = useRef('');
  useEffect(() => {
    if (!src) return;
    void convService.loadConvCaps(host);
    cid.current = newClientId(); setText(''); setErr(''); setBusy(false); setMode('focused'); setAgent('');
  }, [src, host]);
  const picked = agent || (agents.find((a) => a.id !== src?.agent) || agents[0])?.id || '';
  const go = async () => {
    if (!src || !picked || busy) return;
    setBusy(true); setErr('');
    try {
      const r = await convService.handoff(host, { threadId: src.id, srcAgent: src.agent, srcCwd: src.cwd, cwd, agent: picked, mode, text, clientId: cid.current });
      onClose();
      onDone(r.thread.id, r.thread.title || '');
    } catch (e) { setErr(errorText(toConvError(e).code)); setBusy(false); }
  };
  const label = (s: string) => <Text style={{ color: C.text3, fontSize: v2.font.size.small, marginTop: 14, marginBottom: 6, paddingHorizontal: 4 }}>{s}</Text>;
  return (
    <Sheet visible={!!src} onClose={onClose} title={i18n.t('다른 에이전트로 이어가기')} maxHeightPct={0.9}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ paddingBottom: 8 }}>
        {src ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, padding: 12, borderRadius: v2.radius.lg, borderWidth: 1, borderColor: C.border }}>
            {/* 로컬 모델 대화(2026-12-11) — 로고·이름은 실행 신정(claude)이 아니라 모델 회사(brand). */}
            <AgentLogo brand={src.brand || src.agent} color={C.text2} size={18} />
            <View style={{ flex: 1 }}>
              <Text numberOfLines={2} style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '500' }}>{src.title || i18n.t('지금 대화')}</Text>
              <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, marginTop: 2 }}>{i18n.t('원래 에이전트: {a}', { a: (AGENT_NAMES as Record<string, string>)[src.brand || src.agent] || agentDisplayName(src.brand || src.agent) || src.brand || src.agent })}</Text>
            </View>
          </View>
        ) : null}
        {label(i18n.t('이어갈 에이전트'))}
        {agents.map((a) => (
          <PressableRow key={a.id} onPress={() => { haptic.select(); setAgent(a.id); }} minHeight={46} selected={a.id === picked} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 }}>
            <AgentLogo brand={a.id} color={C.text2} size={17} />
            <Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.body }}>{agentDisplayName(a.id) || a.label}</Text>
            {a.id === picked ? <Check size={16} color={C.text} weight="bold" /> : null}
          </PressableRow>
        ))}
        {!agents.length ? <Text style={{ color: C.textDim, fontSize: v2.font.size.small, paddingHorizontal: 4 }}>{i18n.t('이 PC 에서 쓸 수 있는 에이전트가 없어요.')}</Text> : null}
        {label(i18n.t('넘길 내용'))}
        <Seg options={[{ v: 'focused', label: i18n.t('요점만 (권장)') }, { v: 'full', label: i18n.t('기록 전체') }]} value={mode} onChange={setMode} />
        <Text style={{ color: C.textDim, fontSize: v2.font.size.small, lineHeight: 18, marginTop: 8, paddingHorizontal: 4 }}>
          {mode === 'full' ? i18n.t('새 에이전트가 원본 기록 전체를 읽고 시작합니다. 오래 걸리고 사용량을 많이 쓸 수 있어요.') : i18n.t('최근 대화와 지금 작업 폴더를 보고 시작하고, 필요할 때만 원본 기록을 읽습니다.')}
        </Text>
        <KeyTextInput value={text} onChangeText={setText} multiline noBar placeholder={i18n.t('덧붙일 말 (선택)')} placeholderTextColor={C.textDim}
          style={{ marginTop: 12, minHeight: 76, maxHeight: 160, textAlignVertical: 'top', color: C.text, fontSize: v2.font.size.body, borderWidth: 1, borderColor: C.borderControl, borderRadius: v2.radius.lg, padding: 12 }} />
        <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, marginTop: 10, paddingHorizontal: 4 }}>{i18n.t('시작 폴더:')} {cwd || '~'}</Text>
        {err ? <Text style={{ color: C.error, fontSize: v2.font.size.small, marginTop: 8, paddingHorizontal: 4 }}>{err}</Text> : null}
      </ScrollView>
      <Button label={busy ? i18n.t('시작하는 중…') : i18n.t('새 대화로 이어가기')} variant="primary" disabled={busy || !picked} onPress={() => { void go(); }} />
    </Sheet>
  );
}
