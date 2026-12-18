"""Build the complete Jinke Student Dormitory 3D building & 6-system MEP model in Blender 5.2 and export modular GLBs.

Run:
  blender.exe --background --factory-startup --python-exit-code 1 --python pipeline/02_build_blender.py
"""
from __future__ import annotations

import json
import math
from pathlib import Path

import bmesh
import bpy
from mathutils import Matrix, Vector
import numpy as np

ROOT = Path(__file__).resolve().parents[1]
DATA_DIR = ROOT / 'public/data'
MODELS_DIR = ROOT / 'public/models'
BLEND_DIR = ROOT / 'assets/blender'
MODELS_DIR.mkdir(parents=True, exist_ok=True)
BLEND_DIR.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.unit_settings.length_unit = 'METERS'

# ---------------------------------------------------------------------------
# PBR Material Library
# ---------------------------------------------------------------------------
PALETTE = {
    'SiteGround': ((0.09, 0.13, 0.16, 1.0), 0.92, 0.0, 0.0),
    'SiteLawn': ((0.14, 0.28, 0.22, 1.0), 0.90, 0.0, 0.0),
    'Facade': ((0.76, 0.80, 0.79, 1.0), 0.78, 0.0, 0.0),
    'FacadeTrim': ((0.30, 0.39, 0.44, 1.0), 0.62, 0.15, 0.0),
    'RoofCap': ((0.44, 0.50, 0.52, 1.0), 0.84, 0.0, 0.0),
    'Canopy': ((0.18, 0.25, 0.30, 1.0), 0.35, 0.65, 0.0),
    'Glass': ((0.22, 0.48, 0.60, 0.62), 0.15, 0.10, 0.0),
    'Wall': ((0.78, 0.83, 0.84, 1.0), 0.85, 0.0, 0.0),
    'Column': ((0.60, 0.67, 0.70, 1.0), 0.78, 0.0, 0.0),
    'Slab': ((0.24, 0.31, 0.35, 1.0), 0.88, 0.0, 0.0),
    'Door': ((0.74, 0.52, 0.32, 1.0), 0.68, 0.0, 0.0),
    'FireDoor': ((0.78, 0.32, 0.24, 1.0), 0.55, 0.15, 0.0),
    'Window': ((0.28, 0.64, 0.78, 0.65), 0.18, 0.15, 0.0),
    'Stair': ((0.62, 0.69, 0.72, 1.0), 0.80, 0.0, 0.0),
    'Elevator': ((0.36, 0.54, 0.66, 0.80), 0.28, 0.55, 0.0),
    'Rail': ((0.48, 0.58, 0.64, 1.0), 0.38, 0.60, 0.0),
    'Interior': ((0.45, 0.54, 0.56, 1.0), 0.85, 0.0, 0.0),
    'ParkingLine': ((0.85, 0.78, 0.38, 1.0), 0.75, 0.0, 0.0),
    'Tray_Smart': ((0.39, 0.40, 0.95, 1.0), 0.42, 0.55, 0.15),
    'Tray_ISP': ((0.55, 0.36, 0.96, 1.0), 0.42, 0.55, 0.15),
    'Wire_pds': ((0.96, 0.62, 0.04, 1.0), 0.35, 0.20, 0.45),
    'Wire_wlan': ((0.06, 0.73, 0.51, 1.0), 0.35, 0.20, 0.55),
    'Wire_cctv': ((0.22, 0.74, 0.97, 1.0), 0.35, 0.20, 0.50),
    'Wire_access': ((0.98, 0.44, 0.52, 1.0), 0.35, 0.20, 0.50),
    'Wire_alarm': ((0.94, 0.27, 0.27, 1.0), 0.35, 0.20, 0.55),
    'Wire_pa': ((0.66, 0.33, 0.97, 1.0), 0.35, 0.20, 0.50),
    'Wire_projected': ((0.18, 0.84, 0.82, 1.0), 0.40, 0.15, 0.40),
    'Dev_pds': ((0.96, 0.62, 0.04, 1.0), 0.35, 0.35, 0.20),
    'Dev_wlan': ((0.06, 0.82, 0.56, 1.0), 0.30, 0.25, 0.35),
    'Dev_cctv': ((0.22, 0.76, 0.98, 1.0), 0.28, 0.45, 0.25),
    'Dev_access': ((0.98, 0.46, 0.54, 1.0), 0.30, 0.50, 0.25),
    'Dev_alarm': ((0.96, 0.28, 0.28, 1.0), 0.30, 0.25, 0.40),
    'Dev_pa': ((0.70, 0.40, 0.98, 1.0), 0.35, 0.30, 0.25),
    'Dev_Rack': ((0.18, 0.22, 0.28, 1.0), 0.38, 0.70, 0.05),
    'Dev_Metal': ((0.74, 0.79, 0.84, 1.0), 0.25, 0.85, 0.0),
    'Entrance_Gate': ((0.12, 0.85, 0.68, 1.0), 0.30, 0.30, 0.40),
}

