using System;
using System.Diagnostics;
using System.Drawing;
using System.Drawing.Drawing2D;
using System.Drawing.Imaging;
using System.IO;
using System.IO.Compression;
using System.Net;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Threading;
using System.Windows.Forms;

[assembly: AssemblyTitle("BlackSwan WhatsApp Marketing")]
[assembly: AssemblyProduct("BlackSwan WhatsApp Marketing")]
[assembly: AssemblyCompany("BlackSwan")]
[assembly: AssemblyVersion("5.6.5.0")]

internal static class DesktopProgram
{
    internal static readonly string RuntimeFolder = "runtime-team-" + Assembly.GetExecutingAssembly().GetName().Version.ToString(3).Replace('.','-');
    internal const string Title = "BlackSwan WhatsApp Marketing";

    [DllImport("shell32.dll", CharSet = CharSet.Unicode)]
    private static extern int SetCurrentProcessExplicitAppUserModelID(string appId);

    [STAThread]
    private static void Main(string[] args)
    {
        SetCurrentProcessExplicitAppUserModelID("BlackSwan.WhatsAppMarketing");
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
#if SMOKE
        string root = Environment.GetEnvironmentVariable("BLACKSWAN_SMOKE_ROOT") ?? Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "interactive-smoke");
        string instance = @"Local\BlackSwanWhatsAppDashboardCampaignSmoke";
#else
        string root = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "BlackSwan", "WhatsAppCampaigns");
        string instance = @"Local\BlackSwanWhatsAppDashboard";
#endif
        using (var guard = new Mutex(false, instance))
        {
            bool owns;
            try { owns = guard.WaitOne(0); }
            catch (AbandonedMutexException) { owns = true; }
            if (!owns)
            {
                MessageBox.Show("BlackSwan is already open. Close the previous version before opening this version.", Title,
                    MessageBoxButtons.OK, MessageBoxIcon.Information);
                return;
            }
            try
            {
                if (args.Length == 1 && args[0] == "--server") ServerMode.Run(root,null);
                else if (args.Length == 3 && args[0] == "--restore" && args[2] == "--server-stopped") ServerMode.Run(root,Path.GetFullPath(args[1]));
                else Application.Run(new DashboardWindow(root));
            }
            finally { guard.ReleaseMutex(); }
        }
    }

    internal static void Extract(string resource, string path, bool compressed)
    {
        // A new build gets a separate runtime directory. Replace stale partial files.
        if (File.Exists(path)) return;
        string temporary = path + ".partial";
        using (var input = Assembly.GetExecutingAssembly().GetManifestResourceStream(resource))
        using (Stream payload = compressed ? new GZipStream(input, CompressionMode.Decompress) : input)
        using (var output = File.Create(temporary))
            payload.CopyTo(output);
        File.Move(temporary, path);
    }
}

internal sealed class DashboardWindow : Form
{
    private readonly string root;
    private readonly Panel canvas = new Panel();
    private readonly TableLayoutPanel startup = new TableLayoutPanel();
    private readonly PictureBox startupMark = new PictureBox();
    private readonly Label status = new Label();
    private readonly Button recovery = new Button();
    private NavigationStartingHandler navigationStarting;
    private bool recoverLocally;
    private bool initialNavigation;
    private Process server;
    private IntPtr controller;
    private bool started;
    private bool closing;
    private string address;
    private string localAddress;
    private EnvironmentHandler environmentHandler;
    private ControllerHandler controllerHandler;
    private NavigationHandler navigationHandler;
    private Image startupLogo;

