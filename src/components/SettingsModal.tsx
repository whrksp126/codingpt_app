import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { View, Text, Modal, Pressable, ScrollView, ActivityIndicator, Linking, Platform } from 'react-native';
import DeviceInfo from 'react-native-device-info';
import KeyTextInput from './keyboard/KeyTextInput';
import { KeyAssistOverlay } from './keyboard/KeyAssist';
import { BACK_URL } from '../utils/service';
import { useKeyboardOS, setKeyboardOS } from '../utils/keyboardOSSetting';
import { useKaTheme, setKaTheme, useKaKeySize, setKaKeySize, useKaPanelKeySize, setKaPanelKeySize } from './keyboard/keyAssistSettings';
import { useEditorEngine, setEditorEngine, type EditorEngine } from '../utils/editorEngine';
import { useDisplayScale, setDisplayScale, DISPLAY_SCALE_PRESETS } from '../utils/displayScaleSetting';
import { useSilenceWhenPcActive, setSilenceWhenPcActive } from '../utils/phoneAlertSetting';
import lanLink from '../services/lanLink';
import { useCodeFont, setCodeFont, CODE_FONT_OPTIONS, CodeFont } from '../utils/fontSetting';
import { useTermScheme, setTermScheme } from '../utils/termSchemeSetting';
import { TERM_SCHEME_OPTIONS, termStylePalette, TermScheme } from '../theme/terminalSchemes';
import { useUiFont, setUiFont, UI_FONT_OPTIONS, UI_NATIVE_FAMILY, MONO_NATIVE_FAMILY, UiFont } from '../utils/uiFontSetting';
import { useTheme, ThemePreference } from '../contexts/ThemeContext';
import { api } from '../utils/api';
import { useDictationAllowed, setDictationAllowed, ensureDictationConsent } from '../utils/dictationConsent';
import { useKeyAssistEnabled, setKeyAssistEnabled } from '../utils/keyAssistEnabledSetting';
import { SafeAreaView } from 'react-native-safe-area-context';
import { User as UserIc, Desktop, X, MagnifyingGlass, CaretRight, CaretLeft, TerminalWindow, Sun, Moon, Bell, Palette, Keyboard, Command as CommandIc, TextAa, WifiHigh, Info, Flask, Check, Trash, Plugs, Robot, ListBullets, Lightning, SealCheck, Link as LinkIc, Cpu } from './icons';

import { v2 } from '../theme/v2Tokens';
import { useResponsive } from '../hooks/useResponsive';
import { useWorkspaceShell } from '../contexts/WorkspaceShellContext';
import { useUser } from '../contexts/UserContext';
import { useAuth } from '../contexts/AuthContext';
import { useAppAlert } from '../hooks/useAppAlert';
import { authService } from '../services/authService';
import appUpdate from '../services/appUpdate';
import daemonService from '../services/daemonService';
import E2eeSettingsCard from './e2ee/E2eeSettingsCard';
import AgentsCard from './agents/AgentsCard';
import PressableScale from './ui/PressableScale';
import PressableRow from './ui/PressableRow';
import IconButton from './ui/IconButton';
import Button from './ui/Button';
import Seg from './ui/Seg';
import Toggle from './ui/Toggle';
import { SharesScreen } from '../workspace/share/ShareSheet';
import ManageScreen from '../workspace/manage/ManageScreens';
import { searchSettings } from '../workspace/manage/manageModel';
import { MODAL_ORIENTATIONS } from './ui/Sheet';
import ShortcutSettings from './ShortcutSettings';
import * as i18n from '../i18n/index.ts';
import { LANG_LABELS } from '../i18n/index.ts';
import { useLangSetting, setLangSetting, langOptions, deviceLang, type LangSetting } from '../utils/langSetting';

const C = v2.colors;
const R = v2.radius;

type Section = 'shares' | 'ssh' | 'agents' | 'skills' | 'plugins' | 'accounts' | 'localai' | 'usage' | 'cleanup' | 'resources' | 'appearance' | 'keyassist' | 'display' | 'shortcuts' | 'notifications' | 'remote' | 'account' | 'lab' | 'about';

