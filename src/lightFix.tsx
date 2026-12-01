/**
 * إصلاح الصور اللي انحفظت داكنة (قبل build 7): الصورة انلقطت وهي لسا شفافة فوق خلفية سودا،
 * يعني كل بكسل = البكسل الأصلي × نسبة ثابتة. نحسب النسبة من أفتح جزء بالصورة (بدون نص الختم الأبيض)
 * ونرجّع الإضاءة. المعالجة داخل WebView مخفي بالـ canvas.
 */
import React from 'react';
import { View } from 'react-native';
import { WebView } from 'react-native-webview';

type Res = { b64: string | null; k: number };
let web: any = null;
let ready: Promise<void>;
let markReady: () => void = () => {};
const waiting: Record<string, (r: Res) => void> = {};
const resetReady = () => { ready = new Promise(r => { markReady = r; }); };
resetReady();

const HTML = `<!DOCTYPE html><html><body><script>
function post(o){window.ReactNativeWebView.postMessage(JSON.stringify(o))}
window.fix=function(id,b64){
  var im=new Image();
  im.onerror=function(){post({id:id,k:0,b64:null})};
  im.onload=function(){
    try{
      var c=document.createElement('canvas');c.width=im.width;c.height=im.height;
      var x=c.getContext('2d');x.drawImage(im,0,0);
      var d=x.getImageData(0,0,c.width,c.height),p=d.data,h=new Uint32Array(256),n=0,i,m;
      for(i=0;i<p.length;i+=16){m=Math.max(p[i],p[i+1],p[i+2]);if(m<235){h[m]++;n++}}
      var t=n*0.997,acc=0,pv=255;for(var v=0;v<256;v++){acc+=h[v];if(acc>=t){pv=v;break}}
      var k=Math.min(2.6,Math.max(1,245/Math.max(pv,1)));
      if(k<1.15){post({id:id,k:k,b64:null});return}
      for(i=0;i<p.length;i+=4){m=Math.max(p[i],p[i+1],p[i+2]);if(m<235){p[i]=Math.min(255,p[i]*k);p[i+1]=Math.min(255,p[i+1]*k);p[i+2]=Math.min(255,p[i+2]*k)}}
      x.putImageData(d,0,0);
      post({id:id,k:k,b64:c.toDataURL('image/jpeg',0.92).split(',')[1]});
    }catch(e){post({id:id,k:0,b64:null,err:String(e)})}
  };
  im.src='data:image/jpeg;base64,'+b64;
};
post({ready:1});
</script></body></html>`;

/** يرجع الصورة بعد الإصلاح (b64=null يعني ما تحتاج إصلاح) */
export async function fixLight(b64: string): Promise<Res> {
  await Promise.race([ready, new Promise(r => setTimeout(r, 8000))]);
  if (!web) throw new Error('أداة الإصلاح مو جاهزة، جرّب مرة ثانية');
  const id = Math.random().toString(36).slice(2);
  return new Promise<Res>((resolve, reject) => {
    const to = setTimeout(() => { delete waiting[id]; reject(new Error('انتهى الوقت')); }, 60000);
    waiting[id] = r => { clearTimeout(to); resolve(r); };
    web.injectJavaScript(`window.fix(${JSON.stringify(id)},${JSON.stringify(b64)});true;`);
  });
}

/** يتركّب مرة وحدة في جذر التطبيق */
export function LightFixHost() {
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
            if (cb) { delete waiting[m.id]; cb({ b64: m.b64, k: m.k }); }
          } catch {}
        }}
      />
    </View>
  );
}