MATS: dict[str, bpy.types.Material] = {}
for mname, (rgba, rough, metal, emit) in PALETTE.items():
    m = bpy.data.materials.new(mname)
    m.diffuse_color = rgba
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Base Color'].default_value = rgba
    bsdf.inputs['Roughness'].default_value = rough
    bsdf.inputs['Metallic'].default_value = metal
    if rgba[3] < 0.99:
        bsdf.inputs['Alpha'].default_value = rgba[3]
        m.blend_method = 'BLEND' if hasattr(m, 'blend_method') else 'OPAQUE'
    if emit > 0 and 'Emission Color' in bsdf.inputs:
        bsdf.inputs['Emission Color'].default_value = rgba
        bsdf.inputs['Emission Strength'].default_value = emit
    MATS[mname] = m


def make_collection(name: str, parent: bpy.types.Collection) -> bpy.types.Collection:
    col = bpy.data.collections.new(name)
    parent.children.link(col)
    return col


def build_mesh_obj(name: str, verts, faces, mat_key: str, col: bpy.types.Collection, category: str = '') -> bpy.types.Object | None:
    if not faces or not verts:
        return None
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.materials.append(MATS[mat_key])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj['category'] = category or mat_key
    return obj


def build_thick_segments(
    name: str,
    segments: np.ndarray,
    z_low: float,
    z_high: float,
    thickness: float,
    mat_key: str,
    col: bpy.types.Collection,
    min_len: float = 0.04,
    max_len: float = 200.0,
    category: str = '',
) -> bpy.types.Object | None:
    """Create solid extruded box-beams for 2D CAD segments (walls, doors, windows, trays, rails)."""
    if len(segments) == 0:
        return None
    verts = []
    faces = []
    half = thickness * 0.5
    for (x1, y1), (x2, y2) in segments:
        dx, dy = float(x2 - x1), float(y2 - y1)
        length = math.hypot(dx, dy)
        if length < min_len or length > max_len:
            continue
        nx, ny = -dy / length * half, dx / length * half
        i = len(verts)
        verts.extend(
            [
                (x1 + nx, y1 + ny, z_low),
                (x2 + nx, y2 + ny, z_low),
                (x2 - nx, y2 - ny, z_low),
                (x1 - nx, y1 - ny, z_low),
                (x1 + nx, y1 + ny, z_high),
                (x2 + nx, y2 + ny, z_high),
                (x2 - nx, y2 - ny, z_high),
                (x1 - nx, y1 - ny, z_high),
            ]
        )
        faces.extend(
            [
                (i, i + 1, i + 5, i + 4),
                (i + 1, i + 2, i + 6, i + 5),
                (i + 2, i + 3, i + 7, i + 6),
                (i + 3, i, i + 4, i + 7),
                (i + 4, i + 5, i + 6, i + 7),
            ]
        )
    return build_mesh_obj(name, verts, faces, mat_key, col, category)


def build_extruded_polygons(
    name: str,
    rings: list[list[list[float]]],
    z_low: float,
    z_high: float,
    mat_key: str,
    col: bpy.types.Collection,
    category: str = '',
) -> bpy.types.Object | None:
    """Extrude closed 2D polygon rings (columns, roof boxes) into clean solid prisms."""
    bm = bmesh.new()
    for ring in rings:
        pts = ring[:-1] if len(ring) > 3 and ring[0] == ring[-1] else ring
        if len(pts) < 3:
            continue
        bm_verts = []
        for x, y in pts:
            bm_verts.append(bm.verts.new((float(x), float(y), z_low)))
        try:
            f = bm.faces.new(bm_verts)
        except ValueError:
            continue
        res = bmesh.ops.extrude_face_region(bm, geom=[f])
        top_verts = [g for g in res['geom'] if isinstance(g, bmesh.types.BMVert)]
        bmesh.ops.translate(bm, verts=top_verts, vec=(0.0, 0.0, z_high - z_low))
    if len(bm.faces) == 0:
        bm.free()
        return None
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(MATS[mat_key])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj['category'] = category or mat_key
    return obj


