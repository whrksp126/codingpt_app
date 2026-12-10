// BotPanes — 봇 화면의 조각들(2026-11-27 참고 앱 Bots 구조 1:1, 참고 앱 mobile/src/bots 참조).
//  · BotAvatar        : 마스코트 얼굴 + 상태 배지(working 고리·needs 주황·error 빨강)
//  · BotHome          : 오른쪽 패널 "홈" — 봇 머리(얼굴·목적·실행 위치) + 결정 필요 카드 + 진행/대기/계획/끝난 일, 할 일 상세
//  · AutomationsPane  : 자동화 목록(알림 착수·예약) + 편집 시트
//  · ConnectPane      : 웹훅 받기(주소·안내문·서명) + 공식 MCP(PC 의 claude)
//  · SoulMemoryBlock  : 설정 시트의 성격·기억
//  · SelectRow        : 드롭다운 한 줄(눌러 펼치면 고르기) — 목록을 통째로 늘어놓지 않는다(사용자 지적 2026-11-27)
// 색 규율: 상태 신호(결정 필요=주황 점, 실패=빨강)만 색. 나머지는 무채색 명암.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, ScrollView, TextInput, Linking, Clipboard, Image } from 'react-native';
import ReAnimated, { FadeIn, FadeInDown, useAnimatedStyle, useSharedValue, withRepeat, withTiming, Easing } from 'react-native-reanimated';
import {
  ArrowLeft, ChevronDown, ChevronRight, Check, Copy, Play, Trash2, CalendarClock, Zap, Plus, Webhook, Plug,
  CircleCheck, CircleDashed, LoaderCircle, Monitor, ExternalLink, Pencil, User, Bot,
} from 'lucide-react-native';
import { v2 } from '../../theme/v2Tokens';
import { PressableRow, IconButton, Button, PressableScale, Toggle } from '../../components/ui';
import { showAppAlert } from '../../components/AppAlert';
import { haptic } from '../../animations/haptics';
import * as i18n from '../../i18n/index.ts';
import ChatMarkdown from '../chat/ChatMarkdown';
import * as api from '../../services/channelService';
import daemonService from '../../services/daemonService';
import type { Channel, BotItem, BotAutomation, ItemStatus, ChannelLevel, McpCatalogEntry, McpServer } from '../../services/channelService';
import { useChannels, putItem, putAutomation, dropAutomation, loadItems, loadAutomations, putChannel } from './channelStore';
import OutsideBlock from './OutsideBlock';
import { avatarSource } from './mascots';

const t = i18n.t;
const SW = 1.8;
const STATUS_TEXT: Record<ItemStatus, string> = { needs_you: '결정 필요', in_progress: '진행 중', waiting: '기다리는 중', planned: '계획', done: '완료', canceled: '취소' };
const OPEN: ItemStatus[] = ['needs_you', 'in_progress', 'waiting', 'planned'];
const SECTIONS: [ItemStatus, string][] = [['in_progress', '진행 중'], ['waiting', '기다리는 중'], ['planned', '다음에 할 일']];
const DAY_TEXT = ['일', '월', '화', '수', '목', '금', '토'];
const PROVIDERS = [{ v: '', label: '전부' }, { v: 'github', label: 'GitHub' }, { v: 'linear', label: 'Linear' }, { v: 'sentry', label: 'Sentry' }, { v: 'vercel', label: 'Vercel' }];
const MIN_LEVELS: { v: ChannelLevel; label: string }[] = [{ v: 'info', label: '전부' }, { v: 'warning', label: '경고 이상' }, { v: 'error', label: '오류 이상' }, { v: 'critical', label: '긴급만' }];
export const MODE_OPTS = [
  { v: 'default', label: '매번 승인', sub: '파일 수정·명령 실행마다 물어봐요' },
  { v: 'acceptEdits', label: '수정은 자동', sub: '파일 수정은 바로, 명령 실행은 물어봐요' },
  { v: 'auto', label: '자동', sub: '알아서 진행하고 위험해 보이는 일만 막거나 물어봐요' },
  { v: 'bypassPermissions', label: '전부 자동', sub: '아무것도 묻지 않고 모두 실행해요 — 믿는 일에만' },
  { v: 'plan', label: '계획만', sub: '고치지 않고 계획만 세워요' },
];
const ERR: Record<string, string> = {
  DAEMON_OFFLINE: 'PC 가 꺼져 있거나 CodingPT 가 연결되어 있지 않아요', NO_WORKSPACE: '봇이 일할 PC·폴더를 먼저 정하세요',
  AGENT_UNAVAILABLE: '이 PC 에서 claude 를 찾지 못했어요', TIMEOUT: 'PC 응답이 늦어요. 잠시 뒤 다시 해 보세요',
  LOGIN_NOT_FOUND: '로그인이 만료됐어요. 다시 시작하세요', BAD_REQUEST: '입력을 확인해 주세요',
  DEVICE_NOT_FOUND: '연결이 끊긴 PC 예요. 봇이 일할 PC 를 다시 고르세요',
};
export const errText = (e: any) => t((e?.code !== 'BAD_REQUEST' && ERR[String(e?.code || '')]) || (e?.message && /[가-힣]/.test(e.message) ? e.message : ERR[String(e?.code || '')] || '문제가 생겼어요. 다시 시도해 주세요'));

export function clockText(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso); if (isNaN(d.getTime())) return '';
  const hh = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  return d.toDateString() === new Date().toDateString() ? hh : `${d.getMonth() + 1}/${d.getDate()} ${hh}`;
}
export function scheduleText(s: BotAutomation['schedule']): string {
  if (!s) return '';
  const d = [...s.days].sort();
  const days = d.length === 7 ? t('매일') : d.join(',') === '1,2,3,4,5' ? t('평일') : d.join(',') === '0,6' ? t('주말') : d.map((x) => t(DAY_TEXT[x])).join('·');
  return `${days} ${s.time}`;
}
function eventText(f: BotAutomation['filter']): string {
  const lv = MIN_LEVELS.find((x) => x.v === (f?.minLevel || 'error'));
  const pv = PROVIDERS.find((x) => x.v === (f?.provider || ''));
  return [t('알림이 오면'), lv ? t(lv.label) : '', pv && pv.v ? pv.label : ''].filter(Boolean).join(' · ');
}
export function runsOnText(ch: Channel, deviceName: (id: number) => string | null): string {
  if (!ch.deviceId || !ch.cwd) return t('일할 곳을 정하지 않았어요');
  const mode = MODE_OPTS.find((m) => m.v === ch.agentMode) || MODE_OPTS[0];
  return [deviceName(ch.deviceId) || t('연결이 끊긴 PC'), ch.cwd.split('/').pop(), botAgentText(ch), t(mode.label)].join(' · ');
}
/** 봇이 쓰는 AI — 'Claude' · 'Codex · gpt-5.5' · '로컬 모델 · qwen4' */
function botAgentText(ch: Channel): string {
  const a = ch.agent || 'claude';
  const nm = a === 'local' ? t('로컬 모델') : a === 'codex' ? 'Codex' : 'Claude';
  const md = ch.agentModel ? String(ch.agentModel).replace(/^local:/, '').replace(/:latest$/, '') : '';
  return md ? `${nm} · ${md}` : nm;
}

