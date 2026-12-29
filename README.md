# Lumen · Studio Lighting

**[Open the studio ↗](https://lumen-studio-lighting.williamzxng.chatgpt.site/)**  ·  [Patch notes](CHANGELOG.md)  ·  [First lesson](#your-first-portrait)  ·  [Gallery](docs/gallery.md)  ·  [Run locally](#run-locally)

Lumen is a free, interactive studio for learning portrait lighting. Move a light around Michelangelo’s *David* and watch the shadow of his nose travel across his cheek. See the portrait and the lights that made it side by side, then try the same setup on your own 3D model.

Everything runs in your browser. You can try all 40 lighting setups, import models and save presets without an account.

[![Lumen showing a portrait of David on the left and the three lights, camera and controls that produced it on the right](docs/images/studio.jpg)](https://lumen-studio-lighting.williamzxng.chatgpt.site/)

## What’s new in 0.2.1

Import static **glTF** and **FBX** models with embedded or separate textures. The import menu shows which files to select for each format. **Import model** and **Compare lighting** are available as soon as the toolbar appears after a refresh.

## Quick start

| What you want to do | Where to start |
| --- | --- |
| Light your own model | Click the **cube** beside **Export**. Open a GLB, glTF, FBX, OBJ or STL, then compare its original materials with **Clay**. Lumen fits the model and prepares shadows in the background. |
| Take the lights into Blender | Choose **Export → Blender lights (.usda)**. Each enabled light stays editable. [Try the Three-point example](#try-three-point-in-blender). |
| Set up a shot | Click the **tripod** or open **Scene → Camera**. Adjust height, distance, tilt, roll, focal length, zoom and exposure. |
| Make room for a larger subject | Increase **Scene spacing** to move the lights and camera outwards. Resize or hide the **Podium**, then pick a **Focus point** on the model. |
| Build a lighting lesson | Select a light and choose **Edit light** to name, duplicate, lock, reset or remove it. **Learn** recognises roles such as Key, Fill and Rim in custom setups. |
| Keep or share your work | Save a thumbnail in this browser, export a setup or camera as JSON, copy a setup link or copy a written lighting description. PNG export now includes crop and resolution controls. |
| Change language | Click the **globe** beside **Scene**. Search 80 language options by name, country or code. Each entry shows its native and English names. |

[Full patch notes](CHANGELOG.md) · [Controls and shortcuts](docs/controls.md) · [Run this version locally](#run-locally)

## Your first portrait

Open **Three-point** and select **Learn** above the portrait. The lesson starts with one light. Choose **Next** to add the others, keeping an eye on the darker side of the face.

<table>
  <tr>
    <th width="33%" align="left">1. Key</th>
    <th width="33%" align="left">2. Add fill</th>
    <th width="33%" align="left">3. Add rim</th>
  </tr>
  <tr>
    <td><img src="docs/images/key.jpg" alt="One light leaves the far eye in deep shadow"></td>
    <td><img src="docs/images/fill.jpg" alt="A second light reveals detail around the far eye"></td>
    <td><img src="docs/images/rim.jpg" alt="A third light draws a fine bright edge around the curls"></td>
  </tr>
  <tr valign="top">
    <td>The main light gives the face its shape. Move the <strong>Angle</strong> slider towards 0° and watch the nose shadow shrink.</td>
    <td>This light softens the shadows. Raise <strong>Power</strong> until you can see the darker eye clearly.</td>
    <td>A light from behind picks out the curls. Toggle <strong>Without Rim</strong> to see the outline disappear.</td>
  </tr>
</table>

Choose **Keep edits** to take your changes back to the studio. If you’ve only been looking, choose **Finish**.

## Same face, different mood

Select the name above the portrait to browse 40 lighting setups. Switch between the built-in looks with **↑** and **↓**. The camera stays put so you can see exactly what changed.

<table>
  <tr>
    <th width="33%" align="left">Split light</th>
    <th width="33%" align="left">Red &amp; aqua</th>
    <th width="33%" align="left">Ember</th>
  </tr>
  <tr>
    <td><img src="docs/images/split.jpg" alt="Side lighting divides the face into light and shadow"></td>
    <td><img src="docs/images/aqua.jpg" alt="Warm red light on the cheek meets a cool blue edge"></td>
    <td><img src="docs/images/ember.jpg" alt="A dark portrait against a circle of orange light"></td>
  </tr>
  <tr valign="top">
    <td>Move the light towards the camera until the far eye comes into view.</td>
    <td>Switch on <strong>Monochrome</strong> to see which side is brighter.</td>
    <td>Look at how much of the outline comes from lighting the background.</td>
  </tr>
</table>

Want to build your own? Choose **Blank scene** after the built-in setups, then **Add first light**. Drag the stand to move it. Select its name to change the brightness, size or colour.

## Light your own model

1. Click the **cube → Choose model** and select a static GLB, glTF, FBX, OBJ or STL. Embedded textures load automatically. Select any separate PNG or JPEG textures with the model, along with the BIN for glTF or MTL for OBJ if supplied. Lumen starts with **Original** when it finds supported materials or vertex colours and uses **Clay** otherwise.
2. In **Edit model**, press **W** to move, **E** to rotate or **R** to scale. For a full-length figure, turn off **Show podium** and click **Place on floor**. Choose **Set** to keep the placement or **Cancel** to go back.
3. Open **Scene → Focus point → Pick on model** and click a feature such as an eye. The camera and subject lights follow it. To aim one light independently, select it and use **Position → Pick on model**.
4. Click the tripod. Try a **35 mm** lens up close, then move back and switch to **85 mm**. Match the crop and compare how the proportions change. Aperture, shutter speed and ISO affect exposure only.

Models stay on your device. Lumen simplifies dense meshes on a working copy and lets you keep editing while HD lighting finishes. See [supported materials, file limits and placement controls](docs/controls.md#import-model).

## Try Three-point in Blender

The files below all come from the setup shown at the top of this page. Open a file on GitHub and choose **Download raw file**.

| Example | How to use it |
| --- | --- |
| [Blender lights · USDA](examples/three-point.usda) | In Blender, choose **File → Import → Universal Scene Description**. Turn off **Set Frame Range** to keep your timeline. Move the parent Empty to your subject’s face, then adjust Key, Fill and Rim individually. |
| [Lumen setup · JSON](examples/three-point.json) | Choose **… → Import JSON** in Lumen to load the lights, backdrop and framing. |
| [Camera only · JSON](examples/three-point-camera.json) | Use the same import menu to restore the camera while keeping your current lights and stage. |

To export your own rig, click the download arrow above the portrait and choose **Blender lights (.usda)**. The file contains the enabled lights. Models, cameras, flags and reflectors stay out of it. Blender approximates fixture shapes and power, so fine-tune the result for your materials. [Blender export guide](docs/controls.md#export-blender-lights)

## Save and share

- **Save locally.** Choose **… → Save preset**. Your thumbnail appears after **Blank scene**. Click it to apply the lighting while keeping the camera in place. To recall the original shot, open **Saved** and click the camera under the thumbnail.
- **Manage presets.** Rename or delete a card in **Saved**. Open **Save preset** again to update it or save a copy. After a reload, **Recover** can restore unsaved edits from the same tab.
- **Back up a setup.** Presets stay in this browser profile on this site. Clearing site data removes them. Use **Export → Export JSON** before switching browsers or devices. Reopen any custom model separately.
- **Share a setup.** Under **Export**, choose **Copy setup link** for an interactive setup or **Copy lighting description** for a written breakdown. Anyone with the link can read the settings. Model files and textures stay private.
- **Save a picture.** Choose **Export → Output size** to preview a crop and pick the dimensions. Use **Export PNG** for the current view or **Path-traced PNG** on supported devices for a longer render with bounced light.

On a phone, swipe through the pictures below the portrait and switch between **Studio** and **Lights**. If movement feels slow, open **…** and turn off **HD lighting** if available.

[Full controls and shortcuts](docs/controls.md) · [More lighting studies](docs/gallery.md)

## How it works

Lumen renders both views entirely in your browser. **React** and **TypeScript** keep the controls and the scene in sync. **Three.js** manages the cameras and models. **WebGL 2** lets Lumen run custom lighting programs, called **GLSL shaders**, on your device’s graphics processor (GPU).

- **Two models, one setup.** The HD portrait uses a museum scan of David’s head refined to 1.9 million triangles. The studio view uses a lighter version with 64,800 triangles to keep camera movement smooth.
- **Soft shadows in real time.** A 3D map called a *signed distance field* records how far each point in space is from the sculpture. The [shadow shader](src/scene/surfaceLighting.frag) uses it to skip empty space and take finer steps around the curls as it traces paths towards each lamp.
- **Fast edits.** A [C++ tool](scripts/bounce.cpp) precomputes how light bounces across the plaster. During editing, the [HD renderer](src/scene/Sculpture.ts) stores each lamp’s contribution separately on the GPU. Move one lamp and it reuses the results for the others.
- **Imported models.** A [background worker](src/scene/prepareModel.worker.ts) reads local files and uses meshoptimizer to simplify dense meshes. A [second worker](src/scene/importLighting.worker.ts) builds a distance field and estimates ambient occlusion and reflected light. The HD renderer reuses that data as you move the model.
- **Surface and colour.** A [material shader](src/scene/grain.glsl) adds fine plaster grain that stays fixed to the surface as David turns. A [lookup table](src/scene/display.glsl) built from Blender’s AgX colour transform helps preserve detail in bright highlights.

[Explore the rendering pipeline, path-traced exports and performance tests](docs/rendering.md)

## Run locally

You only need this section if you want to run or change the code. Install [Node.js](https://nodejs.org/) 24 or newer and use a browser with WebGL 2 and hardware acceleration enabled.

Download and unzip the [source code](https://github.com/williamzxng/lumen-studio-lighting/archive/refs/heads/main.zip), or clone the repository. Open a terminal in the project folder and run

```sh
npm ci
npm run dev
```

Open the local address printed in the terminal. The models and lighting data are included. Press **Ctrl+C** to stop the server.

Use `npm test` for the automated tests and `npm run build` to create a static site in `dist/`. Run `npm run preview` to try that build.

[Rendering, browser tests and asset preparation](docs/rendering.md) · [Report a problem or suggest a feature](https://github.com/williamzxng/lumen-studio-lighting/issues)

## Credits and licence

Created by [William Zeng](https://github.com/williamzxng). Lumen’s code is available under the [MIT licence](LICENSE).

The head of *David* comes from a public-domain scan of a plaster cast in the National Gallery of Denmark’s collection, via [SMK Open](https://open.smk.dk/en/artwork/image/KAS2232) and [ModelsXi](https://modelsxi.com/head-of-david). See [third-party credits and licences](docs/credits.md) for the models, colour processing, fonts and libraries.
