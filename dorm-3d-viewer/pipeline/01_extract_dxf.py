"""Extract complete architectural, room, entrance, multi-system wiring, and schematic data from 金科学生宿舍-t3.dxf."""
from __future__ import annotations

import argparse
import json
import math
import re
from collections import Counter, defaultdict
from functools import lru_cache
from pathlib import Path
from xml.sax.saxutils import escape

import cv2
import ezdxf
from ezdxf import bbox
from ezdxf.math import Vec3
from ezdxf.path import make_path
import numpy as np
from shapely.affinity import scale as shp_scale, translate as shp_translate
from shapely.geometry import LineString, MultiLineString, Point, Polygon, box

LAYOUT_INFO = '信息设施及建筑设备管理系统'
LAYOUT_SECURITY = '公共安全系统'
LAYOUT_PA = '公共广播系统'
LAYOUT_SCHEMATIC = '系统图'

GEOMETRY_TYPES = {'LINE', 'LWPOLYLINE', 'POLYLINE', 'ARC', 'CIRCLE', 'ELLIPSE', 'SPLINE'}

# Real architectural floor elevations verified from DXF AJH_DIM_ELEV
FLOOR_SPECS = {
    0: {'code': 'B1', 'name': '地下一层', 'z': -5.40, 'height': 5.40, 'template': 'p0'},
    1: {'code': '1F', 'name': '一层', 'z': 0.00, 'height': 3.90, 'template': 'p1'},
    2: {'code': '2F', 'name': '二层', 'z': 3.90, 'height': 3.65, 'template': 'p2'},
    3: {'code': '3F', 'name': '三层', 'z': 7.55, 'height': 3.65, 'template': 'p3'},
    4: {'code': '4F', 'name': '四层', 'z': 11.20, 'height': 3.65, 'template': 'p4'},
    5: {'code': '5F', 'name': '五层', 'z': 14.85, 'height': 3.65, 'template': 'p4'},
    6: {'code': '6F', 'name': '六层', 'z': 18.50, 'height': 3.65, 'template': 'p4'},
    7: {'code': '7F', 'name': '七层', 'z': 22.15, 'height': 3.65, 'template': 'p4'},
    8: {'code': '8F', 'name': '八层', 'z': 25.80, 'height': 3.65, 'template': 'p4'},
    9: {'code': '9F', 'name': '九层', 'z': 29.45, 'height': 4.75, 'template': 'p9'},
    10: {'code': 'RF', 'name': '屋顶层', 'z': 34.20, 'height': 3.40, 'template': 'p10'},
}

SHEET_FLOORS = {
    '地下一层平面图': [0],
    '一层平面图': [1],
    '二层平面图': [2],
    '三层平面图': [3],
    '四~八层平面图': [4, 5, 6, 7, 8],
    '九层平面图': [9],
    '屋顶层平面图': [10],
}

SYSTEM_META = {
    'pds': {'name': '综合布线系统', 'color': '#F59E0B', 'wireZ': 3.12, 'short': '综合布线'},
    'wlan': {'name': '信息网络 / 无线覆盖', 'color': '#10B981', 'wireZ': 3.18, 'short': '无线网络'},
    'cctv': {'name': '视频安防监控系统', 'color': '#38BDF8', 'wireZ': 3.04, 'short': '视频监控'},
    'access': {'name': '出入口控制系统', 'color': '#FB7185', 'wireZ': 2.96, 'short': '出入口门禁'},
    'alarm': {'name': '入侵报警系统', 'color': '#EF4444', 'wireZ': 2.90, 'short': '入侵报警'},
    'pa': {'name': '公共广播系统', 'color': '#A855F7', 'wireZ': 3.24, 'short': '公共广播'},
}

BLOCK_NAME_MAP = {
    '*U38': ('pa', '广播扬声器', 'speaker', 3.25),
    '*U100': ('pds', '受控端子(SK)', 'outlet', 1.30),
    '$TelecSys$00000151': ('pds', '弱电信息终端盒', 'outlet', 0.45),
    '$VALVE$00000742': ('pds', '机电监控采集点', 'sensor', 2.40),
    '*U195': ('cctv', '监控辅助点位', 'dome_cam', 3.10),
    '*U10368': ('cctv', '安防监控点位', 'bullet_cam', 2.90),
    '*U10384': ('cctv', '安防联动点位', 'dome_cam', 3.10),
}

ROOM_INCLUDE_RE = re.compile(
    r'宿舍|门厅|入口|出口|出入口|室|间|走廊|走道|连廊|楼梯|电梯|大厅|阳台|卫生|盥洗|房|值班|库|开水|前厅|前室|机房|井|车库|干厕|掩蔽'
)
ROOM_EXCLUDE_RE = re.compile(
    r'平面图|详图|放大|尺寸|系统|疏散距离|详见|安装|本层|床位数|防火分区|控制要求|规范|高度|做法|防水|施工|说明|备注|表|人防防护|面积|完成面|抓杆|喷头|开关|吊顶|标高|基坑|抗爆单元|余同|参\s*17|战时干厕墙体'
)
ENTRANCE_TEXT_RE = re.compile(r'主入口|次入口|出入口|安全出口|疏散出口|门厅|人防疏散|坡道')


def write_json(path: Path, obj: object) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(',', ':'), allow_nan=False), encoding='utf-8')


def entity_lines(e) -> np.ndarray:
    t = e.dxftype()
    if t == 'LINE':
        return np.array([[e.dxf.start.x, e.dxf.start.y], [e.dxf.end.x, e.dxf.end.y]], dtype=float)
    try:
        pts = list(make_path(e).flattening(25.0, segments=4))
    except Exception:
        return np.empty((0, 2), dtype=float)
    if len(pts) < 2:
        return np.empty((0, 2), dtype=float)
    return np.array([(p.x, p.y) for p in pts], dtype=float).reshape(-1, 2)


def classify_arch_layer(layer: str) -> str | None:
    u = layer.upper()
    if any(k in u for k in ('TEXT', 'DIM', 'HATCH', '填充', 'LEAD', 'SYMB', 'IDEN', 'TAB', '云线', 'DOTE')):
        if layer == 'CABLETRAY_PDS_DOTE':
            return 'tray_smart'
        if layer == 'CABLETRAY_CATV_DOTE':
            return 'tray_isp'
        return None
    if layer == 'CABLETRAY_PDS':
        return 'tray_smart'
    if layer in ('CABLETRAY_CATV', 'CABLETRAY_HIDE'):
        return 'tray_isp'
    if layer == '0':
        return '0'
    if 'AXIS' in u:
        return 'axis'
    if 'COLUMN' in u:
        return 'column'
    if layer in ('AJH_DOOR_FIRE', 'AJH_人防_门'):
        return 'fire_door'
    if 'DOOR' in u or '门构件' in layer:
        return 'door'
    if 'WINDOW' in u or '门窗' in layer:
        return 'window'
    if 'STAIR' in u:
        return 'stair'
    if layer == 'AJH_EVTR':
        return 'elevator'
    if layer in ('AJH_RAIL', 'AJH_空调机位'):
        return 'rail'
    if layer in ('AJH_家具', 'AJH_LVTRY', 'AJH_车库_标准车位'):
        return 'interior'
    if 'WALL' in u or '砼墙' in layer or '混凝土墙' in layer or '抗爆墙' in layer or '砌筑墙体' in layer:
        return 'wall'
    return None


