// ChannelsHost — "봇" 장소(2026-11-27 참고 앱 Bots 구조 1:1, 참고 앱 mobile/src/bots·home 참조). 셸에 1회 마운트, channelStore.openChannels() 로 연다.
//  · 목록: 참고 앱 MobileHomeBotRows — 얼굴(상태 배지)·이름·활동 줄·시각·결정 필요 수. 머리 [템플릿][+].
//  · 방: 머리(뒤로·얼굴·이름/상태·[할 일 n]·[⋯]) + 홈 채팅(사람=말풍선, 봇=본문, 알림·예약·착수=아이콘 활동 줄) + 컴포저.
//  · 패널 시트: [홈 n][자동화][연결] — 홈 = 봇 머리 + 결정 필요 카드 + 진행/대기/계획/끝난 일 + 할 일 상세(BotPanes).
//  · 새 봇 시트: 얼굴 버튼 + 제목형 이름 + 목적 + 실행 위치 드롭다운 3줄 + [템플릿][만들기]. 템플릿은 갤러리 시트.
// 색 규율: 상태 신호(결정 필요=주황, 오류=빨강, 해결=초록)만 색. 나머지는 무채색 명암.
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import daemonService, { type DaemonAgent } from '../../services/daemonService';
import { View, Text, ScrollView, TextInput, KeyboardAvoidingView, Platform, Linking, RefreshControl, Keyboard, AppState } from 'react-native';
import ReAnimated, { FadeIn, FadeInDown } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import {
  PanelLeft, Plus, ChevronLeft, Ellipsis, ArrowUp, X, ExternalLink, Reply, Check, Monitor, MessageSquare, Square,
  BellRing, CalendarClock, Zap, CircleCheck, ChevronRight, LayoutTemplate, ListTodo, House, Folder, Plug, Pencil,
} from 'lucide-react-native';
import { v2 } from '../../theme/v2Tokens';
import { PressableRow, IconButton, Button, Sheet, PressableScale, Toggle } from '../../components/ui';
import { showAppAlert } from '../../components/AppAlert';
import { useDrawer } from '../../contexts/DrawerContext';
import { useResponsive } from '../../hooks/useResponsive';
import { useWorkspaceShell } from '../../contexts/WorkspaceShellContext';
import { haptic } from '../../animations/haptics';
import * as i18n from '../../i18n/index.ts';
import ChatMarkdown from '../chat/ChatMarkdown';
import * as api from '../../services/channelService';
import type { Channel, ChannelMessage, ChannelLevel, AgentMode, BotTemplate } from '../../services/channelService';
import {
  useChannels, closeChannels, selectChannel, setChannelsBackHandler, refreshChannels, loadMessages, loadOlder,
  putChannel, putMessage, dropChannel, needsYouCount,
} from './channelStore';
import { BotAvatar, BotHome, BotFiles, AutomationsPane, ConnectPane, SoulMemoryBlock, SelectRow, Spinner, MODE_OPTS, errText, clockText, runsOnText, type Badge } from './BotPanes';
import { useHome, HOME_TAB_BAR_HEIGHT } from '../home/homeUi';
import { MASCOTS } from './mascots';
import { cwdToWire, sameCwd } from './cwd';

const t = i18n.t;
const SW = 1.8;

function levelColor(l: ChannelLevel | null | undefined): string | null {
  const C = v2.colors;
  if (l === 'critical' || l === 'error') return C.error;
  if (l === 'warning') return C.warn;
  if (l === 'success') return C.success;
  return null;
}
function ago(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = Date.parse(iso); if (!d) return '';
  const s = Math.max(0, (Date.now() - d) / 1000);
  if (s < 60) return t('방금');
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (s < 86400) return `${Math.floor(s / 3600)}h`;
  return `${Math.floor(s / 86400)}d`;
}
function useDeviceName() {
  const S = useWorkspaceShell();
  return useCallback((id: number) => { const d = S.pcDevices().find((x: any) => Number(x.id) === Number(id)); return d ? d.name : null; }, [S]);
}
export function badgeOf(c: Channel, activity: { state: string | null } | undefined, needs: number): Badge {
  const ast = activity ? activity.state : c.agentState;
  if (needs || ast === 'waiting') return 'needs';
  if (ast === 'working') return 'working';
  if ((c.lastLevel === 'error' || c.lastLevel === 'critical') && c.unreadCount) return 'error';
  return null;
}
export function activityLine(c: Channel, activity: { state: string | null; text: string | null } | undefined, needs: number): string {
  if (needs) return t('{n}개 결정 필요', { n: needs });
  const ast = activity ? activity.state : c.agentState;
  if (ast === 'working') return activity?.text || t('일하는 중');
  if (ast === 'waiting') return t('답을 기다려요');
  return c.lastPreview || c.description || t('아직 대화가 없어요');
}

type PanelTab = 'home' | 'auto' | 'files' | 'connect';

