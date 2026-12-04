"""Package the exported mesh sections and Blender materials as classic drawable XML."""
import argparse
import copy
import io
import json
import math
import struct
from pathlib import Path
from xml.etree import ElementTree as ET

import numpy as np
from PIL import Image

parser=argparse.ArgumentParser()
parser.add_argument('work',type=Path)
work=parser.parse_args().work
src=json.loads((work/'geometry.json').read_text())
meshes=src['meshes']; materials=src['materials']
root=ET.parse(work/'template.ydd.xml').getroot()
textures=ET.parse(work/'template.ytd.xml').getroot()
fragment=ET.parse(work/'template.yft.xml')
# Measure boots to the top of the groom. Scale both native bind skeletons
# with the mesh so Kyle's hands and head follow his animations at arena size.
standing_height=13 * 0.3048
body_z=[r[0][2] for g in meshes for r in g['rows']]
floor=min(float(d.find('BoundingBoxMin').get('z')) for d in root)
scale=standing_height/(max(body_z)-min(body_z))
lift=floor-scale*min(body_z)
for g in meshes:
    for r in g['rows']:
        x,y,z=r[0]
        r[0]=[scale*x,scale*y,scale*z+lift]
for bones in (root.find('.//Skeleton/Bones'),fragment.find('.//Skeleton/Bones')):
    if bones is None: raise ValueError('Missing ped bind skeleton')
    world=[]; parents=[]; names=[]
    for bone in bones:
        parent=int(bone.find('ParentIndex').get('value'));parents.append(parent)
        names.append(bone.findtext('Name'))
        quat=np.array([float(bone.find('Rotation').get(k)) for k in 'xyzw'])
        x,y,z,w=quat/np.linalg.norm(quat)
        cross=np.array([[0,-z,y],[z,0,-x],[-y,x,0]])
        local=np.eye(4);local[:3,:3]+=2*(w*cross+cross@cross)
        local[:3,3]=[float(bone.find('Translation').get(k)) for k in 'xyz']
        world.append(world[parent]@local if parent>=0 else local)
    # The game places animated ankles relative to the ground. Use its original
    # boot clearance, so the longer jeans and boots don't sink into the street.
    desired=np.array([mat[:3,3]*scale+[0,0,lift] for mat in world])
    correction=np.zeros(len(bones))
    for side in ('L','R'):
        foot=names.index(f'SKEL_{side}_Foot');calf=names.index(f'SKEL_{side}_Calf')
        ankle_z=floor+(world[foot][2,3]-floor)*scale
        correction[foot]=ankle_z-desired[foot,2]
        correction[calf]=correction[foot]/2
    for i,(bone,parent) in enumerate(zip(bones,parents)):
        if parent<0: desired[i]=world[i][:3,3]*scale
        else:
            if not correction[i]: correction[i]=correction[parent]
            desired[i,2]+=correction[i]
        pos=world[parent][:3,:3].T@(desired[i]-desired[parent]) if parent>=0 else desired[i]
        for axis,value in zip('xyz',pos): bone.find('Translation').set(axis,f'{value:.9g}')