def classify_device(block_name: str, layer: str) -> tuple[str, str, str, float] | None:
    """Return (system_id, display_name, mesh_kind, mount_z_relative)."""
    low = block_name.lower()
    if any(skip in low for skip in ('template', '图框', 'a0标准', 'a1标准', 'a3')):
        return None
    if block_name in BLOCK_NAME_MAP:
        return BLOCK_NAME_MAP[block_name]

    clean = block_name.removeprefix('ZN-')
    if block_name.startswith('*U'):
        if '广播' in layer:
            return ('pa', '广播扬声器', 'speaker', 3.25)
        if '监控' in layer:
            return ('cctv', '监控摄像机', 'dome_cam', 3.10)
        return None

    # WLAN
    if 'AP' in clean:
        if '室外' in clean:
            return ('wlan', clean, 'ap_outdoor', 3.15)
        return ('wlan', clean, 'ap', 3.25)

    # CCTV
    if any(k in clean for k in ('枪机', '半球', '摄像')):
        if '人脸' in clean:
            return ('cctv', clean, 'face_cam', 2.55)
        if '半球' in clean:
            return ('cctv', clean, 'dome_cam', 3.20)
        return ('cctv', clean, 'bullet_cam', 2.95)

    # Access Control
    if '摆闸' in clean or '道闸' in clean:
        return ('access', clean, 'turnstile', 0.0)
    if '磁力锁' in clean or '门锁' in clean:
        return ('access', clean, 'mag_lock', 2.15)
    if '读卡器' in clean:
        return ('access', clean, 'card_reader', 1.35)
    if '出门按钮' in clean:
        return ('access', clean, 'exit_button', 1.30)
    if '门禁控制器' in clean:
        return ('access', clean, 'controller', 2.40)

    # Intrusion Alarm
    if '手报' in clean:
        return ('alarm', clean, 'alarm_button', 1.40)
    if '双鉴' in clean or '探测' in clean:
        return ('alarm', clean, 'detector', 2.75)
    if '声光' in clean:
        return ('alarm', clean, 'siren', 2.75)

    # PA / Broadcast
    if '广播' in layer or '扬声' in clean or '音箱' in clean:
        return ('pa', clean or '广播扬声器', 'speaker', 3.25)

    # PDS / Racks / Boxes / Risers
    if '服务器机柜' in clean:
        return ('pds', clean, 'server_rack', 0.0)
    if '机柜' in clean:
        return ('pds', clean, 'rack', 0.0)
    if '多媒体箱' in clean:
        return ('pds', clean, 'media_box', 0.55)
    if '线管上下行' in clean:
        return ('pds', clean, 'riser_marker', 2.80)
    if '信息点' in clean or '地插' in clean:
        return ('pds', clean, 'outlet', 0.35 if '地插' not in clean else 0.04)

    # Fallback by layer
    if '5.2.2' in layer or '监控' in layer:
        return ('cctv', clean, 'bullet_cam', 2.95)
    if '5.2.3' in layer or '出入口' in layer:
        return ('access', clean, 'card_reader', 1.35)
    if '5.2.1' in layer or '报警' in layer:
        return ('alarm', clean, 'alarm_button', 1.40)
    if '3.8' in layer or '广播' in layer:
        return ('pa', clean, 'speaker', 3.25)
    if '3.6' in layer or '网络' in layer:
        return ('wlan', clean, 'ap', 3.25)
    if '3.2' in layer or '布线' in layer:
        return ('pds', clean, 'outlet', 1.20)
    return None


def classify_wire_system(layer: str, layout_name: str) -> str | None:
    if layer in ('ZN-3.6 信息网络系统',):
        return 'wlan'
    if layer in ('ZN-3.2 综合布线系统', 'ZN-综合布线'):
        return 'pds'
    if layer in ('ZN-5.2.2 视频安防监控系统', 'ZN-视频监控'):
        return 'cctv'
    if layer in ('ZN-5.2.3 出入口控制系统',):
        return 'access'
    if layer in ('ZN-5.2.1 入侵报警系统',):
        return 'alarm'
    if layer in ('ZN-3.8 公共广播系统', '公共广播系统'):
        return 'pa'
    if layout_name == LAYOUT_PA and 'TEL' not in layer and layer not in ('0', 'ZN-图框', 'ZN-标注', 'ZN-修订云线1'):
        return 'pa'
    return None


def vp_rect(v) -> tuple[float, float, float, float]:
    c = v.dxf.center
    return (c.x - v.dxf.width / 2, c.y - v.dxf.height / 2, c.x + v.dxf.width / 2, c.y + v.dxf.height / 2)


def contains_pt(bounds: tuple[float, float, float, float], x: float, y: float) -> bool:
    return bounds[0] <= x <= bounds[2] and bounds[1] <= y <= bounds[3]


def project_config(v) -> tuple[float, np.ndarray]:
    if not v.is_top_view or abs(v.dxf.view_twist_angle) > 1e-8 or v.has_extended_clipping_path:
        raise ValueError(f'Unsupported viewport geometry {v.dxf.handle}')
    s = v.dxf.height / v.dxf.view_height
    offset = np.array([v.dxf.center.x, v.dxf.center.y], dtype=float) - s * np.array(
        [v.dxf.view_center_point.x + v.dxf.view_target_point.x, v.dxf.view_center_point.y + v.dxf.view_target_point.y],
        dtype=float,
    )
    return s, offset


def clip_segments(vertices: np.ndarray, bounds: tuple[float, float, float, float]) -> np.ndarray:
    if len(vertices) == 0:
        return np.empty((0, 2), dtype=float)
    seg = vertices.reshape(-1, 2, 2)
    lo, hi = np.array(bounds[:2], dtype=float), np.array(bounds[2:], dtype=float)
    hits = seg[((seg.max(axis=1) >= lo) & (seg.min(axis=1) <= hi)).all(axis=1)]
    if len(hits) == 0:
        return np.empty((0, 2), dtype=float)
    inside = ((hits >= lo) & (hits <= hi)).all(axis=(1, 2))
    groups = []
    if inside.any():
        groups.append(hits[inside].reshape(-1, 2))
    rect_poly = box(*bounds)
    for pair in hits[~inside]:
        geom = LineString(pair).intersection(rect_poly)
        if geom.geom_type == 'LineString' and not geom.is_empty:
            coords = np.array(geom.coords, dtype=float)
            if len(coords) >= 2:
                groups.append(np.stack([coords[:-1], coords[1:]], axis=1).reshape(-1, 2))
    return np.concatenate(groups) if groups else np.empty((0, 2), dtype=float)


