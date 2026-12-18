# 全建筑与智能化 3D 数字孪生工作台 (`dorm-3d-viewer`)

基于 **Blender 5.2 程序化建模 + Vue 3 + TypeScript + Pinia + Three.js** 构建的 Web 端建筑三维可视化与智能化布线查看平台。

## 启动前端

```powershell
npm install
npm run dev
```

打开浏览器访问 `http://127.0.0.1:5178/`。

## 技术特点

- **Three.js 0.180 渲染引擎**：按楼层异步加载 `.glb` 模型与独立设备库、立管模型，支持楼层剖切、展开、设备点选与平滑视角切换。
- **Blender 5.2 自动化管线**：通过 `pipeline/01_extract_dxf.py` 与 `pipeline/02_build_blender.py` 将 CAD 图元转换为带材质和层级的三维建筑模型，完整 `.blend` 工程位于 `assets/blender/` 目录。
- **Vue 3 + TypeScript + Pinia**：提供顶部工具栏、左侧空间树、楼层标高条、右侧属性面板及系统图抽屉。

## 一键从 DXF 重新提取并建模

```powershell
powershell -ExecutionPolicy Bypass -File pipeline/run_pipeline.ps1
```
