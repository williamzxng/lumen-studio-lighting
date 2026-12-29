# Lumen patch notes

[Studio guide](README.md) · [Controls and shortcuts](docs/controls.md) · [Rendering details](docs/rendering.md)

## 0.2.1 · 29 December 2026

- Open static **glTF** and **FBX** models with embedded or separate PNG and JPEG textures. Select any external files with the model, including the BIN for glTF. Lumen names missing files so you can reselect them.
- **Import model** shows one short instruction per format. Select the OBJ, MTL and texture images together for textured OBJ models. **Import details** contains the file limits and storage notes.
- **Compare lighting** and **Import model** work as soon as the toolbar appears, including after a refresh. Lumen captures the requested lighting or opens the selected model once the first frame is ready.

## 0.2.0 · 29 December 2026

### Light your own models and take the lights into Blender

Try one of Lumen’s 40 lighting setups on a model from your computer. Adjust the shot, compare the original materials with clay, then take the lights into Blender or send someone a link to the setup. The original presets and David lessons are still here.

### Models and shadows

- Open one static **GLB, OBJ or STL** at a time. Lumen centres and fits the model, uses supported materials and textures by default, and falls back to clay. For OBJ, select the MTL and textures with the model.
- Use **W** to move, **E** to rotate and **R** to scale from 25% to 1,000% of the automatic fit. The handles follow the model’s axes. Reset one tool or all three, seat the model on the podium or floor, or replace it without losing the lighting.
- Keep working while Lumen prepares shadows and reflected light in the background. The HD preview now resolves finer contact shadows under models, smooths shadows across the curved backdrop and keeps more detail on the podium at low angles.
- Dense meshes are simplified locally. The original file stays untouched. Inputs can contain up to **1 million triangles** and **3 million vertices**, with a **265 MiB** limit after preprocessing. Fine detail can soften during simplification. [File and material limits](docs/controls.md#import-model)

### Camera and scene

- Select the tripod or open **Scene → Camera** for height, tilt, roll, distance (0.25–5 m), focal length (5–200 mm) and zoom (25–300%). Aperture, shutter speed and ISO simulate exposure. Depth of field and motion blur are outside this simulation.
- Adjust **Scene spacing** from 75% to 400%. The camera and lights move horizontally while the subject and equipment keep their size. Lumen compensates light power for distance and automatically fits the studio view.
- Resize the podium or turn it off. Pick a **Focus point** to aim the camera and subject lights at a feature as the model moves. Each light can also follow its own target.

### Lights and lessons

- **Edit light** lets you rename, duplicate, lock, reset or remove a fixture. Rotate a stripbox with **Roll** or lock its position while you experiment with colour and power.
- Give lights roles like **Key**, **Fill**, **Rim** and **Backdrop**. **Learn** walks through custom setups in lighting order while the editor keeps your arrangement.

### Export and sharing

- **Blender lights (.usda)** exports the enabled lights under one parent. Adjust each light in Blender after import. Fixture shapes and power are approximations. The file excludes the subject, camera, backdrop, flags and reflectors. [Try the three example files](README.md#try-three-point-in-blender).
- Export and reopen **setup JSON** or **camera JSON**. Copy a setup link or a plain-language lighting description. Links and JSON exclude imported geometry and textures.
- Preview aspect ratios and choose output dimensions for standard and path-traced PNGs. Larger sizes resample the image. For more detail, enlarge the portrait before exporting.

### Presets, languages and fixes

- The toolbar stays steady when you switch Monochrome on or off. Compare and Import model remain available throughout the fade.
- Saved thumbnails now follow **Blank scene** and use a tighter crop. Rename, update, copy or delete a preset. Switching looks keeps your framing. Use **Restore saved framing** when you want the saved camera and stage back.
- **Reset scene** keeps an imported model’s placement, rotation, scale and material. You can remember these settings for a preset and reapply them when you reopen the same model file.
- **Recover** brings back unsaved lighting and framing after a reload in the same tab. Saving a preset keeps the full lighting setup even while you isolate a light or preview Monochrome.
- Choose from **80 language options** with native and English names, country search and right-to-left controls where applicable. Some translations are machine-assisted.

**Your existing browser presets still work.** No account or migration is required. Saves stay on the same site in the same browser profile. Before clearing site data or moving to another device, export each setup you want to keep as JSON and keep the original model files.
