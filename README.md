# 金科学生宿舍 3D 布线图

在项目目录执行 `npm ci` 和 `npm start`，打开 [本机查看器](http://127.0.0.1:4176/)。

页面打开后显示一个连续的三维楼宇。点击楼体或左侧楼层，场景会打开该层的剖切，保留下方楼体作为空间参照。点击房间或通过房间列表搜索，镜头会在同一场景内拉近。面包屑可回到该楼层或整栋。房间列表中的序号用于界面定位。

- 金色为楼层总图布线，紫色为桥架。
- 青色为同房型大样的走线投影。程序使用原 CAD 居室轮廓做平移和镜像匹配。交并比大于 94% 的匹配才显示投影。点击线段可追溯原图 CAD 句柄。
- 依据墙、门和窗的 CAD 线条拟合房间边界。只有标注的房间仍可定位，详情会说明缺少可识别边界。
- 四至八层使用智施-04。B1 和屋顶底图来自公共安全布局。模型楼层和线束的竖向高度为示意。
- 现阶段显示已提取的 CAD 布线。移动通信室分器件待数据补充。

[Blender 工程](</E:/codex/3d/models/金科学生宿舍.blend>)提供建筑建模源文件。

## 重新生成

```powershell
python -m pip install ezdxf numpy shapely opencv-python
python scripts/convert.py "DXF 的完整路径"
python scripts/outline.py
python scripts/rooms.py
& "C:/Program Files/Blender Foundation/Blender 5.2/blender.exe" --background --factory-startup --python-exit-code 1 --python scripts/build_blender.py
```

网页依赖 Three.js，本机静态服务器直接读取 `public/data`。

