using CodeWalker.GameFiles;
using System.IO.Compression;
var mode=args[0];var dir=args[2];
if(mode=="template"){
 using var zip=ZipFile.OpenRead(args[1]);
 foreach(var ext in new[]{"ydd","ytd","yft","ymt"}){
  var ent=zip.Entries.First(x=>x.FullName.EndsWith("."+ext,StringComparison.OrdinalIgnoreCase));
  using var input=ent.Open();using var ms=new MemoryStream();input.CopyTo(ms);var data=ms.ToArray();
  if(ext=="ydd"){var f=new YddFile();RpfFile.LoadResourceFile(f,data,165); File.WriteAllText(Path.Combine(dir,"template.ydd.xml"),YddXml.GetXml(f));}
  if(ext=="ytd"){var f=new YtdFile();RpfFile.LoadResourceFile(f,data,13); File.WriteAllText(Path.Combine(dir,"template.ytd.xml"),YtdXml.GetXml(f));}
  if(ext=="yft"){var f=new YftFile();RpfFile.LoadResourceFile(f,data,162);File.WriteAllText(Path.Combine(dir,"template.yft.xml"),YftXml.GetXml(f));}
  if(ext=="ymt") File.WriteAllBytes(Path.Combine(dir,"jackedkyle."+ext),data);
 }
}else if(mode=="compile"){
 var ydd=XmlYdd.GetYdd(File.ReadAllText(Path.Combine(dir,"jackedkyle.ydd.xml")),dir).Save();
 var ytd=XmlYtd.GetYtd(File.ReadAllText(Path.Combine(dir,"jackedkyle.ytd.xml")),dir).Save();
 var yft=XmlYft.GetYft(File.ReadAllText(Path.Combine(dir,"jackedkyle.yft.xml")),dir).Save();
 var fragment=new YftFile();RpfFile.LoadResourceFile(fragment,yft,162);
 if(fragment.Fragment.Drawable.Skeleton.Bones.Items.Length==0)throw new InvalidDataException("Empty fighter skeleton");
 File.WriteAllBytes(Path.Combine(dir,"jackedkyle.yft"),yft);
 var mesh=new YddFile();RpfFile.LoadResourceFile(mesh,ydd,165);var tex=new YtdFile();RpfFile.LoadResourceFile(tex,ytd,13);
 Console.WriteLine($"Drawables: {mesh.Dict.Count}, texture resources: {tex.TextureDict.Textures.data_items.Length}");
 File.WriteAllBytes(Path.Combine(dir,"jackedkyle.ydd"),ydd); File.WriteAllBytes(Path.Combine(dir,"jackedkyle.ytd"),ytd);
}