export default function ChannelsHost() {
  const C = v2.colors;
  const st = useChannels();
  const insets = useSafeAreaInsets();
  const home = useHome();
  const { isWide } = useResponsive();
  const { openDrawer, dockedOpen, toggleDocked } = useDrawer();
  const deviceName = useDeviceName();
  const [create, setCreate] = useState<{ tpl: BotTemplate | null } | null>(null);
  const [templates, setTemplates] = useState(false);
  const [settings, setSettings] = useState<number | null>(null);
  const [panel, setPanel] = useState<{ tab: PanelTab; item?: number | null } | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const say = useCallback((m: string) => { setToast(m); setTimeout(() => setToast((c) => (c === m ? null : c)), 2400); }, []);

  useEffect(() => {
    void refreshChannels();
    const sub = AppState.addEventListener('change', (s) => { if (s === 'active') void refreshChannels(); });
    return () => sub.remove();
  }, []);

  useEffect(() => {
    if (!st.open) return undefined;
    setChannelsBackHandler(() => {
      if (create) { setCreate(null); return true; }
      if (templates) { setTemplates(false); return true; }
      if (settings != null) { setSettings(null); return true; }
      if (panel) { setPanel(null); return true; }
      if (st.selected != null) { selectChannel(null); return true; }
      closeChannels(); return true;
    });
    return () => setChannelsBackHandler(null);
  }, [st.open, st.selected, create, templates, settings, panel]);

  if (!st.open) return null;
  const sel = st.selected != null ? st.channels.find((c) => c.id === st.selected) || null : null;
  const menuBtn = !isWide || !dockedOpen ? (
    <IconButton onPress={isWide ? toggleDocked : openDrawer} accessibilityLabel={t('메뉴')} size={38}><PanelLeft size={19} color={C.text2} strokeWidth={SW} /></IconButton>
  ) : <View style={{ width: 6 }} />;
  const needs = sel ? needsYouCount(sel.id) : 0;
  const act = sel ? st.activity[sel.id] : undefined;

  const header = sel ? (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: 52, paddingHorizontal: 4, gap: 6, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: C.surface }}>
      <IconButton onPress={() => selectChannel(null)} accessibilityLabel={t('목록으로')} size={38}><ChevronLeft size={21} color={C.text2} strokeWidth={SW} /></IconButton>
      <PressableRow onPress={() => setPanel({ tab: 'home' })} minHeight={0} radius={v2.radius.md} style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: 9, paddingVertical: 4 }}>
        <BotAvatar avatar={sel.avatar} size={30} badge={badgeOf(sel, act, needs)} ring={C.surface} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '600' }}>{sel.name}</Text>
          <Text numberOfLines={1} style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{activityLine(sel, act, needs)}</Text>
        </View>
      </PressableRow>
      <PressableScale onPress={() => { haptic.select(); setPanel({ tab: 'home' }); }} scaleTo={0.94} accessibilityRole="button" accessibilityLabel={t('할 일')}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 9, borderRadius: 16, backgroundColor: needs ? C.elevated2 : 'transparent' }}>
        <ListTodo size={17} color={needs ? C.text : C.text2} strokeWidth={SW} />
        {needs ? <View style={{ minWidth: 17, height: 17, paddingHorizontal: 4, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: C.warn }}><Text style={{ color: '#1a1a1a', fontSize: 10.5, fontWeight: '700' }}>{needs}</Text></View> : null}
      </PressableScale>
      <IconButton onPress={() => setSettings(sel.id)} accessibilityLabel={t('봇 설정')} size={38}><Ellipsis size={20} color={C.text2} strokeWidth={SW} /></IconButton>
    </View>
  ) : (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: 48, paddingHorizontal: 6, gap: 4, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: C.surface }}>
      {menuBtn}
      <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.h2, fontWeight: '600' }}>{t('봇')}</Text>
      <IconButton onPress={() => setTemplates(true)} accessibilityLabel={t('템플릿')} size={38}><LayoutTemplate size={18} color={C.text2} strokeWidth={SW} /></IconButton>
      <IconButton onPress={() => setCreate({ tpl: null })} accessibilityLabel={t('새 봇')} size={38}><Plus size={20} color={C.text2} strokeWidth={SW} /></IconButton>
    </View>
  );

  return (
    <View style={{ position: 'absolute', top: 0, bottom: 0, left: 0, right: 0,
      paddingTop: insets.top, paddingRight: insets.right, paddingLeft: isWide && dockedOpen ? 0 : insets.left, backgroundColor: C.surface }}>
      {header}
      <View style={{ flex: 1, backgroundColor: C.base, paddingBottom: sel ? 0 : insets.bottom + (home.open && !isWide ? HOME_TAB_BAR_HEIGHT : 0) }}>
        {sel ? <BotRoom key={sel.id} ch={sel} say={say} onSetup={() => setSettings(sel.id)} onItem={(n) => setPanel({ tab: 'home', item: n })} bottomInset={insets.bottom} />
          : <BotList onCreate={() => setCreate({ tpl: null })} onTemplates={() => setTemplates(true)} />}
      </View>
      {sel && panel ? (
        <PanelSheet ch={sel} tab={panel.tab} item={panel.item ?? null} onTab={(tab) => setPanel({ tab })} onClose={() => setPanel(null)} say={say}
          runsOn={runsOnText(sel, deviceName)} onSettings={() => { setPanel(null); setSettings(sel.id); }} />
      ) : null}
      {create ? <CreateSheet tpl={create.tpl} onClose={() => setCreate(null)} say={say} onTemplates={() => { setCreate(null); setTemplates(true); }}
        onCreated={(ch) => { setCreate(null); selectChannel(ch.id); }} /> : null}
      {templates ? <TemplatesSheet onClose={() => setTemplates(false)} onPick={(tp) => { setTemplates(false); setTimeout(() => setCreate({ tpl: tp }), 240); }} /> : null}
      {settings != null ? (
        <SettingsSheet ch={st.channels.find((c) => c.id === settings) || null} onClose={() => setSettings(null)} say={say} />
      ) : null}
      {toast ? (
        <ReAnimated.View entering={FadeIn.duration(150)} pointerEvents="none"
          style={{ position: 'absolute', left: 0, right: 0, bottom: insets.bottom + 96, alignItems: 'center' }}>
          <View style={{ paddingHorizontal: 14, paddingVertical: 9, borderRadius: v2.radius.lg, backgroundColor: C.elevated2 }}>
            <Text style={{ color: C.text, fontSize: v2.font.size.small }}>{toast}</Text>
          </View>
        </ReAnimated.View>
      ) : null}
    </View>
  );
}

// ── 목록 ─────────────────────────────────────────────────────────────────────
function BotList({ onCreate, onTemplates }: { onCreate: () => void; onTemplates: () => void }) {
  const C = v2.colors;
  const st = useChannels();
  const [refreshing, setRefreshing] = useState(false);
  if (st.loaded && !st.channels.length) {
    return (
      <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 24, justifyContent: 'center' }}>
        <ReAnimated.View entering={FadeInDown.duration(220)} style={{ alignItems: 'center' }}>
          <View style={{ flexDirection: 'row' }}>
            {['A1', 'E1', 'M1'].map((a, i) => (
              <View key={a} style={{ marginLeft: i ? -12 : 0, borderRadius: 26, borderWidth: 3, borderColor: C.base }}><BotAvatar avatar={a} size={46} /></View>
            ))}
          </View>
          <Text style={{ marginTop: 16, color: C.text, fontSize: v2.font.size.h2, fontWeight: '600', textAlign: 'center' }}>{t('봇에게 일을 맡기세요')}</Text>
          <Text style={{ marginTop: 8, color: C.text2, fontSize: v2.font.size.small, lineHeight: 20, textAlign: 'center', maxWidth: 340 }}>
            {t('봇은 내 PC 에서 일하는 담당 에이전트예요. 서비스 알림을 받아 스스로 조사하고 보고하며, 결정이 필요하면 물어봐요.')}
          </Text>
          <View style={{ flexDirection: 'row', gap: 8, marginTop: 20 }}>
            <Button label={t('새 봇')} variant="primary" onPress={onCreate} />
            <Button label={t('템플릿에서')} variant="secondary" onPress={onTemplates} />
          </View>
        </ReAnimated.View>
      </ScrollView>
    );
  }
  return (
    <ScrollView contentContainerStyle={{ paddingVertical: 6, paddingHorizontal: 6 }}
      refreshControl={<RefreshControl refreshing={refreshing} tintColor={C.text3} onRefresh={async () => { setRefreshing(true); await refreshChannels(); setRefreshing(false); }} />}>
      {st.channels.map((c, i) => {
        const needs = needsYouCount(c.id);
        const a = st.activity[c.id];
        const count = needs || (c.muted ? 0 : c.unreadCount || 0);
        return (
          <ReAnimated.View key={c.id} entering={FadeInDown.duration(180).delay(Math.min(i, 8) * 25)}>
            <PressableRow onPress={() => { haptic.select(); selectChannel(c.id); }} radius={v2.radius.md}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 10, paddingVertical: 10 }}>
              <BotAvatar avatar={c.avatar} size={42} badge={badgeOf(c, a, needs)} ring={C.base} />
              <View style={{ flex: 1, minWidth: 0 }}>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                  <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.body, fontWeight: c.unreadCount || needs ? '600' : '500' }}>{c.name}</Text>
                  <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{ago(c.lastMessageAt || c.createdAt)}</Text>
                </View>
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 2 }}>
                  <Text numberOfLines={1} style={{ flex: 1, color: needs ? C.text2 : C.text3, fontSize: v2.font.size.small }}>{activityLine(c, a, needs)}</Text>
                  {count ? (
                    <View style={{ minWidth: 18, height: 18, paddingHorizontal: 5, borderRadius: 9, alignItems: 'center', justifyContent: 'center', backgroundColor: needs ? C.warn : C.text }}>
                      <Text style={{ color: needs ? '#1a1a1a' : C.base, fontSize: 11, fontWeight: '700' }}>{count > 99 ? '99+' : count}</Text>
                    </View>
                  ) : null}
                </View>
              </View>
            </PressableRow>
          </ReAnimated.View>
        );
      })}
    </ScrollView>
  );
}

