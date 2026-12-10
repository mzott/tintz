/* global module, DOMParser, XMLSerializer, ColorMath */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./color-math.js'));
    } else {
        root.CdxmlColor = factory(root.ColorMath);
    }
})(typeof self !== 'undefined' ? self : this, function (ColorMath) {
    'use strict';

    // Standard ChemDraw base palette (indices 2..9 in <colortable>)
    var STANDARD_COLORS = [
        { r: 255, g: 255, b: 255 }, // 2: White
        { r: 0,   g: 0,   b: 0   }, // 3: Black
        { r: 255, g: 0,   b: 0   }, // 4: Red
        { r: 255, g: 255, b: 0   }, // 5: Yellow
        { r: 0,   g: 255, b: 0   }, // 6: Green
        { r: 0,   g: 255, b: 255 }, // 7: Cyan
        { r: 0,   g: 0,   b: 255 }, // 8: Blue
        { r: 255, g: 0,   b: 255 }  // 9: Magenta
    ];

    // CDXML elements that carry a `color` attribute
    var COLORABLE_TAGS = new Set([
        'n', 'b', 't', 'graphic', 'arrow', 'curve', 'bracketedgroup',
        'objecttag', 'chemicalproperty', 'altgroup', 'spectrum',
        'tlcplate', 'tlclane', 'tlcspot', 'table', 'border', 'geometry',
        'constraint', 'plasmidmap', 'plasmidmarker', 'plasmidregion',
        'rlogic', 'rlogicitem', 'annotation'
    ]);

    function parseXml(xmlString) {
        if (typeof xmlString !== 'string' || xmlString.trim().length === 0) {
            throw new Error('Empty CDXML input');
        }
        var parser = new DOMParser();
        var doc = parser.parseFromString(xmlString, 'application/xml');
        var parseErr = doc.getElementsByTagName('parsererror');
        if (parseErr && parseErr.length > 0) {
            throw new Error('Invalid CDXML XML: ' + (parseErr[0].textContent || 'parse error').trim());
        }
        var root = doc.documentElement;
        if (!root || root.tagName !== 'CDXML') {
            throw new Error('Expected <CDXML> root element');
        }
        return doc;
    }

    function serializeXml(doc, originalXml) {
        var serializer = new XMLSerializer();
        var out = serializer.serializeToString(doc);
        // Preserve XML declaration if the original had one and XMLSerializer omitted it
        if (/^\s*<\?xml\b/i.test(originalXml || '') && !/^\s*<\?xml\b/i.test(out)) {
            out = '<?xml version="1.0" encoding="UTF-8" ?>\n' + out;
        }
        return out;
    }

    function getDirectChildByTag(parent, tagName) {
        for (var i = 0; i < parent.childNodes.length; i++) {
            var child = parent.childNodes[i];
            if (child.nodeType === 1 && child.tagName === tagName) {
                return child;
            }
        }
        return null;
    }

    function getColorElements(colorTable) {
        var list = [];
        if (!colorTable) return list;
        for (var i = 0; i < colorTable.childNodes.length; i++) {
            var child = colorTable.childNodes[i];
            if (child.nodeType === 1 && child.tagName === 'color') {
                list.push(child);
            }
        }
        return list;
    }

    function parseColorTable(cdxml) {
        var doc = parseXml(cdxml);
        var colorTable = getDirectChildByTag(doc.documentElement, 'colortable');
        var colorEls = getColorElements(colorTable);
        return colorEls.map(function (el, idx) {
            var r = ColorMath.cdxmlFloatToByte(el.getAttribute('r'));
            var g = ColorMath.cdxmlFloatToByte(el.getAttribute('g'));
            var b = ColorMath.cdxmlFloatToByte(el.getAttribute('b'));
            var isStd = idx < 2 || (
                idx < STANDARD_COLORS.length &&
                STANDARD_COLORS[idx].r === r &&
                STANDARD_COLORS[idx].g === g &&
                STANDARD_COLORS[idx].b === b
            );
            return {
                index: idx + 2,
                r: r,
                g: g,
                b: b,
                hex: ColorMath.rgbToHex(r, g, b),
                isStandard: isStd
            };
        });
    }

    function ensureColorTableElement(doc) {
        var root = doc.documentElement;
        var colorTable = getDirectChildByTag(root, 'colortable');
        if (!colorTable) {
            colorTable = doc.createElement('colortable');
            STANDARD_COLORS.forEach(function (c) {
                var cEl = doc.createElement('color');
                cEl.setAttribute('r', ColorMath.rgbToCdxmlFloat(c.r));
                cEl.setAttribute('g', ColorMath.rgbToCdxmlFloat(c.g));
                cEl.setAttribute('b', ColorMath.rgbToCdxmlFloat(c.b));
                colorTable.appendChild(cEl);
            });
            if (root.firstChild) {
                root.insertBefore(colorTable, root.firstChild);
            } else {
                root.appendChild(colorTable);
            }
        }
        return colorTable;
    }

    function addOrFindColorInTable(doc, colorTable, rgb) {
        var tr = ColorMath.clampByte(rgb.r);
        var tg = ColorMath.clampByte(rgb.g);
        var tb = ColorMath.clampByte(rgb.b);
        var existing = getColorElements(colorTable);

        for (var i = 0; i < existing.length; i++) {
            var er = ColorMath.cdxmlFloatToByte(existing[i].getAttribute('r'));
            var eg = ColorMath.cdxmlFloatToByte(existing[i].getAttribute('g'));
            var eb = ColorMath.cdxmlFloatToByte(existing[i].getAttribute('b'));
            if (er === tr && eg === tg && eb === tb) {
                return { index: i + 2, added: false };
            }
        }

        var colorEl = doc.createElement('color');
        colorEl.setAttribute('r', ColorMath.rgbToCdxmlFloat(tr));
        colorEl.setAttribute('g', ColorMath.rgbToCdxmlFloat(tg));
        colorEl.setAttribute('b', ColorMath.rgbToCdxmlFloat(tb));
        colorTable.appendChild(colorEl);

        return { index: existing.length + 2, added: true };
    }

    function ensureColorInDocument(cdxml, rgb) {
        var res = ensureColorsInDocument(cdxml, [rgb]);
        return {
            cdxml: res.cdxml,
            colorIndex: res.results[0].index,
            added: res.results[0].added
        };
    }

    function ensureColorsInDocument(cdxml, rgbList) {
        if (!Array.isArray(rgbList) || rgbList.length === 0) {
            throw new Error('rgbList must be a non-empty array');
        }
        var doc = parseXml(cdxml);
        var colorTable = ensureColorTableElement(doc);
        var results = [];
        var addedCount = 0;

        for (var i = 0; i < rgbList.length; i++) {
            var entry = addOrFindColorInTable(doc, colorTable, rgbList[i]);
            results.push(entry);
            if (entry.added) {
                addedCount++;
            }
        }

        return {
            cdxml: serializeXml(doc, cdxml),
            results: results,
            addedCount: addedCount
        };
    }

    function buildColorTableOnlyCdxml(cdxml, rgbList) {
        if (!Array.isArray(rgbList) || rgbList.length === 0) {
            throw new Error('rgbList must be a non-empty array');
        }
        var doc = parseXml(cdxml);
        var colorTable = ensureColorTableElement(doc);
        var results = [];
        var addedCount = 0;

        for (var i = 0; i < rgbList.length; i++) {
            var entry = addOrFindColorInTable(doc, colorTable, rgbList[i]);
            results.push(entry);
            if (entry.added) {
                addedCount++;
            }
        }

        // Remove all <page> contents so addCDXML() merges <colortable> without duplicating objects
        var pages = doc.getElementsByTagName('page');
        for (var p = pages.length - 1; p >= 0; p--) {
            var page = pages[p];
            if (p === 0) {
                while (page.firstChild) {
                    page.removeChild(page.firstChild);
                }
            } else if (page.parentNode) {
                page.parentNode.removeChild(page);
            }
        }
        if (doc.getElementsByTagName('page').length === 0) {
            doc.documentElement.appendChild(doc.createElement('page'));
        }

        return {
            cdxml: serializeXml(doc, cdxml),
            results: results,
            addedCount: addedCount
        };
    }

    var EMPTY_PAGE_CDXML = '<?xml version="1.0" encoding="UTF-8" ?>\n<CDXML><page/></CDXML>';

    function collectSelectedIds(selectionCdxml) {
        var selDoc = parseXml(selectionCdxml);
        var ids = new Set();
        var pages = selDoc.getElementsByTagName('page');
        for (var p = 0; p < pages.length; p++) {
            var all = pages[p].getElementsByTagName('*');
            for (var i = 0; i < all.length; i++) {
                var el = all[i];
                var id = el.getAttribute('id');
                if (id && COLORABLE_TAGS.has(el.tagName)) {
                    ids.add(id);
                }
            }
        }
        return ids;
    }

    function normalizeAttr(val) {
        if (typeof val !== 'string') return '';
        return val.trim().replace(/\s+/g, ' ');
    }

    function normalizeNumList(val) {
        var norm = normalizeAttr(val);
        if (!norm) return '';
        return norm.split(' ').map(function (tok) {
            var n = Number(tok);
            return Number.isFinite(n) ? n.toFixed(2) : tok;
        }).join(' ');
    }

    function buildNodeCoordMap(scopeEl) {
        var map = Object.create(null);
        var nodes = scopeEl.getElementsByTagName('n');
        for (var i = 0; i < nodes.length; i++) {
            var id = nodes[i].getAttribute('id');
            var p = normalizeNumList(nodes[i].getAttribute('p'));
            if (id && p) {
                map[id] = p;
            }
        }
        return map;
    }

    function getGeometricFingerprint(el, nodeCoordMap) {
        var tag = el.tagName;
        if (tag === 'n') {
            var p = normalizeNumList(el.getAttribute('p'));
            return p ? 'n|' + p : null;
        }
        if (tag === 't') {
            var tp = normalizeNumList(el.getAttribute('p')) || normalizeNumList(el.getAttribute('BoundingBox'));
            var txt = (el.textContent || '').trim();
            return tp ? 't|' + tp + '|' + txt : null;
        }
        if (tag === 'b') {
            var bId = el.getAttribute('B');
            var eId = el.getAttribute('E');
            var pB = bId ? nodeCoordMap[bId] : '';
            var pE = eId ? nodeCoordMap[eId] : '';
            if (pB && pE) {
                return pB <= pE ? 'b|' + pB + '|' + pE : 'b|' + pE + '|' + pB;
            }
            return null;
        }
        if (tag === 'arrow') {
            var head = normalizeNumList(el.getAttribute('Head3D'));
            var tail = normalizeNumList(el.getAttribute('Tail3D'));
            if (head && tail) return 'arrow|' + head + '|' + tail;
            var abb = normalizeNumList(el.getAttribute('BoundingBox'));
            return abb ? 'arrow|' + abb : null;
        }
        if (tag === 'curve') {
            var cp = normalizeNumList(el.getAttribute('CurvePoints'));
            if (cp) return 'curve|' + cp;
        }
        var bb = normalizeNumList(el.getAttribute('BoundingBox'));
        if (bb) return tag + '|' + bb;
        var pos = normalizeNumList(el.getAttribute('p'));
        if (pos) return tag + '|' + pos;
        return null;
    }

    function collectSelectedInfo(selectionCdxml) {
        var selDoc = parseXml(selectionCdxml);
        var byId = Object.create(null);
        var idCount = 0;
        var fps = new Set();
        var pages = selDoc.getElementsByTagName('page');
        for (var p = 0; p < pages.length; p++) {
            var pageNodeMap = buildNodeCoordMap(pages[p]);
            var all = pages[p].getElementsByTagName('*');
            for (var i = 0; i < all.length; i++) {
                var el = all[i];
                if (!COLORABLE_TAGS.has(el.tagName)) continue;
                var id = el.getAttribute('id');
                var fp = getGeometricFingerprint(el, pageNodeMap);
                if (fp) {
                    fps.add(fp);
                }
                if (id && !byId[id]) {
                    byId[id] = { tagName: el.tagName, fp: fp };
                    idCount++;
                }
            }
        }
        return { byId: byId, idCount: idCount, fps: fps };
    }

    function recolorElement(el, colorIndexStr) {
        el.setAttribute('color', colorIndexStr);
        // Also update text runs <s> inside <t> or <n>
        var spans = el.getElementsByTagName('s');
        for (var s = 0; s < spans.length; s++) {
            spans[s].setAttribute('color', colorIndexStr);
        }
    }

    function findMatchedElements(doc, selectionCdxml) {
        var selInfo = collectSelectedInfo(selectionCdxml);
        var matched = [];
        var matchMode = 'none';

        if (selInfo.idCount > 0) {
            var idCollision = false;
            var pages = doc.getElementsByTagName('page');
            for (var p = 0; p < pages.length && !idCollision; p++) {
                var pageNodeMap = buildNodeCoordMap(pages[p]);
                var all = pages[p].getElementsByTagName('*');
                for (var i = 0; i < all.length; i++) {
                    var el = all[i];
                    var id = el.getAttribute('id');
                    if (id && selInfo.byId[id] && COLORABLE_TAGS.has(el.tagName)) {
                        var expected = selInfo.byId[id];
                        if (el.tagName !== expected.tagName) {
                            idCollision = true;
                            break;
                        }
                        if (expected.fp) {
                            var docFp = getGeometricFingerprint(el, pageNodeMap);
                            if (docFp && docFp !== expected.fp) {
                                idCollision = true;
                                break;
                            }
                        }
                        matched.push(el);
                    }
                }
            }
            if (idCollision) {
                matched = [];
            } else if (matched.length > 0) {
                matchMode = 'id';
            }
        }

        // Geometric fallback if ChemDraw re-numbered element IDs in selection.getCDXML()
        if (matched.length === 0 && selInfo.fps.size > 0) {
            var docPages = doc.getElementsByTagName('page');
            for (var dp = 0; dp < docPages.length; dp++) {
                var docPageNodeMap = buildNodeCoordMap(docPages[dp]);
                var docAll = docPages[dp].getElementsByTagName('*');
                for (var j = 0; j < docAll.length; j++) {
                    var docEl = docAll[j];
                    if (COLORABLE_TAGS.has(docEl.tagName)) {
                        var fpDoc = getGeometricFingerprint(docEl, docPageNodeMap);
                        if (fpDoc && selInfo.fps.has(fpDoc)) {
                            matched.push(docEl);
                        }
                    }
                }
            }
            if (matched.length > 0) {
                matchMode = 'geometry';
            }
        }

        return {
            elements: matched,
            selectedIdCount: selInfo.idCount,
            matchMode: matchMode
        };
    }

    function applyColorToSelection(docCdxml, selectionCdxml, rgb) {
        var doc = parseXml(docCdxml);
        var colorTable = ensureColorTableElement(doc);
        var colorEntry = addOrFindColorInTable(doc, colorTable, rgb);
        var colorIndexStr = String(colorEntry.index);

        var found = findMatchedElements(doc, selectionCdxml);
        for (var i = 0; i < found.elements.length; i++) {
            recolorElement(found.elements[i], colorIndexStr);
        }

        return {
            cdxml: serializeXml(doc, docCdxml),
            colorIndex: colorEntry.index,
            added: colorEntry.added,
            recoloredCount: found.elements.length,
            selectedIdCount: found.selectedIdCount,
            matchMode: found.matchMode
        };
    }

    function applyHighlightToSelection(docCdxml, selectionCdxml, rgb) {
        var doc = parseXml(docCdxml);
        var colorTable = ensureColorTableElement(doc);
        var colorEntry = addOrFindColorInTable(doc, colorTable, rgb);
        var colorIndexStr = String(colorEntry.index);

        var found = findMatchedElements(doc, selectionCdxml);
        for (var i = 0; i < found.elements.length; i++) {
            found.elements[i].setAttribute('highlightColor', colorIndexStr);
        }

        return {
            cdxml: serializeXml(doc, docCdxml),
            colorIndex: colorEntry.index,
            added: colorEntry.added,
            highlightedCount: found.elements.length,
            selectedIdCount: found.selectedIdCount,
            matchMode: found.matchMode
        };
    }

    function removeHighlightFromSelection(docCdxml, selectionCdxml) {
        var doc = parseXml(docCdxml);
        var found = findMatchedElements(doc, selectionCdxml);
        var removedCount = 0;
        for (var i = 0; i < found.elements.length; i++) {
            if (found.elements[i].hasAttribute('highlightColor')) {
                found.elements[i].removeAttribute('highlightColor');
                removedCount++;
            }
        }
        return {
            cdxml: serializeXml(doc, docCdxml),
            removedCount: removedCount,
            matchedCount: found.elements.length
        };
    }

    function getMaxNumericId(doc) {
        var maxId = 1000;
        var all = doc.getElementsByTagName('*');
        for (var i = 0; i < all.length; i++) {
            var idAttr = all[i].getAttribute('id');
            if (idAttr) {
                var n = parseInt(idAttr, 10);
                if (!Number.isNaN(n) && n > maxId) {
                    maxId = n;
                }
            }
        }
        return maxId;
    }

    // BFS shortest cycle containing `edge` in `adj` (excluding `edge` itself)
    function findShortestCycleForBond(edge, adj, maxLen) {
        var start = edge.b;
        var target = edge.e;
        var queue = [{ node: start, bonds: [] }];
        var visited = new Set([start]);

        while (queue.length > 0) {
            var cur = queue.shift();
            if (cur.bonds.length >= maxLen - 1) {
                continue;
            }
            var neighbors = adj[cur.node] || [];
            for (var i = 0; i < neighbors.length; i++) {
                var step = neighbors[i];
                if (step.bondId === edge.id) continue;
                if (step.to === target) {
                    return [edge.id].concat(cur.bonds, [step.bondId]);
                }
                if (!visited.has(step.to)) {
                    visited.add(step.to);
                    queue.push({
                        node: step.to,
                        bonds: cur.bonds.concat([step.bondId])
                    });
                }
            }
        }
        return null;
    }

    function buildBondAdjacency(bonds) {
        var adj = Object.create(null);
        for (var i = 0; i < bonds.length; i++) {
            var e = bonds[i];
            if (!adj[e.b]) adj[e.b] = [];
            if (!adj[e.e]) adj[e.e] = [];
            adj[e.b].push({ to: e.e, bondId: e.id });
            adj[e.e].push({ to: e.b, bondId: e.id });
        }
        return adj;
    }

    function canonicalBondKey(bondIds) {
        return bondIds.slice().sort().join(' ');
    }

    function collectDirectBonds(fragment) {
        var bonds = [];
        for (var i = 0; i < fragment.childNodes.length; i++) {
            var child = fragment.childNodes[i];
            if (child.nodeType === 1 && child.tagName === 'b') {
                var id = child.getAttribute('id');
                var b = child.getAttribute('B');
                var e = child.getAttribute('E');
                if (id && b && e) {
                    bonds.push({ id: id, b: b, e: e, el: child });
                }
            }
        }
        return bonds;
    }

    function findSelectedRingsInFragment(fragment, selectedNodeIds, selectedBondIds) {
        var allBonds = collectDirectBonds(fragment);
        if (allBonds.length < 3) return [];

        // Bonds directly selected OR connecting two selected atoms
        var subBonds = allBonds.filter(function (edge) {
            return selectedBondIds.has(edge.id) ||
                (selectedNodeIds.has(edge.b) && selectedNodeIds.has(edge.e));
        });
        if (subBonds.length === 0) return [];

        var ringsByKey = Object.create(null);
        var rings = [];

        // 1. Find minimal cycles purely inside the selected subgraph
        var subAdj = buildBondAdjacency(subBonds);
        for (var i = 0; i < subBonds.length; i++) {
            var cyc = findShortestCycleForBond(subBonds[i], subAdj, 20);
            if (cyc && cyc.length >= 3) {
                var key = canonicalBondKey(cyc);
                if (!ringsByKey[key]) {
                    ringsByKey[key] = true;
                    rings.push(cyc);
                }
            }
        }

        // 2. Fallback: if user clicked 1+ ring bonds without selecting the full ring,
        // find the smallest ring in the full fragment containing each selected bond.
        if (rings.length === 0) {
            var fullAdj = buildBondAdjacency(allBonds);
            for (var j = 0; j < subBonds.length; j++) {
                var fullCyc = findShortestCycleForBond(subBonds[j], fullAdj, 12);
                if (fullCyc && fullCyc.length >= 3) {
                    var fKey = canonicalBondKey(fullCyc);
                    if (!ringsByKey[fKey]) {
                        ringsByKey[fKey] = true;
                        rings.push(fullCyc);
                    }
                }
            }
        }

        return rings;
    }

    function applyRingFillToSelection(docCdxml, selectionCdxml, rgb) {
        var doc = parseXml(docCdxml);
        var colorTable = ensureColorTableElement(doc);
        var colorEntry = addOrFindColorInTable(doc, colorTable, rgb);
        var colorIndexStr = String(colorEntry.index);

        var found = findMatchedElements(doc, selectionCdxml);
        var selectedNodeIds = new Set();
        var selectedBondIds = new Set();
        for (var i = 0; i < found.elements.length; i++) {
            var el = found.elements[i];
            var id = el.getAttribute('id');
            if (!id) continue;
            if (el.tagName === 'n') selectedNodeIds.add(id);
            else if (el.tagName === 'b') selectedBondIds.add(id);
        }

        var nextId = getMaxNumericId(doc) + 1;
        var filledCount = 0;
        var fragments = doc.getElementsByTagName('fragment');

        for (var f = 0; f < fragments.length; f++) {
            var frag = fragments[f];
            var rings = findSelectedRingsInFragment(frag, selectedNodeIds, selectedBondIds);
            if (rings.length === 0) continue;

            // Index existing <ColoredMolecularArea> children by canonical BasisObjects key
            var existingAreas = Object.create(null);
            for (var c = 0; c < frag.childNodes.length; c++) {
                var ch = frag.childNodes[c];
                if (ch.nodeType === 1 && ch.tagName === 'ColoredMolecularArea') {
                    var bo = normalizeAttr(ch.getAttribute('BasisObjects'));
                    if (bo) {
                        existingAreas[canonicalBondKey(bo.split(' '))] = ch;
                    }
                }
            }

            for (var r = 0; r < rings.length; r++) {
                var ringBonds = rings[r];
                var rKey = canonicalBondKey(ringBonds);
                if (existingAreas[rKey]) {
                    existingAreas[rKey].setAttribute('bgcolor', colorIndexStr);
                } else {
                    var area = doc.createElement('ColoredMolecularArea');
                    area.setAttribute('id', String(nextId++));
                    area.setAttribute('bgcolor', colorIndexStr);
                    area.setAttribute('BasisObjects', ringBonds.join(' '));
                    frag.appendChild(area);
                }
                filledCount++;
            }
        }

        return {
            cdxml: serializeXml(doc, docCdxml),
            colorIndex: colorEntry.index,
            added: colorEntry.added,
            filledCount: filledCount,
            selectedIdCount: found.selectedIdCount,
            matchMode: found.matchMode
        };
    }

    function removeRingFillFromSelection(docCdxml, selectionCdxml) {
        var doc = parseXml(docCdxml);
        var found = findMatchedElements(doc, selectionCdxml);
        var selectedNodeIds = new Set();
        var selectedBondIds = new Set();
        for (var i = 0; i < found.elements.length; i++) {
            var el = found.elements[i];
            var id = el.getAttribute('id');
            if (!id) continue;
            if (el.tagName === 'n') selectedNodeIds.add(id);
            else if (el.tagName === 'b') selectedBondIds.add(id);
        }

        var removedCount = 0;
        var fragments = doc.getElementsByTagName('fragment');
        for (var f = 0; f < fragments.length; f++) {
            var frag = fragments[f];
            var fragBonds = collectDirectBonds(frag);
            var activeBondIds = new Set(selectedBondIds);
            for (var b = 0; b < fragBonds.length; b++) {
                if (selectedNodeIds.has(fragBonds[b].b) && selectedNodeIds.has(fragBonds[b].e)) {
                    activeBondIds.add(fragBonds[b].id);
                }
            }
            if (activeBondIds.size === 0) continue;

            var fullMatches = [];
            var partialMatches = [];
            for (var c = 0; c < frag.childNodes.length; c++) {
                var ch = frag.childNodes[c];
                if (ch.nodeType === 1 && ch.tagName === 'ColoredMolecularArea') {
                    var bo = normalizeAttr(ch.getAttribute('BasisObjects'));
                    var ids = bo ? bo.split(' ') : [];
                    if (ids.length === 0) continue;
                    var allContained = ids.every(function (bid) { return activeBondIds.has(bid); });
                    if (allContained) {
                        fullMatches.push(ch);
                    } else if (ids.some(function (bid) { return activeBondIds.has(bid); })) {
                        partialMatches.push(ch);
                    }
                }
            }
            var toRemove = fullMatches.length > 0 ? fullMatches : partialMatches;
            for (var r = 0; r < toRemove.length; r++) {
                frag.removeChild(toRemove[r]);
                removedCount++;
            }
        }

        return {
            cdxml: serializeXml(doc, docCdxml),
            removedCount: removedCount
        };
    }

    return {
        STANDARD_COLORS: STANDARD_COLORS,
        EMPTY_PAGE_CDXML: EMPTY_PAGE_CDXML,
        parseColorTable: parseColorTable,
        ensureColorInDocument: ensureColorInDocument,
        ensureColorsInDocument: ensureColorsInDocument,
        buildColorTableOnlyCdxml: buildColorTableOnlyCdxml,
        collectSelectedIds: collectSelectedIds,
        applyColorToSelection: applyColorToSelection,
        applyHighlightToSelection: applyHighlightToSelection,
        removeHighlightFromSelection: removeHighlightFromSelection,
        applyRingFillToSelection: applyRingFillToSelection,
        removeRingFillFromSelection: removeRingFillFromSelection
    };
});
