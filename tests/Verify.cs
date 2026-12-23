using System;
using System.IO;
using System.Reflection;
class Verify {
 static MethodInfo install;
 static string Run(string root) { return (string)install.Invoke(null,new object[]{root,root+"\\Start",root+"\\Desktop"}); }
 static void Assert(bool b,string t){if(!b)throw new Exception(t);Console.WriteLine("PASS "+t);}
 static void Refuse(string root){try{Run(root);}catch(TargetInvocationException ex){Console.WriteLine(ex.InnerException.Message);if(ex.InnerException is InvalidOperationException)return;throw;}throw new Exception("Existing setup not protected");}
 [STAThread] static void Main(string[] args){
 var a=Assembly.LoadFile(args[0]); install=a.GetType("TeamSetup").GetMethod("Install",BindingFlags.NonPublic|BindingFlags.Static);
 string r=Path.GetFullPath(args[1]), s=r+"\\BlackSwan\\WhatsAppCampaigns",p=s+"\\team-server-address.txt";
 string exe=Run(r);
 Assert(File.ReadAllText(p)=="https://app.blackswansystem.tech","auto configuration");
 Assert(Directory.GetFiles(s,"*",SearchOption.AllDirectories).Length==1,"only address provisioned");
 Assert(Run(r)==exe,"repeat install");
 dynamic shell=Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
 foreach(var d in new[]{"Start","Desktop"}){dynamic l=shell.CreateShortcut(r+"\\"+d+"\\BlackSwan Team.lnk"); Assert(l.TargetPath==exe && l.Arguments=="",d+" shortcut");}
 File.WriteAllText(p,"https://example.org");Refuse(r);Assert(File.ReadAllText(p)=="https://example.org","existing server retained");
 string r2=r+"\\legacy";string db=r2+"\\BlackSwan\\WhatsAppCampaigns\\data\\profiles.db";Directory.CreateDirectory(Path.GetDirectoryName(db));File.WriteAllText(db,"sample");Refuse(r2);Assert(File.ReadAllText(db)=="sample","local data retained");
 Console.WriteLine(exe);
 }
}
