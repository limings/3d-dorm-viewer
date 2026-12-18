# 建筑 3D 数字孪生与智能化布线可视化平台

一套基于 **CAD (DXF) 自动化解析 → Blender 5.2 程序化三维建模 → Three.js WebGL 实时渲染** 的建筑三维可视化与智能化弱电布线展示项目，支持整栋楼宇外观浏览、楼层动态剖切、楼层展开、房间级镜头聚焦与综合布线/桥架/无线 AP 空间溯源；仓库同时包含一个基于 WebGL 与写实渲染图的日式公寓室内 3D 场景示例（`japanese-apartment/`）。

---

## 3D 效果展示

### 1. 整栋建筑 3D 外观
由 Python 解析原始 CAD 平面与立面图元，并在 Blender 中自动拉伸墙体、楼板、门窗与屋顶机房生成的全建筑三维模型（GLB）。

![整栋建筑 3D 外观](docs/images/building-exterior.png)

### 2. 楼层展开与无线 AP 空间分布
支持 11 层（B1–9F 及屋顶）动态竖向展开，直观呈现各楼层空间结构与无线 AP 点位、综合布线及桥架的立体分布。

![楼层展开预览](docs/images/floor-exploded.png)

### 3. 单层三维剖切与智能化布线
点击楼体或楼层导航即可切换至对应楼层剖切视图，同屏叠加展示楼板墙体、建筑轴网、紫色桥架、金色综合布线及绿色无线 AP 节点。

![单层三维剖切](docs/images/floor-cutaway.png)

### 4. 房间级镜头聚焦与大样走线投影
支持按房间搜索并平滑拉近镜头；通过轮廓平移/镜像匹配算法（IoU > 94%）将标准房型大样走线（青色）自动投影至目标房间，点击线段可追溯原始 CAD 实体句柄。

![房间级布线特写](docs/images/room-wiring.png)

### 5. 室内 3D 写实渲染示例（`japanese-apartment/`）
仓库内另附一组原木风室内空间 3D 场景与写实渲染图：

| 客厅空间 | 卧室空间 |
| :---: | :---: |
| ![客厅渲染效果](japanese-apartment/renders/living.jpg) | ![卧室渲染效果](japanese-apartment/renders/bedroom_a.jpg) |

---

## 技术栈与管线架构

```text
CAD (DXF) ──▶ Python 几何解析与轮廓匹配 ──▶ Blender 5.2 自动化建模 & GLB 导出 ──▶ Web 3D 实时交互查看器
```

| 层级 | 核心技术 | 说明 |
| :--- | :--- | :--- |
| **三维建模与资产管线** | **Blender 5.2** (`bpy` Python API)、**glTF / GLB** | 无头模式（`--background`）脚本化构建墙体、楼板、门窗、立管及设备库，导出轻量化分楼层 `.glb` 模型与可二次编辑的 `.blend` 工程文件 |
| **CAD 解析与空间计算** | **Python 3**、`ezdxf`、`Shapely`、`NumPy`、`OpenCV` | 解析 DXF 图层、块参照与多段线，自动拟合房间多边形边界、执行房型大样轮廓匹配，并输出紧凑二进制几何（`.bin`）、结构化 JSON 与系统图 SVG |
| **Web 3D 渲染引擎** | **Three.js 0.180**、WebGL、OrbitControls | 实时加载分楼层 GLB 模型与布线几何，支持平滑相机过渡、楼层剖切/展开动画、射线拾取（Raycasting）与多图层独立显隐控制 |
| **前端应用（`dorm-3d-viewer/`）** | **Vue 3**、**TypeScript**、**Pinia**、**Vite 6**、`lucide-vue-next` | 组件化工作台，提供楼层标高条、资源树、属性检查器（Inspector）与系统图抽屉 |
| **轻量查看器（根目录）** | **原生 ES Module**、**Three.js**、**Node.js** | 零构建静态服务（`server.mjs`），直接读取 `public/data/` 中的 GLB 与二进制布线数据 |

---

## 项目目录结构

```text
.
├── dorm-3d-viewer/        # Vue 3 + TypeScript + Three.js 完整版三维数字孪生工作台
│   ├── pipeline/          # DXF 提取与 Blender 5.2 自动化建模管线脚本
│   ├── public/            # 分楼层 GLB 模型、设备库、数据 JSON 与系统图 SVG
│   ├── src/               # Vue 组件、Pinia 状态管理与 Three.js BuildingEngine
│   └── assets/blender/    # 完整可编辑 Blender 工程文件（.blend）
├── public/                # 轻量版 Web 3D 布线查看器前端与数据
├── scripts/               # Python CAD 转换、轮廓提取、房间拟合与 Blender 建模脚本
├── models/                # 建筑 Blender 工程文件与预览截图
├── japanese-apartment/    # 日式公寓室内 3D Web 查看器与写实渲染图
├── docs/images/           # README 展示用 3D 效果图
└── server.mjs             # 轻量版查看器本地静态服务
```

---

## 快速启动

### 方式一：启动完整版 3D 工作台（Vue 3 + Vite）

```powershell
cd dorm-3d-viewer
npm install
npm run dev
```

启动后在浏览器访问 `http://127.0.0.1:5178/`。

### 方式二：启动轻量版 3D 布线查看器

```powershell
npm ci
npm start
```

启动后在浏览器访问 `http://127.0.0.1:4176/`。

---

## 从 DXF 重新生成 3D 模型（可选）

仓库已包含编译好的 `.glb`、`.bin`、`.json` 数据与 `.blend` 工程，可直接运行前端。如需基于原始 DXF 图纸重新生成三维模型：

```powershell
python -m pip install ezdxf numpy shapely opencv-python
python scripts/convert.py "<你的 DXF 文件路径>"
python scripts/outline.py
python scripts/rooms.py
& "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" --background --factory-startup --python-exit-code 1 --python scripts/build_blender.py
```

或使用 `dorm-3d-viewer` 内置的一键管线：

```powershell
cd dorm-3d-viewer
powershell -ExecutionPolicy Bypass -File pipeline/run_pipeline.ps1
```