// ── 방(홈 채팅) ───────────────────────────────────────────────────────────────
function BotRoom({ ch, say, onSetup, onItem, bottomInset }: { ch: Channel; say: (m: string) => void; onSetup: () => void; onItem: (n: number) => void; bottomInset: number }) {
  const C = v2.colors;
  const st = useChannels();
  const S = useWorkspaceShell();
  const deviceName = useDeviceName();
  const msgs = st.messages[ch.id];
  const act = st.activity[ch.id];
  const [text, setText] = useState('');
  const [refs, setRefs] = useState<number[]>([]);
  const [sending, setSending] = useState(false);
  const [kb, setKb] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const inputRef = useRef<TextInput>(null);
  const atBottom = useRef(true);
  const ast = act ? act.state : ch.agentState;
  const working = ast === 'working';
  const waiting = ast === 'waiting';
  const needs = needsYouCount(ch.id);
  const itemTitle = (n: number) => (st.items[ch.id] || []).find((x) => x.number === n)?.title || '';

  useEffect(() => {
    const a = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillShow' : 'keyboardDidShow', () => setKb(true));
    const b = Keyboard.addListener(Platform.OS === 'ios' ? 'keyboardWillHide' : 'keyboardDidHide', () => setKb(false));
    return () => { a.remove(); b.remove(); };
  }, []);
  useEffect(() => { if (atBottom.current) setTimeout(() => scrollRef.current?.scrollToEnd({ animated: true }), 60); }, [msgs?.length, act?.text]);

  const refMsgs = useMemo(() => (msgs || []).filter((m) => refs.includes(m.id)), [msgs, refs]);
  const send = useCallback(async () => {
    const body = text.trim();
    if (!body || sending) return;
    if (!ch.deviceId || !ch.cwd) { onSetup(); return; }
    haptic.select();
    setSending(true);
    const keep = { text, refs };
    setText(''); setRefs([]);
    atBottom.current = true;
    try {
      const r = await api.sendToAgent(ch.id, body, keep.refs.length ? keep.refs : undefined);
      putMessage(r.message); putChannel(r.channel);
    } catch (e: any) {
      setText(keep.text); setRefs(keep.refs);
      say(errText(e));
      void loadMessages(ch.id);
    } finally { setSending(false); }
  }, [text, refs, sending, ch, onSetup, say]);

  const askBot = useCallback((m: ChannelMessage) => {
    haptic.select();
    setRefs((r) => (r.includes(m.id) ? r : [...r, m.id].slice(-5)));
    if (!text.trim()) setText(t('이 알림 원인을 찾아서 고쳐 줘'));
    setTimeout(() => inputRef.current?.focus(), 80);
  }, [text]);

  const openThread = useCallback(() => {
    if (!ch.threadId) return;
    const w = S.workspaces.find((x: any) => String(x.hostDeviceId) === String(ch.deviceId) && sameCwd(x.localPath, ch.cwd))
      || S.workspaces.find((x: any) => sameCwd(x.localPath, ch.cwd));
    if (!w) { say(t('이 폴더가 워크스페이스에 없어요. PC 에서 대화 탭을 열어 보세요')); return; }
    closeChannels();
    if (S.activeWsId !== w.id) S.setActive(w.id);
    S.openChatThread(w.id, ch.threadId, ch.name);
  }, [S, ch, say]);

  const respond = useCallback(async (m: ChannelMessage, decision: 'allow' | 'deny', answers?: Record<string, string>) => {
    const req = m.meta?.request;
    if (!req) return;
    haptic.select();
    try {
      await api.respondRequest(ch.id, req.id, answers ? { decision: 'answer', answers } : { decision });
      putMessage({ ...m, meta: { ...m.meta, request: { ...req, status: answers ? 'answered' : (decision === 'allow' ? 'allowed' : 'denied') } } });
    } catch (e: any) { say(errText(e)); }
  }, [ch.id, say]);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === 'ios' ? 'padding' : undefined} keyboardVerticalOffset={Platform.OS === 'ios' ? 52 : 0}>
      <ScrollView ref={scrollRef} style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16, gap: 12 }}
        keyboardShouldPersistTaps="handled"
        onScroll={(e) => {
          const { contentOffset, contentSize, layoutMeasurement } = e.nativeEvent;
          atBottom.current = contentOffset.y + layoutMeasurement.height >= contentSize.height - 80;
          if (contentOffset.y < 40 && st.hasMore[ch.id]) void loadOlder(ch.id);
        }}
        scrollEventThrottle={100}
        onContentSizeChange={() => { if (atBottom.current) scrollRef.current?.scrollToEnd({ animated: false }); }}>
        {!msgs ? <View style={{ alignItems: 'center', paddingTop: 40 }}><Spinner size={18} /></View> : null}
        {msgs && !msgs.length ? (
          <View style={{ alignItems: 'center', paddingTop: 48, gap: 8 }}>
            <BotAvatar avatar={ch.avatar} size={52} />
            <Text style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '600' }}>{ch.name}</Text>
            <Text style={{ color: C.text3, fontSize: v2.font.size.small, textAlign: 'center', maxWidth: 300 }}>{ch.description || t('무엇이든 맡겨 보세요')}</Text>
          </View>
        ) : null}
        {(msgs || []).map((m, i, all) => (
          <ReAnimated.View key={m.id} entering={FadeInDown.duration(160)}>
            {i === 0 || dayOf(all[i - 1].createdAt) !== dayOf(m.createdAt) ? <DayDivider iso={m.createdAt} /> : null}
            {m.role === 'event' ? <EventBlock m={m} ch={ch} head={i === 0 || all[i - 1].role !== 'event' || dayOf(all[i - 1].createdAt) !== dayOf(m.createdAt)} picked={refs.includes(m.id)} onAsk={() => askBot(m)} />
              : m.meta?.event === 'created' ? <Line icon={<BotAvatar avatar={ch.avatar} size={16} />} text={t('봇을 만들었어요')} at={m.createdAt} muted />
              : m.role === 'user' ? (m.meta?.auto ? <AutoLine m={m} onItem={onItem} /> : <UserBubble m={m} />)
              : m.role === 'agent' ? (m.meta?.quiet ? <Line icon={<CircleCheck size={15} color={C.text3} strokeWidth={SW} />} text={m.body || t('확인함')} at={m.createdAt} muted />
                : <AgentBlock m={m} ch={ch} itemTitle={itemTitle} onItem={onItem} onThread={ch.threadId === m.threadId ? openThread : undefined} />)
              : m.meta?.event === 'request' ? <RequestCard m={m} onRespond={respond} onOpenThread={openThread} />
              : <Line icon={<View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: m.level === 'error' ? C.error : C.borderControl }} />} text={m.body ? t(m.body) : ''} at={m.createdAt} muted err={m.level === 'error'} />}
          </ReAnimated.View>
        ))}
      </ScrollView>

      {working || waiting ? (
        <ReAnimated.View entering={FadeIn.duration(150)} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 16, paddingVertical: 6 }}>
          <Spinner size={13} />
          <Text numberOfLines={1} style={{ flex: 1, color: C.text3, fontSize: v2.font.size.small }}>{waiting ? t('답을 기다려요') : (act?.text || t('일하는 중'))}</Text>
          {ch.threadId ? <IconButton onPress={openThread} accessibilityLabel={t('대화 열기')} size={30}><MessageSquare size={15} color={C.text2} strokeWidth={SW} /></IconButton> : null}
          {working ? <IconButton onPress={() => { haptic.select(); api.interruptAgent(ch.id).catch((e) => say(errText(e))); }} accessibilityLabel={t('멈추기')} size={30}><Square size={13} color={C.text2} strokeWidth={2.2} /></IconButton> : null}
        </ReAnimated.View>
      ) : null}

      <View style={{ paddingHorizontal: 12, paddingTop: 6, paddingBottom: kb ? 8 : Math.max(bottomInset, 10), backgroundColor: C.base }}>
        {!ch.deviceId || !ch.cwd ? (
          <PressableRow onPress={onSetup} radius={v2.radius.md} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginBottom: 6, backgroundColor: C.elevated }}>
            <Monitor size={15} color={C.text2} strokeWidth={SW} />
            <Text style={{ flex: 1, color: C.text2, fontSize: v2.font.size.small }}>{t('봇이 일할 PC·폴더를 정하세요')}</Text>
            <Text style={{ color: C.text, fontSize: v2.font.size.small, fontWeight: '600' }}>{t('정하기')}</Text>
          </PressableRow>
        ) : null}
        {needs ? (
          <PressableRow onPress={() => onItem(-1)} radius={v2.radius.md} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, marginBottom: 6, backgroundColor: C.elevated }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.warn }} />
            <Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.small }}>{t('결정이 필요한 일 {n}개', { n: needs })}</Text>
            <ChevronRight size={14} color={C.text3} strokeWidth={SW} />
          </PressableRow>
        ) : null}
        {refMsgs.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 6, paddingBottom: 6 }} keyboardShouldPersistTaps="handled">
            {refMsgs.map((m) => (
              <View key={m.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 28, paddingLeft: 9, paddingRight: 3, borderRadius: v2.radius.sm, backgroundColor: C.elevated2, maxWidth: 240 }}>
                {levelColor(m.level) ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: levelColor(m.level) as string }} /> : null}
                <Text numberOfLines={1} style={{ flexShrink: 1, color: C.text2, fontSize: v2.font.size.caption }}>{m.title || m.body || t('알림')}</Text>
                <IconButton onPress={() => setRefs((r) => r.filter((x) => x !== m.id))} accessibilityLabel={t('빼기')} size={24}><X size={12} color={C.textDim} strokeWidth={SW} /></IconButton>
              </View>
            ))}
          </ScrollView>
        ) : null}
        <View style={{ borderRadius: 20, borderWidth: 1, borderColor: C.borderControl, backgroundColor: C.elevated, paddingLeft: 14, paddingRight: 6, paddingTop: 8, paddingBottom: 6 }}>
          <TextInput ref={inputRef} value={text} onChangeText={setText} multiline
            placeholder={ch.cwd ? t('{name}에게 무엇이든 맡기세요', { name: ch.name }) : t('먼저 일할 PC·폴더를 정하세요')} placeholderTextColor={C.textDim}
            style={{ maxHeight: 130, minHeight: 24, paddingTop: 2, paddingBottom: 4, color: C.text, fontSize: v2.font.size.body }} />
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
            <Text numberOfLines={1} style={{ flex: 1, color: C.textDim, fontSize: v2.font.size.caption }}>{runsOnText(ch, deviceName)}</Text>
            <PressableScale onPress={send} disabled={!text.trim() || sending} scaleTo={0.92} accessibilityRole="button" accessibilityLabel={t('보내기')}
              style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: text.trim() && !sending ? C.text : C.elevated2 }}>
              <ArrowUp size={17} color={text.trim() && !sending ? C.base : C.textDim} strokeWidth={2.4} />
            </PressableScale>
          </View>
        </View>
      </View>
    </KeyboardAvoidingView>
  );
}

