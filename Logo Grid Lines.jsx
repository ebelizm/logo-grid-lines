#target illustrator
/*
================================================================================
  Logo Grid Lines.jsx  v2  -  akurat untuk bentuk BULAT / melengkung
  Adobe Illustrator Script - Construction Grid / Guide Lines

  Pilih logo / object / teks / gambar -> File > Scripts > Logo Grid Lines

  PERBAIKAN v2 (v1 tidak akurat untuk logo bulat):
  1. Lingkaran konstruksi sekarang DI-FIT ke lengkungan aslinya.
     Outline object di-sample, lalu tiap busur yang benar-benar melengkung
     dicarikan lingkaran terbaiknya (least-squares circle fit) lengkap
     dengan titik pusat + garis radius. Busur yang tidak cukup bulat
     TIDAK dipaksa jadi lingkaran.
     -> v1 memakai lingkaran inscribed/circumscribed dari bounding box,
        yang tidak mengikuti lengkungan logo sama sekali. Sekarang itu
        hanya opsi tambahan, default MATI.
  2. Garis ekstremum sejati: titik tertinggi/terendah/terkiri/terkanan
     dari tiap kurva Bezier dihitung analitik (turunan kurva = 0),
     bukan hanya dari anchor point. Di logo bulat, puncak lengkungan
     biasanya BUKAN di anchor point.
  3. Gambar raster (PNG/JPG placed image) sekarang di-Image Trace
     OTOMATIS pada salinannya (asli tidak diubah, salinan trace dihapus
     setelah dianalisis), jadi bentuk bulat di dalam gambar terbaca.
     Teks juga di-outline pada salinannya dengan cara yang sama.
  4. Garis anchor yang berdekatan digabung (clustering) supaya grid
     tidak penuh garis dobel dari hasil trace.
  5. Opsional: garis singgung (tangent) di anchor, garis handle,
     perpanjangan sisi lurus, titik tengah segmen, rule of thirds,
     diagonal, dan Guides asli Illustrator.

  Hasil masuk ke layer "Logo Grid Lines" dalam 1 group.
  Kompatibel: Adobe Illustrator CS6 - CC 2026 (ExtendScript / ES3)
================================================================================
*/

