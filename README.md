<p align="center">
  <img src="assets/tintz-logo.svg" alt="tintZ logo" width="420">
</p>

# tintZ — Color Picker & Eyedropper Add-in for ChemDraw (Windows)

A macOS-style floating **Color Picker, Screen Eyedropper, and Palette Manager** Add-in for ChemDraw on Windows (tested with ChemDraw 23.1.2 / WebView2). Works natively inside a running ChemDraw session without modifying or binary-patching any ChemDraw files.

<p align="center">
  <img src="demo/chemdraw_color_picker_demo.gif" alt="tintZ Demo on 20-iso-veratramine" width="900">
</p>

## Why tintZ? (3 Windows ChemDraw Pain Points Solved)

1. **No native Windows screen eyedropper:** Unlike ChemDraw on macOS (which inherits the Apple `NSColorPanel` magnifying-glass eyedropper), Windows ChemDraw relies on the legacy Windows color dialog with no screen sampler. `tintZ` adds **Pick Screen Color** with a native **12x pixel-magnifier loupe** (`ChemDrawScreenEyedropper.exe`) to sample any pixel from slides, PDFs, figures, or ChemDraw itself.
2. **Native Ring Fill & Highlight limited to one custom color:** ChemDraw's built-in Ring Fill and Highlight menus restrict you to fixed swatches plus a single transient custom slot. `tintZ` writes directly to your active document's CDXML `<colortable>` and applies **unlimited custom Ring Fills and Atom/Bond Highlights** live to your current selection.
3. **Custom palettes disappearing on Windows:** Custom colors in Windows ChemDraw are scoped per document or easily lost across sessions. `tintZ` saves **My Saved Swatches** persistently across ChemDraw sessions, includes one-click colorblind-safe scientific palettes (Paul Tol Medium-Contrast, Okabe-Ito, Publication Accents), and syncs your full palette into ChemDraw's **Colors** menu via **Add All to Doc**.

## Features
- **12x Windows Screen Eyedropper (`Pick Screen Color`)**: Sample any pixel anywhere on screen with a zoomed reticle, live Hex/RGB readout, and zero external runtime dependencies.
- **Full Color Space Editing**: Interactive 2D Saturation/Value spectrum + Hue slider, live Hex (`#RRGGBB` / `#RGB`) with one-click copy, plus synchronized **RGB**, **HSL**, and **CMYK** sliders and numeric inputs.
- **Unlimited Custom Ring Fills & Atom/Bond Highlights**: Apply any custom color to selected rings (**Ring Fill**) or selected atoms/bonds (**Highlight**), with one-click clear buttons.
- **Apply to Selection & Add to Custom Colors**: Recolor selected atoms, bonds, labels, arrows, and graphics while keeping ChemDraw's `<colortable>` deduplicated and synced.
- **Non-Modal Floating Panel**: Docks or floats alongside your ChemDraw canvas (`isModalDialog: false`) and tracks selection counts live.
- **Persistent Saved Swatches & Scientific Palettes**: Persistent `localStorage` swatches plus one-click **Paul Tol Medium-Contrast**, **Okabe-Ito (Colorblind-Safe)**, and **Publication Accents** palettes.

## Installation
Run the included PowerShell installer:
```powershell
.\install.ps1
```
Restart ChemDraw, then launch **Add-ins -> Color Picker** (or click the **Color Picker** icon on the **Add-ins** toolbar).

> **Note:** Inside ChemDraw, the installed Add-in menu item and toolbar icon intentionally remain **`Color Picker`** (`addin/chemdraw-addin-metadata.json`).

## Uninstall
```powershell
.\uninstall.ps1
```
(Or remove it via **Add-ins -> Add-in Manager...** inside ChemDraw.)

## License
[MIT License](LICENSE) — Copyright (c) 2026 Michael Zott