def mask_segments_out(vertices: np.ndarray, masks: list[tuple[float, float, float, float]]) -> np.ndarray:
    if len(vertices) == 0 or not masks:
        return vertices
    for hidden in masks:
        if len(vertices) == 0:
            break
        seg = vertices.reshape(-1, 2, 2)
        lo, hi = np.array(hidden[:2], dtype=float), np.array(hidden[2:], dtype=float)
        possible = ((seg.max(axis=1) >= lo) & (seg.min(axis=1) <= hi)).all(axis=1)
        kept = []
        if (~possible).any():
            kept.append(seg[~possible].reshape(-1, 2))
        mask_poly = box(*hidden)
        for line in seg[possible]:
            rem = LineString(line).difference(mask_poly)
            parts = rem.geoms if hasattr(rem, 'geoms') else [rem]
            for part in parts:
                if part.geom_type == 'LineString' and not part.is_empty:
                    coords = np.array(part.coords, dtype=float)
                    if len(coords) >= 2:
                        kept.append(np.stack([coords[:-1], coords[1:]], axis=1).reshape(-1, 2))
        vertices = np.concatenate(kept) if kept else np.empty((0, 2), dtype=float)
    return vertices


def extract_model_geometry(doc) -> dict[str, np.ndarray]:
    """Collect all architectural geometry, room labels, exits, and axes from ModelSpace."""

    def collect(entities, depth=0):
        parts = defaultdict(list)
        if depth > 8:
            return {}
        for e in entities:
            typ, layer = e.dxftype(), e.dxf.layer
            kind = classify_arch_layer(layer)

            if typ in ('TEXT', 'MTEXT'):
                s = e.plain_text().strip().replace('\n', ' ')
                s = re.sub(r'\s+', ' ', s)
                if not s:
                    continue
                pt = e.dxf.insert
                if layer in ('AJH_PUB_TEXT', '_A01-房间名称', 'rname', 'PUB_TEXT', 'AJH_人防_战时砌筑墙体'):
                    if 1 < len(s) <= 18 and ROOM_INCLUDE_RE.search(s) and not ROOM_EXCLUDE_RE.search(s):
                        if '上空' in s:
                            parts['void:' + s].append(np.array([[pt.x, pt.y]], dtype=float))
                        else:
                            parts['room:' + s].append(np.array([[pt.x, pt.y]], dtype=float))
                if layer in ('AJH_PUB_TEXT', '0', 'AJH_人防_人防疏散', 'AJH_防火分区（疏散）'):
                    if len(s) <= 18 and ENTRANCE_TEXT_RE.search(s) and not ROOM_EXCLUDE_RE.search(s):
                        parts['exit_txt:' + s].append(np.array([[pt.x, pt.y]], dtype=float))

            elif typ == 'INSERT':
                bname = e.dxf.name
                if 'DorLib' in bname:
                    kind = 'door'
                elif 'WINLIB' in bname.upper():
                    kind = 'window'
                if bname == '_AXISO':
                    tag = e.get_attrib_text('A', '')
                    if tag:
                        parts['axis_pt:' + tag].append(np.array([[e.dxf.insert.x, e.dxf.insert.y]], dtype=float))
                for att in e.attribs:
                    txt = att.plain_text().strip()
                    if txt in ('安全出口', '出入口', '疏散出口', '主入口'):
                        parts['exit_blk:' + txt].append(np.array([[e.dxf.insert.x, e.dxf.insert.y]], dtype=float))
                if bname in doc.blocks and not bname.startswith('*D'):
                    inserts = list(e.multi_insert()) if getattr(e, 'mcount', 1) > 1 else [e]
                    sub_dict = block_cache(bname, depth + 1)
                    for ins in inserts:
                        mat = np.array(list(ins.matrix44()), dtype=float).reshape(4, 4)
                        rot = mat[:2, :2]
                        trn = mat[3, :2]
                        for sub_k, verts in sub_dict.items():
                            key = kind if sub_k == '0' else sub_k
                            if key:
                                parts[key].append(verts @ rot + trn)
            elif typ in GEOMETRY_TYPES and kind:
                pts = entity_lines(e)
                if len(pts) >= 2:
                    parts[kind].append(np.stack([pts[:-1], pts[1:]], axis=1).reshape(-1, 2))
        return {k: np.concatenate(v) for k, v in parts.items() if v}

    @lru_cache(maxsize=None)
    def block_cache(name: str, depth: int):
        return collect(doc.blocks[name], depth)

    return collect(doc.modelspace(), 0)


def extract_floor_outlines(walls: np.ndarray, columns: np.ndarray) -> list[np.ndarray]:
    """Reconstruct exterior building footprint rings via morphological closing."""
    parts = [arr for arr in (walls, columns) if len(arr) > 0]
    if not parts:
        return []
    combined = np.concatenate(parts)
    scale_px = 10
    origin = np.floor(combined.min(axis=(0, 1))) - 3.0
    coords = np.rint((combined - origin) * scale_px).astype(np.int32)
    width, height = coords.max(axis=(0, 1)) + 31
    if width <= 0 or height <= 0 or width * height > 80_000_000:
        return []
    strokes = np.zeros((height, width), np.uint8)
    for start, end in coords:
        cv2.line(strokes, tuple(start), tuple(end), 255, 2)
    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (31, 31))
    closed = cv2.morphologyEx(strokes, cv2.MORPH_CLOSE, kernel)
    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    outlines = []
    for contour in contours:
        if cv2.contourArea(contour) < 900:
            continue
        ring = cv2.approxPolyDP(contour, 2.0, True).reshape(-1, 2)
        ring = ring / scale_px + origin
        poly = Polygon(ring).buffer(0)
        geoms = poly.geoms if poly.geom_type == 'MultiPolygon' else [poly]
        for part in geoms:
            if part.area >= 9.0:
                outlines.append(np.array(part.exterior.coords, dtype=float))
    return outlines


