/**
 * إزالة الأختام من الصور المستوردة من المعرض.
 * المعالجة داخل WebView مخفي بالـ canvas (نفس فكرة lightFix).
 */
import React from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';
import * as FS from 'expo-file-system/legacy';
import { ERASE_CORE } from './eraseCore';
import { uid } from './util';

/** مربع نسبي (0..1) فوق الصورة. smart = يمسح حروف الختم بس، full = يمسح المربع كامل */
export interface EraseRect { x: number; y: number; w: number; h: number; mode: 'smart' | 'full' }

let web: any = null;
let ready: Promise<void>;
let markReady: () => void = () => {};
const waiting: Record<string, { ok: (v: any) => void; no: (e: any) => void }> = {};
const resetReady = () => { ready = new Promise(r => { markReady = r; }); };
resetReady();

const HTML = `<!DOCTYPE html><html><body><script>
${ERASE_CORE}
function post(o){window.ReactNativeWebView.postMessage(JSON.stringify(o))}
function load(b64,cb,fail){var im=new Image();im.onerror=function(){fail('ما قدرت أفتح الصورة')};im.onload=function(){cb(im)};im.src='data:image/jpeg;base64,'+b64;}
window.ssDetect=function(id,b64){
  load(b64,function(im){
    try{
      var w=Math.min(720,im.width),h=Math.max(1,Math.round(im.height*w/im.width));
      var c=document.createElement('canvas');c.width=w;c.height=h;
      var x=c.getContext('2d');x.drawImage(im,0,0,w,h);
      post({id:id,res:detectStamps(x.getImageData(0,0,w,h).data,w,h)});
    }catch(e){post({id:id,err:String(e)})}
  },function(m){post({id:id,err:m})});
};
window.ssErase=function(id,b64,rects){
  load(b64,function(im){
    try{
      var c=document.createElement('canvas');c.width=im.width;c.height=im.height;
      var x=c.getContext('2d');x.drawImage(im,0,0);
      var d=x.getImageData(0,0,c.width,c.height);
      eraseRects(d.data,c.width,c.height,rects);
      x.putImageData(d,0,0);
      post({id:id,res:c.toDataURL('image/jpeg',0.93).split(',')[1]});
    }catch(e){post({id:id,err:String(e)})}
  },function(m){post({id:id,err:m})});
};
post({ready:1});
</script></body></html>`;

async function call(fn: string, args: any[]): Promise<any> {
  await Promise.race([ready, new Promise(r => setTimeout(r, 8000))]);
  if (!web) throw new Error('أداة إزالة الختم مو جاهزة، جرّب مرة ثانية');
  const id = Math.random().toString(36).slice(2);
  return new Promise((ok, no) => {
    const to = setTimeout(() => { delete waiting[id]; no(new Error('انتهى الوقت')); }, 90000);
    waiting[id] = { ok: v => { clearTimeout(to); ok(v); }, no: e => { clearTimeout(to); no(e); } };
    web.injectJavaScript(`window.${fn}(${[id, ...args].map(a => JSON.stringify(a)).join(',')});true;`);
  });
}

const readB64 = (uri: string) => FS.readAsStringAsync(uri, { encoding: FS.EncodingType.Base64 });

/** يكشف أماكن الأختام تلقائياً */
export async function detectStamps(uri: string): Promise<EraseRect[]> {
  const r = await call('ssDetect', [await readB64(uri)]);
  return Array.isArray(r) ? r : [];
}

/** يمسح المربعات ويرجع مسار صورة جديدة في الكاش */
export async function eraseStamps(uri: string, rects: EraseRect[]): Promise<string> {
  const b64: string = await call('ssErase', [await readB64(uri), rects]);
  const out = FS.cacheDirectory + 'erased_' + uid() + '.jpg';
  await FS.writeAsStringAsync(out, b64, { encoding: FS.EncodingType.Base64 });
  return out;
}

/** يتركّب مرة وحدة في جذر التطبيق */
export function StampEraserHost() {
  return (
    <View style={{ position: 'absolute', width: 1, height: 1, opacity: 0, left: -10, top: -10 }} pointerEvents="none">
      <WebView
        ref={(r: any) => { web = r; }}
        originWhitelist={['*']}
        source={{ html: HTML }}
        javaScriptEnabled
        onLoadStart={resetReady}
        onMessage={(e: any) => {
          try {
            const m = JSON.parse(e.nativeEvent.data);
            if (m.ready) { markReady(); return; }
            const cb = waiting[m.id];
            if (!cb) return;
            delete waiting[m.id];
            if (m.err) cb.no(new Error(m.err)); else cb.ok(m.res);
          } catch {}
        }}
      />
    </View>
  );
}
