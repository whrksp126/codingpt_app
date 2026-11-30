// MentionPalette — 채팅 입력칸에서 `@` 를 치면 뜨는 워크스페이스 파일 목록. 고르면 `@경로` 로 적힌다.
import React, { useEffect, useMemo, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { v2 } from '../../theme/v2Tokens';
import PressableRow from '../../components/ui/PressableRow';
import { haptic } from '../../animations/haptics';
import daemonService from '../../services/daemonService';
import * as i18n from '../../i18n/index.ts';

const cache = new Map<string, { at: number; files: string[] }>();
export default function MentionPalette({ query, root, host, onPick }: { query: string; root: string; host: number | null; onPick: (rel: string) => void }) {
  const C = v2.colors;
  const key = `${host}|${root}`;
  const [files, setFiles] = useState<string[] | null>(cache.get(key)?.files || null);
  useEffect(() => {
    let on = true;
    const hit = cache.get(key);
    if (hit && Date.now() - hit.at < 30000) { setFiles(hit.files); return undefined; }
    daemonService.fsTree(root, host).then((r: any) => {
      const list = (r.items || []).map((x: any) => String(x.path));
      cache.set(key, { at: Date.now(), files: list });
      if (cache.size > 8) cache.delete(cache.keys().next().value as string);
      if (on) setFiles(list);
    }).catch(() => { if (on) setFiles((f) => f || []); });
    return () => { on = false; };
  }, [key, root, host]);
  const rows = useMemo(() => {
    const q = query.toLowerCase();
    const score = (p: string) => { const b = p.slice(p.lastIndexOf('/') + 1).toLowerCase(); return b.startsWith(q) ? 0 : b.includes(q) ? 1 : 2; };
    return (files || []).filter((p) => !q || p.toLowerCase().includes(q)).sort((a, b) => score(a) - score(b) || a.length - b.length).slice(0, 30);
  }, [files, query]);
  return (
    <View style={{ marginBottom: 6, borderRadius: v2.radius.lg, borderWidth: 1, borderColor: C.border, backgroundColor: C.elevated, overflow: 'hidden', paddingVertical: 4 }}>
      {!files ? <View style={{ padding: 14, alignItems: 'center' }}><ActivityIndicator size="small" color={C.text3} /></View>
        : !rows.length ? <Text style={{ color: C.textDim, fontSize: v2.font.size.small, padding: 12, textAlign: 'center' }}>{i18n.t('일치하는 파일 없음')}</Text> : (
          <ScrollView style={{ maxHeight: 220 }} keyboardShouldPersistTaps="always">
            {rows.map((p) => {
              const k = p.lastIndexOf('/');
              return (
                <PressableRow key={p} onPress={() => { haptic.keyPress(); onPick(p); }} radius={0} accessibilityLabel={p} style={{ flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, paddingVertical: 6 }}>
                  <Text numberOfLines={1} style={{ flexShrink: 0, maxWidth: '60%', color: C.text, fontSize: v2.font.size.small }}>{p.slice(k + 1)}</Text>
                  <Text numberOfLines={1} ellipsizeMode="head" style={{ flex: 1, color: C.textDim, fontSize: v2.font.size.caption }}>{k < 0 ? '' : p.slice(0, k)}</Text>
                </PressableRow>
              );
            })}
          </ScrollView>
        )}
    </View>
  );
}
