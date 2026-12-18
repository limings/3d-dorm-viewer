"""Convert the Jinke dormitory DXF paper-space plans into a local 3D atlas."""
import argparse
import json
import math
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path
from xml.sax.saxutils import escape

import ezdxf
from ezdxf import bbox
import numpy as np
from ezdxf.path import make_path
from ezdxf.math import Vec3
from shapely.geometry import LineString, MultiLineString, Polygon, box
import re

PLAN = '信息设施及建筑设备管理系统'
SECURITY = '公共安全系统'
ACCESS = re.compile('门磁力锁|摆闸|道闸')
LAYERS = {'ZN-3.2 综合布线系统', 'ZN-综合布线', 'ZN-3.6 信息网络系统'}
GEOMETRY = {'LINE', 'LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'SPLINE'}
FLOORS = {'一层平面图':[1], '二层平面图':[2], '三层平面图':[3],
          '四~八层平面图':list(range(4,9)), '九层平面图':[9], '地下一层平面图':[0], '屋顶层平面图':[10]}


def lines(e):
    if e.dxftype() == 'LINE':
        return np.array([[e.dxf.start.x,e.dxf.start.y],[e.dxf.end.x,e.dxf.end.y]])
    pts = list(make_path(e).flattening(18, segments=4))
    return np.array([(p.x,p.y) for p in pts], dtype=float).reshape(-1,2)


def category(layer):
    if layer == 'CABLETRAY_PDS': return 'tray'
    if layer == '0': return '0'
    if 'AXIS' in layer: return 'axis'
    if ('DOOR' in layer.upper() or '门构件' in layer) and 'TEXT' not in layer: return 'door'
    if 'WINDOW' in layer.upper() and 'TEXT' not in layer: return 'window'
    if 'WALL' in layer.upper() or 'COLUMN' in layer.upper(): return 'wall'
    if any(s in layer.upper() for s in ['WINDOW_TEXT','DOTE','DIM','TEXT','HATCH','填充']): return None
    if layer.startswith(('AJH_','A-WIND','A-DOOR')): return 'detail'
    return None


def model_geometry(doc):
    # Cache geometry in block-local coordinates. Preserve inherited layer 0 until insertion.
    def collect(entities):
        parts = defaultdict(list)
        for e in entities:
            typ, layer = e.dxftype(), e.dxf.layer
            kind = category(layer)
            if typ=='TEXT' and layer in ('AJH_PUB_TEXT','_A01-房间名称','rname','PUB_TEXT'):
                name=e.plain_text().strip()
                if len(name)<=16 and not re.search(r'[：:（）]|^间$|^机房层$',name) and re.search('宿舍|门厅|入口|出口|出入口|室|间|走廊|楼梯|电梯|大厅|阳台|卫生|盥洗|房|值班|库|开水|前厅',name) and not re.search('平面图|详图|放大|尺寸|系统|疏散距离|详见|安装',name):
                    parts['room:'+name].append(np.array([[e.dxf.insert.x,e.dxf.insert.y]]))
            if typ == 'INSERT':
                if 'DorLib' in e.dxf.name: kind='door'
                if 'WINLIB' in e.dxf.name.upper(): kind='window'
                if e.dxf.name == '_AXISO':
                    tag = e.get_attrib_text('A','')
                    if tag: parts['axis:'+tag].append(np.array([[e.dxf.insert.x,e.dxf.insert.y]]))
                for insert in (e.multi_insert() if e.mcount>1 else [e]):
                    matrix=np.array(list(insert.matrix44())).reshape(4,4)
                    for sub,vertices in block(insert.dxf.name).items():
                        key = kind if sub=='0' else sub
                        if key: parts[key].append(vertices @ matrix[:2,:2] + matrix[3,:2])
            elif typ in GEOMETRY and kind:
                pts=lines(e)
                if len(pts)>1: parts[kind].append(np.stack([pts[:-1],pts[1:]],axis=1).reshape(-1,2))
        return {k:np.concatenate(v) for k,v in parts.items()}

    @lru_cache(None)
    def block(name):
        return collect(doc.blocks[name])
    return collect(doc.modelspace())


def clip_segments(vertices, bounds):
    seg=vertices.reshape(-1,2,2)
    lo,hi=np.array(bounds[:2]),np.array(bounds[2:])
    hits=seg[((seg.max(axis=1)>=lo)&(seg.min(axis=1)<=hi)).all(axis=1)]
    inside=((hits>=lo)&(hits<=hi)).all(axis=(1,2))
    groups=[hits[inside].reshape(-1,2)]
    rect=box(*bounds)
    for pair in hits[~inside]:
        geom=LineString(pair).intersection(rect)
        if geom.geom_type=='LineString' and not geom.is_empty:
            groups.append(np.array(geom.coords))
    return np.concatenate(groups)


def rect(v):
    c=v.dxf.center
    return (c.x-v.dxf.width/2,c.y-v.dxf.height/2,c.x+v.dxf.width/2,c.y+v.dxf.height/2)


def contains(bounds, x, y):
    return bounds[0]<=x<=bounds[2] and bounds[1]<=y<=bounds[3]


def project_config(v):
    if not v.is_top_view or abs(v.dxf.view_twist_angle)>1e-8 or v.has_extended_clipping_path:
        raise ValueError(f'Unsupported viewport geometry {v.dxf.handle}')
    scale=v.dxf.height/v.dxf.view_height
    offset=np.array([v.dxf.center.x,v.dxf.center.y])-scale*np.array([
        v.dxf.view_center_point.x+v.dxf.view_target_point.x,
        v.dxf.view_center_point.y+v.dxf.view_target_point.y])
    return scale,offset


def write_json(path,obj):
    path.write_text(json.dumps(obj,ensure_ascii=False,separators=(',',':'),allow_nan=False),encoding='utf-8')


def extract(doc,path):
    layout=doc.layouts.get(PLAN)
    safety=doc.layouts.get(SECURITY)
    model=model_geometry(doc)
    vps=[v for v in layout.query('VIEWPORT') if v.dxf.id>1]
    mains=sorted([v for v in vps if v.dxf.width>100000],key=lambda v:v.dxf.center.y)
    sheets=sorted([e for e in layout.query('INSERT') if e.get_attrib_text('图名_002','') in FLOORS],key=lambda e:e.dxf.insert.y)
    if len(sheets)!=5 or len(mains)!=5: raise ValueError('Expected five plan sheets')
    security_frames=[e for e in safety.query('INSERT') if e.get_attrib_text('图名_002','') in FLOORS]
    security_views=[v for v in safety.query('VIEWPORT') if 150000<v.dxf.width<165000]
    def by_sheet(frame,views):
        return min(views,key=lambda v:abs(v.dxf.center.y-frame.dxf.insert.y-63075))
    by_title={e.get_attrib_text('图名_002'):by_sheet(e,security_views) for e in security_frames}
    entries=[(v,f,layout) for v,f in zip(mains,sheets)]
    entries.extend((by_title[e.get_attrib_text('图名_002')],e,safety) for e in security_frames
                   if FLOORS[e.get_attrib_text('图名_002')][0] in (0,10))
    entries.sort(key=lambda pair:FLOORS[pair[1].get_attrib_text('图名_002')][0])
    aps=[e for e in layout.query('INSERT') if e.dxf.name.startswith('ZN-') and 'AP' in e.dxf.name]
    wires=[(e,lines(e)) for e in layout if e.dxftype() in GEOMETRY and e.dxf.layer in LAYERS]
    meta=[]; all_ap=[]; report=[]
    for main,frame,sheet_layout in entries:
        title=frame.get_attrib_text('图名_002')
        floors=FLOORS[title]
        small=sorted([v for v in vps if sheet_layout==layout and v.dxf.width<100000 and contains(rect(main),v.dxf.center.x,v.dxf.center.y)],key=lambda v:v.dxf.center.y)
        # Give overlaid room-detail viewports priority over the main viewport.
        views=small+[main]
        def owner(x,y):
            return next((v.dxf.handle for v in views if contains(rect(v),x,y)),None)
        sheet=frame.get_attrib_text('图号')
        for j,v in enumerate([main]+small):
            key=f'p{floors[0]}'+(f'-d{j}' if j else '')
            scale,offset=project_config(v)
            pb=rect(v)
            bounds=(*((np.array(pb[:2])-offset)/scale),*((np.array(pb[2:])-offset)/scale))
            marks=[]
            for layer,pts in model.items():
                if layer.startswith('axis:'):
                    for pt in pts[((pts>=bounds[:2])&(pts<=bounds[2:])).all(axis=1)]:
                        marks.append((layer[5:],pt))
            # Align the floor plans by CAD axes 2 and C. The local Y origin is 10.4 m south of C.
            xs=[pt[0] for tag,pt in marks if tag=='2']
            ys=[pt[1]-10400 for tag,pt in marks if tag=='C']
            origin=np.array([np.median(xs),min(ys)]) if xs and ys and not j else (np.array(bounds[:2])+bounds[2:])/2
            paper_origin=origin*scale+offset
            def local(p): return np.round((np.array(p)-paper_origin)/scale/1000,4).tolist()
            ap=[]
            for e in aps:
                p=e.dxf.insert
                if owner(p.x,p.y)!=v.dxf.handle: continue
                ext=bbox.extents([e])
                symbol=[*local([ext.extmin.x,ext.extmin.y]),*local([ext.extmax.x,ext.extmax.y])]
                ap.append(dict(id=e.dxf.handle,type=e.dxf.name[3:],layer=e.dxf.layer,p=local([p.x,p.y]),box=symbol))
                all_ap.append(e.dxf.handle)
            entrances=[]
            if not j:
                safety_vp=by_title[title]
                security_scale,security_offset=project_config(safety_vp)
                security_bounds=rect(safety_vp)
                security_layers={'ZN-5.2.3 出入口控制系统','ZN-5.2.2 视频安防监控系统','ZN-5.2.1 入侵报警系统'}
                for entity in safety.query('INSERT'):
                    pt=entity.dxf.insert
                    if not contains(security_bounds,pt.x,pt.y):continue
                    if sheet_layout!=safety and not ACCESS.search(entity.dxf.name):continue
                    if entity.dxf.layer not in security_layers and not ACCESS.search(entity.dxf.name):continue
                    xy=(np.array([pt.x,pt.y])-security_offset)/security_scale
                    paper=xy*scale+offset
                    if owner(*paper)!=v.dxf.handle:continue
                    entrances.append(dict(id=entity.dxf.handle,type=entity.dxf.name.removeprefix('ZN-'),
                                          layer=entity.dxf.layer,p=local(paper),layout=SECURITY,
                                          sheet=next(f.get_attrib_text('图号') for f in security_frames if f.get_attrib_text('图名_002')==title)))
            routes=[]
            area=box(*pb)
            if not j:
                for detail in small: area=area.difference(box(*rect(detail)))
            input_wires=wires if sheet_layout==layout else [
                (e,lines(e)) for e in safety if e.dxftype() in GEOMETRY and e.dxf.layer.startswith(('ZN-5.2.','ZN-3.2'))]
            for e,pts in input_wires:
                if len(pts)<2 or (pts.min(axis=0)>pb[2:]).any() or (pts.max(axis=0)<pb[:2]).any(): continue
                cut=LineString(pts).intersection(area)
                pieces=cut.geoms if hasattr(cut,'geoms') else [cut]
                for piece in pieces:
                    if piece.geom_type=='LineString' and piece.length>0:
                        routes.append(dict(id=e.dxf.handle,layer=e.dxf.layer,p=local(piece.coords)))
            for r in routes:
                r['apEnds']=[a['id'] for a in ap if any(contains(a['box'],*pt) for pt in (r['p'][0],r['p'][-1]))]
            layers={}; buf=[]
            rooms=[]
            for k,verts in model.items():
                if k.startswith('room:'):
                    for pt in verts[((verts>=bounds[:2])&(verts<=bounds[2:])).all(axis=1)]:
                        if owner(*(pt*scale+offset))==v.dxf.handle: rooms.append(dict(type=k[5:],p=np.round((pt-origin)/1000,4).tolist()))
            devices=[]
            for e in layout.query('INSERT'):
                name=e.dxf.name
                if sheet_layout==safety or e.dxf.handle in all_ap or 'template' in name.lower() or owner(e.dxf.insert.x,e.dxf.insert.y)!=v.dxf.handle: continue
                devices.append(dict(id=e.dxf.handle,type=name.removeprefix('ZN-'),layer=e.dxf.layer,p=local([e.dxf.insert.x,e.dxf.insert.y])))
            slab=[]
            for kind in ['wall','detail','axis','tray','door','window']:
                vertices=clip_segments(model[kind],bounds)
                if not j and small and len(vertices):
                    # Main model geometry underneath overlaid detail windows is masked.
                    for other in small:
                        b=rect(other)
                        hidden=(*((np.array(b[:2])-offset)/scale),*((np.array(b[2:])-offset)/scale))
                        seg=vertices.reshape(-1,2,2)
                        possible=((seg.max(axis=1)>=hidden[:2])&(seg.min(axis=1)<=hidden[2:])).all(axis=1)
                        kept=[seg[~possible].reshape(-1,2)]
                        mask=box(*hidden)
                        for line in seg[possible]:
                            rem=LineString(line).difference(mask)
                            for part in rem.geoms if hasattr(rem,'geoms') else [rem]:
                                if part.geom_type=='LineString' and not part.is_empty: kept.append(np.array(part.coords))
                        vertices=np.concatenate(kept)
                if kind=='wall' and len(vertices):
                    # Reconstruct a schematic slab footprint from the connected wall clusters.
                    seg=((vertices-origin)/1000).reshape(-1,2,2)
                    good=seg[np.linalg.norm(seg[:,1]-seg[:,0],axis=1)>0.015]
                    footprint=MultiLineString(good.tolist()).buffer(.9,quad_segs=1,join_style='mitre').buffer(-.83,quad_segs=1,join_style='mitre')
                    for poly in footprint.geoms if footprint.geom_type=='MultiPolygon' else [footprint]:
                        if poly.geom_type=='Polygon' and poly.area>8: slab.append(np.round(poly.exterior.simplify(.09).coords,3).tolist())
                layers[kind]=len(vertices)//2
                buf.append(np.array((vertices-origin)/1000,dtype='<f4'))
            np.concatenate(buf).tofile(path/(key+'.bin'))
            checks=[]
            for tag,pt in marks:
                if tag not in ['1','A','2','B','C','D']: continue
                mapped=v.get_transformation_matrix().transform(Vec3(*pt,0))
                err=np.linalg.norm(np.array([mapped.x,mapped.y])-(pt*scale+offset))
                checks.append([tag,*np.round(pt,2),round(float(err),7)])
            data=dict(ap=ap,rooms=rooms,entrances=entrances,devices=devices,slabs=slab,routes=routes,layers=layers,modelOrigin=origin.tolist(),paperOrigin=paper_origin.tolist(),
                      scale=scale,viewport=v.dxf.handle,axes=[[tag,*np.round((pt-origin)/1000,3)] for tag,pt in marks])
            write_json(path/(key+'.json'),data)
            meta.append(dict(key=key,title=title if not j else ('宿舍立面大样' if j==1 else ('无障碍宿舍大样' if len(small)==3 and j==2 else '宿舍平面大样')),floors=floors,sheet=sheet,
                             detail=j,layout=sheet_layout.name,aps=len(ap),routes=len(set(r['id'] for r in routes))))
            report.append(dict(key=key,axisA=sorted(set(round(p[1],1) for t,p in marks if t=='A')),
                           axis2=sorted(set(round(p[0],1) for t,p in marks if t=='2')),checks=checks,layers=layers))
    assert len(all_ap)==len(set(all_ap))==len(aps)
    return meta,report


def schematic(doc,path):
    # Campus network drawing on the system layout. Keep CAD text as selectable SVG text.
    bounds=(0,-164500,85000,-93800)
    clip=box(*bounds)
    paths=[]; labels=[]; aps=[]
    def walk(e,depth=0,ap=False):
        typ=e.dxftype()
        if typ=='INSERT':
            p=e.dxf.insert
            if depth==0 and not contains(bounds,p.x,p.y):return
            ap=ap or (e.dxf.name.startswith('ZN-') and 'AP' in e.dxf.name)
            if ap and depth==0: aps.append(e.dxf.handle)
            for item in e.virtual_entities():walk(item,depth+1,ap)
            for item in e.attribs:walk(item,depth+1,ap)
        elif typ in GEOMETRY:
            pts=lines(e)
            if len(pts)<2 or (pts.min(axis=0)>bounds[2:]).any() or (pts.max(axis=0)<bounds[:2]).any():return
            d='M'+' '.join(f'{x:.1f},{-y:.1f}' for x,y in pts)
            paths.append(f'<path d="{d}" stroke="{("#007c66" if ap else "#516678")}"/>')
        elif typ in ('TEXT','ATTRIB','MTEXT'):
            p=e.dxf.insert
            if not contains(bounds,p.x,p.y):return
            h=e.dxf.char_height if typ=='MTEXT' else e.dxf.height
            for j,s in enumerate(e.plain_text().splitlines()):
                labels.append(f'<text x="{p.x:.1f}" y="{-p.y+j*h*1.3:.1f}" font-size="{h*1.12:.1f}" transform="rotate({-e.dxf.get("rotation",0):.2f} {p.x:.1f} {-p.y:.1f})">{escape(s)}</text>')
    for e in doc.layouts.get('系统图'):walk(e)
    (path/'system.svg').write_text('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 93800 85000 70700"><rect x="0" y="93800" width="85000" height="70700" fill="#f7faf9"/><g fill="none" stroke-width="22">'+''.join(paths)+'</g><g fill="#183346" font-family="Microsoft YaHei,sans-serif">'+''.join(labels)+'</g></svg>',encoding='utf-8')
    return len(aps)


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dxf',type=Path)
    parser.add_argument('--out',type=Path,default=Path(__file__).resolve().parents[1]/'public/data')
    args=parser.parse_args(); args.out.mkdir(exist_ok=True,parents=True)
    doc=ezdxf.readfile(args.dxf)
    views,report=extract(doc,args.out)
    count=schematic(doc,args.out)
    write_json(args.out/'index.json',dict(layout=PLAN,views=views,systemAP=count))
    write_json(args.out/'checks.json',report)
    print([(v['key'],v['aps'],v['routes']) for v in views])



