"""Reconstruct presentation-grade floor outlines from the extracted CAD wall strokes."""
import json
from pathlib import Path

import cv2
import numpy as np
from shapely.geometry import Point, Polygon

DATA = Path(__file__).resolve().parents[1] / 'public/data'
PIXELS_PER_METRE = 10


def extract_outline(walls, radius):
    origin = np.floor(walls.min(axis=(0, 1))) - 3
    coords = np.rint((walls - origin) * PIXELS_PER_METRE).astype(np.int32)
    width, height = coords.max(axis=(0, 1)) + 31
    strokes = np.zeros((height, width), np.uint8)
    for start, end in coords:
        cv2.line(strokes, start, end, 255, 2)

    kernel = cv2.getStructuringElement(cv2.MORPH_ELLIPSE, (radius, radius))
    closed = cv2.morphologyEx(strokes, cv2.MORPH_CLOSE, kernel)
    contours, _ = cv2.findContours(closed, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    outlines = []
    for contour in contours:
        if cv2.contourArea(contour) < 900:
            continue
        ring = cv2.approxPolyDP(contour, 2.2, True).reshape(-1, 2)
        ring = ring / PIXELS_PER_METRE + origin
        poly = Polygon(ring).buffer(0)
        parts = poly.geoms if poly.geom_type == 'MultiPolygon' else [poly]
        for part in parts:
            if part.area >= 9:
                outlines.append(np.array(part.exterior.coords))
    return outlines


def facade_windows(outlines, windows):
    result = {}
    for ring in outlines:
        shape = Polygon(ring)
        starts, ends = ring[:-1], ring[1:]
        vectors = ends - starts
        lengths = np.linalg.norm(vectors, axis=1)
        valid = lengths > 1
        starts, vectors, lengths = starts[valid], vectors[valid], lengths[valid]
        direction = vectors / lengths[:, None]
        normal = direction[:, ::-1] * [-1, 1]
        for a, b in windows:
            delta = b - a
            width = np.linalg.norm(delta)
            if not .65 <= width <= 4.8:
                continue
            midpoint = (a+b)/2
            relative = midpoint - starts
            position = np.sum(relative * direction, axis=1)
            distance = np.abs(np.sum(relative * normal, axis=1))
            compatible = (np.abs(direction @ delta / width) > .98) & (position >= 0) & (position <= lengths)
            if not compatible.any():
                continue
            index = np.argmin(np.where(compatible, distance, np.inf))
            if distance[index] > .55:
                continue
            center = starts[index] + direction[index] * position[index]
            key = (*np.rint(center * 2).astype(int), round(abs(direction[index][0])))
            out = normal[index]
            if shape.covers(Point(center + .12*out)):
                out = -out
            center += out*.025
            half = min(width/2, position[index], lengths[index]-position[index])
            if half < .30:
                continue
            if key not in result or result[key][0] < half:
                extent = direction[index]*half
                result[key] = (half, np.round([center-extent,center+extent],3).tolist())
    return [points for _,points in result.values()]


def enrich(folder=DATA):
    manifest=json.loads((folder/'index.json').read_text(encoding='utf-8'))
    for view in manifest['views']:
        if view['detail']:
            continue
        key=view['key']
        filename=folder/(key+'.json')
        source=json.loads(filename.read_text(encoding='utf-8'))
        raw=np.fromfile(folder/(key+'.bin'),dtype='<f4').reshape(-1,2,2)
        cursor=0
        layers={}
        for kind,count in source['layers'].items():
            layers[kind]=raw[cursor:cursor+count]
            cursor+=count
        outlines=extract_outline(layers['wall'],31)
        source['outline']=[ring.round(3).tolist() for ring in outlines]
        source['facadeWindows']=facade_windows(outlines,layers['window'])
        filename.write_text(json.dumps(source,ensure_ascii=False,separators=(',',':')),encoding='utf-8')
        print(key,len(outlines),len(source['facadeWindows']))


if __name__=='__main__':
    enrich()

