/**
 * نواة كشف وإزالة الأختام الموجودة على الصور المستوردة (ختم تاريخ/موقع، شعار شركة…).
 * الكود هذا نص JavaScript يشتغل داخل WebView مخفي (canvas) عشان ما نثقّل واجهة التطبيق.
 * - detectStamps: يدوّر على نص أبيض بحد داكن قريب من أطراف الصورة، وصناديق شعار بيضاء ملاصقة للحافة
 * - eraseRects: يمسح المربعات ويعبيها من الخلفية المحيطة (وضع "ذكي" يمسح الحروف بس ويخلي اللي بينها)
 */
export const ERASE_CORE = String.raw`
// ---- نواة كشف وإزالة الأختام (تشتغل داخل WebView ونفسها نختبرها في Node) ----
// detectStamps(p,w,h): p = RGBA لصورة مصغرة. يرجع مربعات نسبية [{x,y,w,h}] (0..1)
// eraseRects(p,W,H,rects): يمسح المربعات (بالبكسل) ويعبيها من الخلفية المحيطة

function ssLabel(map, w, h) {
  // مكونات متصلة (4-جوار) — يرجع قائمة {x0,y0,x1,y1,n}
  var lab = new Int32Array(w * h), comps = [], st = new Int32Array(w * h), id = 0;
  for (var i = 0; i < w * h; i++) {
    if (!map[i] || lab[i]) continue;
    id++; var sp = 0; st[sp++] = i; lab[i] = id;
    var c = { x0: w, y0: h, x1: 0, y1: 0, n: 0 };
    while (sp) {
      var j = st[--sp], x = j % w, y = (j / w) | 0;
      c.n++; if (x < c.x0) c.x0 = x; if (x > c.x1) c.x1 = x; if (y < c.y0) c.y0 = y; if (y > c.y1) c.y1 = y;
      if (x > 0 && map[j - 1] && !lab[j - 1]) { lab[j - 1] = id; st[sp++] = j - 1; }
      if (x < w - 1 && map[j + 1] && !lab[j + 1]) { lab[j + 1] = id; st[sp++] = j + 1; }
      if (y > 0 && map[j - w] && !lab[j - w]) { lab[j - w] = id; st[sp++] = j - w; }
      if (y < h - 1 && map[j + w] && !lab[j + w]) { lab[j + w] = id; st[sp++] = j + w; }
    }
    comps.push(c);
  }
  return comps;
}

function ssDilate(map, w, h, rx, ry) {
  // تمديد مستطيل (أفقي ثم عمودي) بمجموع تراكمي
  var tmp = new Uint8Array(w * h), out = new Uint8Array(w * h), x, y, s;
  for (y = 0; y < h; y++) {
    var row = y * w, cs = new Int32Array(w + 1);
    for (x = 0; x < w; x++) cs[x + 1] = cs[x] + map[row + x];
    for (x = 0; x < w; x++) { s = cs[Math.min(w, x + rx + 1)] - cs[Math.max(0, x - rx)]; tmp[row + x] = s > 0 ? 1 : 0; }
  }
  for (x = 0; x < w; x++) {
    var cs2 = new Int32Array(h + 1);
    for (y = 0; y < h; y++) cs2[y + 1] = cs2[y] + tmp[y * w + x];
    for (y = 0; y < h; y++) { s = cs2[Math.min(h, y + ry + 1)] - cs2[Math.max(0, y - ry)]; out[y * w + x] = s > 0 ? 1 : 0; }
  }
  return out;
}

function detectStamps(p, w, h) {
  var N = w * h, i, x, y;
  var lum = new Float32Array(N), white = new Uint8Array(N), pure = new Uint8Array(N);
  for (i = 0; i < N; i++) {
    var r = p[i * 4], g = p[i * 4 + 1], b = p[i * 4 + 2];
    var mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    lum[i] = 0.299 * r + 0.587 * g + 0.114 * b;
    white[i] = mn >= 232 && mx - mn <= 28 ? 1 : 0;
    pure[i] = mn >= 246 && mx - mn <= 14 ? 1 : 0;
  }
  var boxes = [];
  var edge = (Math.min(w, h) * 0.03) | 0;
  var A = w * h;

  // 1) صندوق شعار أبيض صافي ملاصق لطرف الصورة
  var pc = ssLabel(pure, w, h);
  for (var k = 0; k < pc.length; k++) {
    var c = pc[k], bw = c.x1 - c.x0 + 1, bh = c.y1 - c.y0 + 1, ba = bw * bh;
    var touches = c.x0 <= edge || c.y0 <= edge || c.x1 >= w - 1 - edge || c.y1 >= h - 1 - edge;
    if (!touches || ba < A * 0.002 || ba > A * 0.12) continue;
    if (c.n / ba < 0.5 || bw / bh > 8 || bh / bw > 8) continue;
    // لازم الحافة تكون حادة: الصندوق أبيض والخارج أغمق بوضوح
    boxes.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, kind: 'box' });
  }

  // 2) نص أبيض بحد/ظل داكن (ختم التاريخ والموقع)
  var rad = Math.max(1, Math.round(w / 500)) + 1;
  var text = new Uint8Array(N);
  for (y = rad; y < h - rad; y++) for (x = rad; x < w - rad; x++) {
    i = y * w + x;
    if (!white[i]) continue;
    var L = lum[i], hit = false;
    for (var dy = -rad; dy <= rad && !hit; dy++) for (var dx = -rad; dx <= rad; dx++) {
      if (lum[i + dy * w + dx] < L - 110) { hit = true; break; }
    }
    if (hit) text[i] = 1;
  }
  // نشيل اللي داخل صناديق الشعار
  var dl = ssDilate(text, w, h, Math.round(w * 0.018), Math.round(h * 0.006));
  var tc = ssLabel(dl, w, h);
  for (k = 0; k < tc.length; k++) {
    c = tc[k]; bw = c.x1 - c.x0 + 1; bh = c.y1 - c.y0 + 1;
    var cy = (c.y0 + c.y1) / 2 / h;
    if (bh > h * 0.2 || bw < w * 0.06) continue;
    if (cy > 0.28 && cy < 0.72) continue; // الأختام عادة فوق أو تحت
    // كثافة بكسلات النص داخل المربع
    var cnt = 0;
    for (y = c.y0; y <= c.y1; y++) for (x = c.x0; x <= c.x1; x++) cnt += text[y * w + x];
    if (cnt < bw * bh * 0.04 || cnt < 30) continue;
    boxes.push({ x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, kind: 'text' });
  }

  // دمج المربعات المتقاربة (أسطر الختم الواحد)
  var gap = w * 0.02, merged = true;
  while (merged) {
    merged = false;
    for (var a = 0; a < boxes.length && !merged; a++) for (var b2 = a + 1; b2 < boxes.length; b2++) {
      var A1 = boxes[a], B = boxes[b2];
      if (A1.x0 - gap <= B.x1 && B.x0 - gap <= A1.x1 && A1.y0 - gap <= B.y1 && B.y0 - gap <= A1.y1) {
        A1.x0 = Math.min(A1.x0, B.x0); A1.y0 = Math.min(A1.y0, B.y0); A1.x1 = Math.max(A1.x1, B.x1); A1.y1 = Math.max(A1.y1, B.y1);
        boxes.splice(b2, 1); merged = true; break;
      }
    }
  }
  var pad = Math.max(2, w * 0.006);
  return boxes.map(function (q) {
    var x0 = Math.max(0, q.x0 - pad), y0 = Math.max(0, q.y0 - pad), x1 = Math.min(w, q.x1 + 1 + pad), y1 = Math.min(h, q.y1 + 1 + pad);
    return { x: x0 / w, y: y0 / h, w: (x1 - x0) / w, h: (y1 - y0) / h, mode: q.kind === 'box' ? 'full' : 'smart' };
  });
}

// تعبئة بالهرم (pull-push): كل بكسل ممسوح ياخذ لون محيطه بشكل ناعم، وبعدها نضيف حبيبات بسيطة تشبه الصورة
function fillRegion(p, W, H, rx0, ry0, rx1, ry1, mask) {
  var mW = rx1 - rx0;
  var mw = Math.round(Math.max(rx1 - rx0, ry1 - ry0) * 0.35) + 8;
  var X0 = Math.max(0, rx0 - mw), Y0 = Math.max(0, ry0 - mw), X1 = Math.min(W, rx1 + mw), Y1 = Math.min(H, ry1 + mw);
  var w = X1 - X0, h = Y1 - Y0, n = w * h, x, y, i, j;
  var R = new Float32Array(n), G = new Float32Array(n), B = new Float32Array(n), Wt = new Float32Array(n);
  for (y = 0; y < h; y++) for (x = 0; x < w; x++) {
    i = y * w + x; j = ((y + Y0) * W + x + X0) * 4;
    var gx = x + X0, gy = y + Y0, inside = gx >= rx0 && gx < rx1 && gy >= ry0 && gy < ry1 && (!mask || mask[(gy - ry0) * mW + gx - rx0]);
    if (!inside) { R[i] = p[j]; G[i] = p[j + 1]; B[i] = p[j + 2]; Wt[i] = 1; }
  }
  // تقدير الحبيبات من الإطار المحيط
  var sd = 0, sn = 0;
  for (y = 1; y < h; y++) for (x = 1; x < w; x++) {
    i = y * w + x;
    if (Wt[i] && Wt[i - 1] && Wt[i - w]) { var d1 = G[i] - G[i - 1], d2 = G[i] - G[i - w]; if (Math.abs(d1) < 25 && Math.abs(d2) < 25) { sd += d1 * d1 + d2 * d2; sn += 2; } }
  }
  var sigma = sn ? Math.min(8, Math.sqrt(sd / sn / 2)) : 0;
  // pull
  var lv = [{ w: w, h: h, R: R, G: G, B: B, W: Wt }];
  while (lv[lv.length - 1].w > 1 || lv[lv.length - 1].h > 1) {
    var P = lv[lv.length - 1], nw = Math.max(1, (P.w + 1) >> 1), nh = Math.max(1, (P.h + 1) >> 1);
    var Q = { w: nw, h: nh, R: new Float32Array(nw * nh), G: new Float32Array(nw * nh), B: new Float32Array(nw * nh), W: new Float32Array(nw * nh) };
    for (y = 0; y < nh; y++) for (x = 0; x < nw; x++) {
      var sr = 0, sg = 0, sb = 0, sw = 0;
      for (var dy = 0; dy < 2; dy++) for (var dx = 0; dx < 2; dx++) {
        var xx = 2 * x + dx, yy = 2 * y + dy; if (xx >= P.w || yy >= P.h) continue;
        var k = yy * P.w + xx, ww = P.W[k]; sr += P.R[k] * ww; sg += P.G[k] * ww; sb += P.B[k] * ww; sw += ww;
      }
      var q = y * nw + x;
      if (sw > 0) { Q.R[q] = sr / sw; Q.G[q] = sg / sw; Q.B[q] = sb / sw; }
      Q.W[q] = Math.min(1, sw);
    }
    lv.push(Q);
  }
  // push
  for (var l = lv.length - 2; l >= 0; l--) {
    var F = lv[l], U = lv[l + 1];
    for (y = 0; y < F.h; y++) for (x = 0; x < F.w; x++) {
      i = y * F.w + x; var a = F.W[i]; if (a >= 1) continue;
      var fx = Math.min(U.w - 1, Math.max(0, (x - 0.5) / 2)), fy = Math.min(U.h - 1, Math.max(0, (y - 0.5) / 2));
      var x0 = Math.floor(fx), y0 = Math.floor(fy), x1 = Math.min(U.w - 1, x0 + 1), y1 = Math.min(U.h - 1, y0 + 1), tx = fx - x0, ty = fy - y0;
      var k00 = y0 * U.w + x0, k10 = y0 * U.w + x1, k01 = y1 * U.w + x0, k11 = y1 * U.w + x1;
      var w00 = (1 - tx) * (1 - ty), w10 = tx * (1 - ty), w01 = (1 - tx) * ty, w11 = tx * ty;
      var ur = U.R[k00] * w00 + U.R[k10] * w10 + U.R[k01] * w01 + U.R[k11] * w11;
      var ug = U.G[k00] * w00 + U.G[k10] * w10 + U.G[k01] * w01 + U.G[k11] * w11;
      var ub = U.B[k00] * w00 + U.B[k10] * w10 + U.B[k01] * w01 + U.B[k11] * w11;
      F.R[i] = a * F.R[i] + (1 - a) * ur; F.G[i] = a * F.G[i] + (1 - a) * ug; F.B[i] = a * F.B[i] + (1 - a) * ub; F.W[i] = 1;
    }
  }
  var seed = 1234567;
  function rnd() { seed = (seed * 1103515245 + 12345) & 0x7fffffff; return seed / 0x7fffffff; }
  for (y = ry0; y < ry1; y++) for (x = rx0; x < rx1; x++) {
    if (mask && !mask[(y - ry0) * mW + x - rx0]) continue;
    i = (y - Y0) * w + (x - X0); j = (y * W + x) * 4;
    var nz = sigma ? (rnd() + rnd() + rnd() - 1.5) * sigma * 1.6 : 0;
    p[j] = Math.max(0, Math.min(255, R[i] + nz)); p[j + 1] = Math.max(0, Math.min(255, G[i] + nz)); p[j + 2] = Math.max(0, Math.min(255, B[i] + nz));
  }
}

// قناع ذكي: يمسح حروف الختم (الأبيض/الملوّن الفاقع وحدّها الداكن) ويخلي اللي بينها من الصورة الأصلية
function smartMask(p, W, H, x0, y0, x1, y1) {
  var mw = x1 - x0, mh = y1 - y0, x, y, j, k;
  // إحصائيات الإطار المحيط بالمربع (الخلفية الحقيقية)
  var ring = Math.max(4, Math.round(Math.min(W, H) * 0.01)), lums = [], satB = 0, rn = 0;
  for (y = Math.max(0, y0 - ring); y < Math.min(H, y1 + ring); y++) for (x = Math.max(0, x0 - ring); x < Math.min(W, x1 + ring); x++) {
    if (x >= x0 && x < x1 && y >= y0 && y < y1) continue;
    if ((x + y) & 1) continue;
    j = (y * W + x) * 4;
    var r = p[j], g = p[j + 1], b = p[j + 2], mx = Math.max(r, g, b), mn = Math.min(r, g, b);
    lums.push(0.299 * r + 0.587 * g + 0.114 * b); rn++;
    if (mx >= 170 && mx - mn >= 90) satB++;
  }
  lums.sort(function (a, b) { return a - b; });
  var p95 = lums.length ? lums[Math.floor(lums.length * 0.95)] : 200;
  var thr = Math.max(200, Math.min(240, p95 + 14));
  var useColor = rn > 0 && satB / rn < 0.02;
  var core = new Uint8Array(mw * mh), cnt = 0;
  for (y = 0; y < mh; y++) for (x = 0; x < mw; x++) {
    j = ((y + y0) * W + x + x0) * 4;
    var r2 = p[j], g2 = p[j + 1], b2 = p[j + 2], mx2 = Math.max(r2, g2, b2), mn2 = Math.min(r2, g2, b2);
    var L = 0.299 * r2 + 0.587 * g2 + 0.114 * b2;
    if ((L >= thr && mx2 - mn2 <= 40) || (useColor && mx2 >= 170 && mx2 - mn2 >= 90)) { core[y * mw + x] = 1; cnt++; }
  }
  if (cnt < mw * mh * 0.01) return null; // ما لقينا حروف واضحة: نمسح المربع كامل
  var rad = Math.max(2, Math.round(Math.max(W, H) * 0.0028));
  var m = ssDilate(core, mw, mh, rad, rad), on = 0;
  for (k = 0; k < m.length; k++) on += m[k];
  return on > m.length * 0.8 ? null : m;
}

function eraseRects(p, W, H, rects) {
  for (var k = 0; k < rects.length; k++) {
    var r = rects[k];
    var x0 = Math.max(0, Math.floor(r.x * W)), y0 = Math.max(0, Math.floor(r.y * H));
    var x1 = Math.min(W, Math.ceil((r.x + r.w) * W)), y1 = Math.min(H, Math.ceil((r.y + r.h) * H));
    if (x1 - x0 < 2 || y1 - y0 < 2) continue;
    var mask = r.mode === 'full' ? null : smartMask(p, W, H, x0, y0, x1, y1);
    fillRegion(p, W, H, x0, y0, x1, y1, mask);
  }
}

`;