function Line({ icon, text, at, muted, err, children }: { icon: React.ReactNode; text?: string; at?: string; muted?: boolean; err?: boolean; children?: React.ReactNode }) {
  const C = v2.colors;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: 9 }}>
      <View style={{ width: 16, height: 20, alignItems: 'center', justifyContent: 'center' }}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
        {children || <Text style={{ flexShrink: 1, color: err ? C.error : (muted ? C.text3 : C.text2), fontSize: v2.font.size.small, lineHeight: 20 }}>{text}</Text>}
      </View>
      {at ? <Text style={{ color: C.textDim, fontSize: 11, lineHeight: 20 }}>{clockText(at)}</Text> : null}
    </View>
  );
}

/** 봇이 받은 알림 — 접지 않는다(눌러야 보이고 나갔다 오면 다시 접히던 것, 2026-11-30 지적). 봇이 전하는 말 한 덩어리로 그린다. */
function EventBlock({ m, ch, head, picked, onAsk }: { m: ChannelMessage; ch: Channel; head: boolean; picked: boolean; onAsk: () => void }) {
  const C = v2.colors;
  const col = levelColor(m.level);
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <View style={{ width: 30 }}>{head ? <BotAvatar avatar={ch.avatar} size={30} /> : null}</View>
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        {head ? <Text style={{ color: C.text, fontSize: v2.font.size.small, fontWeight: '600' }}>{ch.name}</Text> : null}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
          {col ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: col }} /> : <BellRing size={12} color={C.text3} strokeWidth={SW} />}
          <Text numberOfLines={1} style={{ flexShrink: 1, color: C.text3, fontSize: v2.font.size.caption }}>{m.source || t('웹훅')}</Text>
          {m.repeatCount > 1 ? <Text style={{ color: C.text3, fontSize: 11 }}>×{m.repeatCount}</Text> : null}
          <Text style={{ color: C.textDim, fontSize: 11 }}>{clockText(m.updatedAt || m.createdAt)}</Text>
        </View>
        {m.title ? <Text selectable style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '600', lineHeight: 21 }}>{m.title}</Text> : null}
        {m.body ? <Text selectable style={{ color: C.text2, fontSize: v2.font.size.small, lineHeight: 20, fontFamily: /\n\s+at |Error|Exception|Traceback/.test(m.body) ? v2.font.mono : v2.font.sans }}>{m.body}</Text> : null}
        {m.fields?.length ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 2 }}>
            {m.fields.map((f, i) => (
              <View key={i} style={{ borderRadius: 5, backgroundColor: C.elevated2, paddingHorizontal: 7, paddingVertical: 3, maxWidth: '100%' }}>
                <Text style={{ fontSize: v2.font.size.caption }}><Text style={{ color: C.textDim }}>{f.label} </Text><Text style={{ color: C.text2 }}>{f.value}</Text></Text>
              </View>
            ))}
          </View>
        ) : null}
        <View style={{ flexDirection: 'row', gap: 6, marginTop: 4 }}>
          <PressableScale onPress={onAsk} scaleTo={0.96} accessibilityRole="button"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 11, borderRadius: 15, borderWidth: 1, borderColor: C.borderControl, backgroundColor: picked ? C.selected : 'transparent' }}>
            {picked ? <Check size={13} color={C.text} strokeWidth={2.2} /> : <Reply size={13} color={C.text2} strokeWidth={SW} />}
            <Text style={{ color: picked ? C.text : C.text2, fontSize: v2.font.size.small }}>{picked ? t('지시에 붙임') : t('이 일 맡기기')}</Text>
          </PressableScale>
          {m.url ? (
            <PressableScale onPress={() => Linking.openURL(m.url as string).catch(() => {})} scaleTo={0.96} accessibilityRole="link"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 30, paddingHorizontal: 11, borderRadius: 15, borderWidth: 1, borderColor: C.borderControl }}>
              <ExternalLink size={13} color={C.text2} strokeWidth={SW} />
              <Text style={{ color: C.text2, fontSize: v2.font.size.small }}>{t('열기')}</Text>
            </PressableScale>
          ) : null}
        </View>
      </View>
    </View>
  );
}
function dayOf(iso: string): string { const d = new Date(iso); return isNaN(d.getTime()) ? '' : d.toDateString(); }
function DayDivider({ iso }: { iso: string }) {
  const C = v2.colors;
  const d = new Date(iso);
  const label = d.toDateString() === new Date().toDateString() ? t('오늘') : `${d.getFullYear()}. ${d.getMonth() + 1}. ${d.getDate()}.`;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 12 }}>
      <View style={{ flex: 1, height: 1, backgroundColor: C.border }} />
      <Text style={{ color: C.textDim, fontSize: 11 }}>{label}</Text>
      <View style={{ flex: 1, height: 1, backgroundColor: C.border }} />
    </View>
  );
}

