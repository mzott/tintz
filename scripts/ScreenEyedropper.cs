using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Globalization;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Windows.Forms;
using Microsoft.Win32;

namespace ChemDrawColorPicker
{
    internal static class NativeMethods
    {
        // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = (DPI_AWARENESS_CONTEXT)-4
        internal static readonly IntPtr DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = new IntPtr(-4);

        internal const int GWL_STYLE = -16;
        internal const int WS_HSCROLL = 0x00100000;
        internal const int WS_VSCROLL = 0x00200000;
        internal const int SBS_VERT = 0x0001;
        internal const int SBS_SIZEBOX = 0x0008;
        internal const int SBS_SIZEGRIP = 0x0010;

        internal const int SB_HORZ = 0;
        internal const int SB_VERT = 1;
        internal const int SB_CTL = 2;

        internal const uint SIF_RANGE = 0x0001;
        internal const uint SIF_PAGE = 0x0002;
        internal const uint SIF_POS = 0x0004;
        internal const uint SIF_TRACKPOS = 0x0010;
        internal const uint SIF_ALL = SIF_RANGE | SIF_PAGE | SIF_POS | SIF_TRACKPOS;

        internal const uint WM_HSCROLL = 0x0114;
        internal const uint WM_VSCROLL = 0x0115;
        internal const uint WM_MDIGETACTIVE = 0x0229;

        internal const int SB_LINEDOWN = 1;
        internal const int SB_PAGEDOWN = 3;
        internal const int SB_THUMBPOSITION = 4;
        internal const int SB_TOP = 6;
        internal const int SB_ENDSCROLL = 8;

        internal const uint RDW_INVALIDATE = 0x0001;
        internal const uint RDW_ALLCHILDREN = 0x0080;
        internal const uint RDW_UPDATENOW = 0x0100;

        internal delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);

        [StructLayout(LayoutKind.Sequential)]
        internal struct SCROLLINFO
        {
            public uint cbSize;
            public uint fMask;
            public int nMin;
            public int nMax;
            public uint nPage;
            public int nPos;
            public int nTrackPos;
        }

        [StructLayout(LayoutKind.Sequential)]
        internal struct RECT
        {
            public int Left;
            public int Top;
            public int Right;
            public int Bottom;
        }

        [DllImport("user32.dll")]
        internal static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

        [DllImport("user32.dll")]
        internal static extern bool SetProcessDPIAware();

        [DllImport("user32.dll")]
        internal static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        internal static extern bool EnumChildWindows(IntPtr hWndParent, EnumWindowsProc lpEnumFunc, IntPtr lParam);

