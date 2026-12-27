---
__default__: patch
---

A function named `file`, `registry` or `defs` at the top of a module no longer crashes the app as the module loads in development.

The hot update that `@ng-native/metro` adds to a module in development has variables of its own, and one with the same name as a function or a class of the file was used in its place. Functions with other names, such as `init`, `read`, `log`, `source` or `entry`, loaded, but calling one ran the wrong thing or threw. A file with a function named `Date`, `console` or `module` loads too. An edit to a file with a `module` of its own reloads the app rather than patching it.
