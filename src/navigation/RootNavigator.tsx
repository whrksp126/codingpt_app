import React from 'react';
import { PanResponder, Platform, View, useWindowDimensions } from 'react-native';
import { NavigationContainer, DefaultTheme, DarkTheme } from '@react-navigation/native';
import { useTheme } from '../contexts/ThemeContext';
import {
  createNativeStackNavigator,
  type NativeStackNavigationOptions,
} from '@react-navigation/native-stack';
import { v2 } from '../theme/v2Tokens';

// Screens (탭 루트)
import LessonListScreen from '../screens/Lesson/LessonListScreen';
import ClassDetailScreen from '../screens/Lesson/ClassDetailScreen';

// Screens (공유 상세/학습 플로우)
import LessonDetailScreen from '../screens/Lesson/LessonDetailScreen';
import ClassProgressScreen from '../screens/Lesson/classProgressScreen';
import LessonLearningScreenV5 from '../screens/Lesson/LessonLearningScreenV5';
import LessonReportPage from '../screens/Lesson/LessonReportPage';
import LessonOutlineScreen from '../screens/Lesson/LessonOutlineScreen';
import HtmlLessonScreen from '../screens/Lesson/HtmlLessonScreen';

// modals
import BaseModal from '../components/Modal/BaseModal';

// 좌측 사이드바 — 폰=오버레이 드로어 / 태블릿=도킹
import { DrawerProvider, useDrawer } from '../contexts/DrawerContext';
import { MyInfoProvider } from '../contexts/MyInfoContext';
import { HomeActionProvider } from '../contexts/HomeActionContext';
import AppDrawer from '../components/AppDrawer';
import SidebarContent from '../components/SidebarContent';
import WorkspaceView from '../workspace/WorkspaceView';
import ConnectionOnboardingGate from '../components/onboarding/ConnectionOnboardingGate';
import NotifSound from '../components/NotifSound';
import MyInfoSheet from '../components/MyInfoSheet';
import NewWorkspaceSheet from '../components/NewWorkspaceSheet';
import NotificationsPanel from '../components/NotificationsPanel';
import TasksDashboardHost from '../workspace/tasks/TasksDashboardHost';
import NewTaskSheet from '../workspace/tasks/NewTaskSheet';
import IssuesHost from '../workspace/issues/IssuesHost';
import JumpHost from '../workspace/jump/JumpHost';
import VaultHost from '../workspace/conv/VaultHost';
import GitHost from '../workspace/git/GitHost';
import HomeHost, { HomeTabBar } from '../workspace/home/HomeHost';
import ChannelsHost from '../workspace/channels/ChannelsHost';
import DispatchSheet from '../workspace/dispatch/DispatchSheet';
import OrchSheet from '../workspace/orch/OrchSheet';
import AutoHost from '../workspace/auto/AutoHost';
import PcSettingsSheet from '../components/PcSettingsSheet';
import { AppAlertHost } from '../components/AppAlert';
import ApprovalHost from '../components/approval/ApprovalHost';
import AppBackHandler from './AppBackHandler';
import PaywallSheet from '../components/Billing/PaywallSheet';
import { useResponsive } from '../hooks/useResponsive';
import { useSidebarWidth, setSidebarWidth, clampSbWidth, getSidebarWidth } from '../workspace/sidebarWidth';

// 타입
import type {
  RootStackParamList,
  LearnTabStackParamList,
  LessonFlowStackParamList,
} from './types';

/** ----------------------------------------------------------------
 * 모달 래퍼 컴포넌트 (네비게이션 호환)
 * -------------------------------------------------------------- */
function BaseModalScreen() {
  return (
    <BaseModal
      visible={true}
      onClose={() => { }}
      children={<></>}
    />
  );
}

/** ----------------------------------------------------------------
 * 네비게이터 인스턴스
 * -------------------------------------------------------------- */
const RootStack = createNativeStackNavigator<RootStackParamList>();
const LessonFlowStack = createNativeStackNavigator<LessonFlowStackParamList>();
const LearnTabStack = createNativeStackNavigator<LearnTabStackParamList>();

/** ----------------------------------------------------------------
 * 공통 스택 옵션
 * -------------------------------------------------------------- */
const commonStackScreenOptions: NativeStackNavigationOptions = {
  headerShown: false,
  headerLargeTitle: false,
  animation: 'slide_from_right',
  headerShadowVisible: false,
  headerTitleAlign: Platform.OS === 'android' ? 'left' : undefined,
};

/** ----------------------------------------------------------------
 * 탭 내부 스택들 (루트는 얕게 유지)
 * -------------------------------------------------------------- */
function LearnTabNavigator() {
  return (
    <LearnTabStack.Navigator screenOptions={commonStackScreenOptions}>
      <LearnTabStack.Screen name="MyLessonsScreen" component={LessonListScreen} />
      <LearnTabStack.Screen name="ClassDetail" component={ClassDetailScreen} />
    </LearnTabStack.Navigator>
  );
}

