using System;
using System.IO;
using System.Reflection;
using System.Security.Cryptography;
// Exercise the compiled installer logic in disposable folders, omitting Windows shell COM.
class Portable {
 static MethodInfo install;
 static string Run(string root) {return (string)install.Invoke(null,new object[]{root,"",""});}
 static void Check(bool b){if(!b)throw new Exception("Installer assertion");}
 static void Main(string[] args){
  string baseDir=Path.Combine(Path.GetTempPath(),"bs-"+Guid.NewGuid().ToString("N"));
  Directory.CreateDirectory(baseDir);
  try{
   install=Assembly.LoadFile(Path.GetFullPath(args[0])).GetType("TeamSetup").GetMethod("Install",BindingFlags.NonPublic|BindingFlags.Static);
   string a=Run(baseDir);Check(File.Exists(a)&&Run(baseDir)==a);
   string state=Path.Combine(baseDir,"BlackSwan","WhatsAppCampaigns"),addr=Path.Combine(state,"team-server-address.txt");
   Check(File.ReadAllText(addr)=="https://app.blackswansystem.tech");
   Console.WriteLine("PASS fresh install, repeat install, saved team address");
   string old=Path.Combine(baseDir,"Programs","BlackSwan Team 5.5","BlackSwanTeam.exe");
   Directory.CreateDirectory(Path.GetDirectoryName(old));File.Copy(args[1],old);
   Directory.CreateDirectory(Path.Combine(state,"data"));
   string data=Path.Combine(state,"data","profiles.db");File.WriteAllText(data,"fixture");
   File.Delete(a);Check(Run(baseDir)==a&&File.ReadAllText(data)=="fixture"&&File.Exists(old));
   File.WriteAllText(addr,"https://test.invalid");
   try{ Run(baseDir);throw new Exception("Wrong saved host accepted"); }catch(TargetInvocationException ex){Check(ex.InnerException is InvalidOperationException);}
   Check(File.ReadAllText(addr)=="https://test.invalid");
   Console.WriteLine("PASS simulated 5.5 upgrade, data and alternate settings preserved");
  }finally{Directory.Delete(baseDir,true);}
 }
}
