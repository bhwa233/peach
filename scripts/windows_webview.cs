using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.IO.Pipes;
using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class PeachWindow : Form
{
    private const string CapturePrefix = "peach:feedback-capture:";
    private const int WmPeachQuit = 0x0400 + 0x401;
    private const string CoverHost = "covers.peach.local";
    private const string PreviewHost = "previews.peach.local";

    private readonly Uri page;
    private readonly string profile;
    private readonly string windowMarker;
    private readonly string mpvExecutable;
    private readonly string coverCacheDir;
    private readonly string previewCacheDir;
    private readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };
    private readonly Panel mpvPanel = new Panel { BackColor = Color.Black, Visible = false };
    private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue };

    private MpvHost mpv;
    private int navigation;
    private bool ready;
    private bool forceExit;
    private bool mpvFullscreen;
    private Rectangle savedMpvBounds = Rectangle.Empty;
    private FormBorderStyle savedBorderStyle = FormBorderStyle.Sizable;
    private FormWindowState savedWindowState = FormWindowState.Maximized;
    private Rectangle savedFormBounds = Rectangle.Empty;
    private bool savedMpvVisible;

    [DllImport("user32.dll")]
    private static extern bool SetProcessDpiAwarenessContext(IntPtr value);
    private delegate bool EnumerateWindow(IntPtr window, IntPtr state);
    [DllImport("user32.dll")]
    private static extern bool EnumWindows(EnumerateWindow visit, IntPtr state);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr GetProp(IntPtr window, string name);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern bool SetProp(IntPtr window, string name, IntPtr value);
    [DllImport("user32.dll", CharSet = CharSet.Unicode)]
    private static extern IntPtr RemoveProp(IntPtr window, string name);
    [DllImport("user32.dll")]
    private static extern bool IsIconic(IntPtr window);
    [DllImport("user32.dll")]
    private static extern bool ShowWindow(IntPtr window, int command);
    [DllImport("user32.dll")]
    private static extern bool SetForegroundWindow(IntPtr window);
    [DllImport("user32.dll")]
    private static extern bool PostMessage(IntPtr window, int msg, IntPtr wParam, IntPtr lParam);

    [STAThread]
    private static void Main(string[] args)
    {
        if (args.Length < 2) return;
        bool quitOnly = string.Equals(args[0], "--quit", StringComparison.OrdinalIgnoreCase);
        Uri page;
        string profileArg;
        if (quitOnly)
        {
            if (args.Length < 3 || !TryPeachAddress(args[1], out page) || !Path.IsPathRooted(args[2])) return;
            profileArg = args[2];
        }
        else
        {
            if (!TryPeachAddress(args[0], out page) || !Path.IsPathRooted(args[1])) return;
            profileArg = args[1];
        }

        var profile = Path.GetFullPath(profileArg);
        string id;
        using (var sha = SHA256.Create())
            id = BitConverter.ToString(sha.ComputeHash(Encoding.UTF8.GetBytes(
                profile.ToUpperInvariant() + "\n" + page.GetLeftPart(UriPartial.Authority)))).Replace("-", "");
        var marker = "Peach.WebView." + id;

        if (quitOnly)
        {
            EnumWindows((window, unused) =>
            {
                if (GetProp(window, marker) == IntPtr.Zero) return true;
                PostMessage(window, WmPeachQuit, IntPtr.Zero, IntPtr.Zero);
                return false;
            }, IntPtr.Zero);
            return;
        }

        string mpvPath = args.Length >= 3 ? (args[2] ?? "").Trim() : "";
        string coverDir = args.Length >= 4 ? (args[3] ?? "").Trim() : "";
        string previewDir = args.Length >= 5 ? (args[4] ?? "").Trim() : "";

        bool first;
        using (var instance = new Mutex(true, "Local\\" + marker, out first))
        {
            if (!first)
            {
                EnumWindows((window, unused) =>
                {
                    if (GetProp(window, marker) == IntPtr.Zero) return true;
                    ShowWindow(window, IsIconic(window) ? 9 : 5); // SW_RESTORE or SW_SHOW
                    SetForegroundWindow(window);
                    return false;
                }, IntPtr.Zero);
                return;
            }
            try { Run(page, profile, marker, mpvPath, coverDir, previewDir); }
            catch (Exception error)
            {
                Trace.WriteLine(error);
                OpenBrowser(page);
            }
        }
    }

    private static bool TryPeachAddress(string address, out Uri page)
    {
        return Uri.TryCreate(address, UriKind.Absolute, out page) && page.UserInfo.Length == 0 &&
            ((page.Scheme == Uri.UriSchemeHttp && page.IsLoopback) ||
             (page.Scheme == Uri.UriSchemeHttps && (page.IsLoopback || page.Host.EndsWith(".local", StringComparison.OrdinalIgnoreCase))));
    }

    private static void OpenBrowser(Uri address)
    {
        if (address.Scheme != Uri.UriSchemeHttp && address.Scheme != Uri.UriSchemeHttps) return;
        try { Process.Start(new ProcessStartInfo(address.AbsoluteUri) { UseShellExecute = true }); }
        catch (System.ComponentModel.Win32Exception error) { Trace.WriteLine(error); }
    }

    private static void Run(Uri page, string profile, string marker, string mpvPath, string coverDir, string previewDir)
    {
        CoreWebView2Environment.GetAvailableBrowserVersionString();
        SetProcessDpiAwarenessContext(new IntPtr(-4)); // Per-monitor V2
        Application.EnableVisualStyles();
        using (var window = new PeachWindow(page, profile, marker, mpvPath, coverDir, previewDir))
        using (var context = new ApplicationContext(window))
        {
            EventHandler load = null;
            load = (sender, args) =>
            {
                Application.Idle -= load;
                window.StartWebView();
            };
            Application.Idle += load;
            Application.Run(context);
        }
    }

    private PeachWindow(Uri page, string profile, string marker, string mpvPath, string coverDir, string previewDir)
    {
        this.page = page;
        this.profile = profile;
        this.windowMarker = marker;
        this.mpvExecutable = (!string.IsNullOrEmpty(mpvPath) && File.Exists(mpvPath)) ? mpvPath : "";
        this.coverCacheDir = (!string.IsNullOrEmpty(coverDir) && Directory.Exists(coverDir)) ? coverDir : "";
        this.previewCacheDir = (!string.IsNullOrEmpty(previewDir) && Directory.Exists(previewDir)) ? previewDir : "";

        Text = "Peach";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        AutoScaleMode = AutoScaleMode.Dpi;
        ClientSize = new Size(1280, 800);
        StartPosition = FormStartPosition.CenterScreen;
        WindowState = FormWindowState.Maximized;
        BackColor = Color.FromArgb(14, 15, 18);

        Controls.Add(view);
        Controls.Add(mpvPanel);
        mpvPanel.BringToFront();
    }

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == WmPeachQuit)
        {
            forceExit = true;
            Close();
            return;
        }
        base.WndProc(ref m);
    }

    protected override void OnHandleCreated(EventArgs args)
    {
        base.OnHandleCreated(args);
        SetProp(Handle, windowMarker, new IntPtr(1));
    }

    protected override void OnHandleDestroyed(EventArgs args)
    {
        RemoveProp(Handle, windowMarker);
        base.OnHandleDestroyed(args);
    }

    protected override void SetVisibleCore(bool visible)
    {
        base.SetVisibleCore(visible && ready);
    }

    protected override void OnFormClosing(FormClosingEventArgs e)
    {
        if (!forceExit && e.CloseReason == CloseReason.UserClosing)
        {
            // Keep WebView2 + idle mpv alive in background for 0ms instant reopen from tray.
            e.Cancel = true;
            SetMpvFullscreen(false);
            StopMpvAndHide();
            PostMpvEvent(new Dictionary<string, object> { { "type", "window-hidden" } });
            Hide();
            return;
        }
        DisposeMpv();
        base.OnFormClosing(e);
    }

    protected override void OnResize(EventArgs e)
    {
        base.OnResize(e);
        if (mpvFullscreen && mpvPanel.Visible)
            mpvPanel.Bounds = ClientRectangle;
    }

    private bool MatchesOrigin(string address)
    {
        Uri candidate;
        return Uri.TryCreate(address, UriKind.Absolute, out candidate) &&
            candidate.Scheme == page.Scheme && candidate.Host == page.Host && candidate.Port == page.Port;
    }

    private async void StartWebView()
    {
        try
        {
            var formHandle = Handle;
            var viewHandle = view.Handle;
            var mpvHandle = mpvPanel.Handle;
            var environment = await CoreWebView2Environment.CreateAsync(null, profile);
            await view.EnsureCoreWebView2Async(environment);
            var core = view.CoreWebView2;
            core.Settings.AreHostObjectsAllowed = false;

            if (!string.IsNullOrEmpty(coverCacheDir))
                core.SetVirtualHostNameToFolderMapping(CoverHost, coverCacheDir, CoreWebView2HostResourceAccessKind.Allow);
            if (!string.IsNullOrEmpty(previewCacheDir))
                core.SetVirtualHostNameToFolderMapping(PreviewHost, previewCacheDir, CoreWebView2HostResourceAccessKind.Allow);

            core.NavigationStarting += (source, change) =>
            {
                change.Cancel = !MatchesOrigin(change.Uri);
                if (!change.Cancel)
                {
                    navigation++;
                    SetMpvFullscreen(false);
                    StopMpvAndHide();
                    return;
                }
                Uri external;
                if (change.IsUserInitiated && Uri.TryCreate(change.Uri, UriKind.Absolute, out external)) OpenBrowser(external);
            };
            core.NewWindowRequested += (source, request) =>
            {
                request.Handled = true;
                Uri address;
                if (!request.IsUserInitiated || !Uri.TryCreate(request.Uri, UriKind.Absolute, out address)) return;
                if (MatchesOrigin(request.Uri)) core.Navigate(request.Uri);
                else OpenBrowser(address);
            };
            EventHandler<CoreWebView2NavigationCompletedEventArgs> loaded = null;
            loaded = (source, result) =>
            {
                core.NavigationCompleted -= loaded;
                if (!result.IsSuccess && result.HttpStatusCode == 0) { FallBack(); return; }
                ready = true;
                Show();
                EnsureMpv();
            };
            core.NavigationCompleted += loaded;
            core.WebMessageReceived += OnWebMessage;

            string origin = page.GetLeftPart(UriPartial.Authority);
            string coverUrl = string.IsNullOrEmpty(coverCacheDir) ? "" : ("https://" + CoverHost);
            string previewUrl = string.IsNullOrEmpty(previewCacheDir) ? "" : ("https://" + PreviewHost);
            string desktopConfig = json.Serialize(new Dictionary<string, object>
            {
                { "embeddedMpv", !string.IsNullOrEmpty(mpvExecutable) },
                { "coverVirtualHost", coverUrl },
                { "previewVirtualHost", previewUrl },
            });
            await core.AddScriptToExecuteOnDocumentCreatedAsync(
                "if (top === self && location.origin === " + json.Serialize(origin) + ") {" +
                "  Object.defineProperty(window, 'peachDesktopFeedbackCapture', { value: true });" +
                "  Object.defineProperty(window, 'peachDesktop', { value: Object.assign(" + desktopConfig + ", {" +
                "    send: function(msg) { window.chrome.webview.postMessage(JSON.stringify(msg)); }" +
                "  }) });" +
                "}");
            core.Navigate(page.AbsoluteUri);
        }
        catch (Exception error)
        {
            Trace.WriteLine(error);
            FallBack();
        }
    }

    private void FallBack()
    {
        forceExit = true;
        OpenBrowser(page);
        Close();
    }

    private void EnsureMpv()
    {
        if (string.IsNullOrEmpty(mpvExecutable)) return;
        if (mpv != null && mpv.IsAlive) return;
        DisposeMpv();
        mpv = new MpvHost(mpvExecutable, mpvPanel.Handle, OnMpvEventFromWorker, OnMpvClientCommand);
        mpv.Start();
    }

    private void StopMpvAndHide()
    {
        savedMpvVisible = false;
        mpvPanel.Visible = false;
        if (mpv != null) mpv.Stop();
    }

    private void DisposeMpv()
    {
        if (mpv == null) return;
        try { mpv.Dispose(); }
        catch (Exception error) { Trace.WriteLine(error); }
        mpv = null;
    }

    private void OnMpvClientCommand(string command)
    {
        if (IsDisposed) return;
        try
        {
            BeginInvoke((Action)(() =>
            {
                if (IsDisposed) return;
                if (command == "peach-toggle-fullscreen")
                    SetMpvFullscreen(!mpvFullscreen);
                else if (command == "peach-exit-fullscreen")
                    SetMpvFullscreen(false);
                else if (command == "peach-escape")
                {
                    if (mpvFullscreen) SetMpvFullscreen(false);
                    else PostMpvEvent(new Dictionary<string, object> { { "type", "escape" } });
                }
                else if (command == "peach-focus-web")
                {
                    if (!mpvFullscreen) view.Focus();
                }
            }));
        }
        catch (InvalidOperationException) { }
    }

    private void SetMpvFullscreen(bool active)
    {
        if (mpvFullscreen == active) return;
        mpvFullscreen = active;
        if (active)
        {
            savedBorderStyle = FormBorderStyle;
            savedWindowState = WindowState;
            savedFormBounds = Bounds;
            savedMpvBounds = mpvPanel.Bounds;
            savedMpvVisible = mpvPanel.Visible;
            FormBorderStyle = FormBorderStyle.None;
            WindowState = FormWindowState.Normal;
            Bounds = Screen.FromControl(this).Bounds;
            mpvPanel.Bounds = ClientRectangle;
            mpvPanel.Visible = true;
            mpvPanel.BringToFront();
            if (mpv != null)
            {
                mpv.SetEmbedMouseEnabled(false);
                mpv.SetOscVisibility("auto");
            }
        }
        else
        {
            FormBorderStyle = savedBorderStyle;
            WindowState = savedWindowState;
            if (savedWindowState == FormWindowState.Normal && !savedFormBounds.IsEmpty)
                Bounds = savedFormBounds;
            if (!savedMpvBounds.IsEmpty)
                mpvPanel.Bounds = savedMpvBounds;
            mpvPanel.Visible = savedMpvVisible;
            if (mpv != null)
            {
                mpv.SetOscVisibility("never");
                mpv.SetEmbedMouseEnabled(true);
            }
            view.Focus();
        }
        PostMpvEvent(new Dictionary<string, object>
        {
            { "type", "fullscreen" },
            { "active", mpvFullscreen },
        });
    }

    private void OnMpvEventFromWorker(Dictionary<string, object> payload)
    {
        if (IsDisposed) return;
        try
        {
            BeginInvoke((Action)(() => PostMpvEvent(payload)));
        }
        catch (InvalidOperationException) { }
    }

    private void PostMpvEvent(Dictionary<string, object> payload)
    {
        if (IsDisposed || view.CoreWebView2 == null) return;
        try
        {
            payload["channel"] = "peach:mpv";
            view.CoreWebView2.PostWebMessageAsString(json.Serialize(payload));
        }
        catch (Exception error) { Trace.WriteLine(error); }
    }

    private void OnWebMessage(object sender, CoreWebView2WebMessageReceivedEventArgs args)
    {
        var core = (CoreWebView2)sender;
        if (!MatchesOrigin(args.Source) || !MatchesOrigin(core.Source)) return;
        string request;
        try { request = args.TryGetWebMessageAsString(); }
        catch (ArgumentException) { return; }
        if (string.IsNullOrEmpty(request)) return;

        if (request.StartsWith(CapturePrefix, StringComparison.Ordinal))
        {
            HandleCapture(core, request);
            return;
        }
        if (request.Length > 0 && request[0] == '{')
            HandleMpvMessage(request);
    }

    private void HandleMpvMessage(string raw)
    {
        Dictionary<string, object> msg;
        try { msg = json.Deserialize<Dictionary<string, object>>(raw); }
        catch (Exception) { return; }
        if (msg == null) return;

        string type = GetString(msg, "type");
        if (string.IsNullOrEmpty(type) || !type.StartsWith("mpv:", StringComparison.Ordinal)) return;

        if (type == "mpv:load")
        {
            string path = GetString(msg, "path");
            if (string.IsNullOrEmpty(path)) return;
            EnsureMpv();
            if (mpv == null)
            {
                PostMpvEvent(new Dictionary<string, object> { { "type", "error" }, { "message", "mpv unavailable" } });
                return;
            }
            double start = GetDouble(msg, "start", 0.0);
            bool paused = GetBool(msg, "paused", false);
            double volume = GetDouble(msg, "volume", 100.0);
            bool mute = GetBool(msg, "mute", false);
            double speed = GetDouble(msg, "speed", 1.0);
            mpv.Load(path, start, paused, volume, mute, speed);
            return;
        }
        if (type == "mpv:rect")
        {
            bool visible = GetBool(msg, "visible", false);
            int x = (int)Math.Round(GetDouble(msg, "x", 0.0));
            int y = (int)Math.Round(GetDouble(msg, "y", 0.0));
            int w = Math.Max(0, (int)Math.Round(GetDouble(msg, "width", 0.0)));
            int h = Math.Max(0, (int)Math.Round(GetDouble(msg, "height", 0.0)));
            savedMpvVisible = visible && w > 0 && h > 0;
            if (!mpvFullscreen)
            {
                if (w > 0 && h > 0)
                {
                    var rect = new Rectangle(x, y, w, h);
                    savedMpvBounds = rect;
                    if (mpvPanel.Bounds != rect) mpvPanel.Bounds = rect;
                }
                if (mpvPanel.Visible != savedMpvVisible)
                {
                    mpvPanel.Visible = savedMpvVisible;
                    if (savedMpvVisible) mpvPanel.BringToFront();
                }
            }
            return;
        }
        if (type == "mpv:stop")
        {
            SetMpvFullscreen(false);
            StopMpvAndHide();
            return;
        }
        if (type == "mpv:fullscreen")
        {
            SetMpvFullscreen(GetBool(msg, "active", !mpvFullscreen));
            return;
        }
        if (mpv == null) return;
        if (type == "mpv:pause")
            mpv.SetProperty("pause", GetBool(msg, "paused", false));
        else if (type == "mpv:seek")
            mpv.Seek(GetDouble(msg, "time", 0.0), GetBool(msg, "relative", false));
        else if (type == "mpv:volume")
        {
            if (msg.ContainsKey("volume")) mpv.SetProperty("volume", GetDouble(msg, "volume", 100.0));
            if (msg.ContainsKey("mute")) mpv.SetProperty("mute", GetBool(msg, "mute", false));
        }
        else if (type == "mpv:speed")
            mpv.SetProperty("speed", GetDouble(msg, "speed", 1.0));
        else if (type == "mpv:osd")
            mpv.ShowText(GetString(msg, "text"), (int)Math.Round(GetDouble(msg, "duration", 800.0)));
        else if (type == "mpv:frame-step")
            mpv.FrameStep(GetBool(msg, "back", false));
        else if (type == "mpv:track")
        {
            string kind = GetString(msg, "kind");
            object idVal;
            if (msg.TryGetValue("id", out idVal))
            {
                if (kind == "audio") mpv.SetProperty("aid", idVal);
                else if (kind == "sub") mpv.SetProperty("sid", idVal);
            }
        }
    }

    private static string GetString(Dictionary<string, object> dict, string key)
    {
        object val;
        return dict.TryGetValue(key, out val) && val != null ? Convert.ToString(val) : "";
    }

    private static double GetDouble(Dictionary<string, object> dict, string key, double fallback)
    {
        object val;
        if (!dict.TryGetValue(key, out val) || val == null) return fallback;
        try { return Convert.ToDouble(val); }
        catch { return fallback; }
    }

    private static bool GetBool(Dictionary<string, object> dict, string key, bool fallback)
    {
        object val;
        if (!dict.TryGetValue(key, out val) || val == null) return fallback;
        try { return Convert.ToBoolean(val); }
        catch { return fallback; }
    }

    private async void HandleCapture(CoreWebView2 core, string request)
    {
        Guid id;
        if (!Guid.TryParseExact(request.Substring(CapturePrefix.Length), "D", out id)) return;

        int capturedNavigation = navigation;
        string image = "";
        try
        {
            var screenshot = await core.CallDevToolsProtocolMethodAsync("Page.captureScreenshot",
                "{\"format\":\"jpeg\",\"quality\":96,\"optimizeForSpeed\":true}");
            if (IsDisposed || navigation != capturedNavigation || !MatchesOrigin(core.Source)) return;
            core.PostWebMessageAsString(request + ":frame");
            var result = json.Deserialize<Dictionary<string, string>>(screenshot);
            if (result != null) result.TryGetValue("data", out image);
        }
        catch (COMException error) { Trace.WriteLine(error); }
        catch (InvalidOperationException error) { Trace.WriteLine(error); }
        catch (ArgumentException error) { Trace.WriteLine(error); }

        if (!IsDisposed && navigation == capturedNavigation && MatchesOrigin(core.Source))
            core.PostWebMessageAsString(request + ":" + (image ?? ""));
    }
}

