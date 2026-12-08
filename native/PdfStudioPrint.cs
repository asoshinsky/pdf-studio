// PDF Studio Windows print helper: shows the printer's own Printing Preferences
// (DocumentProperties) and prints page images with the chosen driver settings (DEVMODE).
// Compiled at runtime by Windows PowerShell (Add-Type), so it must stay C# 5.
using System;
using System.IO;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Printing;
using System.Globalization;
using System.Collections.Generic;
using System.Runtime.InteropServices;

public static class PdfStudioPrint {
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern bool OpenPrinter(string pPrinterName, out IntPtr phPrinter, IntPtr pDefault);
  [DllImport("winspool.drv", SetLastError = true)]
  static extern bool ClosePrinter(IntPtr hPrinter);
  [DllImport("winspool.drv", CharSet = CharSet.Unicode, SetLastError = true)]
  static extern int DocumentProperties(IntPtr hwnd, IntPtr hPrinter, string pDeviceName, IntPtr pDevModeOutput, IntPtr pDevModeInput, int fMode);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalAlloc(uint uFlags, UIntPtr dwBytes);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalLock(IntPtr hMem);
  [DllImport("kernel32.dll")] static extern bool GlobalUnlock(IntPtr hMem);
  [DllImport("kernel32.dll")] static extern IntPtr GlobalFree(IntPtr hMem);

  const int DM_OUT_BUFFER = 2, DM_IN_PROMPT = 4, DM_IN_BUFFER = 8;
  static readonly CultureInfo IC = CultureInfo.InvariantCulture;

  static byte[] DevmodeBytes(IntPtr p) {
    int size = Marshal.ReadInt16(p, 68) & 0xffff, extra = Marshal.ReadInt16(p, 70) & 0xffff;
    byte[] b = new byte[size + extra]; Marshal.Copy(p, b, 0, b.Length); return b;
  }
  static IntPtr ToHGlobal(byte[] b) {
    IntPtr g = GlobalAlloc(0x0042, (UIntPtr)(uint)b.Length); IntPtr p = GlobalLock(g);
    Marshal.Copy(b, 0, p, b.Length); GlobalUnlock(g); return g;
  }
  static string ReadDev(string file) { return String.IsNullOrEmpty(file) || !File.Exists(file) ? "" : File.ReadAllText(file).Trim(); }
  static string J(string s) { return "\"" + (s ?? "").Replace("\\", "\\\\").Replace("\"", "\\\"").Replace("\r", " ").Replace("\n", " ") + "\""; }

  // Opens the driver's Printing Preferences window. Returns the new DEVMODE (base64), or "" when cancelled.
  public static string Props(string printer, long hwnd, string devFile) {
    IntPtr h;
    if (!OpenPrinter(printer, out h, IntPtr.Zero)) throw new Exception("Windows could not open the printer \"" + printer + "\".");
    IntPtr outBuf = IntPtr.Zero, inBuf = IntPtr.Zero;
    try {
      int size = DocumentProperties(IntPtr.Zero, h, printer, IntPtr.Zero, IntPtr.Zero, 0);
      if (size <= 0) throw new Exception("The printer driver did not respond.");
      outBuf = Marshal.AllocHGlobal(size + 4096); inBuf = Marshal.AllocHGlobal(size + 4096);
      if (DocumentProperties(IntPtr.Zero, h, printer, inBuf, IntPtr.Zero, DM_OUT_BUFFER) < 0) throw new Exception("The printer driver did not return its settings.");
      string saved = ReadDev(devFile);
      if (saved.Length > 0) {
        byte[] b = Convert.FromBase64String(saved);
        if (b.Length == size) Marshal.Copy(b, 0, inBuf, b.Length);   // same driver layout: start from the last settings
      }
      int r = DocumentProperties(new IntPtr(hwnd), h, printer, outBuf, inBuf, DM_IN_PROMPT | DM_IN_BUFFER | DM_OUT_BUFFER);
      if (r != 1) return "";
      return Convert.ToBase64String(DevmodeBytes(outBuf));
    } finally {
      if (outBuf != IntPtr.Zero) Marshal.FreeHGlobal(outBuf);
      if (inBuf != IntPtr.Zero) Marshal.FreeHGlobal(inBuf);
      ClosePrinter(h);
    }
  }

