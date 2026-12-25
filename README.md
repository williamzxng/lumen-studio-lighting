# Lumen · Studio Lighting

**[Open the studio ↗](https://lumen-studio-lighting.williamzxng.chatgpt.site/)**  ·  [First lesson](#your-first-portrait)  ·  [Gallery](docs/gallery.md)  ·  [Run locally](#run-locally)

Lumen is a free, interactive way to learn portrait lighting. Move a light around Michelangelo’s *David* and watch the shadow of his nose travel across his cheek. You can see the portrait and the lights that made it side by side.

It runs in your browser. You don’t need an account, a camera or any 3D experience.

[![Lumen showing a portrait of David on the left and the three lights, camera and controls that produced it on the right](docs/images/studio.jpg)](https://lumen-studio-lighting.williamzxng.chatgpt.site/)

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

Select the name above the portrait to browse 40 lighting setups. Switch between them with **↑** and **↓**. The camera stays put so you can see exactly what changed.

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

Want to build your own? Choose **Blank scene** at the end of the list, then **Add first light**. Drag the stand to move it. Select its name to change the brightness, size or colour.

## Working in the studio

- **Change the angle.** Drag the portrait to turn David. Drag the studio floor to look around the set. Drag the tripod to move the camera.
- **Compare an edit.** Select the split icon beside **Learn** and drag the divider across the portrait to see before and after.
- **Save a setup.** Choose **… → Save preset**. Saved setups stay in this browser on this device.
- **Download an image.** Use the download arrow above the portrait to save a PNG. On supported devices, **… → Path-traced PNG** takes longer and calculates how light bounces between surfaces.
- **Start over.** Press **R** or choose **Reset scene** to restore the current setup.

On a phone, swipe through the pictures below the portrait and switch between **Studio** and **Lights**. If movement feels slow, open **…** and turn off **HD lighting** if available.

[Full controls and shortcuts](docs/controls.md) · [More lighting studies](docs/gallery.md)

## How it works

Lumen renders both views entirely in your browser. **React** and **TypeScript** keep the controls and the scene in sync. **Three.js** manages the cameras and models. **WebGL 2** lets Lumen run custom lighting programs, called **GLSL shaders**, on your device’s graphics processor (GPU).

- **Two models, one setup.** The HD portrait uses a museum scan of David’s head refined to 1.9 million triangles. The studio view uses a lighter version with 64,800 triangles to keep camera movement smooth.
- **Soft shadows in real time.** A 3D map called a *signed distance field* records how far each point in space is from the sculpture. The [shadow shader](src/scene/surfaceLighting.frag) uses it to skip empty space and take finer steps around the curls as it traces paths towards each lamp.
- **Fast edits.** A [C++ tool](scripts/bounce.cpp) precomputes how light bounces across the plaster. During editing, the [HD renderer](src/scene/Sculpture.ts) stores each lamp’s contribution separately on the GPU. Move one lamp and it reuses the results for the others.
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