    internal DashboardWindow(string root)
    {
        this.root = root;
        Text = DesktopProgram.Title + " v" + Assembly.GetExecutingAssembly().GetName().Version.ToString(3);
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        ClientSize = new Size(1180, 770);
        MinimumSize = new Size(720, 545);
        StartPosition = FormStartPosition.CenterScreen;
        AutoScaleMode = AutoScaleMode.Dpi;
        BackColor = Color.White;
        canvas.Dock = DockStyle.Fill;
        startup.Dock = DockStyle.Fill;
        startup.ColumnCount = 1;
        startup.RowCount = 6;
        startup.ColumnStyles.Add(new ColumnStyle(SizeType.Percent, 100));
        startup.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        startup.RowStyles.Add(new RowStyle(SizeType.Absolute, 142));
        startup.RowStyles.Add(new RowStyle(SizeType.Absolute, 22));
        startup.RowStyles.Add(new RowStyle(SizeType.Absolute, 66));
        startup.RowStyles.Insert(4,new RowStyle(SizeType.Absolute,40));
        startup.RowStyles.Add(new RowStyle(SizeType.Percent, 50));
        startup.Padding = new Padding(24, 0, 24, 0);
        startup.BackColor = BackColor;
        using (var logo = Assembly.GetExecutingAssembly().GetManifestResourceStream("startup-mark.png"))
        using (var image = Image.FromStream(logo))
            startupLogo = new Bitmap(image);
        startupMark.Image = startupLogo;
        startupMark.SizeMode = PictureBoxSizeMode.Zoom;
        startupMark.Size = new Size(204, 142);
        startupMark.Margin = Padding.Empty;
        startupMark.Anchor = AnchorStyles.None;
        startupMark.TabStop = false;
        status.Dock = DockStyle.Fill;
        status.Margin = Padding.Empty;
        status.TextAlign = ContentAlignment.TopCenter;
        status.Font = new Font("Segoe UI", 11.5f);
        status.ForeColor = Color.FromArgb(94,79,63);
        startup.Controls.Add(startupMark,0,1);
        startup.Controls.Add(status,0,3);
        canvas.Controls.Add(startup);
        Controls.Add(canvas);
        recovery.Text = "Open local settings";
        recovery.AutoSize = true;
        recovery.Anchor = AnchorStyles.None;
        recovery.Visible = false;
        recovery.Click += delegate {
            recoverLocally = true;
            StartBackend();
        };
        startup.Controls.Add(recovery,0,4);
        canvas.SizeChanged += delegate { ResizeView(); };
        Move += delegate {
            if (controller != IntPtr.Zero) Native.Method<Native.VoidMethod>(controller, 23)(controller);
        };
        Shown += delegate {
#if SMOKE
            Directory.CreateDirectory(root);
            startup.PerformLayout();
            Record("Startup layout: logo bottom " + startupMark.Bottom + "; status top " + status.Top + ".");
            if (startupMark.Bottom >= status.Top) throw new InvalidOperationException("Startup logo and text overlap.");
            status.Text = "Preparing the local dashboard.";
            using (var preview = new Bitmap(startup.Width, startup.Height))
            {
                startup.DrawToBitmap(preview,startup.ClientRectangle);
                preview.Save(Path.Combine(root,"startup-layout.png"),ImageFormat.Png);
            }
#endif
            // 5.6 Node startup-info handles host selection.

            StartBackend();
        };
    }

    private async void StartBackend()
    {
        if (server != null)
        {
            if (localAddress != null) ShowDashboard(Path.Combine(root,DesktopProgram.RuntimeFolder),localAddress);
            return;
        }
        try
        {
            string runtime = Path.Combine(root, DesktopProgram.RuntimeFolder);
            status.Text = "Preparing the local dashboard…";
            await System.Threading.Tasks.Task.Run(delegate {
                Directory.CreateDirectory(runtime);
                DesktopProgram.Extract("node.gz", Path.Combine(runtime, "node.exe"), true);
                foreach(var module in new[]{"trust.mjs","updates.mjs","client.mjs"})
                    DesktopProgram.Extract(module,Path.Combine(runtime,module),false);
                DesktopProgram.Extract("app.mjs", Path.Combine(runtime, "app.mjs"), false);
                DesktopProgram.Extract("restore.mjs", Path.Combine(runtime, "restore.mjs"), false);
                DesktopProgram.Extract("dashboard.mjs", Path.Combine(runtime, "dashboard.mjs"), false);
                DesktopProgram.Extract("brand.png", Path.Combine(runtime, "brand.png"), false);
                DesktopProgram.Extract("Node-LICENSE.rtf", Path.Combine(runtime, "Node-LICENSE.rtf"), false);
                DesktopProgram.Extract("README.md", Path.Combine(runtime, "README.md"), false);
                DesktopProgram.Extract("WebView2Loader.dll", Path.Combine(runtime, "WebView2Loader.dll"), false);
            });
            if (closing) return;
            var info = new ProcessStartInfo(Path.Combine(runtime, "node.exe"), "\"" + Path.Combine(runtime, "app.mjs") + "\"");
            info.WorkingDirectory = root;
            info.UseShellExecute = false;
            info.CreateNoWindow = true;
            info.RedirectStandardOutput = true;
            info.RedirectStandardError = true;
            info.EnvironmentVariables.Remove("NODE_OPTIONS");
            info.EnvironmentVariables.Remove("NODE_PATH");
            foreach (var variable in new[] {"BLACKSWAN_PORT","BLACKSWAN_PUBLIC_URL","BLACKSWAN_DATA_KEY","BLACKSWAN_BACKUP_DIR"})
                info.EnvironmentVariables.Remove(variable);
            info.EnvironmentVariables["BLACKSWAN_DESKTOP"] = "1";
            using(var identity = new StreamReader(Assembly.GetExecutingAssembly().GetManifestResourceStream("identity.txt")))
                info.EnvironmentVariables["BS_TRUST"] = identity.ReadToEnd().Split(new char[] { '|' })[2];
            info.EnvironmentVariables["BS_EXE"] = Application.ExecutablePath;
            info.EnvironmentVariables.Remove("BLACKSWAN_OWNER_FILE");

            server = new Process { StartInfo = info, EnableRaisingEvents = true };
            server.OutputDataReceived += delegate(object sender, DataReceivedEventArgs e) {
                if (e.Data=="BlackSwan verified update ready"){Dispatch(delegate { Close(); });return;}
                const string prefix = "Open ";
                if (e.Data != null && e.Data.StartsWith(prefix, StringComparison.Ordinal))
                {
                    string url = e.Data.Substring(prefix.Length).Split(new char[] { ' ' })[0];
                    Dispatch(delegate {
                        localAddress = url;
                        ShowDashboard(runtime,url);
                    });
                }
            };
            server.ErrorDataReceived += delegate(object sender, DataReceivedEventArgs e) {
                if (!String.IsNullOrWhiteSpace(e.Data)) Trace.WriteLine(e.Data);
            };
            server.Exited += delegate { Dispatch(delegate { Fail("The local dashboard stopped. Close and reopen the app."); }); };
            if (!server.Start()) throw new InvalidOperationException("Unable to start the local dashboard.");
            server.BeginOutputReadLine();
            server.BeginErrorReadLine();
        }
        catch (Exception error) { Fail(error.Message); }
    }

