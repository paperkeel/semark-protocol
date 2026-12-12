# Validation

Make validation return a nonzero status for a violation. Check the applicable items from this list:

- root and package README coverage
- exact README names
- file-signature presence and placement
- method-signature presence and placement
- TSDoc syntax and tag order
- signature length limits
- prohibited tags and comments
- directive syntax
- configured source coverage
- changed-code signature updates

Do not make validation generate semantic descriptions. Require a human or agent to write
the descriptions.

Check unauthorized comments and invalid directives in every Semark installation. Apply
this check to the configured source scope.

If the repository uses Oxlint, load `@paperkeel/oxlint-plugin-semark` through
`jsPlugins`. Enable `semark/valid` as an error.

Use repository validation for requirements outside the Oxlint rule boundary. These
requirements include README coverage, semantic accuracy, naming, exclusions, migration
scope, and changed-code signature updates.

Run the configured Semark check before you complete a change. Correct violations that
your change causes.

## Wicked Engine validation

Run `semark-wicked` on the selected files and directories. The command checks
file and method signatures, parameter counts, tag order, lengths and comments.
It reports the path, line, column and category. Exit status 1 indicates a
violation. Status 2 indicates an input or configuration error.

Directory scans skip symbolic links, `.git`, `build`, `dist`, `node_modules`,
`vendor`, `third_party` and `__pycache__`. Pass an ignored directory directly
to include it. A leading generated-file marker excludes a file.

Run the language compiler or interpreter separately. Review parameter names,
return values, macro expansions and conditional definitions manually.
The checker uses syntax trees, a C++ approximation for shader declarations
and a token scanner for CMake. It does not expand the preprocessor.