def extract_facade_windows(outlines: list[np.ndarray], windows: np.ndarray) -> list[list[list[float]]]:
    if not outlines or len(windows) == 0:
        return []
    result = {}
    for ring in outlines:
        shape = Polygon(ring)
        starts, ends = ring[:-1], ring[1:]
        vectors = ends - starts
        lengths = np.linalg.norm(vectors, axis=1)
        valid = lengths > 1.0
        starts, vectors, lengths = starts[valid], vectors[valid], lengths[valid]
        if len(starts) == 0:
            continue
        direction = vectors / lengths[:, None]
        normal = direction[:, ::-1] * [-1, 1]
        for a, b in windows:
            delta = b - a
            width = np.linalg.norm(delta)
            if not 0.65 <= width <= 4.8:
                continue
            midpoint = (a + b) / 2
            relative = midpoint - starts
            position = np.sum(relative * direction, axis=1)
            distance = np.abs(np.sum(relative * normal, axis=1))
            compatible = (np.abs(direction @ delta / width) > 0.97) & (position >= 0) & (position <= lengths)
            if not compatible.any():
                continue
            idx = int(np.argmin(np.where(compatible, distance, np.inf)))
            if distance[idx] > 0.60:
                continue
            center = starts[idx] + direction[idx] * position[idx]
            key = (*np.rint(center * 2).astype(int), round(abs(direction[idx][0])))
            out = normal[idx]
            if shape.covers(Point(center + 0.12 * out)):
                out = -out
            center = center + out * 0.04
            half = min(width / 2, position[idx], lengths[idx] - position[idx])
            if half < 0.30:
                continue
            if key not in result or result[key][0] < half:
                ext = direction[idx] * half
                result[key] = (half, np.round([center - ext, center + ext], 3).tolist())
    return [pts for _, pts in result.values()]


def extract_closed_column_polys(columns: np.ndarray) -> list[list[list[float]]]:
    """Convert column edge strokes into solid closed 2D footprints for 3D extrusion."""
    if len(columns) == 0:
        return []
    scale_px = 20
    origin = np.floor(columns.min(axis=(0, 1))) - 1.0
    coords = np.rint((columns - origin) * scale_px).astype(np.int32)
    width, height = coords.max(axis=(0, 1)) + 20
    if width <= 0 or height <= 0 or width * height > 80_000_000:
        return []
    img = np.zeros((height, width), np.uint8)
    for a, b in coords:
        cv2.line(img, tuple(a), tuple(b), 255, 2)
    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (5, 5))
    closed = cv2.morphologyEx(img, cv2.MORPH_CLOSE, kernel)
    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    polys = []
    for c in contours:
        area_m2 = cv2.contourArea(c) / (scale_px ** 2)
        if not 0.08 <= area_m2 <= 6.0:
            continue
        approx = cv2.approxPolyDP(c, 1.8, True).reshape(-1, 2)
        if len(approx) < 3:
            continue
        ring = np.round(approx / scale_px + origin, 3).tolist()
        if len(ring) >= 3:
            polys.append(ring)
    return polys


def fit_room_polygons(geom_layers: dict[str, np.ndarray], label_points: list[dict]) -> dict[int, Polygon]:
    """Fit enclosed room polygons from walls, columns, doors, fire_doors, and windows."""
    parts = [geom_layers[k] for k in ('wall', 'column', 'door', 'fire_door', 'window') if len(geom_layers.get(k, [])) > 0]
    if not parts or not label_points:
        return {}
    all_edges = np.concatenate(parts)
    scale_px = 18
    origin = np.floor(all_edges.min(axis=(0, 1))) - 2.0
    w, h = np.ceil((all_edges.max(axis=(0, 1)) - origin + 2.0) * scale_px).astype(int)
    if w <= 0 or h <= 0 or w * h > 90_000_000:
        return {}
    canvas = np.zeros((h, w), np.uint8)
    px = np.rint((all_edges - origin) * scale_px).astype(np.int32)
    for a, b in px:
        cv2.line(canvas, tuple(a), tuple(b), 255, 2)

    found: dict[int, Polygon] = {}
    for ksize in (3, 11):
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (ksize, ksize))
        closed = cv2.morphologyEx(canvas, cv2.MORPH_CLOSE, kernel)
        _, labels, stats, _ = cv2.connectedComponentsWithStats((closed == 0).astype(np.uint8), connectivity=4)
        outside = labels[0, 0]
        poly_cache: dict[int, Polygon] = {}
        for idx, item in enumerate(label_points):
            if idx in found:
                continue
            x, y = np.rint((np.array(item['p']) - origin) * scale_px).astype(int)
            if not (0 <= x < w and 0 <= y < h):
                continue
            cid = int(labels[y, x])
            left, top, cw, ch, area = stats[cid]
            area_m2 = area / (scale_px ** 2)
            if cid in (0, outside) or not 1.8 < area_m2 < 450.0:
                continue
            if cid not in poly_cache:
                mask = (labels[top : top + ch, left : left + cw] == cid).astype(np.uint8)
                contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
                if not contours:
                    continue
                cnt = max(contours, key=cv2.contourArea)
                ring = cv2.approxPolyDP(cnt, 1.5, True).reshape(-1, 2)
                if len(ring) < 3:
                    continue
                poly = Polygon((ring + [left, top]) / scale_px + origin).buffer(0)
                if poly.geom_type != 'Polygon':
                    continue
                poly_cache[cid] = poly
            if cid in poly_cache:
                found[idx] = poly_cache[cid]
    return found


def deduplicate_points(items: list[dict], dist_m: float = 0.7, key_fn=lambda x: x['type']) -> list[dict]:
    kept = []
    for item in items:
        k = key_fn(item)
        p = item['p']
        if any(key_fn(o) == k and math.hypot(o['p'][0] - p[0], o['p'][1] - p[1]) < dist_m for o in kept):
            continue
        kept.append(item)
    return kept


def assign_zone(p: list[float], floor_num: int) -> str:
    if floor_num == 0:
        return '地下室'
    if floor_num == 10:
        return '屋顶机房'
    if p[1] > 55.0:
        return '北楼'
    if p[1] < 26.0:
        return '南楼'
    return '门厅连廊'


def zone_prefix(zone: str) -> str:
    return {'南楼': 'S', '北楼': 'N', '门厅连廊': 'C', '地下室': 'B', '屋顶机房': 'R'}.get(zone, 'X')


def assign_room_codes(rooms: list[dict], floor_num: int, is_multi_floor: bool) -> None:
    """Assign clean, deterministic room numbers sorted along wing corridors."""
    zone_order = {'南楼': 0, '门厅连廊': 1, '北楼': 2, '地下室': 3, '屋顶机房': 4}
    grouped: dict[str, list[dict]] = defaultdict(list)
    for r in rooms:
        r['zone'] = assign_zone(r['p'], floor_num)
        grouped[r['zone']].append(r)

    for zname in sorted(grouped.keys(), key=lambda z: zone_order.get(z, 9)):
        group = grouped[zname]
        # Sort by corridor side (Y bucket) then west-to-east (X)
        group.sort(key=lambda r: (round(r['p'][1] / 6.0), round(r['p'][0], 1)))
        zp = zone_prefix(zname)
        for idx, r in enumerate(group, start=1):
            if floor_num == 0:
                r['code'] = f'B1-{idx:02d}'
                r['codeTemplate'] = r['code']
            elif floor_num == 10:
                r['code'] = f'RF-{idx:02d}'
                r['codeTemplate'] = r['code']
            elif is_multi_floor:
                r['code'] = f'{floor_num}{zp}-{floor_num}{idx:02d}'
                r['codeTemplate'] = f'{{F}}{zp}-{{F}}{idx:02d}'
            else:
                r['code'] = f'{floor_num}{zp}-{floor_num}{idx:02d}'
                r['codeTemplate'] = r['code']