function ItemChip({ n, title, onPress }: { n: number; title?: string; onPress: () => void }) {
  const C = v2.colors;
  return (
    <PressableScale onPress={onPress} scaleTo={0.95} accessibilityRole="button"
      style={{ flexDirection: 'row', alignItems: 'center', gap: 4, height: 22, paddingHorizontal: 7, borderRadius: 6, borderWidth: 1, borderColor: C.borderControl, backgroundColor: C.elevated, maxWidth: 240 }}>
      <Text numberOfLines={1} style={{ color: C.text2, fontSize: v2.font.size.caption }}>#{n}{title ? ` ${title}` : ''}</Text>
    </PressableScale>
  );
}
function AutoLine({ m, onItem }: { m: ChannelMessage; onItem: (n: number) => void }) {
  const C = v2.colors;
  const a = m.meta?.auto || {};
  if (a.kind === 'item') {
    return (
      <Line icon={<Reply size={15} color={C.text3} strokeWidth={SW} />} at={m.createdAt}>
        <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('할 일에 답함')}</Text>
        <ItemChip n={a.number} onPress={() => onItem(a.number)} />
      </Line>
    );
  }
  const Ic = a.kind === 'schedule' ? CalendarClock : Zap;
  return (
    <Line icon={<Ic size={15} color={C.text3} strokeWidth={SW} />} at={m.createdAt}>
      <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{a.kind === 'schedule' ? t('예약') : t('자동 착수')}</Text>
      <Text style={{ color: C.textDim, fontSize: v2.font.size.small }}>·</Text>
      <Text numberOfLines={1} style={{ flexShrink: 1, color: C.text2, fontSize: v2.font.size.small }}>{a.name || ''}</Text>
    </Line>
  );
}

function UserBubble({ m }: { m: ChannelMessage }) {
  const C = v2.colors;
  const n = m.meta?.refs?.length || 0;
  return (
    <View style={{ alignItems: 'flex-end' }}>
      <View style={{ maxWidth: '84%', borderRadius: 18, paddingHorizontal: 13, paddingVertical: 9, backgroundColor: C.elevated2 }}>
        <Text selectable style={{ color: C.text, fontSize: v2.font.size.body, lineHeight: 21 }}>{m.body}</Text>
      </View>
      {n ? <Text style={{ marginTop: 3, marginRight: 4, color: C.textDim, fontSize: v2.font.size.caption }}>{t('알림 {n}개와 함께', { n })}</Text> : null}
    </View>
  );
}

function AgentBlock({ m, ch, itemTitle, onItem, onThread }: { m: ChannelMessage; ch: Channel; itemTitle: (n: number) => string; onItem: (n: number) => void; onThread?: () => void }) {
  const C = v2.colors;
  const tools = m.meta?.tools || 0;
  const items: number[] = m.meta?.items || [];
  return (
    <View style={{ flexDirection: 'row', gap: 10 }}>
      <BotAvatar avatar={ch.avatar} size={30} />
      <View style={{ flex: 1, minWidth: 0, gap: 5 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text style={{ color: m.level === 'error' ? C.error : C.text, fontSize: v2.font.size.small, fontWeight: '600' }}>{ch.name}</Text>
        <Text style={{ color: C.textDim, fontSize: 11 }}>{clockText(m.createdAt)}</Text>
      </View>
      {tools ? (
        <PressableRow onPress={onThread} disabled={!onThread} minHeight={0} radius={v2.radius.sm} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 3 }}>
          <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('도구 {n}번 사용', { n: tools })}</Text>
          {onThread ? <ChevronRight size={13} color={C.text3} strokeWidth={SW} /> : null}
        </PressableRow>
      ) : null}
      <ChatMarkdown text={m.body || ''} />
      {items.map((n) => (
        <Line key={n} icon={<View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.warn }} />}>
          <Text style={{ color: C.text2, fontSize: v2.font.size.small }}>{t('결정을 물었어요')}</Text>
          <ItemChip n={n} title={itemTitle(n)} onPress={() => onItem(n)} />
        </Line>
      ))}
      </View>
    </View>
  );
}

function RequestCard({ m, onRespond, onOpenThread }: {
  m: ChannelMessage; onRespond: (m: ChannelMessage, d: 'allow' | 'deny', answers?: Record<string, string>) => void; onOpenThread: () => void;
}) {
  const C = v2.colors;
  const req = m.meta?.request;
  if (!req) return null;
  const pending = req.status === 'pending';
  const q = req.kind === 'question' && req.questions && req.questions.length === 1 ? req.questions[0] : null;
  const doneText = ({ allowed: '허용함', denied: '거절함', answered: '답함', expired: '만료됨' } as Record<string, string>)[req.status] || '처리됨';
  return (
    <View style={{ borderRadius: v2.radius.lg, borderWidth: 1, borderColor: pending ? C.borderControl : C.border, backgroundColor: C.elevated, padding: 12 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7 }}>
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: pending ? C.warn : C.textDim }} />
        <Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.small, fontWeight: '600' }}>{t(m.title || '승인을 기다려요')}</Text>
        <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{pending ? clockText(m.createdAt) : t(doneText)}</Text>
      </View>
      {req.tool ? <Text style={{ marginTop: 6, color: C.text3, fontSize: v2.font.size.caption }}>{req.tool}</Text> : null}
      {req.summary ? <Text selectable numberOfLines={8} style={{ marginTop: 3, color: C.text2, fontSize: v2.font.size.small, lineHeight: 19, fontFamily: req.kind === 'permission' ? v2.font.mono : v2.font.sans }}>{req.summary}</Text> : null}
      {q ? <Text style={{ marginTop: 4, color: C.text, fontSize: v2.font.size.small }}>{q.question}</Text> : null}
      {pending ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginTop: 10 }}>
          {q && q.options && q.options.length ? q.options.slice(0, 4).map((o) => (
            <Button key={o.label} label={o.label} size="sm" variant="secondary" onPress={() => onRespond(m, 'allow', { [q.question]: o.label })} />
          )) : req.kind === 'question' ? (
            <Button label={t('대화에서 답하기')} size="sm" variant="secondary" onPress={onOpenThread} />
          ) : (
            <>
              <Button label={t('허용')} size="sm" variant="primary" onPress={() => onRespond(m, 'allow')} />
              <Button label={t('거절')} size="sm" variant="secondary" onPress={() => onRespond(m, 'deny')} />
              <Button label={t('자세히')} size="sm" variant="ghost" onPress={onOpenThread} />
            </>
          )}
        </View>
      ) : null}
    </View>
  );
}