def build_slab_with_voids(
    name: str,
    outlines: list[list[list[float]]],
    voids: list[list[list[float]]],
    z_top: float,
    thickness: float,
    mat_key: str,
    col: bpy.types.Collection,
) -> bpy.types.Object | None:
    """Use Blender 2D curve fill + extrude so floor slabs cleanly cut out double-height atrium voids."""
    if not outlines:
        return None
    curve = bpy.data.curves.new(name + '_curve', 'CURVE')
    curve.dimensions = '2D'
    curve.fill_mode = 'BOTH'
    curve.extrude = thickness * 0.5

    def add_ring(ring):
        pts = ring[:-1] if len(ring) > 3 and ring[0] == ring[-1] else ring
        if len(pts) < 3:
            return
        sp = curve.splines.new('POLY')
        sp.points.add(len(pts) - 1)
        flat = [val for x, y in pts for val in (float(x), float(y), 0.0, 1.0)]
        sp.points.foreach_set('co', flat)
        sp.use_cyclic_u = True

    for r in outlines:
        add_ring(r)
    for v in voids:
        add_ring(v)

    tmp_obj = bpy.data.objects.new(name + '_tmp', curve)
    col.objects.link(tmp_obj)
    depsgraph = bpy.context.evaluated_depsgraph_get()
    eval_obj = tmp_obj.evaluated_get(depsgraph)
    mesh = bpy.data.meshes.new_from_object(eval_obj)
    bpy.data.objects.remove(tmp_obj, do_unlink=True)
    bpy.data.curves.remove(curve, do_unlink=True)

    # Shift mesh vertices so slab occupies [z_top - thickness, z_top]
    shift = z_top - thickness * 0.5
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0.0, 0.0, shift))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()

    mesh.name = name
    mesh.materials.clear()
    mesh.materials.append(MATS[mat_key])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj['category'] = 'Slab'
    return obj


def cluster_boxes(segments: np.ndarray, pad: float = 0.6, min_count: int = 4) -> list[tuple[float, float, float, float]]:
    """Cluster nearby 2D segments into axis-aligned bounding boxes (for stairs & elevator shafts)."""
    if len(segments) == 0:
        return []
    boxes = []
    for (x1, y1), (x2, y2) in segments:
        lo_x, hi_x = min(x1, x2), max(x1, x2)
        lo_y, hi_y = min(y1, y2), max(y1, y2)
        if math.hypot(hi_x - lo_x, hi_y - lo_y) > 12.0:
            continue
        merged = False
        for b in boxes:
            if not (hi_x + pad < b[0] or lo_x - pad > b[2] or hi_y + pad < b[1] or lo_y - pad > b[3]):
                b[0] = min(b[0], lo_x)
                b[1] = min(b[1], lo_y)
                b[2] = max(b[2], hi_x)
                b[3] = max(b[3], hi_y)
                b[4] += 1
                merged = True
                break
        if not merged:
            boxes.append([lo_x, lo_y, hi_x, hi_y, 1])

    # Iterative merge pass
    changed = True
    while changed:
        changed = False
        out = []
        for b in boxes:
            hit = False
            for o in out:
                if not (b[2] + pad < o[0] or b[0] - pad > o[2] or b[3] + pad < o[1] or b[1] - pad > o[3]):
                    o[0] = min(o[0], b[0])
                    o[1] = min(o[1], b[1])
                    o[2] = max(o[2], b[2])
                    o[3] = max(o[3], b[3])
                    o[4] += b[4]
                    hit = True
                    changed = True
                    break
            if not hit:
                out.append(b)
        boxes = out

    return [(b[0], b[1], b[2], b[3]) for b in boxes if b[4] >= min_count]