(function () {

    if (app.documents.length === 0) {
        alert("Tidak ada dokumen terbuka.\nBuka dokumen dulu, pilih object/logo/gambar, lalu jalankan lagi script ini.");
        return;
    }
    var doc = app.activeDocument;
    if (!doc.selection || doc.selection.length === 0) {
        alert("Belum ada object yang dipilih.\n\nPilih dulu logo / object / teks / gambar di artboard, lalu jalankan script ini lagi.");
        return;
    }

    // salin daftar selection (proses trace/outline mengubah selection)
    var selection = [];
    var si;
    for (si = 0; si < doc.selection.length; si++) selection.push(doc.selection[si]);

    // ------------------------------------------------------------------
    // 1) Kumpulkan path, anchor, handle, bounds
    // ------------------------------------------------------------------
    var bounds = null;          // [left, top, right, bottom]
    var paths = [];             // [{segments:[{p0,c1,c2,p1}], closed:bool}]
    var anchors = [];           // [[x,y], ...]
    var handles = [];           // [{a:[x,y], l:[x,y], r:[x,y]}]
    var tracedCount = 0;
    var outlinedCount = 0;
    var traceFilter = null;     // {w,h,diag} saat mengumpulkan hasil trace

    function mergeBounds(b) {
        if (!b || b.length !== 4) return;
        if (bounds === null) bounds = [b[0], b[1], b[2], b[3]];
        else {
            if (b[0] < bounds[0]) bounds[0] = b[0];
            if (b[1] > bounds[1]) bounds[1] = b[1];
            if (b[2] > bounds[2]) bounds[2] = b[2];
            if (b[3] < bounds[3]) bounds[3] = b[3];
        }
    }

    function collect(item, allowTrace) {
        var i;
        try {
            if (item.typename === "GroupItem") {
                for (i = 0; i < item.pageItems.length; i++) collect(item.pageItems[i], allowTrace);
                return;
            }
            if (item.typename === "CompoundPathItem") {
                for (i = 0; i < item.pathItems.length; i++) collectPath(item.pathItems[i]);
                return;
            }
            if (item.typename === "PathItem") { collectPath(item); return; }

            if ((item.typename === "PlacedItem" || item.typename === "RasterItem") && allowTrace) {
                if (tryTrace(item)) { tracedCount++; return; }
                if (item.geometricBounds) mergeBounds(item.geometricBounds);
                return;
            }
            if (item.typename === "TextFrame" && allowTrace) {
                if (tryOutlineText(item)) { outlinedCount++; return; }
                if (item.geometricBounds) mergeBounds(item.geometricBounds);
                return;
            }
            if (item.geometricBounds) mergeBounds(item.geometricBounds);
        } catch (e) { /* lewati item bermasalah */ }
    }

    function collectPath(pathItem) {
        try {
            if (pathItem.guides || pathItem.clipping) return;
            var pts = pathItem.pathPoints;
            if (!pts || pts.length === 0) return;
            var b = pathItem.geometricBounds;
            var pw = b[2] - b[0], ph = b[1] - b[3];

            if (traceFilter) {
                // buang latar persegi hasil trace (menutupi seluruh gambar)
                if (pts.length <= 6 && pw > traceFilter.w * 0.995 && ph > traceFilter.h * 0.995) return;
                // buang bintik noise hasil trace
                if (pw < traceFilter.diag * 0.004 && ph < traceFilter.diag * 0.004) return;
            }

            mergeBounds(b);
            var segments = [];
            var n = pts.length;
            var limit = pathItem.closed ? n : n - 1;
            var i, j;
            for (i = 0; i < n; i++) {
                anchors.push([pts[i].anchor[0], pts[i].anchor[1]]);
                handles.push({
                    a: [pts[i].anchor[0], pts[i].anchor[1]],
                    l: [pts[i].leftDirection[0], pts[i].leftDirection[1]],
                    r: [pts[i].rightDirection[0], pts[i].rightDirection[1]]
                });
            }
            for (j = 0; j < limit; j++) {
                var nxt = (j + 1) % n;
                segments.push({
                    p0: [pts[j].anchor[0], pts[j].anchor[1]],
                    c1: [pts[j].rightDirection[0], pts[j].rightDirection[1]],
                    c2: [pts[nxt].leftDirection[0], pts[nxt].leftDirection[1]],
                    p1: [pts[nxt].anchor[0], pts[nxt].anchor[1]]
                });
            }
            if (segments.length > 0) paths.push({ segments: segments, closed: pathItem.closed });
        } catch (e) {}
    }

    // Image Trace pada SALINAN gambar; asli tidak disentuh.
    function tryTrace(item) {
        var dup = null, plugin = null, expanded = null;
        var pathsBefore = paths.length;
        try {
            var ib = item.geometricBounds;
            dup = item.duplicate();
            plugin = dup.trace();
            dup = null; // sudah jadi source art plugin
            var o = plugin.tracing.tracingOptions;
            try { o.tracingMode = TracingModeType.TRACINGMODEBLACKANDWHITE; } catch (e1) {}
            try { o.tracingMethod = TracingMethodType.TRACINGMETHODABUTTING; } catch (e2) {}
            try { o.ignoreWhite = true; } catch (e3) {}
            try { o.threshold = 128; } catch (e4) {}
            try { o.fills = true; } catch (e5) {}
            try { o.strokes = false; } catch (e6) {}
            try { o.pathFitting = 1; } catch (e7) {}
            try { o.cornerAngle = 20; } catch (e8) {}
            try { o.minArea = 10; } catch (e9) {}
            app.redraw();
            expanded = plugin.tracing.expandTracing();
            plugin = null;
            traceFilter = {
                w: ib[2] - ib[0], h: ib[1] - ib[3],
                diag: Math.sqrt(Math.pow(ib[2] - ib[0], 2) + Math.pow(ib[1] - ib[3], 2))
            };
            collect(expanded, false);
            traceFilter = null;
            try { expanded.remove(); } catch (e10) {}
            expanded = null;
            return paths.length > pathsBefore;
        } catch (err) {
            traceFilter = null;
            try { if (expanded) expanded.remove(); } catch (e11) {}
            try { if (plugin) plugin.remove(); } catch (e12) {}
            try { if (dup) dup.remove(); } catch (e13) {}
            return false;
        }
    }

    // Outline teks pada SALINAN; teks asli tidak disentuh.
    function tryOutlineText(item) {
        var dup = null, outlined = null;
        var pathsBefore = paths.length;
        try {
            dup = item.duplicate();
            outlined = dup.createOutline();
            dup = null;
            if (outlined) {
                collect(outlined, false);
                try { outlined.remove(); } catch (e1) {}
            }
            return paths.length > pathsBefore;
        } catch (err) {
            try { if (outlined) outlined.remove(); } catch (e2) {}
            try { if (dup) dup.remove(); } catch (e3) {}
            return false;
        }
    }

    for (si = 0; si < selection.length; si++) collect(selection[si], true);

    if (bounds === null) {
        alert("Object terpilih tidak punya bounds yang bisa dibaca.");
        return;
    }

    var L = bounds[0], T = bounds[1], R = bounds[2], B = bounds[3];
    var W = R - L, H = T - B;
    var CX = (L + R) / 2, CY = (T + B) / 2;
    var DIAG = Math.sqrt(W * W + H * H);
    if (DIAG === 0) { alert("Ukuran object 0, grid tidak bisa dibuat."); return; }

    // ------------------------------------------------------------------
    // 2) Geometri kurva: sample outline, ekstremum, circle fit
    // ------------------------------------------------------------------
    function bezierPoint(seg, t) {
        var u = 1 - t;
        var a = u * u * u, b = 3 * u * u * t, c = 3 * u * t * t, d = t * t * t;
        return [
            a * seg.p0[0] + b * seg.c1[0] + c * seg.c2[0] + d * seg.p1[0],
            a * seg.p0[1] + b * seg.c1[1] + c * seg.c2[1] + d * seg.p1[1]
        ];
    }

    // titik ekstremum sejati tiap segmen (turunan x/y = 0)
    function findExtrema() {
        var out = [];
        var pi, gi, axis, k;
        for (pi = 0; pi < paths.length; pi++) {
            var segs = paths[pi].segments;
            for (gi = 0; gi < segs.length; gi++) {
                var s = segs[gi];
                for (axis = 0; axis < 2; axis++) {
                    var A = s.c1[axis] - s.p0[axis];
                    var Bv = s.c2[axis] - s.c1[axis];
                    var C = s.p1[axis] - s.c2[axis];
                    var qa = A - 2 * Bv + C, qb = 2 * (Bv - A), qc = A;
                    var roots = [];
                    if (Math.abs(qa) < 1e-12) {
                        if (Math.abs(qb) > 1e-12) roots.push(-qc / qb);
                    } else {
                        var disc = qb * qb - 4 * qa * qc;
                        if (disc >= 0) {
                            var sq = Math.sqrt(disc);
                            roots.push((-qb + sq) / (2 * qa));
                            roots.push((-qb - sq) / (2 * qa));
                        }
                    }
                    for (k = 0; k < roots.length; k++) {
                        var t = roots[k];
                        if (t > 0.001 && t < 0.999) out.push(bezierPoint(s, t));
                    }
                }
            }
        }
        // gabung titik yang berdekatan
        var tol = Math.max(DIAG * 0.004, 0.4);
        var kept = [], i, j2, dup2;
        for (i = 0; i < out.length; i++) {
            dup2 = false;
            for (j2 = 0; j2 < kept.length; j2++) {
                if (Math.abs(out[i][0] - kept[j2][0]) < tol && Math.abs(out[i][1] - kept[j2][1]) < tol) { dup2 = true; break; }
            }
            if (!dup2) kept.push(out[i]);
        }
        return kept;
    }

    // sample outline tiap path jadi polyline rapat
    function samplePaths() {
        var sampled = [];
        var total = 0, pi, gi, i;
        for (pi = 0; pi < paths.length; pi++) {
            var pts = [];
            var segs = paths[pi].segments;
            for (gi = 0; gi < segs.length; gi++) {
                var s = segs[gi];
                // perkiraan panjang segmen dari poligon kontrol
                var len = dist(s.p0, s.c1) + dist(s.c1, s.c2) + dist(s.c2, s.p1);
                var n = Math.round(len / (DIAG / 500));
                if (n < 4) n = 4;
                if (n > 32) n = 32;
                for (i = 0; i < n; i++) pts.push(bezierPoint(s, i / n));
            }
            if (!paths[pi].closed && segs.length > 0) pts.push(segs[segs.length - 1].p1);
            if (pts.length >= 8) {
                sampled.push({ pts: pts, closed: paths[pi].closed });
                total += pts.length;
            }
        }
        // batasi total sample supaya script tetap cepat di logo rumit
        if (total > 1800) {
            var stride = Math.ceil(total / 1800);
            for (pi = 0; pi < sampled.length; pi++) {
                var down = [];
                for (i = 0; i < sampled[pi].pts.length; i += stride) down.push(sampled[pi].pts[i]);
                sampled[pi].pts = down;
            }
        }
        return sampled;
    }

    function dist(a, b) {
        var dx = a[0] - b[0], dy = a[1] - b[1];
        return Math.sqrt(dx * dx + dy * dy);
    }

    // least-squares circle fit (Kasa) untuk titik pts[s..e] langkah 2.
    // Koordinat digeser ke pusat bounds dulu agar stabil numerik.
    function circleFit(pts, s, e) {
        var m00 = 0, m01 = 0, m02 = 0, m11 = 0, m12 = 0, m22 = 0;
        var v0 = 0, v1 = 0, v2 = 0, count = 0, i;
        for (i = s; i <= e; i += 2) {
            var x = pts[i][0] - CX, y = pts[i][1] - CY;
            var a0 = 2 * x, a1 = 2 * y, bb = x * x + y * y;
            m00 += a0 * a0; m01 += a0 * a1; m02 += a0;
            m11 += a1 * a1; m12 += a1; m22 += 1;
            v0 += a0 * bb; v1 += a1 * bb; v2 += bb;
            count++;
        }
        if (count < 6) return null;
        var M = [[m00, m01, m02, v0], [m01, m11, m12, v1], [m02, m12, m22, v2]];
        // eliminasi Gauss dengan pivot parsial
        var col, row, k;
        for (col = 0; col < 3; col++) {
            var piv = col;
            for (row = col + 1; row < 3; row++) {
                if (Math.abs(M[row][col]) > Math.abs(M[piv][col])) piv = row;
            }
            if (Math.abs(M[piv][col]) < 1e-12) return null;
            if (piv !== col) { var tmp = M[col]; M[col] = M[piv]; M[piv] = tmp; }
            for (row = col + 1; row < 3; row++) {
                var f = M[row][col] / M[col][col];
                for (k = col; k < 4; k++) M[row][k] -= f * M[col][k];
            }
        }
        var sol = [0, 0, 0];
        for (row = 2; row >= 0; row--) {
            var sum = M[row][3];
            for (k = row + 1; k < 3; k++) sum -= M[row][k] * sol[k];
            sol[row] = sum / M[row][row];
        }
        var cx = sol[0], cy = sol[1];
        var r2 = sol[2] + cx * cx + cy * cy;
        if (r2 <= 0) return null;
        var r = Math.sqrt(r2);
        cx += CX; cy += CY;
        // galat radial + rentang sudut busur
        var se = 0, maxErr = 0, span = 0, prevAng = null;
        for (i = s; i <= e; i += 2) {
            var d = Math.sqrt(Math.pow(pts[i][0] - cx, 2) + Math.pow(pts[i][1] - cy, 2));
            var err = Math.abs(d - r);
            se += err * err;
            if (err > maxErr) maxErr = err;
            var ang = Math.atan2(pts[i][1] - cy, pts[i][0] - cx);
            if (prevAng !== null) {
                var da = ang - prevAng;
                while (da > Math.PI) da -= 2 * Math.PI;
                while (da < -Math.PI) da += 2 * Math.PI;
                span += Math.abs(da);
            }
            prevAng = ang;
        }
        return {
            cx: cx, cy: cy, r: r,
            rms: Math.sqrt(se / count), maxErr: maxErr,
            spanDeg: span * 180 / Math.PI
        };
    }

    // segmentasi busur rakus (greedy): tumbuhkan busur selama lingkaran
    // fit-nya masih dalam toleransi, lalu mulai busur berikutnya.
    function fitArcs(sampled, tol) {
        var arcs = [];
        var pi;
        for (pi = 0; pi < sampled.length; pi++) {
            var pts0 = sampled[pi].pts;
            var closed = sampled[pi].closed;
            var n = pts0.length;
            var pts = closed ? pts0.concat(pts0) : pts0;
            // panjang kumulatif
            var cum = [0], i;
            for (i = 1; i < pts.length; i++) cum.push(cum[i - 1] + dist(pts[i - 1], pts[i]));
            var step = Math.max(2, Math.round(n * 0.004));
            var minPts = 14;
            var s = 0;
            var guard = 0;
            while (s < n && guard < n * 4 + 100) {
                guard++;
                var best = null, bestE = -1;
                var e = s + minPts;
                var limitE = closed ? Math.min(s + n, pts.length - 1) : pts.length - 1;
                while (e <= limitE) {
                    var fit = circleFit(pts, s, e);
                    if (!fit) break;
                    var good = fit.rms <= tol && fit.maxErr <= tol * 3 &&
                               fit.r > DIAG * 0.025 && fit.r < DIAG * 0.85 &&
                               fit.spanDeg < 205;
                    if (good) { best = fit; bestE = e; }
                    else {
                        if (best && e - bestE > step * 3) break;
                        if (!best && cum[e] - cum[s] > DIAG * 0.25) break;
                    }
                    e += step;
                }
                if (best) {
                    var arcLen = cum[bestE] - cum[s];
                    if (best.spanDeg >= 25 && arcLen >= DIAG * 0.065) {
                        best.arcLen = arcLen;
                        best.startPt = pts[Math.floor((s + bestE) / 2)]; // titik tengah busur, untuk garis radius
                        arcs.push(best);
                        s = bestE;
                        continue;
                    }
                }
                s += step;
            }
        }
        // gabung lingkaran yang hampir sama (busur terpotong titik awal)
        arcs.sort(function (a, b) { return b.arcLen - a.arcLen; });
        var kept = [], i2, j2;
        for (i2 = 0; i2 < arcs.length; i2++) {
            var dup3 = false;
            for (j2 = 0; j2 < kept.length; j2++) {
                var mergeTol = Math.max(DIAG * 0.012, kept[j2].r * 0.10);
                if (dist([arcs[i2].cx, arcs[i2].cy], [kept[j2].cx, kept[j2].cy]) < mergeTol &&
                    Math.abs(arcs[i2].r - kept[j2].r) < mergeTol) { dup3 = true; break; }
            }
            if (!dup3) kept.push(arcs[i2]);
            if (kept.length >= 30) break;
        }
        return kept;
    }

    var extrema = findExtrema();
    var sampledPaths = samplePaths();

    // ------------------------------------------------------------------
    // 3) Dialog opsi
    // ------------------------------------------------------------------
    var opts = showDialog();
    if (opts === null) return;

    var pad = Math.max(W, H) * (opts.extendPercent / 100);
    if (pad < 10) pad = 10;
    var x1 = L - pad, x2 = R + pad, y1 = B - pad, y2 = T + pad;

    // lingkaran fit dihitung setelah dialog (toleransi dari pilihan user);
    // bila terlalu sedikit, toleransi dilonggarkan otomatis bertahap.
    var fitted = [];
    var tolUsed = 0;
    if (opts.fittedCircles && sampledPaths.length > 0) {
        var tols = [DIAG * 0.0007, DIAG * 0.0012, DIAG * 0.002];
        var ti = opts.accuracy; // 0 ketat, 1 normal, 2 longgar
        fitted = fitArcs(sampledPaths, tols[ti]);
        tolUsed = tols[ti];
        while (fitted.length < 2 && ti < 2) {
            ti++;
            fitted = fitArcs(sampledPaths, tols[ti]);
            tolUsed = tols[ti];
        }
    }

    // ------------------------------------------------------------------
    // 4) Layer + group hasil
    // ------------------------------------------------------------------
    var gridLayer;
    try { gridLayer = doc.layers.getByName("Logo Grid Lines"); }
    catch (e) { gridLayer = doc.layers.add(); gridLayer.name = "Logo Grid Lines"; }
    gridLayer.locked = false;
    gridLayer.visible = true;
    var prevActiveLayer = doc.activeLayer;
    doc.activeLayer = gridLayer;
    var group = gridLayer.groupItems.add();
    group.name = "Logo Grid - " + (selection[0].name ? selection[0].name : "Object");

    function rgb(r, g, b) { var c = new RGBColor(); c.red = r; c.green = g; c.blue = b; return c; }
    var COL_MAIN   = rgb(237, 28, 36);
    var COL_CENTER = rgb(0, 174, 239);
    var COL_ANCHOR = rgb(255, 127, 0);
    var COL_EXTREME= rgb(214, 0, 130);   // magenta - ekstremum kurva
    var COL_MID    = rgb(160, 160, 160);
    var COL_CIRCLE = rgb(0, 166, 81);
    var COL_TANGENT= rgb(120, 120, 120);
    var weight = opts.strokeWeight;

    function stylePath(p, color, dashed) {
        p.filled = false;
        p.stroked = true;
        p.strokeColor = color;
        p.strokeWidth = weight;
        p.strokeCap = StrokeCap.BUTTENDCAP;
        if (dashed) p.strokeDashes = [6, 4];
        if (opts.asGuides) { try { p.guides = true; } catch (e) {} }
        return p;
    }
    function addLine(ax, ay, bx, by, color, dashed) {
        var p = group.pathItems.add();
        p.setEntirePath([[ax, ay], [bx, by]]);
        return stylePath(p, color, dashed);
    }
    function addRect(left, top, right, bottom, color) {
        var p = group.pathItems.add();
        p.setEntirePath([[left, top], [right, top], [right, bottom], [left, bottom]]);
        p.closed = true;
        return stylePath(p, color, false);
    }
    function addCircle(cx, cy, radius, color, dashed) {
        if (radius <= 0) return;
        var p = group.pathItems.ellipse(cy + radius, cx - radius, radius * 2, radius * 2);
        return stylePath(p, color, dashed);
    }
    function addMarker(cx, cy, radius, color) {
        addCircle(cx, cy, radius, color, false);
        var cross = Math.max(radius * 0.45, weight * 2);
        addLine(cx - cross, cy, cx + cross, cy, color, false);
        addLine(cx, cy - cross, cx, cy + cross, color, false);
    }
    // gabung koordinat berdekatan jadi satu garis (rata-rata cluster)
    function clusterCoords(values, tol) {
        var sorted = values.slice(0).sort(function (a, b) { return a - b; });
        var out = [], i;
        for (i = 0; i < sorted.length; i++) {
            if (out.length > 0 && Math.abs(sorted[i] - out[out.length - 1].sum / out[out.length - 1].n) < tol) {
                out[out.length - 1].sum += sorted[i];
                out[out.length - 1].n++;
            } else out.push({ sum: sorted[i], n: 1 });
        }
        var res = [];
        for (i = 0; i < out.length; i++) res.push(out[i].sum / out[i].n);
        return res;
    }

    var clusterTol = Math.max(DIAG * 0.003, 0.4);
    // cluster dengan toleransi membesar otomatis bila garisnya terlalu banyak
    // (mis. path hasil Image Trace dengan ratusan anchor)
    function clusterLimited(values) {
        var tol = clusterTol;
        var res = clusterCoords(values, tol);
        while (res.length > 40 && tol < DIAG * 0.05) {
            tol *= 1.6;
            res = clusterCoords(values, tol);
        }
        return res;
    }
    var i, j;

    // --- lingkaran hasil fit ke lengkungan asli (digambar paling bawah)
    for (i = 0; i < fitted.length; i++) {
        var f = fitted[i];
        addCircle(f.cx, f.cy, f.r, COL_CIRCLE, false);
        if (opts.radiusLines) {
            addLine(f.cx, f.cy, f.startPt[0], f.startPt[1], COL_CIRCLE, true);
        }
        addMarker(f.cx, f.cy, Math.max(DIAG * 0.006, 2), COL_CIRCLE);
    }

    // --- lingkaran bounding box (cara v1, hanya bila diminta)
    if (opts.bboxCircles) {
        addCircle(CX, CY, Math.min(W, H) / 2, COL_CIRCLE, true);
        addCircle(CX, CY, DIAG / 2, COL_CIRCLE, true);
        if (Math.abs(W - H) > 0.5) {
            addCircle(CX, CY, W / 2, COL_CIRCLE, true);
            addCircle(CX, CY, H / 2, COL_CIRCLE, true);
        }
    }

    if (opts.boundingBox) addRect(L, T, R, B, COL_MAIN);
    if (opts.edgeLines) {
        addLine(x1, T, x2, T, COL_MAIN, false);
        addLine(x1, B, x2, B, COL_MAIN, false);
        addLine(L, y1, L, y2, COL_MAIN, false);
        addLine(R, y1, R, y2, COL_MAIN, false);
    }
    if (opts.centerLines) {
        addLine(x1, CY, x2, CY, COL_CENTER, true);
        addLine(CX, y1, CX, y2, COL_CENTER, true);
    }
    if (opts.thirds) {
        addLine(L + W / 3, y1, L + W / 3, y2, COL_CENTER, true);
        addLine(L + W * 2 / 3, y1, L + W * 2 / 3, y2, COL_CENTER, true);
        addLine(x1, B + H / 3, x2, B + H / 3, COL_CENTER, true);
        addLine(x1, B + H * 2 / 3, x2, B + H * 2 / 3, COL_CENTER, true);
    }
    if (opts.diagonals && DIAG > 0) {
        var ux = (W / DIAG) * pad * 0.7, uy = (H / DIAG) * pad * 0.7;
        addLine(L - ux, T + uy, R + ux, B - uy, COL_MID, true);
        addLine(L - ux, B - uy, R + ux, T + uy, COL_MID, true);
    }

    // --- garis anchor point (dicluster)
    if (opts.anchorLines && anchors.length > 0) {
        var axs = [], ays = [];
        for (i = 0; i < anchors.length; i++) { axs.push(anchors[i][0]); ays.push(anchors[i][1]); }
        var cxs = clusterLimited(axs);
        var cys = clusterLimited(ays);
        for (i = 0; i < cxs.length; i++) addLine(cxs[i], y1, cxs[i], y2, COL_ANCHOR, false);
        for (i = 0; i < cys.length; i++) addLine(x1, cys[i], x2, cys[i], COL_ANCHOR, false);
    }

    // --- garis ekstremum kurva (puncak lengkungan sejati)
    if (opts.extremeLines && extrema.length > 0) {
        var exs = [], eys = [];
        for (i = 0; i < extrema.length; i++) { exs.push(extrema[i][0]); eys.push(extrema[i][1]); }
        var ecxs = clusterLimited(exs);
        var ecys = clusterLimited(eys);
        for (i = 0; i < ecxs.length; i++) addLine(ecxs[i], y1, ecxs[i], y2, COL_EXTREME, true);
        for (i = 0; i < ecys.length; i++) addLine(x1, ecys[i], x2, ecys[i], COL_EXTREME, true);
        var eMarkerR = Math.max(Math.min(W, H) * 0.015, 2.5);
        for (i = 0; i < extrema.length; i++) addMarker(extrema[i][0], extrema[i][1], eMarkerR, COL_EXTREME);
    }

    // --- titik tengah segmen
    if (opts.midpointLines) {
        var mxs = [], mys = [];
        for (i = 0; i < paths.length; i++) {
            for (j = 0; j < paths[i].segments.length; j++) {
                var mid = bezierPoint(paths[i].segments[j], 0.5);
                mxs.push(mid[0]); mys.push(mid[1]);
            }
        }
        var mcx = clusterLimited(mxs);
        var mcy = clusterLimited(mys);
        for (i = 0; i < mcx.length; i++) addLine(mcx[i], y1, mcx[i], y2, COL_MID, true);
        for (i = 0; i < mcy.length; i++) addLine(x1, mcy[i], x2, mcy[i], COL_MID, true);
    }

    // --- garis singgung di anchor + garis handle
    if (opts.tangentLines || opts.handleLines) {
        for (i = 0; i < handles.length; i++) {
            var hd = handles[i];
            if (opts.handleLines) {
                if (dist(hd.a, hd.l) > 0.5) addLine(hd.a[0], hd.a[1], hd.l[0], hd.l[1], COL_TANGENT, false);
                if (dist(hd.a, hd.r) > 0.5) addLine(hd.a[0], hd.a[1], hd.r[0], hd.r[1], COL_TANGENT, false);
            }
            if (opts.tangentLines) {
                var tx = hd.r[0] - hd.l[0], ty = hd.r[1] - hd.l[1];
                var tl = Math.sqrt(tx * tx + ty * ty);
                if (tl > 0.5) {
                    var ext = pad * 0.6;
                    addLine(hd.a[0] - tx / tl * ext, hd.a[1] - ty / tl * ext,
                            hd.a[0] + tx / tl * ext, hd.a[1] + ty / tl * ext,
                            COL_TANGENT, true);
                }
            }
        }
    }

    // --- perpanjangan sisi lurus
    if (opts.straightExtend) {
        for (i = 0; i < paths.length; i++) {
            for (j = 0; j < paths[i].segments.length; j++) {
                var sg = paths[i].segments[j];
                var segLen = dist(sg.p0, sg.p1);
                if (segLen < DIAG * 0.03) continue;
                // lurus bila kedua handle menempel di anchor / segaris
                if (dist(sg.p0, sg.c1) > 0.5 || dist(sg.p1, sg.c2) > 0.5) continue;
                var dx = (sg.p1[0] - sg.p0[0]) / segLen;
                var dy = (sg.p1[1] - sg.p0[1]) / segLen;
                addLine(sg.p0[0] - dx * pad * 0.7, sg.p0[1] - dy * pad * 0.7,
                        sg.p1[0] + dx * pad * 0.7, sg.p1[1] + dy * pad * 0.7,
                        COL_TANGENT, true);
            }
        }
    }

    // --- penanda anchor / sudut gambar
    if (opts.anchorMarkers) {
        var markerR = Math.max(Math.min(W, H) * 0.02, 2.5);
        if (anchors.length > 0 && anchors.length <= 150) {
            var seen = {};
            for (i = 0; i < anchors.length; i++) {
                var key = Math.round(anchors[i][0] / clusterTol) + "_" + Math.round(anchors[i][1] / clusterTol);
                if (seen[key]) continue;
                seen[key] = true;
                addMarker(anchors[i][0], anchors[i][1], markerR, COL_ANCHOR);
            }
        } else if (anchors.length === 0) {
            addMarker(L, T, markerR, COL_ANCHOR);
            addMarker(R, T, markerR, COL_ANCHOR);
            addMarker(R, B, markerR, COL_ANCHOR);
            addMarker(L, B, markerR, COL_ANCHOR);
            addMarker(CX, CY, markerR, COL_CENTER);
        }
    }

    group.selected = true;
    try { doc.activeLayer = prevActiveLayer; } catch (e) {}

    var rmsText = "-";
    if (fitted.length > 0) {
        var rmsSum = 0, rmsMax = 0;
        for (i = 0; i < fitted.length; i++) {
            rmsSum += fitted[i].rms;
            if (fitted[i].rms > rmsMax) rmsMax = fitted[i].rms;
        }
        rmsText = "rata-rata " + (Math.round(rmsSum / fitted.length * 100) / 100) +
                  " pt, maks " + (Math.round(rmsMax * 100) / 100) + " pt";
    }

    alert(
        "Logo Grid Lines v2 selesai.\n\n" +
        "Object: " + (Math.round(W * 10) / 10) + " x " + (Math.round(H * 10) / 10) + " pt\n" +
        "Anchor point: " + anchors.length +
        "   |   Titik ekstremum kurva: " + extrema.length + "\n" +
        "Lingkaran fit ke lengkungan: " + fitted.length +
        (fitted.length > 0 ? "  (galat fit " + rmsText + ")" : "") + "\n" +
        (tracedCount > 0 ? "Gambar di-Image Trace otomatis pada salinan (asli utuh).\n" : "") +
        (outlinedCount > 0 ? "Teks di-outline pada salinan (asli utuh).\n" : "") +
        "Hasil di layer: Logo Grid Lines\n\n" +
        "Hijau = lingkaran yang mengikuti lengkungan asli + pusatnya.\n" +
        "Magenta = puncak lengkungan sejati. Oranye = anchor point."
    );

    // ------------------------------------------------------------------
    // Dialog
    // ------------------------------------------------------------------
    function showDialog() {
        var dlg = new Window("dialog", "Logo Grid Lines v2 - akurat untuk bentuk bulat");
        dlg.orientation = "column";
        dlg.alignChildren = ["fill", "top"];
        dlg.spacing = 10;
        dlg.margins = 16;

        var infoText = "Object: " + (Math.round(W * 10) / 10) + " x " + (Math.round(H * 10) / 10) +
            " pt   |   Anchor: " + anchors.length +
            "   |   Ekstremum kurva: " + extrema.length;
        if (tracedCount > 0) infoText += "   |   gambar ter-trace otomatis";
        if (outlinedCount > 0) infoText += "   |   teks ter-outline otomatis";
        if (anchors.length === 0) infoText += "   (tanpa path - hanya bounding box)";
        dlg.add("statictext", undefined, infoText);

        var panel = dlg.add("panel", undefined, "Garis yang dibuat");
        panel.orientation = "row";
        panel.alignChildren = ["left", "top"];
        panel.spacing = 24;
        panel.margins = [12, 14, 12, 10];
        var colA = panel.add("group"); colA.orientation = "column"; colA.alignChildren = ["left", "top"]; colA.spacing = 4;
        var colB = panel.add("group"); colB.orientation = "column"; colB.alignChildren = ["left", "top"]; colB.spacing = 4;

        function cb(parent, label, def) {
            var c = parent.add("checkbox", undefined, label);
            c.value = def;
            return c;
        }
        var cFit     = cb(colA, "Lingkaran fit ke lengkungan asli (hijau)", true);
        var cRadius  = cb(colA, "Garis radius + titik pusat lingkaran", true);
        var cExtreme = cb(colA, "Garis ekstremum kurva / puncak lengkungan (magenta)", true);
        var cAnchor  = cb(colA, "Garis melewati anchor point (oranye)", true);
        var cMark    = cb(colA, "Penanda di anchor point", true);
        var cBox     = cb(colA, "Bounding box + garis tepi diperpanjang", true);
        var cCenter  = cb(colA, "Garis tengah horizontal & vertikal", true);

        var cMid     = cb(colB, "Garis titik tengah segmen", false);
        var cTangent = cb(colB, "Garis singgung di anchor point", false);
        var cHandle  = cb(colB, "Garis handle Bezier", false);
        var cStraight= cb(colB, "Perpanjangan sisi lurus", false);
        var cThirds  = cb(colB, "Rule of thirds", false);
        var cDiag    = cb(colB, "Garis diagonal sudut ke sudut", false);
        var cBBoxCirc= cb(colB, "Lingkaran bounding box (cara v1, tidak mengikuti lengkungan)", false);

        if (anchors.length === 0) {
            cFit.enabled = false; cRadius.enabled = false; cExtreme.enabled = false;
            cAnchor.enabled = false; cMid.enabled = false; cTangent.enabled = false;
            cHandle.enabled = false; cStraight.enabled = false;
        }

        var row1 = dlg.add("group"); row1.orientation = "row"; row1.spacing = 12;
        row1.add("statictext", undefined, "Ketelitian lingkaran:");
        var accDrop = row1.add("dropdownlist", undefined,
            ["Ketat (logo bulat)", "Normal", "Longgar"]);
        accDrop.selection = 0;
        row1.add("statictext", undefined, "Perpanjangan garis:");
        var extendEdit = row1.add("edittext", undefined, "60");
        extendEdit.characters = 4;
        row1.add("statictext", undefined, "%");
        row1.add("statictext", undefined, "Ketebalan (pt):");
        var weightDrop = row1.add("dropdownlist", undefined, ["0.25", "0.5", "0.75", "1"]);
        weightDrop.selection = 1;

        var cGuides = dlg.add("checkbox", undefined, "Jadikan Guides asli Illustrator (bukan garis cetak)");
        cGuides.value = false;

        var btns = dlg.add("group");
        btns.alignment = "right"; btns.orientation = "row";
        var cancelBtn = btns.add("button", undefined, "Cancel", { name: "cancel" });
        var okBtn = btns.add("button", undefined, "Buat Grid", { name: "ok" });
        dlg.defaultElement = okBtn;

        var result = null;
        okBtn.onClick = function () {
            var ext = parseFloat(extendEdit.text);
            if (isNaN(ext) || ext < 0) ext = 60;
            if (ext > 500) ext = 500;
            result = {
                fittedCircles: cFit.value,
                radiusLines: cRadius.value,
                extremeLines: cExtreme.value,
                anchorLines: cAnchor.value,
                anchorMarkers: cMark.value,
                boundingBox: cBox.value,
                edgeLines: cBox.value,
                centerLines: cCenter.value,
                midpointLines: cMid.value,
                tangentLines: cTangent.value,
                handleLines: cHandle.value,
                straightExtend: cStraight.value,
                thirds: cThirds.value,
                diagonals: cDiag.value,
                bboxCircles: cBBoxCirc.value,
                accuracy: accDrop.selection.index,
                extendPercent: ext,
                strokeWeight: parseFloat(weightDrop.selection.text),
                asGuides: cGuides.value
            };
            dlg.close();
        };
        cancelBtn.onClick = function () { result = null; dlg.close(); };
        dlg.show();
        return result;
    }

})();
