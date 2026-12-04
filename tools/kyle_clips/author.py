"""Author Jacked Kyle's full-body combat clips on a GTA humanoid bind skeleton."""
import sys
from xml.etree import ElementTree as ET

import numpy as np
from scipy.spatial.transform import Rotation, Slerp

# In this bind skeleton +X is the actor's left, -Y is forward, and Z is up.
# Hand targets are relative to the pelvis in metres. Right-hand X is mirrored.
# Each pose gives the left and right hand targets, knee bend, torso pitch and twist.
GUARD = ((.34, -.20, .30), (.34, -.20, .30), 12, 5, 0)
HOOK = [
    (0, GUARD), (.33, ((.28,-.33,.44),(.49,.13,.35), 22, 10, -30)),
    (.50, ((.29,-.22,.41),(.01,-.49,.45), 11, 6, 32)),
    (.64, ((.31,-.18,.40),(-.16,-.34,.43), 10, 7, 41)), (1, GUARD)]
CLAP = [
    (0, GUARD), (.40, ((.72,.05,.46),(.72,.05,.46), 22, -8, 0)),
    (.55, ((.045,-.49,.44),(.045,-.49,.44), 16, 10, 0)),
    (.65, ((.045,-.47,.42),(.045,-.47,.42), 17, 11, 0)), (1, GUARD)]
SMASH = [
    (0, GUARD), (.16, ((.33,.05,.04),(.33,.05,.04), 47, 24, 0)),
    (.28, ((.22,-.06,.88),(.22,-.06,.88), 11,-12, 0)),
    (.63, ((.16,.00,.91),(.16,.00,.91), 35,-9, 0)),
    (.84, ((.21,-.34,.00),(.21,-.34,.00), 55, 33, 0)),
    (.90, ((.22,-.32,.04),(.22,-.32,.04), 47, 29, 0)), (1, GUARD)]
LANDING_PUNCH = [
    (0, ((.38,-.12,.46),(.29,.03,.91), 23,-8,-16)),
    (.32, ((.35,-.30,.42),(.39,.10,.88), 41,5,-25)),
    (.50, ((.40,-.70,.20),(.23,-.90,-1.45), 88,94,13)),
    (.77, ((.40,-.70,.20),(.23,-.90,-1.45), 88,94,13)),
    (1, GUARD)]


# Coordinates on the converted Kyle rig are relative to his pelvis.
RUSH = [
    (0, GUARD), (.17, ((.25,-.38,.42),(.40,.10,.32),40,38,-20)),
    (.32, ((.32,-.44,.54),(.40,.06,.17),24,36,-22)),
    (.46, ((.37,.04,.21),(.23,-.48,.46),31,31,16)),
    (.60, ((.32,-.44,.54),(.40,.06,.17),24,36,-22)),
    (.74, ((.37,.04,.21),(.23,-.48,.46),31,31,16)),
    (.85, ((.32,-.44,.54),(.40,.06,.17),26,35,-23)), (1, GUARD)]
COMBO = [
    (0, GUARD), (.16, ((.39,.06,.26),(.30,-.28,.46),33,21,22)),
    (.29, ((.04,-.63,.33),(.29,-.24,.46),22,20,-28)),
    (.40, ((.31,-.19,.43),(.44,.12,.35),29,15,-33)),
    (.53, ((.30,-.24,.47),(-.06,-.55,.44),22,20,35)),
    (.65, ((.34,-.03,-.16),(.34,-.23,.45),48,30,20)),
    (.78, ((.12,-.37,.83),(.35,-.22,.34),10,-11,-31)),
    (.87, ((.12,-.30,.85),(.32,-.21,.37),9,-9,-24)), (1, GUARD)]
STOMP = [
    (0, GUARD), (.28, ((.55,-.02,.63),(.55,-.02,.63),18,-13,15)),
    (.41, ((.51,-.04,.70),(.48,-.07,.72),14,-15,20)),
    (.51, ((.39,-.28,.11),(.44,-.24,.14),37,32,-13)),
    (.65, ((.40,-.25,.12),(.42,-.22,.16),34,27,-10)), (1, GUARD)]
