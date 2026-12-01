import React, { useMemo, useState } from 'react';
import { View, Text, Image, ScrollView, FlatList, TextInput, Modal } from 'react-native';
import { WebView } from 'react-native-webview';
import { v2 } from '../../theme/v2Tokens';
import PressableScale from '../../components/ui/PressableScale';
import Button from '../../components/ui/Button';
import ChatMarkdown from '../chat/ChatMarkdown';
import * as D from './previewDocs';
import * as i18n from '../../i18n/index.ts';

// 미리보기 화면 조각 — 다이어그램·노트북·표·확대 그림·안드로이드 PDF. 판정은 previewDocs(PC 와 한 벌).
const mono = 'monospace';
const script = (s: string) => JSON.stringify(s).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
const NO_NAV = (r: any) => r.url === 'about:blank' || String(r.url).startsWith('data:');
const isDark = (hex: string) => { const m = /^#([0-9a-f]{6})/i.exec(hex || ''); if (!m) return true; const n = parseInt(m[1], 16); return ((n >> 16) & 255) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114 < 140; };

/** 두 손가락으로 확대하는 그림. */
export function ZoomImage({ uri }: { uri: string }) {
  const C = v2.colors;
  return <WebView style={{ flex: 1, backgroundColor: C.base }} originWhitelist={['*']} javaScriptEnabled={false} scalesPageToFit={false}
    source={{ html: `<!doctype html><meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=0.5,maximum-scale=10"><style>html,body{margin:0;min-height:100%;background:${C.base}}body{display:flex;align-items:center;justify-content:center;min-height:100vh}img{max-width:100%;max-height:100vh}</style><img src="${uri}">` }} />;
}

export function Diagram({ text, height, full }: { text: string; height?: number; full?: boolean }) {
  const C = v2.colors;
  const [h, setH] = useState(height || 220);
  const [open, setOpen] = useState(false);
  const html = useMemo(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const js = require('./mermaidBundle.generated').JS as string;
    const dark = isDark(C.base);
    return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=0.3,maximum-scale=10"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'">
<style>html,body{margin:0;background:${C.base};color:${C.textDim};font:12px sans-serif}#o{padding:8px;text-align:center}img{max-width:100%}pre{text-align:left;white-space:pre-wrap;padding:8px}</style><div id="o"></div><script>${js}</script><script>
var post=function(o){window.ReactNativeWebView.postMessage(JSON.stringify(o))},src=${script(text)},o=document.getElementById('o');
CptMermaid.initialize({startOnLoad:false,securityLevel:'strict',suppressErrorRendering:true,theme:${dark ? "'dark'" : "'default'"},darkMode:${dark},htmlLabels:false,flowchart:{htmlLabels:false},maxTextSize:100000});
CptMermaid.render('d1',src).then(function(r){var svg=r.svg,m=svg.match(/viewBox="([\\d.\\-\\s]+)"/);if(m){var v=m[1].trim().split(/\\s+/);svg=svg.replace(/<svg([^>]*?)\\swidth="[^"]*"/,'<svg$1').replace('<svg','<svg width="'+Math.ceil(v[2])+'" height="'+Math.ceil(v[3])+'"');}
var u=new TextEncoder().encode(svg),b='';for(var i=0;i<u.length;i+=8192)b+=String.fromCharCode.apply(null,u.subarray(i,i+8192));var im=new Image();im.onload=function(){post({h:document.documentElement.scrollHeight})};im.src='data:image/svg+xml;base64,'+btoa(b);o.appendChild(im);})
.catch(function(e){var n=document.createElement('div');n.textContent=${script(i18n.t('다이어그램을 그릴 수 없어요'))}+' · '+String(e&&e.message||e).split('\\n')[0].slice(0,160);var p=document.createElement('pre');p.textContent=src;o.append(n,p);post({h:document.documentElement.scrollHeight})});
</script>`;
  }, [text, C.base, C.textDim]);
  const web = <WebView style={{ flex: 1, backgroundColor: C.base }} originWhitelist={['*']} source={{ html }} onShouldStartLoadWithRequest={NO_NAV} nestedScrollEnabled scalesPageToFit={false}
    onMessage={(e) => { try { const v = JSON.parse(e.nativeEvent.data); if (v.h && !full) setH(Math.min(480, Math.max(80, Number(v.h) || 220))); } catch (_) { /* noop */ } }} />;
  if (full) return <View style={{ flex: 1 }}>{web}</View>;
  return (
    <View style={{ marginVertical: 8, borderWidth: 1, borderColor: C.border, borderRadius: 8, overflow: 'hidden' }}>
      <View style={{ height: h }} pointerEvents="none">{web}</View>
      <PressableScale onPress={() => setOpen(true)} accessibilityRole="button"><View style={{ paddingVertical: 8, alignItems: 'center', borderTopWidth: 1, borderTopColor: C.border }}><Text style={{ color: C.text2, fontSize: 12 }}>{i18n.t('크게 보기')}</Text></View></PressableScale>
      <Modal visible={open} animationType="slide" onRequestClose={() => setOpen(false)}>
        <View style={{ flex: 1, backgroundColor: C.base, paddingTop: 44, paddingBottom: 20 }}>
          <View style={{ alignItems: 'flex-end', paddingHorizontal: 12, paddingBottom: 8 }}><Button label={i18n.t('닫기')} variant="secondary" size="sm" onPress={() => setOpen(false)} /></View>
          {open ? <Diagram text={text} full /> : null}
        </View>
      </Modal>
    </View>
  );
}

export function MarkdownDoc({ text }: { text: string }) {
  const parts: any[] = useMemo(() => D.splitDiagrams(text), [text]);
  return <>{parts.map((p, i) => (p.kind === 'diagram' ? <Diagram key={i} text={p.text} /> : <ChatMarkdown key={i} text={p.text} />))}</>;
}

export function NotebookView({ text }: { text: string }) {
  const C = v2.colors;
  const nb: any = useMemo(() => D.parseNotebook(text), [text]);
  if (!nb.ok) return <Text style={{ color: C.textDim, padding: 24, textAlign: 'center' }}>{i18n.t('노트북 형식을 읽을 수 없어요. 원문으로 열어 보세요.')}</Text>;
  return (
    <FlatList data={nb.cells} keyExtractor={(_, i) => String(i)} contentContainerStyle={{ padding: 12, paddingBottom: 60 }} initialNumToRender={8} windowSize={7}
      ListEmptyComponent={<Text style={{ color: C.textDim, textAlign: 'center', padding: 24 }}>{i18n.t('셀이 없어요')}</Text>}
      ListFooterComponent={nb.truncated ? <Text style={{ color: C.textDim, fontSize: 12 }}>{i18n.t('셀이 많아 앞부분만 보입니다')}</Text> : null}
      renderItem={({ item: c }: any) => c.kind === 'markdown' ? <View style={{ marginBottom: 12 }}><MarkdownDoc text={c.text} /></View> : (
        <View style={{ marginBottom: 14 }}>
          {c.kind === 'code' ? <Text style={{ color: C.textDim, fontSize: 10.5, fontFamily: mono, marginBottom: 3 }}>{`[${c.n ?? ' '}]`}</Text> : null}
          <ScrollView horizontal style={{ backgroundColor: C.elevated, borderRadius: 8, borderWidth: 1, borderColor: C.border }} contentContainerStyle={{ padding: 10 }}><Text selectable style={{ color: C.text, fontSize: 12, lineHeight: 18, fontFamily: mono }}>{c.text}</Text></ScrollView>
          {c.outputs.map((o: any, i: number) => <Output key={i} o={o} />)}
        </View>
      )} />
  );
}
function Output({ o }: { o: any }) {
  const C = v2.colors;
  const [ratio, setRatio] = useState(1.5);
  if (o.kind === 'image') { const uri = `data:${o.mime};base64,${o.base64}`; return <Image source={{ uri }} onLoad={(e) => { const s = e.nativeEvent.source; if (s?.width && s?.height) setRatio(s.width / s.height); }} style={{ width: '100%', aspectRatio: ratio, marginTop: 6, backgroundColor: '#fff', borderRadius: 4 }} resizeMode="contain" />; }
  if (o.kind === 'markdown') return <View style={{ marginTop: 6 }}><MarkdownDoc text={o.text} /></View>;
  if (o.kind === 'html' || o.kind === 'svg') {
    const doc = o.kind === 'svg' ? D.safeHtmlDoc(`<img style="max-width:100%;background:#fff" src="data:image/svg+xml;utf8,${encodeURIComponent(o.text)}">`, isDark(C.base)) : D.safeHtmlDoc(o.text, isDark(C.base));
    return <View style={{ height: Math.min(360, 80 + (o.text.match(/<tr/gi) || []).length * 26 + (o.kind === 'svg' ? 160 : 0)), marginTop: 6 }}><WebView style={{ flex: 1, backgroundColor: 'transparent' }} originWhitelist={['*']} javaScriptEnabled={false} onShouldStartLoadWithRequest={NO_NAV} nestedScrollEnabled source={{ html: '<meta name="viewport" content="width=device-width,initial-scale=1">' + doc }} /></View>;
  }
  return <Text selectable style={{ marginTop: 6, color: o.kind === 'error' || o.err ? C.error : C.text2, fontSize: 11.5, lineHeight: 16, fontFamily: mono }}>{o.text.slice(0, 8000)}</Text>;
}

export function TableDoc({ text, ext }: { text: string; ext: string }) {
  const C = v2.colors;
  const [sep, setSep] = useState(() => D.detectDelimiter(text, ext));
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<{ col: number; dir: number }>({ col: 0, dir: 0 });
  const data: any = useMemo(() => D.parseRows(text, sep, 10000), [text, sep]);
  const cols = useMemo(() => Math.min(60, data.rows.reduce((m: number, r: string[]) => Math.max(m, r.length), 0)), [data]);
  const idx: number[] = useMemo(() => D.viewRows(data.rows, q, sort.col, sort.dir), [data, q, sort]);
  const SEP: [string, string][] = [[',', i18n.t('쉼표')], ['\t', i18n.t('탭')], [';', i18n.t('세미콜론')], ['|', '|']];
  const next = SEP[(SEP.findIndex((s) => s[0] === sep) + 1) % SEP.length][0];
  const cell = (v: string, k: number, head?: boolean) => <View key={k} style={{ width: 132, paddingHorizontal: 8, paddingVertical: 7, borderRightWidth: 0.5, borderBottomWidth: 0.5, borderColor: C.borderControl, backgroundColor: head ? C.elevated2 : 'transparent' }}><Text numberOfLines={2} style={{ color: head ? C.text : C.text2, fontSize: 11.5, fontWeight: head ? '600' : '400' }}>{v}</Text></View>;
  return (
    <View style={{ flex: 1 }}>
      <View style={{ flexDirection: 'row', gap: 8, alignItems: 'center', padding: 10 }}>
        <TextInput value={q} onChangeText={setQ} placeholder={i18n.t('표에서 찾기')} placeholderTextColor={C.textDim} autoCapitalize="none" style={{ flex: 1, height: 36, borderRadius: 8, borderWidth: 1, borderColor: C.borderControl, color: C.text, paddingHorizontal: 10, paddingVertical: 0, fontSize: 13 }} />
        <PressableScale onPress={() => { setSep(next); setSort({ col: 0, dir: 0 }); }} accessibilityRole="button"><View style={{ height: 36, paddingHorizontal: 10, justifyContent: 'center', borderRadius: 8, borderWidth: 1, borderColor: C.borderControl }}><Text style={{ color: C.text2, fontSize: 12 }}>{(SEP.find((s) => s[0] === sep) || SEP[0])[1]}</Text></View></PressableScale>
      </View>
      <Text style={{ color: C.textDim, fontSize: 11, paddingHorizontal: 12, paddingBottom: 6 }}>{i18n.t('{n}행 · {c}열', { n: idx.length, c: cols })}{data.truncated ? ' · ' + i18n.t('앞부분만') : ''}</Text>
      <ScrollView horizontal style={{ flex: 1 }}>
        <FlatList data={idx} keyExtractor={(i) => String(i)} style={{ width: Math.max(1, cols) * 132 }} stickyHeaderIndices={[0]} initialNumToRender={30} windowSize={9}
          ListHeaderComponent={<View style={{ flexDirection: 'row' }}>{Array.from({ length: cols }).map((_, c) => <PressableScale key={c} onPress={() => setSort((s) => (s.col !== c ? { col: c, dir: 1 } : { col: c, dir: s.dir === 1 ? -1 : s.dir === -1 ? 0 : 1 }))}>{cell(((data.rows[0] || [])[c] ?? '') + (sort.dir && sort.col === c ? (sort.dir > 0 ? ' ↑' : ' ↓') : ''), c, true)}</PressableScale>)}</View>}
          renderItem={({ item }) => <View style={{ flexDirection: 'row' }}>{Array.from({ length: cols }).map((_, c) => cell(data.rows[item][c] ?? '', c))}</View>} />
      </ScrollView>
    </View>
  );
}

/** 안드로이드 WebView 는 PDF 를 못 그린다 → 앱에 든 pdf.js 로 그린다. */
export function PdfDoc({ base64 }: { base64: string }) {
  const C = v2.colors;
  const [err, setErr] = useState('');
  const html = useMemo(() => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const js = require('./pdfBundle.generated').JS as string;
    return `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,minimum-scale=1,maximum-scale=6"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; font-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline' 'wasm-unsafe-eval'">
<style>html,body{margin:0;background:#525659}.pg{width:100%;background:#fff;margin:0 0 8px;overflow:hidden}.lab{position:fixed;right:10px;bottom:10px;background:#000a;color:#fff;font:11px sans-serif;padding:3px 8px;border-radius:999px}</style><div id="p"></div><script>${js}</script><script>CptPdf.start(${script(base64)},document.getElementById('p'),function(e){window.ReactNativeWebView.postMessage(e)});</script>`;
  }, [base64]);
  if (err) return <Text style={{ color: C.textDim, padding: 24, textAlign: 'center' }}>{i18n.t('PDF 를 열 수 없어요')} · {err.slice(0, 160)}</Text>;
  return <WebView style={{ flex: 1 }} originWhitelist={['*']} source={{ html }} onMessage={(e) => setErr(e.nativeEvent.data)} onShouldStartLoadWithRequest={NO_NAV} setBuiltInZoomControls displayZoomControls={false} />;
}
