using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
using System.Text.RegularExpressions;
using System.Windows.Forms;
using Microsoft.Win32;

namespace ChemDrawColorPicker
{
    internal static class NativeMethods
    {
        // DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = (DPI_AWARENESS_CONTEXT)-4
        internal static readonly IntPtr DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2 = new IntPtr(-4);

        [DllImport("user32.dll")]
        internal static extern bool SetProcessDpiAwarenessContext(IntPtr dpiContext);

        [DllImport("user32.dll")]
        internal static extern bool SetProcessDPIAware();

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

        protected override void OnShown(EventArgs e)
        {
            base.OnShown(e);
            Activate();
            Focus();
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
            g.DrawImageUnscaled(_screenBitmap, 0, 0);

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

        private static string ParseStateParam(string[] args)
        {
            if (args == null || args.Length == 0)
                return null;
            string joined = string.Join(" ", args);
            Match m = Regex.Match(joined, @"[?&#]state=([^&#/\s]+)", RegexOptions.IgnoreCase);
            if (m.Success)
                return Uri.UnescapeDataString(m.Groups[1].Value).TrimEnd('/');
            return null;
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

            // Non-interactive self-test mode: --test-parse <url> <outFile>
            if (args != null && args.Length >= 3 && args[0] == "--test-parse")
            {
                string parsedState = ParseStateParam(new[] { args[1] }) ?? "";
                string scheme = GetChemDrawCallbackScheme();
                string sampleCallbackUrl = string.IsNullOrEmpty(parsedState)
                    ? ""
                    : BuildCallbackUrl(parsedState, "004488", false, null);
                System.IO.File.WriteAllText(
                    args[2],
                    "scheme=" + scheme + "\nstate=" + parsedState + "\ncallback=" + sampleCallbackUrl
                );
                return 0;
            }

            // Non-interactive self-test mode: --test-pixel X Y
            if (args != null && args.Length >= 3 && args[0] == "--test-pixel")
            {
                int tx, ty;
                if (int.TryParse(args[1], out tx) && int.TryParse(args[2], out ty))
                {
                    try
                    {
                        Rectangle vb;
                        using (Bitmap bmp = CaptureVirtualScreen(out vb))
                        {
                            int x = Math.Max(0, Math.Min(bmp.Width - 1, tx));
                            int y = Math.Max(0, Math.Min(bmp.Height - 1, ty));
                            Color c = bmp.GetPixel(x, y);
                            Console.WriteLine(string.Format("#{0:X2}{1:X2}{2:X2}", c.R, c.G, c.B));
                            return 0;
                        }
                    }
                    catch
                    {
                        return 3;
                    }
                }
                return 2;
            }

            string stateKey = ParseStateParam(args);
            try
            {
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
                SendCallback(stateKey, null, false, "capture_failed");
                return 3;
            }
        }
    }
}