OFFICER_THROW = [
    (0, GUARD), (.19, ((.30,-.35,.30),(.31,-.39,.19),32,22,-10)),
    (.31, ((.32,-.60,.23),(.24,-.90,-.90),60,76,-8)),
    (.50, ((.31,-.21,.62),(.23,-.08,.91),15,-12,-18)),
    (.61, ((.36,-.14,.64),(.32,.09,.92),24,-15,-36)),
    (.73, ((.41,.03,.33),(.10,-.56,.58),18,23,32)),
    (.84, ((.43,.08,.30),(-.07,-.48,.34),30,35,42)), (1, GUARD)]


def unit(v):
    return v / np.linalg.norm(v)


def aim(src, dst):
    a, b = unit(src), unit(dst)
    cross = np.cross(a, b)
    return Rotation.from_quat(np.r_[cross, 1 + np.dot(a, b)])


class Rig:
    def __init__(self, bones):
        self.global_rest = []
        self.pos = []
        self.bones = {}
        for node in bones:
            parent = int(node.find('ParentIndex').get('value'))
            local = Rotation.from_quat([float(node.find('Rotation').get(k)) for k in 'xyzw'])
            offset = np.array([float(node.find('Translation').get(k)) for k in 'xyz'])
            rotation = self.global_rest[parent] * local if parent >= 0 else local
            point = self.pos[parent] + self.global_rest[parent].apply(offset) if parent >= 0 else offset
            index = len(self.pos)
            self.bones[node.findtext('Name').removeprefix('SKEL_')] = (index, int(node.find('Tag').get('value')), local)
            self.pos.append(point)
            self.global_rest.append(rotation)

    def pose(self, spec, punch=False, leg_bend=None, fists=()):
        left, right, knees, pitch, twist = spec
        pose = {}
        def rotate(name, delta):
            index, _, local = self.bones[name]
            bind = self.global_rest[index]
            pose[name] = local * bind.inv() * delta * bind
        torso = Rotation.from_euler('xz', [pitch if punch else -pitch, twist], degrees=True)
        for bone, fraction in [('Pelvis', .12), ('Spine0', .31), ('Spine1', .31), ('Spine2', .26), ('Head', -.35)]:
            rotate(bone, Rotation.from_rotvec(torso.as_rotvec() * fraction))
        for side, hand, sign in [('L', left, 1), ('R', right, -1)]:
            # Solve shoulder and elbow so both palms meet at the clap contact pose.
            upper, fore, wrist = [self.pos[self.bones[side+'_'+b][0]] for b in ('UpperArm','Forearm','Hand')]
            if punch:
                pelvis=self.pos[self.bones['Pelvis'][0]]
                upper,fore,wrist=upper-pelvis,fore-pelvis,wrist-pelvis
            target = torso.inv().apply(np.array(hand) * (sign,1,1))
            reach = target - upper
            axis = unit(reach)
            a, b = np.linalg.norm(fore-upper), np.linalg.norm(wrist-fore)
            length = np.clip(np.linalg.norm(reach), abs(a-b)+.002, a+b-.002)
            along = (a*a-b*b+length*length)/(2*length)
            pole = np.array([sign*.85,.35,-.45]); sideways = unit(pole-axis*np.dot(axis,pole))
            elbow = upper + along*axis + np.sqrt(max(0,a*a-along*along))*sideways
            raised = aim(fore-upper, elbow-upper)
            bent = aim(raised.apply(wrist-fore), upper+axis*length-elbow)
            rotate(side+'_UpperArm', raised)
            rotate(side+'_Forearm', raised.inv()*bent*raised)
            rotate(side+'_Hand', Rotation.from_euler('x', -10, degrees=True))
            if side in fists:
                # Curl the four fingers into the palm throughout the strike.
                for finger in range(1,5):
                    for joint in range(3):
                        name=f'{side}_Finger{finger}{joint}'
                        if name in self.bones:
                            rotate(name,Rotation.from_euler('y',sign*(63 if joint else 52),degrees=True))
            bend = knees if leg_bend is None else leg_bend[0 if side=='L' else 1]
            for name, angle in [('Thigh', -bend), ('Calf', 1.8*bend), ('Foot', -.8*bend)]:
                rotate(side+'_'+name, Rotation.from_euler('x', angle, degrees=True))
        return pose


