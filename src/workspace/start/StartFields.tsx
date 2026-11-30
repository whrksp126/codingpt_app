// StartFields — 새 작업 시트의 "시작점"(이슈·PR·브랜치)과 "셋업" 칸. 데이터는 그 PC 의 데몬이 준다.
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TextInput, View } from 'react-native';
import { CheckSquare, Square, X } from '../../components/icons';
import { v2 } from '../../theme/v2Tokens';
import PressableRow from '../../components/ui/PressableRow';
import PressableScale from '../../components/ui/PressableScale';
import Sheet from '../../components/ui/Sheet';
import Button from '../../components/ui/Button';
import * as i18n from '../../i18n/index.ts';
import { PROVIDER_NAME, SOURCE_KINDS } from './startModel';
import { getSetup, saveSetup, searchSources, type SetupInfo, type SourceItem, type SourceKind } from './startApi';
import { startErrorText } from './startText';

const t = i18n.t;
export function Seg({ items, value, onChange }: { items: [string, string][]; value: string; onChange: (v: string) => void }) {
  const C = v2.colors;
  return (
    <View style={{ flexDirection: 'row', padding: 2, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.borderControl }}>
      {items.map(([k, label]) => (
        <PressableScale key={k} scaleTo={0.97} onPress={() => onChange(k)} accessibilityRole="radio" accessibilityState={{ selected: value === k }}
          style={{ flex: 1, minHeight: 34, alignItems: 'center', justifyContent: 'center', borderRadius: v2.radius.sm, backgroundColor: value === k ? C.selected : 'transparent' }}>
          <Text numberOfLines={1} style={{ color: value === k ? C.text : C.text2, fontSize: 12.5, fontWeight: value === k ? '600' : '400' }}>{t(label)}</Text>
        </PressableScale>
      ))}
    </View>
  );
}
export function CheckRow({ label, on, onPress, disabled }: { label: string; on: boolean; onPress: () => void; disabled?: boolean }) {
  const C = v2.colors;
  return (
    <PressableScale scaleTo={0.98} onPress={onPress} disabled={disabled} accessibilityRole="checkbox" accessibilityState={{ checked: on }} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, minHeight: 36 }}>
      {on ? <CheckSquare size={18} color={C.text} weight="fill" /> : <Square size={18} color={C.text2} />}
      <Text style={{ flex: 1, color: C.text2, fontSize: 13 }}>{label}</Text>
    </PressableScale>
  );
}
export const inputStyle = () => ({ minHeight: 42, paddingHorizontal: 12, paddingVertical: 8, borderRadius: v2.radius.md, borderWidth: 1, borderColor: v2.colors.borderControl, color: v2.colors.text, fontSize: v2.font.size.body });

