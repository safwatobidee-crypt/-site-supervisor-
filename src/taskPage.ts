/**
 * صفحة HTML مستقلة لأمر العمل: تنرسل للمشرف واتساب، يفتحها بالمتصفح (Chrome)
 * ويحدّث كل مهمة (الحالة + تعليق + صور) ثم يرجع الملف المحدّث. التطبيق يقرأ الرد ويدمجه.
 * ما تحتاج سيرفر ولا إنترنت.
 */
import * as FS from 'expo-file-system/legacy';
import { manipulateAsync, SaveFormat } from 'expo-image-manipulator';
import { AppData, WorkOrder, WOTask, Photo } from './types';
import { EXPORT_DIR, PHOTO_DIR } from './store';
import { placePath, uid } from './util';
import { L3, PAGE_T, T, trOf, safeName, isRtl } from './i18n';

export const PAGE_MARK = 'site-supervisor-task-page';

export interface PagePhoto { id: string; data: string; at: number; placeId?: string | null } // data = base64 jpeg بدون البادئة
export interface PageTask {
  id: string; text: string; texts?: string[]; place: string; placeId?: string | null; photos: PagePhoto[];
  status: WOTask['status']; supComment: string; supPhotos: PagePhoto[]; supUpdatedAt?: number;
}
export interface PageData {
  mark: string; v: 1; woId: string; number: number; title: string; project: string; area: string;
  company: string; assignee: string; due: string; general: string; from: string; createdAt: number;
  supervisorName: string; updatedAt?: number; tasks: PageTask[]; lang?: L3; langs?: L3[];
  places?: { id: string; path: string }[]; // كل مواقع التطبيق عشان المشرف يحدد موقع كل صورة
}

async function small(uri: string, w = 1000): Promise<string | null> {
  try {
    const r = await manipulateAsync(uri, [{ resize: { width: w } }], { compress: 0.55, format: SaveFormat.JPEG, base64: true });
    return r.base64 || null;
  } catch { return null; }
}

/** يبني ملف الصفحة ويرجع مساره */
export async function buildTaskPage(d: AppData, wo: WorkOrder, langs: L3[] = ['ar']): Promise<string> {
  const lang = langs[0] || 'ar';
  const S = d.settings;
  const comp = d.companies.find(c => c.id === wo.companyId);
  const tasks: PageTask[] = [];
  for (const t of wo.tasks || []) {
    const photos: PagePhoto[] = [];
    for (const pid of t.photoIds.slice(0, 6)) {
      const ph = d.photos.find(p => p.id === pid);
      const b = ph ? await small(ph.thumbUri || ph.uri) : null;
      if (b) photos.push({ id: pid, data: b, at: ph!.takenAt });
    }
    // صور المشرف السابقة ترجع معه حتى ما تضيع لو أرسلنا الصفحة مرة ثانية
    const supPhotos: PagePhoto[] = [];
    for (const pid of t.supPhotoIds) {
      const ph = d.photos.find(p => p.id === pid);
      const b = ph ? await small(ph.thumbUri || ph.uri, 900) : null;
      if (b) supPhotos.push({ id: pid, data: b, at: ph!.takenAt, placeId: ph!.placeId ?? null });
    }
    const texts = Array.from(new Set(langs.map(l => trOf(t, 'text', l)).filter(Boolean)));
    tasks.push({ id: t.id, text: t.text, texts, placeId: t.placeId ?? wo.placeId ?? null, place: placePath(d.places, t.placeId ?? wo.placeId), photos, status: t.status, supComment: t.supComment, supPhotos, supUpdatedAt: t.supUpdatedAt });
  }
  const data: PageData = {
    mark: PAGE_MARK, v: 1, woId: wo.id, number: wo.number,
    title: `${T[lang].wo} ${T[lang][wo.type]} ${T[lang].no} ${wo.number}`, lang, langs,
    project: S.projectName, area: S.areaName, company: comp?.name || '', assignee: wo.assigneeName,
    due: wo.dueDate, general: wo.description, from: S.supervisorName, createdAt: wo.createdAt,
    supervisorName: wo.supervisorName || wo.assigneeName || '', tasks,
    places: d.places.filter(p => p.kind !== 'area' && p.kind !== 'site').map(p => ({ id: p.id, path: placePath(d.places, p.id) })).sort((a, b) => a.path.localeCompare(b.path, 'ar')),
  };
  const html = pageHtml(data);
  const dest = EXPORT_DIR + safeName(data.title) + '.html';
  await FS.writeAsStringAsync(dest, html);
  return dest;
}

