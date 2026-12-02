// 터미널 찾기 막대(묶음 H #26) — 참고 앱 TerminalSearch 의 구성(입력 · Aa · .* · 개수 · 이전/다음 · 닫기).
import React, { useEffect, useRef, useState } from 'react';
import { Text, TextInput, TouchableOpacity, View } from 'react-native';
import { CaretDown, CaretUp, X } from '../components/icons';
import { v2 } from '../theme/v2Tokens';
import * as i18n from '../i18n/index.ts';
import type { TerminalHandle } from '../components/module/ide/TerminalWebView';

export interface TermFind { n: number; i: number; more: boolean; bad?: boolean }

const TermSearchBar: React.FC<{ term: React.RefObject<TerminalHandle>; result: TermFind | null; onClose: () => void }> = ({ term, result, onClose }) => {
  const C = v2.colors;
  const [q, setQ] = useState('');
  const [cs, setCs] = useState(false);
  const [re, setRe] = useState(false);
  const first = useRef(true);
  useEffect(() => {
    if (first.current) { first.current = false; return undefined; }
    const h = setTimeout(() => term.current?.find(q, { cs, re }, 0), 120);
    return () => clearTimeout(h);
  }, [q, cs, re, term]);
  useEffect(() => () => { term.current?.find('', {}, 0); }, [term]);
  const status = !q ? '0/0' : result?.bad ? i18n.t('정규식 오류') : !result?.n ? i18n.t('결과 없음') : `${result.i + 1}/${result.n}${result.more ? '+' : ''}`;
  const bad = !!q && (!result?.n || !!result?.bad);
  const go = (d: number) => term.current?.find(q, { cs, re }, d);
  const Tog = ({ on, label, a11y, press }: { on: boolean; label: string; a11y: string; press: () => void }) => (
    <TouchableOpacity accessibilityLabel={a11y} accessibilityState={{ selected: on }} onPress={press} style={{ minWidth: 34, height: 34, borderRadius: v2.radius.xs, alignItems: 'center', justifyContent: 'center', backgroundColor: on ? C.elevated2 : 'transparent' }}>
      <Text style={{ color: on ? C.text : C.text3, fontSize: 13, fontWeight: '600' }}>{label}</Text>
    </TouchableOpacity>
  );
  const Ic = ({ I, a11y, press }: { I: any; a11y: string; press: () => void }) => (
    <TouchableOpacity accessibilityLabel={a11y} onPress={press} style={{ width: 34, height: 34, alignItems: 'center', justifyContent: 'center' }}><I size={17} color={C.text2} /></TouchableOpacity>
  );
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 2, paddingHorizontal: 8, height: 44, backgroundColor: C.surface, borderBottomWidth: 1, borderBottomColor: C.border }}>
      <TextInput autoFocus value={q} onChangeText={setQ} placeholder={i18n.t('터미널 검색')} placeholderTextColor={C.text3} autoCapitalize="none" autoCorrect={false} returnKeyType="search" blurOnSubmit={false} onSubmitEditing={() => go(1)}
        style={{ flex: 1, minWidth: 60, color: C.text, fontSize: 14, paddingVertical: 4 }} />
      <Tog on={cs} label="Aa" a11y={i18n.t('대소문자 구분')} press={() => setCs(!cs)} />
      <Tog on={re} label=".*" a11y={i18n.t('정규식')} press={() => setRe(!re)} />
      <Text numberOfLines={1} style={{ color: bad ? C.error : C.text3, fontSize: 12, paddingHorizontal: 4 }}>{status}</Text>
      <Ic I={CaretUp} a11y={i18n.t('이전')} press={() => go(-1)} />
      <Ic I={CaretDown} a11y={i18n.t('다음')} press={() => go(1)} />
      <Ic I={X} a11y={i18n.t('닫기')} press={onClose} />
    </View>
  );
};
export default TermSearchBar;