// ── 얼굴 ─────────────────────────────────────────────────────────────────────
export function Spinner({ size = 12, color }: { size?: number; color?: string }) {
  const r = useSharedValue(0);
  useEffect(() => { r.value = withRepeat(withTiming(360, { duration: 900, easing: Easing.linear }), -1); }, [r]);
  const st = useAnimatedStyle(() => ({ transform: [{ rotate: `${r.value}deg` }] }));
  return <ReAnimated.View style={st}><LoaderCircle size={size} color={color || v2.colors.text3} strokeWidth={2.4} /></ReAnimated.View>;
}
export type Badge = 'working' | 'needs' | 'error' | null;
export function BotAvatar({ avatar, size = 28, badge = null, ring }: { avatar?: string | null; size?: number; badge?: Badge; ring?: string }) {
  const C = v2.colors;
  const b = Math.max(9, Math.round(size * 0.32));
  return (
    <View style={{ width: size, height: size }}>
      <Image source={avatarSource(avatar)} style={{ width: size, height: size, borderRadius: size / 2, backgroundColor: C.elevated2 }} />
      {badge ? (
        <View style={{ position: 'absolute', right: -1, bottom: -1, width: b + 4, height: b + 4, borderRadius: (b + 4) / 2, alignItems: 'center', justifyContent: 'center', backgroundColor: ring || C.surface }}>
          {badge === 'working' ? <Spinner size={b} color={C.text2} /> : <View style={{ width: b, height: b, borderRadius: b / 2, backgroundColor: badge === 'needs' ? C.warn : C.error }} />}
        </View>
      ) : null}
    </View>
  );
}

// ── 드롭다운 한 줄 ─────────────────────────────────────────────────────────────
export function SelectRow<T extends string | number | null>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: { v: T; label: string; sub?: string }[]; onChange: (v: T) => void; disabled?: boolean;
}) {
  const C = v2.colors;
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.v === value);
  return (
    <View style={{ borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.borderControl, backgroundColor: C.base, opacity: disabled ? 0.45 : 1, overflow: 'hidden' }}>
      <PressableRow onPress={disabled ? undefined : () => { haptic.select(); setOpen((x) => !x); }} disabled={disabled} radius={0}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, minHeight: 44 }}>
        <Text style={{ width: 54, color: C.text3, fontSize: v2.font.size.small }}>{label}</Text>
        <Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.body }}>{cur ? cur.label : '—'}</Text>
        {open ? <ChevronDown size={15} color={C.text3} strokeWidth={SW} /> : <ChevronRight size={15} color={C.text3} strokeWidth={SW} />}
      </PressableRow>
      {open ? (
        <ReAnimated.View entering={FadeIn.duration(120)} style={{ borderTopWidth: 1, borderTopColor: C.border }}>
          {options.map((o) => (
            <PressableRow key={String(o.v)} onPress={() => { haptic.select(); onChange(o.v); setOpen(false); }} radius={0} selected={o.v === value}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 74, paddingRight: 12, minHeight: 40 }}>
              <View style={{ flex: 1, minWidth: 0 }}>
                <Text numberOfLines={1} style={{ color: o.v === value ? C.text : C.text2, fontSize: v2.font.size.small }}>{o.label}</Text>
                {o.sub ? <Text numberOfLines={1} style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{o.sub}</Text> : null}
              </View>
              {o.v === value ? <Check size={14} color={C.text} strokeWidth={2.2} /> : null}
            </PressableRow>
          ))}
        </ReAnimated.View>
      ) : null}
    </View>
  );
}

// ── 홈(할 일) ──────────────────────────────────────────────────────────────────
/** 할 일 직접 추가 — [맡기기] 는 바로 봇에게, [나중에] 는 '다음에 할 일' 로. */
function AddItem({ ch, say }: { ch: Channel; say: (m: string) => void }) {
  const C = v2.colors;
  const [v, setV] = useState(''); const [busy, setBusy] = useState(false);
  const go = async (start: boolean) => {
    const title = v.trim();
    if (!title || busy) return;
    if (start && (!ch.deviceId || !ch.cwd)) { say(t('봇이 일할 PC·폴더를 먼저 정해 주세요')); return; }
    setBusy(true);
    try { const r = await api.addItem(ch.id, { title, start }); if (r.item) putItem(r.item); setV(''); say(start ? t('봇에게 맡겼어요') : t('다음에 할 일에 넣었어요')); }
    catch (e: any) { say(errText(e)); void loadItems(ch.id); }
    setBusy(false);
  };
  return (
    <View style={{ gap: 8 }}>
      <TextInput value={v} onChangeText={setV} maxLength={200} placeholder={t('할 일 추가')} placeholderTextColor={C.textDim} onSubmitEditing={() => { void go(true); }} style={{ color: C.text, backgroundColor: C.elevated2, borderRadius: v2.radius.md, paddingHorizontal: 12, height: 42, fontSize: v2.font.size.small }} />
      {v.trim() ? <View style={{ flexDirection: 'row', gap: 8 }}><Button stretch size="sm" label={t('나중에')} disabled={busy} onPress={() => { void go(false); }} /><Button stretch size="sm" variant="primary" label={t('맡기기')} busy={busy} onPress={() => { void go(true); }} /></View> : null}
    </View>
  );
}