// 다른 화면(명령 팔레트의 "단축키 설정" 등)에서 특정 섹션으로 바로 들어오게 하는 통로.
//  모달은 항상 마운트돼 있고 `open` 으로만 켜지므로, 열릴 때 한 번 소비한다.
let pendingSection: Section | null = null;
export function requestSettingsSection(s: string) { pendingSection = s as Section; }
//  ★ 2026-08-05 재편(사용자 확정) — PC settings.js 의 NAV 와 **같은 그룹·같은 이름**이다. 옛 `일반`·
//   `시스템` 처럼 항목이 하나뿐인 그룹을 없애고, 옛 `화면 및 편집` 한 화면에 눌러 담았던 모바일 전용
//   설정(보조 키보드·표시 배율)을 각자의 항목으로 꺼냈다(원문: "별도 항목으로 분리").
//   PC 에 없는 항목(보조 키보드·화면 표시)은 모바일에만 있고, 모바일에 없는 항목(시스템·Supporter·
//   모바일 연결 QR)은 PC 에만 있다 — 플랫폼이 실제로 갖지 않은 설정을 빈 화면으로 만들지 않는다.
//  ⚠ 아이콘은 항목마다 다른 것을 쓴다(같은 그림 = 다른 뜻이면 목록에서 눈이 미끄러진다).
const NAV: { key: Section; label: string; group: string; keywords: string; icon: (c: string) => React.ReactNode }[] = [
  //  ★ 2026-12-07 PC 0.1.444 재정리(일반 → 에이전트 → 계정 및 기기 → PC → 정보)에 맞췄다 — 예전 순서(에이전트 먼저,
  //   `화면` 그룹)가 남아 있어서 폰 설정만 옛 버전처럼 보였다. 아이콘도 PC 처럼 항목마다 다르게.
  { key: 'appearance', label: '모양', group: '일반', keywords: '테마 다크 라이트 글꼴 폰트 터미널 스타일 언어 language locale 다국어 영어 english 日本語 中文 화면 편집', icon: (c) => <Palette size={18} color={c} /> },
  { key: 'display', label: '화면 표시', group: '일반', keywords: '배율 글자 크기 터미널 에디터 확대 축소 scale', icon: (c) => <TextAa size={18} color={c} /> },
  { key: 'notifications', label: '알림', group: '일반', keywords: '완료 승인 요청 무음', icon: (c) => <Bell size={18} color={c} /> },
  { key: 'shortcuts', label: '단축키', group: '일반', keywords: '키보드 keyboard shortcut 키 조합 팔레트 command palette 재바인딩', icon: (c) => <Keyboard size={18} color={c} /> },
  { key: 'keyassist', label: '보조 키보드', group: '일반', keywords: '받아쓰기 음성 마이크 dictation 특수키 패널 보조키바 Esc Tab Ctrl 배치 크기 windows mac', icon: (c) => <CommandIc size={18} color={c} /> },
  { key: 'plugins', label: '플러그인', group: '일반', keywords: 'plugin 테마 theme 문법 syntax 아이콘 편집기 확장 extension', icon: (c) => <Plugs size={18} color={c} /> },
  { key: 'agents', label: '에이전트', group: '에이전트', keywords: 'AI CLI 설치 연결 Claude Codex Gemini Copilot Cursor OpenCode', icon: (c) => <Robot size={18} color={c} /> },
  { key: 'accounts', label: 'AI 계정', group: '에이전트', keywords: '로그인 전환 account switch 구독 회사 개인', icon: (c) => <UserIc size={18} color={c} /> },
  { key: 'localai', label: '로컬 AI', group: '에이전트', keywords: '로컬 LLM local model 모델 Ollama Qwen 오프라인 offline 내 PC GPU', icon: (c) => <Cpu size={18} color={c} /> },
  { key: 'skills', label: '스킬', group: '에이전트', keywords: 'skill SKILL.md 스킬 에이전트 안내', icon: (c) => <ListBullets size={18} color={c} /> },
  { key: 'usage', label: '사용 통계', group: '에이전트', keywords: '토큰 비용 token usage cost 모델 한도', icon: (c) => <Lightning size={18} color={c} /> },
  { key: 'account', label: '계정', group: '계정 및 기기', keywords: '프로필 닉네임 로그인 암호화 기기 로그아웃 탈퇴', icon: (c) => <SealCheck size={18} color={c} /> },
  { key: 'remote', label: '연결', group: '계정 및 기기', keywords: 'PC LAN Wi-Fi 직접 연결 서버', icon: (c) => <WifiHigh size={18} color={c} /> },
  { key: 'shares', label: '공유한 파일', group: '계정 및 기기', keywords: '링크 공유 아티팩트 artifact share HTML Markdown 거두기', icon: (c) => <LinkIc size={18} color={c} /> },
  { key: 'ssh', label: 'SSH 호스트', group: 'PC', keywords: 'ssh 원격 서버 remote headless 헤드리스 리눅스 linux', icon: (c) => <TerminalWindow size={18} color={c} /> },
  { key: 'resources', label: '터미널 자원', group: 'PC', keywords: '메모리 memory CPU 프로세스 세션', icon: (c) => <Desktop size={18} color={c} /> },
  { key: 'cleanup', label: '정리·디스크', group: 'PC', keywords: '용량 worktree 작업 폴더 지우기 디스크 disk cleanup space', icon: (c) => <Trash size={18} color={c} /> },
  //  실험실은 앱에서 뺐다(2026-10-02) — App Store 심사 2.2(Beta Testing)가 "베타 기능" 표기·토글을 이유로 0.4.7 을 거절했다.
  //   베타/실험 표기는 스토어 빌드에 두지 않는다(PC 설정에는 남아 있다).
  { key: 'about', label: '앱 정보·업데이트', group: '정보', keywords: '버전 업데이트', icon: (c) => <Info size={18} color={c} /> },
];

// (기기 표기 헬퍼 osLabel/fmtRecent 는 `기기` 섹션과 함께 E2eeSettingsCard.tsx 로 이동했다 —
//  2026-07-27 통합. 이 모달에는 더 이상 기기 목록이 없다)

// semver 비교·스토어 조회 정본은 services/appUpdate — 여기서 또 구현하면 두 화면의 판정이 갈린다
//  (실제로 이 모달 안에만 있던 탓에 "설정을 열어야만" 업데이트를 알 수 있었다, 2026-09-07).

