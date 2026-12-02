// 봇 마스코트(참고 앱 mobile/assets/bot-mascots, MIT — LICENSE-mascots.txt). 임시: 나중에 AI 생성 아바타로 교체(2026-11-27 사용자 결정).
//  avatar = 마스코트 id 또는 https 이미지. 서버 기본값은 id 해시(channelService.defaultAvatar)와 같은 목록 순서.
import type { ImageSourcePropType } from 'react-native';
export const MASCOTS = ["A1", "B1", "D1", "E1", "F1", "G1", "H1", "H2", "I1", "J1", "K2", "L2", "M1", "N1", "O1", "P3", "Q1", "R3", "S2", "T1"] as const;
const SRC: Record<string, ImageSourcePropType> = {
  A1: require('../../assets/bot-mascots/A1.webp'),
  B1: require('../../assets/bot-mascots/B1.webp'),
  D1: require('../../assets/bot-mascots/D1.webp'),
  E1: require('../../assets/bot-mascots/E1.webp'),
  F1: require('../../assets/bot-mascots/F1.webp'),
  G1: require('../../assets/bot-mascots/G1.webp'),
  H1: require('../../assets/bot-mascots/H1.webp'),
  H2: require('../../assets/bot-mascots/H2.webp'),
  I1: require('../../assets/bot-mascots/I1.webp'),
  J1: require('../../assets/bot-mascots/J1.webp'),
  K2: require('../../assets/bot-mascots/K2.webp'),
  L2: require('../../assets/bot-mascots/L2.webp'),
  M1: require('../../assets/bot-mascots/M1.webp'),
  N1: require('../../assets/bot-mascots/N1.webp'),
  O1: require('../../assets/bot-mascots/O1.webp'),
  P3: require('../../assets/bot-mascots/P3.webp'),
  Q1: require('../../assets/bot-mascots/Q1.webp'),
  R3: require('../../assets/bot-mascots/R3.webp'),
  S2: require('../../assets/bot-mascots/S2.webp'),
  T1: require('../../assets/bot-mascots/T1.webp'),
};
export function avatarSource(a: string | null | undefined): ImageSourcePropType {
  if (a && SRC[a]) return SRC[a];
  if (a && /^https:\/\//.test(a)) return { uri: a };
  return SRC.A1;
}