def build_stairs_mesh(name: str, segments: np.ndarray, floor_h: float, col: bpy.types.Collection) -> bpy.types.Object | None:
    """Generate realistic 3D double-flight stair steps inside each clustered stairwell."""
    boxes = cluster_boxes(segments, pad=0.7, min_count=6)
    bm = bmesh.new()
    for x0, y0, x1, y1 in boxes:
        w, d = x1 - x0, y1 - y0
        if not (1.6 <= min(w, d) <= 8.0 and 2.5 <= max(w, d) <= 12.0):
            continue
        along_x = w >= d
        steps = 10
        half_h = floor_h * 0.5
        step_h = half_h / steps
        if along_x:
            run_len = w * 0.68
            land_x = x0 + run_len
            flight_w = d * 0.46
            # Flight 1 (lower half)
            for s in range(steps):
                sx0 = x0 + run_len * (s / steps)
                sx1 = x0 + run_len * ((s + 1) / steps)
                sz = (s + 1) * step_h
                bmesh.ops.create_cube(
                    bm,
                    size=1.0,
                    matrix=Matrix.Translation(((sx0 + sx1) / 2, y0 + flight_w / 2, sz / 2))
                    @ Matrix.Diagonal((sx1 - sx0, flight_w, sz, 1.0)),
                )
            # Mid landing
            bmesh.ops.create_cube(
                bm,
                size=1.0,
                matrix=Matrix.Translation(((land_x + x1) / 2, (y0 + y1) / 2, half_h - 0.1))
                @ Matrix.Diagonal((x1 - land_x, d, 0.2, 1.0)),
            )
            # Flight 2 (upper half returning)
            for s in range(steps):
                sx1 = land_x - run_len * (s / steps)
                sx0 = land_x - run_len * ((s + 1) / steps)
                sz0 = half_h + s * step_h
                bmesh.ops.create_cube(
                    bm,
                    size=1.0,
                    matrix=Matrix.Translation(((sx0 + sx1) / 2, y1 - flight_w / 2, sz0 + step_h * 0.5))
                    @ Matrix.Diagonal((sx1 - sx0, flight_w, step_h + 0.14, 1.0)),
                )
        else:
            run_len = d * 0.68
            land_y = y0 + run_len
            flight_w = w * 0.46
            for s in range(steps):
                sy0 = y0 + run_len * (s / steps)
                sy1 = y0 + run_len * ((s + 1) / steps)
                sz = (s + 1) * step_h
                bmesh.ops.create_cube(
                    bm,
                    size=1.0,
                    matrix=Matrix.Translation((x0 + flight_w / 2, (sy0 + sy1) / 2, sz / 2))
                    @ Matrix.Diagonal((flight_w, sy1 - sy0, sz, 1.0)),
                )
            bmesh.ops.create_cube(
                bm,
                size=1.0,
                matrix=Matrix.Translation(((x0 + x1) / 2, (land_y + y1) / 2, half_h - 0.1))
                @ Matrix.Diagonal((w, y1 - land_y, 0.2, 1.0)),
            )
            for s in range(steps):
                sy1 = land_y - run_len * (s / steps)
                sy0 = land_y - run_len * ((s + 1) / steps)
                sz0 = half_h + s * step_h
                bmesh.ops.create_cube(
                    bm,
                    size=1.0,
                    matrix=Matrix.Translation((x1 - flight_w / 2, (sy0 + sy1) / 2, sz0 + step_h * 0.5))
                    @ Matrix.Diagonal((flight_w, sy1 - sy0, step_h + 0.14, 1.0)),
                )
    if len(bm.faces) == 0:
        bm.free()
        return None
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(MATS['Stair'])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj['category'] = 'Stair'
    return obj


def build_elevators_mesh(name: str, segments: np.ndarray, floor_h: float, col: bpy.types.Collection) -> bpy.types.Object | None:
    """Build 3D elevator shaft frames and cab volumes."""
    boxes = cluster_boxes(segments, pad=0.35, min_count=3)
    bm = bmesh.new()
    for x0, y0, x1, y1 in boxes:
        w, d = x1 - x0, y1 - y0
        if not (1.0 <= w <= 5.5 and 1.0 <= d <= 5.5):
            continue
        cx, cy = (x0 + x1) * 0.5, (y0 + y1) * 0.5
        # Corner rails
        for sx in (x0 + 0.08, x1 - 0.08):
            for sy in (y0 + 0.08, y1 - 0.08):
                bmesh.ops.create_cube(
                    bm,
                    size=1.0,
                    matrix=Matrix.Translation((sx, sy, floor_h * 0.5)) @ Matrix.Diagonal((0.12, 0.12, floor_h, 1.0)),
                )
        # Cab volume
        bmesh.ops.create_cube(
            bm,
            size=1.0,
            matrix=Matrix.Translation((cx, cy, 1.20)) @ Matrix.Diagonal((max(0.8, w - 0.35), max(0.8, d - 0.35), 2.35, 1.0)),
        )
    if len(bm.faces) == 0:
        bm.free()
        return None
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(MATS['Elevator'])
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj['category'] = 'Elevator'
    return obj


def build_wire_tubes(
    name: str,
    routes: list[dict],
    z_height: float,
    radius: float,
    mat_key: str,
    col: bpy.types.Collection,
) -> bpy.types.Object | None:
    """Build clean 3D prism conduit tubes along CAD wiring polylines."""
    if not routes:
        return None
    verts = []
    faces = []
    for r in routes:
        pts = r['p']
        for i in range(len(pts) - 1):
            x1, y1 = float(pts[i][0]), float(pts[i][1])
            x2, y2 = float(pts[i + 1][0]), float(pts[i + 1][1])
            dx, dy = x2 - x1, y2 - y1
            L = math.hypot(dx, dy)
            if L < 0.02:
                continue
            nx, ny = -dy / L * radius, dx / L * radius
            idx = len(verts)
            verts.extend(
                [
                    (x1 + nx, y1 + ny, z_height - radius),
                    (x2 + nx, y2 + ny, z_height - radius),
                    (x2 - nx, y2 - ny, z_height - radius),
                    (x1 - nx, y1 - ny, z_height - radius),
                    (x1 + nx, y1 + ny, z_height + radius),
                    (x2 + nx, y2 + ny, z_height + radius),
                    (x2 - nx, y2 - ny, z_height + radius),
                    (x1 - nx, y1 - ny, z_height + radius),
                ]
            )
            faces.extend(
                [
                    (idx, idx + 1, idx + 5, idx + 4),
                    (idx + 1, idx + 2, idx + 6, idx + 5),
                    (idx + 2, idx + 3, idx + 7, idx + 6),
                    (idx + 3, idx, idx + 4, idx + 7),
                    (idx + 4, idx + 5, idx + 6, idx + 7),
                    (idx, idx + 3, idx + 2, idx + 1),
                ]
            )
    return build_mesh_obj(name, verts, faces, mat_key, col, mat_key)


