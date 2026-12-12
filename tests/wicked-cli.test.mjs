import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../dist/wicked-cli.js", import.meta.url));

async function check(t, sources, ...paths) {
  const cwd = await mkdtemp(join(tmpdir(), "semark-wicked-"));
  t.after(() => rm(cwd, { recursive: true, force: true }));
  for (const [name, source] of Object.entries(sources)) {
    await mkdir(dirname(join(cwd, name)), { recursive: true });
    await writeFile(join(cwd, name), source);
  }
  const result = spawnSync(process.execPath, [cli, ...paths], { cwd, encoding: "utf8" });
  assert.ifError(result.error);
  return result;
}

function doc(marker, ...lines) {
  if (marker) return lines.map((line) => marker + " " + line).join("\n") + "\n";
  return "/**\n * " + lines.join("\n * ") + "\n */\n";
}

function header(marker = "") {
  return (
    doc(
      marker,
      "Updates a scene.",
      "",
      "@remarks",
      "Responsibility: Owns scene updates.",
      "",
      "Boundary: Accepts one scene.",
    ) + "\n"
  );
}

function method(marker = "") {
  return doc(marker, "Updates the selected scene.", "", "@param scene - The active scene.");
}

const native = header() + method();
const lua = header("---") + method("---");
const hash = header("##") + method("##");

test("accepts supported source paths and ignores strings, prototypes and build output", async (t) => {
  const result = await check(
    t,
    {
      "src/update.c": native + "void update(int scene) {}",
      "src/update.h": header() + "#pragma once\nvoid update(int scene);",
      "src/update.cpp": native + 'void update(int scene) { auto s = R"(// text)"; }',
      "src/update.hpp":
        header() + "class Scene { public:\n" + method() + "void update(int scene) {} };",
      "src/update.inl": native + "inline void update(int scene) {}",
      "src/update.inc": header() + "#define SWAP 1",
      "src/update.mm":
        header() +
        "@implementation Controller\n" +
        method() +
        "- (void)update:(int)scene { [self display]; }\n@end\n" +
        method() +
        "void tick(int scene) {}",
      "src/template.cc":
        header() +
        doc("", "Resets the scene.", "@typeParam T - The scene type.") +
        "template<typename T> void reset() {}",
      "src/start.lua": lua + "local function update(scene)\n print([=[-- text]=])\nend",
      "src/startup.lua": lua + "scene.update = function(scene) end",
      "src/pass.hlsl":
        header() +
        "Texture2D<float4> input : register(t0);\n" +
        method() +
        "[numthreads(8,8,1)]\nvoid main(uint3 scene : SV_DispatchThreadID) {}",
      "src/common.hlsli": native + "void update(inout Scene scene) {}",
      "src/tools.py":
        "#!/usr/bin/env python3\n" +
        hash +
        "@decorate\nasync def update(scene):\n    print('# text')",
      "CMakeLists.txt": hash + 'function(update scene)\nmessage("# literal")\nendfunction()',
      "src/config.cmake.in": hash + "MACRO(update scene)\nmessage([=[# literal]=])\nendmacro()",
      "src/editor.rc": header() + '1001 ICON "scene.ico"',
      "src/generated.h": "// @generated\nvoid f() {}",
      "src/vendor/plain.c": "void f() {}",
      "build/startup.lua": "-- scratch",
    },
    ".",
  );
  assert.equal(result.status, 0, result.stderr);
});

test("requires independent signatures for definitions, callbacks and nested functions", async (t) => {
  const files = {
    "update.cpp": "void update() { auto f = []() {}; }",
    "update.mm": "@implementation Scene\n- (void)update { [self tick]; }\n@end",
    "pass.hlsl": "[numthreads(1,1,1)]\nvoid main(uint id : SV_GroupIndex) {}",
    "common.hlsli": "float4 shade(float2 uv) : SV_TARGET { return 0; }",
    "update.c": "void update(void) {}",
    "update.lua": "function Scene:update() call(function() end) end",
    "update.py": "def update():\n    def tick(): pass",
    "update.cmake": "function(update)\nendfunction()",
  };
  const result = await check(t, files, ".");
  assert.equal(result.status, 1, result.stderr);
  for (const name of Object.keys(files)) {
    const lines = result.stderr.split("\n").filter((line) => line.includes(name + ":"));
    assert.ok(
      lines.some((line) => line.includes("FILE_SIGNATURE_MISSING")),
      name,
    );
    assert.equal(
      lines.filter((line) => line.includes("METHOD_SIGNATURE_MISSING")).length,
      ["update.cpp", "update.lua", "update.py"].includes(name) ? 2 : 1,
      result.stderr,
    );
  }
});

