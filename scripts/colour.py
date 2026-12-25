"""Bake Blender's display transform into a small log-spaced 3D texture.
Run with uv run --python 3.12 --with opencolorio --with numpy scripts/colour.py
"""
import os
from glob import glob
from pathlib import Path
import numpy as np
import PyOpenColorIO as ocio

path = os.environ.get("BLENDER_OCIO") or sorted(glob(
    "/Applications/Blender.app/Contents/Resources/*/datafiles/colormanagement/config.ocio"
))[-1]
config = ocio.Config.CreateFromFile(path)
group = ocio.GroupTransform()
look = ocio.LookTransform(src="scene_linear", dst="scene_linear", looks="AgX - Medium High Contrast")
group.appendTransform(look)
display = ocio.DisplayViewTransform(src="scene_linear", display="sRGB", view="AgX")
group.appendTransform(display)
transform = config.getProcessor(group).getDefaultCPUProcessor()

# Three.js samples the x axis first. log2(1 + 256*x) gives extra precision
# around black and the midtones and keeps zero exactly representable.
n = 48
axis = (np.exp2(np.linspace(0, 14, n)) - 1) / 256.
b, g, r = np.meshgrid(axis, axis, axis, indexing="ij")
table = np.stack((r, g, b), axis=-1).astype(np.float32).reshape(-1, 3)
transform.applyRGB(table)
Path("public/agx.bin").write_bytes(np.clip(np.rint(table*255), 0, 255).astype(np.uint8).tobytes())
print("AgX display LUT", table.shape, transform.applyRGB([.18,.18,.18]))