internal sealed class MpvHost : IDisposable
{
    private readonly string executable;
    private readonly IntPtr hostHandle;
    private readonly Action<Dictionary<string, object>> onEvent;
    private readonly Action<string> onClientCommand;
    private readonly string pipeName;
    private readonly object writeLock = new object();
    private readonly Queue<string> pending = new Queue<string>();
    private readonly JavaScriptSerializer json = new JavaScriptSerializer { MaxJsonLength = Int32.MaxValue };

    private Process process;
    private NamedPipeClientStream pipe;
    private StreamWriter writer;
    private Thread worker;
    private volatile bool disposed;
    private long lastTimeTick;
    private long lastCacheTick;

    public MpvHost(string executable, IntPtr hostHandle, Action<Dictionary<string, object>> onEvent, Action<string> onClientCommand)
    {
        this.executable = executable;
        this.hostHandle = hostHandle;
        this.onEvent = onEvent;
        this.onClientCommand = onClientCommand;
        this.pipeName = "peach-mpv-" + Process.GetCurrentProcess().Id + "-" + Guid.NewGuid().ToString("N").Substring(0, 12);
    }

    public bool IsAlive
    {
        get
        {
            if (disposed || process == null) return false;
            try { return !process.HasExited; }
            catch { return false; }
        }
    }