        [DllImport("user32.dll")]
        internal static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);

        [DllImport("user32.dll", CharSet = CharSet.Auto)]
        internal static extern int GetClassName(IntPtr hWnd, StringBuilder lpClassName, int nMaxCount);

        [DllImport("user32.dll")]
        internal static extern int GetWindowLong(IntPtr hWnd, int nIndex);

        [DllImport("user32.dll")]
        internal static extern bool IsWindowVisible(IntPtr hWnd);

        [DllImport("user32.dll")]
        internal static extern bool IsWindow(IntPtr hWnd);

        [DllImport("user32.dll")]
        internal static extern IntPtr GetParent(IntPtr hWnd);

        [DllImport("user32.dll")]
        internal static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);

        [DllImport("user32.dll")]
        internal static extern IntPtr SendMessage(IntPtr hWnd, uint Msg, IntPtr wParam, IntPtr lParam);

        [DllImport("user32.dll")]
        internal static extern bool GetScrollInfo(IntPtr hwnd, int fnBar, ref SCROLLINFO lpsi);

        [DllImport("user32.dll")]
        internal static extern int SetScrollInfo(IntPtr hwnd, int fnBar, ref SCROLLINFO lpsi, bool fRedraw);

        [DllImport("user32.dll")]
        internal static extern bool RedrawWindow(IntPtr hWnd, IntPtr lprcUpdate, IntPtr hrgnUpdate, uint flags);

        internal static IntPtr MakeWParam(int low, int high)
        {
            uint lo = (uint)(low & 0xFFFF);
            uint hi = (uint)(high & 0xFFFF);
            return new IntPtr(unchecked((int)((hi << 16) | lo)));
        }

        internal static void EnableBestDpiAwareness()
        {
            try
            {
                if (SetProcessDpiAwarenessContext(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2))
                    return;
            }
            catch { }
            try { SetProcessDPIAware(); } catch { }
        }
    }

    internal struct ScrollSnapshot
    {
        public IntPtr Hwnd;
        public int Vx;
        public int Vy;
        public IntPtr VScrollCtl;
        public IntPtr HScrollCtl;
    }

    internal static class ScrollHelper
    {
        private static string GetClass(IntPtr hwnd)
        {
            StringBuilder sb = new StringBuilder(128);
            NativeMethods.GetClassName(hwnd, sb, sb.Capacity);
            return sb.ToString();
        }

        private static bool TryGetScrollInfo(IntPtr hwnd, int bar, out NativeMethods.SCROLLINFO si)
        {
            si = new NativeMethods.SCROLLINFO();
            si.cbSize = (uint)Marshal.SizeOf(typeof(NativeMethods.SCROLLINFO));
            si.fMask = NativeMethods.SIF_ALL;
            return NativeMethods.GetScrollInfo(hwnd, bar, ref si);
        }

        private static long GetWindowArea(IntPtr hwnd)
        {
            NativeMethods.RECT r;
            if (!NativeMethods.GetWindowRect(hwnd, out r))
                return 0;
            long w = Math.Max(0, r.Right - r.Left);
            long h = Math.Max(0, r.Bottom - r.Top);
            return w * h;
        }

        internal static bool IsChemDrawWindow(IntPtr hwnd)
        {
            if (hwnd == IntPtr.Zero || !NativeMethods.IsWindow(hwnd))
                return false;
            try
            {
                uint pid;
                NativeMethods.GetWindowThreadProcessId(hwnd, out pid);
                if (pid == 0) return false;
                using (Process proc = Process.GetProcessById((int)pid))
                {
                    return proc.ProcessName.IndexOf("ChemDraw", StringComparison.OrdinalIgnoreCase) >= 0;
                }
            }
            catch
            {
                return false;
            }
        }

        private static ScrollSnapshot ScanSubtreeForScroll(IntPtr searchRoot)
        {
            ScrollSnapshot snap = new ScrollSnapshot();
            List<IntPtr> candidates = new List<IntPtr>();
            candidates.Add(searchRoot);
            NativeMethods.EnumChildWindows(searchRoot, delegate(IntPtr ch, IntPtr lp)
            {
                if (NativeMethods.IsWindowVisible(ch))
                {
                    candidates.Add(ch);
                }
                return true;
            }, IntPtr.Zero);

            IntPtr bestCanvas = IntPtr.Zero;
            long bestArea = -1;
            int bestVx = 0, bestVy = 0;

            IntPtr foundVCtl = IntPtr.Zero;
            IntPtr foundHCtl = IntPtr.Zero;
            int ctlVx = 0, ctlVy = 0;

            foreach (IntPtr h in candidates)
            {
                string cls = GetClass(h);
                int style = NativeMethods.GetWindowLong(h, NativeMethods.GWL_STYLE);

                if (string.Equals(cls, "ScrollBar", StringComparison.OrdinalIgnoreCase))
                {
                    // Skip resize grip / sizebox controls
                    if ((style & (NativeMethods.SBS_SIZEBOX | NativeMethods.SBS_SIZEGRIP)) != 0)
                        continue;

                    NativeMethods.SCROLLINFO csi;
                    if (TryGetScrollInfo(h, NativeMethods.SB_CTL, out csi) && csi.nMax > csi.nMin)
                    {
                        if ((style & NativeMethods.SBS_VERT) != 0)
                        {
                            foundVCtl = h;
                            ctlVy = csi.nPos;
                        }
                        else
                        {
                            foundHCtl = h;
                            ctlVx = csi.nPos;
                        }
                    }
                    continue;
                }

                bool hasV = (style & NativeMethods.WS_VSCROLL) != 0;
                bool hasH = (style & NativeMethods.WS_HSCROLL) != 0;
                if (!hasV && !hasH)
                    continue;

                NativeMethods.SCROLLINFO vsi = default(NativeMethods.SCROLLINFO);
                NativeMethods.SCROLLINFO hsi = default(NativeMethods.SCROLLINFO);
                bool okV = hasV && TryGetScrollInfo(h, NativeMethods.SB_VERT, out vsi) && vsi.nMax > vsi.nMin;
                bool okH = hasH && TryGetScrollInfo(h, NativeMethods.SB_HORZ, out hsi) && hsi.nMax > hsi.nMin;
                if (!okV && !okH)
                    continue;

                long area = GetWindowArea(h);
                if (area > bestArea)
                {
                    bestArea = area;
                    bestCanvas = h;
                    bestVx = okH ? hsi.nPos : 0;
                    bestVy = okV ? vsi.nPos : 0;
                }
            }

            if (bestCanvas != IntPtr.Zero)
            {
                snap.Hwnd = bestCanvas;
                snap.Vx = bestVx;
                snap.Vy = bestVy;
                return snap;
            }

            if (foundVCtl != IntPtr.Zero || foundHCtl != IntPtr.Zero)
            {
                IntPtr owner = IntPtr.Zero;
                if (foundVCtl != IntPtr.Zero)
                    owner = NativeMethods.GetParent(foundVCtl);
                if (owner == IntPtr.Zero && foundHCtl != IntPtr.Zero)
                    owner = NativeMethods.GetParent(foundHCtl);
                snap.Hwnd = (owner != IntPtr.Zero) ? owner : searchRoot;
                snap.Vx = ctlVx;
                snap.Vy = ctlVy;
                snap.VScrollCtl = foundVCtl;
                snap.HScrollCtl = foundHCtl;
            }

            return snap;
        }

        internal static ScrollSnapshot CaptureForRoot(IntPtr rootHwnd)
        {
            if (rootHwnd == IntPtr.Zero || !NativeMethods.IsWindow(rootHwnd))
                return new ScrollSnapshot();

            // If this is an MDI frame, try the active MDI child document first
            IntPtr mdiClient = IntPtr.Zero;
            NativeMethods.EnumChildWindows(rootHwnd, delegate(IntPtr ch, IntPtr lp)
            {
                if (NativeMethods.IsWindowVisible(ch) &&
                    string.Equals(GetClass(ch), "MDIClient", StringComparison.OrdinalIgnoreCase))
                {
                    mdiClient = ch;
                    return false;
                }
                return true;
            }, IntPtr.Zero);

            if (mdiClient != IntPtr.Zero)
            {
                IntPtr activeChild = NativeMethods.SendMessage(mdiClient, NativeMethods.WM_MDIGETACTIVE, IntPtr.Zero, IntPtr.Zero);
                if (activeChild != IntPtr.Zero && NativeMethods.IsWindow(activeChild))
                {
                    ScrollSnapshot activeSnap = ScanSubtreeForScroll(activeChild);
                    if (activeSnap.Hwnd != IntPtr.Zero)
                        return activeSnap;
                }
            }

            // Fallback: scan full rootHwnd (covers ScrollBar controls that are siblings of MDIClient)
            return ScanSubtreeForScroll(rootHwnd);
        }

        internal static ScrollSnapshot CaptureActiveChemDrawScroll()
        {
            HashSet<uint> cdPids = new HashSet<uint>();
            try
            {
                foreach (Process p in Process.GetProcessesByName("ChemDraw"))
                {
                    cdPids.Add((uint)p.Id);
                }
            }
            catch { }

            if (cdPids.Count == 0)
                return new ScrollSnapshot();

            List<IntPtr> topWindows = new List<IntPtr>();
            NativeMethods.EnumWindows(delegate(IntPtr h, IntPtr lp)
            {
                uint pid;
                NativeMethods.GetWindowThreadProcessId(h, out pid);
                if (cdPids.Contains(pid) && NativeMethods.IsWindowVisible(h))
                {
                    topWindows.Add(h);
                }
                return true;
            }, IntPtr.Zero);

            foreach (IntPtr top in topWindows)
            {
                ScrollSnapshot snap = CaptureForRoot(top);
                if (snap.Hwnd != IntPtr.Zero)
                    return snap;
            }
            return new ScrollSnapshot();
        }

        private static void ApplyBarScroll(IntPtr targetHwnd, int bar, uint wmMsg, IntPtr ctlHwnd, int pos)
        {
            IntPtr scrollTarget = (bar == NativeMethods.SB_CTL && ctlHwnd != IntPtr.Zero) ? ctlHwnd : targetHwnd;
            NativeMethods.SCROLLINFO cur;
            int clamped = pos;
            if (TryGetScrollInfo(scrollTarget, bar, out cur) && cur.nMax > cur.nMin)
            {
                int maxAllowed = cur.nMax;
                if (cur.nPage > 0)
                {
                    maxAllowed = Math.Max(cur.nMin, cur.nMax - (int)cur.nPage + 1);
                }
                clamped = Math.Max(cur.nMin, Math.Min(maxAllowed, pos));
            }

            IntPtr lParam = (bar == NativeMethods.SB_CTL) ? ctlHwnd : IntPtr.Zero;

            // 1. Send WM_VSCROLL/WM_HSCROLL SB_THUMBPOSITION BEFORE SetScrollInfo so MFC CScrollView
            //    computes a non-zero (pos - curPos) delta instead of seeing y == yOrig.
            NativeMethods.SendMessage(targetHwnd, wmMsg, NativeMethods.MakeWParam(NativeMethods.SB_THUMBPOSITION, clamped), lParam);
            NativeMethods.SendMessage(targetHwnd, wmMsg, NativeMethods.MakeWParam(NativeMethods.SB_ENDSCROLL, 0), lParam);

            // 2. If MFC ignored HIWORD(wParam) (e.g., reading SIF_TRACKPOS == 0), step via SB_PAGEDOWN/SB_LINEDOWN
            NativeMethods.SCROLLINFO afterThumb;
            if (TryGetScrollInfo(scrollTarget, bar, out afterThumb) && afterThumb.nPos != clamped && clamped > afterThumb.nMin)
            {
                if (afterThumb.nPos > clamped)
                {
                    NativeMethods.SendMessage(targetHwnd, wmMsg, NativeMethods.MakeWParam(NativeMethods.SB_TOP, 0), lParam);
                    TryGetScrollInfo(scrollTarget, bar, out afterThumb);
                }
                int pageStep = (afterThumb.nPage > 1) ? (int)afterThumb.nPage : 50;
                for (int step = 0; step < 64 && afterThumb.nPos + pageStep <= clamped; step++)
                {
                    int prev = afterThumb.nPos;
                    NativeMethods.SendMessage(targetHwnd, wmMsg, NativeMethods.MakeWParam(NativeMethods.SB_PAGEDOWN, 0), lParam);
                    if (!TryGetScrollInfo(scrollTarget, bar, out afterThumb) || afterThumb.nPos <= prev)
                        break;
                }
                for (int step = 0; step < 64 && afterThumb.nPos < clamped; step++)
                {
                    int prev = afterThumb.nPos;
                    NativeMethods.SendMessage(targetHwnd, wmMsg, NativeMethods.MakeWParam(NativeMethods.SB_LINEDOWN, 0), lParam);
                    if (!TryGetScrollInfo(scrollTarget, bar, out afterThumb) || afterThumb.nPos <= prev)
                        break;
                }
                NativeMethods.SendMessage(targetHwnd, wmMsg, NativeMethods.MakeWParam(NativeMethods.SB_ENDSCROLL, 0), lParam);
            }

            // 3. Synchronize the visible scrollbar thumb position
            NativeMethods.SCROLLINFO si = new NativeMethods.SCROLLINFO();
            si.cbSize = (uint)Marshal.SizeOf(typeof(NativeMethods.SCROLLINFO));
            si.fMask = NativeMethods.SIF_POS;
            si.nPos = clamped;
            NativeMethods.SetScrollInfo(scrollTarget, bar, ref si, true);
        }

        internal static bool RestoreScroll(ScrollSnapshot snap)
        {
            if (snap.Hwnd == IntPtr.Zero || !NativeMethods.IsWindow(snap.Hwnd))
                return false;

            // Brief wait so ChemDraw finishes laying out newly pasted CDXML
            for (int attempt = 0; attempt < 4; attempt++)
            {
                if (attempt > 0)
                    Thread.Sleep(35);

                if (snap.VScrollCtl != IntPtr.Zero || snap.HScrollCtl != IntPtr.Zero)
                {
                    IntPtr vOwner = (snap.VScrollCtl != IntPtr.Zero && NativeMethods.IsWindow(snap.VScrollCtl))
                        ? NativeMethods.GetParent(snap.VScrollCtl) : IntPtr.Zero;
                    IntPtr hOwner = (snap.HScrollCtl != IntPtr.Zero && NativeMethods.IsWindow(snap.HScrollCtl))
                        ? NativeMethods.GetParent(snap.HScrollCtl) : IntPtr.Zero;
                    if (vOwner == IntPtr.Zero) vOwner = snap.Hwnd;
                    if (hOwner == IntPtr.Zero) hOwner = snap.Hwnd;

                    if (snap.VScrollCtl != IntPtr.Zero && NativeMethods.IsWindow(snap.VScrollCtl))
                        ApplyBarScroll(vOwner, NativeMethods.SB_CTL, NativeMethods.WM_VSCROLL, snap.VScrollCtl, snap.Vy);
                    if (snap.HScrollCtl != IntPtr.Zero && NativeMethods.IsWindow(snap.HScrollCtl))
                        ApplyBarScroll(hOwner, NativeMethods.SB_CTL, NativeMethods.WM_HSCROLL, snap.HScrollCtl, snap.Vx);

                    NativeMethods.RedrawWindow(vOwner, IntPtr.Zero, IntPtr.Zero,
                        NativeMethods.RDW_INVALIDATE | NativeMethods.RDW_UPDATENOW | NativeMethods.RDW_ALLCHILDREN);
                    if (hOwner != vOwner && hOwner != IntPtr.Zero)
                    {
                        NativeMethods.RedrawWindow(hOwner, IntPtr.Zero, IntPtr.Zero,
                            NativeMethods.RDW_INVALIDATE | NativeMethods.RDW_UPDATENOW | NativeMethods.RDW_ALLCHILDREN);
                    }

                    // Wait briefly and verify ChemDraw didn't reset the ScrollBar back during async layout
                    if (attempt == 0 && (snap.Vy != 0 || snap.Vx != 0))
                    {
                        Thread.Sleep(110);
                        NativeMethods.SCROLLINFO checkV, checkH;
                        bool vReset = snap.Vy != 0 && snap.VScrollCtl != IntPtr.Zero &&
                            TryGetScrollInfo(snap.VScrollCtl, NativeMethods.SB_CTL, out checkV) &&
                            checkV.nPos != snap.Vy;
                        bool hReset = snap.Vx != 0 && snap.HScrollCtl != IntPtr.Zero &&
                            TryGetScrollInfo(snap.HScrollCtl, NativeMethods.SB_CTL, out checkH) &&
                            checkH.nPos != snap.Vx;
                        if (vReset || hReset)
                        {
                            continue;
                        }
                    }
                    return true;
                }

                NativeMethods.SCROLLINFO vsi;
                NativeMethods.SCROLLINFO hsi;
                bool hasVRange = TryGetScrollInfo(snap.Hwnd, NativeMethods.SB_VERT, out vsi) && vsi.nMax > vsi.nMin;
                bool hasHRange = TryGetScrollInfo(snap.Hwnd, NativeMethods.SB_HORZ, out hsi) && hsi.nMax > hsi.nMin;
                if (!hasVRange && !hasHRange && attempt < 3)
                    continue;

                if (hasVRange)
                    ApplyBarScroll(snap.Hwnd, NativeMethods.SB_VERT, NativeMethods.WM_VSCROLL, IntPtr.Zero, snap.Vy);
                if (hasHRange)
                    ApplyBarScroll(snap.Hwnd, NativeMethods.SB_HORZ, NativeMethods.WM_HSCROLL, IntPtr.Zero, snap.Vx);

                NativeMethods.RedrawWindow(snap.Hwnd, IntPtr.Zero, IntPtr.Zero,
                    NativeMethods.RDW_INVALIDATE | NativeMethods.RDW_UPDATENOW | NativeMethods.RDW_ALLCHILDREN);
                return true;
            }
            return false;
        }
    }

    internal sealed class EyedropperForm : Form
    {
        private readonly Bitmap _screenBitmap;
        private readonly Rectangle _virtualBounds;
        private Point _cursorLocal;
        private Color _currentColor = Color.Black;

        public Color? PickedColor { get; private set; }

        public EyedropperForm(Bitmap screenBitmap, Rectangle virtualBounds)
        {
            _screenBitmap = screenBitmap;
            _virtualBounds = virtualBounds;

            AutoScaleMode = AutoScaleMode.None;
            FormBorderStyle = FormBorderStyle.None;
            StartPosition = FormStartPosition.Manual;
            Bounds = virtualBounds;
            TopMost = true;
            ShowInTaskbar = false;
            DoubleBuffered = true;
            KeyPreview = true;
            Cursor = Cursors.Cross;

            Point p = Cursor.Position;
            _cursorLocal = new Point(p.X - virtualBounds.Left, p.Y - virtualBounds.Top);
            SampleCurrentColor();
        }

        private void SampleCurrentColor()
        {
            int x = Math.Max(0, Math.Min(_screenBitmap.Width - 1, _cursorLocal.X));
            int y = Math.Max(0, Math.Min(_screenBitmap.Height - 1, _cursorLocal.Y));
            _currentColor = _screenBitmap.GetPixel(x, y);
        }

        protected override void OnLoad(EventArgs e)
        {
            base.OnLoad(e);
            Bounds = _virtualBounds;
        }

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            Bounds = _virtualBounds;
            Activate();
            Focus();
        }

        protected override void OnDeactivate(EventArgs e)
        {
            base.OnDeactivate(e);
            if (DialogResult == DialogResult.None)
            {
                PickedColor = null;
                DialogResult = DialogResult.Cancel;
                Close();
            }
        }

        protected override void OnMouseMove(MouseEventArgs e)
        {
            base.OnMouseMove(e);
            _cursorLocal = e.Location;
            SampleCurrentColor();
            Invalidate();
        }

        protected override void OnMouseDown(MouseEventArgs e)
        {
            base.OnMouseDown(e);
            if (e.Button == MouseButtons.Left)
            {
                _cursorLocal = e.Location;
                SampleCurrentColor();
                PickedColor = _currentColor;
                DialogResult = DialogResult.OK;
                Close();
            }
            else if (e.Button == MouseButtons.Right)
            {
                PickedColor = null;
                DialogResult = DialogResult.Cancel;
                Close();
            }
        }

        protected override void OnKeyDown(KeyEventArgs e)
        {
            base.OnKeyDown(e);
            if (e.KeyCode == Keys.Escape)
            {
                PickedColor = null;
                DialogResult = DialogResult.Cancel;
                Close();
            }
            else if (e.KeyCode == Keys.Enter || e.KeyCode == Keys.Space)
            {
                PickedColor = _currentColor;
                DialogResult = DialogResult.OK;
                Close();
            }
        }

        protected override void OnPaint(PaintEventArgs e)
        {
            Graphics g = e.Graphics;
            // Blit explicitly in 1:1 physical pixel units (avoids GDI+ DPI scaling drift on mixed-DPI monitors)
            Rectangle fullRect = new Rectangle(0, 0, _screenBitmap.Width, _screenBitmap.Height);
            g.DrawImage(_screenBitmap, fullRect, 0, 0, _screenBitmap.Width, _screenBitmap.Height, GraphicsUnit.Pixel);

            // Magnifier loupe parameters (11x11 pixels zoomed 12x = 132x132)
            const int gridRadius = 5;
            const int gridCells = gridRadius * 2 + 1;
            const int cellSize = 12;
            const int zoomSize = gridCells * cellSize; // 132
            const int pad = 8;
            const int footerH = 44;
            int boxW = zoomSize + pad * 2;
            int boxH = zoomSize + pad * 2 + footerH;
            const int offset = 22;

            int lx = _cursorLocal.X + offset;
            int ly = _cursorLocal.Y + offset;

            // Keep loupe inside the current monitor's bounds
            Screen curScreen = Screen.FromPoint(new Point(_cursorLocal.X + _virtualBounds.Left, _cursorLocal.Y + _virtualBounds.Top));
            Rectangle monLocal = new Rectangle(
                curScreen.Bounds.Left - _virtualBounds.Left,
                curScreen.Bounds.Top - _virtualBounds.Top,
                curScreen.Bounds.Width,
                curScreen.Bounds.Height
            );

            if (lx + boxW > monLocal.Right - 8)
                lx = _cursorLocal.X - offset - boxW;
            if (ly + boxH > monLocal.Bottom - 8)
                ly = _cursorLocal.Y - offset - boxH;
            if (lx < monLocal.Left + 8)
                lx = monLocal.Left + 8;
            if (ly < monLocal.Top + 8)
                ly = monLocal.Top + 8;

            Rectangle cardRect = new Rectangle(lx, ly, boxW, boxH);
            Rectangle zoomRect = new Rectangle(lx + pad, ly + pad, zoomSize, zoomSize);

            // Card drop shadow + dark background
            using (SolidBrush shadowBrush = new SolidBrush(Color.FromArgb(90, 0, 0, 0)))
            {
                g.FillRectangle(shadowBrush, lx + 3, ly + 4, boxW, boxH);
            }
            using (SolidBrush bgBrush = new SolidBrush(Color.FromArgb(245, 24, 28, 36)))
            using (Pen borderPen = new Pen(Color.FromArgb(220, 255, 255, 255), 1.5f))
            {
                g.FillRectangle(bgBrush, cardRect);
                g.DrawRectangle(borderPen, cardRect);
            }

            // Draw zoomed pixels with nearest-neighbor sampling
            int srcX = _cursorLocal.X - gridRadius;
            int srcY = _cursorLocal.Y - gridRadius;
            using (Bitmap patch = new Bitmap(gridCells, gridCells, PixelFormat.Format32bppArgb))
            {
                for (int dy = 0; dy < gridCells; dy++)
                {
                    int py = srcY + dy;
                    for (int dx = 0; dx < gridCells; dx++)
                    {
                        int px = srcX + dx;
                        if (px >= 0 && px < _screenBitmap.Width && py >= 0 && py < _screenBitmap.Height)
                            patch.SetPixel(dx, dy, _screenBitmap.GetPixel(px, py));
                        else
                            patch.SetPixel(dx, dy, Color.Black);
                    }
                }

                InterpolationMode prevInterp = g.InterpolationMode;
                PixelOffsetMode prevOffset = g.PixelOffsetMode;
                g.InterpolationMode = InterpolationMode.NearestNeighbor;
                g.PixelOffsetMode = PixelOffsetMode.Half;
                g.DrawImage(patch, zoomRect, new Rectangle(0, 0, gridCells, gridCells), GraphicsUnit.Pixel);
                g.InterpolationMode = prevInterp;
                g.PixelOffsetMode = prevOffset;
            }

            // Subtle pixel grid + center pixel highlight reticle
            using (Pen gridPen = new Pen(Color.FromArgb(45, 255, 255, 255), 1f))
            {
                for (int i = 1; i < gridCells; i++)
                {
                    int gx = zoomRect.Left + i * cellSize;
                    int gy = zoomRect.Top + i * cellSize;
                    g.DrawLine(gridPen, gx, zoomRect.Top, gx, zoomRect.Bottom);
                    g.DrawLine(gridPen, zoomRect.Left, gy, zoomRect.Right, gy);
                }
            }

            Rectangle centerCell = new Rectangle(
                zoomRect.Left + gridRadius * cellSize,
                zoomRect.Top + gridRadius * cellSize,
                cellSize,
                cellSize
            );
            using (Pen outerReticle = new Pen(Color.Black, 2f))
            using (Pen innerReticle = new Pen(Color.White, 1.5f))
            {
                g.DrawRectangle(outerReticle, centerCell.X - 1, centerCell.Y - 1, centerCell.Width + 2, centerCell.Height + 2);
                g.DrawRectangle(innerReticle, centerCell);
            }

            // Footer: color swatch + HEX + RGB
            int footerY = zoomRect.Bottom + 7;
            Rectangle swatchRect = new Rectangle(lx + pad, footerY + 2, 28, 28);
            using (SolidBrush swBrush = new SolidBrush(_currentColor))
            using (Pen swPen = new Pen(Color.White, 1f))
            {
                g.FillRectangle(swBrush, swatchRect);
                g.DrawRectangle(swPen, swatchRect);
            }

            string hex = string.Format("#{0:X2}{1:X2}{2:X2}", _currentColor.R, _currentColor.G, _currentColor.B);
            string rgb = string.Format("{0}, {1}, {2}", _currentColor.R, _currentColor.G, _currentColor.B);

            using (Font hexFont = new Font("Consolas", 10.5f, FontStyle.Bold))
            using (Font subFont = new Font("Segoe UI", 8f, FontStyle.Regular))
            using (SolidBrush whiteBrush = new SolidBrush(Color.White))
            using (SolidBrush mutedBrush = new SolidBrush(Color.FromArgb(185, 200, 215)))
            {
                g.DrawString(hex, hexFont, whiteBrush, swatchRect.Right + 8, footerY);
                g.DrawString("RGB " + rgb, subFont, mutedBrush, swatchRect.Right + 8, footerY + 17);
            }
        }
    }

    internal static class Program
    {
        private static string GetChemDrawCallbackScheme()
        {
            try
            {
                using (RegistryKey key = Registry.ClassesRoot.OpenSubKey("com.revvity.chemdraw.addin"))
                {
                    if (key != null)
                        return "com.revvity.chemdraw.addin";
                }
            }
            catch { }
            return "com.perkinelmer.chemdraw.addin";
        }

        private static string ParseParam(string[] args, string name)
        {
            if (args == null || args.Length == 0)
                return null;
            string joined = string.Join(" ", args);
            Match m = Regex.Match(joined, @"[?&#]" + Regex.Escape(name) + @"=([^&#/\s]+)", RegexOptions.IgnoreCase);
            if (m.Success)
            {
                string raw = m.Groups[1].Value;
                try
                {
                    return Uri.UnescapeDataString(raw).TrimEnd('/');
                }
                catch
                {
                    return raw.TrimEnd('/');
                }
            }
            return null;
        }

        private static string ParseStateParam(string[] args)
        {
            return ParseParam(args, "state");
        }

        private static string ParseAction(string[] args)
        {
            if (args == null || args.Length == 0)
                return "pick";
            string joined = string.Join(" ", args);
            Match m = Regex.Match(joined, @"chemdraw-colorpicker://([a-z0-9_-]+)", RegexOptions.IgnoreCase);
            if (m.Success)
                return m.Groups[1].Value.ToLowerInvariant();
            return "pick";
        }

        private static IntPtr ParseHexPtr(string val)
        {
            if (string.IsNullOrEmpty(val))
                return IntPtr.Zero;
            long parsed;
            if (!long.TryParse(val, NumberStyles.HexNumber, CultureInfo.InvariantCulture, out parsed))
                return IntPtr.Zero;
            if (IntPtr.Size == 4)
            {
                if (parsed < int.MinValue || parsed > uint.MaxValue)
                    return IntPtr.Zero;
                return new IntPtr(unchecked((int)parsed));
            }
            return new IntPtr(parsed);
        }

        private static int ParseIntSafe(string val)
        {
            int parsed;
            return int.TryParse(val, NumberStyles.Integer, CultureInfo.InvariantCulture, out parsed) ? parsed : 0;
        }

        private static void SendRawFragmentCallback(string stateKey, string extraFragment)
        {
            if (string.IsNullOrEmpty(stateKey))
                return;
            string scheme = GetChemDrawCallbackScheme();
            string url = scheme + "://callback#state=" + Uri.EscapeDataString(stateKey) +
                (string.IsNullOrEmpty(extraFragment) ? "" : "&" + extraFragment);
            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch { }
        }

        private static Bitmap CaptureVirtualScreen(out Rectangle virtualBounds)
        {
            virtualBounds = SystemInformation.VirtualScreen;
            Bitmap bmp = new Bitmap(virtualBounds.Width, virtualBounds.Height, PixelFormat.Format32bppArgb);
            using (Graphics g = Graphics.FromImage(bmp))
            {
                g.CopyFromScreen(virtualBounds.Left, virtualBounds.Top, 0, 0, virtualBounds.Size, CopyPixelOperation.SourceCopy);
            }
            return bmp;
        }

        private static string BuildCallbackUrl(string stateKey, string hexNoHash, bool cancelled, string errorCode)
        {
            string scheme = GetChemDrawCallbackScheme();
            string fragment;
            if (!string.IsNullOrEmpty(errorCode))
            {
                fragment = "state=" + Uri.EscapeDataString(stateKey) + "&error=" + Uri.EscapeDataString(errorCode);
            }
            else if (cancelled)
            {
                fragment = "state=" + Uri.EscapeDataString(stateKey) + "&cancelled=1";
            }
            else
            {
                fragment = "state=" + Uri.EscapeDataString(stateKey) + "&color=" + Uri.EscapeDataString(hexNoHash);
            }
            // ChemDrawUI.dll!AddInContainerDialogPresenter::HandleURLSignal parses URL::GetFragment()
            // via URLBase::ParseAsQuery(fragment) and looks up "state" (OAuth2 implicit fragment style).
            return scheme + "://callback#" + fragment;
        }

        private static void SendCallback(string stateKey, string hexNoHash, bool cancelled, string errorCode)
        {
            if (string.IsNullOrEmpty(stateKey))
                return;

            string url = BuildCallbackUrl(stateKey, hexNoHash, cancelled, errorCode);

            try
            {
                Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            }
            catch { }
        }

        [STAThread]
        internal static int Main(string[] args)
        {
            NativeMethods.EnableBestDpiAwareness();
            Application.EnableVisualStyles();
            Application.SetCompatibleTextRenderingDefault(false);

            // Non-interactive self-test mode: --test-parse <url> (stdout only; no file writes)
            if (args != null && args.Length >= 2 && args[0] == "--test-parse")
            {
                string parsedState = ParseStateParam(new[] { args[1] }) ?? "";
                string scheme = GetChemDrawCallbackScheme();
                string sampleCallbackUrl = string.IsNullOrEmpty(parsedState)
                    ? ""
                    : BuildCallbackUrl(parsedState, "004488", false, null);
                Console.WriteLine("scheme=" + scheme);
                Console.WriteLine("state=" + parsedState);
                Console.WriteLine("callback=" + sampleCallbackUrl);
                return 0;
            }

            // Non-interactive self-test mode: --test-scroll (stdout only; no file writes)
            if (args != null && args.Length >= 1 && args[0] == "--test-scroll")
            {
                using (Form f = new Form())
                using (Panel p = new Panel())
                using (Panel inner = new Panel())
                {
                    f.StartPosition = FormStartPosition.Manual;
                    f.Location = new Point(-2000, -2000);
                    f.Size = new Size(300, 300);
                    p.Dock = DockStyle.Fill;
                    p.AutoScroll = true;
                    inner.Size = new Size(1200, 1600);
                    p.Controls.Add(inner);
                    f.Controls.Add(p);
                    f.Show();
                    Application.DoEvents();

                    p.AutoScrollPosition = new Point(120, 340);
                    Application.DoEvents();
                    ScrollSnapshot saved = ScrollHelper.CaptureForRoot(f.Handle);

                    // Simulate clear() resetting scroll to (0, 0)
                    p.AutoScrollPosition = new Point(0, 0);
                    Application.DoEvents();
                    ScrollSnapshot afterReset = ScrollHelper.CaptureForRoot(f.Handle);

                    bool restored = ScrollHelper.RestoreScroll(saved);
                    Application.DoEvents();
                    ScrollSnapshot afterRestore = ScrollHelper.CaptureForRoot(f.Handle);

                    f.Close();
                    Console.WriteLine(string.Format("saved={0},{1}", saved.Vx, saved.Vy));
                    Console.WriteLine(string.Format("reset={0},{1}", afterReset.Vx, afterReset.Vy));
                    Console.WriteLine(string.Format("restored={0}", restored));
                    Console.WriteLine(string.Format("after={0},{1}", afterRestore.Vx, afterRestore.Vy));
                    return (saved.Vx > 0 && saved.Vy > 0 && afterRestore.Vx == saved.Vx && afterRestore.Vy == saved.Vy) ? 0 : 1;
                }
            }

            string action = "pick";
            string stateKey = null;
            try
            {
                action = ParseAction(args);
                stateKey = ParseStateParam(args);

                if (action == "save-scroll")
                {
                    ScrollSnapshot snap = ScrollHelper.CaptureActiveChemDrawScroll();
                    string extra = string.Format(
                        "scroll=1&hwnd={0:X}&vx={1}&vy={2}&vc={3:X}&hc={4:X}",
                        snap.Hwnd.ToInt64(), snap.Vx, snap.Vy,
                        snap.VScrollCtl.ToInt64(), snap.HScrollCtl.ToInt64()
                    );
                    SendRawFragmentCallback(stateKey, extra);
                    return 0;
                }

                if (action == "restore-scroll")
                {
                    ScrollSnapshot snap = new ScrollSnapshot
                    {
                        Hwnd = ParseHexPtr(ParseParam(args, "hwnd")),
                        Vx = ParseIntSafe(ParseParam(args, "vx")),
                        Vy = ParseIntSafe(ParseParam(args, "vy")),
                        VScrollCtl = ParseHexPtr(ParseParam(args, "vc")),
                        HScrollCtl = ParseHexPtr(ParseParam(args, "hc"))
                    };
                    // Security: only manipulate windows belonging to a running ChemDraw process
                    if (!ScrollHelper.IsChemDrawWindow(snap.Hwnd))
                        return 2;
                    if (snap.VScrollCtl != IntPtr.Zero && !ScrollHelper.IsChemDrawWindow(snap.VScrollCtl))
                        snap.VScrollCtl = IntPtr.Zero;
                    if (snap.HScrollCtl != IntPtr.Zero && !ScrollHelper.IsChemDrawWindow(snap.HScrollCtl))
                        snap.HScrollCtl = IntPtr.Zero;

                    ScrollHelper.RestoreScroll(snap);
                    return 0;
                }

                Rectangle bounds;
                using (Bitmap screenBmp = CaptureVirtualScreen(out bounds))
                using (EyedropperForm form = new EyedropperForm(screenBmp, bounds))
                {
                    DialogResult dr = form.ShowDialog();
                    if (dr == DialogResult.OK && form.PickedColor.HasValue)
                    {
                        Color c = form.PickedColor.Value;
                        string hexNoHash = string.Format("{0:X2}{1:X2}{2:X2}", c.R, c.G, c.B);
                        SendCallback(stateKey, hexNoHash, false, null);
                        return 0;
                    }
                    else
                    {
                        SendCallback(stateKey, null, true, null);
                        return 1;
                    }
                }
            }
            catch
            {
                if (action == "pick")
                {
                    SendCallback(stateKey, null, false, "capture_failed");
                }
                return 3;
            }
        }
    }
}
