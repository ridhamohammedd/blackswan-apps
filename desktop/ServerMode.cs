using System;
using System.Diagnostics;
using System.IO;
using System.Windows.Forms;

internal static class ServerMode
{
    internal static void Run(string root, string snapshot)
    {
        try
        {
            string runtime = Path.Combine(root,DesktopProgram.RuntimeFolder);
            Directory.CreateDirectory(runtime);
            DesktopProgram.Extract("node.gz",Path.Combine(runtime,"node.exe"),true);
            foreach (var file in new[] {"app.mjs","updates.mjs","trust.mjs","client.mjs","dashboard.mjs","brand.png","restore.mjs","README.md","Node-LICENSE.rtf"})
                DesktopProgram.Extract(file,Path.Combine(runtime,file),false);
            string script = snapshot == null ? "app.mjs" : "restore.mjs";
            var start = new ProcessStartInfo(Path.Combine(runtime,"node.exe"),"\"" + Path.Combine(runtime,script) + "\"")
            {
                WorkingDirectory = root,
                UseShellExecute = false,
                CreateNoWindow = true,
                RedirectStandardOutput = true,
                RedirectStandardError = true
            };
            start.EnvironmentVariables.Remove("NODE_OPTIONS");
            start.EnvironmentVariables.Remove("NODE_PATH");
            start.EnvironmentVariables.Remove("BLACKSWAN_DESKTOP");
            if (snapshot != null) start.EnvironmentVariables["BLACKSWAN_RESTORE_SNAPSHOT"] = snapshot;
            string log = Path.Combine(root,"team-server.log");
            object logLock = new object();
            DataReceivedEventHandler write = delegate(object sender,DataReceivedEventArgs e) {
                if (e.Data != null) lock (logLock) File.AppendAllText(log,DateTime.UtcNow.ToString("o") + " " + e.Data + Environment.NewLine);
            };
            using (var child = new Process { StartInfo = start })
            {
                child.OutputDataReceived += write;
                child.ErrorDataReceived += write;
                child.Start();
                child.BeginOutputReadLine();
                child.BeginErrorReadLine();
                child.WaitForExit();
                if (snapshot != null || child.ExitCode != 0)
                    MessageBox.Show((child.ExitCode == 0 ? "Restore finished." : "The operation stopped.") + "\r\nLog: " + log,DesktopProgram.Title);
            }
        }
        catch (Exception error)
        {
            MessageBox.Show(error.Message,DesktopProgram.Title,MessageBoxButtons.OK,MessageBoxIcon.Error);
        }
    }
}