def extract_layout_sheets(doc, layout_name: str) -> dict[str, dict]:
    """Map sheet title -> {frame, vp, small_vps, sheet_no, layout} for a PaperSpace layout."""
    lay = doc.layouts.get(layout_name)
    if lay is None:
        return {}
    vps = [v for v in lay.query('VIEWPORT') if v.dxf.id != 1]
    main_vps = [v for v in vps if 150000 < v.dxf.width < 165000]
    small_vps = [v for v in vps if 10000 < v.dxf.width < 100000]
    frames = [e for e in lay.query('INSERT') if e.get_attrib_text('图名_002', '') in SHEET_FLOORS]
    result = {}
    for f in frames:
        title = f.get_attrib_text('图名_002')
        if not main_vps:
            continue
        vp = min(main_vps, key=lambda v: abs(v.dxf.center.y - f.dxf.insert.y - 63075.0))
        mb = vp_rect(vp)
        ov_small = sorted(
            [sv for sv in small_vps if contains_pt(mb, sv.dxf.center.x, sv.dxf.center.y)],
            key=lambda sv: sv.dxf.center.y,
        )
        result[title] = {
            'title': title,
            'sheet': f.get_attrib_text('图号', ''),
            'layout_name': layout_name,
            'layout': lay,
            'frame': f,
            'vp': vp,
            'small_vps': ov_small,
        }
    return result


def collect_paperspace_overlay(
    layout,
    layout_name: str,
    vp,
    small_vps: list,
    origin: np.ndarray,
    sheet_no: str,
) -> tuple[list[dict], list[dict], list[dict]]:
    """Extract wires, devices, and access/entrance items from a single PaperSpace viewport into local floor meters."""
    scale_vp, offset_vp = project_config(vp)
    pb = vp_rect(vp)
    area = box(*pb)
    small_boxes = [vp_rect(sv) for sv in small_vps]
    for sb in small_boxes:
        area = area.difference(box(*sb))

    def to_local(pt_paper) -> list[float]:
        xy_model = (np.array(pt_paper, dtype=float) - offset_vp) / scale_vp
        return np.round((xy_model - origin) / 1000.0, 4).tolist()

    def owned_by_main(x: float, y: float) -> bool:
        if not contains_pt(pb, x, y):
            return False
        return not any(contains_pt(sb, x, y) for sb in small_boxes)

    routes = []
    devices = []
    access_entrances = []

    for e in layout:
        t = e.dxftype()
        if t in GEOMETRY_TYPES:
            sys_id = classify_wire_system(e.dxf.layer, layout_name)
            if not sys_id:
                continue
            pts = entity_lines(e)
            if len(pts) < 2 or (pts.min(axis=0) > pb[2:]).any() or (pts.max(axis=0) < pb[:2]).any():
                continue
            cut = LineString(pts).intersection(area)
            pieces = cut.geoms if hasattr(cut, 'geoms') else [cut]
            for piece in pieces:
                if piece.geom_type == 'LineString' and piece.length > 10.0:
                    local_pts = [to_local(c) for c in piece.coords]
                    routes.append(
                        {
                            'id': e.dxf.handle,
                            'system': sys_id,
                            'layer': e.dxf.layer,
                            'layout': layout_name,
                            'sheet': sheet_no,
                            'p': local_pts,
                        }
                    )
        elif t == 'INSERT':
            p = e.dxf.insert
            if not owned_by_main(p.x, p.y):
                continue
            info = classify_device(e.dxf.name, e.dxf.layer)
            if not info:
                continue
            sys_id, display_name, mesh_kind, mount_z = info
            local_p = to_local([p.x, p.y])
            rot = round(float(e.dxf.get('rotation', 0.0)), 1)
            dev = {
                'id': e.dxf.handle,
                'system': sys_id,
                'type': display_name,
                'block': e.dxf.name,
                'kind': mesh_kind,
                'layer': e.dxf.layer,
                'layout': layout_name,
                'sheet': sheet_no,
                'p': local_p,
                'z': mount_z,
                'rot': rot,
            }
            if sys_id == 'wlan':
                try:
                    ext = bbox.extents([e])
                    dev['box'] = [*to_local([ext.extmin.x, ext.extmin.y]), *to_local([ext.extmax.x, ext.extmax.y])]
                except Exception:
                    pass
            devices.append(dev)
            if mesh_kind in ('turnstile', 'mag_lock', 'card_reader', 'face_cam'):
                access_entrances.append(
                    {
                        'id': e.dxf.handle,
                        'category': 'access_gate' if mesh_kind == 'turnstile' else 'access_door',
                        'label': display_name,
                        'p': local_p,
                        'layer': e.dxf.layer,
                        'layout': layout_name,
                        'sheet': sheet_no,
                    }
                )

    return routes, devices, access_entrances


def extract_detail_templates(doc, model: dict[str, np.ndarray], info_entry: dict) -> list[tuple]:
    """Extract dorm room detail plan templates (IoU matching) for projecting in-room wiring."""
    templates = []
    layout = info_entry['layout']
    for j, sv in enumerate(info_entry['small_vps'], start=1):
        if j == 1:
            continue  # detail 1 is vertical elevation
        scale_v, offset_v = project_config(sv)
        pb = vp_rect(sv)
        bounds = (*((np.array(pb[:2]) - offset_v) / scale_v), *((np.array(pb[2:]) - offset_v) / scale_v))
        origin = (np.array(bounds[:2]) + bounds[2:]) / 2.0

        geom_layers = {}
        for k in ('wall', 'column', 'door', 'fire_door', 'window'):
            verts = clip_segments(model.get(k, np.empty((0, 2))), bounds)
            geom_layers[k] = ((verts - origin) / 1000.0).reshape(-1, 2, 2) if len(verts) else np.empty((0, 2, 2))

        labels = []
        for k, verts in model.items():
            if k.startswith('room:'):
                hits = verts[((verts >= bounds[:2]) & (verts <= bounds[2:])).all(axis=1)]
                for pt in hits:
                    labels.append({'type': k[5:], 'p': np.round((pt - origin) / 1000.0, 4).tolist()})
        polys = fit_room_polygons(geom_layers, labels)
        routes, _, _ = collect_paperspace_overlay(layout, LAYOUT_INFO, sv, [], origin, info_entry['sheet'])
        paths = [(r, LineString(r['p'])) for r in routes if len(r['p']) >= 2]

        for idx, poly in polys.items():
            lbl = labels[idx]
            if lbl['p'][0] >= 0 or not lbl['type'].endswith('宿舍'):
                continue
            edge = poly.buffer(0.14)
            segs = []
            for r, path in paths:
                clipped = path.intersection(edge)
                parts = clipped.geoms if hasattr(clipped, 'geoms') else [clipped]
                for part in parts:
                    if part.geom_type == 'LineString' and part.length >= 0.08:
                        segs.append((r, np.array(part.coords, dtype=float)))
            if not segs:
                continue
            for sx, sy in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
                oriented = shp_scale(poly, sx, sy, origin=(0, 0))
                cx, cy = oriented.centroid.coords[0]
                norm_segs = [
                    {
                        'id': r['id'],
                        'system': r['system'],
                        'layer': r['layer'],
                        'p': np.array(pts) * [sx, sy] - [cx, cy],
                    }
                    for r, pts in segs
                ]
                templates.append((lbl['type'], f"{info_entry['sheet']}-大样{j}", shp_translate(oriented, -cx, -cy), norm_segs))
    return templates