  // Paper and options that a DEVMODE stands for, as JSON.
  public static string Info(string printer, string b64) {
    PrinterSettings ps = new PrinterSettings(); ps.PrinterName = printer;
    if (!ps.IsValid) throw new Exception("Printer \"" + printer + "\" was not found.");
    PageSettings pg = new PageSettings(ps);
    IntPtr g = IntPtr.Zero;
    try {
      if (!String.IsNullOrEmpty(b64)) { g = ToHGlobal(Convert.FromBase64String(b64)); ps.SetHdevmode(g); pg.SetHdevmode(g); }
      Rectangle bd = pg.Bounds;
      double w = Math.Min(bd.Width, bd.Height) * 0.254, hh = Math.Max(bd.Width, bd.Height) * 0.254;
      string name = pg.PaperSize != null ? pg.PaperSize.PaperName : "";
      return "{\"paper\":" + J(name) + ",\"w\":" + w.ToString("0.0", IC) + ",\"h\":" + hh.ToString("0.0", IC) +
        ",\"landscape\":" + (pg.Landscape ? "true" : "false") + ",\"color\":" + (pg.Color ? "true" : "false") +
        ",\"duplex\":" + J(ps.Duplex.ToString()) + ",\"source\":" + J(pg.PaperSource != null ? pg.PaperSource.SourceName : "") + "}";
    } finally { if (g != IntPtr.Zero) GlobalFree(g); }
  }

  // Job file: first line "sheetWidthMm|sheetHeightMm|copies", then one line per page "png|cxMm|cyMm|wMm|hMm|rotate(0/1)".
  // The layout is for a portrait sheet; it is turned to match the paper the driver gives.
  public static void Print(string printer, string devFile, string jobFile, string docName) {
    string[] lines = File.ReadAllLines(jobFile);
    string[] h0 = lines[0].Split('|');
    float SW = float.Parse(h0[0], IC), SH = float.Parse(h0[1], IC); int copies = int.Parse(h0[2], IC);
    List<string[]> pages = new List<string[]>();
    for (int k = 1; k < lines.Length; k++) if (lines[k].Trim().Length > 0) pages.Add(lines[k].Split('|'));
    if (pages.Count == 0) return;

    PrintDocument pd = new PrintDocument();
    pd.DocumentName = String.IsNullOrEmpty(docName) ? "PDF Studio" : docName;
    pd.PrinterSettings.PrinterName = printer;
    if (!pd.PrinterSettings.IsValid) throw new Exception("Printer \"" + printer + "\" was not found.");
    IntPtr g = IntPtr.Zero;
    string dev = ReadDev(devFile);
    try {
      if (dev.Length > 0) { g = ToHGlobal(Convert.FromBase64String(dev)); pd.PrinterSettings.SetHdevmode(g); pd.DefaultPageSettings.SetHdevmode(g); }
      if (copies > 1) { pd.PrinterSettings.Copies = (short)Math.Min(copies, 999); pd.PrinterSettings.Collate = true; }
      pd.PrintController = new StandardPrintController();
      int i = 0;
      pd.PrintPage += delegate(object sender, PrintPageEventArgs e) {
        string[] p = pages[i];
        Graphics gr = e.Graphics;
        gr.PageUnit = GraphicsUnit.Millimeter;
        gr.InterpolationMode = InterpolationMode.HighQualityBicubic;
        gr.PixelOffsetMode = PixelOffsetMode.HighQuality;
        Rectangle bd = e.PageSettings.Bounds;
        float PW = bd.Width * 0.254f, PH = bd.Height * 0.254f;
        gr.TranslateTransform(-e.PageSettings.HardMarginX * 0.254f, -e.PageSettings.HardMarginY * 0.254f);
        if ((SW <= SH) != (PW <= PH)) {   // landscape paper: turn the portrait sheet a quarter turn anticlockwise
          gr.TranslateTransform(0, PH); gr.RotateTransform(-90); float t = PW; PW = PH; PH = t;
        }
        gr.TranslateTransform((PW - SW) / 2, (PH - SH) / 2);   // centre the sheet on the real paper
        float cx = float.Parse(p[1], IC), cy = float.Parse(p[2], IC), w = float.Parse(p[3], IC), h = float.Parse(p[4], IC);
        using (Image img = Image.FromFile(p[0])) {
          GraphicsState st = gr.Save();
          gr.TranslateTransform(cx, cy);
          if (p[5] == "1") gr.RotateTransform(90);
          gr.DrawImage(img, new RectangleF(-w / 2, -h / 2, w, h));
          gr.Restore(st);
        }
        i++;
        e.HasMorePages = i < pages.Count;
      };
      pd.Print();
    } finally { if (g != IntPtr.Zero) GlobalFree(g); }
  }
}