    public void Start()
    {
        var args = new StringBuilder();
        args.Append("--wid=").Append(hostHandle.ToInt64());
        args.Append(" --input-ipc-server=\\\\.\\pipe\\").Append(pipeName);
        args.Append(" --idle=yes --keep-open=yes --force-window=yes");
        args.Append(" --vo=gpu --gpu-api=d3d11 --hwdec=auto-safe --vd-lavc-fast --volume-max=100");
        args.Append(" --osc=yes --script-opts=osc-visibility=never --osd-level=1 --osd-bar=no --osd-duration=800");
        args.Append(" --osd-font-size=28 --osd-margin-x=20 --osd-margin-y=18 --osd-border-size=1.5");
        args.Append(" --cache=yes --demuxer-max-bytes=150MiB --demuxer-max-back-bytes=64MiB --demuxer-readahead-secs=60 --stream-buffer-size=4MiB");
        args.Append(" --hr-seek=no --hr-seek-framedrop=yes --autoload-files=no --cover-art-auto=no --audio-file-auto=no");
        args.Append(" --no-terminal --really-quiet");

        var startInfo = new ProcessStartInfo(executable, args.ToString())
        {
            UseShellExecute = false,
            CreateNoWindow = true,
            WorkingDirectory = Path.GetDirectoryName(executable) ?? "",
        };
        process = Process.Start(startInfo);
        worker = new Thread(PumpLoop) { IsBackground = true, Name = "PeachMpvIpc" };
        worker.Start();
    }