// ── 패널 시트(홈·자동화·연결) ──────────────────────────────────────────────────
function PanelSheet({ ch, tab, item, onTab, onClose, say, runsOn, onSettings }: {
  ch: Channel; tab: PanelTab; item: number | null; onTab: (t: PanelTab) => void; onClose: () => void; say: (m: string) => void; runsOn: string; onSettings: () => void;
}) {
  const C = v2.colors;
  const [visible, setVisible] = useState(true);
  const close = () => { setVisible(false); setTimeout(onClose, 220); };
  const needs = needsYouCount(ch.id);
  const tabs: [PanelTab, string, React.ComponentType<any>, number][] = [['home', t('홈'), House, needs], ['auto', t('자동화'), CalendarClock, 0], ['files', t('파일'), Folder, 0], ['connect', t('연결'), Plug, 0]];
  return (
    <Sheet visible={visible} onClose={close} title={ch.name} maxHeightPct={0.9}>
      <View style={{ flexDirection: 'row', gap: 4, paddingBottom: 6, borderBottomWidth: 1, borderBottomColor: C.border }}>
        {tabs.map(([k, label, Ic, n]) => (
          <PressableScale key={k} onPress={() => { haptic.select(); onTab(k); }} scaleTo={0.96} accessibilityRole="tab"
            style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 32, paddingHorizontal: 11, borderRadius: v2.radius.sm, backgroundColor: tab === k ? C.selected : 'transparent' }}>
            <Ic size={14} color={tab === k ? C.text : C.text3} strokeWidth={SW} />
            <Text style={{ color: tab === k ? C.text : C.text2, fontSize: v2.font.size.small, fontWeight: tab === k ? '600' : '400' }}>{label}</Text>
            {n ? <View style={{ minWidth: 16, height: 16, paddingHorizontal: 4, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: C.warn }}><Text style={{ color: '#1a1a1a', fontSize: 10, fontWeight: '700' }}>{n}</Text></View> : null}
          </PressableScale>
        ))}
      </View>
      <View style={{ flexShrink: 1, minHeight: 280, marginHorizontal: -14 }}>
        {tab === 'home' ? <BotHome ch={ch} say={say} runsOn={runsOn} onSettings={onSettings} initialItem={item != null && item > 0 ? item : null} />
          : tab === 'auto' ? <AutomationsPane ch={ch} say={say} /> : tab === 'files' ? <BotFiles ch={ch} /> : <ConnectPane ch={ch} say={say} />}
      </View>
    </Sheet>
  );
}

