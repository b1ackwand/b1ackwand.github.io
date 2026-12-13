# Aesop tube viewer: pipeline notes

Live viewer (frozen v1): https://b1ackwand.github.io/aesop-tube/

## Pipeline
1. `blender_export.py` in Blender: per-frame vertex positions of `tube_sim` (collection Tube_main, Solidify off, viewport subdivision 0), topology, UVs, cap and nozzle meshes.
2. `pack_web_data.py`: Y-up conversion, every 2nd frame, int16 quantised deltas, gzip + base64 (`tube.b64.txt`, `parts.b64.txt`, `meta.json`). Base64 text because the claude.ai artifact host refuses `.bin`.
3. Label colour is computed in the browser from `label_paint_mask.png` (paint weight = (1-R)(1-G)(1-B) of `tube_label_mask_16bit.png`, 2048 px), so tube colours switch instantly.
4. `agx_bg_match.py`: helper used to match a background colour through AgX.

## Viewer
- three.js 0.187 + three-gpu-pathtracer 0.0.28 (patched: NaN guard that survives Apple GPU fast-math, firefly clamp at luminance 10).
- Hybrid: raster preview with GTAO while moving, path tracing fades in when still.
- Background is composited in display space (path tracer renders with transparent background).
- Normals split by angle (38 degrees) every frame; inner wall is a dark copy pushed 0.1 mm inward.
