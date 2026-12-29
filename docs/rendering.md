# How Lumen renders a portrait

[Back to Lumen](../README.md) · [Checks](#checks) · [Assets and reproducibility](#assets-and-reproducibility)

[Portrait](../src/scene/Portrait.ts) draws the latest edit once per animation frame. The same scan, shadow samples and resolution stay in use when you let go. There is no second render that changes the lighting after a drag.

- [Surface lighting](../src/scene/Sculpture.ts) assigns a fixed sample to each vertex on David. Each lamp has a separate tile for diffuse and specular light. A light move updates its tile. Power and gel changes usually reuse the tiles. A conservative [visibility check](../src/scene/cameraMask.frag) skips parts of the cast hidden from the lens.
- [Soft shadows](../src/scene/surfaceLighting.frag) use overlapping cones traced through a volume of signed distances to the cast. The spacing is 1.6 mm at studio scale. Four samples cover a broad emitter and seven cover the Fresnel disk. The sampling pattern follows the fixture. Zooming does not move that pattern across the plaster.
- [Reflected light](../scripts/bounce.cpp) comes from a one-time ray trace of the scan. Each vertex stores ambient visibility and nine spherical harmonic coefficients describing how much light returns from nearby surfaces. The browser evaluates them for the current light direction, spread, power and colour.
- [Light from the room](../src/scene/sweepReturn.ts) comes from sampling the floor and curved paper around the bust. Six directional RGB values describe the resulting light. The portrait, studio view and camera monitor use the same estimate. A white sweep lifts the shadows under the jaw. A coloured one tints the reflected light.
- [Cast plaster](../src/scene/light.glsl) uses a rough diffuse response adapted from [EON](https://jcgt.org/published/0014/01/06/), with a separate specular lobe. The fine [surface gradient](../src/scene/grain.glsl) follows the cast through every turn. Grain finer than a screen pixel fades with distance and viewing angle. The fine grain is procedural. The scan supplies the larger forms and surface relief.
- [The cyclorama](../src/scene/plate.frag) uses a smaller buffer for its smooth gradients. The cast and plinth keep full geometry with up to 4× multisampling. [Image development](../src/scene/develop.frag) applies the AgX display transform, local contrast and a subtle vignette. [Monochrome](../src/scene/display.glsl) converts the resulting sRGB values to [linear relative luminance](https://www.w3.org/WAI/WCAG22/Understanding/relative-luminance.html) and encodes that value as grey. It preserves the colour image’s tone curve.
- [The studio](../src/scene/Studio.ts) uses a 64,800-triangle stand-in on the same pivot. The [miniature](../src/scene/miniature.glsl) shares the portrait’s emitters, flags, reflectors and AgX display transform. It approximates self-shadowing with baked ambient visibility and keeps a work light on the equipment and floor. The [equipment](../src/scene/equipment.ts) shares batched geometry. The camera monitor renders a wider live view of the same setup directly on the GPU. [The stage](../src/scene/stage.ts) fades out at the sides.
- [David’s pedestal](../src/scene/pedestal.ts) has 16 flutes cut into a tapered shaft. The grain of the grey marble stays attached to the stone as you orbit. The studio, portrait and export use the full mesh. Only the small [camera](../src/scene/cinema.ts) monitor uses a simplified version.
- [Studio lights](../src/scene/modifiers.ts) use the same colour and power settings for their diffusers and rear displays. The [front surfaces](../src/scene/optics.ts) show the sewn edges of the diffusion cloth, reflective lining, stepped Fresnel glass, individual LED lenses and frosted glass. Fine patterns fade when they get too small to resolve. On steep downward tilts, a [telescoping arm](../src/scene/offsetArm.ts) keeps the modifier clear of its stand without moving the light source.
- **Path-traced PNG** builds a ray acceleration structure for the full editing mesh in a [worker](../src/scene/tracer.worker.ts) on first use. [The export shader](../src/scene/portrait.frag) takes 48 direct and 24 indirect samples per pixel with up to two diffuse bounces. [The filter](../src/scene/print.glsl) uses depth and surface normals to protect fine edges.

The [output](../src/scene/resolution.ts) targets at least three pixels per CSS pixel along each axis, subject to 5.76 megapixels and a 4096-pixel side limit. Interactive shading is capped at 2.52 megapixels in HD and 0.98 megapixels in Preview. The HD mesh and compressed distance field total about 23 MB. Switching to Preview reduces shading work while keeping the same mesh on supported devices.

The full renderer requires WebGL 2 with floating-point colour targets, a 3D texture size of at least 456 and a 2D texture size of at least 3072. If the volume is unavailable, [Relight](../src/scene/Relight.ts) can trace rays directly against triangles. A lower-spec path uses shadow maps. Power is relative. The indirect light, large modifiers and studio spill are approximations. Fine shadow contours can differ between the live view and a path trace.

## Checks

```sh
npm test
npm run build
npm run preview
```

The build creates a static site in `dist/`. For the pages below, start the development server with `npm run dev -- --host 127.0.0.1 --port 5173` and use the address it prints. The links assume port 5173. Each page runs its own test in the browser. Run timing checks separately with the tab active.

| Check | What it measures |
| --- | --- |
| [Small movements](http://127.0.0.1:5173/tests/reversal.html) | At 190% zoom, move a lamp in 1/16° steps, reverse it and revisit the same angles. Compare complete frames on hold and return. Count unexpected brightness reversals above 3 display levels out of 255. |
| [Wide sweep](http://127.0.0.1:5173/tests/sweep.html) and [background](http://127.0.0.1:5173/tests/paper.html) | Follow brow, eye and cheek scanlines through 180 light positions. Check the paper alone for sharp jumps when moving or resizing sources. |
| [Rotation and zoom](http://127.0.0.1:5173/tests/continuity.html) | Reproject measured surface points for 25 frames and compare each interior frame with its two neighbours. Report depth discontinuities within the sampling area separately, retaining all outliers. |
| [Visibility](http://127.0.0.1:5173/tests/visibility.html) and [graphics resets](http://127.0.0.1:5173/tests/recovery.html) | Compare 50 images with and without the occlusion check. Simulate context loss and verify both views after recovery and a follow-up edit. |
| [Motion](http://127.0.0.1:5173/tests/motion.html), [latency](http://127.0.0.1:5173/tests/latency.html) and [100 edits](http://127.0.0.1:5173/tests/render.html) | Count updates, time animation callbacks and check idle frames. Latency uses completed batches of portrait draws and excludes the diagram and physical display. |
| [Extended session](http://127.0.0.1:5173/tests/session.html) | Update both renderers 1,444 times over four passes through the presets, including Monochrome. Count geometry, textures and programs. Compare a 224 × 224 centre crop on each return. |
| [Studio orbit](http://127.0.0.1:5173/tests/orbit.html) | Follow the labels over a full orbit, measure pivot drift and check the tripod position across 50 rotations. Check that Top returns to the same 3D view and that dragging captures and releases the pointer. |
| [Camera monitor](http://127.0.0.1:5173/tests/monitor.html) | Check 36 consecutive changes to the head, camera and key light, an identical frame on reset, lens alignment, foreground cutaways, and a drag between the legs of the key stand. |
| [Equipment close-ups](http://127.0.0.1:5173/tests/workshop.html) and [pedestal crop](http://127.0.0.1:5173/tests/fidelity.html?detail=pedestal) | Inspect each model under the studio lights. Use [fronts](http://127.0.0.1:5173/tests/workshop.html?sheet=fronts) or [optics](http://127.0.0.1:5173/tests/workshop.html?sheet=optics) to check diffusers, lenses and flags. Append `&gel` or `&off` for blue or unpowered fixtures. Select **meter** to compare power levels, **arms** for steep tilts or **stone** for the pedestal. Compare the live pedestal with its path-traced export. |
| [Equipment motion](http://127.0.0.1:5173/tests/finish-motion.html) | Orbit the camera, stone, octabox display and all nine fixture faces in both directions over 1,164 frames. Check for changes on hold and compare every returning frame with its first pass. |
| [Grazing rays](http://127.0.0.1:5173/tests/horizon.html) | Check 1,542 clear and blocked paths near the plinth. A nearly level ray across the face must stay clear of the stone. |
| [Neck shadows](http://127.0.0.1:5173/tests/neck.html) | Turn David to −43° and sweep the key from −64° to −48° and back. Measure vertical banding in the shadow under the shoulder and check that the pixels match on return. |
| [Room reflections](http://127.0.0.1:5173/tests/room.html) | Compare live and path-traced portraits across 14 lighting setups. Measure absolute RGB error in the same face crop for each pair. |
| [Underlight contact](http://127.0.0.1:5173/tests/fidelity.html?detail=pedestal&id=below) | Check that the exported portrait has no bright seam where David touches the top of the pedestal. |
| [Gallery](http://127.0.0.1:5173/tests/gallery.html) and [gestures](http://127.0.0.1:5173/tests/gestures.html) | Check 84 renders, including camera and mesh transforms, pixel luminance in all 40 monochrome views and an exact full-frame return. Test lesson fades, wrapped camera drags, undo, cancellation and isolation, then check the camera reset and keep an edited crop and a stable preset bar through all 40 looks. |
| [Export](http://127.0.0.1:5173/tests/export.html) and [native crops](http://127.0.0.1:5173/tests/fidelity.html) | Check quick PNG, thumbnail, cancellation and completed trace. Compare the live and traced images at 1:1. |
| [Monochrome exports](http://127.0.0.1:5173/tests/values.html) | Compare an edited Red & aqua portrait with its expected greyscale values in both PNG modes, a saved preview, a queued light edit and Preview mode. Verify that restoring colour preserves the original pixels and the HD trace. |
| [Blender Cycles](http://127.0.0.1:5173/tests/match.html) | Compare three 96-sample references made with the earlier 600k mesh. The lens and rig match. Geometry, shaders and denoising differ. |

### Earlier local measurements

With both views active and a 679 × 955 CSS-pixel portrait (2024 × 2846 output), the browser drew all 60 input frames in each run. The 256 × 256 crop matched exactly on pause and repeat. Browser, GPU, display size and refresh rate affect these measurements.

| Motion | Frames per second | Longest callback interval |
| --- | ---: | ---: |
| Move the key | 59.4 | 17.6 ms |
| Turn the head | 58.8 | 17.7 ms |
| Zoom | 59.5 | 17.7 ms |
| Turn with six fixtures | 42.2 | 34.4 ms |
| Turn with six Fresnels | 41.2 | 33.4 ms |

In the 33-frame neck test, closer sampling along grazing light paths reduced the worst frame’s stripe signal from 3.641 to 0.687 RMS. The strongest individual deviation dropped from 18.86 to 4.64. Both measures use 8-bit red channel values within a fixed crop. The first and last crops matched pixel for pixel.

Across 2,835,720 samples from the 40 presets, Monochrome matched the expected grey value to within one 8-bit step. All five checks of the edited portrait matched within the same tolerance across 380,160 pixels each. Returning to colour restored the original pixels exactly.

The preset rail uses compressed JPEGs. In the original 40-preset gallery, all 4,080,000 pixels in the monochrome thumbnails had matching red, green and blue channels. Their mean absolute difference from the luminance of the decoded colour thumbnails was 0.59/255.

The 14-preset room test measured a mean absolute RGB difference of 3.09/255 across the face and curls against the 48-sample reference.

The small-movement test found no brightness reversals above 3/255 for Three-point, Hard light or Red & aqua. A separate test followed points across the surface during light movement, rotation and zoom. Of 955,466 measurements, 131 midpoint differences exceeded 3/255. Of these, 122 fell at depth discontinuities. The other nine occurred during turns.

In an earlier test with both views running, 1,444 edits produced 1,444 portrait draws. After each pass the centre crop matched exactly. The renderers reported 47 geometries, 17 textures and 30 programs after each of four passes.

Two intermediate GPU comparisons recorded small differences on return. One 48-image shader comparison found three changed bytes with a maximum difference of 1/255. An early small-movement run found 16 changed bytes for Three-point. Repeats and the final motion tests matched. The cause of those intermittent differences remains unresolved.

## Assets and reproducibility

All runtime files are included. These steps are optional and overwrite the corresponding generated assets.

The HD portrait uses the public-domain [SMK plaster cast after Michelangelo’s David, KAS2232](https://open.smk.dk/en/artwork/image/KAS2232). Download the [full STL on Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Michelangelo_Buonarroti,_Hoved_fra_statuen_af_David,_,_KAS2232,_Statens_Museum_for_Kunst,_3D_model.stl). The source has 1,083,370 triangles. Preparation welds matching vertices, aligns the base, softens a shallow line across the cheeks using a local surface fit and refines long edges for a 1,922,602-triangle rendering mesh. The extra triangles interpolate existing measurements. The diffuse bake traces 512 paths per vertex using the fixed cast.

The packed model is ready for display. Its normals and surface detail come from the museum mesh without added sharpening on the hair.

Use Python with NumPy and SciPy, Node.js and a C++17 compiler. This example uses Apple Clang on Apple silicon. Omit `-mcpu=native` where unsupported.

```sh
SCAN="/path/to/KAS2232.stl"
BAKED="$(mktemp -d)"
python3 scripts/prepare-museum.py "$SCAN" "$BAKED" 2.04
clang++ -O3 -std=c++17 -ffast-math -mcpu=native scripts/bounce.cpp -o "$BAKED/bounce"
"$BAKED/bounce" "$BAKED/museum.bin" "$BAKED/indirect.bin" 512
node --experimental-strip-types scripts/pack-museum.mjs "$BAKED"
clang++ -O3 -std=c++17 -ffast-math scripts/distance-field.cpp -o "$BAKED/field"
"$BAKED/field" "$BAKED/museum.bin" "$BAKED/field.raw"
gzip -9n -c "$BAKED/field.raw" > "$BAKED/david.sdf"
cp "$BAKED/david-hd.glb" public/models/
cp "$BAKED/david.sdf" public/models/
```

The distance field is gzip-compressed application data. Serve the file as stored. The client expands it with `DecompressionStream`. Keep the HD model and distance field together whenever you change the geometry.

The studio stand-in and the 600,000-triangle fallback derive from the public-domain [ModelsXi Head of David GLB](https://modelsxi.com/head-of-david). To rebuild those and the optional Cycles references, use Blender with the original 300,000-triangle GLB. The last command regenerates the AgX lookup table with OpenColorIO. Set `BLENDER_OCIO` if the colour configuration is outside the default macOS location.

```sh
export BLENDER="/Applications/Blender.app/Contents/MacOS/Blender"
SOURCE="/path/to/original/david.glb"
BAKED="$(mktemp -d)"
"$BLENDER" -b --factory-startup --python-exit-code 1 -P scripts/prepare-scan.py -- "$SOURCE" "$BAKED"
node scripts/compress.mjs "$BAKED"
sh scripts/thumbnails.sh "$BAKED/david.glb" tests/cycles reference
uv run --python 3.12 --with opencolorio --with numpy scripts/colour.py
```

For gallery previews, open the [local preview generator](http://127.0.0.1:5173/scripts/previews.html) and select **Render gallery**, then **Save ZIP**. Copy the archive’s `looks` and `neutral` directories into `public/` and the three example PNGs into `examples/`. The generator uses the same HD shaders as the editor and frames all 80 thumbnails at 104%.

### Camera and custom geometry

[Camera and material checks](http://127.0.0.1:5173/tests/camera-model.html) generate a multi-mesh GLB with a two-colour embedded PNG and a separate metallic handle locally, compare the two PNG paths with advanced camera settings, check exposure equivalence and monitor alignment, then switch back and forth five times. The test checks the original pixels and GPU resource counts on each return.

The [model worker](../src/scene/prepareModel.worker.ts) reads selected files locally. The [glTF importer](../src/scene/importGltf.ts) validates each buffer before combining inline data, binary files and images. The [FBX importer](../src/scene/importFbx.ts) uses Three.js to read static meshes, collects embedded images and converts FBX texture coordinates to the same orientation as glTF. Both resolve external references only against filenames selected in the picker. The [OBJ and STL reader](../src/scene/importMesh.ts) checks face references and counts before expanding triangles into packed arrays. It translates named MTL groups into the same material channels used by the GLB reader and converts STL from Z-up. All five formats share fitting and resource cleanup.

The [import limits](../src/scene/clay.ts) allow 265 MiB after preprocessing. The worker checks the model and supporting data files against 265 MiB and the separate source images against another 265 MiB. It can downsize large external maps one at a time before expanding the mesh.

The [GLB reader](../src/scene/clay.ts) fits positions, normals and triangles from the embedded buffer. Material groups, two UV sets and vertex colours are optional. The [material reader](../src/scene/materials.ts) validates embedded JPEG and PNG dimensions before decoding. It accepts up to 64 texture bindings, 8192 pixels per side and 128 megapixels of source images. It scales textures to at most 2048 pixels per side and a combined 12 megapixels to bound memory across both WebGL contexts. Invalid or unsupported material data falls back to the fitted clay mesh. Replacing a model releases the decoded images, GPU textures and per-material shader variants.

The model worker accepts up to 3,000,000 vertices and 1,000,000 triangles across all five formats. Above 300,000 vertices, 150,000 GLB or glTF triangles or 100,000 FBX, OBJ or STL triangles, it loads [meshoptimizer](../src/scene/reduceMesh.ts) on demand. The reducer welds compatible corners, pins the bounds and protects material boundaries. It weights normals, UVs and vertex colours during edge collapses, then rebuilds material groups and compacts the remaining vertices. If the result still exceeds the rendering limits or loses a material, the import stops before replacing the current subject. Saved setups identify the original file even when the render mesh is smaller.

The [lighting worker](../src/scene/prepareLighting.ts) starts after fitting and any simplification. You can edit the first preview immediately. The [lighting bake](../src/scene/importLighting.ts) projects ray origins onto grids and tests the mesh triangles in each occupied cell. Cosine-weighted open directions give ambient visibility. Two diffuse gathers use the nearest hits and a neutral reflectance of 0.65. The worker projects the result onto the same nine coefficients used by David, smooths the one-ring neighbourhood five times and packs the result into the same three attributes. The ray count adapts to the mesh, up to 512 directions within a 4.4 million sample budget.

The [distance field](../src/scene/importField.ts) fits the uploaded mesh with padding. It uses exact triangle distances near the surface, three-axis parity voting, eight distance sweeps and David’s logarithmic encoding. It uses up to 256 voxels per dimension. Open surfaces can have ambiguous interiors. The [display mesh](../src/scene/importSurface.ts) splits long edges within a budget of 175,000 vertices and 325,000 triangles. Larger source meshes retain their original vertices. Two signed curvature bands describe local relief. The added samples stay on the original triangles and preserve UV seams, hard normals and material groups.

In HD the model switches automatically to David’s [surface renderer](../src/scene/Sculpture.ts). It traces cones through the new volume and caches per-light visibility and bounce in object space. Clay uses David’s plaster response, grain and relief, including the finishing pass on the path-traced PNG. Original keeps authored maps and evaluates the metallic highlights per pixel. The path tracer still integrates its own direct light and two diffuse reflections using the fitted mesh after any simplification.

The floor, curved transition and walls form one continuous surface. The [HD preview](../src/scene/Relight.ts) lines up the stage raster with each light’s shadow grid after the model bake. At shallow angles, adjacent points on the floor can be metres apart in depth. The [filter](../src/scene/denoise.frag) uses surface identity and the angle of the light to keep the paper continuous while separating it from the podium and model. It adjusts the blur at contact points using the emitter size, distance to the blocker and projected size of a shadow texel. The [final pass](../src/scene/resolve.frag) still evaluates direct lighting at full preview resolution. In the fast preview, only the subject and podium cast shadows on the paper.

When the podium is hidden, the baked model and floor render separately. The shadow grid can trade columns for up to a third more rows to resolve thin footprints within the same per-light ray budget. At shallow viewing angles the filter narrows across the footprint and follows camera roll. With only the continuous paper in the grid, four bilinear texture reads reconstruct the nine neighbouring samples. The preview uses the same room spill as the path tracer on the paper.

For imported models, the HD preview traces shadows on a grid across the podium top. This keeps the sampling density consistent at shallow camera angles. Each light has its own tile, with two visibility rays per grid point and a smaller grid when there are more lights. The [shadow filter](../src/scene/filterSeat.frag) keeps contact edges sharp and smooths shadows from more distant surfaces. The result blends into the regular preview shadows at the rounded rim. Hiding the podium skips this pass. Moving a lamp updates its shadow without rebaking the model.

Closing a model stops its worker. The most recent successful result can be reused in memory when the same file is selected again. If the field exceeds its work budget, the GPU cannot fit the atlas, or the worker fails or times out after 30 seconds, the live triangle preview stays available. Coarse geometry, glossy reflections and narrow openings can still differ from the 48-sample export. David keeps his separate offline bake and distance field.

The [material shader](../src/scene/material.glsl) reads base colour and emission in sRGB and other channels as linear data. Tangent-space normals use a frame derived from the UVs. The [lighting response](../src/scene/pbr.glsl) uses metallic-roughness GGX highlights from studio emitters and approximate room reflections. The initial triangle preview caches the surface attributes. The finished HD preview uses the same material maps with the sculpture’s visibility grid. The path-traced PNG integrates individual emitter samples with visibility rays. Secondary hits use approximate diffuse reflectance. The studio and monitor share the direct lighting response. The renderer treats imported surfaces as opaque.

The [portrait](../src/scene/Portrait.ts) retains the original renderer while a custom model is active. Custom subjects have their own triangle BVH for the stage and exports. The per-vertex shadow cache, refined mesh and GPU volume are released when the subject changes. The importer never fetches images or external buffers.

The portrait, studio and monitor use the same [subject transform](../src/scene/subject.ts). The [model controls](../src/scene/modelTransform.ts) express motion along the current local axes while storing the offset in set coordinates so the pivot stays put during rotations. The offset is constrained to the pedestal’s radius along the drag line. Uniform scale uses pointer travel along the projected handle. A seated model stores its height correction per unit scale, keeping it grounded during resizing. **Place on pedestal** checks the transformed vertices only when requested. This avoids a full mesh scan while dragging. For shadows, [ray intersection](../src/scene/intersect.glsl) transforms rays back into the original model space and converts hit distances to metres. Editing reuses the same BVH and refreshes the lighting for each new pose.

[Edit model](../src/ModelEditor.tsx) attaches Three.js TransformControls to a separate pivot. The portrait draws the handles after developing the preview, using the same camera and WebGL context. Hovering updates this overlay without recomputing the lighting. **Set** commits the transform to this tab’s undo history and removes the handles before capture. The USD exporter uses the selected focus point or transformed centre as the parent pivot and preserves the lamp directions.

### Stage and camera

All views use metres. Scene spacing retains the serialized key `stage.scale` so existing setups and links still load. The placed rig multiplies each horizontal light and camera distance once. The subject transform, podium, equipment sizes and stand heights stay fixed. Dragging a light uses world coordinates and converts the resulting distance back to a base value on the way into the editor. A spacing change adjusts the observer distance to fit the subject, camera and lights at the current angle. Other edits preserve manual zoom.

The lights keep aiming at their targets as their elevation angles change. Each direct emitter compensates for falloff using the ratio of squared distances to its target, with limits near coincident points. USD uses the same positions, physical dimensions and compensation. Wider setups extend the backing paper horizontally while retaining its 70 cm curve. Hidden podiums are skipped by both raster and ray passes.

The focus picker casts one ray against the portrait mesh on demand and stores a position relative to its fitted centre. Each view resolves that position with the model’s current pose, then applies the vertical offset. The camera and subject lights use that point before camera-local tilt and roll. The scene JSON stores the relative focus point. Camera-only JSON contains the physical pose and projection, while camera import applies editor controls and keeps the current scene target.

### Adding a language

Add its native name in [i18n.ts](../src/i18n.ts) and a matching JSON file in [locales](../src/locales/). Vite bundles each file separately and loads it when selected. Each table maps English UI strings to that language. Keep numbered placeholders intact. The tests check catalog coverage, presets, lessons and interpolation. Use canonical IDs and values in editor state, translating at display time.