// ── 프레젠테이션 컴포넌트는 반드시 모듈 스코프에 둔다 ──
// (컴포넌트 내부에서 정의하면 렌더마다 새 함수 정체성이 생겨 서브트리가 언마운트/리마운트됨.
//  그 결과 Rail 안의 검색 TextInput 이 매 키 입력마다 리마운트되어 포커스를 잃고 "한 글자만 입력되는"
//  버그가 발생했음.)
//  2026-10-02: 안쪽 카드(배경+테두리)를 없앴다 — PC 설정과 같은 "평면 + 행 구분선" 문법. 이름은 부르는 곳이 많아 유지한다.
const Card: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <View style={{ marginBottom: 8 }}>{children}</View>
);
// 섹션 제목 — PC `.sm-section-title` 미러(13/600 text2). first = 화면 맨 위 제목이라 위 여백 없음.
const SectionTitle: React.FC<{ title: string; first?: boolean }> = ({ title, first }) => (
  <Text accessibilityRole="header" style={{ fontSize: v2.font.size.small, fontWeight: '600', color: C.text2, marginTop: first ? 0 : 32, marginBottom: 4 }}>{title}</Text>
);
// 세그먼트·토글은 ui/ 프리미티브가 단일 정본이다(2026-09-30 통합 — 무채색, 선택 = selected 워시).
// PC 설정과 통일된 "미리보기 드롭다운" — 현재 값 버튼 → 펼침 목록(옵션을 실제 그 글꼴로 렌더 + 샘플).
const DropRow = <T extends string>({ label, description, value, options, onChange, last }: {
  label: string; description?: string; value: T;
  options: { v: T; label: string; family?: string; sample?: string }[];
  onChange: (v: T) => void; last?: boolean;
}) => {
  const [open, setOpen] = useState(false);
  const cur = options.find((o) => o.v === value) || options[0];
  return (
    <View style={{ paddingVertical: 14, borderBottomWidth: last ? 0 : 1, borderBottomColor: C.border }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <View style={{ flex: 1, gap: 4 }}>
          <Text style={{ fontSize: v2.font.size.body, color: C.text }}>{label}</Text>
          {description ? <Text style={{ fontSize: v2.font.size.caption, lineHeight: 18, color: C.text3 }}>{description}</Text> : null}
        </View>
        <PressableRow
          onPress={() => setOpen(!open)}
          accessibilityRole="button"
          accessibilityLabel={i18n.t('{label}, 현재 {value}', { label, value: i18n.t(cur.label) })}
          accessibilityState={{ expanded: open }}
          minHeight={36}
          radius={v2.radius.sm}
          style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderWidth: 1, borderColor: C.borderControl, backgroundColor: C.elevated2 }}
        >
          <Text style={{ fontSize: v2.font.size.small, fontWeight: '600', color: C.text, fontFamily: cur.family }}>{i18n.t(cur.label)}</Text>
          <Text style={{ fontSize: 10, color: C.textDim }}>{open ? '▴' : '▾'}</Text>
        </PressableRow>
      </View>
      {open ? (
        <View style={{ marginTop: 10, borderWidth: 1, borderColor: C.borderControl, borderRadius: v2.radius.lg, overflow: 'hidden', backgroundColor: C.elevated }}>
          {options.map((o, i) => {
            const sel = o.v === value;
            return (
              <PressableRow
                key={o.v}
                onPress={() => { onChange(o.v); setOpen(false); }}
                accessibilityRole="radio"
                accessibilityState={{ selected: sel }}
                selected={sel}
                radius={0}
                minHeight={44}
                style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, paddingHorizontal: 12, borderTopWidth: i ? 1 : 0, borderTopColor: C.border }}
              >
                <View style={{ flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'baseline', gap: 12 }}>
                  <Text style={{ fontSize: v2.font.size.body, fontWeight: sel ? '600' : '400', color: C.text, fontFamily: o.family }}>{i18n.t(o.label)}</Text>
                  {o.sample ? <Text numberOfLines={1} style={{ flexShrink: 1, fontSize: v2.font.size.small, color: C.text3, fontFamily: o.family }}>{o.sample}</Text> : null}
                </View>
                {sel ? <Check size={16} color={C.text} weight="bold" /> : null}
              </PressableRow>
            );
          })}
        </View>
      ) : null}
    </View>
  );
};
// 터미널 스타일 카드(라디오) — "진짜 터미널에 보이는 모습"(파워라인 프롬프트·claude·diff)을
//  실제 팔레트로 재현한 미리보기(PC settings.js 미러). 세그먼트 글자색은 배경 밝기에 따라 자동
//  (실제 xterm 의 최소 대비 보정과 같은 결).
const __lum = (hex?: string) => {
  const m = /^#?([0-9a-f]{6})/i.exec(hex || '');
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  return 0.299 * ((n >> 16) & 255) + 0.587 * ((n >> 8) & 255) + 0.114 * (n & 255);
};
const __onColor = (bg?: string) => (__lum(bg) < 150 ? '#F4F6FA' : '#15181E');
const SEG_H = 18;
const Tri: React.FC<{ color: string }> = ({ color }) => (
  <View style={{ width: 0, height: 0, borderTopWidth: SEG_H / 2, borderBottomWidth: SEG_H / 2, borderLeftWidth: 7, borderTopColor: 'transparent', borderBottomColor: 'transparent', borderLeftColor: color }} />
);
const TermStyleCards = ({ value, onChange, variant }: { value: TermScheme; onChange: (v: TermScheme) => void; variant: 'dark' | 'light' }) => {
  const mono = MONO_NATIVE_FAMILY.default;
  return (
    <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 10 }}>
      {TERM_SCHEME_OPTIONS.map((o) => {
        const p = termStylePalette(o.v, variant);
        const sel = o.v === value;
        const seg1 = '#3A4150'; // p10k 기본 세그먼트(256색 회색) — 실제 프롬프트가 쓰는 색 재현
        const seg2 = p.blue || '#61AFEF';
        return (
          <PressableScale
            key={o.v}
            onPress={() => onChange(o.v)}
            accessibilityRole="radio"
            accessibilityLabel={i18n.t(o.label)}
            accessibilityState={{ selected: sel }}
            scaleTo={0.98}
            style={{ width: '47%', minWidth: 140 }}
          >
            {/* 카드 크롬(elevated/md/헤어라인, 선택 시 borderStrong) — 안의 미리보기만 실제 팔레트 색 */}
            <View style={{ backgroundColor: C.elevated, borderRadius: v2.radius.md, borderWidth: 1, borderColor: sel ? C.borderStrong : C.border, padding: 10 }}>
              <Text style={{ fontSize: v2.font.size.small, fontWeight: sel ? '600' : '500', color: sel ? C.text : C.text2, marginBottom: 8 }}>{i18n.t(o.label)}</Text>
              <View style={{ backgroundColor: p.background, borderRadius: v2.radius.sm, borderWidth: 1, borderColor: C.borderControl, paddingHorizontal: 11, paddingTop: 10, paddingBottom: 14, gap: 5, overflow: 'hidden' }}>
                <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                  <View style={{ height: SEG_H, justifyContent: 'center', paddingHorizontal: 7, backgroundColor: seg1 }}>
                    <Text style={{ fontFamily: mono, fontSize: 10, color: __onColor(seg1) }}>user@mac</Text>
                  </View>
                  <View style={{ backgroundColor: seg2 }}><Tri color={seg1} /></View>
                  <View style={{ height: SEG_H, justifyContent: 'center', paddingHorizontal: 7, backgroundColor: seg2 }}>
                    <Text style={{ fontFamily: mono, fontSize: 10, color: __onColor(seg2) }}>~/project</Text>
                  </View>
                  <Tri color={seg2} />
                </View>
                <Text numberOfLines={1} style={{ fontFamily: mono, fontSize: 11, color: p.foreground }}>
                  claude <Text style={{ opacity: 0.75 }}>{i18n.t('코드 설명해줘')}</Text>
                </Text>
              </View>
              {sel ? (
                <View style={{ position: 'absolute', top: 8, right: 8, width: 18, height: 18, borderRadius: 9, backgroundColor: C.text, alignItems: 'center', justifyContent: 'center' }}>
                  <Check size={12} color={C.base} weight="bold" />
                </View>
              ) : null}
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
};
// 설정 행(라벨 + 우측 컨트롤)
// 설정 행(라벨 + 우측 컨트롤)
const Row: React.FC<{ label: string; description?: string; children: React.ReactNode; last?: boolean }> = ({ label, description, children, last }) => (
  <View style={{ minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 16, paddingVertical: 14, borderBottomWidth: last ? 0 : 1, borderBottomColor: C.border }}>
    <View style={{ flex: 1, gap: 4 }}>
      <Text style={{ fontSize: v2.font.size.body, fontWeight: '400', color: C.text }}>{label}</Text>
      {description ? <Text style={{ fontSize: v2.font.size.caption, lineHeight: 18, color: C.text3 }}>{description}</Text> : null}
    </View>
    {children}
  </View>
);

// rail(일반/계정/정보) — wide=세로 좌측(검색 포함), narrow=가로 상단 탭
type RailProps = {
  q: string;
  setQ: (v: string) => void;
  navItems: { key: Section; label: string; group: string; icon: (c: string) => React.ReactNode }[];
  section: Section;
  setSection: (s: Section) => void;
};
//  ★ PC `.sm-nav` 미러 — **검색은 고정, 목록만 스크롤**한다. 예전엔 목록이 스크롤 컨테이너 없이
//   그냥 쌓여서 항목이 늘면(9개) 아래가 잘렸고, 그룹 머리글도 없어 폰 마스터 목록과 구조가 달랐다.
// PC .sm-nav 미러 — 폭 216·surface 바탕·검색(38, r-md)·그룹 제목(12/600/text3)·항목(아이콘 text3, 선택=selected 워시).
//  full = 폰 마스터 목록(같은 모양을 전체 폭으로 — 검색까지 PC 와 동일, 2026-10 QA "설정도 PC 와 같게").
const Rail: React.FC<RailProps & { full?: boolean }> = ({ q, setQ, navItems, section, setSection, full }) => (
  <View style={full
    ? { flex: 1, paddingTop: 12, paddingHorizontal: 12 }
    : { width: 216, minHeight: 0, backgroundColor: C.surface, borderRightWidth: 1, borderRightColor: C.border, paddingVertical: 16, paddingHorizontal: 10 }}>
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, backgroundColor: C.elevated2, borderWidth: 1, borderColor: C.borderControl, borderRadius: R.md, paddingHorizontal: 11, height: full ? 40 : 38, marginBottom: 12 }}>
      <MagnifyingGlass size={15} color={C.textDim} />
      <KeyTextInput value={q} onChangeText={setQ} placeholder={i18n.t('설정 찾기')} placeholderTextColor={C.textDim} style={{ flex: 1, minWidth: 0, color: C.text, fontSize: full ? v2.font.size.body : v2.font.size.small, padding: 0 }} autoCapitalize="none" autoCorrect={false} />
    </View>
    <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 8, gap: 2 }} keyboardShouldPersistTaps="handled">
      {navItems.map((n, i) => {
        const active = !full && n.key === section;
        const firstInGroup = i === 0 || navItems[i - 1].group !== n.group;
        return (
          <React.Fragment key={n.key}>
            {firstInGroup ? (
              <Text style={{ fontSize: 12, fontWeight: '600', color: C.text3, paddingHorizontal: 12, paddingTop: i ? 18 : 4, paddingBottom: 6 }}>{i18n.t(n.group)}</Text>
            ) : null}
            <PressableRow onPress={() => setSection(n.key)} accessibilityRole={full ? 'button' : 'tab'} selected={active} minHeight={full ? 44 : 36} radius={R.sm}
              style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 12 }}>
              {n.icon(active ? C.text : C.text3)}
              <Text numberOfLines={1} style={{ flex: 1, fontSize: full ? v2.font.size.body : v2.font.size.small, color: active || full ? C.text : C.text2, fontWeight: active ? '500' : '400' }}>{i18n.t(n.label)}</Text>
            </PressableRow>
          </React.Fragment>
        );
      })}
      {!navItems.length ? <Text style={{ color: C.textDim, fontSize: v2.font.size.small, paddingHorizontal: 12, paddingTop: 12 }}>{i18n.t('검색 결과가 없어요')}</Text> : null}
    </ScrollView>
  </View>
);

