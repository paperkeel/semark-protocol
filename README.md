# Semark Protocol

Semark is an agent-first documentation protocol for TypeScript and Wicked Engine projects.
It puts concise signatures at file and callable boundaries. Descriptive names and local
README files guide discovery without a generated code graph, external knowledge store,
or agent-specific context system.

## Install

```bash
bunx skills add paperkeel/semark-protocol
```

Then give your agent this prompt:

```text
Use the installed semark-protocol skill to set up Semark Protocol in this repository.
Apply it to the selected source directories. Migrate all applicable files. Add the validation
check to CI. Run all required checks.
```

## Wicked Engine

Use `semark-wicked` for C, C++, Objective-C, Objective-C++, HLSL, Lua, Python,
CMake and Windows resource files. Keep the Oxlint rule for TypeScript.

Build the checker from this checkout with `pnpm install --frozen-lockfile` and
`pnpm run build`. Pass your own source paths to the command.

```bash
node dist/wicked-cli.js /path/to/game/src /path/to/game/shaders
```

See the [installation guide](.agents/skills/semark-protocol/references/install.md)
for project setup and the [source rules](.agents/skills/semark-protocol/rules/source-scope.md)
for file extensions and exclusions.

## How it works

Semark uses a fixed discovery path:

```text
Repository instructions
    -> Repository README
    -> Package README
    -> File signature
    -> Method signature
    -> Implementation and tests
```

Each level narrows the next search. Repository instructions define workflows and
checks. README files describe scope, ownership, and package relationships. File
signatures state responsibility and boundaries. Method signatures state callable
behavior, inputs, results, constraints, and effects.

The protocol permits only Semark signatures and recognized tool directives in source
comments. Its Oxlint plugin checks structure, placement, syntax, order, and length.
Agents and reviewers remain responsible for semantic accuracy and clear names.

### Example package

```text
packages/
└── sessions/
    ├── README.md
    ├── package.json
    ├── src/
    │   ├── create-session.ts
    │   └── index.ts
    └── tests/
        └── create-session.test.ts
```

The package README defines the `sessions` package boundary. Each source file then
documents only the responsibility and behavior that it owns.

```ts
/**
 * Creates session records for authenticated identities.
 *
 * @remarks
 * Responsibility: Owns session-record construction.
 *
 * Boundary: Accepts an identity ID and does not verify the identity.
 */

export interface Session {
  id: string;
  identityId: string;
}

/**
 * Creates a session record for one authenticated identity.
 *
 * @param identityId - The authenticated identity that owns the session.
 * @returns A new session record.
 */
export function createSession(identityId: string): Session {
  return { id: crypto.randomUUID(), identityId };
}
```

---

Copyright © 2026 Slate Rehm. Released under the [MIT License](LICENSE).