def text(parent, key, value):
    ET.SubElement(parent,key).text = str(value)


def attr(parent, key, value):
    ET.SubElement(parent,key,value=str(value))


def compile_xml(rig, landing_rig=None):
    root = ET.Element('ClipDictionary'); clips = ET.SubElement(root,'Clips'); anims = ET.SubElement(root,'Animations')
    for name, seconds, poses in [('heavy_hook',1.2,HOOK),('thunderclap',1.6,CLAP),('leap_smash',2.3,SMASH),('landing_punch',1.2,LANDING_PUNCH),
                                ('meteor_rush',1.8,RUSH),('wrecking_combo',1.9,COMBO),('seismic_stomp',2.1,STOMP),
                                ('officer_throw',2.4,OFFICER_THROW)]:
        key = name+'_anim'; frames = round(seconds*30)+1
        clip = ET.SubElement(clips,'Item'); text(clip,'Hash',name); text(clip,'Name','pack:/'+name)
        attr(clip,'Type','Animation'); attr(clip,'Unknown30',0); text(clip,'AnimationHash',key)
        for k,v in [('StartTime',0),('EndTime',seconds),('Rate',1)]: attr(clip,k,v)
        anim = ET.SubElement(anims,'Item'); text(anim,'Hash',key); attr(anim,'Unknown10',0)
        attr(anim,'FrameCount',frames); attr(anim,'SequenceFrameLimit',frames+1); attr(anim,'Duration',seconds); text(anim,'Unknown1C',key)
        ids = ET.SubElement(anim,'BoneIds'); seq = ET.SubElement(ET.SubElement(anim,'Sequences'),'Item')
        text(seq,'Hash',key); attr(seq,'FrameCount',frames); data = ET.SubElement(seq,'SequenceData')
        converted = name in ('landing_punch','meteor_rush','wrecking_combo','seismic_stomp','officer_throw')
        actor = (landing_rig or rig) if converted else rig
        bends = {
            'seismic_stomp': [(12,12),(13,79),(14,88),(41,19),(34,29),(12,12)],
            'meteor_rush': [(12,12),(39,28),(48,12),(14,52),(49,11),(13,51),(40,19),(12,12)]
        }.get(name, [None]*len(poses))
        fists = ('R',) if name in ('landing_punch','officer_throw') else ('L','R') if converted else ()
        times, keys = zip(*[(t,actor.pose(spec,converted,bend,fists)) for (t,spec),bend in zip(poses,bends,strict=True)])
        if name=='officer_throw':
            # Open the right hand to reach, grip during the lift, and open again on release.
            for t,pose in zip(times,keys):
                if .31<=t<=.61:continue
                for bone in pose:
                    if bone.startswith('R_Finger'):pose[bone]=actor.bones[bone][2]
        timeline = np.linspace(0,1,frames)
        for bone in sorted(keys[0],key=lambda name:rig.bones[name][1]):
            entry = ET.SubElement(ids,'Item'); attr(entry,'BoneId',rig.bones[bone][1]); attr(entry,'Track',1); attr(entry,'Unk0',1)
            channels = ET.SubElement(ET.SubElement(data,'Item'),'Channels')
            rot = Rotation.from_quat([pose[bone].as_quat() for pose in keys]); samples=Slerp(times,rot)(timeline).as_quat()
            for i in range(1,frames):
                if np.dot(samples[i],samples[i-1])<0: samples[i] *= -1
            for values in samples.T:
                ch=ET.SubElement(channels,'Item'); attr(ch,'Type','RawFloat'); text(ch,'Values',' '.join(f'{v:.8f}' for v in values))
    return root


if __name__=='__main__':
    landing_rig=Rig(ET.parse(sys.argv[3]).getroot()) if len(sys.argv)>3 else None
    ET.ElementTree(compile_xml(Rig(ET.parse(sys.argv[1]).getroot()),landing_rig)).write(sys.argv[2],encoding='utf-8',xml_declaration=True)
