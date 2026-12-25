# Credits and licences

[Back to Lumen](../README.md) · [Asset preparation](rendering.md#assets-and-reproducibility)

The [MIT licence](../LICENSE) covers Lumen’s original code. The materials below keep their own terms.

## The sculpture

The National Gallery of Denmark (SMK) digitised a plaster cast of the head of Michelangelo’s *David* from its Royal Cast Collection. The museum identifies the cast as [KAS2232](https://open.smk.dk/en/artwork/image/KAS2232).

- **Detailed portrait.** The [museum STL on Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Michelangelo_Buonarroti,_Hoved_fra_statuen_af_David,_,_KAS2232,_Statens_Museum_for_Kunst,_3D_model.stl) is marked [CC0](https://creativecommons.org/publicdomain/zero/1.0/). Lumen aligns the scan, reduces a scanning seam, refines long edges and precomputes data for shadows and reflected light.
- **Studio and fallback portrait.** These use a processed version of the [public-domain ModelsXi model](https://modelsxi.com/head-of-david) of the same cast. The studio version has fewer triangles to keep the view responsive.

## Lighting and colour

The [plaster shader](../src/scene/light.glsl) adapts the [EON rough diffuse model](https://jcgt.org/published/0014/01/06/) by Jamie Portsmouth, Peter Kutz and Stephen Hill.

[The colour preparation script](../scripts/colour.py) samples the AgX Medium High Contrast view in [Blender’s OpenColorIO configuration](https://github.com/blender/blender/blob/main/release/datafiles/colormanagement/config.ocio) to produce `public/agx.bin`. [Troy Sobotka](https://github.com/sobotka/AgX) developed AgX. [Zijun Eary Zhou, Mark Faderbauer and Sakari Kapanen](https://github.com/EaryChow/AgX) developed the version used by Blender.

## Software and type

React powers the interface. Three.js draws the scene. The renderer uses three-mesh-bvh for ray tracing and meshoptimizer for compressed models. Inter is the interface typeface and Lucide provides the icons.

The [third-party notices](../public/third-party-notices.txt) ship with the static build. See the [package manifest](../package.json) for development tools and the [lockfile](../package-lock.json) for exact versions.