/** قراءة ملف رد المشرف */
export function parseTaskPage(html: string): PageData {
  const m = html.match(/<script id="wo-data" type="application\/json">([\s\S]*?)<\/script>/);
  if (!m) throw new Error('هذا الملف مو صفحة أمر عمل من التطبيق');
  const data = JSON.parse(m[1].replace(/<\\\//g, '</')) as PageData;
  if (data.mark !== PAGE_MARK) throw new Error('هذا الملف مو صفحة أمر عمل من التطبيق');
  return data;
}

/** دمج رد المشرف مع أمر العمل: يرجع الأمر المحدّث والصور الجديدة */
export async function mergeReply(d: AppData, reply: PageData): Promise<{ wo: WorkOrder; photos: Photo[]; newPhotos: number; changed: number; placeUpdates: Record<string, string | null> }> {
  const wo = d.workOrders.find(w => w.id === reply.woId);
  if (!wo) throw new Error(`أمر العمل رقم ${reply.number} مو موجود في التطبيق (يمكن انحذف)`);
  const known = new Set(d.photos.map(p => p.id));
  const photos: Photo[] = [];
  let changed = 0;
  const placeUpdates: Record<string, string | null> = {};
  const validPlace = (id: any) => (id && d.places.some(p => p.id === id) ? id : null);
  const tasks = [];
  for (const t of wo.tasks || []) {
    const r = reply.tasks.find(x => x.id === t.id);
    if (!r) { tasks.push(t); continue; }
    const supPhotoIds = [...t.supPhotoIds];
    for (const p of r.supPhotos || []) {
      if (known.has(p.id) || supPhotoIds.includes(p.id)) {
        const cur = d.photos.find(x => x.id === p.id);
        if (cur && p.placeId !== undefined && validPlace(p.placeId) !== (cur.placeId ?? null)) placeUpdates[p.id] = validPlace(p.placeId);
        continue;
      }
      const uri = PHOTO_DIR + p.id + '.jpg';
      await FS.writeAsStringAsync(uri, p.data, { encoding: FS.EncodingType.Base64 });
      photos.push({ id: p.id, uri, takenAt: p.at || Date.now(), placeId: p.placeId !== undefined ? validPlace(p.placeId) : (t.placeId ?? wo.placeId), by: 'supervisor', lightFixed: true });
      supPhotoIds.push(p.id);
    }
    const nt: WOTask = { ...t, status: r.status, supComment: r.supComment || '', supPhotoIds, supUpdatedAt: r.supUpdatedAt || t.supUpdatedAt };
    if (nt.status !== t.status || nt.supComment !== t.supComment || supPhotoIds.length !== t.supPhotoIds.length) changed++;
    tasks.push(nt);
  }
  const allDone = tasks.length > 0 && tasks.every(t => t.status === 'done');
  const anyStarted = tasks.some(t => t.status !== 'pending');
  return {
    wo: { ...wo, tasks, supervisorName: reply.supervisorName || wo.supervisorName, lastReplyAt: Date.now(), updatedAt: Date.now(), status: allDone ? 'done' : anyStarted ? 'in_progress' : wo.status },
    photos, newPhotos: photos.length, changed, placeUpdates,
  };
}

export const newTask = (text: string, extra: Partial<WOTask> = {}): WOTask => ({
  id: uid(), text, photoIds: [], status: 'pending', supComment: '', supPhotoIds: [], myComment: '', myPhotoIds: [], ...extra,
});

function pageHtml(data: PageData): string {
  const lang = data.lang || 'ar';
  const L = JSON.stringify(PAGE_T[lang]);
  const json = JSON.stringify(data).replace(/<\//g, '<\\/');
  return `<!DOCTYPE html>
<html lang="${lang}" dir="${isRtl(lang) ? 'rtl' : 'ltr'}"><head><meta charset="utf-8"/>
<meta name="viewport" content="width=device-width,initial-scale=1"/>
<title>${esc(data.title)}</title>
<style>
*{box-sizing:border-box}body{margin:0;font-family:system-ui,-apple-system,"Segoe UI",Tahoma,sans-serif;background:#f7f5f2;color:#1f1f1f;font-size:16px}
header{background:#7a4b1f;color:#fff;padding:14px 16px}header h1{margin:0;font-size:20px}header .s{opacity:.85;font-size:13px;margin-top:4px}
main{padding:12px;max-width:760px;margin:0 auto}
.card{background:#fff;border:1px solid #e2dcd4;border-radius:12px;padding:12px;margin-bottom:12px}
.info div{margin:2px 0;font-size:14px}.muted{color:#6b6b6b;font-size:13px}
.prog{height:10px;background:#eee;border-radius:5px;overflow:hidden;margin:8px 0}.prog i{display:block;height:100%;background:#2b8a3e}
.task h3{margin:0 0 6px;font-size:16px;display:flex;gap:6px}.task h3 div+div{font-weight:400}.num{color:#7a4b1f;font-weight:700}
.st{display:flex;gap:6px;flex-wrap:wrap;margin:8px 0}.st button{flex:1;min-width:70px;border:1px solid #e2dcd4;background:#fff;border-radius:18px;padding:8px 6px;font-size:14px}
.st button.on{color:#fff;border-color:transparent}
.ph{display:flex;gap:6px;overflow-x:auto;padding:4px 0}.ph .w{position:relative;flex:0 0 auto}.ph img{height:96px;border-radius:8px;display:block}
.ph .w{width:140px}.ph .w img{width:140px;height:105px;object-fit:cover}.ph .w select{width:140px;font-size:12px;margin-top:3px;padding:4px;border:1px solid #e2dcd4;border-radius:6px;background:#fff}
select.all{width:100%;padding:8px;font-size:14px;border:1px solid #e2dcd4;border-radius:10px;background:#fff;margin-top:4px}
.ph .x{position:absolute;top:2px;left:2px;background:rgba(0,0,0,.6);color:#fff;border:0;border-radius:50%;width:26px;height:26px;font-size:15px}
textarea,input[type=text]{width:100%;border:1px solid #e2dcd4;border-radius:10px;padding:8px;font-size:15px;font-family:inherit}
textarea{min-height:64px}
.btn{display:inline-block;border:0;border-radius:10px;padding:11px 14px;font-size:15px;font-weight:600;background:#f3e7da;color:#7a4b1f}
.btn.p{background:#2b8a3e;color:#fff;width:100%;font-size:17px;padding:14px}
.lbl{font-size:13px;color:#6b6b6b;margin:8px 0 4px}
.bar{position:sticky;bottom:0;background:#f7f5f2;padding:10px 12px;border-top:1px solid #e2dcd4}
.toast{position:fixed;bottom:90px;left:50%;transform:translateX(-50%);background:#222;color:#fff;padding:10px 16px;border-radius:10px;display:none;z-index:9}
.big{position:fixed;inset:0;background:rgba(0,0,0,.9);display:none;align-items:center;justify-content:center;z-index:10}.big img{max-width:100%;max-height:100%}
</style></head><body>
<header><h1 id="t"></h1><div class="s" id="sub"></div></header>
<main id="app"></main>
<div class="bar"><button class="btn p" id="save"></button><div class="muted" id="hint" style="text-align:center;margin-top:6px"></div></div>
<div class="toast" id="toast"></div><div class="big" id="big"><img/></div>
<script id="wo-data" type="application/json">${json}</script>
<script>
(function(){
var L=${L};
var D=JSON.parse(document.getElementById('wo-data').textContent);
document.getElementById('save').textContent=L.save;document.getElementById('hint').textContent=L.hint;
var KEY='wo_'+D.woId+'_'+D.tasks.map(function(t){return t.id}).join(','), app=document.getElementById('app');
try{var saved=localStorage.getItem(KEY);if(saved){var s=JSON.parse(saved);if((s.updatedAt||0)>(D.updatedAt||0))D=s;}}catch(e){}
var ST=[['pending',L.pending,'#868e96'],['in_progress',L.in_progress,'#f08c00'],['done',L.st_done,'#2b8a3e'],['blocked',L.blocked,'#c92a2a']];
function esc(t){return String(t||'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;').replace(/\\n/g,'<br>')}
function toast(m){var t=document.getElementById('toast');t.textContent=m;t.style.display='block';clearTimeout(t._h);t._h=setTimeout(function(){t.style.display='none'},2500)}
function keep(){D.updatedAt=Date.now();try{localStorage.setItem(KEY,JSON.stringify(D))}catch(e){}}
function uid(){return Date.now().toString(36)+Math.random().toString(36).slice(2,8)}
var PL=D.places||[];
function opts(sel){return '<option value="">'+L.noLoc+'</option>'+PL.map(function(p){return '<option value="'+p.id+'"'+(p.id===sel?' selected':'')+'>'+esc(p.path)+'</option>'}).join('')}
function img(p,del){return '<div class="w"><img src="data:image/jpeg;base64,'+p.data+'" data-big="1"/>'+(del?'<button class="x" data-del="'+del+'" data-pid="'+p.id+'">✕</button>'+(PL.length?'<select data-pl="'+del+'" data-pid="'+p.id+'">'+opts(p.placeId)+'</select>':''):'')+'</div>'}
function render(){
  document.getElementById('t').textContent=D.title;
  document.getElementById('sub').textContent=[D.project,D.area].filter(Boolean).join(' - ');
  var done=D.tasks.filter(function(t){return t.status==='done'}).length, n=D.tasks.length;
  var h='<div class="card info">'+
    (D.company?'<div><b>'+L.company+':</b> '+esc(D.company)+'</div>':'')+
    (D.due?'<div><b>'+L.due+':</b> '+esc(D.due)+'</div>':'')+
    (D.from?'<div><b>'+L.from+':</b> '+esc(D.from)+'</div>':'')+
    (D.general?'<div style="margin-top:6px">'+esc(D.general)+'</div>':'')+
    '<div class="lbl">'+L.name+'</div><input type="text" id="who" value="'+esc(D.supervisorName)+'"/>'+
    '<div class="prog"><i style="width:'+(n?Math.round(done*100/n):0)+'%"></i></div><div class="muted">'+L.done+' '+done+' '+L.of+' '+n+'</div></div>';
  D.tasks.forEach(function(t,i){
    h+='<div class="card task"><h3><span class="num">'+(i+1)+'.</span> '+(t.texts&&t.texts.length?t.texts:[t.text]).map(function(x){return '<div dir="auto">'+esc(x)+'</div>'}).join('')+'</h3>'+
      (t.place?'<div class="muted">📍 '+esc(t.place)+'</div>':'')+
      (t.photos.length?'<div class="lbl">'+L.reqPhotos+'</div><div class="ph">'+t.photos.map(function(p){return img(p)}).join('')+'</div>':'')+
      '<div class="st">'+ST.map(function(s){return '<button data-t="'+i+'" data-s="'+s[0]+'" class="'+(t.status===s[0]?'on':'')+'" style="'+(t.status===s[0]?'background:'+s[2]:'')+'">'+s[1]+'</button>'}).join('')+'</div>'+
      '<div class="lbl">'+L.comment+'</div><textarea dir="auto" data-c="'+i+'" placeholder="'+esc(L.ph)+'">'+esc(t.supComment).replace(/<br>/g,'\\n')+'</textarea>'+
      '<div class="lbl">'+L.photos+' ('+t.supPhotos.length+')</div><div class="ph">'+t.supPhotos.map(function(p){return img(p,String(i))}).join('')+'</div>'+
      (PL.length&&t.supPhotos.length?'<div class="lbl">'+L.allLoc+'</div><select class="all" data-pla="'+i+'"><option value="-">—</option>'+opts(null).replace('<option value="">','<option value="" >')+'</select>':'')+
      '<label class="btn" style="margin-top:6px">'+L.add+'<input type="file" accept="image/*" multiple data-f="'+i+'" style="display:none"/></label></div>';
  });
  app.innerHTML=h;
}
function compress(file,cb){
  var r=new FileReader();r.onload=function(){var im=new Image();im.onload=function(){
    var w=im.width,h=im.height,m=1200;if(w>m||h>m){if(w>h){h=Math.round(h*m/w);w=m}else{w=Math.round(w*m/h);h=m}}
    var c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(im,0,0,w,h);
    cb(c.toDataURL('image/jpeg',0.6).split(',')[1]);};im.onerror=function(){cb(null)};im.src=r.result};r.readAsDataURL(file);
}
app.addEventListener('click',function(e){
  var b=e.target.closest('button,img');if(!b)return;
  if(b.dataset.s){var t=D.tasks[+b.dataset.t];t.status=b.dataset.s;t.supUpdatedAt=Date.now();keep();render();}
  else if(b.dataset.del){var t2=D.tasks[+b.dataset.del];if(confirm(L.del)){t2.supPhotos=t2.supPhotos.filter(function(p){return p.id!==b.dataset.pid});keep();render();}}
  else if(b.dataset.big){var bg=document.getElementById('big');bg.querySelector('img').src=b.src;bg.style.display='flex';}
});
document.getElementById('big').onclick=function(){this.style.display='none'};
app.addEventListener('input',function(e){
  var el=e.target;
  if(el.dataset.c){var t=D.tasks[+el.dataset.c];t.supComment=el.value;t.supUpdatedAt=Date.now();keep();}
  if(el.id==='who'){D.supervisorName=el.value;keep();}
});
app.addEventListener('change',function(e){
  var el=e.target;
  if(el.dataset.pl!==undefined){var tt=D.tasks[+el.dataset.pl];tt.supPhotos.forEach(function(p){if(p.id===el.dataset.pid)p.placeId=el.value||null});tt.supUpdatedAt=Date.now();keep();return;}
  if(el.dataset.pla!==undefined){if(el.value==='-')return;var t3=D.tasks[+el.dataset.pla];t3.supPhotos.forEach(function(p){p.placeId=el.value||null});t3.supUpdatedAt=Date.now();keep();render();return;}
  if(!el.dataset.f)return;var t=D.tasks[+el.dataset.f],files=[].slice.call(el.files||[]),left=files.length;
  if(!left)return;toast(L.prep);
  files.forEach(function(f){compress(f,function(b){if(b)t.supPhotos.push({id:uid(),data:b,at:Date.now(),placeId:t.placeId||null});if(--left===0){t.supUpdatedAt=Date.now();keep();render();toast(L.added);}})});
});
document.getElementById('save').onclick=function(){
  keep();
  var doc=document.documentElement.cloneNode(true);
  doc.querySelector('#app').innerHTML='';doc.querySelector('#big img').removeAttribute('src');doc.querySelector('#big').removeAttribute('style');doc.querySelector('#toast').removeAttribute('style');
  doc.querySelector('#wo-data').textContent=JSON.stringify(D).replace(/<\\//g,'<\\\\/');
  var html='<!DOCTYPE html>\\n'+doc.outerHTML;
  var name=(D.title+'_'+L.reply).replace(/[\\\\/:*?"<>|\\s]+/g,'_')+'.html';
  var blob=new Blob([html],{type:'text/html'});
  try{var file=new File([blob],name,{type:'text/html'});
    if(navigator.canShare&&navigator.canShare({files:[file]})){navigator.share({files:[file],title:D.title}).catch(function(){dl()});return;}}catch(e){}
  dl();
  function dl(){var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();a.remove();
    toast(L.saved);}
};
render();
})();
</script></body></html>`;
}

function esc(t: string) { return (t || '').replace(/&/g, '&amp;').replace(/</g, '&lt;'); }
