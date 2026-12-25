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

Both views share the same lighting setup. The studio uses a simplified model of David so you can move around quickly. The portrait uses a detailed 3D scan of a plaster cast.

**Why do bigger lights make softer shadows?** In **Soft daylight**, select **Key** and reduce **Size**. Watch the shadow beside the nose sharpen. Lumen checks how much of the lamp each point on the face can see. With a wide lamp, the nose can block part of the light while the rest still reaches the cheek, softening the shadow’s edge.

**Where does the light in the shadows come from?** Lumen also estimates how much light bounces off the floor and backdrop. Try changing **Scene → Backdrop** from dark grey to white and look under the jaw.

**How does it update so quickly?** Lumen calculates each lamp’s effect separately. Move one light and it reuses the results for the others. Change just the colour or brightness and it can usually reuse the shadows too.

Lumen runs in your browser using React, TypeScript, Three.js and WebGL 2. For a real shoot, treat the power settings as relative brightness. [Explore the rendering details](docs/rendering.md).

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