/** ----------------------------------------------------------------
 * 전역 공유 레슨 플로우 (어디서든 push)
 * -------------------------------------------------------------- */
function LessonFlowNavigator() {
  return (
    <LessonFlowStack.Navigator screenOptions={commonStackScreenOptions}>
      <LessonFlowStack.Screen name="LessonDetail" component={LessonDetailScreen} />
      <LessonFlowStack.Screen name="ClassProgress" component={ClassProgressScreen} />
      <LessonFlowStack.Screen name="LessonLearning" component={LessonLearningScreenV5} />
      <LessonFlowStack.Screen name="HtmlLessonScreen" component={HtmlLessonScreen} />
      <LessonFlowStack.Screen name="LessonReport" component={LessonReportPage} />
      <LessonFlowStack.Screen name="LessonOutline" component={LessonOutlineScreen} />
    </LessonFlowStack.Navigator>
  );
}

// 반응형 셸:
//  · 태블릿(넓은 화면)=좌측 도킹 사이드바 + 메인 (row). 도킹은 기본 열림, 토글로 접기.
//  · 폰=메인 풀스크린 + AppDrawer 오버레이(햄버거로 열기).
// 사이드바 우측 테두리 리사이즈 핸들 — 드래그로 폭 조절(PC .sb-resizer 미러, 최소/최대 클램프).
function SidebarResizeHandle({ winW }: { winW: number }) {
  const winWRef = React.useRef(winW); winWRef.current = winW;
  const startW = React.useRef(0);
  const [drag, setDrag] = React.useState(false);
  const pan = React.useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        startW.current = clampSbWidth(getSidebarWidth(), winWRef.current);
        setDrag(true);
      },
      onPanResponderMove: (_e, g) => { setSidebarWidth(clampSbWidth(startW.current + g.dx, winWRef.current), false); },
      onPanResponderRelease: (_e, g) => { setSidebarWidth(clampSbWidth(startW.current + g.dx, winWRef.current)); setDrag(false); },
      onPanResponderTerminate: () => setDrag(false),
    }),
  ).current;
  return (
    <View
      {...pan.panHandlers}
      style={{ position: 'absolute', top: 0, bottom: 0, right: -7, width: 14, zIndex: 40 }}
    >
      {/* 잡았을 때 = 중립 테두리색(액센트 아님)으로 굵게만 표시 */}
      {drag ? <View style={{ position: 'absolute', top: 0, bottom: 0, left: 5, width: 3, backgroundColor: v2.colors.borderControl }} /> : null}
    </View>
  );
}