    public void Load(string path, double start, bool paused, double volume, bool mute, double speed)
    {
        SendCommand(new object[] { "set_property", "volume", volume });
        SendCommand(new object[] { "set_property", "mute", mute });
        SendCommand(new object[] { "set_property", "speed", speed });
        SendCommand(new object[] { "set_property", "pause", paused });
        if (start > 1.0)
            SendCommand(new object[] { "set_property", "start", start.ToString("0.0", System.Globalization.CultureInfo.InvariantCulture) });
        else
            SendCommand(new object[] { "set_property", "start", "none" });
        SendCommand(new object[] { "loadfile", path, "replace" });
    }

    public void Stop()
    {
        SendCommand(new object[] { "stop" });
    }

    public void Seek(double seconds, bool relative)
    {
        if (relative)
            SendCommand(new object[] { "seek", seconds, "relative+keyframes" });
        else
            SendCommand(new object[] { "seek", Math.Max(0.0, seconds), "absolute+keyframes" });
    }

    public void SetProperty(string name, object value)
    {
        SendCommand(new object[] { "set_property", name, value });
    }

    public void SetOscVisibility(string mode)
    {
        SendCommand(new object[] { "script-message", "osc-visibility", mode });
    }

    public void SetEmbedMouseEnabled(bool enabled)
    {
        if (enabled)
            SendCommand(new object[] { "enable-section", "peach-embed", "allow-hide-cursor+allow-vo-dragging" });
        else
            SendCommand(new object[] { "disable-section", "peach-embed" });
    }

