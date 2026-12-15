#target illustrator
/*
================================================================================
  Logo Grid Lines.jsx
  Adobe Illustrator Script - Construction Grid / Guide Lines for Logo,
  Object, Text, or Placed Image (Raster)

  Cara kerja seperti di video contoh:
  Pilih object / logo / gambar  ->  File > Scripts > Logo Grid Lines
  -> Grid konstruksi langsung digambar otomatis di layer baru.

  Fitur:
  - Bounding box + garis tepi (atas/bawah/kiri/kanan) diperpanjang
  - Garis tengah horizontal & vertikal
  - Garis diagonal sudut ke sudut
  - Garis horizontal & vertikal melewati SETIAP anchor point (vektor)
    -> untuk gambar raster / teks, yang dipakai adalah sudut + tengahnya
  - Garis melewati titik tengah setiap segmen path
  - Lingkaran konstruksi: inscribed, circumscribed, diameter lebar & tinggi
  - Lingkaran penanda kecil di setiap anchor point
  - Rule of thirds (opsional)
  - Hasil bisa berupa garis biasa (bisa dicetak / untuk brand guideline)
    atau diubah jadi Guides asli Illustrator
  - Semua hasil masuk ke 1 layer baru "Logo Grid Lines" dan 1 group,
    jadi mudah di-hide, di-lock, dihapus, atau diganti warnanya sekaligus.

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
        alert("Belum ada object yang dipilih.\n\nPilih dulu logo / object / teks / gambar (placed image) di artboard, lalu jalankan script ini lagi.");
        return;
    }

    // ------------------------------------------------------------------
    // 1) Kumpulkan bounds total + anchor points dari selection
    // ------------------------------------------------------------------
    var bounds = null; // [left, top, right, bottom]
    var anchors = [];  // [[x, y], ...]
    var midpoints = []; // [[x, y], ...]

    function mergeBounds(b) {
        if (!b || b.length !== 4) return;
        if (bounds === null) {
            bounds = [b[0], b[1], b[2], b[3]];
        } else {
            if (b[0] < bounds[0]) bounds[0] = b[0];
            if (b[1] > bounds[1]) bounds[1] = b[1];
            if (b[2] > bounds[2]) bounds[2] = b[2];
            if (b[3] < bounds[3]) bounds[3] = b[3];
        }
    }

    function collect(item) {
        var i, j;
        try {
            if (item.typename === "GroupItem") {
                // Group: jangan pakai clip bounds mentah, telusuri isinya
                for (i = 0; i < item.pageItems.length; i++) collect(item.pageItems[i]);
                if (item.clipped) {
                    // tetap catat bounds group untuk jaga-jaga
                }
                return;
            }

            if (item.typename === "CompoundPathItem") {
                mergeBounds(item.geometricBounds);
                for (i = 0; i < item.pathItems.length; i++) collectPath(item.pathItems[i]);
                return;
            }

            if (item.typename === "PathItem") {
                mergeBounds(item.geometricBounds);
                collectPath(item);
                return;
            }

            // PlacedItem, RasterItem, TextFrame, MeshItem, PluginItem, dll.
            // Tidak punya anchor vektor -> pakai geometricBounds saja.
            if (item.geometricBounds) mergeBounds(item.geometricBounds);

        } catch (e) {
            // item aneh / terkunci -> lewati, jangan gagalkan seluruh script
        }
    }

    function collectPath(pathItem) {
        var pts = pathItem.pathPoints;
        var n = pts.length;
        for (var i = 0; i < n; i++) {
            var a = pts[i].anchor;
            anchors.push([a[0], a[1]]);
        }
        // titik tengah segmen (termasuk segmen penutup bila path tertutup)
        var limit = pathItem.closed ? n : n - 1;
        for (var j = 0; j < limit; j++) {
            var p1 = pts[j].anchor;
            var p2 = pts[(j + 1) % n].anchor;
            midpoints.push([(p1[0] + p2[0]) / 2, (p1[1] + p2[1]) / 2]);
        }
    }

    for (var s = 0; s < doc.selection.length; s++) {
        collect(doc.selection[s]);
    }

    if (bounds === null) {
        alert("Object terpilih tidak punya bounds yang bisa dibaca.\nCoba object lain (path, group, teks, atau placed image).");
        return;
    }

    var L = bounds[0], T = bounds[1], R = bounds[2], B = bounds[3];
    var W = R - L;
    var H = T - B;
    var CX = (L + R) / 2;
    var CY = (T + B) / 2;

    if (W === 0 && H === 0) {
        alert("Ukuran object 0 x 0, grid tidak bisa dibuat.");
        return;
    }

    // ------------------------------------------------------------------
    // 2) Dialog opsi
    // ------------------------------------------------------------------
    var opts = showDialog(W, H, anchors.length);
    if (opts === null) return; // user Cancel

    var pad = Math.max(W, H) * (opts.extendPercent / 100);
    if (pad < 10) pad = 10;

    var x1 = L - pad, x2 = R + pad;
    var y1 = B - pad, y2 = T + pad; // y1 bawah, y2 atas (koordinat Illustrator)

    // ------------------------------------------------------------------
    // 3) Siapkan layer + group hasil
    // ------------------------------------------------------------------
    var gridLayer;
    try {
        gridLayer = doc.layers.getByName("Logo Grid Lines");
        // layer lama dipakai ulang, tapi hasil baru tetap di group baru
    } catch (e) {
        gridLayer = doc.layers.add();
        gridLayer.name = "Logo Grid Lines";
    }
    gridLayer.locked = false;
    gridLayer.visible = true;

    var prevActiveLayer = doc.activeLayer;
    doc.activeLayer = gridLayer;

    var group = gridLayer.groupItems.add();
    group.name = "Logo Grid - " + (doc.selection[0].name ? doc.selection[0].name : "Object");

    // ------------------------------------------------------------------
    // 4) Helper gambar
    // ------------------------------------------------------------------
    function rgb(r, g, b) {
        var c = new RGBColor();
        c.red = r; c.green = g; c.blue = b;
        return c;
    }

    var COL_MAIN   = rgb(237, 28, 36);   // merah  - tepi / bounding box
    var COL_CENTER = rgb(0, 174, 239);   // biru muda - tengah / thirds
    var COL_ANCHOR = rgb(255, 127, 0);   // oranye - garis anchor point
    var COL_MID    = rgb(160, 160, 160); // abu - titik tengah segmen
    var COL_DIAG   = rgb(160, 160, 160); // abu - diagonal
    var COL_CIRCLE = rgb(0, 166, 81);    // hijau - lingkaran konstruksi

    var weight = opts.strokeWeight;

    function stylePath(p, color, dashed) {
        p.filled = false;
        p.stroked = true;
        p.strokeColor = color;
        p.strokeWidth = weight;
        p.strokeCap = StrokeCap.BUTTENDCAP;
        if (dashed) {
            // garis putus-putus untuk pembeda (tengah / diagonal / thirds)
            p.strokeDashes = [6, 4];
        }
        if (opts.asGuides) {
            try { p.guides = true; } catch (e) {}
        }
        return p;
    }

    function addLine(ax, ay, bx, by, color, dashed) {
        var p = group.pathItems.add();
        p.setEntirePath([[ax, ay], [bx, by]]);
        return stylePath(p, color, dashed);
    }

    function addRect(left, top, right, bottom, color) {
        var p = group.pathItems.add();
        p.setEntirePath([
            [left, top], [right, top], [right, bottom], [left, bottom]
        ]);
        p.closed = true;
        return stylePath(p, color, false);
    }

    function addCircle(cx, cy, radius, color, dashed) {
        if (radius <= 0) return;
        var d = radius * 2;
        // ellipse(top, left, width, height) - top/left dari bounding box lingkaran
        var p = group.pathItems.ellipse(cy + radius, cx - radius, d, d);
        return stylePath(p, color, dashed);
    }

    function addMarker(cx, cy, radius, color) {
        addCircle(cx, cy, radius, color, false);
        // titik kecil di pusat
        var cross = Math.max(radius * 0.45, weight * 2);
        addLine(cx - cross, cy, cx + cross, cy, color, false);
        addLine(cx, cy - cross, cx, cy + cross, color, false);
    }

    // unikkan koordinat (dibulatkan 0.1 pt) supaya tidak dobel garis
    function uniqueCoords(values) {
        var seen = {}, out = [], i, key;
        for (i = 0; i < values.length; i++) {
            key = Math.round(values[i] * 10) / 10;
            if (!seen[key]) { seen[key] = true; out.push(values[i]); }
        }
        out.sort(function (a, b) { return a - b; });
        return out;
    }

    // ------------------------------------------------------------------
    // 5) Gambar grid
    // ------------------------------------------------------------------
    app.redraw(); // pastikan tidak ada redraw di tengah proses dialog

    // Bounding box persis object
    if (opts.boundingBox) {
        addRect(L, T, R, B, COL_MAIN);
    }

    // Garis tepi diperpanjang
    if (opts.edgeLines) {
        addLine(x1, T, x2, T, COL_MAIN, false); // atas
        addLine(x1, B, x2, B, COL_MAIN, false); // bawah
        addLine(L, y1, L, y2, COL_MAIN, false); // kiri
        addLine(R, y1, R, y2, COL_MAIN, false); // kanan
    }

    // Garis tengah
    if (opts.centerLines) {
        addLine(x1, CY, x2, CY, COL_CENTER, true);
        addLine(CX, y1, CX, y2, COL_CENTER, true);
    }

    // Rule of thirds
    if (opts.thirds) {
        var tx1 = L + W / 3, tx2 = L + (W * 2) / 3;
        var ty1 = B + H / 3, ty2 = B + (H * 2) / 3;
        addLine(tx1, y1, tx1, y2, COL_CENTER, true);
        addLine(tx2, y1, tx2, y2, COL_CENTER, true);
        addLine(x1, ty1, x2, ty1, COL_CENTER, true);
        addLine(x1, ty2, x2, ty2, COL_CENTER, true);
    }

    // Diagonal sudut ke sudut (diperpanjang sedikit mengikuti pad)
    if (opts.diagonals) {
        // arah vektor diagonal dinormalisasi lalu diperpanjang sejauh pad
        var len = Math.sqrt(W * W + H * H);
        if (len > 0) {
            var ux = (W / len) * pad * 0.7;
            var uy = (H / len) * pad * 0.7;
            addLine(L - ux, T + uy, R + ux, B - uy, COL_DIAG, true); // \  (atas-kiri ke bawah-kanan)
            addLine(L - ux, B - uy, R + ux, T + uy, COL_DIAG, true); // /  (bawah-kiri ke atas-kanan)
        }
    }

    // Garis melewati setiap anchor point
    if (opts.anchorLines && anchors.length > 0) {
        var xs = [], ys = [], i2;
        for (i2 = 0; i2 < anchors.length; i2++) {
            xs.push(anchors[i2][0]);
            ys.push(anchors[i2][1]);
        }
        var uxs = uniqueCoords(xs);
        var uys = uniqueCoords(ys);
        for (i2 = 0; i2 < uxs.length; i2++) addLine(uxs[i2], y1, uxs[i2], y2, COL_ANCHOR, false);
        for (i2 = 0; i2 < uys.length; i2++) addLine(x1, uys[i2], x2, uys[i2], COL_ANCHOR, false);
    }

    // Garis melewati titik tengah segmen
    if (opts.midpointLines && midpoints.length > 0) {
        var mxs = [], mys = [], i3;
        for (i3 = 0; i3 < midpoints.length; i3++) {
            mxs.push(midpoints[i3][0]);
            mys.push(midpoints[i3][1]);
        }
        var umx = uniqueCoords(mxs);
        var umy = uniqueCoords(mys);
        for (i3 = 0; i3 < umx.length; i3++) addLine(umx[i3], y1, umx[i3], y2, COL_MID, true);
        for (i3 = 0; i3 < umy.length; i3++) addLine(x1, umy[i3], x2, umy[i3], COL_MID, true);
    }

    // Lingkaran konstruksi
    if (opts.circles) {
        var rIn = Math.min(W, H) / 2;
        var rOut = Math.sqrt(W * W + H * H) / 2;
        addCircle(CX, CY, rIn, COL_CIRCLE, false);      // inscribed (menyentuh sisi terdekat)
        addCircle(CX, CY, rOut, COL_CIRCLE, true);      // circumscribed (melewati 4 sudut)
        if (Math.abs(W - H) > 0.5) {
            addCircle(CX, CY, W / 2, COL_CIRCLE, true); // diameter = lebar
            addCircle(CX, CY, H / 2, COL_CIRCLE, true); // diameter = tinggi
        }
    }

    // Penanda anchor point
    if (opts.anchorMarkers && anchors.length > 0) {
        var markerR = Math.max(Math.min(W, H) * 0.02, 2.5);
        var seenPt = {}, i4, key4;
        for (i4 = 0; i4 < anchors.length; i4++) {
            key4 = Math.round(anchors[i4][0]) + "_" + Math.round(anchors[i4][1]);
            if (seenPt[key4]) continue;
            seenPt[key4] = true;
            addMarker(anchors[i4][0], anchors[i4][1], markerR, COL_ANCHOR);
        }
    }

    // Sudut gambar raster / teks (tidak punya anchor) -> beri penanda sudut
    if (opts.anchorMarkers && anchors.length === 0) {
        var cr = Math.max(Math.min(W, H) * 0.02, 2.5);
        addMarker(L, T, cr, COL_ANCHOR);
        addMarker(R, T, cr, COL_ANCHOR);
        addMarker(R, B, cr, COL_ANCHOR);
        addMarker(L, B, cr, COL_ANCHOR);
        addMarker(CX, CY, cr, COL_CENTER);
    }

    group.selected = true;
    try { doc.activeLayer = prevActiveLayer; } catch (e2) {}

    alert(
        "Logo Grid Lines selesai.\n\n" +
        "Object : " + Math.round(W * 100) / 100 + " x " + Math.round(H * 100) / 100 + " pt\n" +
        "Anchor point terbaca: " + anchors.length + "\n" +
        "Hasil ada di layer: Logo Grid Lines\n\n" +
        "Tips: hide / lock layer itu untuk menyembunyikan grid,\n" +
        "atau pilih group-nya lalu ganti warna stroke sekaligus."
    );

    // ------------------------------------------------------------------
    // Dialog
    // ------------------------------------------------------------------
    function showDialog(w, h, anchorCount) {
        var dlg = new Window("dialog", "Logo Grid Lines");
        dlg.orientation = "column";
        dlg.alignChildren = ["fill", "top"];
        dlg.spacing = 10;
        dlg.margins = 16;

        var info = dlg.add("statictext", undefined,
            "Object: " + (Math.round(w * 10) / 10) + " x " + (Math.round(h * 10) / 10) +
            " pt   |   Anchor point: " + anchorCount +
            (anchorCount === 0 ? "  (gambar/teks - pakai sudut & tengah)" : ""));
        info.graphics.font = ScriptUI.newFont("dialog", "regular", 11);

        var panel = dlg.add("panel", undefined, "Garis yang dibuat");
        panel.orientation = "column";
        panel.alignChildren = ["left", "top"];
        panel.spacing = 4;
        panel.margins = [12, 14, 12, 10];

        function cb(parent, label, def) {
            var c = parent.add("checkbox", undefined, label);
            c.value = def;
            return c;
        }

        var cBox    = cb(panel, "Bounding box object", true);
        var cEdge   = cb(panel, "Garis tepi diperpanjang (atas / bawah / kiri / kanan)", true);
        var cCenter = cb(panel, "Garis tengah horizontal & vertikal", true);
        var cDiag   = cb(panel, "Garis diagonal sudut ke sudut", true);
        var cAnchor = cb(panel, "Garis melewati setiap anchor point", true);
        var cMid    = cb(panel, "Garis melewati titik tengah segmen", false);
        var cCirc   = cb(panel, "Lingkaran konstruksi (inscribed & circumscribed)", true);
        var cMark   = cb(panel, "Penanda lingkaran kecil di anchor point / sudut gambar", true);
        var cThirds = cb(panel, "Rule of thirds", false);

        if (anchorCount === 0) {
            cAnchor.enabled = false;
            cMid.enabled = false;
        }

        var row1 = dlg.add("group");
        row1.orientation = "row";
        row1.spacing = 16;
        row1.add("statictext", undefined, "Panjang perpanjangan garis:");
        var extendEdit = row1.add("edittext", undefined, "60");
        extendEdit.characters = 4;
        row1.add("statictext", undefined, "% dari ukuran object");

        var row2 = dlg.add("group");
        row2.orientation = "row";
        row2.spacing = 16;
        row2.add("statictext", undefined, "Ketebalan garis (pt):");
        var weightDrop = row2.add("dropdownlist", undefined, ["0.25", "0.5", "0.75", "1"]);
        weightDrop.selection = 1;

        var cGuides = dlg.add("checkbox", undefined, "Jadikan Guides asli Illustrator (bukan garis cetak)");
        cGuides.value = false;

        var btns = dlg.add("group");
        btns.alignment = "right";
        btns.orientation = "row";
        var cancelBtn = btns.add("button", undefined, "Cancel", { name: "cancel" });
        var okBtn = btns.add("button", undefined, "Buat Grid", { name: "ok" });
        dlg.defaultElement = okBtn;

        var result = null;
        okBtn.onClick = function () {
            var ext = parseFloat(extendEdit.text);
            if (isNaN(ext) || ext < 0) ext = 60;
            if (ext > 500) ext = 500;
            result = {
                boundingBox: cBox.value,
                edgeLines: cEdge.value,
                centerLines: cCenter.value,
                diagonals: cDiag.value,
                anchorLines: cAnchor.value,
                midpointLines: cMid.value,
                circles: cCirc.value,
                anchorMarkers: cMark.value,
                thirds: cThirds.value,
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
