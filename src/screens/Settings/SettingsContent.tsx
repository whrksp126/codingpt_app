import React from 'react';
import { View, Text, ScrollView, Pressable } from 'react-native';
import { useAppAlert } from '../../hooks/useAppAlert';
import { GoogleSignin } from '@react-native-google-signin/google-signin';
import AsyncStorage from '@react-native-async-storage/async-storage';
import DeviceInfo from 'react-native-device-info';
import { CaretRight, WindowsLogo, AppleLogo } from '../../components/icons';

import AuthStorage from '../../utils/storage';
import { useAuth } from '../../contexts/AuthContext';
import { useMyInfo } from '../../contexts/MyInfoContext';
import { useTheme } from '../../contexts/ThemeContext';
import { useKeyboardOS, setKeyboardOS } from '../../utils/keyboardOSSetting';
import { authService } from '../../services/authService';
import { Label } from '../../components/v2/primitives';
import { v2 } from '../../theme/v2Tokens';
import * as i18n from '../../i18n/index.ts';

const C = v2.colors;
const R = v2.radius;

type RowProps = {
  label: string;
  value?: string;
  onPress?: () => void;
  last?: boolean;
  danger?: boolean;
  toggle?: boolean;
  on?: boolean;
};

function Row({ label, value, onPress, last, danger, toggle, on }: RowProps) {
  const valueMono = value ? /[0-9@.]/.test(value) : false;
  return (
    <Pressable
      onPress={onPress}
      android_ripple={onPress ? { color: C.elevated2 } : undefined}
      style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 13, paddingHorizontal: 15, borderBottomWidth: last ? 0 : 1, borderBottomColor: C.border }}
    >
      <Text style={{ flex: 1, fontSize: 14.5, color: danger ? C.error : C.text }}>{label}</Text>
      {value ? (
        <Text style={{ fontSize: 13.5, color: C.textDim, fontFamily: valueMono ? v2.font.mono : v2.font.sans }}>{value}</Text>
      ) : null}
      {toggle ? (
        <View style={{ width: 42, height: 25, borderRadius: 999, backgroundColor: on ? C.text : C.borderControl, justifyContent: 'center' }}>
          <View style={{ width: 19, height: 19, borderRadius: 999, backgroundColor: C.base, marginLeft: on ? 20 : 3 }} />
        </View>
      ) : null}
      {!toggle && !danger ? <CaretRight size={15} color={C.textDim} /> : null}
    </Pressable>
  );
}

// 보조키 배치(Windows/Mac) 전용 행 — 우측 화살표 대신 OS 아이콘 세그먼트 토글.
function KeyboardOSRow({ os, onChange, last }: { os: 'win' | 'mac'; onChange: (v: 'win' | 'mac') => void; last?: boolean }) {
  const Seg = ({ value, Icon }: { value: 'win' | 'mac'; Icon: any }) => {
    const active = os === value;
    return (
      <Pressable
        onPress={() => onChange(value)}
        style={{ width: 44, height: 28, alignItems: 'center', justifyContent: 'center', borderRadius: 999, backgroundColor: active ? C.text : 'transparent' }}
      >
        <Icon size={18} color={active ? C.base : C.textDim} weight={active ? 'fill' : 'regular'} />
      </Pressable>
    );
  };
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 9, paddingHorizontal: 15, borderBottomWidth: last ? 0 : 1, borderBottomColor: C.border }}>
      <Text style={{ flex: 1, fontSize: 14.5, color: C.text }}>{i18n.t('보조키 배치')}</Text>
      <View style={{ flexDirection: 'row', padding: 2, borderRadius: 999, backgroundColor: C.elevated2 }}>
        <Seg value="win" Icon={WindowsLogo} />
        <Seg value="mac" Icon={AppleLogo} />
      </View>
    </View>
  );
}

function Group({ label, children }: { label?: string; children: React.ReactNode }) {
  return (
    <View style={{ marginBottom: 22 }}>
      {label ? <Label style={{ marginBottom: 8, paddingHorizontal: 2 }}>{label}</Label> : null}
      <View style={{ borderWidth: 1, borderColor: C.border, borderRadius: R.lg, overflow: 'hidden', backgroundColor: C.surface }}>
        {children}
      </View>
    </View>
  );
}

// 설정 본문 — 환경 / 정보 / 로그아웃. (계정·회원탈퇴는 계정 뎁스(AccountContent)로 이동)
const SettingsContent: React.FC = () => {
  const { logout } = useAuth();
  const { theme } = useTheme();
  const { pushTheme, pushReviews } = useMyInfo();
  const { confirm, alert } = useAppAlert();
  const [notify, setNotify] = React.useState(true);
  const keyboardOS = useKeyboardOS(); // 코드 에디터 보조키(특수키 패널) 배치 — Windows/Mac

  const themeLabel = theme === 'light' ? i18n.t('라이트') : theme === 'system' ? i18n.t('시스템') : i18n.t('다크');
  const soon = (what: string) => alert({ title: what, message: i18n.t('곧 만나요! 준비 중인 기능이에요.') });

  const performLocalSignOut = async () => {
    try {
      await GoogleSignin.signOut();
    } catch (googleError) {
      console.log('Google 로그아웃 실패 (무시):', googleError);
    }
    await AsyncStorage.removeItem('accessToken');
    await AsyncStorage.removeItem('refreshToken');
    await AuthStorage.clearUserData();
    logout();
  };

  const handleLogout = async () => {
    const ok = await confirm({ title: i18n.t('로그아웃'), message: i18n.t('정말 로그아웃하시겠습니까?'), confirmText: i18n.t('로그아웃'), danger: true });
    if (!ok) return;
    try {
      await authService.logout();
    } catch (e) {
      console.log('서버 로그아웃 실패 (무시):', e);
    }
    await performLocalSignOut();
  };

  return (
    <ScrollView style={{ flex: 1, backgroundColor: C.base }} contentContainerStyle={{ paddingHorizontal: 20, paddingTop: 6, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
      <Group label={i18n.t('환경')}>
        <Row label={i18n.t('테마')} value={themeLabel} onPress={pushTheme} />
        <Row label={i18n.t('알림')} toggle on={notify} onPress={() => setNotify((v) => !v)} />
        <Row label={i18n.t('에디터 설정')} value={i18n.t('줄바꿈 · 글자 크기')} onPress={() => soon(i18n.t('에디터 설정'))} />
        <KeyboardOSRow os={keyboardOS} onChange={setKeyboardOS} />
        <Row label={i18n.t('언어')} value={i18n.t('한국어')} onPress={() => soon(i18n.t('언어 설정'))} last />
      </Group>

      <Group label={i18n.t('정보')}>
        <Row label={i18n.t('후기')} onPress={pushReviews} />
        <Row label={i18n.t('서비스 약관')} onPress={() => soon(i18n.t('서비스 약관'))} />
        <Row label={i18n.t('개인정보 처리방침')} onPress={() => soon(i18n.t('개인정보 처리방침'))} />
        <Row label={i18n.t('버전 정보')} value={DeviceInfo.getVersion()} last />
      </Group>

      <Group>
        <Row label={i18n.t('로그아웃')} danger onPress={handleLogout} last />
      </Group>
    </ScrollView>
  );
};

export default SettingsContent;
