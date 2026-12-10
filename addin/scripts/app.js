/* global ChemDrawAPI, ColorMath, CdxmlColor */
(function () {
    'use strict';

    var STORAGE_KEY = 'chemdraw_color_picker_saved_swatches_v1';
    var PRESERVE_SCROLL_KEY = 'chemdraw_color_picker_preserve_scroll_v1';

    var DEFAULT_SAVED_SWATCHES = [
        '#004488',
        '#6699CC',
        '#994455',
        '#EE99AA',
        '#997700',
        '#EECC66',
        '#111827'
    ];

    var PRESET_PALETTES = [
        {
            name: 'Paul Tol Medium-Contrast',
            colors: ['#EECC66', '#997700', '#EE99AA', '#994455', '#6699CC', '#004488', '#111827']
        },
        {
            name: 'Okabe-Ito (Colorblind-Safe)',
            colors: ['#E69F00', '#56B4E9', '#009E73', '#F0E442', '#0072B2', '#D55E00', '#CC79A7', '#000000']
        },
        {
            name: 'Publication Accents',
            colors: ['#1D4ED8', '#0F766E', '#B91C1C', '#B45309', '#6D28D9', '#BE185D', '#374151']
        }
    ];

    var state = {
        hsv: { h: 210, s: 100, v: 53.33 },
        rgb: { r: 0, g: 68, b: 136 },
        prevRgb: { r: 0, g: 68, b: 136 },
        activeSpace: 'rgb',
        savedSwatches: [],
        docColors: [],
        selectionCount: 0,
        draggingSV: false,
        mutationInFlight: false,
        eyedropperInFlight: false,
        preserveScroll: false
    };

    var els = {};

    function hasChemDraw() {
        return typeof window.ChemDrawAPI !== 'undefined' &&
            window.ChemDrawAPI &&
            window.ChemDrawAPI.activeDocument;
    }

    function setStatus(msg, level) {
        if (!els.statusBar) return;
        els.statusBar.textContent = msg;
        els.statusBar.className = 'status-bar' + (level ? ' ' + level : '');
    }

    function loadSavedSwatches() {
        try {
            var raw = window.localStorage.getItem(STORAGE_KEY);
            if (!raw) {
                return DEFAULT_SAVED_SWATCHES.slice();
            }
            var parsed = JSON.parse(raw);
            if (Array.isArray(parsed)) {
                return parsed.filter(function (hex) {
                    return ColorMath.parseHex(hex) !== null;
                });
            }
        } catch (err) {
            // localStorage may be restricted in some environments
        }
        return DEFAULT_SAVED_SWATCHES.slice();
    }

    function persistSavedSwatches() {
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state.savedSwatches));
        } catch (err) {
            // Ignore storage quota / security errors gracefully
        }
    }

    // ---- Drawing the 2D Saturation/Value Canvas ----

    function drawSVCanvas() {
        var canvas = els.svCanvas;
        var ctx = canvas.getContext('2d');
        var w = canvas.width;
        var h = canvas.height;

        var hueRgb = ColorMath.hsvToRgb(state.hsv.h, 100, 100);
        ctx.fillStyle = ColorMath.rgbToHex(hueRgb.r, hueRgb.g, hueRgb.b);
        ctx.fillRect(0, 0, w, h);

        var whiteGrad = ctx.createLinearGradient(0, 0, w, 0);
        whiteGrad.addColorStop(0, 'rgba(255, 255, 255, 1)');
        whiteGrad.addColorStop(1, 'rgba(255, 255, 255, 0)');
        ctx.fillStyle = whiteGrad;
        ctx.fillRect(0, 0, w, h);

        var blackGrad = ctx.createLinearGradient(0, 0, 0, h);
        blackGrad.addColorStop(0, 'rgba(0, 0, 0, 0)');
        blackGrad.addColorStop(1, 'rgba(0, 0, 0, 1)');
        ctx.fillStyle = blackGrad;
        ctx.fillRect(0, 0, w, h);
    }

    function updateCrosshair() {
        var leftPct = ColorMath.clamp(state.hsv.s, 0, 100);
        var topPct = 100 - ColorMath.clamp(state.hsv.v, 0, 100);
        els.svCrosshair.style.left = leftPct + '%';
        els.svCrosshair.style.top = topPct + '%';
    }

    // ---- Synchronize All UI Controls from State ----

    function setInputValueIfNotFocused(inputEl, val) {
        if (document.activeElement !== inputEl) {
            inputEl.value = val;
        }
    }

    function syncUI(skipHexInput) {
        var r = state.rgb.r;
        var g = state.rgb.g;
        var b = state.rgb.b;
        var hex = ColorMath.rgbToHex(r, g, b);
        var prevHex = ColorMath.rgbToHex(state.prevRgb.r, state.prevRgb.g, state.prevRgb.b);

        els.currentSwatch.style.backgroundColor = hex;
        els.prevSwatch.style.backgroundColor = prevHex;
        els.nativeColorInput.value = hex.toLowerCase();

        drawSVCanvas();
        updateCrosshair();
        els.hueSlider.value = Math.round(state.hsv.h);

        if (!skipHexInput && document.activeElement !== els.hexInput) {
            els.hexInput.value = hex;
            els.hexInput.classList.remove('invalid');
        }

        // RGB
        els.rgbR.value = r;
        setInputValueIfNotFocused(els.rgbRNum, r);
        els.rgbG.value = g;
        setInputValueIfNotFocused(els.rgbGNum, g);
        els.rgbB.value = b;
        setInputValueIfNotFocused(els.rgbBNum, b);

        // HSL (preserve hue when achromatic so hue slider/input doesn't snap to 0)
        var hsl = ColorMath.rgbToHsl(r, g, b);
        var displayHslH = (hsl.s === 0 || hsl.l === 0 || hsl.l === 100)
            ? Math.round(state.hsv.h)
            : hsl.h;
        els.hslH.value = displayHslH;
        setInputValueIfNotFocused(els.hslHNum, displayHslH);
        els.hslS.value = hsl.s;
        setInputValueIfNotFocused(els.hslSNum, hsl.s);
        els.hslL.value = hsl.l;
        setInputValueIfNotFocused(els.hslLNum, hsl.l);

        // CMYK
        var cmyk = ColorMath.rgbToCmyk(r, g, b);
        els.cmykC.value = cmyk.c;
        setInputValueIfNotFocused(els.cmykCNum, cmyk.c);
        els.cmykM.value = cmyk.m;
        setInputValueIfNotFocused(els.cmykMNum, cmyk.m);
        els.cmykY.value = cmyk.y;
        setInputValueIfNotFocused(els.cmykYNum, cmyk.y);
        els.cmykK.value = cmyk.k;
        setInputValueIfNotFocused(els.cmykKNum, cmyk.k);

        // Update saved star state
        var isSaved = state.savedSwatches.indexOf(hex) !== -1;
        els.saveSwatchBtn.innerHTML = isSaved ? '&#9733;' : '&#9734;';
        els.saveSwatchBtn.title = isSaved
            ? 'Already in My Saved Swatches'
            : 'Save to My Swatches (persists across ChemDraw sessions)';

        highlightActiveSwatches(hex);
    }

    function setColorFromRgb(r, g, b, options) {
        options = options || {};
        if (options.recordPrev) {
            state.prevRgb = { r: state.rgb.r, g: state.rgb.g, b: state.rgb.b };
        }
        state.rgb = {
            r: ColorMath.clampByte(r),
            g: ColorMath.clampByte(g),
            b: ColorMath.clampByte(b)
        };
        var hsv = ColorMath.rgbToHsv(state.rgb.r, state.rgb.g, state.rgb.b);
        // Preserve hue if achromatic (s===0 or v===0)
        if (hsv.s === 0 || hsv.v === 0) {
            hsv.h = state.hsv.h;
        }
        state.hsv = hsv;
        syncUI(Boolean(options.skipHexInput));
    }

    function setColorFromHsv(h, s, v) {
        var hNum = Number(h);
        var safeH = Number.isFinite(hNum) ? (((hNum % 360) + 360) % 360) : state.hsv.h;
        state.hsv = {
            h: safeH,
            s: ColorMath.clamp(Number(s), 0, 100),
            v: ColorMath.clamp(Number(v), 0, 100)
        };
        state.rgb = ColorMath.hsvToRgb(state.hsv.h, state.hsv.s, state.hsv.v);
        syncUI(false);
    }

    function highlightActiveSwatches(activeHex) {
        var all = document.querySelectorAll('.swatch[data-hex]');
        for (var i = 0; i < all.length; i++) {
            all[i].classList.toggle('selected', all[i].dataset.hex === activeHex);
        }
    }

    // ---- Swatch Rendering ----

    function createSwatchEl(hex, opts) {
        opts = opts || {};
        var el = document.createElement('div');
        el.className = 'swatch';
        el.style.backgroundColor = hex;
        el.dataset.hex = hex;
        el.title = opts.title || hex;

        el.addEventListener('click', function () {
            var parsed = ColorMath.parseHex(hex);
            if (parsed) {
                setColorFromRgb(parsed.r, parsed.g, parsed.b, { recordPrev: true });
                setStatus('Selected ' + hex + '.', '');
            }
        });

        if (opts.removable) {
            var rm = document.createElement('button');
            rm.type = 'button';
            rm.className = 'remove-x';
            rm.textContent = '\u00d7';
            rm.title = 'Remove swatch';
            rm.addEventListener('click', function (ev) {
                ev.stopPropagation();
                removeSavedSwatch(hex);
            });
            el.appendChild(rm);
        }

        return el;
    }

    function renderSavedSwatches() {
        els.savedSwatches.innerHTML = '';
        if (state.savedSwatches.length === 0) {
            var empty = document.createElement('span');
            empty.className = 'empty-hint';
            empty.textContent = 'Click the star button to save favorite colors.';
            els.savedSwatches.appendChild(empty);
            return;
        }
        var currentHex = ColorMath.rgbToHex(state.rgb.r, state.rgb.g, state.rgb.b);
        state.savedSwatches.forEach(function (hex) {
            var sw = createSwatchEl(hex, { removable: true, title: hex + ' (click to pick)' });
            if (hex === currentHex) sw.classList.add('selected');
            els.savedSwatches.appendChild(sw);
        });
    }

    function renderDocSwatches() {
        els.docSwatches.innerHTML = '';
        if (!hasChemDraw()) {
            var msg = document.createElement('span');
            msg.className = 'empty-hint';
            msg.textContent = 'Open inside ChemDraw to sync document colors.';
            els.docSwatches.appendChild(msg);
            return;
        }
        var customColors = state.docColors.filter(function (c) {
            return !c.isStandard;
        });
        if (customColors.length === 0) {
            var empty = document.createElement('span');
            empty.className = 'empty-hint';
            empty.textContent = 'No custom colors in this document yet.';
            els.docSwatches.appendChild(empty);
            return;
        }
        var currentHex = ColorMath.rgbToHex(state.rgb.r, state.rgb.g, state.rgb.b);
        customColors.forEach(function (c) {
            var sw = createSwatchEl(c.hex, {
                title: c.hex + ' (ChemDraw Color #' + c.index + ')'
            });
            if (c.hex === currentHex) sw.classList.add('selected');
            els.docSwatches.appendChild(sw);
        });
    }

    function renderPresets() {
        els.presetsContainer.innerHTML = '';
        PRESET_PALETTES.forEach(function (palette) {
            var group = document.createElement('div');
            group.className = 'preset-group';

            var head = document.createElement('div');
            head.className = 'preset-row-head';

            var nameEl = document.createElement('span');
            nameEl.className = 'preset-name';
            nameEl.textContent = palette.name;

            var addBtn = document.createElement('button');
            addBtn.type = 'button';
            addBtn.className = 'link-btn';
            addBtn.textContent = '+ Add Palette';
            addBtn.title = 'Add all ' + palette.colors.length + ' colors to ChemDraw Custom Colors';
            addBtn.addEventListener('click', function () {
                addHexListToDocument(palette.colors, palette.name);
            });

            head.appendChild(nameEl);
            head.appendChild(addBtn);

            var grid = document.createElement('div');
            grid.className = 'swatch-grid';
            palette.colors.forEach(function (hex) {
                grid.appendChild(createSwatchEl(hex, { title: palette.name + ': ' + hex }));
            });

            group.appendChild(head);
            group.appendChild(grid);
            els.presetsContainer.appendChild(group);
        });
    }

    function saveCurrentSwatch() {
        var hex = ColorMath.rgbToHex(state.rgb.r, state.rgb.g, state.rgb.b);
        if (state.savedSwatches.indexOf(hex) !== -1) {
            setStatus(hex + ' is already in My Saved Swatches.', '');
            return;
        }
        state.savedSwatches.push(hex);
        persistSavedSwatches();
        renderSavedSwatches();
        syncUI(false);
        setStatus('Saved ' + hex + ' to My Swatches.', 'success');
    }

    function removeSavedSwatch(hex) {
        state.savedSwatches = state.savedSwatches.filter(function (c) {
            return c !== hex;
        });
        persistSavedSwatches();
        renderSavedSwatches();
        syncUI(false);
        setStatus('Removed ' + hex + ' from My Swatches.', '');
    }

    // ---- ChemDraw Integration ----

    function getSelectionCountSafe() {
        var sel = ChemDrawAPI.activeDocument.selection;
        if (!sel || typeof sel.isEmpty !== 'function') {
            return 0;
        }
        if (sel.isEmpty()) {
            return 0;
        }
        // Note: ChemDraw 23.1.2 on Windows defines selection.numberOfObjects() in ChemDrawAPI.js,
        // but the underlying ChemDrawAddInAPI.Selection CLR host object does not expose it,
        // causing it to throw. Try it in an isolated catch, then fall back to selection.getCDXML().
        if (typeof sel.numberOfObjects === 'function') {
            try {
                var count = sel.numberOfObjects();
                if (typeof count === 'number' && !Number.isNaN(count) && count > 0) {
                    return count;
                }
            } catch (numErr) {
                // Expected on Windows ChemDraw 23.1.2; fall through to CDXML count
            }
        }
        if (typeof sel.getCDXML === 'function') {
            try {
                var selCdxml = sel.getCDXML();
                if (selCdxml && selCdxml.trim().length > 0) {
                    var ids = CdxmlColor.collectSelectedIds(selCdxml);
                    if (ids.size > 0) {
                        return ids.size;
                    }
                }
            } catch (cdxmlErr) {
                // Fall through to minimum non-empty count
            }
        }
        return 1;
    }

    function docHasHex(hex) {
        for (var i = 0; i < state.docColors.length; i++) {
            if (state.docColors[i].hex === hex) {
                return true;
            }
        }
        return false;
    }

    function refreshDocumentState() {
        if (!hasChemDraw()) {
            state.docColors = [];
            state.selectionCount = 0;
            updateSelectionUI();
            renderDocSwatches();
            return;
        }

        try {
            var cdxml = ChemDrawAPI.activeDocument.getCDXML();
            if (cdxml && cdxml.trim().length > 0) {
                state.docColors = CdxmlColor.parseColorTable(cdxml);
            } else {
                state.docColors = [];
            }
        } catch (err) {
            state.docColors = [];
        }

        try {
            state.selectionCount = getSelectionCountSafe();
        } catch (err) {
            state.selectionCount = 0;
        }

        updateSelectionUI();
        renderDocSwatches();
    }

    function updateSelectionUI() {
        els.selectionBadge.textContent = String(state.selectionCount);
        var disabled = !hasChemDraw() || state.selectionCount === 0;
        els.applySelectionBtn.disabled = disabled;
        if (els.applyHighlightBtn) els.applyHighlightBtn.disabled = disabled;
        if (els.clearHighlightBtn) els.clearHighlightBtn.disabled = disabled;
        if (els.applyRingFillBtn) els.applyRingFillBtn.disabled = disabled;
        if (els.clearRingFillBtn) els.clearRingFillBtn.disabled = disabled;
    }

    function writeCdxmlToActiveDocument(cdxml) {
        // Prefer addCDXML() over addCDXMLIgnoringSettings() because updatedCdxml
        // already carries the active document's own settings plus the updated <colortable>.
        if (typeof ChemDrawAPI.activeDocument.addCDXML === 'function') {
            ChemDrawAPI.activeDocument.addCDXML(cdxml);
        } else {
            ChemDrawAPI.activeDocument.addCDXMLIgnoringSettings(cdxml);
        }
    }

    function tryClearDocumentSelection() {
        try {
            if (typeof ChemDrawAPI.activeDocument.addCDXMLIgnoringSettings === 'function') {
                ChemDrawAPI.activeDocument.addCDXMLIgnoringSettings(CdxmlColor.EMPTY_PAGE_CDXML);
            }
        } catch (err) {
            // Best-effort deselection; ignore if ChemDraw rejects empty page
        }
    }

    function safeDecodeURIComponent(str) {
        try {
            return decodeURIComponent(str);
        } catch (err) {
            return str;
        }
    }

    function parseScrollCallbackPayload(payload) {
        var text = typeof payload === 'string' ? payload : '';
        if (!text && payload && typeof payload === 'object') {
            return {
                hwnd: payload.hwnd ? String(payload.hwnd).replace(/\/+$/, '') : '0',
                vx: Number(payload.vx) || 0,
                vy: Number(payload.vy) || 0,
                vc: payload.vc ? String(payload.vc).replace(/\/+$/, '') : '0',
                hc: payload.hc ? String(payload.hc).replace(/\/+$/, '') : '0'
            };
        }
        if (!text) return null;
        var getField = function (name) {
            var m = text.match(new RegExp('(?:^|[?&#])' + name + '=([^&#]+)', 'i'));
            return m ? safeDecodeURIComponent(m[1]).replace(/\/+$/, '') : '';
        };
        var hwnd = getField('hwnd');
        if (!hwnd) return null;
        return {
            hwnd: hwnd,
            vx: parseInt(getField('vx'), 10) || 0,
            vy: parseInt(getField('vy'), 10) || 0,
            vc: getField('vc') || '0',
            hc: getField('hc') || '0'
        };
    }

    function replaceActiveDocumentSafely(originalCdxml, updatedCdxml) {
        ChemDrawAPI.activeDocument.clear();
        try {
            writeCdxmlToActiveDocument(updatedCdxml);
        } catch (err) {
            // Attempt rollback to original CDXML if update fails
            try {
                ChemDrawAPI.activeDocument.clear();
                writeCdxmlToActiveDocument(originalCdxml);
            } catch (rollbackErr) {
                // Rollback failed too
            }
            throw err;
        }
    }

    function loadPreserveScrollPref() {
        try {
            var stored = window.localStorage.getItem(PRESERVE_SCROLL_KEY);
            if (stored === '1') return true;
            if (stored === '0') return false;
        } catch (err) {
            // Fall through to detected ChemDraw version default
        }
        return Boolean(window.TintZEnv && window.TintZEnv.defaultPreserveScroll === true);
    }

    function savePreserveScrollPref(enabled) {
        try {
            window.localStorage.setItem(PRESERVE_SCROLL_KEY, enabled ? '1' : '0');
        } catch (err) {
            // Ignore storage errors
        }
    }

    function replaceActiveDocumentWithScrollPreserve(originalCdxml, updatedCdxml, onSuccess, onError) {
        if (state.mutationInFlight) {
            setStatus('Previous update still in progress — please wait a moment.', 'warn');
            return;
        }
        state.mutationInFlight = true;

        var runReplace = function (scrollSnap) {
            try {
                if (scrollSnap !== undefined && scrollSnap !== null) {
                    var currentCdxml = ChemDrawAPI.activeDocument.getCDXML();
                    if (currentCdxml !== originalCdxml) {
                        refreshDocumentState();
                        setStatus('Document changed before update completed — click again to apply.', 'warn');
                        return;
                    }
                }
                replaceActiveDocumentSafely(originalCdxml, updatedCdxml);
                tryClearDocumentSelection();
                refreshDocumentState();
                if (typeof onSuccess === 'function') {
                    onSuccess();
                }
                if (scrollSnap && scrollSnap.hwnd && scrollSnap.hwnd !== '0' &&
                    (scrollSnap.vx !== 0 || scrollSnap.vy !== 0)) {
                    setTimeout(function () {
                        try {
                            var restoreUrl = 'chemdraw-colorpicker://restore-scroll' +
                                '?hwnd=' + encodeURIComponent(scrollSnap.hwnd) +
                                '&vx=' + encodeURIComponent(String(scrollSnap.vx)) +
                                '&vy=' + encodeURIComponent(String(scrollSnap.vy)) +
                                '&vc=' + encodeURIComponent(scrollSnap.vc || '0') +
                                '&hc=' + encodeURIComponent(scrollSnap.hc || '0');
                            window.open(restoreUrl, '_blank');
                        } catch (restoreErr) {
                            // Non-fatal
                        }
                    }, 45);
                }
            } catch (err) {
                if (typeof onError === 'function') {
                    onError(err);
                }
            } finally {
                state.mutationInFlight = false;
            }
        };

        if (!state.preserveScroll || !hasChemDraw() ||
            typeof ChemDrawAPI.registerURLTriggeredCallback !== 'function') {
            runReplace(null);
            return;
        }

        var completed = false;
        var callbackKey = null;
        var timer = null;

        var finish = function (snap) {
            if (completed) return;
            completed = true;
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
            try {
                if (callbackKey && ChemDrawAPI.handlers) {
                    delete ChemDrawAPI.handlers['ChemDrawAPI.events.callback.' + callbackKey];
                }
            } catch (cleanupErr) {
                // Non-fatal
            }
            runReplace(snap);
        };

        try {
            callbackKey = ChemDrawAPI.registerURLTriggeredCallback(function (payload) {
                finish(parseScrollCallbackPayload(payload));
            });
            timer = setTimeout(function () {
                finish(null);
            }, 450);
            window.open('chemdraw-colorpicker://save-scroll?state=' + encodeURIComponent(callbackKey), '_blank');
        } catch (err) {
            finish(null);
        }
    }

    function addCurrentColorToDocument() {
        if (!hasChemDraw()) {
            setStatus('Open this add-in inside ChemDraw to add Custom Colors.', 'warn');
            return;
        }
        var hex = ColorMath.rgbToHex(state.rgb.r, state.rgb.g, state.rgb.b);
        try {
            var docCdxml = ChemDrawAPI.activeDocument.getCDXML();
            var tableOnly = CdxmlColor.buildColorTableOnlyCdxml(docCdxml, [state.rgb]);
            var slotIndex = tableOnly.results[0].index;
            if (tableOnly.addedCount === 0) {
                refreshDocumentState();
                setStatus(hex + ' is already in ChemDraw Custom Colors (slot #' + slotIndex + ').', '');
                return;
            }
            // First try non-destructive <colortable> merge (preserves scroll & selection)
            writeCdxmlToActiveDocument(tableOnly.cdxml);
            refreshDocumentState();
            if (!docHasHex(hex)) {
                // Fallback to full document rewrite if ChemDraw ignored empty-page <colortable>
                var result = CdxmlColor.ensureColorInDocument(docCdxml, state.rgb);
                replaceActiveDocumentSafely(docCdxml, result.cdxml);
                tryClearDocumentSelection();
                refreshDocumentState();
            }
            if (docHasHex(hex)) {
                setStatus('Added ' + hex + ' to ChemDraw Custom Colors (slot #' + slotIndex + ').', 'success');
            } else {
                setStatus(
                    'ChemDraw pruned unreferenced ' + hex + ' from the Color table. Select an object and click "Apply to Selection" to keep it.',
                    'warn'
                );
            }
        } catch (err) {
            setStatus('Could not add color: ' + err.message, 'error');
        }
    }

    function addHexListToDocument(hexList, label) {
        if (!hasChemDraw()) {
            setStatus('Open this add-in inside ChemDraw to add palettes.', 'warn');
            return;
        }
        var rgbList = hexList
            .map(function (h) { return ColorMath.parseHex(h); })
            .filter(Boolean);
        if (rgbList.length === 0) {
            setStatus('No valid colors to add.', 'warn');
            return;
        }
        try {
            var docCdxml = ChemDrawAPI.activeDocument.getCDXML();
            var tableOnly = CdxmlColor.buildColorTableOnlyCdxml(docCdxml, rgbList);
            if (tableOnly.addedCount === 0) {
                setStatus('All colors from ' + label + ' are already in this document.', '');
                return;
            }
            // First try non-destructive <colortable> merge (preserves scroll & selection)
            writeCdxmlToActiveDocument(tableOnly.cdxml);
            refreshDocumentState();
            var retainedCount = rgbList.filter(function (c) {
                return docHasHex(ColorMath.rgbToHex(c.r, c.g, c.b));
            }).length;
            if (retainedCount < rgbList.length) {
                // Fallback to full document rewrite if ChemDraw didn't merge empty-page <colortable>
                var result = CdxmlColor.ensureColorsInDocument(docCdxml, rgbList);
                replaceActiveDocumentSafely(docCdxml, result.cdxml);
                tryClearDocumentSelection();
                refreshDocumentState();
                retainedCount = rgbList.filter(function (c) {
                    return docHasHex(ColorMath.rgbToHex(c.r, c.g, c.b));
                }).length;
            }
            if (retainedCount === 0) {
                setStatus(
                    'ChemDraw pruned unreferenced palette colors on this document. Apply a color to a selected object to retain it.',
                    'warn'
                );
            } else if (retainedCount < rgbList.length) {
                setStatus(
                    'Added ' + retainedCount + ' of ' + rgbList.length + ' color(s) from ' + label + ' to ChemDraw Custom Colors.',
                    'warn'
                );
            } else {
                setStatus('Added ' + tableOnly.addedCount + ' color(s) from ' + label + ' to ChemDraw Custom Colors.', 'success');
            }
        } catch (err) {
            setStatus('Could not add palette: ' + err.message, 'error');
        }
    }

    function applyCurrentColorToSelection() {
        if (!hasChemDraw()) {
            setStatus('Open this add-in inside ChemDraw to recolor selections.', 'warn');
            return;
        }
        var hex = ColorMath.rgbToHex(state.rgb.r, state.rgb.g, state.rgb.b);
        try {
            if (ChemDrawAPI.activeDocument.selection.isEmpty()) {
                setStatus('Select atoms, bonds, or objects in ChemDraw first.', 'warn');
                return;
            }
            var docCdxml = ChemDrawAPI.activeDocument.getCDXML();
            var selCdxml = ChemDrawAPI.activeDocument.selection.getCDXML();
            var result = CdxmlColor.applyColorToSelection(docCdxml, selCdxml, state.rgb);

            if (result.recoloredCount > 0) {
                replaceActiveDocumentWithScrollPreserve(
                    docCdxml,
                    result.cdxml,
                    function () {
                        setStatus(
                            'Applied ' + hex + ' to ' + result.recoloredCount + ' selected element(s) & added to Custom Colors.',
                            'success'
                        );
                    },
                    function (err) {
                        setStatus('Could not apply color: ' + err.message, 'error');
                    }
                );
            } else {
                // Fallback: still ensure color is added to document Custom Colors
                if (result.added) {
                    var tableOnly = CdxmlColor.buildColorTableOnlyCdxml(docCdxml, [state.rgb]);
                    writeCdxmlToActiveDocument(tableOnly.cdxml);
                    refreshDocumentState();
                }
                if (docHasHex(hex)) {
                    setStatus(
                        'Added ' + hex + ' to Custom Colors (slot #' + result.colorIndex + '). Pick it from ChemDraw\'s Color menu to apply.',
                        'warn'
                    );
                } else {
                    setStatus(
                        'Could not match selected elements and ChemDraw pruned unreferenced ' + hex + '.',
                        'warn'
                    );
                }
            }
        } catch (err) {
            setStatus('Could not apply color: ' + err.message, 'error');
        }
    }

    function applyCurrentHighlightToSelection() {
        if (!hasChemDraw()) {
            setStatus('Open this add-in inside ChemDraw to highlight selections.', 'warn');
            return;
        }
        var hex = ColorMath.rgbToHex(state.rgb.r, state.rgb.g, state.rgb.b);
        try {
            if (ChemDrawAPI.activeDocument.selection.isEmpty()) {
                setStatus('Select atoms, bonds, or objects in ChemDraw first.', 'warn');
                return;
            }
            var docCdxml = ChemDrawAPI.activeDocument.getCDXML();
            var selCdxml = ChemDrawAPI.activeDocument.selection.getCDXML();
            var result = CdxmlColor.applyHighlightToSelection(docCdxml, selCdxml, state.rgb);

            if (result.highlightedCount > 0) {
                replaceActiveDocumentWithScrollPreserve(
                    docCdxml,
                    result.cdxml,
                    function () {
                        setStatus(
                            'Highlighted ' + result.highlightedCount + ' selected element(s) with ' + hex + '.',
                            'success'
                        );
                    },
                    function (err) {
                        setStatus('Could not apply highlight: ' + err.message, 'error');
                    }
                );
            } else {
                setStatus('No highlightable elements matched the current selection.', 'warn');
            }
        } catch (err) {
            setStatus('Could not apply highlight: ' + err.message, 'error');
        }
    }

    function clearHighlightOnSelection() {
        if (!hasChemDraw()) {
            setStatus('Open this add-in inside ChemDraw to remove highlights.', 'warn');
            return;
        }
        try {
            if (ChemDrawAPI.activeDocument.selection.isEmpty()) {
                setStatus('Select highlighted atoms or bonds in ChemDraw first.', 'warn');
                return;
            }
            var docCdxml = ChemDrawAPI.activeDocument.getCDXML();
            var selCdxml = ChemDrawAPI.activeDocument.selection.getCDXML();
            var result = CdxmlColor.removeHighlightFromSelection(docCdxml, selCdxml);

            if (result.removedCount > 0) {
                replaceActiveDocumentWithScrollPreserve(
                    docCdxml,
                    result.cdxml,
                    function () {
                        setStatus('Removed highlight from ' + result.removedCount + ' element(s).', 'success');
                    },
                    function (err) {
                        setStatus('Could not remove highlight: ' + err.message, 'error');
                    }
                );
            } else {
                setStatus('No highlights found on the selected elements.', '');
            }
        } catch (err) {
            setStatus('Could not remove highlight: ' + err.message, 'error');
        }
    }

    function applyCurrentRingFillToSelection() {
        if (!hasChemDraw()) {
            setStatus('Open this add-in inside ChemDraw to apply ring fills.', 'warn');
            return;
        }
        var hex = ColorMath.rgbToHex(state.rgb.r, state.rgb.g, state.rgb.b);
        try {
            if (ChemDrawAPI.activeDocument.selection.isEmpty()) {
                setStatus('Select a ring (or ring bonds) in ChemDraw first.', 'warn');
                return;
            }
            var docCdxml = ChemDrawAPI.activeDocument.getCDXML();
            var selCdxml = ChemDrawAPI.activeDocument.selection.getCDXML();
            var result = CdxmlColor.applyRingFillToSelection(docCdxml, selCdxml, state.rgb);

            if (result.filledCount > 0) {
                replaceActiveDocumentWithScrollPreserve(
                    docCdxml,
                    result.cdxml,
                    function () {
                        setStatus(
                            'Filled ' + result.filledCount + ' ring(s) with ' + hex + '.',
                            'success'
                        );
                    },
                    function (err) {
                        setStatus('Could not apply ring fill: ' + err.message, 'error');
                    }
                );
            } else {
                setStatus('No closed ring found in selection. Select a ring or ring bond first.', 'warn');
            }
        } catch (err) {
            setStatus('Could not apply ring fill: ' + err.message, 'error');
        }
    }

    function clearRingFillOnSelection() {
        if (!hasChemDraw()) {
            setStatus('Open this add-in inside ChemDraw to remove ring fills.', 'warn');
            return;
        }
        try {
            if (ChemDrawAPI.activeDocument.selection.isEmpty()) {
                setStatus('Select a filled ring in ChemDraw first.', 'warn');
                return;
            }
            var docCdxml = ChemDrawAPI.activeDocument.getCDXML();
            var selCdxml = ChemDrawAPI.activeDocument.selection.getCDXML();
            var result = CdxmlColor.removeRingFillFromSelection(docCdxml, selCdxml);

            if (result.removedCount > 0) {
                replaceActiveDocumentWithScrollPreserve(
                    docCdxml,
                    result.cdxml,
                    function () {
                        setStatus('Removed ring fill from ' + result.removedCount + ' ring(s).', 'success');
                    },
                    function (err) {
                        setStatus('Could not remove ring fill: ' + err.message, 'error');
                    }
                );
            } else {
                setStatus('No ring fill found on the selected ring(s).', '');
            }
        } catch (err) {
            setStatus('Could not remove ring fill: ' + err.message, 'error');
        }
    }

    // ---- Screen Eyedropper ----

    function parseEyedropperCallbackPayload(payload) {
        if (payload && typeof payload === 'object') {
            if (payload.color) {
                return { color: String(payload.color).replace(/\/+$/, '') };
            }
            if (payload.cancelled) {
                return { cancelled: true };
            }
            if (payload.error) {
                return { error: String(payload.error).replace(/\/+$/, '') };
            }
        }
        var text = typeof payload === 'string' ? payload : '';
        if (!text) return null;

        var colorMatch = text.match(/(?:^|[?&#])color=(?:%23|#)?([0-9a-fA-F]{6})(?:\/)*(?:&|$)/i);
        if (colorMatch) {
            return { color: '#' + colorMatch[1].toUpperCase() };
        }
        if (/(?:^|[?&#])cancelled=1(?:\/)*(?:&|$)/i.test(text)) {
            return { cancelled: true };
        }
        var errMatch = text.match(/(?:^|[?&#])error=([^&#]+)/i);
        if (errMatch) {
            return { error: safeDecodeURIComponent(errMatch[1]).replace(/\/+$/, '') };
        }
        return null;
    }

    function launchNativeChemDrawEyedropper() {
        if (!hasChemDraw() ||
            typeof ChemDrawAPI.registerURLTriggeredCallback !== 'function') {
            return false;
        }
        if (state.eyedropperInFlight) {
            setStatus('Screen eyedropper is already active (Esc or right-click to cancel).', '');
            return true;
        }
        state.eyedropperInFlight = true;
        var finished = false;
        var callbackKey = null;
        var safetyTimer = null;

        var cleanup = function () {
            if (finished) return;
            finished = true;
            state.eyedropperInFlight = false;
            if (safetyTimer !== null) {
                clearTimeout(safetyTimer);
                safetyTimer = null;
            }
            try {
                if (callbackKey && ChemDrawAPI.handlers) {
                    delete ChemDrawAPI.handlers['ChemDrawAPI.events.callback.' + callbackKey];
                }
            } catch (cleanupErr) {
                // Non-fatal handler cleanup failure
            }
        };

        try {
            callbackKey = ChemDrawAPI.registerURLTriggeredCallback(function (payload) {
                cleanup();
                var parsedPayload = parseEyedropperCallbackPayload(payload);
                if (!parsedPayload) {
                    setStatus('Screen eyedropper returned an unexpected response.', 'warn');
                    return;
                }
                if (parsedPayload.cancelled) {
                    setStatus('Screen eyedropper cancelled.', '');
                    return;
                }
                if (parsedPayload.error) {
                    setStatus('Screen capture unavailable (' + parsedPayload.error + '). Opening system color picker...', 'warn');
                    els.nativeColorInput.click();
                    return;
                }
                var rgb = ColorMath.parseHex(parsedPayload.color);
                if (rgb) {
                    setColorFromRgb(rgb.r, rgb.g, rgb.b, { recordPrev: true });
                    var hex = ColorMath.rgbToHex(rgb.r, rgb.g, rgb.b);
                    setStatus('Picked ' + hex + ' from screen.', 'success');
                }
            });
            // Safety unlock if protocol handler never responds (e.g., user dismissed Windows prompt)
            safetyTimer = setTimeout(function () {
                if (!finished) {
                    cleanup();
                    setStatus('Screen eyedropper timed out. Re-run install.bat if the loupe did not appear.', 'warn');
                }
            }, 60000);
            setStatus('Click anywhere on your screen to pick a color (Esc or right-click to cancel)...', '');
            // Note: ChemDrawAPI.openURLInDefaultBrowser() enforces URLBase::IsWebURL() (http/https only)
            // and throws "The URL is invalid" for custom URI schemes. Calling window.open() inside
            // ChemDraw's WebView2 fires ChemDrawWebBrowser.NewWindowRequested, which calls
            // Process.Start(e.Uri) directly with e.Handled = true (no popup window).
            window.open('chemdraw-colorpicker://pick?state=' + encodeURIComponent(callbackKey), '_blank');
            return true;
        } catch (err) {
            cleanup();
            return false;
        }
    }

    async function launchEyedropper() {
        // Inside ChemDraw on Windows (WebView2), Chromium's window.EyeDropper is unimplemented
        // and immediately rejects with AbortError. Use the native Windows screen eyedropper helper.
        if (launchNativeChemDrawEyedropper()) {
            return;
        }

        if (typeof window.EyeDropper === 'function') {
            var startedAt = Date.now();
            try {
                setStatus('Click anywhere on your screen to sample a color (Esc to cancel)...', '');
                var eyeDropper = new window.EyeDropper();
                var result = await eyeDropper.open();
                var parsed = ColorMath.parseHex(result.sRGBHex);
                if (parsed) {
                    setColorFromRgb(parsed.r, parsed.g, parsed.b, { recordPrev: true });
                    var hex = ColorMath.rgbToHex(parsed.r, parsed.g, parsed.b);
                    setStatus('Picked ' + hex + ' from screen.', 'success');
                }
                return;
            } catch (err) {
                var elapsed = Date.now() - startedAt;
                // Only treat AbortError as user cancellation if the picker stayed open long enough
                // for a human to press Esc. Instant AbortError (< 250ms) indicates WebView2 / host block.
                if (err && err.name === 'AbortError' && elapsed >= 250) {
                    setStatus('Screen eyedropper cancelled.', '');
                    return;
                }
                // Fall through to native color input if EyeDropper is unsupported in this WebView context
            }
        }

        // Fallback: open native system color dialog
        setStatus('Opening system color picker...', '');
        els.nativeColorInput.click();
    }

    // ---- Clipboard ----

    function copyHexToClipboard() {
        var hex = ColorMath.rgbToHex(state.rgb.r, state.rgb.g, state.rgb.b);
        if (hasChemDraw() && typeof ChemDrawAPI.copyToClipboard === 'function') {
            try {
                ChemDrawAPI.copyToClipboard(hex);
                setStatus('Copied ' + hex + ' to clipboard.', 'success');
                return;
            } catch (err) {
                // Fall through to navigator.clipboard
            }
        }
        if (navigator.clipboard && navigator.clipboard.writeText) {
            navigator.clipboard.writeText(hex).then(
                function () { setStatus('Copied ' + hex + ' to clipboard.', 'success'); },
                function () { fallbackCopy(hex); }
            );
        } else {
            fallbackCopy(hex);
        }
    }

    function fallbackCopy(text) {
        els.hexInput.select();
        try {
            document.execCommand('copy');
            setStatus('Copied ' + text + ' to clipboard.', 'success');
        } catch (err) {
            setStatus('Copy failed — select and press Ctrl+C.', 'warn');
        }
    }

    // ---- Event Binding ----

    function handleSVPointer(ev) {
        var rect = els.svContainer.getBoundingClientRect();
        if (!rect || rect.width <= 0 || rect.height <= 0) return;
        var x = ColorMath.clamp(ev.clientX - rect.left, 0, rect.width);
        var y = ColorMath.clamp(ev.clientY - rect.top, 0, rect.height);
        var s = (x / rect.width) * 100;
        var v = (1 - y / rect.height) * 100;
        setColorFromHsv(state.hsv.h, s, v);
    }

    function bindChannelPair(rangeEl, numEl, onChange) {
        rangeEl.addEventListener('input', function () {
            numEl.value = rangeEl.value;
            onChange();
        });
        numEl.addEventListener('input', function () {
            if (numEl.value === '' || numEl.value === '-') {
                return;
            }
            rangeEl.value = numEl.value;
            onChange();
        });
        numEl.addEventListener('blur', function () {
            syncUI(false);
        });
    }

    function bindEvents() {
        // SV Canvas pointer drag
        els.svContainer.addEventListener('pointerdown', function (ev) {
            state.draggingSV = true;
            state.prevRgb = { r: state.rgb.r, g: state.rgb.g, b: state.rgb.b };
            els.svContainer.setPointerCapture(ev.pointerId);
            handleSVPointer(ev);
        });
        els.svContainer.addEventListener('pointermove', function (ev) {
            if (!state.draggingSV) return;
            handleSVPointer(ev);
        });
        els.svContainer.addEventListener('pointerup', function (ev) {
            if (state.draggingSV) {
                state.draggingSV = false;
                try { els.svContainer.releasePointerCapture(ev.pointerId); } catch (e) {}
            }
        });
        els.svContainer.addEventListener('pointercancel', function (ev) {
            if (state.draggingSV) {
                state.draggingSV = false;
                try { els.svContainer.releasePointerCapture(ev.pointerId); } catch (e) {}
            }
        });

        // Hue slider
        els.hueSlider.addEventListener('input', function () {
            setColorFromHsv(Number(els.hueSlider.value), state.hsv.s, state.hsv.v);
        });

        // Previous swatch revert
        els.prevSwatch.addEventListener('click', function () {
            var p = state.prevRgb;
            setColorFromRgb(p.r, p.g, p.b, { recordPrev: true });
            setStatus('Reverted to ' + ColorMath.rgbToHex(p.r, p.g, p.b) + '.', '');
        });

        // Eyedropper & native color input
        els.eyedropperBtn.addEventListener('click', launchEyedropper);
        els.nativeColorInput.addEventListener('click', function () {
            state.prevRgb = { r: state.rgb.r, g: state.rgb.g, b: state.rgb.b };
        });
        els.nativeColorInput.addEventListener('input', function () {
            var parsed = ColorMath.parseHex(els.nativeColorInput.value);
            if (parsed) {
                setColorFromRgb(parsed.r, parsed.g, parsed.b, { recordPrev: false });
            }
        });
        els.nativeColorInput.addEventListener('change', function () {
            var parsed = ColorMath.parseHex(els.nativeColorInput.value);
            if (parsed) {
                setColorFromRgb(parsed.r, parsed.g, parsed.b, { recordPrev: false });
                setStatus('Picked ' + ColorMath.rgbToHex(parsed.r, parsed.g, parsed.b) + '.', 'success');
            }
        });

        // Hex input
        els.hexInput.addEventListener('input', function () {
            var parsed = ColorMath.parseHex(els.hexInput.value);
            if (parsed) {
                els.hexInput.classList.remove('invalid');
                setColorFromRgb(parsed.r, parsed.g, parsed.b, { skipHexInput: true });
            } else {
                els.hexInput.classList.add('invalid');
            }
        });
        els.hexInput.addEventListener('blur', function () {
            var parsed = ColorMath.parseHex(els.hexInput.value);
            if (parsed) {
                var changed = parsed.r !== state.rgb.r || parsed.g !== state.rgb.g || parsed.b !== state.rgb.b;
                setColorFromRgb(parsed.r, parsed.g, parsed.b, { recordPrev: changed });
            } else {
                els.hexInput.value = ColorMath.rgbToHex(state.rgb.r, state.rgb.g, state.rgb.b);
                els.hexInput.classList.remove('invalid');
            }
        });
        els.hexInput.addEventListener('keydown', function (ev) {
            if (ev.key === 'Enter') {
                els.hexInput.blur();
            }
        });
        els.copyHexBtn.addEventListener('click', copyHexToClipboard);

        // Space tabs
        var tabs = document.querySelectorAll('.space-tab');
        for (var i = 0; i < tabs.length; i++) {
            tabs[i].addEventListener('click', function () {
                var space = this.dataset.space;
                state.activeSpace = space;
                for (var j = 0; j < tabs.length; j++) {
                    var active = tabs[j].dataset.space === space;
                    tabs[j].classList.toggle('active', active);
                    tabs[j].setAttribute('aria-selected', String(active));
                }
                document.getElementById('panel-rgb').classList.toggle('active', space === 'rgb');
                document.getElementById('panel-hsl').classList.toggle('active', space === 'hsl');
                document.getElementById('panel-cmyk').classList.toggle('active', space === 'cmyk');
            });
        }

        // RGB channels
        var onRgbChange = function () {
            setColorFromRgb(Number(els.rgbRNum.value), Number(els.rgbGNum.value), Number(els.rgbBNum.value));
        };
        bindChannelPair(els.rgbR, els.rgbRNum, onRgbChange);
        bindChannelPair(els.rgbG, els.rgbGNum, onRgbChange);
        bindChannelPair(els.rgbB, els.rgbBNum, onRgbChange);

        // HSL channels
        var onHslChange = function () {
            var hVal = Number(els.hslHNum.value);
            if (!Number.isNaN(hVal)) {
                state.hsv.h = ((hVal % 360) + 360) % 360;
            }
            var rgb = ColorMath.hslToRgb(
                hVal,
                Number(els.hslSNum.value),
                Number(els.hslLNum.value)
            );
            setColorFromRgb(rgb.r, rgb.g, rgb.b);
        };
        bindChannelPair(els.hslH, els.hslHNum, onHslChange);
        bindChannelPair(els.hslS, els.hslSNum, onHslChange);
        bindChannelPair(els.hslL, els.hslLNum, onHslChange);

        // CMYK channels
        var onCmykChange = function () {
            var rgb = ColorMath.cmykToRgb(
                Number(els.cmykCNum.value),
                Number(els.cmykMNum.value),
                Number(els.cmykYNum.value),
                Number(els.cmykKNum.value)
            );
            setColorFromRgb(rgb.r, rgb.g, rgb.b);
        };
        bindChannelPair(els.cmykC, els.cmykCNum, onCmykChange);
        bindChannelPair(els.cmykM, els.cmykMNum, onCmykChange);
        bindChannelPair(els.cmykY, els.cmykYNum, onCmykChange);
        bindChannelPair(els.cmykK, els.cmykKNum, onCmykChange);

        // ChemDraw & Swatch Actions
        els.addToDocBtn.addEventListener('click', addCurrentColorToDocument);
        els.applySelectionBtn.addEventListener('click', applyCurrentColorToSelection);
        els.applyHighlightBtn.addEventListener('click', applyCurrentHighlightToSelection);
        els.clearHighlightBtn.addEventListener('click', clearHighlightOnSelection);
        els.applyRingFillBtn.addEventListener('click', applyCurrentRingFillToSelection);
        els.clearRingFillBtn.addEventListener('click', clearRingFillOnSelection);
        els.saveSwatchBtn.addEventListener('click', saveCurrentSwatch);
        els.refreshDocBtn.addEventListener('click', function () {
            refreshDocumentState();
            setStatus('Synced custom colors from active ChemDraw document.', '');
        });
        els.addAllSavedBtn.addEventListener('click', function () {
            addHexListToDocument(state.savedSwatches, 'My Saved Swatches');
        });
        if (els.preserveScrollToggle) {
            els.preserveScrollToggle.addEventListener('change', function () {
                state.preserveScroll = Boolean(els.preserveScrollToggle.checked);
                savePreserveScrollPref(state.preserveScroll);
                setStatus(
                    state.preserveScroll
                        ? 'Scroll preservation enabled (Win32 helper).'
                        : 'Scroll preservation disabled.',
                    ''
                );
            });
        }

        var presetsDetails = document.getElementById('presetsSection');
        if (presetsDetails) {
            presetsDetails.addEventListener('toggle', function () {
                var titleEl = presetsDetails.querySelector('.section-title');
                var hintEl = presetsDetails.querySelector('.empty-hint');
                if (titleEl) {
                    titleEl.textContent = (presetsDetails.open ? '\u25BE ' : '\u25B8 ') + 'Scientific Palettes';
                }
                if (hintEl) {
                    hintEl.textContent = presetsDetails.open ? 'Click to collapse' : 'Click to expand';
                }
            });
        }
    }

    function initChemDrawWindow() {
        if (!hasChemDraw()) {
            setStatus('Preview mode (outside ChemDraw). Launch from ChemDraw Add-ins menu.', 'warn');
            return;
        }
        try {
            if (ChemDrawAPI.window && typeof ChemDrawAPI.window.setDefaultSize === 'function') {
                ChemDrawAPI.window.setDefaultSize(380, 680);
            }
            if (ChemDrawAPI.window && typeof ChemDrawAPI.window.resizeTo === 'function') {
                ChemDrawAPI.window.resizeTo(380, 680);
            }
            if (ChemDrawAPI.activeDocument.selection && typeof ChemDrawAPI.activeDocument.selection.onChange === 'function') {
                ChemDrawAPI.activeDocument.selection.onChange(function () {
                    refreshDocumentState();
                });
            }
        } catch (err) {
            // Non-fatal window setup error
        }
    }

    function init() {
        els = {
            prevSwatch: document.getElementById('prevSwatch'),
            currentSwatch: document.getElementById('currentSwatch'),
            eyedropperBtn: document.getElementById('eyedropperBtn'),
            nativeColorInput: document.getElementById('nativeColorInput'),
            svContainer: document.getElementById('svContainer'),
            svCanvas: document.getElementById('svCanvas'),
            svCrosshair: document.getElementById('svCrosshair'),
            hueSlider: document.getElementById('hueSlider'),
            hexInput: document.getElementById('hexInput'),
            copyHexBtn: document.getElementById('copyHexBtn'),
            rgbR: document.getElementById('rgbR'),
            rgbRNum: document.getElementById('rgbRNum'),
            rgbG: document.getElementById('rgbG'),
            rgbGNum: document.getElementById('rgbGNum'),
            rgbB: document.getElementById('rgbB'),
            rgbBNum: document.getElementById('rgbBNum'),
            hslH: document.getElementById('hslH'),
            hslHNum: document.getElementById('hslHNum'),
            hslS: document.getElementById('hslS'),
            hslSNum: document.getElementById('hslSNum'),
            hslL: document.getElementById('hslL'),
            hslLNum: document.getElementById('hslLNum'),
            cmykC: document.getElementById('cmykC'),
            cmykCNum: document.getElementById('cmykCNum'),
            cmykM: document.getElementById('cmykM'),
            cmykMNum: document.getElementById('cmykMNum'),
            cmykY: document.getElementById('cmykY'),
            cmykYNum: document.getElementById('cmykYNum'),
            cmykK: document.getElementById('cmykK'),
            cmykKNum: document.getElementById('cmykKNum'),
            addToDocBtn: document.getElementById('addToDocBtn'),
            applySelectionBtn: document.getElementById('applySelectionBtn'),
            applyHighlightBtn: document.getElementById('applyHighlightBtn'),
            clearHighlightBtn: document.getElementById('clearHighlightBtn'),
            applyRingFillBtn: document.getElementById('applyRingFillBtn'),
            clearRingFillBtn: document.getElementById('clearRingFillBtn'),
            selectionBadge: document.getElementById('selectionBadge'),
            saveSwatchBtn: document.getElementById('saveSwatchBtn'),
            refreshDocBtn: document.getElementById('refreshDocBtn'),
            addAllSavedBtn: document.getElementById('addAllSavedBtn'),
            docSwatches: document.getElementById('docSwatches'),
            savedSwatches: document.getElementById('savedSwatches'),
            presetsContainer: document.getElementById('presetsContainer'),
            preserveScrollToggle: document.getElementById('preserveScrollToggle'),
            statusBar: document.getElementById('statusBar')
        };

        state.savedSwatches = loadSavedSwatches();
        state.preserveScroll = loadPreserveScrollPref();
        if (els.preserveScrollToggle) {
            els.preserveScrollToggle.checked = state.preserveScroll;
        }
        bindEvents();
        renderSavedSwatches();
        renderPresets();
        syncUI(false);
        initChemDrawWindow();
        refreshDocumentState();
    }

    if (document.readyState === 'loading') {
        document.addEventListener('DOMContentLoaded', init);
    } else {
        init();
    }
})();
