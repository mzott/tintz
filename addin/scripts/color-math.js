/* global module */
(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    } else {
        root.ColorMath = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    function clamp(val, min, max) {
        if (typeof val !== 'number' || Number.isNaN(val)) {
            return min;
        }
        return Math.min(max, Math.max(min, val));
    }

    function clampByte(val) {
        return Math.round(clamp(Number(val), 0, 255));
    }

    function rgbToHex(r, g, b) {
        const rr = clampByte(r).toString(16).padStart(2, '0');
        const gg = clampByte(g).toString(16).padStart(2, '0');
        const bb = clampByte(b).toString(16).padStart(2, '0');
        return ('#' + rr + gg + bb).toUpperCase();
    }

    function parseHex(input) {
        if (typeof input !== 'string') {
            return null;
        }
        const cleaned = input.trim().replace(/^#/, '');
        if (/^[0-9a-fA-F]{3}$/.test(cleaned)) {
            return {
                r: parseInt(cleaned[0] + cleaned[0], 16),
                g: parseInt(cleaned[1] + cleaned[1], 16),
                b: parseInt(cleaned[2] + cleaned[2], 16)
            };
        }
        if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
            return {
                r: parseInt(cleaned.slice(0, 2), 16),
                g: parseInt(cleaned.slice(2, 4), 16),
                b: parseInt(cleaned.slice(4, 6), 16)
            };
        }
        return null;
    }

    function rgbToHsv(r, g, b) {
        const rn = clampByte(r) / 255;
        const gn = clampByte(g) / 255;
        const bn = clampByte(b) / 255;
        const max = Math.max(rn, gn, bn);
        const min = Math.min(rn, gn, bn);
        const d = max - min;

        let h = 0;
        if (d !== 0) {
            if (max === rn) {
                h = ((gn - bn) / d) % 6;
            } else if (max === gn) {
                h = (bn - rn) / d + 2;
            } else {
                h = (rn - gn) / d + 4;
            }
            h *= 60;
            if (h < 0) {
                h += 360;
            }
        }

        const s = max === 0 ? 0 : (d / max) * 100;
        const v = max * 100;
        return {
            h: Math.round(h * 100) / 100,
            s: Math.round(s * 100) / 100,
            v: Math.round(v * 100) / 100
        };
    }

    function hsvToRgb(h, s, v) {
        const hNum = Number(h);
        const hh = Number.isFinite(hNum) ? (((hNum % 360) + 360) % 360) : 0;
        const ss = clamp(Number(s), 0, 100) / 100;
        const vv = clamp(Number(v), 0, 100) / 100;

        const c = vv * ss;
        const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
        const m = vv - c;

        let r1 = 0, g1 = 0, b1 = 0;
        if (hh < 60) {
            r1 = c; g1 = x; b1 = 0;
        } else if (hh < 120) {
            r1 = x; g1 = c; b1 = 0;
        } else if (hh < 180) {
            r1 = 0; g1 = c; b1 = x;
        } else if (hh < 240) {
            r1 = 0; g1 = x; b1 = c;
        } else if (hh < 300) {
            r1 = x; g1 = 0; b1 = c;
        } else {
            r1 = c; g1 = 0; b1 = x;
        }

        return {
            r: Math.round((r1 + m) * 255),
            g: Math.round((g1 + m) * 255),
            b: Math.round((b1 + m) * 255)
        };
    }

    function rgbToHsl(r, g, b) {
        const rn = clampByte(r) / 255;
        const gn = clampByte(g) / 255;
        const bn = clampByte(b) / 255;
        const max = Math.max(rn, gn, bn);
        const min = Math.min(rn, gn, bn);
        const d = max - min;
        const l = (max + min) / 2;

        let h = 0;
        let s = 0;
        if (d !== 0) {
            s = d / (1 - Math.abs(2 * l - 1));
            if (max === rn) {
                h = ((gn - bn) / d) % 6;
            } else if (max === gn) {
                h = (bn - rn) / d + 2;
            } else {
                h = (rn - gn) / d + 4;
            }
            h *= 60;
            if (h < 0) {
                h += 360;
            }
        }

        return {
            h: Math.round(h),
            s: Math.round(s * 100),
            l: Math.round(l * 100)
        };
    }

    function hslToRgb(h, s, l) {
        const hNum = Number(h);
        const hh = Number.isFinite(hNum) ? (((hNum % 360) + 360) % 360) : 0;
        const ss = clamp(Number(s), 0, 100) / 100;
        const ll = clamp(Number(l), 0, 100) / 100;

        const c = (1 - Math.abs(2 * ll - 1)) * ss;
        const x = c * (1 - Math.abs(((hh / 60) % 2) - 1));
        const m = ll - c / 2;

        let r1 = 0, g1 = 0, b1 = 0;
        if (hh < 60) {
            r1 = c; g1 = x; b1 = 0;
        } else if (hh < 120) {
            r1 = x; g1 = c; b1 = 0;
        } else if (hh < 180) {
            r1 = 0; g1 = c; b1 = x;
        } else if (hh < 240) {
            r1 = 0; g1 = x; b1 = c;
        } else if (hh < 300) {
            r1 = x; g1 = 0; b1 = c;
        } else {
            r1 = c; g1 = 0; b1 = x;
        }

        return {
            r: Math.round((r1 + m) * 255),
            g: Math.round((g1 + m) * 255),
            b: Math.round((b1 + m) * 255)
        };
    }

    function rgbToCmyk(r, g, b) {
        const rn = clampByte(r) / 255;
        const gn = clampByte(g) / 255;
        const bn = clampByte(b) / 255;
        const k = 1 - Math.max(rn, gn, bn);
        if (k >= 1) {
            return { c: 0, m: 0, y: 0, k: 100 };
        }
        const c = (1 - rn - k) / (1 - k);
        const m = (1 - gn - k) / (1 - k);
        const y = (1 - bn - k) / (1 - k);
        return {
            c: Math.round(c * 100),
            m: Math.round(m * 100),
            y: Math.round(y * 100),
            k: Math.round(k * 100)
        };
    }

    function cmykToRgb(c, m, y, k) {
        const cn = clamp(Number(c), 0, 100) / 100;
        const mn = clamp(Number(m), 0, 100) / 100;
        const yn = clamp(Number(y), 0, 100) / 100;
        const kn = clamp(Number(k), 0, 100) / 100;
        return {
            r: Math.round(255 * (1 - cn) * (1 - kn)),
            g: Math.round(255 * (1 - mn) * (1 - kn)),
            b: Math.round(255 * (1 - yn) * (1 - kn))
        };
    }

    function rgbToCdxmlFloat(byteVal) {
        const b = clampByte(byteVal);
        if (b === 0) return '0';
        if (b === 255) return '1';
        // ChemDraw truncates floor(float * 255) when reading CDXML colors, so rounding down
        // (e.g. 136/255 -> 0.5333 -> 135.9915 -> 135) shifts ~half of all RGB channels by -1.
        // Ceiling to 4 decimals guarantees exact 256-of-256 lossless round-trip in ChemDraw.
        return String(Math.ceil((b / 255) * 10000) / 10000);
    }

    function cdxmlFloatToByte(attrVal) {
        const num = parseFloat(attrVal);
        if (Number.isNaN(num)) {
            return 0;
        }
        return clampByte(Math.round(clamp(num, 0, 1) * 255));
    }

    function contrastTextColor(r, g, b) {
        // Relative luminance (WCAG)
        const toLinear = function (c) {
            const s = clampByte(c) / 255;
            return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
        };
        const lum = 0.2126 * toLinear(r) + 0.7152 * toLinear(g) + 0.0722 * toLinear(b);
        return lum > 0.36 ? '#111827' : '#FFFFFF';
    }

    return {
        clamp: clamp,
        clampByte: clampByte,
        rgbToHex: rgbToHex,
        parseHex: parseHex,
        rgbToHsv: rgbToHsv,
        hsvToRgb: hsvToRgb,
        rgbToHsl: rgbToHsl,
        hslToRgb: hslToRgb,
        rgbToCmyk: rgbToCmyk,
        cmykToRgb: cmykToRgb,
        rgbToCdxmlFloat: rgbToCdxmlFloat,
        cdxmlFloatToByte: cdxmlFloatToByte,
        contrastTextColor: contrastTextColor
    };
});
