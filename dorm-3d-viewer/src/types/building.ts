export type SystemId = 'pds' | 'wlan' | 'cctv' | 'access' | 'alarm' | 'pa';
export type ViewMode = 'exterior' | 'xray' | 'exploded' | 'slice';
export type CameraProjection = 'perspective' | 'ortho';

export interface SystemMeta {
  name: string;
  short: string;
  color: string;
  wireZ: number;
}

export interface FloorLevel {
  floor: number;
  code: string;
  name: string;
  z: number;
  height: number;
  template: string;
  title: string;
  sheets: Record<string, string>;
  roomCount: number;
  entranceCount: number;
  deviceCount: number;
}

export interface RiserItem {
  id: string;
  name: string;
  p: [number, number];
  zMin: number;
  zMax: number;
  floors: number[];
  sources: string[];
}

export interface SchematicItem {
  id: string;
  title: string;
  file: string;
  paths: number;
  texts: number;
}

export interface Manifest {
  project: string;
  dxfSource: string;
  systems: Record<SystemId, SystemMeta>;
  levels: FloorLevel[];
  risers: RiserItem[];
  schematics: SchematicItem[];
}

export interface RoomItem {
  code: string;
  codeTemplate: string;
  type: string;
  zone: string;
  p: [number, number];
  center: [number, number];
  area: number | null;
  outline?: [number, number][];
  hasProjectedWiring?: boolean;
}

export interface ResolvedRoom extends RoomItem {
  floor: number;
  floorCode: string;
  floorName: string;
  z: number;
  uid: string;
}

export interface EntranceItem {
  id: string;
  category: 'main_entrance' | 'access_gate' | 'access_door' | 'fire_exit' | 'civil_exit';
  label: string;
  p: [number, number];
  layer: string;
  layout: string;
  sheet: string;
}

export interface ResolvedEntrance extends EntranceItem {
  floor: number;
  floorCode: string;
  floorName: string;
  z: number;
  uid: string;
}

export interface DeviceItem {
  id: string;
  system: SystemId;
  type: string;
  block: string;
  kind: string;
  layer: string;
  layout: string;
  sheet: string;
  p: [number, number];
  z: number;
  rot: number;
}

export interface ResolvedDevice extends DeviceItem {
  floor: number;
  floorCode: string;
  floorName: string;
  worldZ: number;
  uid: string;
}

export interface RouteItem {
  id: string;
  system: SystemId;
  layer: string;
  layout?: string;
  sheet?: string;
  projected?: boolean;
  p: [number, number][];
}

export interface FloorData {
  key: string;
  title: string;
  floors: number[];
  sheets: Record<string, string>;
  origin: [number, number];
  layers: Record<string, number>;
  outlines: [number, number][][];
  voids: [number, number][][];
  facadeWindows: [[number, number], [number, number]][];
  columns: [number, number][][];
  rooms: RoomItem[];
  entrances: EntranceItem[];
  devices: DeviceItem[];
  routes: RouteItem[];
  projectedRoutes: RouteItem[];
  axes: [string, number, number][];
}

export type SelectedEntity =
  | { kind: 'room'; data: ResolvedRoom; devicesInside: ResolvedDevice[]; routeCount: number }
  | { kind: 'entrance'; data: ResolvedEntrance }
  | { kind: 'device'; data: ResolvedDevice }
  | { kind: 'route'; data: RouteItem & { floor: number; floorCode: string; lengthM: number } }
  | { kind: 'riser'; data: RiserItem };