// 내 정보 = PC(codingpt_pc settings.js) 미러 설정 모달. 일반/계정/정보 3섹션.
//   iPad(wide)=2패널 카드(좌 rail + 우 content), 폰=상단 탭 + content.
export default function SettingsModal({ visible, onRequestClose }: { visible?: boolean; onRequestClose?: () => void } = {}) {
  const { isWide } = useResponsive();
  const S = useWorkspaceShell();
  const { loadMe, loadDevices } = S;
  const { user, refreshUser } = useUser();
  const { logout } = useAuth();
  const { alert } = useAppAlert();

  // narrow(폰)에서는 section=null → 마스터 목록(일반/계정/정보), 하나 선택하면 그 뎁스로 push.
  // wide(태블릿)에서는 좌측 rail 이 항상 보이므로 null 이면 '일반' 을 기본 표시.
  const [section, setSection] = useState<Section | null>(null);
  const [q, setQ] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false); // 탈퇴 확인 영역 펼침
  const [deleteEmail, setDeleteEmail] = useState('');        // 확인 문구 입력("회원탈퇴" 일치해야 실행)
  const [deleting, setDeleting] = useState(false);           // 탈퇴 처리 중(버튼 스피너)
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [nick, setNick] = useState('');          // 닉네임 입력(프로필 편집, PC 미러)
  const [nickSaving, setNickSaving] = useState(false);
  // 업데이트 확인(PC 미러 흐름): 확인 → 최신 버전이 더 높으면 '업데이트' 버튼으로 전환 → 스토어 이동.
  const [updState, setUpdState] = useState<'idle' | 'checking' | 'latest' | 'available'>('idle');
  const [updUrl, setUpdUrl] = useState('');
  const curVersion = DeviceInfo.getVersion();

  const open = visible ?? S.settingsOpen;
  const close = onRequestClose ?? S.closeSettings;
  // 팔레트에서 "단축키 설정"으로 들어오면 그 섹션으로 바로 연다(열릴 때 1회 소비).
  useEffect(() => {
    if (open && pendingSection) { setSection(pendingSection); pendingSection = null; }
  }, [open]);

  useEffect(() => {
    if (!open) { setSection(null); setQ(''); setConfirmDelete(false); setDeleteEmail(''); setDeleting(false); setConfirmLogout(false); setUpdState('idle'); setUpdUrl(''); return; }
    loadMe();
    loadDevices();
  }, [open, loadMe, loadDevices]);

  const me: any = S.me || user || {};
  const name = me.nickname || me.name || me.email || i18n.t('사용자');
  const email = me.email || '';
  const initial = String(name).trim().charAt(0).toUpperCase();

  // 프로필 열릴 때 현재 닉네임으로 입력 시드(사용자가 편집하지 않은 동안만 서버 값에 동기화).
  useEffect(() => { if (open) setNick(me.nickname || ''); }, [open, me.nickname]);
  const nickDirty = nick.trim() !== (me.nickname || '') && nick.trim().length > 0;
  const saveNick = useCallback(async () => {
    const v = nick.trim();
    if (!v || v === (me.nickname || '') || nickSaving) return;
    setNickSaving(true);
    try { await daemonService.updateNickname(v); await refreshUser(); }
    catch (e: any) { alert({ title: i18n.t('오류'), message: e?.message || i18n.t('닉네임 저장에 실패했어요.') }); }
    finally { setNickSaving(false); }
  }, [nick, me.nickname, nickSaving, refreshUser, alert]);

  // 업데이트 자동 확인 — back 에서 최신 스토어 버전 조회 후 현재 버전과 비교(클릭 불필요).
  const runUpdateCheck = useCallback(async () => {
    setUpdState('checking');
    const u = await appUpdate.check(true);
    if (u.available) { setUpdUrl(appUpdate.storeUrl()); setUpdState('available'); }
    else setUpdState('latest'); // 확인 실패(스토어 미게시/네트워크)도 여기로 — 배너 쪽이 '모름'을 유지한다
  }, []);
  // 설정 열릴 때 자동 확인(사용자가 '확인' 누를 필요 없이).
  useEffect(() => { if (open) runUpdateCheck(); }, [open, runUpdateCheck]);

  const navItems = useMemo(() => {
    // 점수순(PC 와 같은 판정) — 제목이 맞는 화면이 먼저.
    const hit = searchSettings(NAV.map((n) => ({ key: n.key, label: i18n.t(n.label), keywords: [n.label, n.group, i18n.t(n.group), ...n.keywords.split(' ')] })), q) as { key: string }[] | null;
    return hit ? (hit.map((h) => NAV.find((n) => n.key === h.key)).filter(Boolean) as typeof NAV) : NAV;
  }, [q]);

  // 인라인 2단계 확인 — SettingsModal 은 네이티브 Modal 이라, useAppAlert 의 확인창(ModalProvider 가
  // 앱 루트에서 렌더)이 이 모달 "뒤"에 떠서 안 보인다 → 클릭해도 반응이 없어 보였음(로그아웃 먹통 버그).
  // 회원탈퇴처럼 버튼 자체를 눌러 확인하는 방식으로 바꿔 중첩 모달 문제를 회피한다.
  const onLogout = useCallback(async () => {
    if (!confirmLogout) { setConfirmLogout(true); setTimeout(() => setConfirmLogout(false), 4000); return; }
    setConfirmLogout(false);
    close();
    await logout();
  }, [confirmLogout, logout, S]);

  // 탈퇴 = 이메일 일치 입력 확인 방식(파괴적 작업 가드, 사용자 확정 스펙).
  //  버튼 1탭 → 확인 영역 펼침(이메일 입력), 계정 이메일과 정확히 일치할 때만 "영구 삭제" 활성.
  const onDelete = useCallback(async () => {
    if (!confirmDelete) { setConfirmDelete(true); setDeleteEmail(''); return; }
    // UI 가드와 동일하게 확인 문구("회원탈퇴") 일치만 검사(과거엔 이메일을 검사해 문구를 넣어도 무반응이던 버그).
    { const typed = deleteEmail.trim(); if (typed !== i18n.t('회원탈퇴') && typed !== '회원탈퇴') return; }
    if (deleting) return;
    // id 는 user 또는 loadMe 로 채워진 S.me 에서 — 없으면 토큰 기반 daemon/account 로 탈퇴(확실히 처리).
    const uid = (user as any)?.id ?? (S.me as any)?.id ?? null;
    setDeleting(true);
    try {
      if (uid != null) await authService.deleteUser(Number(uid));
      else await daemonService.deleteAccount();
      setConfirmDelete(false);
      setDeleteEmail('');
      close();
      await logout();
    } catch (e: any) {
      alert({ title: i18n.t('오류'), message: e?.message || i18n.t('회원 탈퇴 중 오류가 발생했어요.') });
    } finally {
      setDeleting(false);
    }
  }, [confirmDelete, deleteEmail, deleting, user, logout, alert, S]);

  // (기기 삭제 2탭은 `기기` 섹션 = E2eeSettingsCard 로 이동했다 — 그 행이 열쇠 해제/세대 회전까지
  //  함께 처리해야 하므로 목록과 같은 곳에 있어야 한다)

  // 보조 키보드(전역 특수키 패널/보조키바) 설정 — 모듈 레벨 상태와 실시간 공유.
  const kbOS = useKeyboardOS();
  const kaTheme = useKaTheme();
  const kaKeySize = useKaKeySize();
  const kaPanelKeySize = useKaPanelKeySize();
  // 기기별 표시 배율 — 터미널/에디터 폰트 크기(기기 로컬, 열려있는 모든 터미널·에디터 즉시 반영).
  const displayScale = useDisplayScale();
  const editorEngine = useEditorEngine();
  const silencePc = useSilenceWhenPcActive(); // PC 사용 중 이 폰 무음(기본 켬)
  // LAN 직결 토글(기기 로컬, 기본 켬) — AsyncStorage 'cpt.lanDirect'. 실제 경로 판정은 lanLink 가 한다.
  const [lanDirect, setLanDirect] = useState(lanLink.isEnabled());
  useEffect(() => { void lanLink.loadEnabled().then(setLanDirect); }, []);
  const kaEnabled = useKeyAssistEnabled();
  const dictOk = useDictationAllowed(); // 보조 키보드(기본 켬 — 외장 키보드 사용 시 끔)
  const { theme, setTheme, resolvedScheme } = useTheme(); // 앱 테마 — 전환은 페이드+전체 리마운트
  const uiFont = useUiFont(); // 인터페이스 글꼴(계정 동기화)
  const langSetting = useLangSetting(); // 화면 언어(계정 동기화)
  const codeFont = useCodeFont(); // 코드·터미널 글꼴(터미널 xterm + IDE 에디터, 기기 로컬)
  const termScheme = useTermScheme(); // 터미널 컬러 스킴(터미널 전용 팔레트, 기기 로컬)

  const renderContent = () => {
    const sec: Section = section ?? 'appearance';
    if (sec === 'agents') {
      // 연결된 PC 의 AI 에이전트 — 감지·연동 토글·설치까지 전부 폰에서 조작 가능(사용자 확정 2026-07-27).
      //  "어차피 폰에서 내 PC 터미널에 명령 입력할 수 있으니" — 설치도 그 터미널에서 눈에 보이게 돈다.
      //  (채팅 모드(베타)는 `실험실` 로 옮겼다 — 2026-08-14 사용자 확정.)
      return (
        <Card>
          <AgentsCard host={null} />
        </Card>
      );
    }
    if (sec === 'shares') return <SharesScreen />;
    if (sec === 'ssh' || sec === 'skills' || sec === 'plugins' || sec === 'accounts' || sec === 'localai' || sec === 'usage' || sec === 'cleanup' || sec === 'resources') return <ManageScreen kind={sec} onClose={close} />;
    if (sec === 'shortcuts') {
      // 명령 팔레트의 목록과 **같은 표**(palette/commands.ts)를 그린다 — 표에 줄을 더하면 두 곳에
      //  동시에 나타난다.
      return (
        <Card>
          <ShortcutSettings />
        </Card>
      );
    }
    if (sec === 'appearance') {
      // 모양 — 언어 + 테마 + 글꼴 2종(미리보기 드롭다운) + 터미널 스타일(미리보기 카드).
      //  언어·글꼴·터미널 스타일은 계정 전체 동기화(PC settings.js 와 목록/값 통일).
      return (
        <Card>
            <SectionTitle title={i18n.t('화면')} first />
            {/* 언어 — 계정 전체 동기화. 'system' 이 기본값이다(한국어를 박아 두면 해외 사용자가
                읽을 수 없는 화면에서 설정을 찾아 들어가야 한다). 목록의 이름은 그 언어 자신의 표기라
                번역하지 않는다 — 영어로 "Japanese" 라고 쓰면 일본어 쓰는 사람이 못 찾는다. */}
            <DropRow
              label={i18n.t('언어')}
              description={i18n.t('앱에 표시되는 언어예요.')}
              value={langSetting}
              options={langOptions().map((o) => ({
                v: o.value,
                label: o.value === 'system' ? i18n.t('시스템 언어') : o.label,
                sample: o.value === 'system' ? LANG_LABELS[deviceLang()] : '',
              }))}
              onChange={(v: LangSetting) => void setLangSetting(v)}
            />
            <Row label={i18n.t('테마')} description={i18n.t('시스템 설정을 따르거나 라이트·다크를 직접 고를 수 있어요.')} last>
              {/* 아이콘 세그(PC 미러) — 글자 3개보다 좁고 언어와 무관하다(사용자 요구 2026-07-28) */}
              <Seg
                value={theme}
                options={[
                  { v: 'system' as ThemePreference, label: i18n.t('시스템'), icon: (c) => <Desktop size={15} color={c} /> },
                  { v: 'light' as ThemePreference, label: i18n.t('라이트'), icon: (c) => <Sun size={15} color={c} /> },
                  { v: 'dark' as ThemePreference, label: i18n.t('다크'), icon: (c) => <Moon size={15} color={c} /> },
                ]}
                onChange={(v) => void setTheme(v)}
              />
            </Row>
            <SectionTitle title={i18n.t('글꼴')} />
            <DropRow
              label={i18n.t('인터페이스 글꼴')}
              value={uiFont}
              options={UI_FONT_OPTIONS.map((o) => ({ ...o, family: UI_NATIVE_FAMILY[o.v], sample: i18n.t('한글과 English 123') }))}
              onChange={(v: UiFont) => void setUiFont(v)}
            />
            <DropRow
              label={i18n.t('코드·터미널 글꼴')}
              value={codeFont}
              options={CODE_FONT_OPTIONS.map((o) => ({ ...o, family: MONO_NATIVE_FAMILY[o.v], sample: i18n.t('const 한글 = i => 0;') }))}
              onChange={(v: CodeFont) => void setCodeFont(v)}
              last
            />
            <SectionTitle title={i18n.t('터미널 스타일')} />
            <View style={{ paddingTop: 10 }}>
              <TermStyleCards value={termScheme} onChange={(v) => void setTermScheme(v)} variant={resolvedScheme} />
            </View>
            <Text style={{ fontSize: v2.font.size.caption, lineHeight: 18, color: C.text3, paddingTop: 14, paddingBottom: 10 }}>{i18n.t('글꼴·터미널 스타일은 계정의 모든 기기(PC·모바일)에 함께 적용돼요. 터미널 스타일은 테마(다크/라이트)에 맞는 변형이 자동 선택돼요.')}</Text>
        </Card>
      );
      /* 작업 스냅샷(자동 체크포인트) UI 는 MVP 범위 제외로 잠정 숨김(2026-07-21 결정).
         엔진(데몬 sync·back·클라우드 핸드오프)은 보존 — 되살리려면 이 섹션과
         IdeProjectContext 의 useDaemonAutoCheckpoint 배선을 이전 커밋에서 복원. */
    }
    if (sec === 'keyassist') {
      // 보조 키보드 — 전역 특수키 패널/보조키바(⌨︎). PC 에는 없는 화면이다(물리 키보드가 늘 있다).
      return (
        <Card>
          <Row label={i18n.t('보조 키보드 사용')} description={i18n.t('화면 아래에 Esc·Tab·Ctrl 같은 특수키 줄을 띄워요. 외장 키보드를 쓰면 꺼도 돼요.')}>
            <Toggle value={kaEnabled} onValueChange={(v) => void setKeyAssistEnabled(v)} />
          </Row>
          <Row label={i18n.t('받아쓰기')} description={i18n.t('마이크로 말한 글을 넣어요. 끄면 채팅과 보조키 패널의 마이크도 켜지지 않아요. 녹음은 저장하거나 서버로 보내지 않아요.')}>
            <Toggle value={dictOk} onValueChange={(v) => { if (v) void ensureDictationConsent(); else void setDictationAllowed(false); }} />
          </Row>
          <Row label={i18n.t('보조키 배치')}>
            <Seg value={kbOS} options={[{ v: 'win', label: 'Windows' }, { v: 'mac', label: 'Mac' }]} onChange={(v) => void setKeyboardOS(v)} />
          </Row>
          <Row label={i18n.t('배경 테마')}>
            <Seg value={kaTheme} options={[{ v: 'light', label: i18n.t('라이트') }, { v: 'dark', label: i18n.t('다크') }]} onChange={(v) => void setKaTheme(v)} />
          </Row>
          <Row label={i18n.t('보조키 크기')}>
            <Seg value={kaKeySize} options={[{ v: 'sm', label: i18n.t('작게') }, { v: 'md', label: i18n.t('보통') }, { v: 'lg', label: i18n.t('크게') }]} onChange={(v) => void setKaKeySize(v)} />
          </Row>
          <Row label={i18n.t('특수키 패널 크기')} last>
            <Seg value={kaPanelKeySize} options={[{ v: 'sm', label: i18n.t('작게') }, { v: 'md', label: i18n.t('보통') }, { v: 'lg', label: i18n.t('크게') }]} onChange={(v) => void setKaPanelKeySize(v)} />
          </Row>
        </Card>
      );
    }
    if (sec === 'display') {
      // 화면 표시 — 터미널/에디터 폰트 배율(기기 로컬). 작게=더 넓게, 크게=더 좁게 보인다.
      return (
        <Card>
          <View style={{ paddingVertical: 10 }}>
            <Text style={{ fontSize: v2.font.size.body, fontWeight: '500', color: C.text, marginBottom: 10 }}>{i18n.t('코드 편집기')}</Text>
            <View style={{ flexDirection: 'row', alignSelf: 'flex-start' }}>
              <Seg value={editorEngine} options={[{ v: 'cm6', label: i18n.t('새 편집기') }, { v: 'classic', label: i18n.t('이전 편집기') }]} onChange={(v) => setEditorEngine(v as EditorEngine)} />
            </View>
            <Text style={{ fontSize: v2.font.size.caption, lineHeight: 16, color: C.textDim, paddingTop: 8 }}>{i18n.t('이전 편집기는 문제가 있을 때만 쓰고, 다음 버전에서 없어져요.')}</Text>
          </View>
          <View style={{ paddingVertical: 10, borderTopWidth: 1, borderTopColor: C.border }}>
            <Text style={{ fontSize: v2.font.size.body, fontWeight: '500', color: C.text, marginBottom: 10 }}>{i18n.t('터미널·에디터 배율')}</Text>
            {/* 5단계 프리셋 — 좁은 화면에서도 안 넘치게 라벨 아래 별도 줄 배치 */}
            <View style={{ flexDirection: 'row', alignSelf: 'flex-start' }}>
              <Seg
                value={String(displayScale)}
                options={DISPLAY_SCALE_PRESETS.map((p) => ({ v: String(p), label: p === 1 ? '1×' : `${p}×` }))}
                onChange={(v) => void setDisplayScale(parseFloat(v))}
              />
            </View>
          </View>
          <Text style={{ fontSize: v2.font.size.caption, lineHeight: 16, color: C.textDim, paddingTop: 10, paddingBottom: 12, borderTopWidth: 1, borderTopColor: C.border }}>{i18n.t('이 기기에서 터미널과 코드 에디터의 글자 크기에만 적용돼요. 작게 하면 더 넓게 보여요.')}</Text>
        </Card>
      );
    }
    if (sec === 'notifications') {
      return (
        <Card>
          <Row label={i18n.t('PC 사용 중일 땐 이 기기 무음')} description={i18n.t('PC 앱을 보고 있을 때는 PC에서만 알리고, 자리를 비우면 이 기기로 알려줘요.')} last>
            <Toggle value={silencePc} onValueChange={(v) => { void setSilenceWhenPcActive(v); void api.push.setPreferences(!v); }} />
          </Row>
        </Card>
      );
    }
    if (sec === 'remote') {
      return (
        <Card>
          <Row label={i18n.t('같은 Wi-Fi에서 PC와 직접 연결')} description={i18n.t('가능하면 PC와 직접 연결하고, 연결할 수 없으면 자동으로 서버를 경유해요.')} last>
            <Toggle value={lanDirect} onValueChange={(v) => { setLanDirect(v); void lanLink.setEnabled(v); }} />
          </Row>
        </Card>
      );
    }
    if (sec === 'about') {
      return (
        <Card>
          <Row label={i18n.t('버전')}>
            <Text style={{ fontSize: v2.font.size.body, color: C.text2 }}>CodingPT {curVersion}</Text>
          </Row>
          {/* 업데이트 = 열리면 자동 확인. 새 버전 있으면 [업데이트] 버튼(→스토어), 없으면 '최신 버전입니다' */}
          <Row label={i18n.t('업데이트')} last>
            {updState === 'available' ? (
              <Button label={i18n.t('업데이트')} size="sm" variant="primary" onPress={() => { if (updUrl) Linking.openURL(updUrl).catch(() => {}); }} />
            ) : updState === 'checking' ? (
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <ActivityIndicator size="small" color={C.textDim} />
                <Text style={{ fontSize: v2.font.size.body, color: C.text2 }}>{i18n.t('확인 중…')}</Text>
              </View>
            ) : (
              <Text style={{ fontSize: v2.font.size.body, color: C.text2 }}>{i18n.t('최신 버전입니다')}</Text>
            )}
          </Row>
        </Card>
      );
    }
    // account
    return (
      <>
        {/* 프로필 카드(닉네임 편집 + 이메일) — 계정 섹션 최상단 */}
        <Card>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: C.elevated2, alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: C.border }}>
              <Text style={{ fontSize: v2.font.size.display, fontWeight: '600', color: C.text2 }}>{initial}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              {/* 닉네임 편집 인풋 + 저장(PC settings.js 미러). 변경이 있을 때만 저장 버튼 활성 */}
              <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                <KeyTextInput
                  value={nick}
                  onChangeText={setNick}
                  placeholder={i18n.t('닉네임')}
                  placeholderTextColor={C.textDim}
                  maxLength={40}
                  autoCorrect={false}
                  onSubmitEditing={saveNick}
                  style={{ flex: 1, minWidth: 0, fontSize: v2.font.size.body, fontWeight: '600', color: C.text, borderWidth: 1, borderColor: C.borderControl, borderRadius: R.sm, paddingHorizontal: 10, paddingVertical: 7 }}
                />
                <Button
                  label={i18n.t('저장')}
                  onPress={saveNick}
                  disabled={!nickDirty || nickSaving}
                  busy={nickSaving}
                  variant={nickDirty ? 'primary' : 'secondary'}
                  size="sm"
                />
              </View>
              {email ? <Text style={{ fontSize: v2.font.size.caption, color: C.textDim, marginTop: 6 }} numberOfLines={1}>{email}</Text> : null}
            </View>
          </View>
        </Card>
        {/* 기기 = **두 그룹 카드**(`이 기기` / `다른 기기`, ★ 개정 9). 구 '내 기기' 표와 구 '종단간 암호화'
            카드는 2026-07-27 에 기기 행으로 흡수됐다(같은 기기가 두 목록에 중복 등장 + 열쇠 상태는 기기의
            속성 = 행이 단일 진실). 구조는 PC settings.js 와 동일하다. */}
        <E2eeSettingsCard />
        {/*  ★ 개정 9(2026-07-28 사용자 확정): 로그아웃·회원 탈퇴는 **계정 화면 맨 아래**다(3플랫폼 동일).
             원문 — "로그아웃과 회원탈퇴는 설정 > 계정에서 제일 아래로 내려줘! pc, andorid, ios 다!"
             이유: 둘은 파괴적·희귀 동작인데 프로필 바로 밑(첫 화면 상단)에 있어 매일 보는 기기 관리보다
             먼저 읽혔다. 순서 = 프로필 → 이 기기 → 다른 기기 → 로그아웃 → 회원 탈퇴. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingVertical: 16, borderBottomWidth: 1, borderBottomColor: C.border }}>
          <Text style={{ flex: 1, fontSize: v2.font.size.body, color: C.text }}>{i18n.t('이 기기에서 로그아웃')}</Text>
          <Button
            label={confirmLogout ? i18n.t('정말 로그아웃?') : i18n.t('로그아웃')}
            onPress={onLogout}
            variant="secondary"
            size="sm"
            style={confirmLogout ? { backgroundColor: C.elevated2 } : undefined}
          />
        </View>
        <View style={{ paddingVertical: 16, gap: 10 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <Text style={{ flex: 1, fontSize: v2.font.size.caption, lineHeight: 18, color: C.text3 }}>{i18n.t('회원 탈퇴 시 계정과 모든 데이터가 삭제되며 되돌릴 수 없습니다.')}</Text>
            {!confirmDelete ? (
              <Button label={i18n.t('회원 탈퇴')} onPress={onDelete} variant="danger" size="sm" />
            ) : (
              <Button label={i18n.t('취소')} onPress={() => { setConfirmDelete(false); setDeleteEmail(''); }} variant="secondary" size="sm" />
            )}
          </View>
          {confirmDelete ? (() => {
            // "회원탈퇴" 문구 입력 가드 — 정확히 입력해야 "영구 삭제" 활성(파괴적 작업 확인).
            //  화면에 보이는 단어(번역본)를 입력해도, 원문을 입력해도 통과한다.
            const typed = deleteEmail.trim();
            const match = typed === i18n.t('회원탈퇴') || typed === '회원탈퇴';
            return (
              /*  ★ 개정 10(사용자 확정): 경고색은 **[영구 삭제] 버튼 하나만**. 박스 테두리·문구·입력창까지
                   붉게 칠하면 화면이 통째로 경고가 되어 오히려 안 읽힌다(원문: "과한 색상 사용은 ai스러움"). */
              <View style={{ gap: 8, padding: 12, borderRadius: R.md, borderWidth: 1, borderColor: C.border, backgroundColor: C.elevated }}>
                <Text style={{ fontSize: v2.font.size.caption, color: C.text2 }}>

                  {i18n.t('계속하려면')} <Text style={{ color: C.text, fontWeight: '600' }}>{i18n.t('회원탈퇴')}</Text>  {i18n.t('를 입력하세요.')}
                </Text>
                <KeyTextInput
                  value={deleteEmail}
                  onChangeText={setDeleteEmail}
                  placeholder={i18n.t('회원탈퇴')}
                  placeholderTextColor={C.textDim}
                  autoCapitalize="none"
                  autoCorrect={false}
                  style={{ borderWidth: 1, borderColor: C.borderControl, borderRadius: R.sm, paddingHorizontal: 10, paddingVertical: 8, color: C.text, fontSize: v2.font.size.small }}
                />
                <Button
                  label={deleting ? i18n.t('탈퇴 처리 중…') : i18n.t('영구 삭제')}
                  onPress={onDelete}
                  disabled={!match || deleting}
                  busy={deleting}
                  variant="danger"
                  stretch
                />
              </View>
            );
          })() : null}
        </View>

      </>
    );
  };

  const rail = (
    <Rail q={q} setQ={setQ} navItems={navItems} section={section ?? 'appearance'} setSection={setSection} />
  );

  // narrow 마스터 목록 — 카테고리를 고르면 해당 설정 뎁스로 이동한다.
  const narrowMasterList = (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 56, paddingLeft: 18, paddingRight: 8 }}>
        <Text style={{ flex: 1, fontSize: 20, fontWeight: '600', color: C.text, letterSpacing: -0.2 }}>{i18n.t('설정')}</Text>
        <IconButton icon={X} accessibilityLabel={i18n.t('닫기')} onPress={close} />
      </View>
      <Rail full q={q} setQ={setQ} navItems={navItems} section={section ?? 'appearance'} setSection={setSection} />
    </View>
  );

  // narrow 상세 뎁스 — 뒤로(←) + 섹션 제목 + 닫기(X).
  const narrowDetail = (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', height: 56, paddingLeft: 4, paddingRight: 8 }}>
        <IconButton icon={CaretLeft} accessibilityLabel={i18n.t('뒤로')} onPress={() => setSection(null)} />
        <Text numberOfLines={1} style={{ flex: 1, fontSize: 20, fontWeight: '600', color: C.text, letterSpacing: -0.2 }}>{i18n.t(NAV.find((n) => n.key === section)?.label ?? '설정')}</Text>
        <IconButton icon={X} accessibilityLabel={i18n.t('닫기')} onPress={close} />
      </View>
      <ScrollView contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 4, paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {renderContent()}
      </ScrollView>
    </View>
  );

  // 좁은 폭(폰) + iOS 에서만 pageSheet — 네이티브 카드 + 스와이프로 닫기(원문 지시: 태블릿은 여전히
  //  가운데 떠 있는 카드로 유지). Android narrow 는 기존 전체화면 투명 Modal 그대로.
  const iosPageSheet = Platform.OS === 'ios' && !isWide;

  return (
    <Modal
      visible={open}
      transparent={!iosPageSheet}
      presentationStyle={iosPageSheet ? 'pageSheet' : undefined}
      animationType={iosPageSheet ? 'slide' : 'fade'}
      supportedOrientations={MODAL_ORIENTATIONS}
      onRequestClose={close}
    >
      {iosPageSheet ? (
        <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.base }}>
          {section === null ? narrowMasterList : narrowDetail}
        </SafeAreaView>
      ) : (
        <View style={{ flex: 1, backgroundColor: C.scrim, justifyContent: isWide ? 'center' : 'flex-start', alignItems: isWide ? 'center' : 'stretch' }}>
          <Pressable style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} onPress={close} />
          {isWide ? (
            <View style={{ width: '92%', maxWidth: 1000, height: '88%', maxHeight: 700, backgroundColor: C.elevated, borderRadius: v2.radius.xl, borderWidth: 1, borderColor: C.border, overflow: 'hidden', flexDirection: 'row' }}>
              {rail}
              <View style={{ flex: 1 }}>
                {/* 헤더 라인 = 섹션 제목 + 닫기(X). 제목은 콘텐츠에서 별도로 그리지 않는다(중복 방지) */}
                <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: 64, paddingLeft: 32, paddingRight: 20 }}>
                  <Text style={{ fontSize: 20, fontWeight: '600', color: C.text, letterSpacing: -0.2 }}>{i18n.t(NAV.find((n) => n.key === (section ?? 'appearance'))?.label ?? '화면 및 편집')}</Text>
                  <IconButton icon={X} accessibilityLabel={i18n.t('닫기')} onPress={close} />
                </View>
                <ScrollView contentContainerStyle={{ paddingHorizontal: 32, paddingTop: 4, paddingBottom: 48, width: '100%', maxWidth: 744, alignSelf: 'center' }} keyboardShouldPersistTaps="handled">
                  {renderContent()}
                </ScrollView>
              </View>
            </View>
          ) : (
            <SafeAreaView edges={['top', 'bottom']} style={{ flex: 1, backgroundColor: C.base }}>
              {section === null ? narrowMasterList : narrowDetail}
            </SafeAreaView>
          )}
        </View>
      )}
      {/* 네이티브 Modal 윈도 안에도 전역 키보드 액세서리 오버레이 */}
      <KeyAssistOverlay inModal />
    </Modal>
  );
}