// ── 새 봇 · 템플릿 · 설정 ──────────────────────────────────────────────────────
function PicturePicker({ value, onChange }: { value: string; onChange: (a: string) => void }) {
  const C = v2.colors;
  return (
    <ReAnimated.View entering={FadeIn.duration(140)} style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, padding: 10, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.base }}>
      {MASCOTS.map((a) => (
        <PressableScale key={a} onPress={() => { haptic.select(); onChange(a); }} scaleTo={0.9} accessibilityRole="button"
          style={{ padding: 2, borderRadius: 24, borderWidth: 2, borderColor: value === a ? C.text2 : 'transparent' }}>
          <BotAvatar avatar={a} size={40} />
        </PressableScale>
      ))}
    </ReAnimated.View>
  );
}
function NameHead({ avatar, name, onName, onPicture, autoFocus }: { avatar: string; name: string; onName: (v: string) => void; onPicture: () => void; autoFocus?: boolean }) {
  const C = v2.colors;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
      <PressableScale onPress={onPicture} scaleTo={0.94} accessibilityRole="button" accessibilityLabel={t('프로필 바꾸기')}>
        <BotAvatar avatar={avatar} size={58} />
        <View style={{ position: 'absolute', right: -2, bottom: -2, width: 22, height: 22, borderRadius: 11, alignItems: 'center', justifyContent: 'center', backgroundColor: C.elevated2, borderWidth: 2, borderColor: C.elevated }}>
          <Pencil size={11} color={C.text2} strokeWidth={2} />
        </View>
      </PressableScale>
      <TextInput value={name} onChangeText={onName} maxLength={60} placeholder={t('이름')} placeholderTextColor={C.textDim} autoFocus={autoFocus} autoCorrect={false}
        style={{ flex: 1, color: C.text, fontSize: 22, fontWeight: '600', paddingVertical: 6 }} />
    </View>
  );
}
const BOT_AGENTS = ['claude', 'codex', 'local'];
const botAgentLabel = (a: string) => (a === 'local' ? t('로컬 모델') : a === 'codex' ? 'Codex' : 'Claude');
function useRunsOn(init: { deviceId: number | null; cwd: string | null; mode: AgentMode; agent?: string; model?: string | null }) {
  const S = useWorkspaceShell();
  const pcs = S.pcDevices().filter((d: any) => d.runnerKind !== 'cloud');
  const [deviceId, setDeviceId] = useState<number | null>(init.deviceId);
  const [cwd, setCwd] = useState<string | null>(init.cwd);
  const [mode, setMode] = useState<AgentMode>(init.mode);
  // 어떤 AI 로 일할지 — 그 PC 에 있는 것 중에서(Claude·Codex·로컬 모델 › 받아 둔 모델)
  const [agent, setAgent] = useState<string>(init.agent || 'claude');
  const [model, setModel] = useState<string | null>(init.model || null);
  const [agList, setAgList] = useState<DaemonAgent[] | null>(null);
  useEffect(() => {
    if (!deviceId) { setAgList(null); return; }
    let alive = true;
    daemonService.listAgents(deviceId, false).then((r) => { if (alive) setAgList(r.agents.filter((a) => a.installed && BOT_AGENTS.includes(a.id))); }).catch(() => { if (alive) setAgList(null); });
    return () => { alive = false; };
  }, [deviceId]);
  const agOpts = (agList && agList.length ? agList.map((a) => a.id) : BOT_AGENTS).map((v) => ({ v, label: botAgentLabel(v) }));
  if (!agOpts.some((o) => o.v === agent)) agOpts.unshift({ v: agent, label: botAgentLabel(agent) });
  const agModels = ((agList || []).find((a) => a.id === agent)?.models) || [];
  const modelOpts: { v: string | null; label: string; sub?: string }[] = [...(agent === 'local' ? [] : [{ v: null, label: t('기본 모델') }]),
    ...(model && !agModels.some((m) => m.id === model) ? [{ v: model, label: model.replace(/^local:/, '').replace(/:latest$/, '') }] : []),
    ...agModels.map((m) => ({ v: m.id as string | null, label: m.label, sub: m.hint }))];
  //  로컬 모델은 '기본' 이 없다 — 받아 둔 첫 모델을 미리 고른다
  useEffect(() => { if (agent === 'local' && !model && agModels[0]) setModel(agModels[0].id); }, [agent, agList]); // eslint-disable-line react-hooks/exhaustive-deps
  const folders = useMemo(() => (deviceId ? S.workspacesForDevice(String(deviceId)) : [])
    .filter((w: any) => w.localPath && !/(^|\/)\.codingpt\//.test(w.localPath))
    .map((w: any) => ({ cwd: String(w.localPath), name: S.wsDisplayName(w) as string }))
    .filter((x: any, i: number, a: any[]) => a.findIndex((y) => y.cwd === x.cwd) === i), [S, deviceId]);
  //  새로 고른 PC 면 첫 폴더를 미리 고른다(기존 봇의 폴더는 그대로 둔다)
  useEffect(() => { if (deviceId && !cwd && folders.length) setCwd(folders[0].cwd); }, [folders]); // eslint-disable-line react-hooks/exhaustive-deps
  const cur = cwd ? (folders.find((f: any) => sameCwd(f.cwd, cwd))?.cwd ?? cwd) : null;
  const folderOpts: { v: string | null; label: string; sub?: string }[] = folders.map((f: any) => ({ v: f.cwd, label: f.name, sub: f.cwd }));
  if (cur && !folderOpts.some((o) => o.v === cur)) folderOpts.unshift({ v: cur, label: cur.split('/').pop() || cur, sub: cur });
  if (!folderOpts.length) folderOpts.push({ v: null, label: t('워크스페이스가 없어요') });
  const stale = deviceId != null && !pcs.some((d: any) => Number(d.id) === deviceId);
  const C = v2.colors;
  const node = (
    <View style={{ gap: 6 }}>
      <Text style={{ color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>{t('실행 위치')}</Text>
      <SelectRow<number | null> label={t('PC')} value={deviceId} onChange={(v) => { setDeviceId(v); setCwd(null); }}
        options={[{ v: null, label: t('정하지 않음 — 알림만 받기') }, ...(stale ? [{ v: deviceId, label: t('연결이 끊긴 PC') }] : []),
          ...pcs.map((d: any) => ({ v: Number(d.id), label: String(d.name), sub: d.online ? t('연결됨') : t('꺼져 있음') }))]} />
      <SelectRow<string | null> label={t('폴더')} value={cur} disabled={!deviceId} onChange={setCwd} options={folderOpts} />
      <SelectRow<string> label={t('권한')} value={mode} disabled={!deviceId} onChange={(v) => setMode(v as AgentMode)} options={MODE_OPTS.map((o) => ({ v: o.v, label: t(o.label), sub: t(o.sub) }))} />
      <SelectRow<string> label={t('에이전트')} value={agent} disabled={!deviceId} onChange={(v) => { setAgent(v); setModel(null); }} options={agOpts} />
      {modelOpts.length ? <SelectRow<string | null> label={t('모델')} value={model} disabled={!deviceId} onChange={setModel} options={modelOpts} /> : null}
    </View>
  );
  return { deviceId, cwd: deviceId ? cur : null, mode, agent, model, node };
}

function CreateSheet({ tpl, onClose, onCreated, onTemplates, say }: { tpl: BotTemplate | null; onClose: () => void; onCreated: (c: Channel) => void; onTemplates: () => void; say: (m: string) => void }) {
  const C = v2.colors;
  const S = useWorkspaceShell();
  const pcs = S.pcDevices().filter((d: any) => d.runnerKind !== 'cloud');
  const [visible, setVisible] = useState(true);
  const [avatar, setAvatar] = useState<string>(() => MASCOTS[Math.floor(Math.random() * MASCOTS.length)]);
  const [pick, setPick] = useState(false);
  const [name, setName] = useState(tpl ? t(tpl.name) : '');
  const [purpose, setPurpose] = useState(tpl ? t(tpl.line) : '');
  const [busy, setBusy] = useState(false);
  const runs = useRunsOn({ deviceId: pcs.length ? Number(S.resolvedDeviceId() || pcs[0].id) : null, cwd: null, mode: 'default' });
  const close = () => { setVisible(false); setTimeout(onClose, 220); };
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone; } catch (_) { return undefined; } })();
    try {
      const r = await api.createBot({ name: name.trim(), description: purpose.trim() || null, avatar, deviceId: runs.deviceId, cwd: cwdToWire(runs.cwd), agentMode: runs.mode, ...(runs.deviceId ? { agent: runs.agent, agentModel: runs.model } : {}), ...(tpl ? { template: tpl.id, tz } : {}) } as any);
      putChannel(r.channel); setVisible(false); setTimeout(() => onCreated(r.channel), 220);
    } catch (e: any) { say(errText(e)); } finally { setBusy(false); }
  };
  return (
    <Sheet visible={visible} onClose={close} title={t('새 봇')} maxHeightPct={0.94}>
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
        <NameHead avatar={avatar} name={name} onName={setName} onPicture={() => setPick((x) => !x)} autoFocus={!tpl} />
        {pick ? <PicturePicker value={avatar} onChange={(a) => { setAvatar(a); setPick(false); }} /> : null}
        <TextInput value={purpose} onChangeText={setPurpose} multiline maxLength={300} placeholderTextColor={C.textDim}
          placeholder={t('무슨 일을 맡길까요? 예: 결제 서버 오류가 오면 원인을 찾아 보고')}
          style={{ minHeight: 60, padding: 12, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.borderControl, color: C.text, fontSize: v2.font.size.small, backgroundColor: C.base, textAlignVertical: 'top' }} />
        {tpl ? (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', gap: 6 }}>
            <LayoutTemplate size={13} color={C.text3} strokeWidth={SW} />
            <Text style={{ color: C.text2, fontSize: v2.font.size.caption }}>{t(tpl.name)}</Text>
            {[...tpl.events, ...tpl.schedules].map((x) => (
              <View key={x} style={{ paddingHorizontal: 7, paddingVertical: 2, borderRadius: 8, backgroundColor: C.elevated2 }}><Text style={{ color: C.text3, fontSize: 11 }}>{t(x)}</Text></View>
            ))}
          </View>
        ) : null}
        {runs.node}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
          {!tpl ? <Button label={t('템플릿')} variant="ghost" onPress={onTemplates} /> : null}
          <View style={{ flex: 1 }} />
          <Button label={t('만들기')} variant="primary" busy={busy} disabled={!name.trim()} onPress={save} />
        </View>
      </ScrollView>
    </Sheet>
  );
}