/** 봇이 일하는 폴더(읽기만). */
export function BotFiles({ ch }: { ch: Channel }) {
  const C = v2.colors;
  const root = String(ch.cwd || '').replace(/^~\/?/, '').replace(/^\/(?:Users|home)\/[^/]+\/?/, '').replace(/\/+$/, '');
  const [items, setItems] = useState<{ path: string }[] | null>(null);
  const [err, setErr] = useState(''); const [dir, setDir] = useState(''); const [file, setFile] = useState<{ path: string; text: string } | null>(null); const [gen, setGen] = useState(0);
  useEffect(() => {
    let on = true; setItems(null); setErr('');
    if (!ch.deviceId || !ch.cwd) return undefined;
    daemonService.fsTree(root, ch.deviceId).then((r) => { if (on) setItems(r.items || []); }).catch((e) => { if (on) setErr(String(e?.message || e)); });
    return () => { on = false; };
  }, [ch.id, ch.deviceId, root, gen, ch.cwd]);
  const rows = useMemo(() => {
    const pre = dir ? dir + '/' : ''; const m = new Map<string, boolean>();
    for (const x of items || []) { if (!x.path.startsWith(pre)) continue; const rest = x.path.slice(pre.length); const k = rest.indexOf('/'); m.set(k < 0 ? rest : rest.slice(0, k), k >= 0); }
    return [...m.entries()].sort((a, b) => Number(b[1]) - Number(a[1]) || a[0].localeCompare(b[0])).slice(0, 500);
  }, [items, dir]);
  const open = (path: string) => {
    setFile({ path, text: t('여는 중…') });
    daemonService.fsRead(`${root}/${path}`, { host: ch.deviceId }).then((r: any) => setFile({ path, text: r?.binary ? t('바이너리 파일은 열 수 없습니다.') : r?.tooLarge ? t('파일이 너무 큽니다(2MB 초과).') : String(r?.content ?? '').slice(0, 100000) })).catch((e) => setFile({ path, text: String(e?.message || e) }));
  };
  if (!ch.deviceId || !ch.cwd) return <Text style={{ color: C.text3, padding: 14, fontSize: v2.font.size.small }}>{t('봇이 일할 PC·폴더를 먼저 정해 주세요')}</Text>;
  return (
    <ScrollView contentContainerStyle={{ padding: 14 }}>
      <PressableRow minHeight={38} onPress={() => { if (file) setFile(null); else if (dir) setDir(dir.split('/').slice(0, -1).join('/')); else setGen((g) => g + 1); }} style={{ justifyContent: 'center' }}>
        <Text numberOfLines={1} style={{ color: C.text3, fontSize: v2.font.size.caption }}>{file ? `‹ ${file.path}` : dir ? `‹ ${dir}` : `${root.split('/').pop() || '~'} · ${t('다시 확인')}`}</Text>
      </PressableRow>
      {file ? <Text selectable style={{ color: C.text, fontFamily: v2.font.mono, fontSize: 12, lineHeight: 18 }}>{file.text}</Text>
        : err ? <Text style={{ color: C.error, fontSize: v2.font.size.small }}>{err}</Text>
          : !items ? <View style={{ alignItems: 'center', paddingVertical: 20 }}><Spinner size={16} /></View>
            : rows.length ? rows.map(([name, isDir]) => (
              <PressableRow key={name} minHeight={42} onPress={() => { const p = dir ? `${dir}/${name}` : name; if (isDir) setDir(p); else open(p); }} style={{ justifyContent: 'center' }}>
                <Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.small }}>{isDir ? `${name}/` : name}</Text>
              </PressableRow>
            )) : <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('빈 폴더예요')}</Text>}
    </ScrollView>
  );
}

