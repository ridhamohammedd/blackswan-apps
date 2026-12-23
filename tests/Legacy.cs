using System;
using System.Reflection;
using System.IO;
class Legacy {
 static void Main(string[] args){
  using(var input=Assembly.LoadFile(Path.GetFullPath(args[0])).GetManifestResourceStream("standard55"))
  using(var output=File.Create(args[1])) input.CopyTo(output);
 }
}