export type Picked = { kind: 'issue' | 'pr' | 'branch'; label: string; item: SourceItem };
export function SourceField({ host, repo, kind, picked, mark, onKind, onPick, onMark }: {
  host: number; repo: string; kind: SourceKind; picked: Picked | null; mark: boolean;
  onKind: (k: SourceKind) => void; onPick: (p: Picked | null) => void; onMark: (v: boolean) => void;
}) {
  const C = v2.colors;
  const [q, setQ] = useState('');
  const [items, setItems] = useState<SourceItem[] | null>(null);
  const [err, setErr] = useState('');
  const [warn, setWarn] = useState('');
  const seq = useRef(0);
  useEffect(() => { setQ(''); }, [kind, repo]);
  useEffect(() => {
    const my = ++seq.current;
    if (kind === 'none' || picked) return;
    setErr(''); setItems(null);
    const tm = setTimeout(() => {
      searchSources(host, repo, kind, q).then((r) => {
        if (my !== seq.current) return;
        setItems(r.items || []);
        setWarn((r.sources || []).filter((s) => !s.ok).map((s) => `${(PROVIDER_NAME as any)[s.provider] || s.provider}: ${startErrorText(s.error)}`).join(' · '));
      }).catch((e) => { if (my === seq.current) { setItems([]); setErr(startErrorText(e?.code)); } });
    }, q ? 300 : 0);
    return () => clearTimeout(tm);
  }, [host, repo, kind, q, picked]);
  const note = (s: string) => <Text style={{ color: C.textDim, fontSize: 11.5 }}>{s}</Text>;
  return (
    <View style={{ gap: 8 }}>
      <Seg items={SOURCE_KINDS as [string, string][]} value={kind} onChange={(k) => { if (k !== kind) { onPick(null); onKind(k as SourceKind); } }} />
      {kind !== 'none' && picked ? (
        <>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingLeft: 12, paddingRight: 4, minHeight: 42, borderRadius: v2.radius.md, backgroundColor: C.selected }}>
            <Text numberOfLines={2} style={{ flex: 1, color: C.text, fontSize: 13 }}>{picked.label}</Text>
            <PressableScale scaleTo={0.9} onPress={() => onPick(null)} accessibilityLabel={t('다시 고르기')} style={{ padding: 10 }}><X size={14} color={C.text2} /></PressableScale>
          </View>
          {picked.kind === 'pr' ? note(picked.item.cross ? t('포크의 PR 이에요. 커밋은 가져오지만 그 PR 로 바로 푸시할 수는 없어요') : t('{b} 브랜치 위에서 이어 가요', { b: picked.item.head || '' })) : null}
          {picked.item.provider === 'linear' ? <CheckRow label={t('Linear 상태를 진행 중으로')} on={mark} onPress={() => onMark(!mark)} /> : null}
        </>
      ) : kind !== 'none' ? (
        <>
          <TextInput value={q} onChangeText={setQ} autoCapitalize="none" autoCorrect={false} placeholderTextColor={C.textDim} style={inputStyle()}
            placeholder={kind === 'pr' ? t('제목·번호·주소') : kind === 'issue' ? t('제목·번호로 찾기') : t('브랜치 찾기')} />
          {err ? <Text style={{ color: C.error, fontSize: 12.5 }}>{err}</Text> : !items ? <ActivityIndicator color={C.text3} style={{ alignSelf: 'flex-start' }} /> : (
            <View>
              {warn ? note(warn) : null}
              {!items.length ? note(t('찾은 것이 없어요')) : null}
              {items.slice(0, 20).map((x) => {
                const head = kind === 'branch' ? '' : kind === 'pr' ? `#${x.number} ` : `${x.key} `;
                const sub = kind === 'branch' ? (x.remote ? 'origin' : '') : kind === 'pr' ? [x.author, x.head, x.cross ? t('포크') : ''].filter(Boolean).join(' · ') : [(PROVIDER_NAME as any)[x.provider || ''] || x.provider, x.linked ? t('시작한 일 있음') : ''].filter(Boolean).join(' · ');
                return (
                  <PressableRow key={kind + (x.id || x.number || x.name)} onPress={() => onPick({ kind: kind as Picked['kind'], label: kind === 'branch' ? String(x.name) : `${head}${x.title}`, item: x })}
                    style={{ minHeight: 44, justifyContent: 'center', paddingHorizontal: 10 }}>
                    <Text numberOfLines={1} style={{ color: C.text, fontSize: 13 }}>{head ? <Text style={{ color: C.text3 }}>{head}</Text> : null}{kind === 'branch' ? x.name : x.title}</Text>
                    {sub ? <Text numberOfLines={1} style={{ color: C.textDim, fontSize: 11 }}>{sub}</Text> : null}
                  </PressableRow>
                );
              })}
            </View>
          )}
        </>
      ) : null}
    </View>
  );
}

