"""Run inside Blender on the animated Jacked Kyle scene; emit a skinned GTA bind mesh."""
import json
import math
import sys
from collections import defaultdict
from pathlib import Path
from xml.etree import ElementTree as ET

import bpy
from mathutils import Quaternion, Vector

work = Path(sys.argv[sys.argv.index('--') + 1])
arm = next(o for o in bpy.context.scene.objects if o.type == 'ARMATURE')
scene = bpy.context.scene
visible_body = [o for o in scene.objects if o.type=='MESH' and o.vertex_groups and not o.hide_render]
deps = bpy.context.evaluated_depsgraph_get()
source_z = []
for obj in visible_body:
    current = obj.evaluated_get(deps)
    source_z.extend((current.matrix_world @ v.co).z for v in current.data.vertices)
standing_height = max(source_z)-min(source_z)
rig_nodes = list(ET.parse(work / 'rig.xml').getroot())
names = [n.findtext('Name') for n in rig_nodes]
parents = [int(n.find('ParentIndex').get('value')) for n in rig_nodes]
heads, rotations = [], []
for n, parent in zip(rig_nodes, parents):
    pos = Vector(tuple(float(n.find('Translation').get(k)) for k in 'xyz'))
    rot = Quaternion(tuple(float(n.find('Rotation').get(k)) for k in 'wxyz'))
    heads.append(heads[parent] + rotations[parent] @ pos if parent >= 0 else pos)
    rotations.append(rotations[parent] @ rot if parent >= 0 else rot)

def source_name(n):
    if n in arm.data.bones: return n
    return next((b.name for b in arm.data.bones if b.name.lower()==n.lower()),None)

# Keep the posed muscle scales, including Kyle's shoulder and upper-arm build,
# while taking motion out of the geometry being fitted to the game's bind pose.
scales = {bone.name:bone.scale.copy() for bone in arm.pose.bones}
arm.animation_data_clear()
for bone in arm.pose.bones:
    bone.matrix_basis.identity()
    bone.location = (0,0,0)
    bone.rotation_mode = 'QUATERNION'
    bone.rotation_quaternion = (1,0,0,0)
    bone.scale = scales[bone.name]
bpy.context.view_layer.update()
deps = bpy.context.evaluated_depsgraph_get()
source_heads = {b.name:arm.matrix_world @ b.head for b in arm.pose.bones}
ids = {n:i for i,n in enumerate(names) if n.startswith('SKEL_') and source_name(n)}
h = ids['SKEL_Head']
def group_id(name):
    b = arm.data.bones.get(name)
    while b:
        if b.name in ids: return ids[b.name]
        if b.name.startswith(('FACIAL','FB_')): return h
        b = b.parent
    return ids['SKEL_Pelvis']

tips = {'Thigh':'Calf','Calf':'Foot','Foot':'Toe0','UpperArm':'Forearm','Forearm':'Hand','Hand':'Finger10'}
align = {}
for n,i in ids.items():
    tip=next((n[:-len(suffix)] + end for suffix,end in tips.items() if n.endswith('_'+suffix)),None)
    q=Quaternion()
    if tip in ids:
        a=source_heads[tip]-source_heads[n]; b=heads[ids[tip]]-heads[i]
        if min(a.length,b.length)>.001: q=a.rotation_difference(b)
    align[i]=(q,heads[i] - q @ source_heads[n])

def bind_weights(vertex, groups):
    accum=defaultdict(float)
    for g in vertex.groups:
        if g.weight>0: accum[groups[g.group]]+=g.weight
    top=sorted(accum.items(),key=lambda e:-e[1])[:4] or [(h,1.)]
    den=sum(w for _,w in top)
    return [(i,w/den) for i,w in top]

def point(p, weights):
    return sum(((align[i][0] @ p+align[i][1])*w for i,w in weights), Vector((0,0,0)))

def normal(v, weights):
    return sum(((align[i][0] @ v)*w for i,w in weights),Vector((0,0,0))).normalized()

def row(p,n,t,sign,uv,weights):
    ids0=[i for i,_ in weights]; w=[round(255*k) for _,k in weights];w[0]+=255-sum(w)
    return [list(p),w+[0]*(4-len(w)),ids0+[0]*(4-len(ids0)),list(n),list(uv),[*t,sign]]

