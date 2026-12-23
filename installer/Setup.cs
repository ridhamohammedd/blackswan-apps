using System;
using System.Windows.Forms;
using System.IO;
using System.Diagnostics;
using System.Reflection;
using System.Text;
using System.Security.Cryptography;
using System.Runtime.InteropServices;
[assembly: AssemblyVersion("5.6.5.0")]
[assembly: AssemblyProduct("BlackSwan Team Setup")]
[assembly: AssemblyCompany("BlackSwan")]
class TeamSetup {
 const string Origin="https://app.blackswansystem.tech";
 const string Previous="0856AF4F2552C4833F81DBCA314BFB5E097637ACCAB67DBADEA1018A2933B7F0";
 const string Digest="@@DIGEST@@";
 const string Title="BlackSwan Team";
 static string Hash(string path) {
  using(var s=File.OpenRead(path)) using(var h=SHA256.Create())
    return BitConverter.ToString(h.ComputeHash(s)).Replace("-","");
 }
 static void Shortcut(string dir,string app) {
  if(string.IsNullOrEmpty(dir))return;
  Directory.CreateDirectory(dir);
  var name=Path.Combine(dir,Title+".lnk");
  dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
  dynamic link=shell.CreateShortcut(name);
  try {
   if(File.Exists(name) && !string.Equals((string)link.TargetPath,app,StringComparison.OrdinalIgnoreCase))
    throw new IOException("An unrelated shortcut already exists: "+name);
   link.TargetPath=app;
   link.WorkingDirectory=Path.GetDirectoryName(app);
   link.Arguments="";
   link.IconLocation=app+",0";
   link.Description="Sign in at "+Origin;
   link.Save();
   if(!File.Exists(name)) throw new IOException("Could not save "+name);
  } finally {Marshal.FinalReleaseComObject(link);Marshal.FinalReleaseComObject(shell);}
 }
 internal static string Install(string local,string programs,string desktop) {
  if(!Environment.Is64BitOperatingSystem) throw new Exception("BlackSwan requires 64-bit Windows.");
  string state=Path.Combine(local,"BlackSwan","WhatsAppCampaigns");
  string addr=Path.Combine(state,"team-server-address.txt");
  string folder=Path.Combine(local,"Programs","BlackSwan Team");
  string app=Path.Combine(folder,"BlackSwanTeam.exe");
  bool exists=File.Exists(addr);
  if(exists && !String.Equals(File.ReadAllText(addr).Trim().TrimEnd(new char[] { '/' }),Origin,StringComparison.OrdinalIgnoreCase))
   throw new InvalidOperationException("This Windows profile has a different server or uses local mode. Ask your local owner to set Settings > Team server to "+Origin+" first. No settings were changed.");
  if(!exists && (File.Exists(Path.Combine(state,"data","profiles.db")) || File.Exists(Path.Combine(state,"credential.key")) || File.Exists(Path.Combine(state,"BlackSwan_Private_Owner_Setup.json"))))
   throw new InvalidOperationException("A local BlackSwan workspace exists. Ask its owner to save "+Origin+" in Settings > Team server first. Your local data is unchanged.");
  string legacy=Path.Combine(local,"Programs","BlackSwan Team 5.5","BlackSwanTeam.exe");
  if(File.Exists(legacy)){
    if(Hash(legacy)!=Previous) throw new InvalidOperationException("Different 5.5 build detected. Contact the owner.");
  }
  Directory.CreateDirectory(folder);
  if(!File.Exists(app)){
   string tmp=app+"."+Guid.NewGuid().ToString("N")+".tmp";
   try {
    using(var input=typeof(TeamSetup).Assembly.GetManifestResourceStream("desktop56"))
    using(var output=new FileStream(tmp,FileMode.CreateNew,FileAccess.Write)) input.CopyTo(output);
    if(Hash(tmp)!=Digest)throw new IOException("The package is incomplete. Request a fresh copy.");
    File.Move(tmp,app);
   } finally {if(File.Exists(tmp))File.Delete(tmp);}
  }
  if(Hash(app)!=Digest)throw new IOException("A different build is already installed. This installer will not overwrite it. Contact the owner.");
  Directory.CreateDirectory(state);
  if(!exists){
   string tmp=addr+"."+Guid.NewGuid().ToString("N");
   try{File.WriteAllText(tmp,Origin,new UTF8Encoding(false));File.Move(tmp,addr);}
   finally{if(File.Exists(tmp))File.Delete(tmp);}
  }
  Shortcut(programs,app);
  try{Shortcut(desktop,app);}catch(Exception){if(!File.Exists(Path.Combine(programs,Title+".lnk")))throw;}
  if(File.Exists(legacy))foreach(var d in new[]{programs,desktop}){
    if(String.IsNullOrEmpty(d))continue;
    string old=Path.Combine(d,"BlackSwan Team 5.5.lnk");
    if(!File.Exists(old))continue;
    dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
    dynamic link=shell.CreateShortcut(old);
    try{if(String.Equals((string)link.TargetPath,legacy,StringComparison.OrdinalIgnoreCase)){
      link.TargetPath=app;link.WorkingDirectory=folder;link.Arguments="";link.IconLocation=app+",0";link.Save();
    }}finally{Marshal.FinalReleaseComObject(link);Marshal.FinalReleaseComObject(shell);}
  }
  return app;
 }
 [STAThread] static void Main() {
  try {
   var local=Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData);
   string exe=Install(local,Environment.GetFolderPath(Environment.SpecialFolder.Programs),Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory));
   Process.Start(new ProcessStartInfo(exe){WorkingDirectory=Path.GetDirectoryName(exe),UseShellExecute=false});
  }catch(Exception e){MessageBox.Show(e.Message,Title,MessageBoxButtons.OK,MessageBoxIcon.Warning);}
 }
}