fragment.write(work/'jackedkyle.yft.xml',encoding='utf-8')
print(f'Arena standing height {standing_height:.4f} m, native boot floor {floor:.3f} m')
eye=next(k for k,d in materials.items() if 'file' in d and '242b967b64e4e425' in d['file'])
def slot(k): return 'hair' if k=='groom' else 'teef' if k==eye else 'head'
def dds(im, path):
    chunks=[]; header=None
    while True:
        buf=io.BytesIO(); im.save(buf,format='DDS',pixel_format='DXT5'); data=buf.getvalue()
        if header is None: header=bytearray(data[:128])
        chunks.append(data[128:])
        if im.size==(1,1): break
        im=im.resize((max(1,im.width//2),max(1,im.height//2)),Image.Resampling.LANCZOS)
    struct.pack_into('<I',header,8,struct.unpack_from('<I',header,8)[0]|0x20000)
    struct.pack_into('<I',header,28,len(chunks));struct.pack_into('<I',header,108,0x401008)
    path.write_bytes(header+b''.join(chunks));return len(chunks)
def tinted(mat, size):
    if 'file' not in mat:return Image.new('RGBA',(size,size),(*mat['color'],255))
    a=np.asarray(Image.open(mat['file']).convert('RGB').resize((size,size),Image.Resampling.LANCZOS),dtype=float)/255
    lin=np.where(a<=.04045,a/12.92,((a+.055)/1.055)**2.4)*np.array(mat['tint'])
    lin=lin*(1-mat['shadow'])+lin*lin*mat['shadow']; srgb=np.where(lin<=.00313,12.92*lin,1.055*np.maximum(lin,0)**(1/2.4)-.055)
    return Image.fromarray((np.clip(srgb,0,1)*255).round().astype('uint8')).convert('RGBA')
def bounds(node, pts, with_w):
    lo, hi=pts.min(axis=0),pts.max(axis=0)
    def xyz(key, values):
        elem=node.find(key)
        for k,v in zip('xyz',values):elem.set(k,f'{v:.7g}')
        if with_w: elem.set('w',f'{values[0]:.7g}')
    xyz('BoundingBoxMin',lo);xyz('BoundingBoxMax',hi)
    if not with_w:
        center=(hi+lo)/2;xyz('BoundingSphereCenter',center)
        node.find('BoundingSphereRadius').set('value',f'{np.linalg.norm(pts-center,axis=1).max():.7g}')
def numbers(values): return ' '.join(f'{v:.7g}' for v in values)
for drawable in root:
    shaders=drawable.find('ShaderGroup/Shaders')
    diffuse=shaders[0].findtext('Parameters/Item[@name="DiffuseSampler"]/Name')
    component=diffuse.split('_')[0]
    for s in list(shaders)[1:]: shaders.remove(s)
    selected=[g for g in meshes if slot(g['material'])==component]
    keys=list(dict.fromkeys(g['material'] for g in selected))
    columns=4 if len(keys)>2 else len(keys); rows=math.ceil(len(keys)/columns)
    cell=1024 if component=='head' else 256 if component=='teef' else 64
    atlas=Image.new('RGBA',(columns*cell,rows*cell),(90,60,55,255)); normal=Image.new('RGBA',atlas.size,(128,128,255,255))
    for j,key in enumerate(keys):
        mat=materials[key];xy=(j%columns*cell,j//columns*cell)
        atlas.paste(tinted(mat,cell),xy)
        if mat.get('normal'):
            with Image.open(mat['normal']) as nm: normal.paste(nm.convert('RGBA').resize((cell,cell),Image.Resampling.LANCZOS),xy)
    for tex in textures:
        name=tex.findtext('Name')
        if not name.startswith(component+'_'): continue
        img=atlas if '_diff_' in name else normal if '_normal_' in name else Image.new('RGBA',(16,16),(30,30,30,255))
        levels=dds(img,work/(name+'.dds'));tex.find('Width').set('value',str(img.width));tex.find('Height').set('value',str(img.height));tex.find('MipLevels').set('value',str(levels))
    high=drawable.find('DrawableModelsHigh/Item/Geometries'); geom_template=copy.deepcopy(high[0]);high.clear();allpts=[]
    for g in selected:
        geom=copy.deepcopy(geom_template);geom.find('ShaderIndex').set('value','0');cell_id=keys.index(g['material'])
        pts=np.array([r[0] for r in g['rows']]);allpts.append(pts);bounds(geom,pts,True)
        lines=[]
        for p,w,b,n,(u,v),tan in g['rows']:
            # A half-texel border keeps adjacent material tiles from bleeding.
            u=(.5+min(1,max(0,u))*(cell-1))/cell;v=(.5+(1-min(1,max(0,v)))*(cell-1))/cell
            uv=[(cell_id%columns+u)/columns,(cell_id//columns+v)/rows]
            lines.append('   '.join((numbers(p),numbers(w),numbers(b),numbers(n),'255 128 0 255','1 1 1 0',numbers(uv),numbers(tan))))
        geom.find('VertexBuffer/Data').text='\n'+'\n'.join(lines)+'\n'
        geom.find('IndexBuffer/Data').text='\n'+'\n'.join(numbers(g['indices'][i:i+24]) for i in range(0,len(g['indices']),24))+'\n'
        high.append(geom)
    limits=np.concatenate(allpts);bounds(drawable,limits,False)
    print(component,len(selected),'sections',len(limits),'vertices',limits.min(0),limits.max(0))
ET.ElementTree(root).write(work/'jackedkyle.ydd.xml',encoding='utf-8')
ET.ElementTree(textures).write(work/'jackedkyle.ytd.xml',encoding='utf-8')
