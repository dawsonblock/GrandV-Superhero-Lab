"""Combine the authored attacks with Kyle's original locomotion, then package native files."""
import json
import sys
from pathlib import Path
from xml.etree import ElementTree as ET
from zipfile import ZipFile, ZipInfo, ZIP_STORED, ZIP_DEFLATED

mode, folder, dest=sys.argv[1:]
work=Path(folder); dest=Path(dest)
if mode=='animations':
    root=ET.parse(work/'combat.xml').getroot()
    def tag(parent,key,val): ET.SubElement(parent,key).text=str(val)
    def attr(parent,key,val): ET.SubElement(parent,key,value=str(val))
    for name,data in json.loads((work/'motions.json').read_text()).items():
        frames=data['frames']; duration=data['seconds']; animname=name+'_anim'
        clip=ET.SubElement(root.find('Clips'),'Item');tag(clip,'Hash',name);tag(clip,'Name','pack:/'+name);attr(clip,'Type','Animation');attr(clip,'Unknown30',0);tag(clip,'AnimationHash',animname)
        for k,v in [('StartTime',0),('EndTime',duration),('Rate',1)]:attr(clip,k,v)
        anim=ET.SubElement(root.find('Animations'),'Item');tag(anim,'Hash',animname)
        for k,v in [('Unknown10',0),('FrameCount',frames),('SequenceFrameLimit',frames+1),('Duration',duration)]:attr(anim,k,v)
        tag(anim,'Unknown1C',animname);ids=ET.SubElement(anim,'BoneIds');seq=ET.SubElement(ET.SubElement(anim,'Sequences'),'Item');tag(seq,'Hash',animname);attr(seq,'FrameCount',frames);tracks=ET.SubElement(seq,'SequenceData')
        for bone,rot in sorted(data['tracks'].items(),key=lambda item:int(item[0])):
            item=ET.SubElement(ids,'Item');attr(item,'BoneId',bone);attr(item,'Track',1);attr(item,'Unk0',1)
            channels=ET.SubElement(ET.SubElement(tracks,'Item'),'Channels')
            for values in zip(*rot):
                ch=ET.SubElement(channels,'Item');attr(ch,'Type','RawFloat');tag(ch,'Values',' '.join(f'{v:.8g}' for v in values))
    ET.ElementTree(root).write(dest,encoding='utf-8')
elif mode in ('model','packages','clips'):
    if mode!='clips':
        with ZipFile(dest/'jackedkyle.zip','w') as archive:
            for ext in ['ydd','ytd','yft','ymt']:
                p=work/('jackedkyle.'+ext);archive.writestr(ZipInfo(p.name),p.read_bytes(),compress_type=ZIP_STORED)
    if mode!='model':
        clips=[n.findtext('Hash') for n in ET.parse(work/'combined.xml').findall('Clips/Item')]
        with ZipFile(dest/'kyle_clips.zip','w') as archive:
            archive.writestr(ZipInfo('gv_jacked_kyle.ycd'),(work/'gv_jacked_kyle.ycd').read_bytes(),compress_type=ZIP_DEFLATED)
            archive.writestr(ZipInfo('clips.txt'),'\n'.join('gv_jacked_kyle|'+name for name in clips))
else: raise ValueError(mode)
