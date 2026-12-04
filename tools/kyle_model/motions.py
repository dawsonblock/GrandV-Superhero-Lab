"""Retarget selected full-body actions from Kyle's Blender project to native GTA tracks."""
import json, math, sys
from pathlib import Path
from xml.etree import ElementTree as ET
import bpy
from mathutils import Quaternion

work=Path(sys.argv[sys.argv.index('--')+1]); scene=bpy.context.scene
arm=next(o for o in scene.objects if o.type=='ARMATURE')
rig=ET.parse(work/'rig.xml').getroot()
names=[b.findtext('Name') for b in rig]
parents=[int(b.find('ParentIndex').get('value')) for b in rig]
local=[]; world=[]
for node,parent in zip(rig,parents):
    q=Quaternion(tuple(float(node.find('Rotation').get(c)) for c in 'wxyz'))
    local.append(q);world.append(world[parent] @ q if parent>=0 else q)
selected=[i for i,n in enumerate(names) if n.startswith('SKEL_') and n!='SKEL_ROOT' and n in arm.pose.bones]
result={}
# Keep root translation under arena physics so the footwork and controller share one position.
arm.animation_data_clear(); ad=arm.animation_data_create()
for label in ('Idle','Walk','Run','Flex'):
    act=bpy.data.actions[label];ad.action=act
    if len(act.slots):ad.action_slot=act.slots[0]
    first,last=act.frame_range;duration=(last-first)*scene.render.fps_base/scene.render.fps
    frames=max(2,min(181,round(duration*24)+1))
    curves={i:[] for i in selected}
    for frame in range(frames):
        f=first+(last-first)*frame/(frames-1);scene.frame_set(int(f),subframe=f-int(f)); current=[]
        for i,n in enumerate(names):
            p=parents[i];par=current[p] if p>=0 else Quaternion()
            if i in curves:
                b=arm.pose.bones[n]; rest=(arm.matrix_world @ b.bone.matrix_local).to_quaternion()
                posed=(arm.matrix_world @ b.matrix).to_quaternion(); target=posed @ rest.inverted() @ world[i]
                q=(par.inverted() @ target).normalized(); prev=curves[i][-1] if curves[i] else None
                values=[q.x,q.y,q.z,q.w]
                if prev and sum(x*y for x,y in zip(values,prev))<0: values=[-v for v in values]
                curves[i].append(values);current.append(target)
            else:current.append(par @ local[i])
    name='kyle_'+label.lower()
    result[name]={'seconds':duration,'frames':frames,'tracks':{rig[i].find('Tag').get('value'):curve for i,curve in curves.items()}}
    print(label,'sampled',frames,'frames;',len(curves),'rotation tracks',flush=True)
(work/'motions.json').write_text(json.dumps(result,separators=(',',':')))
