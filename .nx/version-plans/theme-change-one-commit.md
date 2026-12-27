---
__default__: patch
---

While `watchConditions(app.engine)` runs, a change of colour scheme is drawn in one commit: colours from the stylesheet and those bound from `ColorScheme.current()` change together.

Before, `watchConditions` committed the stylesheets as soon as the device reported the change, and the bindings followed at the next change detection, so for a moment the screen was half in the old scheme. The stylesheets are now committed with a change-detection pass at the end of the same turn. A change of window size, text size or reduced motion is committed the same way, though `Screen.window()` still follows a `<safe-area-provider>` when its new frame arrives. `engine.updateConditions()` called directly commits at once, as before.
