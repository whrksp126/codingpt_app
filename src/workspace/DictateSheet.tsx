// 터미널 받아쓰기(묶음 H #19, 폰) — 듣는 동안 시트가 늘 보이고, 글을 보고 고친 뒤 [넣기] 를 눌러야 들어간다. Enter 는 치지 않는다.
import React, { useEffect, useState } from 'react';
import { AppState, Text, TextInput, View } from 'react-native';
import { Button, Sheet } from '../components/ui';
import { v2, currentScheme } from '../theme/v2Tokens';
import { useMicDictation } from './chat/ChatComposer';
import MicSpectrum from './chat/MicSpectrum';
import * as i18n from '../i18n/index.ts';

const t = i18n.t;
export default function DictateSheet({ open, onClose, onInsert }: { open: boolean; onClose: () => void; onInsert: (s: string) => void }) {
  if (!open) return null;
  return <Body onClose={onClose} onInsert={onInsert} />;
}
function Body({ onClose, onInsert }: { onClose: () => void; onInsert: (s: string) => void }) {
  const C = v2.colors;
  const [v, setV] = useState('');
  const { micOk, listening, micErr, micLevelRef, selRef, toggleMic, stopMic } = useMicDictation(v, setV, 8000);
  useEffect(() => { if (micOk) void toggleMic(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const s = AppState.addEventListener('change', (x) => { if (x !== 'active') stopMic(); }); return () => s.remove(); }, [stopMic]);
  const close = () => { stopMic(); onClose(); };
  return (
    <Sheet visible onClose={close} title={t('받아쓰기')}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, minHeight: 40 }}>
        <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: listening ? C.error : C.textDim }} />
        <Text style={{ color: C.text2, fontSize: 13 }}>{listening ? t('듣는 중…') : t('멈춤')}</Text>
        <View style={{ flex: 1 }}>{listening ? <MicSpectrum active levelRef={micLevelRef} /> : null}</View>
        <Button size="sm" label={listening ? t('그만 듣기') : t('다시 듣기')} disabled={!micOk} onPress={() => { void toggleMic(); }} />
      </View>
      <TextInput value={v} onChangeText={setV} onSelectionChange={(e) => { selRef.current = e.nativeEvent.selection.end; }} multiline editable={!listening} keyboardAppearance={currentScheme()} placeholder={t('말하면 여기에 글이 나타나요')} placeholderTextColor={C.textDim}
        style={{ color: C.text, backgroundColor: C.elevated2, borderRadius: v2.radius.md, padding: 12, minHeight: 100, maxHeight: 220, fontSize: 15, textAlignVertical: 'top', marginTop: 8 }} />
      {micErr || !micOk ? <Text style={{ color: C.error, fontSize: 12, marginTop: 6 }}>{micErr || t('이 빌드에서는 받아쓰기를 쓸 수 없어요')}</Text> : null}
      <View style={{ flexDirection: 'row', gap: 8, marginTop: 12 }}>
        <Button stretch label={t('취소')} onPress={close} /><Button stretch variant="primary" label={t('넣기')} disabled={!v.trim()} onPress={() => { const s = v.trim(); close(); onInsert(s); }} />
      </View>
    </Sheet>
  );
}
