# 金科学生宿舍 · 全建筑与智能化 3D 数字孪生平台

基于 [金科学生宿舍-t3.dxf](../金科学生宿舍-t3.dxf) 构建的 **Blender 5.2 全建筑建模 + Vue 3 + TypeScript + Three.js** Web 端三维展示项目。

## 启动前端

```powershell
cd e:\codex\3d\dorm-3d-viewer
npm install
npm run dev
```

打开浏览器访问 `http://127.0.0.1:5178/`。

## Blender 工程文件

完整可编辑工程文件位于 `assets/blender/金科学生宿舍完整3D模型.blend`，可直接在 Blender 5.2 中打开查看、渲染或二次编辑。

## 一键从 DXF 重新提取并建模

```powershell
powershell -ExecutionPolicy Bypass -File pipeline/run_pipeline.ps1
```