def match_detail_room(room_type: str, poly: Polygon, templates: list[tuple]) -> list[dict]:
    cx, cy = poly.centroid.coords[0]
    target = shp_translate(poly, -cx, -cy)
    best_iou = 0.93
    best_routes: list[dict] = []
    for t_type, _, shape, segs in templates:
        if t_type != room_type:
            continue
        inter = target.intersection(shape).area
        iou = inter / max(1e-6, target.area + shape.area - inter)
        if iou > best_iou:
            best_iou = iou
            best_routes = [
                {
                    'id': s['id'],
                    'system': s['system'],
                    'layer': s['layer'],
                    'projected': True,
                    'p': np.round(s['p'] + [cx, cy], 4).tolist(),
                }
                for s in segs
            ]
    return best_routes


def export_schematics(doc, out_dir: Path) -> list[dict]:
    """Export key vector SVG system diagrams from the 系统图 layout."""
    sys_lay = doc.layouts.get(LAYOUT_SCHEMATIC)
    if sys_lay is None:
        return []
    out_svg_dir = out_dir / 'schematics'
    out_svg_dir.mkdir(parents=True, exist_ok=True)

    target_sheets = {
        '智通-06': '校园办公网及语音网综合布线系统图',
        '智通-07': '学生宿舍综合布线系统图',
        '智通-08': '网络拓扑图',
        '智通-11': '视频监控系统图',
        '智通-13': '出入口控制系统图',
        '智通-16': '宿舍用电控制系统图',
        '智通-17': '建筑能效监管系统图',
    }

    frames = []
    for e in sys_lay.query('INSERT'):
        no = e.get_attrib_text('图号', '').strip()
        if no in target_sheets:
            try:
                ext = bbox.extents([e])
                title = (e.get_attrib_text('图名_001', '') + ' ' + e.get_attrib_text('图名_002', '')).strip() or target_sheets[no]
                frames.append(
                    {
                        'id': no,
                        'title': title,
                        'bounds': (ext.extmin.x - 500, ext.extmin.y - 500, ext.extmax.x + 500, ext.extmax.y + 500),
                    }
                )
            except Exception:
                continue

    # Single pass over 系统图 entities to bucket into sheet boxes
    buckets = {f['id']: {'paths': [], 'texts': []} for f in frames}

    def pick_sheet(x: float, y: float) -> str | None:
        for f in frames:
            if contains_pt(f['bounds'], x, y):
                return f['id']
        return None

    def walk(e, depth=0, sheet_id: str | None = None):
        if depth > 4:
            return
        t = e.dxftype()
        if t == 'INSERT':
            p = e.dxf.insert
            sid = sheet_id or pick_sheet(p.x, p.y)
            if not sid:
                return
            if 'template' in e.dxf.name.lower() or '图框' in e.dxf.name:
                return
            try:
                for sub in e.virtual_entities():
                    walk(sub, depth + 1, sid)
            except Exception:
                pass
            for att in e.attribs:
                walk(att, depth + 1, sid)
        elif t in GEOMETRY_TYPES:
            pts = entity_lines(e)
            if len(pts) < 2:
                return
            sid = sheet_id or pick_sheet(float(pts[0, 0]), float(pts[0, 1]))
            if not sid:
                return
            layer = e.dxf.layer
            color = '#38bdf8' if '监控' in layer else '#10b981' if '网络' in layer else '#f59e0b' if '布线' in layer else '#fb7185' if '出入口' in layer else '#94a3b8'
            d = 'M' + ' '.join(f'{x:.1f},{-y:.1f}' for x, y in pts)
            buckets[sid]['paths'].append(f'<path d="{d}" stroke="{color}"/>')
        elif t in ('TEXT', 'ATTRIB', 'MTEXT'):
            p = e.dxf.insert
            sid = sheet_id or pick_sheet(p.x, p.y)
            if not sid:
                return
            s = e.plain_text().strip()
            if not s:
                return
            h = float(e.dxf.char_height if t == 'MTEXT' else e.dxf.height)
            if h <= 0:
                h = 250.0
            rot = float(e.dxf.get('rotation', 0.0))
            for j, line in enumerate(s.splitlines()):
                buckets[sid]['texts'].append(
                    f'<text x="{p.x:.1f}" y="{-p.y + j * h * 1.3:.1f}" font-size="{h * 1.05:.1f}" transform="rotate({-rot:.1f} {p.x:.1f} {-p.y:.1f})">{escape(line)}</text>'
                )

    for e in sys_lay:
        walk(e)

    manifest_items = []
    for f in sorted(frames, key=lambda x: x['id']):
        sid = f['id']
        minx, miny, maxx, maxy = f['bounds']
        w = maxx - minx
        h = maxy - miny
        svg = (
            f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{minx:.1f} {-maxy:.1f} {w:.1f} {h:.1f}">'
            f'<rect x="{minx:.1f}" y="{-maxy:.1f}" width="{w:.1f}" height="{h:.1f}" fill="#0c1720"/>'
            f'<g fill="none" stroke-width="{max(18.0, w * 0.00045):.1f}" stroke-linecap="round">'
            + ''.join(buckets[sid]['paths'])
            + '</g><g fill="#e2e8f0" font-family="Microsoft YaHei, PingFang SC, sans-serif">'
            + ''.join(buckets[sid]['texts'])
            + '</g></svg>'
        )
        fname = f'{sid}.svg'
        (out_svg_dir / fname).write_text(svg, encoding='utf-8')
        manifest_items.append(
            {
                'id': sid,
                'title': f['title'],
                'file': f'/data/schematics/{fname}',
                'paths': len(buckets[sid]['paths']),
                'texts': len(buckets[sid]['texts']),
            }
        )
    return manifest_items