export function BotHome({ ch, say, runsOn, onSettings, initialItem }: { ch: Channel; say: (m: string) => void; runsOn: string; onSettings: () => void; initialItem?: number | null }) {
  const C = v2.colors;
  const st = useChannels();
  const items = st.items[ch.id];
  const [openN, setOpenN] = useState<number | null>(initialItem ?? null);
  const [showClosed, setShowClosed] = useState(false);
  useEffect(() => { void loadItems(ch.id); }, [ch.id]);
  useEffect(() => { if (initialItem != null) setOpenN(initialItem); }, [initialItem]);
  const groups = useMemo(() => {
    const list = items || [];
    return {
      needs: list.filter((x) => x.status === 'needs_you').sort((a, b) => b.number - a.number),
      closed: list.filter((x) => !OPEN.includes(x.status)).sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt)),
      list,
    };
  }, [items]);
  const upNext = (st.automations[ch.id] || []).filter((a) => a.enabled && a.kind === 'schedule' && a.nextRunAt).sort((a, b) => Date.parse(a.nextRunAt!) - Date.parse(b.nextRunAt!)).slice(0, 3);
  const open = openN != null ? (items || []).find((x) => x.number === openN) || null : null;
  if (open) return <ItemDetail ch={ch} it={open} say={say} onBack={() => setOpenN(null)} />;
  return (
    <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
        <BotAvatar avatar={ch.avatar} size={44} />
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.body, fontWeight: '600' }}>{ch.name}</Text>
          {ch.description ? <Text numberOfLines={2} style={{ color: C.text3, fontSize: v2.font.size.small, lineHeight: 18 }}>{ch.description}</Text> : null}
        </View>
      </View>
      <PressableRow onPress={onSettings} radius={v2.radius.md} minHeight={0} style={{ flexDirection: 'row', alignItems: 'center', gap: 7, paddingHorizontal: 10, paddingVertical: 8, borderWidth: 1, borderColor: C.border }}>
        <Monitor size={13} color={C.text3} strokeWidth={SW} />
        <Text numberOfLines={1} style={{ flex: 1, color: C.text3, fontSize: v2.font.size.caption }}>{runsOn}</Text>
      </PressableRow>
      <AddItem ch={ch} say={say} />
      {!items ? <View style={{ alignItems: 'center', paddingVertical: 20 }}><Spinner size={16} /></View> : null}
      {upNext.length ? (
        <View style={{ gap: 2 }}>
          <SecHead label={t('다음 예정')} />
          {upNext.map((a) => <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 34 }}><Text numberOfLines={1} style={{ flex: 1, color: C.text2, fontSize: v2.font.size.small }}>{a.name}</Text><Text style={{ color: C.text3, fontSize: v2.font.size.caption }}>{clockText(a.nextRunAt)}</Text></View>)}
        </View>
      ) : null}
      {groups.needs.length ? (
        <View style={{ gap: 8 }}>
          <SecHead label={t('결정 필요')} count={groups.needs.length} />
          {groups.needs.map((it) => <NeedCard key={it.id} ch={ch} it={it} say={say} onOpen={() => setOpenN(it.number)} />)}
        </View>
      ) : null}
      {SECTIONS.map(([s, label]) => {
        const list = groups.list.filter((x) => x.status === s).sort((a, b) => b.number - a.number);
        if (!list.length) return null;
        return (
          <View key={s} style={{ gap: 2 }}>
            <SecHead label={t(label)} />
            {list.map((it) => <ItemRow key={it.id} it={it} onPress={() => setOpenN(it.number)} />)}
          </View>
        );
      })}
      {items && !groups.list.some((x) => OPEN.includes(x.status)) ? (
        <Text style={{ color: C.text3, fontSize: v2.font.size.small, lineHeight: 19, paddingVertical: 10 }}>{t('열린 할 일이 없어요. 봇이 맡은 일과 결정이 필요한 일이 여기에 쌓여요.')}</Text>
      ) : null}
      {groups.closed.length ? (
        <View style={{ gap: 2 }}>
          <PressableRow onPress={() => setShowClosed((v) => !v)} minHeight={30} radius={v2.radius.sm} style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2 }}>
            {showClosed ? <ChevronDown size={13} color={C.text3} strokeWidth={SW} /> : <ChevronRight size={13} color={C.text3} strokeWidth={SW} />}
            <Text style={{ color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>{t('끝난 일')}</Text>
            <CountPill n={groups.closed.length} />
          </PressableRow>
          {showClosed ? groups.closed.map((it) => <ItemRow key={it.id} it={it} onPress={() => setOpenN(it.number)} />) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}
function CountPill({ n, warn }: { n: number; warn?: boolean }) {
  const C = v2.colors;
  return (
    <View style={{ minWidth: 16, height: 16, paddingHorizontal: 4, borderRadius: 8, alignItems: 'center', justifyContent: 'center', backgroundColor: warn ? C.warn : C.elevated2 }}>
      <Text style={{ color: warn ? '#1a1a1a' : C.text2, fontSize: 10.5, fontWeight: '700' }}>{n}</Text>
    </View>
  );
}
function SecHead({ label, count }: { label: string; count?: number }) {
  const C = v2.colors;
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 2, paddingTop: 4 }}>
      <Text style={{ color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>{label}</Text>
      {count ? <CountPill n={count} /> : null}
    </View>
  );
}
function ItemRow({ it, onPress }: { it: BotItem; onPress: () => void }) {
  const C = v2.colors;
  return (
    <PressableRow onPress={onPress} radius={v2.radius.sm} minHeight={38} style={{ flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 8 }}>
      <View style={{ width: 15, alignItems: 'center' }}>
        {it.status === 'in_progress' ? <Spinner size={13} /> : it.status === 'done' ? <CircleCheck size={14} color={C.text3} strokeWidth={SW} /> : <CircleDashed size={14} color={C.text3} strokeWidth={SW} />}
      </View>
      <Text numberOfLines={1} style={{ flex: 1, color: C.text2, fontSize: v2.font.size.small }}>{it.title}</Text>
      <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>#{it.number}</Text>
    </PressableRow>
  );
}
function useItemAnswer(ch: Channel, it: BotItem, say: (m: string) => void) {
  const [busy, setBusy] = useState(false);
  const send = useCallback(async (body: { text?: string; status?: ItemStatus }) => {
    if (busy) return false;
    haptic.select();
    setBusy(true);
    try { const r = await api.answerItem(ch.id, it.number, body); putItem(r.item); if (body.text) say(t('봇에게 전했어요')); return true; }
    catch (e: any) { say(errText(e)); void loadItems(ch.id); return false; } finally { setBusy(false); }
  }, [busy, ch.id, it.number, say]);
  return { busy, send };
}
function AskBlock({ ch, it, say }: { ch: Channel; it: BotItem; say: (m: string) => void }) {
  const C = v2.colors;
  const [reply, setReply] = useState('');
  const { busy, send } = useItemAnswer(ch, it, say);
  if (!it.ask) return null;
  return (
    <View style={{ gap: 9 }}>
      <View style={{ flexDirection: 'row', gap: 8 }}>
        <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.warn, marginTop: 6 }} />
        <Text selectable style={{ flex: 1, color: C.text, fontSize: v2.font.size.small, lineHeight: 19 }}>{it.ask.question}</Text>
      </View>
      {it.ask.options.length ? (
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 7 }}>
          {it.ask.options.map((o, i) => (
            <PressableScale key={o} onPress={() => { void send({ text: o }); }} disabled={busy} scaleTo={0.96} accessibilityRole="button"
              style={{ flexDirection: 'row', alignItems: 'center', gap: 6, height: 32, paddingHorizontal: 13, borderRadius: 16, borderWidth: 1, borderColor: C.borderControl }}>
              <Text style={{ color: C.text, fontSize: v2.font.size.small }}>{o}</Text>
              {it.ask?.recommended === i + 1 ? <Text style={{ color: C.text3, fontSize: v2.font.size.caption }}>{t('추천')}</Text> : null}
            </PressableScale>
          ))}
        </View>
      ) : null}
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, height: 36, paddingLeft: 12, paddingRight: 4, borderRadius: 18, borderWidth: 1, borderColor: C.borderControl }}>
        <Pencil size={13} color={C.textDim} strokeWidth={SW} />
        <TextInput value={reply} onChangeText={setReply} placeholder={t('직접 답하기')} placeholderTextColor={C.textDim} returnKeyType="send"
          onSubmitEditing={() => { const v = reply.trim(); if (v) void send({ text: v }).then((ok) => { if (ok) setReply(''); }); }}
          style={{ flex: 1, color: C.text, fontSize: v2.font.size.small, paddingVertical: 0 }} />
        {reply.trim() ? (
          <PressableScale onPress={() => { const v = reply.trim(); void send({ text: v }).then((ok) => { if (ok) setReply(''); }); }} scaleTo={0.9} accessibilityRole="button"
            style={{ width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center', backgroundColor: C.text }}>
            <Check size={14} color={C.base} strokeWidth={2.4} />
          </PressableScale>
        ) : null}
      </View>
    </View>
  );
}
function NeedCard({ ch, it, say, onOpen }: { ch: Channel; it: BotItem; say: (m: string) => void; onOpen: () => void }) {
  const C = v2.colors;
  return (
    <ReAnimated.View entering={FadeInDown.duration(160)} style={{ borderRadius: v2.radius.lg, borderWidth: 1, borderColor: C.borderControl, backgroundColor: C.elevated, padding: 12, gap: 10 }}>
      <PressableRow onPress={onOpen} minHeight={0} radius={v2.radius.sm} style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Text numberOfLines={2} style={{ flex: 1, color: C.text, fontSize: v2.font.size.body, fontWeight: '600' }}>#{it.number} {it.title}</Text>
        <ChevronRight size={14} color={C.text3} strokeWidth={SW} />
      </PressableRow>
      <AskBlock ch={ch} it={it} say={say} />
    </ReAnimated.View>
  );
}
function ItemDetail({ ch, it, say, onBack }: { ch: Channel; it: BotItem; say: (m: string) => void; onBack: () => void }) {
  const C = v2.colors;
  const [note, setNote] = useState('');
  const { busy, send } = useItemAnswer(ch, it, say);
  const done = !OPEN.includes(it.status);
  const who = (a: string) => (a === 'owner' ? t('나') : a === 'bot' ? ch.name : t('시스템'));
  return (
    <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
      <PressableRow onPress={onBack} minHeight={28} radius={v2.radius.sm} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 4 }}>
        <ArrowLeft size={14} color={C.text3} strokeWidth={SW} />
        <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{t('홈')}</Text>
      </PressableRow>
      <Text selectable style={{ color: C.text, fontSize: v2.font.size.h2, fontWeight: '600', lineHeight: 24 }}><Text style={{ color: C.text3, fontWeight: '500' }}>#{it.number} </Text>{it.title}</Text>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5, height: 24, paddingHorizontal: 10, borderRadius: 12, backgroundColor: C.elevated2 }}>
          {it.status === 'needs_you' ? <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: C.warn }} /> : null}
          <Text style={{ color: it.status === 'needs_you' ? C.text : C.text2, fontSize: v2.font.size.caption, fontWeight: '500' }}>{t(STATUS_TEXT[it.status])}</Text>
        </View>
        <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{clockText(it.createdAt)}</Text>
      </View>
      {it.url ? (
        <PressableScale onPress={() => Linking.openURL(it.url as string).catch(() => {})} scaleTo={0.97} accessibilityRole="link"
          style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, height: 26, paddingHorizontal: 9, borderRadius: 6, borderWidth: 1, borderColor: C.borderControl }}>
          <ExternalLink size={12} color={C.text2} strokeWidth={SW} />
          <Text numberOfLines={1} style={{ color: C.text2, fontSize: v2.font.size.caption, maxWidth: 240 }}>{it.url.replace(/^https?:\/\//, '')}</Text>
        </PressableScale>
      ) : null}
      {it.doneMeans ? (
        <View style={{ flexDirection: 'row', gap: 10 }}>
          <Text style={{ width: 64, color: C.text3, fontSize: v2.font.size.caption }}>{t('완료 조건')}</Text>
          <Text style={{ flex: 1, color: C.text2, fontSize: v2.font.size.caption, lineHeight: 17 }}>{it.doneMeans}</Text>
        </View>
      ) : null}
      <SecHead label={t('활동')} />
      <View style={{ gap: 9 }}>
        <ActRow icon={<Plus size={12} color={C.text3} strokeWidth={SW} />} who={ch.name} text={t('할 일을 만들었어요')} at={it.createdAt} />
        {it.notes.map((n, i) => (
          <ActRow key={i} icon={n.actor === 'owner' ? <User size={12} color={C.text3} strokeWidth={SW} /> : n.actor === 'bot' ? <Bot size={12} color={C.text3} strokeWidth={SW} /> : <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: C.borderControl }} />}
            who={who(n.actor)} md={n.text} at={n.at} />
        ))}
      </View>
      {it.status === 'needs_you' ? <AskBlock ch={ch} it={it} say={say} /> : null}
      {!done ? (
        <>
          {it.status !== 'needs_you' ? (
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 7, height: 36, paddingLeft: 12, paddingRight: 4, borderRadius: 18, borderWidth: 1, borderColor: C.borderControl }}>
              <TextInput value={note} onChangeText={setNote} placeholder={t('봇에게 의견 남기기')} placeholderTextColor={C.textDim} returnKeyType="send"
                onSubmitEditing={() => { const v = note.trim(); if (v) void send({ text: v }).then((ok) => { if (ok) setNote(''); }); }}
                style={{ flex: 1, color: C.text, fontSize: v2.font.size.small, paddingVertical: 0 }} />
            </View>
          ) : null}
          <View style={{ flexDirection: 'row', justifyContent: 'flex-end', gap: 6 }}>
            <Button size="sm" variant="ghost" label={t('취소')} disabled={busy} onPress={() => { void send({ status: 'canceled' }); }} />
            <Button size="sm" variant="secondary" label={t('완료로')} disabled={busy} onPress={() => { void send({ status: 'done' }); }} />
          </View>
        </>
      ) : null}
    </ScrollView>
  );
}
function ActRow({ icon, who, text, md, at }: { icon: React.ReactNode; who: string; text?: string; md?: string; at: string }) {
  const C = v2.colors;
  return (
    <View style={{ flexDirection: 'row', gap: 8 }}>
      <View style={{ width: 14, height: 18, alignItems: 'center', justifyContent: 'center' }}>{icon}</View>
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={{ color: C.text, fontSize: v2.font.size.caption, fontWeight: '600' }}>{who}{text ? <Text style={{ color: C.text2, fontWeight: '400' }}> {text}</Text> : null}</Text>
        {md ? <ChatMarkdown text={md} /> : null}
      </View>
      <Text style={{ color: C.textDim, fontSize: 11 }}>{clockText(at)}</Text>
    </View>
  );
}