function ShellLayout() {
  const { isWide } = useResponsive();
  const { dockedOpen } = useDrawer();
  const showDocked = isWide && dockedOpen;
  const { width: winW } = useWindowDimensions();
  const sbW = clampSbWidth(useSidebarWidth(), winW);
  // 연동 전에는 태블릿의 도킹 사이드바까지 포함한 셸 전체를 숨긴다.
  // 게이트를 메인 칼럼 안에 두면 넓은 화면에서만 사이드바가 먼저 노출되어
  // 폰/Android와 서로 다른 반쪽짜리 온보딩 화면이 된다.
  return (
    <ConnectionOnboardingGate>
      <View style={{ flex: 1, flexDirection: 'row' }}>
        {showDocked ? (
          <View style={{ width: sbW, borderRightWidth: 1, borderRightColor: v2.colors.border, backgroundColor: v2.colors.surface }}>
            <SidebarContent />
            <SidebarResizeHandle winW={winW} />
          </View>
        ) : null}
        <View style={{ flex: 1 }}>
          {/* 메인 = PC식 워크스페이스뷰(타일 pane). 기존 홈/프로젝트/배우기 탭 셸 대체. */}
          <WorkspaceView />
          {/* 폰 홈(하단 탭) — 워크스페이스 바로 위, 다른 장소들 아래. */}
          <HomeHost />
          {/* 진행 현황 — 메인 자리의 장소(모달 아님, 2026-09-29). 워크스페이스 **바로 위** 형제로 둬야
              아래 시트·드로어·알럿이 그 위에 뜬다(겹침은 형제 순서로만 — zIndex 를 주면 드로어를 덮는다). */}
          <TasksDashboardHost />
          {/* Tasks(이슈) — 같은 규칙의 형제 장소(사이드바 Tasks 행). */}
          <IssuesHost />
          {/* 알림 채널 — 같은 규칙의 형제 장소(사이드바 알림 채널 행·푸시 codingpt://channel/<id>). */}
          <ChannelsHost />
          <HomeTabBar />
          {/* Git(변경·PR) — 위 장소들과 홈을 덮는 전체 화면. 여는 쪽은 gitUi.openGit. */}
          <GitHost />
          {/* 세션 보관함 — 전체 화면 모달. 여는 쪽은 convUi.openVault. */}
          <VaultHost />
          {/* 새 알림 도착 효과음(포그라운드) — 0x0 히든 플레이어 */}
          <NotifSound />
          {/* 내 정보 시트(아래) → 드로어(위) 순서로 오버레이. */}
          <MyInfoSheet />
          {/* '+' 새 워크스페이스 생성 방식 선택(내 PC 폴더 / GitHub / 클라우드) */}
          <NewWorkspaceSheet />
          {/* 폰에서만 오버레이 드로어. 태블릿은 위 도킹 사이드바 사용. */}
          {!isWide ? <AppDrawer /> : null}
          {/* 알림 드롭다운 — 셸 레벨 1회 마운트(사이드바 접힘 상태에서도 벨로 바로 연다). */}
          <NotificationsPanel />
          {/* 새 작업 시트 — 셸 레벨 1회. 여는 쪽은 tasksUi 모듈 스토어. */}
          <NewTaskSheet />
          {/* 어디든 이동(검색) — 셸 레벨 1회. 여는 쪽은 jumpUi(홈·호스트 화면·단축키). */}
          <JumpHost />
          {/* 한 줄 지시 시트 · PC 설정 시트 — 셸 레벨 1회. 여는 쪽은 각 모듈 스토어(openDispatch / openPcSettings). */}
          <DispatchSheet />
          {/* 오케스트레이션 묶음 상세 — 셸 레벨 1회. 여는 쪽은 사이드바의 묶음·워커 행(orchUi). */}
          <OrchSheet />
          <AutoHost />
          <PcSettingsSheet />
          {/* 원격 승인 카드(딥링크/알림 탭 진입) — 셸 레벨 1회. 화면 안 인라인 배너는 pane 쪽. */}
          <ApprovalHost />
          {/* (★ 개정 12: 기기 승인 시트·연동 안내 화면 삭제 — 승인 절차 자체를 없앴다.
               연동은 설정 > 계정 > 기기에서 코드로 한다: 한쪽이 코드를 띄우고 다른 쪽이 입력.) */}
          {/* 앱 공통 커스텀 알럿(호스트 오프라인 안내 등) — 최상위. */}
          <AppAlertHost />
          {/* 결제 페이월 — 전역 마운트(내 정보 시트에서 '플랜 관리' 눌러도 동작). */}
          <PaywallSheet />
          {/* 전역 하드웨어 뒤로가기: 드로어 닫기 + 메인 탭 더블백 종료 */}
          <AppBackHandler />
        </View>
      </View>
    </ConnectionOnboardingGate>
  );
}

// 하단 탭 대신 좌측 사이드바 사용.
function Tabs() {
  return (
    <DrawerProvider>
      <MyInfoProvider>
        <HomeActionProvider>
          <ShellLayout />
        </HomeActionProvider>
      </MyInfoProvider>
    </DrawerProvider>
  );
}

/** ----------------------------------------------------------------
 * 루트 스택
 * - Tabs (하단 탭)
 * - LessonFlow (전역 공유 상세/학습 플로우)
 * -------------------------------------------------------------- */
export default function RootNavigator() {
  const { resolvedScheme } = useTheme();
  const isDark = resolvedScheme === 'dark';
  const baseTheme = isDark ? DarkTheme : DefaultTheme;
  // 내비 배경 = 앱 콘텐츠 배경 토큰(렌더 시점 조회 — 테마 전환 즉시 반영)
  const theme = {
    ...baseTheme,
    colors: {
      ...baseTheme.colors,
      background: v2.colors.base,
      card: v2.colors.base,
    },
  };

  return (
    <NavigationContainer theme={theme}>
      <RootStack.Navigator screenOptions={{ animation: 'slide_from_right', headerShown: false }}>
        {/* ✅ 하단 탭 */}
        <RootStack.Screen name="Tabs" component={Tabs} />

        {/* ✅ 전역 공유 레슨 플로우 (항상 Tabs 위로 push) */}
        <RootStack.Screen name="LessonFlow" component={LessonFlowNavigator} />

        {/* (구) 전역 설정 플로우 제거 — 설정/테마/후기는 내 정보 시트 패널로 통합됨 */}

        {/* ✅ 여러 종류 모달 등록 */}
        <RootStack.Screen
          name="BaseModal"
          component={BaseModalScreen}
          options={{ presentation: 'modal', animation: 'fade' }}
        />

        {/* 배우기 카탈로그 — 내 정보 → 배우기 진입(구 myLessons 탭 대체) */}
        <RootStack.Screen name="LearnCatalog" component={LearnTabNavigator} />

        {/* 모바일 IDE 는 더 이상 네비게이션 화면이 아님 — IndexScreen 의 MobileIDEHost 오버레이가 상주
            (언마운트 없이 보임/숨김 → 닫았다 열어도 직전 상태 유지). 진입은 useIdeProject().openIde. */}
      </RootStack.Navigator>
    </NavigationContainer>
  );
}