def build_vertical_risers(floor_datasets: dict[str, dict]) -> list[dict]:
    """Identify multi-floor weak-current vertical shafts/risers spanning B1 to Roof."""
    candidates = []
    for tpl_key, data in floor_datasets.items():
        floors = data['floors']
        z_min = min(FLOOR_SPECS[f]['z'] for f in floors)
        z_max = max(FLOOR_SPECS[f]['z'] + FLOOR_SPECS[f]['height'] for f in floors)
        for r in data['rooms']:
            if any(k in r['type'] for k in ('弱电间', '弱电机房')):
                candidates.append((r['p'][0], r['p'][1], z_min, z_max, r['type'], floors))
        for d in data['devices']:
            if d['kind'] in ('rack', 'server_rack', 'riser_marker'):
                candidates.append((d['p'][0], d['p'][1], z_min, z_max, d['type'], floors))

    clusters = []
    for x, y, z0, z1, label, fls in candidates:
        placed = False
        for c in clusters:
            if math.hypot(c['x'] - x, c['y'] - y) < 3.5:
                n = c['n']
                c['x'] = (c['x'] * n + x) / (n + 1)
                c['y'] = (c['y'] * n + y) / (n + 1)
                c['n'] += 1
                c['zMin'] = min(c['zMin'], z0)
                c['zMax'] = max(c['zMax'], z1)
                c['floors'].update(fls)
                c['labels'].add(label)
                placed = True
                break
        if not placed:
            clusters.append({'x': x, 'y': y, 'n': 1, 'zMin': z0, 'zMax': z1, 'floors': set(fls), 'labels': {label}})

    risers = []
    for idx, c in enumerate(sorted(clusters, key=lambda i: (-len(i['floors']), i['x'])), start=1):
        if len(c['floors']) < 2:
            continue
        risers.append(
            {
                'id': f'RISER-{idx:02d}',
                'name': '弱电竖井主干 ' + ('(主机房)' if '弱电机房' in c['labels'] else f'#{idx}'),
                'p': [round(c['x'], 3), round(c['y'], 3)],
                'zMin': round(c['zMin'], 2),
                'zMax': round(c['zMax'], 2),
                'floors': sorted(c['floors']),
                'sources': sorted(c['labels']),
            }
        )
    return risers


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('dxf', type=Path)
    parser.add_argument('--out', type=Path, default=Path(__file__).resolve().parents[1] / 'public/data')
    args = parser.parse_args()
    out_dir: Path = args.out
    out_dir.mkdir(parents=True, exist_ok=True)

    print(f'[1/5] Loading DXF: {args.dxf}')
    doc = ezdxf.readfile(args.dxf)

    print('[2/5] Extracting full ModelSpace architectural geometry & labels...')
    model = extract_model_geometry(doc)

    info_sheets = extract_layout_sheets(doc, LAYOUT_INFO)
    sec_sheets = extract_layout_sheets(doc, LAYOUT_SECURITY)
    pa_sheets = extract_layout_sheets(doc, LAYOUT_PA)

    print('[3/5] Processing all 7 floor templates (B1 ~ Roof) across 3 plan layouts...')
    floor_datasets: dict[str, dict] = {}
    report_floors = []

    ordered_titles = [
        '地下一层平面图',
        '一层平面图',
        '二层平面图',
        '三层平面图',
        '四~八层平面图',
        '九层平面图',
        '屋顶层平面图',
    ]

    for title in ordered_titles:
        floors = SHEET_FLOORS[title]
        base_floor = floors[0]
        tpl_key = f'p{base_floor}'
        primary = info_sheets.get(title) or sec_sheets.get(title)
        if primary is None:
            raise RuntimeError(f'Missing primary sheet for {title}')

        vp = primary['vp']
        scale_v, offset_v = project_config(vp)
        pb = vp_rect(vp)
        bounds = (*((np.array(pb[:2]) - offset_v) / scale_v), *((np.array(pb[2:]) - offset_v) / scale_v))
        small_masks = []
        for sv in primary['small_vps']:
            sb = vp_rect(sv)
            small_masks.append((*((np.array(sb[:2]) - offset_v) / scale_v), *((np.array(sb[2:]) - offset_v) / scale_v)))

        # Axis 2 / C alignment
        marks = []
        for k, pts in model.items():
            if k.startswith('axis_pt:'):
                hits = pts[((pts >= bounds[:2]) & (pts <= bounds[2:])).all(axis=1)]
                for pt in hits:
                    marks.append((k[8:], pt))
        xs = [pt[0] for tag, pt in marks if tag == '2']
        ys = [pt[1] - 10400.0 for tag, pt in marks if tag == 'C']
        origin = np.array([np.median(xs), min(ys)], dtype=float) if xs and ys else (np.array(bounds[:2]) + bounds[2:]) / 2.0

        # Alignment check
        axis_err = 0.0
        for tag, pt in marks:
            if tag in ('2', 'C'):
                mapped = vp.get_transformation_matrix().transform(Vec3(float(pt[0]), float(pt[1]), 0.0))
                axis_err = max(axis_err, float(np.linalg.norm(np.array([mapped.x, mapped.y]) - (pt * scale_v + offset_v))))

        # Extract clipped architectural layers
        arch_kinds = ['wall', 'column', 'door', 'fire_door', 'window', 'stair', 'elevator', 'rail', 'interior', 'tray_smart', 'tray_isp', 'axis']
        local_segs: dict[str, np.ndarray] = {}
        layer_counts: dict[str, int] = {}
        bin_chunks = []

        for kind in arch_kinds:
            raw_v = clip_segments(model.get(kind, np.empty((0, 2))), bounds)
            raw_v = mask_segments_out(raw_v, small_masks)
            if len(raw_v):
                local_v = ((raw_v - origin) / 1000.0).astype('<f4')
                local_segs[kind] = local_v.reshape(-1, 2, 2)
                layer_counts[kind] = len(local_v) // 2
                bin_chunks.append(local_v)
            else:
                local_segs[kind] = np.empty((0, 2, 2), dtype='<f4')
                layer_counts[kind] = 0

        if bin_chunks:
            np.concatenate(bin_chunks).tofile(out_dir / f'{tpl_key}_arch.bin')
        else:
            np.empty((0, 2), dtype='<f4').tofile(out_dir / f'{tpl_key}_arch.bin')

        # Exterior outlines, facade windows, solid column polygons
        outlines = extract_floor_outlines(local_segs['wall'], local_segs['column'])
        facade_wins = extract_facade_windows(outlines, local_segs['window'])
        column_polys = extract_closed_column_polys(local_segs['column'])

        # Rooms & double-height voids
        def in_main_model(pt) -> bool:
            if not contains_pt(bounds, float(pt[0]), float(pt[1])):
                return False
            return not any(contains_pt(m, float(pt[0]), float(pt[1])) for m in small_masks)

        raw_rooms = []
        raw_voids = []
        raw_exits = []
        for k, pts in model.items():
            if k.startswith('room:'):
                for pt in pts:
                    if in_main_model(pt):
                        raw_rooms.append({'type': k[5:], 'p': np.round((pt - origin) / 1000.0, 4).tolist()})
            elif k.startswith('void:'):
                for pt in pts:
                    if in_main_model(pt):
                        raw_voids.append({'type': k[5:], 'p': np.round((pt - origin) / 1000.0, 4).tolist()})
            elif k.startswith('exit_blk:'):
                for pt in pts:
                    if in_main_model(pt):
                        raw_exits.append({'id': f'{tpl_key}-EXB-{len(raw_exits)+1}', 'category': 'fire_exit', 'label': k[9:], 'p': np.round((pt - origin) / 1000.0, 4).tolist(), 'layer': 'AJH_防火分区（疏散）', 'layout': 'Model', 'sheet': primary['sheet']})
            elif k.startswith('exit_txt:'):
                for pt in pts:
                    if in_main_model(pt):
                        txt = k[9:]
                        cat = 'civil_exit' if ('人防' in txt or '战时' in txt) else 'main_entrance' if ('门厅' in txt or '主入口' in txt or '坡道' in txt) else 'fire_exit'
                        raw_exits.append({'id': f'{tpl_key}-EXT-{len(raw_exits)+1}', 'category': cat, 'label': txt, 'p': np.round((pt - origin) / 1000.0, 4).tolist(), 'layer': 'AJH_PUB_TEXT', 'layout': 'Model', 'sheet': primary['sheet']})

        rooms = deduplicate_points(raw_rooms, 0.75)
        voids = deduplicate_points(raw_voids, 1.0)
        room_polys = fit_room_polygons(local_segs, rooms)
        void_polys = fit_room_polygons(local_segs, voids)

        # Merge ALL 3 PaperSpace systems onto this floor
        all_routes: list[dict] = []
        all_devices: list[dict] = []
        all_entrances: list[dict] = list(raw_exits)
        sheets_used: dict[str, str] = {}

        for sheet_map in (info_sheets, sec_sheets, pa_sheets):
            entry = sheet_map.get(title)
            if entry is None:
                continue
            sheets_used[entry['layout_name']] = entry['sheet']
            r_list, d_list, e_list = collect_paperspace_overlay(
                entry['layout'], entry['layout_name'], entry['vp'], entry['small_vps'], origin, entry['sheet']
            )
            all_routes.extend(r_list)
            all_devices.extend(d_list)
            all_entrances.extend(e_list)

        # Deduplicate devices that appear on multiple layouts (e.g. ZN-机柜 / ZN-服务器机柜 appear on both Info and Security sheets)
        all_devices = deduplicate_points(all_devices, 0.45, key_fn=lambda d: (d['system'], d['type']))
        all_entrances = deduplicate_points(all_entrances, 0.60, key_fn=lambda e: (e['category'], e['label']))

        # Reclassify PDS routes terminating directly at WLAN APs into 'wlan'
        ap_boxes = [d['box'] for d in all_devices if d['system'] == 'wlan' and 'box' in d]
        for r in all_routes:
            if r['system'] == 'pds' and len(r['p']) >= 2 and ap_boxes:
                if any(contains_pt(b, pt[0], pt[1]) for b in ap_boxes for pt in (r['p'][0], r['p'][-1])):
                    r['system'] = 'wlan'

        # Fit room detail projections (in-room dorm wiring)
        templates = extract_detail_templates(doc, model, info_sheets[title]) if title in info_sheets else []
        projected_routes: list[dict] = []

        assign_room_codes(rooms, base_floor, len(floors) > 1)
        for idx, rm in enumerate(rooms):
            poly = room_polys.get(idx)
            if poly is not None:
                rm['outline'] = np.round(poly.exterior.coords, 3).tolist()
                rm['area'] = round(float(poly.area), 1)
                c = poly.representative_point()
                rm['center'] = [round(float(c.x), 3), round(float(c.y), 3)]
                matched = match_detail_room(rm['type'], poly, templates)
                if matched:
                    rm['hasProjectedWiring'] = True
                    projected_routes.extend(matched)
            else:
                rm['area'] = None
                rm['center'] = rm['p']

        void_rings = [np.round(p.exterior.coords, 3).tolist() for p in void_polys.values()]

        # Count devices & routes per system
        sys_dev_counts = Counter(d['system'] for d in all_devices)
        sys_route_counts = Counter(r['system'] for r in all_routes)

        floor_data = {
            'key': tpl_key,
            'title': title,
            'floors': floors,
            'sheets': sheets_used,
            'origin': np.round(origin, 3).tolist(),
            'layers': layer_counts,
            'outlines': [np.round(r, 3).tolist() for r in outlines],
            'voids': void_rings,
            'facadeWindows': facade_wins,
            'columns': column_polys,
            'rooms': rooms,
            'entrances': all_entrances,
            'devices': all_devices,
            'routes': all_routes,
            'projectedRoutes': projected_routes,
            'axes': [[tag, *np.round((pt - origin) / 1000.0, 3).tolist()] for tag, pt in marks if tag in ('1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'J', 'K', 'L', 'M')],
        }
        write_json(out_dir / f'{tpl_key}.json', floor_data)
        floor_datasets[tpl_key] = floor_data

        report_floors.append(
            {
                'key': tpl_key,
                'title': title,
                'floors': floors,
                'axisError': round(axis_err, 7),
                'rooms': len(rooms),
                'roomPolys': len(room_polys),
                'voids': len(void_rings),
                'columns': len(column_polys),
                'entrances': len(all_entrances),
                'devices': dict(sys_dev_counts),
                'routes': dict(sys_route_counts),
                'projectedRoutes': len(projected_routes),
                'archLayers': layer_counts,
            }
        )
        print(
            f'  -> {tpl_key} ({title}): rooms={len(rooms)}({len(room_polys)} polys), '
            f'cols={len(column_polys)}, entrances={len(all_entrances)}, '
            f'devices={len(all_devices)} {dict(sys_dev_counts)}, routes={len(all_routes)}+{len(projected_routes)}proj'
        )

    print('[4/5] Computing multi-floor vertical risers & exporting schematics...')
    risers = build_vertical_risers(floor_datasets)
    schematics = export_schematics(doc, out_dir)

    manifest = {
        'project': '金陵科技学院江宁校区学生宿舍（全建筑与智能化 3D 数字孪生）',
        'dxfSource': args.dxf.name,
        'systems': SYSTEM_META,
        'levels': [
            {
                'floor': fnum,
                'code': spec['code'],
                'name': spec['name'],
                'z': spec['z'],
                'height': spec['height'],
                'template': spec['template'],
                'title': floor_datasets[spec['template']]['title'],
                'sheets': floor_datasets[spec['template']]['sheets'],
                'roomCount': len(floor_datasets[spec['template']]['rooms']),
                'entranceCount': len(floor_datasets[spec['template']]['entrances']),
                'deviceCount': len(floor_datasets[spec['template']]['devices']),
            }
            for fnum, spec in FLOOR_SPECS.items()
        ],
        'risers': risers,
        'schematics': schematics,
    }
    write_json(out_dir / 'manifest.json', manifest)
    write_json(out_dir / 'build_report.json', {'floors': report_floors, 'risers': risers, 'schematics': schematics})
    print(f'[5/5] Done! Risers={len(risers)}, Schematics={len(schematics)} -> {out_dir}')


if __name__ == '__main__':
    main()
