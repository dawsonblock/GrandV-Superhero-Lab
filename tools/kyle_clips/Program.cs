using CodeWalker.GameFiles;
using System.IO.Compression;
using System.Xml.Linq;

if (args.Length == 3 && args[0] == "rig") {
    using var pedZip = ZipFile.OpenRead(args[1]);
    var skeleton = pedZip.Entries.Single(e => e.FullName.EndsWith(".yft", StringComparison.OrdinalIgnoreCase));
    using var stream = skeleton.Open();
    using var buffer = new MemoryStream();
    stream.CopyTo(buffer);
    var file = new YftFile();
    file.Load(buffer.ToArray());
    var bones = XDocument.Parse(YftXml.GetXml(file)).Descendants("Bones").First(e => e.Elements("Item").Any(b => b.Element("Tag") != null));
    bones.Save(args[2]);
} else if (args.Length == 3 && args[0] == "compile") {
    var file = XmlYcd.GetYcd(File.ReadAllText(args[1]));
    var bytes = file.Save();
    var check = new YcdFile();
    RpfFile.LoadResourceFile(check, bytes, 46);
    if (check.ClipMap.Count != file.ClipMap.Count || check.AnimMap.Count != file.AnimMap.Count || check.ClipMap.Count < 3) throw new InvalidDataException("Missing combat clips");
    foreach (var entry in check.ClipMap.Values) {
        var clip = (ClipAnimation)entry.Clip;
        var anim = clip.Animation;
        var tracks = anim.Sequences.data_items.Single().Sequences;
        if (tracks.Length < 14 || anim.Frames < 24 || clip.EndTime <= 0) throw new InvalidDataException(clip.Name);
        foreach (var track in tracks) {
            for (int f = 0; f < anim.Frames; f++) {
                var norm = track.EvaluateQuaternion(f).Length();
                if (!float.IsFinite(norm) || Math.Abs(1 - norm) > 0.002f) throw new InvalidDataException("Bad rotation in " + clip.Name);
            }
        }
        Console.WriteLine($"{clip.Name} · {anim.Frames} frames · {tracks.Length} bone tracks");
    }
    File.WriteAllBytes(args[2], bytes);
} else {
    throw new ArgumentException("Use rig ped.zip bones.xml, or compile clips.xml output.ycd");
}
