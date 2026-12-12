# Source scope

Apply Semark to hand-authored `.ts`, `.tsx`, `.mts`, and `.cts` files. Include source
files, tests, build scripts, and TypeScript configuration files in this scope.

For Wicked Engine projects, include hand-authored files in these groups.

| Source | Paths |
| --- | --- |
| C and C++ | `.c`, `.cc`, `.cpp`, `.cxx`, `.h`, `.hh`, `.hpp`, `.hxx`, `.inl`, `.inc` |
| Objective-C and Objective-C++ | `.m`, `.mm` |
| HLSL shaders and includes | `.hlsl`, `.hlsli` |
| Lua and Python | `.lua`, `.py` |
| CMake | `CMakeLists.txt`, `.cmake`, `.cmake.in` |
| Windows resources | `.rc` |

Keep assets, compiled shaders, project metadata and configuration data outside this profile.

Exclude these files by default:

- declaration-only `.d.ts` files
- generated files with an approved generated-file marker
- vendored source that the repository does not maintain
- fixtures whose comments are test data

Permit more exclusions when the Semark configuration defines them. Require a stable path
rule and a concise reason for each exclusion.
