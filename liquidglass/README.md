# Liquid Glass

Adds **Liquid**, **Liquid Strong** and **Lens** to Settings → Theme → Edit → Each Panel (panels, the toolbar, menus, the selection bar and the radial menu).

- **Liquid**: the window behind bends along the edges, with a thin edge light.
- **Liquid Strong**: a stronger bend with color fringes, deep inner shadows and a light on the corners.
- **Lens**: a glass lens along the edges with a thin light rim, made by [@avenra/liquid-glass](https://github.com/DevSam7t3/liquid-glass). Square panels get rounded glass corners.

Blur, brightness and saturation of the panel still apply on top.

**Motion** (a switch under the effect, for All Panels, Menus and the Radial Menu): menus, the radial menu and the selection bar pop in with a springy squash and lean toward the cursor when it comes close. It uses the `Spring` of @avenra/liquid-glass and the stretch of liquid-glass-react. Panels and the toolbar don't move. It is off when Windows asks apps to reduce animations.

Each panel with an effect adds GPU work whenever the screen changes. Liquid Strong costs about three times as much as Liquid, so use it on a few panels. Lens redraws its map shortly after a panel stops changing size.

The edge light, color fringes, shadows and the stretch toward the cursor follow [liquid-glass-react](https://github.com/rdev/liquid-glass-react) by Max Rovensky (MIT).

## Notices

Lens and Motion bundle @avenra/liquid-glass 1.2.0:

MIT License

Copyright (c) 2026 DevSam7t3

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

The edge light and shadow values of Liquid are adapted from liquid-glass-react:

Copyright 2025 MAX ROVENSKY

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