    public void ShowText(string text, int durationMs)
    {
        if (string.IsNullOrEmpty(text))
            SendCommand(new object[] { "show-text", "", 1 });
        else
            SendCommand(new object[] { "show-text", text, Math.Max(100, durationMs) });
    }

    public void FrameStep(bool back)
    {
        SendCommand(new object[] { back ? "frame-back-step" : "frame-step" });
    }

    private void SendCommand(object[] cmd)
    {
        if (disposed) return;
        string line = json.Serialize(new Dictionary<string, object> { { "command", cmd } });
        lock (writeLock)
        {
            if (writer == null)
            {
                pending.Enqueue(line);
                return;
            }
            try
            {
                writer.WriteLine(line);
                writer.Flush();
            }
            catch (Exception error)
            {
                Trace.WriteLine(error);
            }
        }
    }

    private void PumpLoop()
    {
        try
        {
            var client = new NamedPipeClientStream(".", pipeName, PipeDirection.InOut, PipeOptions.Asynchronous);
            int deadline = Environment.TickCount + 5000;
            while (!disposed)
            {
                try
                {
                    client.Connect(200);
                    break;
                }
                catch (TimeoutException)
                {
                    if (Environment.TickCount - deadline > 0 || !IsAlive) return;
                }
                catch (IOException)
                {
                    if (Environment.TickCount - deadline > 0 || !IsAlive) return;
                    Thread.Sleep(50);
                }
            }
            if (disposed) { client.Dispose(); return; }

            pipe = client;
            var sw = new StreamWriter(pipe, new UTF8Encoding(false)) { NewLine = "\n" };
            var sr = new StreamReader(pipe, Encoding.UTF8);

            lock (writeLock)
            {
                writer = sw;
                WriteRaw(sw, new object[] { "observe_property", 1, "time-pos" });
                WriteRaw(sw, new object[] { "observe_property", 2, "duration" });
                WriteRaw(sw, new object[] { "observe_property", 3, "pause" });
                WriteRaw(sw, new object[] { "observe_property", 4, "paused-for-cache" });
                WriteRaw(sw, new object[] { "observe_property", 5, "volume" });
                WriteRaw(sw, new object[] { "observe_property", 6, "mute" });
                WriteRaw(sw, new object[] { "observe_property", 7, "speed" });
                WriteRaw(sw, new object[] { "observe_property", 8, "eof-reached" });
                WriteRaw(sw, new object[] { "observe_property", 9, "track-list" });
                WriteRaw(sw, new object[] { "observe_property", 10, "seeking" });
                WriteRaw(sw, new object[] { "observe_property", 11, "demuxer-cache-time" });
                string globalBinds =
                    "WHEEL_UP add volume 5\n" +
                    "WHEEL_DOWN add volume -5\n" +
                    "SPACE cycle pause\n" +
                    "LEFT seek -5 relative+keyframes\n" +
                    "RIGHT seek 5 relative+keyframes\n" +
                    "Shift+LEFT seek -30 relative+keyframes\n" +
                    "Shift+RIGHT seek 30 relative+keyframes\n" +
                    "UP add volume 5\n" +
                    "DOWN add volume -5\n" +
                    "m cycle mute\n" +
                    ", frame-back-step\n" +
                    ". frame-step\n" +
                    "f script-message peach-toggle-fullscreen\n" +
                    "ESC script-message peach-escape\n";
                string embedBinds =
                    "MBTN_LEFT cycle pause; script-message peach-focus-web\n" +
                    "MBTN_LEFT_DBL cycle pause; script-message peach-toggle-fullscreen\n";
                WriteRaw(sw, new object[] { "define-section", "peach-global", globalBinds, "force" });
                WriteRaw(sw, new object[] { "enable-section", "peach-global", "allow-hide-cursor+allow-vo-dragging" });
                WriteRaw(sw, new object[] { "define-section", "peach-embed", embedBinds, "force" });
                WriteRaw(sw, new object[] { "enable-section", "peach-embed", "allow-hide-cursor+allow-vo-dragging" });
                while (pending.Count > 0)
                    sw.WriteLine(pending.Dequeue());
                sw.Flush();
            }

            string line;
            while (!disposed && (line = sr.ReadLine()) != null)
            {
                if (string.IsNullOrEmpty(line)) continue;
                HandleIncoming(line);
            }
        }
        catch (Exception error)
        {
            Trace.WriteLine(error);
        }
    }