materials={}; geometries=[]
for obj in scene.objects:
    if obj.type!='MESH' or obj.hide_render or not obj.vertex_groups: continue
    o=obj.evaluated_get(deps); mesh=o.to_mesh(); mesh.calc_loop_triangles(); mesh.calc_tangents()
    groups=[group_id(g.name) for g in obj.vertex_groups]
    # Preserve the source triangles, UV seams and custom corner normals.
    norm_matrix=o.matrix_world.to_3x3().inverted().transposed()
    weights=[bind_weights(v,groups) for v in mesh.vertices]
    positions=[point(o.matrix_world @ v.co,weights[v.index]) for v in mesh.vertices]
    uv=mesh.uv_layers.active.data
    for mi,material in enumerate(mesh.materials):
        tris=[t for t in mesh.loop_triangles if t.material_index==mi]
        if not tris: continue
        nodes=material.node_tree.nodes; image=nodes.get('Image Texture')
        if not image or not image.image: continue
        key=image.image.name; im2=nodes.get('Image Texture.001'); mix=nodes.get('Mix (Legacy)')
        shade=next((n for n in nodes if n.type=='MIX_RGB' and n.inputs[2].is_linked),None)
        materials[key]={'file':bpy.path.abspath(image.image.filepath),'normal':bpy.path.abspath(im2.image.filepath) if im2 and im2.image else None,
                        'tint':list(mix.inputs[2].default_value)[:3] if mix and not mix.inputs[2].is_linked else [1,1,1], 'shadow':shade.inputs[0].default_value if shade else 0}
        rows=[]; indices=[]; seen={}
        for tri in tris:
            order=list(tri.loops)
            if o.matrix_world.to_3x3().determinant()<0: order.reverse()
            for li in order:
                loop=mesh.loops[li];vi=loop.vertex_index
                sig=(vi,tuple(round(v,5) for v in uv[li].uv),tuple(round(v,4) for v in loop.normal),round(loop.bitangent_sign))
                if sig not in seen:
                    n=normal(norm_matrix @ loop.normal,weights[vi]); t=normal(o.matrix_world.to_3x3() @ loop.tangent,weights[vi])
                    seen[sig]=len(rows);rows.append(row(positions[vi],n,t,loop.bitangent_sign,uv[li].uv,weights[vi]))
                indices.append(seen[sig])
        geometries.append({'material':key,'rows':rows,'indices':indices})
    o.to_mesh_clear()

# Convert a sample of the original hair curves to tapered strips attached to the
# head. Blender curve primitives themselves cannot be drawn by a GTA ped.
hairkey='groom';materials[hairkey]={'color':[62,40,29]}
for obj in scene.objects:
    if obj.type!='CURVES' or obj.hide_render: continue
    rows=[];indices=[]; curves=obj.data.curves; density=400 if obj.name.startswith('hair_') else 250
    for c in list(curves)[::max(1,len(curves)//density)]:
        pts=c.points
        if len(pts)<2:continue
        sample=[pts[round(j*(len(pts)-1)/4)] for j in range(5)]
        ps=[point(obj.matrix_world @ p.position,[(h,1)]) for p in sample]
        start=len(rows)
        for j,pos in enumerate(ps):
            tang=(ps[min(4,j+1)]-ps[max(0,j-1)]).normalized()
            n=(pos-heads[h]).normalized(); side=tang.cross(n).normalized()
            width=(.0027 if obj.name.startswith('hair_') else .0018)*(1-.90*j/4)
            for sign in [-1,1]: rows.append(row(pos+side*(width*sign),n,side,1,(.5,.5),[(h,1)]))
        for j in range(4):
            a=start+2*j; indices.extend([a,a+1,a+2,a+1,a+3,a+2,a+2,a+1,a,a+2,a+3,a+1])
    geometries.append({'material':hairkey,'rows':rows,'indices':indices})
(work/'geometry.json').write_text(json.dumps({'standingHeight':standing_height,'materials':materials,'meshes':geometries},separators=(',',':')))
print('Exported',len(geometries),'mesh sections',sum(len(g['indices'])//3 for g in geometries),'triangles')
