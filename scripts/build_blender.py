"""Run with Blender --background --factory-startup --python scripts/build_blender.py."""
import bpy
import json
import math
import numpy as np
from pathlib import Path
from mathutils import Vector

ROOT=Path(__file__).resolve().parents[1]
DATA=ROOT/'public/data'
OUT=ROOT/'models'
OUT.mkdir(exist_ok=True)
bpy.ops.wm.read_factory_settings(use_empty=True)
scene=bpy.context.scene
scene.unit_settings.system='METRIC'
scene.unit_settings.length_unit='METERS'
palette={'wall':(.56,.72,.74),'door':(.80,.53,.24),'window':(.18,.62,.75),'slab':(.17,.30,.33),'AP':(.13,.86,.58),'device':(.32,.64,.88),'wire':(.95,.56,.12),'branch':(.12,.87,.56),'room':(.8,.86,.85),'access':(.91,.59,.28),'facade':(.53,.66,.61),'glass':(.09,.23,.27),'roof':(.41,.56,.54),'tray':(.49,.33,.88)}
mats={}
for key,col in palette.items():
    m=bpy.data.materials.new(key);m.diffuse_color=(*col,1);m.use_nodes=True
    shader=m.node_tree.nodes.get('Principled BSDF');shader.inputs['Base Color'].default_value=(*col,1);shader.inputs['Roughness'].default_value=.83
    mats[key]=m

def collection(name,parent):
    col=bpy.data.collections.new(name);parent.children.link(col);return col

def mesh(name,verts,faces,kind,col):
    data=bpy.data.meshes.new(name);data.from_pydata(verts,[],faces);data.materials.append(mats[kind]);data.update()
    obj=bpy.data.objects.new(name,data);col.objects.link(obj);obj['category']=kind
    return obj

def standing(name,segments,low,high,kind,col):
    verts=[];faces=[]
    for (x,y),(u,v) in segments:
        length=math.hypot(x-u,y-v)
        if length<.025 or (kind=='door' and not .54<length<2.6):continue
        i=len(verts);verts.extend([(x,y,low),(u,v,low),(u,v,high),(x,y,high)])
        faces.append((i,i+1,i+2,i+3))
    return mesh(name,verts,faces,kind,col) if faces else None