// ── 자동화 ───────────────────────────────────────────────────────────────────
export function AutomationsPane({ ch, say }: { ch: Channel; say: (m: string) => void }) {
  const C = v2.colors;
  const st = useChannels();
  const list = st.automations[ch.id];
  const [edit, setEdit] = useState<BotAutomation | 'new' | null>(null);
  useEffect(() => { void loadAutomations(ch.id); }, [ch.id]);
  const toggle = async (a: BotAutomation, enabled: boolean) => {
    putAutomation({ ...a, enabled });
    try { const r = await api.updateAutomation(ch.id, a.id, { enabled }); putAutomation(r.automation); } catch (e: any) { putAutomation(a); say(errText(e)); }
  };
  const run = async (a: BotAutomation) => {
    haptic.select();
    try { await api.runAutomation(ch.id, a.id); say(t('봇에게 맡겼어요')); } catch (e: any) { say(errText(e)); }
  };
  if (edit) return <AutomationEditor ch={ch} a={edit === 'new' ? null : edit} onClose={() => setEdit(null)} say={say} />;
  return (
      <ScrollView contentContainerStyle={{ padding: 14, gap: 8 }}>
        <Text style={{ color: C.text3, fontSize: v2.font.size.caption, lineHeight: 17, marginBottom: 2 }}>{t('알림이 오면 할 일을 만들고 바로 착수하거나, 정해진 요일·시각에 일을 시켜요.')}</Text>
        {!ch.deviceId || !ch.cwd ? <Text style={{ color: C.warn, fontSize: v2.font.size.small }}>{t('봇이 일할 PC·폴더를 정해야 자동화가 돌아가요')}</Text> : null}
        {(list || []).map((a) => (
          <View key={a.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingLeft: 12, paddingRight: 6, paddingVertical: 8, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.elevated, opacity: a.enabled ? 1 : 0.55 }}>
            {a.kind === 'schedule' ? <CalendarClock size={16} color={C.text3} strokeWidth={SW} /> : <Zap size={16} color={C.text3} strokeWidth={SW} />}
            <PressableRow onPress={() => setEdit(a)} minHeight={0} radius={v2.radius.sm} style={{ flex: 1 }}>
              <Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.small, fontWeight: '500' }}>{a.name}</Text>
              <Text numberOfLines={1} style={{ color: C.text3, fontSize: v2.font.size.caption }}>
                {a.kind === 'schedule' ? scheduleText(a.schedule) : eventText(a.filter)}{a.kind === 'schedule' && a.enabled && a.nextRunAt ? ` · ${t('다음')} ${clockText(a.nextRunAt)}` : ''}
              </Text>
            </PressableRow>
            <IconButton onPress={() => run(a)} accessibilityLabel={t('지금 실행')} size={32}><Play size={14} color={C.text2} strokeWidth={SW} /></IconButton>
            <Toggle value={a.enabled} onValueChange={(v: boolean) => toggle(a, v)} accessibilityLabel={t('켜기')} />
          </View>
        ))}
        <PressableScale onPress={() => setEdit('new')} scaleTo={0.98} accessibilityRole="button"
          style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 40, borderRadius: v2.radius.md, borderWidth: 1, borderStyle: 'dashed', borderColor: C.borderControl }}>
          <Plus size={14} color={C.text2} strokeWidth={SW} />
          <Text style={{ color: C.text2, fontSize: v2.font.size.small }}>{t('자동화 추가')}</Text>
        </PressableScale>
      </ScrollView>
  );
}