    private void Record(string message)
    {
#if SMOKE
        File.AppendAllText(Path.Combine(root, "desktop-smoke.log"), message + Environment.NewLine);
#endif
    }

    private void Dispatch(Action action)
    {
        if (closing || IsDisposed) return;
        try { BeginInvoke(action); }
        catch (InvalidOperationException) { if (!closing && !IsDisposed) throw; }
    }

    private void ShowDashboard(string runtime, string url)
    {
        Uri target;
        if (closing || !Uri.TryCreate(url, UriKind.Absolute, out target) ||
            (target.Scheme != Uri.UriSchemeHttps && (target.Scheme != Uri.UriSchemeHttp || target.Host != "127.0.0.1"))) return;
        Record("Server ready: " + target);
        address = new Uri(target,recoverLocally ? "/pc-login" : "/start").AbsoluteUri;
        recoverLocally = false;
        initialNavigation = true;
        if (controller != IntPtr.Zero)
        {
            NavigateCurrent();
            return;
        }
        if (started) return;
        started = true;
        try
        {
            var load = Native.LoadLoader(Path.Combine(runtime, "WebView2Loader.dll"));
            environmentHandler = new EnvironmentHandler(OnEnvironment);
            int result = load(null, Path.Combine(root, "desktop-webview"), IntPtr.Zero, environmentHandler);
            Record("Environment requested: " + result);
            if (result < 0) ThrowWebView(result);
        }
        catch (Exception error) { Fail(error.Message); }
    }

    private int OnEnvironment(int result, IntPtr environment)
    {
        if (closing) return 0;
        try
        {
            Record("Environment callback: " + result);
            if (result < 0 || environment == IntPtr.Zero) ThrowWebView(result);
            controllerHandler = new ControllerHandler(OnController);
            int status = Native.Method<Native.CreateController>(environment, 3)(environment, canvas.Handle, controllerHandler);
            if (status < 0) ThrowWebView(status);
        }
        catch (Exception error) { Fail(error.Message); }
        return 0;
    }