def unit_marker(kind):
    n=16 if kind=='AP' else 4
    verts=[(math.cos(math.tau*i/n+math.pi/4),math.sin(math.tau*i/n+math.pi/4),z) for z in (0,1) for i in range(n)]
    faces=[tuple(reversed(range(n))),tuple(range(n,2*n))]+[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
    m=bpy.data.meshes.new(kind);m.from_pydata(verts,[],faces);m.materials.append(mats[kind]);return m

markers={k:unit_marker(k) for k in ('AP','device','access')}
def draw_cables(routes,kind,col,height):
    if not routes:
        return
    names={'wire':'综合布线','branch':'AP 相接线段','tray':'桥架'}
    curve=bpy.data.curves.new(names[kind],'CURVE')
    curve.dimensions='3D'
    curve.bevel_depth={'wire':.09,'branch':.17,'tray':.10}[kind]
    curve.bevel_resolution=1
    curve.materials.append(mats[kind])
    for route in routes:
        points=route['p']
        spline=curve.splines.new('POLY')
        spline.points.add(len(points)-1)
        spline.points.foreach_set('co',[n for x,y in points for n in (x,y,height,1)])
    obj=bpy.data.objects.new(names[kind],curve)
    col.objects.link(obj)
    obj['cad_handles']=','.join(route['id'] for route in routes)


def add_exterior(data, shell, z, height):
    for ring in data.get('outline',[]):
        loop=ring[:-1]
        if len(loop)<3:
            continue
        verts=[(x,y,z+dz) for dz in (0,height) for x,y in loop]
        n=len(loop)
        faces=[(i,(i+1)%n,(i+1)%n+n,i+n) for i in range(n)]
        mesh('拟合外墙',verts,faces,'facade',shell)
        mesh('楼板轮廓',verts,[tuple(range(n,n*2))],'roof',shell)
    standing('沿外墙投影的窗面',data.get('facadeWindows',[]),z+1.09,z+2.34,'glass',shell)

root=collection('金科学生宿舍 · CAD模型',scene.collection)
root['说明']='CAD XY；竖向示意。按 2/C 轴定位。楼板轮廓由墙线推算。'
root['楼层数']=11
root['模型版本']='楼宇与 WLAN 布线'
exterior=collection('楼宇外观',root)
interior=collection('楼层剖切与 WLAN 布线',root)
views=json.loads((DATA/'index.json').read_text(encoding='utf8'))['views']
for view in views:
    key=view['key']
    if view['detail']==1:continue # elevations have their own flat viewer
    d=json.loads((DATA/(key+'.json')).read_text(encoding='utf8'))
    is_detail=bool(view['detail'])
    col=collection(key+' '+view['title'],root)
    raw=np.fromfile(DATA/(key+'.bin'),dtype='<f4').reshape(-1,2,2)
    active=[];i=0
    for kind,count in d['layers'].items():
        edges=raw[i:i+count];i+=count
        heights={'wall':(0,2.85),'door':(0,2.1),'window':(.85,2.25)}
        if kind=='tray' and len(edges):
            tray_routes=[dict(id='CABLETRAY_PDS',apEnds=[],p=edge.tolist()) for edge in edges]
            draw_cables(tray_routes,'tray',col,3.05)
        if kind in heights:
            o=standing(key+'_'+kind,edges,*heights[kind],kind,col)
            if o:active.append(o)
    verts=[];faces=[]
    for loop in d.get('outline',d['slabs']):
        top=loop[:-1]
        if len(top)<3:continue
        i=len(verts);n=len(top);verts.extend([(x,y,z) for z in (-.15,0) for x,y in top])
        faces.extend([tuple(range(i+n-1,i-1,-1)),tuple(range(i+n,i+2*n))])
        faces.extend((i+j,i+(j+1)%n,i+n+(j+1)%n,i+n+j) for j in range(n))
    if verts:active.append(mesh(key+'_slab',verts,faces,'slab',col))
    bpy.ops.object.select_all(action='DESELECT')
    for o in active:o.select_set(True)
    if active:
        bpy.ops.export_scene.gltf(filepath=str(DATA/(key+'.glb')),export_format='GLB',use_selection=True,export_extras=True,export_animations=False)
    for kind,items in [('AP',d['ap']),('device',d['devices']),('access',d['entrances'])]:
        for item in items:
            o=bpy.data.objects.new(item['type']+' · '+item['id'],markers[kind]);col.objects.link(o)
            rack='机柜' in item['type']
            o.location=(*item['p'],3.22 if kind=='AP' else 0 if rack else 1.)
            o.scale=(.30,.30,.12) if kind=='AP' else (.50,.50,1.8) if rack else (.16,.14,.19)
            o['cad_handle']=item['id'];o['cad_layer']=item['layer']
    for r in d['rooms']:
        o=bpy.data.objects.new(r['type'],None);col.objects.link(o);o.empty_display_size=.12;o.location=(*r['p'],.12)
    draw_cables([r for r in d['routes'] if not r['apEnds']],'wire',col,3.13)
    draw_cables([r for r in d['routes'] if r['apEnds']],'branch',col,3.18)
    # Store a unique editable source collection and place linked floor instances.
    root.children.unlink(col)
    col.use_fake_user=True
    if is_detail:
        examples=bpy.data.collections.get('房间大样源图') or collection('房间大样源图',root)
        examples.children.link(col);examples.hide_viewport=True;examples.hide_render=True
    else:
        for floor in view['floors']:
            inst=bpy.data.objects.new(f'{floor:02}F · '+view['sheet'],None);interior.objects.link(inst)
            inst.instance_type='COLLECTION';inst.instance_collection=col;inst.location.z=-5.4 if floor==0 else (floor-1)*3.6;inst.empty_display_size=.1
            inst['楼层']=('B1' if floor==0 else '屋顶' if floor==10 else floor);inst['示意层高_m']=3.6
            if floor>0:
                shell=collection(f'{floor:02}F 外观',exterior)
                add_exterior(d,shell,(floor-1)*3.6,1.55 if floor==10 else 3.6)
interior.hide_viewport=True
interior.hide_render=True
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            sp=area.spaces.active;sp.shading.color_type='MATERIAL';sp.overlay.show_floor=False
            sp.region_3d.view_distance=171;sp.region_3d.view_location=(31,43,15)
            sp.region_3d.view_rotation=Vector((-.7,.95,-.72)).to_track_quat('-Z','Y')
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(OUT/'金科学生宿舍.blend'),compress=True)