function TemplatesSheet({ onClose, onPick }: { onClose: () => void; onPick: (tp: BotTemplate) => void }) {
  const C = v2.colors;
  const [visible, setVisible] = useState(true);
  const [list, setList] = useState<BotTemplate[] | null>(null);
  useEffect(() => { api.botTemplates().then((r) => setList(r.templates || [])).catch(() => setList([])); }, []);
  const close = () => { setVisible(false); setTimeout(onClose, 220); };
  return (
    <Sheet visible={visible} onClose={close} title={t('템플릿')} maxHeightPct={0.9}>
      <ScrollView style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 8, paddingBottom: 8 }}>
        {!list ? <View style={{ alignItems: 'center', padding: 20 }}><Spinner size={16} /></View> : null}
        {(list || []).map((tp) => (
          <PressableRow key={tp.id} onPress={() => { haptic.select(); setVisible(false); setTimeout(() => onPick(tp), 200); }} radius={v2.radius.md} minHeight={0}
            style={{ padding: 13, gap: 4, borderWidth: 1, borderColor: C.border, backgroundColor: C.base }}>
            <Text style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '600' }}>{t(tp.name)}</Text>
            <Text style={{ color: C.text2, fontSize: v2.font.size.small, lineHeight: 19 }}>{t(tp.line)}</Text>
            <Text style={{ color: C.text3, fontSize: v2.font.size.caption }}>{[...tp.events, ...tp.schedules].map((x) => t(x)).join(' · ') || t('직접 시킬 때만 일해요')}</Text>
          </PressableRow>
        ))}
      </ScrollView>
    </Sheet>
  );
}

function SettingsSheet({ ch, onClose, say }: { ch: Channel | null; onClose: () => void; say: (m: string) => void }) {
  const C = v2.colors;
  const [visible, setVisible] = useState(true);
  const [avatar, setAvatar] = useState<string>(ch?.avatar || MASCOTS[0]);
  const [pick, setPick] = useState(false);
  const [name, setName] = useState(ch?.name || '');
  const [purpose, setPurpose] = useState(ch?.description || '');
  const [worktree, setWorktree] = useState(!!ch?.useWorktree);
  const [muted, setMuted] = useState(!!ch?.muted);
  const [page, setPage] = useState<'root' | 'auto' | 'connect'>('root');
  const [soul, setSoul] = useState(ch?.soul || '');
  const [memory, setMemory] = useState(ch?.memory || '');
  const [busy, setBusy] = useState(false);
  const runs = useRunsOn({ deviceId: ch?.deviceId ?? null, cwd: ch?.cwd ?? null, mode: (ch?.agentMode as AgentMode) || 'default', agent: ch?.agent || 'claude', model: ch?.agentModel ?? null });
  const close = () => { setVisible(false); setTimeout(onClose, 220); };
  if (!ch) return null;
  const save = async () => {
    if (!name.trim() || busy) return;
    setBusy(true);
    try {
      const r = await api.updateBot(ch.id, {
        name: name.trim(), description: purpose.trim() || null, avatar, agentMode: runs.mode,
        ...(runs.deviceId ? { agent: runs.agent, agentModel: runs.model } : {}),
        //  실행 위치는 바뀌었을 때만 보낸다 — 이어 가던 대화를 괜히 끊지 않고, 연결이 바뀐 PC 때문에 다른 값 저장이 막히지 않는다
        ...(runs.deviceId !== ch.deviceId || !sameCwd(runs.cwd, ch.cwd) ? { deviceId: runs.deviceId, cwd: cwdToWire(runs.cwd) } : {}),
        useWorktree: worktree, muted, soul: soul.trim() || null, memory: memory.trim() || null,
      } as any);
      putChannel(r.channel); say(t('저장했어요')); close();
    } catch (e: any) { say(errText(e)); } finally { setBusy(false); }
  };
  const remove = () => {
    showAppAlert({ title: t('이 봇을 지울까요?'), message: t('웹훅 URL 도 더 이상 받지 않아요. 대화·할 일·자동화도 함께 지워져요.'), buttons: [
      { text: t('지우기'), style: 'destructive', onPress: () => { api.deleteChannel(ch.id).then(() => { dropChannel(ch.id); close(); }).catch((e) => say(errText(e))); } },
      { text: t('취소'), style: 'cancel' }] });
  };
  const toggleRow = (label: string, sub: string, value: boolean, on: (v: boolean) => void) => (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: C.text, fontSize: v2.font.size.small }}>{label}</Text>
        <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{sub}</Text>
      </View>
      <Toggle value={value} onValueChange={on} accessibilityLabel={label} />
    </View>
  );
  const link = (label: string, Ic: React.ComponentType<any>, onPress: () => void) => (
    <PressableRow onPress={onPress} radius={v2.radius.md} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12, borderWidth: 1, borderColor: C.border }}>
      <Ic size={15} color={C.text2} strokeWidth={SW} />
      <Text style={{ flex: 1, color: C.text, fontSize: v2.font.size.small }}>{label}</Text>
      <ChevronRight size={14} color={C.text3} strokeWidth={SW} />
    </PressableRow>
  );
  return (
    <Sheet visible={visible} onClose={page === 'root' ? close : () => setPage('root')} title={page === 'root' ? t('봇 설정') : undefined} maxHeightPct={0.94}
      header={page === 'root' ? undefined : (
        <PressableRow onPress={() => setPage('root')} minHeight={34} radius={v2.radius.sm} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 6 }}>
          <ChevronLeft size={19} color={C.text2} strokeWidth={SW} />
          <Text style={{ color: C.text, fontSize: v2.font.size.h2, fontWeight: '600' }}>{page === 'auto' ? t('자동화') : t('연결 — 웹훅·MCP')}</Text>
        </PressableRow>
      )}>
      {page !== 'root' ? (
        <View style={{ flexShrink: 1, marginHorizontal: -14 }}>{page === 'auto' ? <AutomationsPane ch={ch} say={say} /> : <ConnectPane ch={ch} say={say} />}</View>
      ) : (
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>
        <NameHead avatar={avatar} name={name} onName={setName} onPicture={() => setPick((x) => !x)} />
        {pick ? <PicturePicker value={avatar} onChange={(a) => { setAvatar(a); setPick(false); }} /> : null}
        <TextInput value={purpose} onChangeText={setPurpose} multiline maxLength={300} placeholder={t('무슨 일을 맡길까요?')} placeholderTextColor={C.textDim}
          style={{ minHeight: 56, padding: 12, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.borderControl, color: C.text, fontSize: v2.font.size.small, backgroundColor: C.base, textAlignVertical: 'top' }} />
        <SoulMemoryBlock soul={soul} memory={memory} onSoul={setSoul} onMemory={setMemory} />
        {runs.node}
        {toggleRow(t('새 브랜치에서 작업'), t('지금 작업 중인 폴더를 건드리지 않아요(git 저장소만)'), worktree, setWorktree)}
        {toggleRow(t('푸시 끄기'), t('알림은 쌓이고 폰은 울리지 않아요'), muted, setMuted)}
        <View style={{ gap: 6 }}>
          {link(t('자동화'), CalendarClock, () => setPage('auto'))}
          {link(t('연결 — 웹훅·MCP'), Plug, () => setPage('connect'))}
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, marginTop: 6 }}>
          <Button label={t('봇 지우기')} variant="ghost" onPress={remove} />
          <View style={{ flex: 1 }} />
          <Button label={t('저장')} variant="primary" busy={busy} disabled={!name.trim()} onPress={save} />
        </View>
      </ScrollView>
      )}
    </Sheet>
  );
}
