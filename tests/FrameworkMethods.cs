using System;
using System.IO;
using System.Reflection;
// Inspect the compiled member references, including optional-argument overload resolution.
class FrameworkMethods {
 static void Main(string[] args) {
  foreach(var path in args){
   var m=Assembly.LoadFile(Path.GetFullPath(path)).ManifestModule;
   var method=Array.Exists(m.Assembly.GetManifestResourceNames(),x=>x=="desktop56")?"TrimEnd":"Split";
   bool found=false;
   for(int i=1;i<=65535;i++){
    MemberInfo member;
    try{member=m.ResolveMember(0x0a000000+i);}
    catch(ArgumentOutOfRangeException){break;}
    catch(ArgumentException){continue;}
    if(member.DeclaringType!=typeof(string)||member.Name!=method)continue;
    var p=((MethodInfo)member).GetParameters();
    if(p.Length!=1||p[0].ParameterType!=typeof(char[]))throw new Exception("Unsupported Windows call "+member);
    found=true;
   }
   if(!found)throw new Exception("No matching member for "+method);
   Console.WriteLine("PASS "+method+"(Char[])");
  }
 }
}