    private void WriteRaw(StreamWriter sw, object[] cmd)
    {
        sw.WriteLine(json.Serialize(new Dictionary<string, object> { { "command", cmd } }));
    }

    private void HandleIncoming(string line)
    {
        Dictionary<string, object> msg;
        try { msg = json.Deserialize<Dictionary<string, object>>(line); }
        catch { return; }
        if (msg == null) return;

        object evObj;
        if (!msg.TryGetValue("event", out evObj) || evObj == null) return;
        string ev = Convert.ToString(evObj);

        if (ev == "client-message")
        {
            object argsObj;
            if (msg.TryGetValue("args", out argsObj))
            {
                var list = argsObj as System.Collections.ArrayList;
                if (list != null && list.Count > 0 && list[0] != null)
                    onClientCommand(Convert.ToString(list[0]));
            }
            return;
        }
        if (ev == "property-change")
        {
            object nameObj;
            if (!msg.TryGetValue("name", out nameObj) || nameObj == null) return;
            string name = Convert.ToString(nameObj);
            if (name == "time-pos")
            {
                long now = Stopwatch.GetTimestamp();
                if (now - lastTimeTick < Stopwatch.Frequency / 10) return;
                lastTimeTick = now;
            }
            else if (name == "demuxer-cache-time")
            {
                long now = Stopwatch.GetTimestamp();
                if (now - lastCacheTick < Stopwatch.Frequency / 4) return;
                lastCacheTick = now;
            }
            object data = null;
            msg.TryGetValue("data", out data);
            onEvent(new Dictionary<string, object>
            {
                { "type", "property" },
                { "name", name },
                { "value", data },
            });
            return;
        }
        if (ev == "playback-restart" || ev == "file-loaded" || ev == "end-file")
        {
            var payload = new Dictionary<string, object> { { "type", ev } };
            object reason;
            if (msg.TryGetValue("reason", out reason)) payload["reason"] = reason;
            onEvent(payload);
        }
    }

    public void Dispose()
    {
        if (disposed) return;
        disposed = true;
        try { SendCommand(new object[] { "quit" }); }
        catch { }
        lock (writeLock)
        {
            try { if (writer != null) writer.Dispose(); } catch { }
            writer = null;
        }
        try { if (pipe != null) pipe.Dispose(); } catch { }
        if (process != null)
        {
            try
            {
                if (!process.WaitForExit(400))
                    process.Kill();
            }
            catch { }
            try { process.Dispose(); } catch { }
            process = null;
        }
    }
}
