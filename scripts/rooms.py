"""Index CAD room labels, inferred enclosures and intersecting plan routes."""
import json
from pathlib import Path

import cv2
import numpy as np
from shapely.affinity import scale, translate
from shapely.geometry import LineString, Polygon

DATA = Path(__file__).resolve().parents[1] / 'public/data'
SCALE = 18
ROOM_LAYERS = {'wall', 'window', 'door'}


def boundaries(folder, view, data):
    raw = np.fromfile(folder / (view['key'] + '.bin'), dtype='<f4').reshape(-1, 2, 2)
    edges = []
    offset = 0
    for layer, size in data['layers'].items():
        if size and layer in ROOM_LAYERS:
            edges.append(raw[offset:offset+size])
        offset += size
    if not edges:
        return {}
    points = np.concatenate(edges)
    origin = np.floor(points.min(axis=(0, 1))) - 2
    width, height = np.ceil((points.max(axis=(0, 1)) - origin + 2) * SCALE).astype(int)
    walls = np.zeros((height, width), np.uint8)
    pixels = np.rint((points - origin) * SCALE).astype(np.int32)
    for a, b in pixels:
        cv2.line(walls, a, b, 255, 2)

    found = {}
    for width_px in (3, 11):
        kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (width_px, width_px))
        closed = cv2.morphologyEx(walls, cv2.MORPH_CLOSE, kernel)
        _, components, stats, _ = cv2.connectedComponentsWithStats((closed == 0).astype(np.uint8), connectivity=4)
        polygons = {}
        outside = components[0, 0]
        for index, room in enumerate(data['rooms']):
            if index in found:
                continue
            x, y = np.rint((room['p'] - origin) * SCALE).astype(int)
            if not (0 <= x < width and 0 <= y < height):
                continue
            area_id = components[y, x]
            left, top, w, h, area = stats[area_id]
            if area_id in (0, outside) or not 2 < area / SCALE**2 < 300:
                continue
            if area_id not in polygons:
                mask = (components[top:top+h, left:left+w] == area_id).astype(np.uint8)
                contours, _ = cv2.findContours(mask, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
                contour = max(contours, key=cv2.contourArea)
                ring = cv2.approxPolyDP(contour, 1.6, True).reshape(-1, 2)
                if len(ring) < 3:
                    continue
                poly = Polygon((ring + [left, top]) / SCALE + origin).buffer(0)
                if poly.geom_type != 'Polygon':
                    continue
                polygons[area_id] = poly
            found[index] = polygons[area_id]
    return found


def route_parts(line, room):
    clipped = line.intersection(room)
    for part in clipped.geoms if hasattr(clipped, 'geoms') else [clipped]:
        if part.geom_type == 'LineString' and part.length >= .08:
            yield np.round(part.coords, 4).tolist()


def detail_templates(folder, view):
    """Use the information-facility half of the double room detail."""
    data = json.loads((folder / (view['key'] + '.json')).read_text(encoding='utf-8'))
    paths = [(route, LineString(route['p'])) for route in data['routes']]
    for index, poly in boundaries(folder, view, data).items():
        label = data['rooms'][index]
        if label['p'][0] >= 0 or not label['type'].endswith('宿舍'):
            continue
        edge = poly.buffer(.12)
        lines = [(route, part) for route, path in paths for part in route_parts(path, edge)]
        if not lines:
            continue
        for sx, sy in ((1, 1), (-1, 1), (1, -1), (-1, -1)):
            oriented = scale(poly, sx, sy, origin=(0, 0))
            cx, cy = oriented.centroid.coords[0]
            segments = [
                dict(id=r['id'], layer=r['layer'], p=np.array(p)*[sx, sy]-[cx, cy])
                for r, p in lines
            ]
            yield label['type'], view['key'], view['title'], translate(oriented, -cx, -cy), segments


def fit_detail(room, poly, templates):
    cx, cy = poly.centroid.coords[0]
    target = translate(poly, -cx, -cy)
    best = .94
    match = None
    for kind, key, title, shape, segments in templates:
        if kind != room['type']:
            continue
        area = target.intersection(shape).area
        overlap = area / (target.area + shape.area - area)
        if overlap > best:
            best = overlap
            match = dict(key=key, title=title, fit=round(overlap, 3),
                         routes=[{**r, 'p': np.round(r['p']+[cx, cy], 4).tolist()} for r in segments])
    return match


def enrich(folder=DATA):
    manifest = json.loads((folder / 'index.json').read_text(encoding='utf-8'))
    for view in manifest['views']:
        if view['detail']:
            continue
        file = folder / (view['key'] + '.json')
        data = json.loads(file.read_text(encoding='utf-8'))
        polys = boundaries(folder, view, data)
        paths = [LineString(r['p']) for r in data['routes']]
        templates = [
            sample for detail in manifest['views']
            if detail['sheet'] == view['sheet'] and detail['detail'] > 1
            for sample in detail_templates(folder, detail)
        ]
        covered = 0
        fitted = 0
        for index, room in enumerate(data['rooms']):
            room['key'] = str(index + 1)
            room['area'] = ('地下室' if 0 in view['floors'] else
                            '北楼' if room['p'][1] > 55 else
                            '南楼' if room['p'][1] < 26 else '门厅与连廊')
            poly = polys.get(index)
            room.pop('reference', None)
            if poly is None:
                room.pop('outline', None)
                room.pop('wires', None)
                continue
            room['outline'] = np.round(poly.exterior.coords, 3).tolist()
            room['wires'] = [
                dict(i=i, parts=parts) for i, path in enumerate(paths)
                if (parts := list(route_parts(path, poly)))
            ]
            covered += bool(room['wires'])
            match = fit_detail(room, poly, templates)
            if match:
                room['reference'] = match
                fitted += 1
        file.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        print(view['key'], len(data['rooms']), len(polys), covered, fitted)


if __name__ == '__main__':
    enrich()