    private int OnController(int result, IntPtr viewController)
    {
        if (closing) return 0;
        try
        {
            Record("Controller callback: " + result);
            if (result < 0 || viewController == IntPtr.Zero) ThrowWebView(result);
            Marshal.AddRef(viewController);
            controller = viewController;
            ResizeView();
            IntPtr view;
            Marshal.ThrowExceptionForHR(Native.Method<Native.GetCore>(controller, 25)(controller, out view));
            try
            {
                navigationStarting = new NavigationStartingHandler(HandleNavigation);
                long startingToken;
                Marshal.ThrowExceptionForHR(Native.Method<Native.AddNavigationStarting>(view,7)(view,navigationStarting,out startingToken));
                navigationHandler = new NavigationHandler(delegate(IntPtr args) {
                    int ok;
                    Marshal.ThrowExceptionForHR(Native.Method<Native.GetBool>(args,3)(args,out ok));
                    int error;
                    Native.Method<Native.GetBool>(args,4)(args,out error);
                    Record("Embedded navigation completed. Success: " + (ok != 0) + "; web status: " + error);
                    if (initialNavigation)
                    {
                        initialNavigation = false;
                        if (ok != 0)
                        {
                            Native.Method<Native.SetVisible>(controller,4)(controller,true);
                            startup.Hide();
                            Guid bootGuid; string boot=Environment.GetEnvironmentVariable("BS_BOOT_ID");
                            if (Guid.TryParseExact(boot,"N",out bootGuid) &&
                                Environment.GetEnvironmentVariable("BS_NEW") == Assembly.GetExecutingAssembly().GetName().Version.ToString(3))
                                File.WriteAllText(Path.Combine(root,"ready-"+boot),"ok");
                        }
                        else Fail("The dashboard could not load. Open local settings to check the server address.");
                    }
                    return 0;
                });
                long navigationToken;
                Marshal.ThrowExceptionForHR(Native.Method<Native.AddNavigationCompleted>(view,15)(view,navigationHandler,out navigationToken));
            }
            finally { Marshal.Release(view); }
            NavigateCurrent();
        }
        catch (Exception error) { Fail(error.Message); }
        return 0;
    }

    private void NavigateCurrent()
    {
        try
        {
            if (initialNavigation)
            {
                recovery.Visible = false;
                startup.Show();
                Marshal.ThrowExceptionForHR(Native.Method<Native.SetVisible>(controller,4)(controller,false));
            }
            IntPtr view;
            Marshal.ThrowExceptionForHR(Native.Method<Native.GetCore>(controller,25)(controller,out view));
            try { Marshal.ThrowExceptionForHR(Native.Method<Native.Navigate>(view,5)(view,address)); }
            finally { Marshal.Release(view); }
            Record("Navigation accepted by embedded WebView2.");
        }
        catch (Exception error) { Fail(error.Message); }
    }

    private int HandleNavigation(IntPtr view, IntPtr args)
    {
        Uri target;
        if (Uri.TryCreate(Native.ReadString(args,3),UriKind.Absolute,out target)
            && target.Host == "blackswan-desktop.invalid")
            Native.Method<Native.SetVisible>(args,8)(args,true);
        return 0;
    }

    private void ResizeView()
    {
        if (controller == IntPtr.Zero) return;
        var bounds = new Native.Bounds { Right = canvas.ClientSize.Width, Bottom = canvas.ClientSize.Height };
        Native.Method<Native.SetBounds>(controller, 6)(controller, bounds);
    }

    private static void ThrowWebView(int result)
    {
        throw new InvalidOperationException("Microsoft Edge WebView2 could not start. Check that the WebView2 Runtime is installed and reopen BlackSwan. Code: 0x" + result.ToString("X8"));
    }

    private void Fail(string message)
    {
        if (controller != IntPtr.Zero)
            Native.Method<Native.SetVisible>(controller, 4)(controller, false);
        status.Text = message;
        recovery.Visible = true;
        startup.Show();
    }

    protected override void OnFormClosed(FormClosedEventArgs e)
    {
        closing = true;
        startupMark.Image = null;
        if (startupLogo != null) startupLogo.Dispose();
        if (controller != IntPtr.Zero)
        {
            Native.Method<Native.VoidMethod>(controller, 24)(controller);
            Marshal.Release(controller);
            controller = IntPtr.Zero;
        }
        if (server != null)
        {
            try { if (!server.HasExited) server.Kill(); }
            catch (InvalidOperationException) { }
            server.Dispose();
        }
        base.OnFormClosed(e);
    }
}

