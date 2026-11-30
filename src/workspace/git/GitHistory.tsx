// GitHistory — 폰 커밋 기록(그래프·올리지 않은 커밋 표시). 커밋을 누르면 메시지·파일, 길게 누르면 동작.
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, FlatList, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';
import { CaretLeft, DotsThree } from '../../components/icons';
import { Button, EmptyState, IconButton, PressableRow } from '../../components/ui';
import { v2 } from '../../theme/v2Tokens';
import { haptic } from '../../animations/haptics';
import { FileTypeIcon } from '../fileIcons';
import { gitCall } from './gitApi';
import { M } from './gitM';
import { ask, copyText, t, type Git } from './useGit';
import { statusColor, type Nav } from './GitChanges';

const H = 46;
export default function GitHistory({ git, path, nav, onClose, onBranch, bottomPad }: { git: Git; path?: string; nav: Nav; onClose: () => void; onBranch: (sha: string) => void; bottomPad: number }) {
  const C = v2.colors;
  const [L, setL] = useState<any>(null);
  const [err, setErr] = useState('');
  const [more, setMore] = useState(false);
  const [show, setShow] = useState<any>(null);   // 커밋 상세
  const load = useCallback(async (skip = 0) => {
    try { const r: any = await gitCall(git.ctx!, 'git.repo.log', { limit: 50, skip, ...(path ? { path } : {}) }); setL((o: any) => (skip && o ? { ...o, commits: [...o.commits, ...r.commits], more: r.more } : r)); setErr(''); } catch (e: any) { setErr(t(M.errorText(e))); }
    setMore(false);
  }, [git.ctx, path]);
  useEffect(() => { void load(); }, [git.st?.head, path]); // eslint-disable-line react-hooks/exhaustive-deps
  const graph = useMemo(() => (L && !path ? M.graphRows(L.commits) : []), [L, path]);
  const W = Math.min(6, Math.max(1, ...graph.map((g: any) => g.width)));
  const out = useMemo(() => new Set(L?.outgoing || []), [L]); const inc = useMemo(() => new Set(L?.incoming || []), [L]);
  const lane = (i: number) => [C.info, C.success, C.warn, '#BF7AF0', C.text3][i % 5];
  const menu = (c: any) => {
    haptic.keyPress();
    const sha = c.sha.slice(0, 7); const off = !!git.busy || !!git.st?.operation;
    const run = async (spec: any, p: any) => { if (spec && !await ask(spec, { sha })) return; const r = await git.act('commit', 'git.repo.commit.action', { sha: c.sha, confirm: true, ...p }); if (r?.backupId) git.say(t('되돌렸습니다'), { label: t('커밋 안 한 변경 되살리기'), run: () => { void git.undoDiscard(r.backupId); } }); };
    nav.menu(c.subject, [
      { label: t('변경 보기'), run: () => nav.diff({ scope: 'commit', sha: c.sha, title: c.subject }) }, { label: t('커밋 번호 복사'), run: () => { copyText(c.sha); git.say(t('복사했습니다')); } },
      { label: t('에이전트에게 설명 부탁'), run: () => nav.send({ title: t('커밋 설명 부탁'), load: async () => t('커밋 {sha} ({subject}) 이 무엇을 왜 바꿨는지 설명해 주세요. 코드는 고치지 마세요.', { sha: c.sha.slice(0, 12), subject: c.subject }) }) }, null,
      { label: t('여기서 브랜치 만들기…'), disabled: off, run: () => onBranch(c.sha) }, { label: t('체리픽'), hint: t('이 커밋을 지금 브랜치에 적용'), disabled: off, run: () => { void run(null, { action: 'cherry-pick' }); } },
      { label: t('되돌리는 커밋 만들기…'), disabled: off, run: () => { void run(M.CONFIRM.revert, { action: 'revert' }); } }, { label: t('이 커밋으로 이동…'), disabled: off, run: () => { void run(M.CONFIRM.checkout, { action: 'checkout' }); } }, null,
      { label: t('여기로 되돌리기: 변경은 스테이지에…'), disabled: off, run: () => { void run(M.CONFIRM.reset_soft, { action: 'reset', mode: 'soft' }); } }, { label: t('여기로 되돌리기: 변경은 남기기…'), disabled: off, run: () => { void run(M.CONFIRM.reset_mixed, { action: 'reset', mode: 'mixed' }); } }, { label: t('여기로 완전히 되돌리기…'), danger: true, disabled: off, run: () => { void run(M.CONFIRM.reset_hard, { action: 'reset', mode: 'hard' }); } },
    ]);
  };
  const openCommit = async (c: any) => { setShow({ ...c, loading: true }); try { setShow(await gitCall(git.ctx!, 'git.repo.commit.show', { sha: c.sha })); } catch (e: any) { setShow(null); git.say(t(M.errorText(e))); } };
  const head = (title: string, back: () => void, right?: React.ReactNode) => <View style={{ flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 6, borderBottomWidth: 1, borderBottomColor: C.border, backgroundColor: C.surface }}><IconButton icon={CaretLeft} accessibilityLabel={t('뒤로')} onPress={back} /><Text numberOfLines={1} style={{ flex: 1, color: C.text, fontSize: v2.font.size.h2, fontWeight: '600', marginLeft: 4 }}>{title}</Text>{right}</View>;
  if (show) return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.base }}>
      {head(show.sha.slice(0, 10), () => setShow(null), <IconButton icon={DotsThree} accessibilityLabel={t('더 보기')} onPress={() => menu(show)} />)}
      {show.loading ? <ActivityIndicator style={{ marginTop: 40 }} color={C.text3} /> : (
        <FlatList data={show.files} keyExtractor={(f: any) => f.path} contentContainerStyle={{ paddingBottom: 24 + bottomPad }}
          ListHeaderComponent={<View style={{ padding: 16, gap: 6 }}><Text selectable style={{ color: C.text, fontSize: v2.font.size.body, lineHeight: 21 }}>{show.message}</Text><Text style={{ color: C.textDim, fontSize: v2.font.size.caption }}>{`${show.author} · ${new Date(show.at).toLocaleString()}`}</Text><Button size="sm" label={t('변경 모두 보기')} onPress={() => nav.diff({ scope: 'commit', sha: show.sha, title: show.subject })} style={{ marginTop: 6 }} /></View>}
          renderItem={({ item: f }) => <PressableRow minHeight={46} radius={0} onPress={() => nav.diff({ scope: 'commit', sha: show.sha, title: show.subject, path: f.path })} style={{ flexDirection: 'row', alignItems: 'center', gap: 10, paddingHorizontal: 16 }}><FileTypeIcon name={M.baseName(f.path)} size={16} /><View style={{ flex: 1, minWidth: 0 }}><Text numberOfLines={1} style={{ color: C.text, fontSize: v2.font.size.label }}>{M.baseName(f.path)}</Text><Text numberOfLines={1} style={{ color: C.textDim, fontSize: 11 }}>{M.dirName(f.path)}</Text></View><Text style={{ color: C.success, fontSize: 11 }}>{f.additions ? `+${f.additions}` : ''}</Text><Text style={{ color: C.error, fontSize: 11 }}>{f.deletions ? `−${f.deletions}` : ''}</Text><Text style={{ color: statusColor(f.status), fontWeight: '700', fontSize: 12 }}>{f.status}</Text></PressableRow>} />
      )}
    </View>
  );
  return (
    <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.base }}>
      {head(path ? M.baseName(path) : t('커밋 기록'), onClose)}
      {err && !L ? <EmptyState centered title={err} action={{ label: t('다시 시도'), onPress: () => { void load(); } }} /> : !L ? <ActivityIndicator style={{ marginTop: 40 }} color={C.text3} /> : !L.commits.length ? <EmptyState centered title={t('커밋이 없습니다')} /> : (
        <FlatList data={L.commits} keyExtractor={(c: any) => c.sha} getItemLayout={(_d, i) => ({ length: H, offset: H * i, index: i })} contentContainerStyle={{ paddingBottom: 24 + bottomPad }}
          onEndReached={() => { if (L.more && !more) { setMore(true); void load(L.commits.length); } }} ListFooterComponent={more ? <ActivityIndicator style={{ margin: 12 }} color={C.text3} /> : null}
          renderItem={({ item: c, index }) => {
            const g = graph[index]; const X = (i: number) => 9 + Math.min(i, W - 1) * 11; const refs = c.refs.map((r: string) => r.replace(/^HEAD -> |^tag: /, '')).filter((r: string) => r !== 'HEAD');
            return (
              <PressableRow onPress={() => { void openCommit(c); }} onLongPress={() => menu(c)} radius={0} minHeight={H} style={{ height: H, flexDirection: 'row', alignItems: 'center', paddingLeft: 10, paddingRight: 16, opacity: inc.has(c.sha) ? 0.6 : 1 }}>
                {g ? <Svg width={W * 11 + 8} height={H}>{g.links.map((l: any, i: number) => { const a = X(l.from); const z = X(l.to); const y0 = l.part === 'out' ? H / 2 : 0; const y1 = l.part === 'in' ? H / 2 : H; return <Path key={i} d={a === z ? `M${a} ${y0}L${z} ${y1}` : `M${a} ${y0}C${a} ${(y0 + y1) / 2} ${z} ${(y0 + y1) / 2} ${z} ${y1}`} stroke={lane(l.part === 'out' ? l.to : l.from)} strokeWidth={1.5} fill="none" />; })}<Circle cx={X(g.lane)} cy={H / 2} r={3.6} fill={lane(g.lane)} /></Svg> : null}
                <View style={{ flex: 1, minWidth: 0, marginLeft: 6 }}>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 5 }}><Text numberOfLines={1} style={{ flexShrink: 1, color: C.text, fontSize: v2.font.size.label }}>{c.subject}</Text>{refs.slice(0, 2).map((r: string) => <View key={r} style={{ backgroundColor: C.elevated2, borderRadius: 999, paddingHorizontal: 6, maxWidth: 110 }}><Text numberOfLines={1} style={{ color: C.text2, fontSize: 10 }}>{r}</Text></View>)}</View>
                  <Text numberOfLines={1} style={{ color: C.textDim, fontSize: 11.5 }}>{`${c.author} · ${new Date(c.at).toLocaleDateString()}${out.has(c.sha) ? ` · ${t('올리지 않음')}` : inc.has(c.sha) ? ` · ${t('받지 않음')}` : ''}`}</Text>
                </View>
              </PressableRow>
            );
          }} />
      )}
    </View>
  );
}