# ---------------------------------------------------------------------------
# Custom 3D Equipment Prototype Library
# ---------------------------------------------------------------------------
def build_device_prototypes(col: bpy.types.Collection) -> dict[str, bpy.types.Object]:
    """Create distinct recognizable 3D PBR meshes for every weak-current device type."""
    protos: dict[str, bpy.types.Object] = {}

    def finalize(kind: str, bm: bmesh.types.BMesh, mat_key: str):
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new('DevMesh_' + kind)
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(MATS[mat_key])
        mesh.update()
        obj = bpy.data.objects.new('Device_' + kind, mesh)
        col.objects.link(obj)
        obj['device_kind'] = kind
        protos[kind] = obj

    # 1. Ceiling / Wall AP (sleek disc + indicator dome)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=16, radius1=0.18, radius2=0.15, depth=0.06)
    finalize('ap', bm, 'Dev_wlan')

    # 2. Outdoor AP (rugged rectangular panel + dual antennas)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.26, 0.10, 0.34, 1.0)))
    for sx in (-0.08, 0.08):
        bmesh.ops.create_cone(
            bm, cap_ends=True, segments=8, radius1=0.015, radius2=0.012, depth=0.22, matrix=Matrix.Translation((sx, 0, 0.25))
        )
    finalize('ap_outdoor', bm, 'Dev_wlan')

    # 3. Bullet Camera (bracket + elongated cylindrical housing + sun hood)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((-0.14, 0, 0.08)) @ Matrix.Diagonal((0.18, 0.05, 0.05, 1.0)))
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        segments=12,
        radius1=0.075,
        radius2=0.085,
        depth=0.28,
        matrix=Matrix.Translation((0.05, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'),
    )
    finalize('bullet_cam', bm, 'Dev_cctv')

    # 4. Face Recognition Camera (wider dual-lens housing)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.28, 0.18, 0.14, 1.0)))
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        segments=12,
        radius1=0.06,
        radius2=0.06,
        depth=0.10,
        matrix=Matrix.Translation((0.16, 0, 0)) @ Matrix.Rotation(math.pi / 2, 4, 'Y'),
    )
    finalize('face_cam', bm, 'Dev_cctv')

    # 5. Dome Camera (base ring + hemispherical dome)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=14, radius1=0.14, radius2=0.14, depth=0.04, matrix=Matrix.Translation((0, 0, 0.02)))
    bmesh.ops.create_uvsphere(bm, u_segments=12, v_segments=6, radius=0.11, matrix=Matrix.Translation((0, 0, -0.02)))
    finalize('dome_cam', bm, 'Dev_cctv')

    # 6. Turnstile Wing Gate (摆闸边机: stainless pedestal + translucent wing flap)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0, 0.50)) @ Matrix.Diagonal((1.20, 0.28, 1.00, 1.0)))
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0.34, 0.55)) @ Matrix.Diagonal((0.06, 0.42, 0.72, 1.0)))
    finalize('turnstile', bm, 'Dev_access')

    # 7. Magnetic Lock (horizontal bar above door)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.36, 0.09, 0.09, 1.0)))
    finalize('mag_lock', bm, 'Dev_access')

    # 8. Card Reader / Exit Button / Controller
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.10, 0.05, 0.16, 1.0)))
    finalize('card_reader', bm, 'Dev_access')

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.10, 0.04, 0.10, 1.0)))
    finalize('exit_button', bm, 'Dev_access')

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.32, 0.12, 0.36, 1.0)))
    finalize('controller', bm, 'Dev_access')

    # 9. Alarm Devices (manual call point, dual-tech detector, strobe siren)
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.14, 0.06, 0.14, 1.0)))
    finalize('alarm_button', bm, 'Dev_alarm')

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.12, 0.10, 0.18, 1.0)))
    finalize('detector', bm, 'Dev_alarm')

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=12, radius1=0.11, radius2=0.07, depth=0.14)
    finalize('siren', bm, 'Dev_alarm')

    # 10. Public Address Speaker (ceiling grille horn)
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=16, radius1=0.19, radius2=0.12, depth=0.09)
    finalize('speaker', bm, 'Dev_pa')

    # 11. Server Rack (42U) & Floor Network Rack
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0, 1.05)) @ Matrix.Diagonal((0.75, 0.95, 2.10, 1.0)))
    finalize('server_rack', bm, 'Dev_Rack')

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((0, 0, 0.90)) @ Matrix.Diagonal((0.60, 0.65, 1.80, 1.0)))
    finalize('rack', bm, 'Dev_Rack')

    # 12. Media Box / Outlet / Sensor / Riser Marker
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.32, 0.12, 0.26, 1.0)))
    finalize('media_box', bm, 'Dev_pds')

    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Diagonal((0.12, 0.06, 0.12, 1.0)))
    finalize('outlet', bm, 'Dev_pds')

    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=10, v_segments=6, radius=0.10)
    finalize('sensor', bm, 'Dev_pds')

    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=0.14, radius2=0.14, depth=0.35)
    finalize('riser_marker', bm, 'Tray_Smart')

    return protos