/** 셋업 줄 + 편집. 구 데몬·저장소 아님이면 아무것도 그리지 않는다. */
export function SetupField({ host, repo, on, onChange }: { host: number; repo: string; on: boolean; onChange: (v: boolean, known: boolean) => void }) {
  const C = v2.colors;
  const [s, setS] = useState<SetupInfo | null>(null);
  const [edit, setEdit] = useState(false);
  const load = () => { getSetup(host, repo).then((r) => { setS(r); onChange(r.policy !== 'skip', true); }).catch(() => setS(null)); };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => { setS(null); onChange(true, false); load(); }, [host, repo]);
  if (!s) return null;
  const has = !!(s.script.trim() || s.shared);
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
        <View style={{ flex: 1 }}>
          {has ? <CheckRow label={t('셋업 스크립트 먼저 실행')} on={on} onPress={() => onChange(!on, true)} /> : <Text style={{ color: C.textDim, fontSize: 12.5 }}>{t('셋업 스크립트가 없어요')}</Text>}
        </View>
        <Button label={has ? t('보기·고치기') : t('만들기')} variant="ghost" onPress={() => setEdit(true)} />
      </View>
      {has && !s.script.trim() && s.shared && !s.shared.trusted ? <Text style={{ color: C.textDim, fontSize: 11.5 }}>{t('저장소에 든 스크립트예요. 내용을 확인하고 허락해야 실행돼요')}</Text> : null}
      <SetupSheet visible={edit} host={host} repo={repo} info={s} onClose={() => setEdit(false)} onSaved={() => { setEdit(false); load(); }} />
    </View>
  );
}
function SetupSheet({ visible, host, repo, info, onClose, onSaved }: { visible: boolean; host: number; repo: string; info: SetupInfo; onClose: () => void; onSaved: () => void }) {
  const C = v2.colors;
  const [script, setScript] = useState(info.script);
  const [run, setRun] = useState(info.policy !== 'skip');
  const [wait, setWait] = useState(info.wait);
  const [trust, setTrust] = useState(false);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (visible) { setScript(info.script); setRun(info.policy !== 'skip'); setWait(info.wait); setTrust(false); setErr(''); } }, [visible, info]);
  const save = async () => {
    setBusy(true); setErr('');
    try { await saveSetup(host, repo, { script, policy: run ? 'run' : 'skip', wait, ...(trust && info.shared ? { trust: info.shared.hash } : {}) }); onSaved(); } catch (e: any) { setErr(startErrorText(e?.code)); }
    setBusy(false);
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={t('셋업 스크립트')}>
      <View style={{ gap: 10 }}>
        <Text style={{ color: C.textDim, fontSize: 12 }}>{t('새 작업 폴더를 만든 뒤 그 안에서 실행해요. 에이전트는 끝난 다음 시작해요. 예: npm install')}</Text>
        <TextInput value={script} onChangeText={setScript} multiline autoCapitalize="none" autoCorrect={false} placeholder="npm install" placeholderTextColor={C.textDim} maxLength={20000}
          style={[inputStyle(), { minHeight: 96, maxHeight: 180, textAlignVertical: 'top', fontFamily: v2.font.mono, fontSize: 13 }]} />
        <CheckRow label={t('새 작업마다 실행')} on={run} onPress={() => setRun(!run)} />
        <CheckRow label={t('끝날 때까지 에이전트를 기다리게 하기')} on={wait} onPress={() => setWait(!wait)} />
        {info.shared ? (
          <View style={{ gap: 6 }}>
            <Text style={{ color: C.textDim, fontSize: 12 }}>{`${t('저장소에 든 스크립트')} · ${info.shared.file}`}</Text>
            <Text selectable numberOfLines={12} style={{ color: C.text2, fontFamily: v2.font.mono, fontSize: 12, padding: 10, borderRadius: v2.radius.md, borderWidth: 1, borderColor: C.border }}>{info.shared.script}</Text>
            <CheckRow label={info.shared.trusted ? t('허락한 내용이에요') : t('이 내용을 이 PC 에서 실행해도 돼요')} on={info.shared.trusted || trust} disabled={info.shared.trusted} onPress={() => setTrust(!trust)} />
          </View>
        ) : null}
        {err ? <Text style={{ color: C.error, fontSize: 12.5 }}>{err}</Text> : null}
        <Button label={t('저장')} variant="primary" busy={busy} disabled={busy} onPress={() => { void save(); }} />
      </View>
    </Sheet>
  );
}