function AutomationEditor({ ch, a, onClose, say }: { ch: Channel; a: BotAutomation | null; onClose: () => void; say: (m: string) => void }) {
  const C = v2.colors;
  const [kind, setKind] = useState<'event' | 'schedule'>(a?.kind || 'event');
  const [name, setName] = useState(a?.name || '');
  const [prompt, setPrompt] = useState(a?.prompt || '');
  const [minLevel, setMinLevel] = useState<ChannelLevel>((a?.filter?.minLevel as ChannelLevel) || 'error');
  const [provider, setProvider] = useState<string>(a?.filter?.provider || '');
  const [days, setDays] = useState<number[]>(a?.schedule?.days || [1, 2, 3, 4, 5]);
  const [time, setTime] = useState(a?.schedule?.time || '09:00');
  const [busy, setBusy] = useState(false);
  const close = onClose;
  const tz = (() => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Seoul'; } catch (_) { return 'Asia/Seoul'; } })();
  const timeOk = /^([01]?\d|2[0-3]):[0-5]\d$/.test(time);
  const save = async () => {
    if (busy || (kind === 'schedule' && (!timeOk || !days.length))) return;
    setBusy(true);
    const body: any = { name: name.trim() || (kind === 'schedule' ? t('예약 실행') : t('알림이 오면 착수')), prompt: prompt.trim(), kind };
    if (kind === 'schedule') body.schedule = { days, time, tz: a?.schedule?.tz || tz };
    else body.filter = { minLevel, ...(provider ? { provider } : {}) };
    try {
      const r = a ? await api.updateAutomation(ch.id, a.id, body) : await api.createAutomation(ch.id, body);
      putAutomation(r.automation); say(t('저장했어요')); close();
    } catch (e: any) { say(errText(e)); } finally { setBusy(false); }
  };
  const remove = () => {
    if (!a) return;
    showAppAlert({ title: t('이 자동화를 지울까요?'), message: a.name, buttons: [
      { text: t('지우기'), style: 'destructive', onPress: () => { api.deleteAutomation(ch.id, a.id).then(() => { dropAutomation(ch.id, a.id); close(); }).catch((e) => say(errText(e))); } },
      { text: t('취소'), style: 'cancel' }] });
  };
  const input = { borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.borderControl, color: C.text, fontSize: v2.font.size.body, backgroundColor: C.base, paddingHorizontal: 12 } as const;
  return (
      <ScrollView keyboardShouldPersistTaps="handled" style={{ flexShrink: 1 }} contentContainerStyle={{ gap: 10, padding: 14 }}>
        <PressableRow onPress={close} minHeight={28} radius={v2.radius.sm} style={{ alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 4 }}>
          <ArrowLeft size={14} color={C.text3} strokeWidth={SW} />
          <Text style={{ color: C.text3, fontSize: v2.font.size.small }}>{a ? t('자동화 고치기') : t('자동화 추가')}</Text>
        </PressableRow>
        {!a ? (
          <View style={{ flexDirection: 'row', gap: 8 }}>
            {([['event', t('알림이 오면'), Zap], ['schedule', t('정해진 시각에'), CalendarClock]] as const).map(([k, l, Ic]) => (
              <PressableScale key={k} onPress={() => { haptic.select(); setKind(k); }} scaleTo={0.97} accessibilityRole="button"
                style={{ flex: 1, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6, height: 40, borderRadius: v2.radius.md, borderWidth: 1, borderColor: kind === k ? C.text3 : C.borderControl, backgroundColor: kind === k ? C.selected : 'transparent' }}>
                <Ic size={14} color={kind === k ? C.text : C.text3} strokeWidth={SW} />
                <Text style={{ color: kind === k ? C.text : C.text2, fontSize: v2.font.size.small }}>{l}</Text>
              </PressableScale>
            ))}
          </View>
        ) : null}
        <TextInput value={name} onChangeText={setName} maxLength={80} placeholder={kind === 'schedule' ? t('이름 — 예: 평일 아침 브리핑') : t('이름 — 예: 오류가 오면 원인 조사')} placeholderTextColor={C.textDim} style={[input, { height: 44 }]} />
        {kind === 'event' ? (
          <>
            <SelectRow<ChannelLevel> label={t('알림')} value={minLevel} onChange={setMinLevel} options={MIN_LEVELS.map((o) => ({ v: o.v, label: t(o.label) }))} />
            <SelectRow<string> label={t('보낸 곳')} value={provider} onChange={setProvider} options={PROVIDERS.map((o) => ({ v: o.v, label: o.v ? o.label : t(o.label) }))} />
            <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, lineHeight: 17 }}>{t('같은 문제가 반복되면 열린 할 일에 기록만 하고, 더 심각해졌을 때만 다시 깨워요. 10분에 6번까지만 자동 착수해요.')}</Text>
          </>
        ) : (
          <>
            <View style={{ flexDirection: 'row', gap: 6 }}>
              {DAY_TEXT.map((d, i) => {
                const on = days.includes(i);
                return (
                  <PressableScale key={i} onPress={() => setDays((x) => (on ? x.filter((y) => y !== i) : [...x, i].sort()))} scaleTo={0.92} accessibilityRole="button"
                    style={{ flex: 1, height: 36, borderRadius: v2.radius.md, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.text : C.elevated2 }}>
                    <Text style={{ color: on ? C.base : C.text2, fontSize: v2.font.size.small, fontWeight: '600' }}>{t(d)}</Text>
                  </PressableScale>
                );
              })}
            </View>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10 }}>
              <TextInput value={time} onChangeText={setTime} maxLength={5} placeholder="09:00" placeholderTextColor={C.textDim} keyboardType="numbers-and-punctuation"
                style={[input, { height: 44, width: 110, borderColor: timeOk ? C.borderControl : C.error }]} />
              <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{t('시간대')} · {a?.schedule?.tz || tz}</Text>
            </View>
          </>
        )}
        <TextInput value={prompt} onChangeText={setPrompt} multiline maxLength={4000} placeholderTextColor={C.textDim}
          placeholder={kind === 'schedule' ? t('시킬 일 — 예: 밤사이 온 알림과 열린 할 일을 다섯 줄로 정리해 줘.') : t('시킬 일 — 예: 원인을 찾아 보고해. 코드는 내가 동의하기 전에는 고치지 마.')}
          style={[input, { minHeight: 100, paddingTop: 10, paddingBottom: 10, textAlignVertical: 'top' }]} />
        <View style={{ flexDirection: 'row', gap: 8, marginTop: 6 }}>
          {a ? <Button label={t('지우기')} variant="ghost" onPress={remove} /> : null}
          <View style={{ flex: 1 }} />
          <Button label={t('저장')} variant="primary" busy={busy} disabled={kind === 'schedule' && (!timeOk || !days.length)} onPress={save} />
        </View>
      </ScrollView>
  );
}