[ComVisible(true), Guid("4E8A3389-C9D8-4BD2-B6B5-124FEE6CC14D"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IEnvironmentCompleted { [PreserveSig] int Invoke(int result, IntPtr environment); }

[ComVisible(true), Guid("6C4819F3-C9B7-4260-8127-C9F5BDE7F68C"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface IControllerCompleted { [PreserveSig] int Invoke(int result, IntPtr controller); }

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class EnvironmentHandler : IEnvironmentCompleted
{
    private readonly Func<int, IntPtr, int> callback;
    public EnvironmentHandler(Func<int, IntPtr, int> callback) { this.callback = callback; }
    public int Invoke(int result, IntPtr environment) { return callback(result, environment); }
}

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class ControllerHandler : IControllerCompleted
{
    private readonly Func<int, IntPtr, int> callback;
    public ControllerHandler(Func<int, IntPtr, int> callback) { this.callback = callback; }
    public int Invoke(int result, IntPtr controller) { return callback(result, controller); }
}

[ComVisible(true), Guid("9ADBE429-F36D-432B-9DDC-F8881FBD76E3"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface INavigationStarting { [PreserveSig] int Invoke(IntPtr sender, IntPtr args); }

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class NavigationStartingHandler : INavigationStarting
{
    private readonly Func<IntPtr,IntPtr,int> callback;
    public NavigationStartingHandler(Func<IntPtr,IntPtr,int> callback) { this.callback = callback; }
    public int Invoke(IntPtr sender, IntPtr args) { return callback(sender,args); }
}

[ComVisible(true), Guid("D33A35BF-1C49-4F98-93AB-006E0533FE1C"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
public interface INavigationCompleted { [PreserveSig] int Invoke(IntPtr sender, IntPtr args); }

[ComVisible(true), ClassInterface(ClassInterfaceType.None)]
public sealed class NavigationHandler : INavigationCompleted
{
    private readonly Func<IntPtr,int> callback;
    public NavigationHandler(Func<IntPtr,int> callback) { this.callback = callback; }
    public int Invoke(IntPtr sender, IntPtr args) { return callback(args); }
}

internal static class Native
{
    [DllImport("kernel32.dll", CharSet = CharSet.Unicode, SetLastError = true)]
    private static extern IntPtr LoadLibraryEx(string file, IntPtr reserved, uint flags);
    [DllImport("kernel32.dll", CharSet = CharSet.Ansi, ExactSpelling = true, SetLastError = true)]
    private static extern IntPtr GetProcAddress(IntPtr module, string name);

    [StructLayout(LayoutKind.Sequential)]
    internal struct Bounds { public int Left, Top, Right, Bottom; }

    [UnmanagedFunctionPointer(CallingConvention.StdCall, CharSet = CharSet.Unicode)]
    internal delegate int CreateEnvironment(string browser, string profile, IntPtr options, [MarshalAs(UnmanagedType.Interface)] IEnvironmentCompleted completed);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    internal delegate int CreateController(IntPtr self, IntPtr parent, [MarshalAs(UnmanagedType.Interface)] IControllerCompleted completed);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    internal delegate int SetBounds(IntPtr self, Bounds bounds);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    internal delegate int SetVisible(IntPtr self, [MarshalAs(UnmanagedType.Bool)] bool visible);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    internal delegate int GetCore(IntPtr self, out IntPtr core);
    [UnmanagedFunctionPointer(CallingConvention.StdCall, CharSet = CharSet.Unicode)]
    internal delegate int Navigate(IntPtr self, string target);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    internal delegate int VoidMethod(IntPtr self);

    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    internal delegate int AddNavigationCompleted(IntPtr self, [MarshalAs(UnmanagedType.Interface)] INavigationCompleted handler, out long token);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    internal delegate int GetBool(IntPtr self, out int value);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    internal delegate int AddNavigationStarting(IntPtr self, [MarshalAs(UnmanagedType.Interface)] INavigationStarting handler, out long token);
    [UnmanagedFunctionPointer(CallingConvention.StdCall)]
    internal delegate int GetString(IntPtr self, out IntPtr value);

    internal static string ReadString(IntPtr self,int slot)
    {
        IntPtr value;
        Marshal.ThrowExceptionForHR(Method<GetString>(self,slot)(self,out value));
        try { return Marshal.PtrToStringUni(value); }
        finally { Marshal.FreeCoTaskMem(value); }
    }

    internal static CreateEnvironment LoadLoader(string path)
    {
        IntPtr module = LoadLibraryEx(path, IntPtr.Zero, 0x1100);
        if (module == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        IntPtr address = GetProcAddress(module, "CreateCoreWebView2EnvironmentWithOptions");
        if (address == IntPtr.Zero) throw new System.ComponentModel.Win32Exception(Marshal.GetLastWin32Error());
        return (CreateEnvironment)Marshal.GetDelegateForFunctionPointer(address, typeof(CreateEnvironment));
    }

    // These slots are the stable base WebView2 COM interfaces. Each starts with the three IUnknown methods.
    internal static T Method<T>(IntPtr instance, int slot) where T : class
    {
        IntPtr address = Marshal.ReadIntPtr(Marshal.ReadIntPtr(instance), slot * IntPtr.Size);
        return (T)(object)Marshal.GetDelegateForFunctionPointer(address, typeof(T));
    }
}