test("checks adjacency, placement, arity, tag order, lengths and unauthorized comments", async (t) => {
  const result = await check(
    t,
    {
      "late.rc": '1001 ICON "icon.ico"\n' + header(),
      "twice.hpp": header() + header(),
      "bad.lua": lua + "function update() end\n-- note",
      "order.py":
        header("##") +
        doc("##", "Updates a scene.", "@returns A scene.", "@param scene - The input.") +
        "def update(scene): return scene",
      "notes.cmake": header("##") + "message(hello) # note",
      "length.h": header().replace("Updates", "Updates " + "one ".repeat(26)),
      "gap.cpp": native + "int other;\nvoid update(int scene) {}",
      "extra.hlsl": header() + "float x; /* note */",
    },
    ".",
  );
  assert.equal(result.status, 1);
  for (const [name, finding] of Object.entries({
    "late.rc": "FILE_SIGNATURE_POSITION",
    "twice.hpp": "FILE_SIGNATURE_FORMAT",
    "bad.lua": "METHOD_SIGNATURE_FORMAT",
    "order.py": "TAG_ORDER_INVALID",
    "notes.cmake": "COMMENT_UNAUTHORIZED",
    "length.h": "LENGTH_LIMIT",
    "gap.cpp": "METHOD_SIGNATURE_MISSING",
    "extra.hlsl": "COMMENT_UNAUTHORIZED",
  })) {
    assert.ok(
      result.stderr
        .split("\n")
        .some(
          (line) => line.includes(name + ":") && /:\d+:\d+ /u.test(line) && line.includes(finding),
        ),
      result.stderr,
    );
  }
});

test("fails closed for absent, empty or unsupported inputs", async (t) => {
  for (const args of [[], ["."], ["missing.c"], ["notes.txt"]]) {
    const result = await check(t, { "notes.txt": "" }, ...args);
    assert.equal(result.status, 2);
    assert.match(result.stderr, /CONFIGURATION_INVALID/u);
  }
});

test("preserves Lua shebangs and checks macro comments and conditional shader entries", async (t) => {
  const result = await check(
    t,
    {
      "play.lua": "#!/usr/bin/env lua\n" + lua + "local function update(scene) end",
      "macros.h": header() + '#define URL "https://example.org"\n#define MASK 1 // scratch',
      "branch.hlsli":
        header() +
        "#ifdef DEPTH\nvoid main(float4 pos)\n#else\nfloat4 main(float4 pos) : SV_Target\n#endif\n{}",
    },
    ".",
  );
  assert.equal(result.status, 1, result.stderr);
  assert.doesNotMatch(result.stderr, /play\.lua/u);
  assert.equal(result.stderr.match(/COMMENT_UNAUTHORIZED/gu)?.length, 1, result.stderr);
  assert.equal(result.stderr.match(/METHOD_SIGNATURE_MISSING/gu)?.length, 2, result.stderr);
});

test("recognizes bracket and decorated block directives before signatures", async (t) => {
  const result = await check(
    t,
    {
      "CMakeLists.txt": "#[[SPDX-License-Identifier: MIT]]\n" + header("##"),
      "config.cmake": "#[=[\n@generated\n]=]\nmessage(hello)",
      "license.h": "/*\n * SPDX-License-Identifier: MIT\n */\n" + header(),
      "generated.cpp": "/**\n * @generated\n */\nvoid f() {}",
    },
    ".",
  );
  assert.equal(result.status, 0, result.stderr);
});

test("checks generic lambdas, Objective-C blocks and conditional patch inputs", async (t) => {
  const result = await check(
    t,
    {
      "generic.cpp":
        header() +
        doc(
          "",
          "Updates a scene.",
          "",
          "@typeParam T - The scene type.",
          "@param scene - The scene to update.",
        ) +
        "auto update = []<typename T>(T scene) {};",
      "block.m": native + "void (^update)(int) = ^(int scene) {};",
      "literal.mm":
        native + 'void update(int scene) { auto s = R"tag(\n// literal\n/* literal */\n)tag"; }',
      "patch.hlsl":
        header() +
        "#ifdef DEPTH\n" +
        method() +
        "void main(InputPatch<Vertex, 3> scene)\n#else\n" +
        method() +
        "float4 main(InputPatch<Vertex, 3> scene) : SV_Target\n#endif\n{}",
    },
    ".",
  );
  assert.equal(result.status, 0, result.stderr);
});

test("requires block signatures and preserves real comments after raw strings", async (t) => {
  const result = await check(
    t,
    {
      "block.mm": header() + "void (^update)(int) = ^(int scene) {};",
      "literal.mm": header() + 'auto s = R"xx(\n// literal\n)xx";\n// note',
    },
    ".",
  );
  assert.equal(result.status, 1);
  assert.match(result.stderr, /block\.mm:\d+:1 METHOD_SIGNATURE_MISSING/u);
  assert.equal(result.stderr.match(/COMMENT_UNAUTHORIZED/gu)?.length, 1, result.stderr);
  assert.match(result.stderr, /literal\.mm:\d+:1 COMMENT_UNAUTHORIZED/u);
});