// ── 연결 ─────────────────────────────────────────────────────────────────────
function docsUrlOf(webhookUrl: string): string {
  const m = /^(https?:\/\/[^/]+)/.exec(webhookUrl || '');
  return `${m ? m[1] : 'https://codingpt-back.ghmate.com'}/api/v1/docs/channels`;
}
export function agentGuideText(ch: Pick<Channel, 'webhookUrl' | 'name'>): string {
  return [
    `이 프로젝트에 문제가 생기면(서버 오류·크래시·배치 실패·헬스체크 실패 등) 내 CodingPT 앱의 「${ch.name}」 봇에게 알림이 가게 해 줘.`,
    `- 방법 문서(먼저 읽어): ${docsUrlOf(ch.webhookUrl)}`,
    `- 웹훅 URL: ${ch.webhookUrl}`,
    '  이 URL 은 비밀값이야. 서버 환경변수 CODINGPT_WEBHOOK_URL 에만 넣고 코드·커밋·로그에 남기지 마.',
    '문서의 규칙(실패는 무시·타임아웃 3초·dedupeKey 로 반복 묶기·비밀값/개인정보 제외)대로 붙이고, 테스트 알림 한 건을 보내 확인한 뒤 어떤 상황에 무엇을 보내게 했는지 표로 알려 줘.',
  ].join('\n');
}
export function ConnectPane({ ch, say }: { ch: Channel; say: (m: string) => void }) {
  const C = v2.colors;
  const [busy, setBusy] = useState(false);
  const [own, setOwn] = useState('');
  const saveOwn = async () => {
    setBusy(true);
    try { const r = await api.updateBot(ch.id, { webhookSecret: own.trim() }); putChannel(r.channel); setOwn(''); say(t('저장했어요')); } catch (e: any) { say(errText(e)); } finally { setBusy(false); }
  };
  const copy = (s: string, msg?: string) => { Clipboard.setString(s); haptic.select(); say(msg || t('복사했어요')); };
  const setSecret = async (v: boolean) => {
    setBusy(true);
    try { const r = await api.updateBot(ch.id, { webhookSecret: v ? true : null }); putChannel(r.channel); } catch (e: any) { say(errText(e)); } finally { setBusy(false); }
  };
  const rotate = () => {
    showAppAlert({ title: t('웹훅 URL 을 새로 만들까요?'), message: t('지금 URL 을 쓰는 서비스는 더 이상 보낼 수 없어요. 새 URL 로 바꿔 넣어야 해요.'), buttons: [
      { text: t('새로 만들기'), style: 'destructive', onPress: () => { api.rotateToken(ch.id).then((r) => { putChannel(r.channel); say(t('새 URL 을 만들었어요')); }).catch((e) => say(errText(e))); } },
      { text: t('취소'), style: 'cancel' }] });
  };
  const copyBox = (label: string, value: string) => (
    <View style={{ gap: 5 }}>
      <Text style={{ color: C.text3, fontSize: v2.font.size.caption }}>{label}</Text>
      <PressableRow onPress={() => copy(value)} radius={v2.radius.md} minHeight={0}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 8, padding: 10, borderWidth: 1, borderColor: C.borderControl, backgroundColor: C.base }}>
        <Text numberOfLines={1} style={{ flex: 1, color: C.text2, fontSize: v2.font.size.caption, fontFamily: v2.font.mono }}>{value}</Text>
        <Copy size={14} color={C.text2} strokeWidth={SW} />
      </PressableRow>
    </View>
  );
  return (
    <ScrollView contentContainerStyle={{ padding: 14, gap: 12 }} keyboardShouldPersistTaps="handled">
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Webhook size={13} color={C.text3} strokeWidth={SW} />
        <Text style={{ color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>{t('받기 — 웹훅')}</Text>
      </View>
      <Text style={{ color: C.text3, fontSize: v2.font.size.caption, lineHeight: 17 }}>{t('이 주소로 POST 하면 봇에게 알림이 와요. GitHub·Linear·Sentry·Vercel 에 그대로 넣어도 각 서비스의 원래 모양을 알아서 읽어요.')}</Text>
      {copyBox(t('웹훅 URL'), ch.webhookUrl)}
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
        <Button size="sm" variant="secondary" label={t('에이전트용 안내문 복사')} onPress={() => copy(agentGuideText(ch), t('안내문을 복사했어요'))} />
        <Button size="sm" variant="secondary" label={t('테스트 알림')} onPress={() => { api.sendTest(ch.id).then(() => say(t('테스트 알림을 보냈어요'))).catch((e) => say(errText(e))); }} />
        <Button size="sm" variant="ghost" label={t('문서')} onPress={() => Linking.openURL(docsUrlOf(ch.webhookUrl)).catch(() => {})} />
      </View>
      <View style={{ flexDirection: 'row', alignItems: 'center' }}>
        <View style={{ flex: 1 }}>
          <Text style={{ color: C.text, fontSize: v2.font.size.small }}>{t('서명 검증')}</Text>
          <Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{t('켜면 서명이 맞는 요청만 받아요')}</Text>
        </View>
        <Toggle value={!!ch.webhookSecret} disabled={busy} onValueChange={setSecret} accessibilityLabel={t('서명 검증')} />
      </View>
      {ch.webhookSecret ? copyBox(t('서명 비밀값(서비스의 Secret 칸에)'), ch.webhookSecret) : null}
      {ch.webhookSecret ? (
        <View style={{ flexDirection: 'row', gap: 6 }}>
          <TextInput value={own} onChangeText={setOwn} placeholder={t('서비스가 정한 비밀값 넣기(Linear·Sentry·Vercel)')} placeholderTextColor={C.textDim} autoCapitalize="none" autoCorrect={false}
            style={{ flex: 1, height: 38, paddingHorizontal: 10, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.borderControl, color: C.text, fontSize: v2.font.size.small, backgroundColor: C.base }} />
          <Button size="sm" variant="secondary" label={t('바꾸기')} disabled={!own.trim() || busy} onPress={saveOwn} />
        </View>
      ) : null}
      <Button size="sm" variant="ghost" label={t('URL 새로 만들기')} onPress={rotate} style={{ alignSelf: 'flex-start' }} />
      <OutsideBlock ch={ch} say={say} errText={errText} />
      <McpBlock ch={ch} say={say} />
    </ScrollView>
  );
}

export function McpBlock({ ch, say }: { ch: Channel; say: (m: string) => void }) {
  const C = v2.colors;
  const [catalog, setCatalog] = useState<McpCatalogEntry[]>([]);
  const [servers, setServers] = useState<McpServer[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [login, setLogin] = useState<{ name: string; loginId: string; url: string } | null>(null);
  const [redirect, setRedirect] = useState('');
  const host = ch.deviceId;
  const refresh = useCallback(async () => {
    if (!host) return;
    setLoading(true);
    try { const r = await api.mcpRpc<{ servers: McpServer[] }>(host, 'mcp.list'); setServers(r.servers || []); } catch (e: any) { say(errText(e)); } finally { setLoading(false); }
  }, [host, say]);
  useEffect(() => { api.botTemplates().then((r) => setCatalog(r.mcp || [])).catch(() => {}); }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  if (!host) return <Text style={{ color: C.text3, fontSize: v2.font.size.caption, lineHeight: 17 }}>{t('MCP 를 붙이려면 먼저 실행 위치(PC)를 정하고 저장하세요')}</Text>;
  const find = (c: McpCatalogEntry) => (servers || []).find((s) => s.name === c.id || (s.url && s.url.replace(/\/+$/, '') === c.url.replace(/\/+$/, '')));
  const add = async (c: McpCatalogEntry) => {
    setBusy(c.id);
    try { await api.mcpRpc(host, 'mcp.add', { name: c.id, url: c.url, transport: c.transport || 'http' }, 60000); say(t('PC 에 추가했어요. 로그인이 필요하면 로그인하세요')); await refresh(); }
    catch (e: any) { say(errText(e)); } finally { setBusy(null); }
  };
  const remove = async (name: string) => {
    setBusy(name);
    try { await api.mcpRpc(host, 'mcp.remove', { name }, 60000); await refresh(); } catch (e: any) { say(errText(e)); } finally { setBusy(null); }
  };
  const startLogin = async (name: string) => {
    setBusy(name);
    try {
      const r = await api.mcpRpc<{ loginId?: string; url?: string | null; done?: boolean }>(host, 'mcp.loginStart', { name, browser: false }, 30000);
      if (r.done) { say(t('로그인했어요')); await refresh(); }
      else if (r.url && r.loginId) { setLogin({ name, loginId: r.loginId, url: r.url }); setRedirect(''); Linking.openURL(r.url).catch(() => {}); }
    } catch (e: any) { say(errText(e)); } finally { setBusy(null); }
  };
  const finishLogin = async () => {
    if (!login) return;
    setBusy(login.name);
    try { await api.mcpRpc(host, 'mcp.loginFinish', { loginId: login.loginId, redirect: redirect.trim() }, 45000); setLogin(null); say(t('로그인했어요')); await refresh(); }
    catch (e: any) { say(errText(e)); } finally { setBusy(null); }
  };
  const statusText = (s?: McpServer) => (!s ? '' : s.status === 'connected' ? t('연결됨') : s.status === 'needs_auth' ? t('로그인 필요') : s.status === 'failed' ? t('연결 실패') : t('확인 필요'));
  return (
    <View style={{ gap: 8, marginTop: 6 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
        <Plug size={13} color={C.text3} strokeWidth={SW} />
        <Text style={{ flex: 1, color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>{t('행동 — 공식 MCP')}</Text>
        <Button size="sm" variant="ghost" label={t('다시 확인')} busy={loading} onPress={refresh} />
      </View>
      <Text style={{ color: C.text3, fontSize: v2.font.size.caption, lineHeight: 17 }}>{t('각 서비스가 운영하는 MCP 서버를 봇의 PC 에 있는 claude 에 붙여요. 로그인 정보는 그 PC 에만 남아요.')}</Text>
      {login ? (
        <ReAnimated.View entering={FadeIn.duration(150)} style={{ padding: 12, gap: 8, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.borderStrong, backgroundColor: C.base }}>
          <Text style={{ color: C.text, fontSize: v2.font.size.small, fontWeight: '600' }}>{t('{name} 로그인', { name: login.name })}</Text>
          <Text style={{ color: C.textDim, fontSize: v2.font.size.caption, lineHeight: 17 }}>{t('열린 브라우저에서 허용한 뒤, 마지막에 열리지 않는 페이지(localhost)의 주소창 주소 전체를 복사해 붙여 넣으세요.')}</Text>
          <TextInput value={redirect} onChangeText={setRedirect} placeholder="http://localhost:…/callback?code=…" placeholderTextColor={C.textDim} autoCapitalize="none" autoCorrect={false}
            style={{ height: 38, paddingHorizontal: 10, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.borderControl, color: C.text, fontSize: v2.font.size.caption, fontFamily: v2.font.mono }} />
          <View style={{ flexDirection: 'row', gap: 6 }}>
            <Button size="sm" variant="ghost" label={t('브라우저 다시 열기')} onPress={() => Linking.openURL(login.url).catch(() => {})} />
            <View style={{ flex: 1 }} />
            <Button size="sm" variant="ghost" label={t('취소')} onPress={() => { api.mcpRpc(host, 'mcp.loginCancel', { loginId: login.loginId }).catch(() => {}); setLogin(null); }} />
            <Button size="sm" variant="primary" label={t('마치기')} disabled={!redirect.trim()} busy={busy === login.name} onPress={finishLogin} />
          </View>
        </ReAnimated.View>
      ) : null}
      {catalog.map((c) => {
        const s = servers ? find(c) : undefined;
        return (
          <View key={c.id} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: C.border }}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}>
                <Text style={{ color: C.text, fontSize: v2.font.size.small, fontWeight: '500' }}>{c.name}</Text>
                {s ? <View style={{ width: 6, height: 6, borderRadius: 3, backgroundColor: s.status === 'connected' ? C.success : s.status === 'failed' ? C.error : C.warn }} /> : null}
                {s ? <Text style={{ color: C.text3, fontSize: v2.font.size.caption }}>{statusText(s)}</Text> : null}
              </View>
              <Text numberOfLines={1} style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{t(c.what)}</Text>
            </View>
            {servers == null ? null : !s ? (
              <Button size="sm" variant="secondary" label={t('추가')} busy={busy === c.id} onPress={() => add(c)} />
            ) : s.status === 'needs_auth' || s.status === 'failed' ? (
              <Button size="sm" variant="secondary" label={t('로그인')} busy={busy === s.name} onPress={() => startLogin(s.name)} />
            ) : (
              <IconButton onPress={() => remove(s.name)} accessibilityLabel={t('지우기')} size={30}><Trash2 size={15} color={C.text3} strokeWidth={SW} /></IconButton>
            )}
          </View>
        );
      })}
    </View>
  );
}

export function SoulMemoryBlock({ soul, memory, onSoul, onMemory }: { soul: string; memory: string; onSoul: (v: string) => void; onMemory: (v: string) => void }) {
  const C = v2.colors;
  const box = { minHeight: 100, padding: 10, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.borderControl, color: C.text, fontSize: v2.font.size.small, backgroundColor: C.base, textAlignVertical: 'top' as const };
  return (
    <View style={{ gap: 6 }}>
      <Text style={{ color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>{t('성격·일하는 방식(SOUL)')}</Text>
      <TextInput value={soul} onChangeText={onSoul} multiline maxLength={8000} placeholder={t('비워 두면 봇이 첫 일을 마친 뒤 스스로 적어요')} placeholderTextColor={C.textDim} style={box} />
      <Text style={{ marginTop: 6, color: C.text3, fontSize: v2.font.size.caption, fontWeight: '600' }}>{t('기억(MEMORY)')}</Text>
      <TextInput value={memory} onChangeText={onMemory} multiline placeholder={t('봇이 배운 규칙·선호가 줄 단위로 쌓여요')} placeholderTextColor={C.textDim} style={[box, { fontFamily: v2.font.mono, fontSize: v2.font.size.caption }]} />
    </View>
  );
}