def export_selected_glb(objects: list[bpy.types.Object], filepath: Path) -> None:
    if not objects:
        return
    bpy.ops.object.select_all(action='DESELECT')
    for o in objects:
        o.hide_set(False)
        o.hide_viewport = False
        o.select_set(True)
    bpy.ops.export_scene.gltf(
        filepath=str(filepath),
        export_format='GLB',
        use_selection=True,
        export_extras=True,
        export_materials='EXPORT',
        export_animations=False,
    )


def main() -> None:
    manifest = json.loads((DATA_DIR / 'manifest.json').read_text(encoding='utf-8'))
    systems_meta = manifest['systems']

    root_col = make_collection('金科学生宿舍 · 全建筑与智能化3D模型', scene.collection)
    proto_col = make_collection('00_3D设备原型库', root_col)
    ext_col = make_collection('01_建筑外观与场地', root_col)
    riser_col = make_collection('02_弱电竖井主干', root_col)
    tpl_root = make_collection('03_楼层模板源集合', root_col)
    floors_inst_col = make_collection('04_整栋11层实例化总装', root_col)

    # 1. Build & Export Device Library
    protos = build_device_prototypes(proto_col)
    export_selected_glb(list(protos.values()), MODELS_DIR / 'device_library.glb')
    proto_col.hide_viewport = True
    proto_col.hide_render = True

    # Load all floor templates
    tpl_keys = sorted(set(lv['template'] for lv in manifest['levels']), key=lambda k: int(k[1:]))
    tpl_data: dict[str, dict] = {}
    tpl_collections: dict[str, bpy.types.Collection] = {}

    for key in tpl_keys:
        data = json.loads((DATA_DIR / f'{key}.json').read_text(encoding='utf-8'))
        tpl_data[key] = data
        base_floor = data['floors'][0]
        lv_info = next(lv for lv in manifest['levels'] if lv['floor'] == base_floor)
        floor_h = float(lv_info['height'])
        wall_h = 3.50 if base_floor == 9 else (2.95 if base_floor == 10 else max(2.8, floor_h - 0.18))
        ceiling_z = min(wall_h - 0.18, 4.75 if base_floor == 0 else 3.35)

        col = make_collection(f'{key}_{data["title"]}', tpl_root)
        tpl_collections[key] = col

        raw = np.fromfile(DATA_DIR / f'{key}_arch.bin', dtype='<f4').reshape(-1, 2, 2)
        cursor = 0
        arch: dict[str, np.ndarray] = {}
        for lkind, count in data['layers'].items():
            arch[lkind] = raw[cursor : cursor + count]
            cursor += count

        export_objs: list[bpy.types.Object] = []

        def keep(o: bpy.types.Object | None):
            if o is not None:
                export_objs.append(o)

        # Solid Floor Slab (with 2F atrium voids!)
        keep(build_slab_with_voids('Slab', data['outlines'], data.get('voids', []), 0.0, 0.18, 'Slab', col))

        # Solid Architectural Walls
        keep(build_thick_segments('Wall', arch['wall'], 0.0, wall_h, 0.18, 'Wall', col, min_len=0.05, category='Wall'))

        # Solid Structural Columns
        keep(build_extruded_polygons('Column', data.get('columns', []), 0.0, wall_h + 0.02, 'Column', col, category='Column'))

        # Doors & Fire/Civil Defense Doors
        keep(build_thick_segments('Door', arch['door'], 0.0, 2.15, 0.06, 'Door', col, min_len=0.45, max_len=3.0, category='Door'))
        keep(build_thick_segments('FireDoor', arch['fire_door'], 0.0, 2.20, 0.08, 'FireDoor', col, min_len=0.45, max_len=3.6, category='FireDoor'))

        # Windows
        keep(build_thick_segments('Window', arch['window'], 0.88, min(2.38, wall_h - 0.25), 0.08, 'Window', col, min_len=0.30, max_len=8.0, category='Window'))

        # Stairs & Elevators
        keep(build_stairs_mesh('Stair', arch['stair'], floor_h, col))
        keep(build_elevators_mesh('Elevator', arch['elevator'], wall_h, col))

        # Balcony Railings
        keep(build_thick_segments('Rail', arch['rail'], 0.10, 1.12, 0.05, 'Rail', col, min_len=0.15, category='Rail'))

        # Interior Furniture / Sanitary / B1 Parking Lines
        if base_floor == 0:
            keep(build_thick_segments('Interior', arch['interior'], 0.01, 0.04, 0.10, 'ParkingLine', col, min_len=0.3, category='Interior'))
        else:
            keep(build_thick_segments('Interior', arch['interior'], 0.02, 0.58, 0.05, 'Interior', col, min_len=0.18, max_len=3.5, category='Interior'))

        # Dual Cable Trays (Smart + ISP)
        tray_z = ceiling_z - 0.06
        keep(build_thick_segments('Tray_Smart', arch['tray_smart'], tray_z - 0.05, tray_z + 0.05, 0.22, 'Tray_Smart', col, min_len=0.12, category='Tray_Smart'))
        keep(build_thick_segments('Tray_ISP', arch['tray_isp'], tray_z - 0.16, tray_z - 0.06, 0.20, 'Tray_ISP', col, min_len=0.12, category='Tray_ISP'))

        # All 6 Weak-Current System Wiring Conduits (staggered heights)
        for sys_id, smeta in systems_meta.items():
            sys_routes = [r for r in data['routes'] if r['system'] == sys_id]
            z_wire = min(ceiling_z + 0.08, float(smeta['wireZ']) + (1.40 if base_floor == 0 else 0.0))
            keep(build_wire_tubes(f'Wire_{sys_id}', sys_routes, z_wire, 0.045, f'Wire_{sys_id}', col))

        # Projected Dormitory Detail In-Room Wiring
        if data.get('projectedRoutes'):
            keep(build_wire_tubes('Wire_projected', data['projectedRoutes'], min(ceiling_z, 3.08), 0.032, 'Wire_projected', col))

        # Export clean floor GLB (architecture + trays + 6-system wiring)
        export_selected_glb(export_objs, MODELS_DIR / f'floor_{key}.glb')

        # Also place Blender device instances & room empties inside the .blend file (for direct Blender viewing)
        dev_subcol = make_collection(f'{key}_设备与房间', col)
        for dev in data['devices']:
            proto = protos.get(dev['kind'])
            if proto is None:
                continue
            inst = bpy.data.objects.new(f"{dev['type']}_{dev['id']}", proto.data)
            dev_subcol.objects.link(inst)
            dz = min(float(dev['z']) + (1.30 if base_floor == 0 and dev['z'] > 2.0 else 0.0), wall_h - 0.05)
            inst.location = (float(dev['p'][0]), float(dev['p'][1]), dz)
            inst.rotation_euler = (0.0, 0.0, math.radians(float(dev.get('rot', 0.0))))
            inst['cad_handle'] = dev['id']
            inst['cad_system'] = dev['system']
            inst['cad_layer'] = dev['layer']
        for rm in data['rooms']:
            emp = bpy.data.objects.new(f"{rm['code']} {rm['type']}", None)
            dev_subcol.objects.link(emp)
            emp.empty_display_size = 0.25
            emp.location = (float(rm['center'][0]), float(rm['center'][1]), 0.35)

        print(f'  Built floor_{key}.glb ({len(export_objs)} semantic meshes, {len(data["devices"])} blend devices)')

    # 2. Build Complete Building Exterior Shell + Site Context (site_exterior.glb)
    ext_objs: list[bpy.types.Object] = []

    # Ground plaza & courtyard lawn
    all_pts = [pt for d in tpl_data.values() for ring in d['outlines'] for pt in ring]
    if all_pts:
        arr = np.array(all_pts)
        min_x, min_y = arr.min(axis=0) - 24.0
        max_x, max_y = arr.max(axis=0) + 24.0
        cx, cy = (min_x + max_x) * 0.5, (min_y + max_y) * 0.5
        bm = bmesh.new()
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((cx, cy, -0.35)) @ Matrix.Diagonal((max_x - min_x, max_y - min_y, 0.30, 1.0)))
        mesh = bpy.data.meshes.new('SiteGround')
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(MATS['SiteGround'])
        g_obj = bpy.data.objects.new('SiteGround', mesh)
        ext_col.objects.link(g_obj)
        ext_objs.append(g_obj)

    for lv in manifest['levels']:
        fnum = lv['floor']
        if fnum == 0:
            continue
        d = tpl_data[lv['template']]
        z0 = float(lv['z'])
        h = float(lv['height'])
        outlines = d['outlines']
        if not outlines:
            continue
        shell_h = 1.65 if fnum == 10 else h

        # Exterior facade perimeter walls
        f_verts, f_faces = [], []
        t_verts, t_faces = [], []
        for ring in outlines:
            loop = ring[:-1] if len(ring) > 3 and ring[0] == ring[-1] else ring
            n = len(loop)
            if n < 3:
                continue
            i = len(f_verts)
            f_verts.extend([(float(x), float(y), z0) for x, y in loop])
            f_verts.extend([(float(x), float(y), z0 + shell_h - 0.16) for x, y in loop])
            f_faces.extend([(i + j, i + (j + 1) % n, i + n + (j + 1) % n, i + n + j) for j in range(n)])
            # Spandrel cornice band between floors
            ti = len(t_verts)
            t_verts.extend([(float(x), float(y), z0 + shell_h - 0.18) for x, y in loop])
            t_verts.extend([(float(x), float(y), z0 + shell_h) for x, y in loop])
            t_faces.extend([(ti + j, ti + (j + 1) % n, ti + n + (j + 1) % n, ti + n + j) for j in range(n)])

        o_wall = build_mesh_obj(f'ExtWall_{fnum:02d}F', f_verts, f_faces, 'Facade', ext_col, 'Exterior')
        o_trim = build_mesh_obj(f'ExtTrim_{fnum:02d}F', t_verts, t_faces, 'FacadeTrim', ext_col, 'Exterior')
        if o_wall:
            o_wall['floor'] = fnum
            ext_objs.append(o_wall)
        if o_trim:
            o_trim['floor'] = fnum
            ext_objs.append(o_trim)

        # Roof cap on 9F / Roof level
        if fnum in (9, 10):
            o_cap = build_slab_with_voids(f'ExtRoof_{fnum:02d}F', outlines, [], z0 + shell_h, 0.16, 'RoofCap', ext_col)
            if o_cap:
                o_cap['floor'] = fnum
                ext_objs.append(o_cap)

        # Facade window glass bands
        fwins = np.array(d.get('facadeWindows', []), dtype=float)
        if len(fwins) > 0:
            o_glass = build_thick_segments(
                f'ExtGlass_{fnum:02d}F', fwins, z0 + 1.05, z0 + min(2.45, shell_h - 0.35), 0.10, 'Glass', ext_col, min_len=0.4, category='ExteriorGlass'
            )
            if o_glass:
                o_glass['floor'] = fnum
                ext_objs.append(o_glass)

    export_selected_glb(ext_objs, MODELS_DIR / 'site_exterior.glb')
    print(f'  Built site_exterior.glb ({len(ext_objs)} exterior meshes)')

    # 3. Build Multi-Floor Vertical Weak-Current Risers (risers.glb)
    riser_objs: list[bpy.types.Object] = []
    for r in manifest.get('risers', []):
        rx, ry = float(r['p'][0]), float(r['p'][1])
        z0, z1 = float(r['zMin']), float(r['zMax'])
        rh = max(1.0, z1 - z0)
        zc = (z0 + z1) * 0.5
        bm = bmesh.new()
        # Smart vertical tray trunk + ISP vertical tray trunk side-by-side
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((rx - 0.18, ry, zc)) @ Matrix.Diagonal((0.28, 0.16, rh, 1.0)))
        bmesh.ops.create_cube(bm, size=1.0, matrix=Matrix.Translation((rx + 0.18, ry, zc)) @ Matrix.Diagonal((0.24, 0.14, rh, 1.0)))
        mesh = bpy.data.meshes.new(r['id'])
        bm.to_mesh(mesh)
        bm.free()
        mesh.materials.append(MATS['Tray_Smart'])
        obj = bpy.data.objects.new(r['id'], mesh)
        riser_col.objects.link(obj)
        obj['riser_name'] = r['name']
        obj['floors'] = ','.join(str(x) for x in r['floors'])
        riser_objs.append(obj)

    export_selected_glb(riser_objs, MODELS_DIR / 'risers.glb')
    print(f'  Built risers.glb ({len(riser_objs)} vertical shafts)')

    # 4. Assemble Full 11-Floor Instanced Building Inside .blend
    tpl_root.hide_viewport = True
    tpl_root.hide_render = True
    for lv in manifest['levels']:
        inst = bpy.data.objects.new(f"{lv['code']}_{lv['name']}", None)
        floors_inst_col.objects.link(inst)
        inst.instance_type = 'COLLECTION'
        inst.instance_collection = tpl_collections[lv['template']]
        inst.location = (0.0, 0.0, float(lv['z']))
        inst['floor'] = lv['floor']
        inst['elevation_m'] = lv['z']

    # Set nice default viewport angle for direct opening in Blender GUI
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type == 'VIEW_3D':
                sp = area.spaces.active
                sp.shading.type = 'MATERIAL'
                sp.overlay.show_floor = True
                sp.region_3d.view_distance = 165.0
                sp.region_3d.view_location = (42.0, 44.0, 14.0)
                sp.region_3d.view_rotation = Vector((-0.65, 0.85, -0.58)).to_track_quat('-Z', 'Y')

    blend_path = BLEND_DIR / '金科学生宿舍完整3D模型.blend'
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path), compress=True)
    print(f'Saved Blender project: {blend_path}')


if __name__ == '__main__':
    main()
