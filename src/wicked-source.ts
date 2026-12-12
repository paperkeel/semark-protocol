/**
 * Locates comments and callable implementations in Wicked Engine source files.
 *
 * @remarks
 * Responsibility: Maps language syntax to source offsets and parameter counts.
 *
 * Boundary: Reads source text without preprocessing macros or compiling shaders.
 */

import { basename, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { Language, Parser, type Node } from "web-tree-sitter";

const extensions = new Map([
  ["c", "c"],
  ["cc", "cpp"],
  ["cpp", "cpp"],
  ["cxx", "cpp"],
  ["h", "cpp"],
  ["hh", "cpp"],
  ["hpp", "cpp"],
  ["hxx", "cpp"],
  ["inl", "cpp"],
  ["inc", "cpp"],
  ["m", "objc"],
  ["mm", "objcpp"],
  ["hlsl", "hlsl"],
  ["hlsli", "hlsl"],
  ["lua", "lua"],
  ["py", "python"],
  ["cmake", "cmake"],
  ["rc", "rc"],
]);

export interface SourceComment {
  start: number;
  end: number;
  text: string;
}

interface Callable {
  start: number;
  parameters: number;
  generics: number;
}

interface Source {
  comments: SourceComment[];
  callables: Callable[];
}

const grammars = new Map<string, Language>();

/**
 * Selects the source profile for one file.
 *
 * @param path - The candidate file path.
 * @returns The profile name or undefined for an unsupported file.
 */
export function profileFor(path: string): string | undefined {
  return basename(path) === "CMakeLists.txt" || path.endsWith(".cmake.in")
    ? "cmake"
    : extensions.get(extname(path).slice(1).toLowerCase());
}

/**
 * Reads CMake commands without treating quoted or bracket arguments as code.
 *
 * @param source - The CMake script.
 * @returns Comments and function or macro definitions.
 */
function parseCMake(source: string): Source {
  const comments: SourceComment[] = [];
  const callables: Callable[] = [];
  const tokens =
    /#?\[(=*)\[[\s\S]*?\]\1\]|#[^\n]*|"(?:\\[\s\S]|[^"\\])*"|(?:\\[\s\S]|[^\s()#"\\])+|[()]/gu;
  let depth = 0;
  let command = "";
  let start = 0;
  let args = 0;
  for (const match of source.matchAll(tokens)) {
    const text = match[0];
    if (text.startsWith("#")) {
      comments.push({ start: match.index, end: match.index + text.length, text });
    } else if (text === "(") {
      depth++;
    } else if (text === ")") {
      depth--;
      if (depth === 0 && /^(?:function|macro)$/iu.test(command)) {
        callables.push({ start, parameters: Math.max(0, args - 1), generics: 0 });
      }
    } else if (depth === 0) {
      command = text;
      start = match.index;
      args = 0;
    } else {
      args++;
    }
  }
  return { comments, callables };
}

/**
 * Counts explicit parameters without comments, separators or the C void marker.
 *
 * @param list - The parameter list of a definition.
 * @returns The number of entries that need documentation.
 */
function countParameters(list: Node | null | undefined): number {
  return (
    list?.namedChildren.filter(
      (child) =>
        child &&
        !["comment", "keyword_separator", "positional_separator"].includes(child.type) &&
        !(child.type === "parameter_declaration" && child.text === "void"),
    ).length ?? 0
  );
}

/**
 * Resolves the signature position and arity of a callable implementation.
 *
 * @param node - The syntax node for a definition or callback.
 * @param grammar - The grammar that produced the node.
 * @returns The callable record or null for a declaration without an implementation.
 */
function callableFor(node: Node, grammar: string): Callable | null {
  let anchor = node;
  let parameters = node.childForFieldName("parameters");
  let generics = countParameters(
    node.childForFieldName("type_parameters") ?? node.childForFieldName("template_parameters"),
  );
  if (node.type === "method_definition") {
    return {
      start: node.startIndex,
      parameters: node.namedChildren.filter((child) => child?.type === "method_parameter").length,
      generics,
    };
  }
  if (node.type === "block_literal") {
    parameters = node.namedChildren.find((child) => child?.type === "parameter_list") ?? null;
    if (node.parent?.type === "init_declarator") anchor = node.parent.parent ?? node;
  } else if (grammar === "lua") {
    const assignment = node.parent?.parent;
    if (node.parent?.type === "field") anchor = node.parent;
    if (assignment?.type === "assignment_statement") {
      anchor = assignment.parent?.type === "variable_declaration" ? assignment.parent : assignment;
    }
  } else if (grammar === "python") {
    if (node.parent?.type === "decorated_definition") anchor = node.parent;
  } else {
    if (!node.childForFieldName("body")) return null;
    if (
      grammar === "objc" &&
      node.type === "function_definition" &&
      !node.childForFieldName("declarator")?.descendantsOfType("parameter_list").length
    )
      return null;
    if (node.type === "function_definition" && !node.childForFieldName("declarator")) return null;
    let declarator = node.childForFieldName("declarator");
    while (declarator && !declarator.childForFieldName("parameters")) {
      declarator = declarator.childForFieldName("declarator");
    }
    parameters = declarator?.childForFieldName("parameters") ?? null;
    if (node.type === "lambda_expression" && node.childForFieldName("captures")?.hasError)
      return null;
    if (node.type === "lambda_expression" && node.parent?.type === "init_declarator") {
      anchor = node.parent.parent ?? node;
    }
    while (anchor.parent?.type === "template_declaration") {
      anchor = anchor.parent;
      generics += countParameters(anchor.childForFieldName("parameters"));
    }
  }
  return { start: anchor.startIndex, parameters: countParameters(parameters), generics };
}

/**
 * Parses one source with a cached grammar and releases its syntax tree.
 *
 * @param source - The original text or an offset-preserving shader projection.
 * @param grammar - The grammar name in the WebAssembly package.
 * @param rawStrings - Optional C++ string ranges to hide from the Objective-C grammar.
 * @returns The source comments and implemented callables.
 */
async function parseTree(
  source: string,
  grammar: string,
  rawStrings?: SourceComment[],
): Promise<Source> {
  let language = grammars.get(grammar);
  if (!language) {
    if (grammars.size === 0) await Parser.init();
    const path = import.meta.resolve(
      grammar === "lua"
        ? "@tree-sitter-grammars/tree-sitter-lua/tree-sitter-lua.wasm"
        : "tree-sitter-wasms/out/tree-sitter-" + grammar + ".wasm",
    );
    language = await Language.load(fileURLToPath(path));
    grammars.set(grammar, language);
  }
  const parser = new Parser();
  parser.setLanguage(language);
  const tree = parser.parse(source);
  try {
    if (!tree) throw new Error("Could not parse the source file.");
    const comments: SourceComment[] = [];
    const callables: Callable[] = [];
    const types = [
      "comment",
      "hash_bang_line",
      "preproc_arg",
      "function_definition",
      "method_definition",
      "block_literal",
      "lambda_expression",
      "function_declaration",
    ];
    if (rawStrings) types.push("raw_string_literal");
    for (const node of tree.rootNode.descendantsOfType(types)) {
      if (!node) continue;
      if (node.type === "raw_string_literal") {
        rawStrings?.push({ start: node.startIndex, end: node.endIndex, text: node.text });
      } else if (node.type === "preproc_arg") {
        const tokens = /"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\/\/[^\n]*|\/\*[\s\S]*?\*\//gu;
        for (const match of node.text.matchAll(tokens)) {
          if (!match[0].startsWith("/")) continue;
          const start = node.startIndex + match.index;
          comments.push({ start, end: start + match[0].length, text: match[0] });
        }
      } else if (node.type === "comment" || node.type === "hash_bang_line") {
        comments.push({ start: node.startIndex, end: node.endIndex, text: node.text });
      } else {
        const callable = callableFor(node, grammar);
        if (callable) callables.push(callable);
      }
    }
    return { comments, callables };
  } finally {
    tree?.delete();
    parser.delete();
  }
}

/**
 * Selects the syntax analysis for a Wicked Engine source profile.
 *
 * @param source - The file contents with normalized line endings.
 * @param profile - The source profile selected from the path.
 * @returns The comment ranges and callable records in source order.
 */
export async function parseSource(source: string, profile: string): Promise<Source> {
  if (profile === "cmake") return parseCMake(source);
  if (profile === "rc") return { comments: (await parseTree(source, "c")).comments, callables: [] };
  if (profile === "objcpp") {
    const rawStrings: SourceComment[] = [];
    const cpp = await parseTree(source, "cpp", rawStrings);
    let objcSource = source;
    for (const { start, end, text } of rawStrings.reverse()) {
      objcSource =
        objcSource.slice(0, start) +
        '""' +
        text.slice(2).replace(/[^\n]/g, " ") +
        objcSource.slice(end);
    }
    const objc = await parseTree(objcSource, "objc");
    const definitions = new Map(cpp.callables.map((callable) => [callable.start, callable]));
    for (const callable of objc.callables) {
      if (/^[+-]/u.test(source[callable.start] ?? "") || !definitions.has(callable.start)) {
        definitions.set(callable.start, callable);
      }
    }
    return {
      comments: objc.comments,
      callables: [...definitions.values()].sort((a, b) => a.start - b.start),
    };
  }
  if (profile === "hlsl") return parseShader(source);
  return parseTree(source, profile);
}

/**
 * Preserves shader source positions while isolating HLSL syntax from C++ declarations.
 *
 * @param source - The shader source before macro expansion.
 * @returns Shader comments, helpers and entry points across conditional branches.
 */
async function parseShader(source: string): Promise<Source> {
  const comments: SourceComment[] = [];
  const literals = /\/\/[^\n]*|\/\*[\s\S]*?\*\/|"(?:\\.|[^"\\])*"/gu;
  const code = source.replace(
    literals,
    /**
     * Collects shader comments and hides literals from the declaration parser.
     *
     * @param text - The matched comment or string.
     * @param start - Its position in the source.
     * @returns Whitespace with the original line breaks.
     */
    (text: string, start: number) => {
      if (text.startsWith("/")) comments.push({ start, end: start + text.length, text });
      return text.replace(/[^\n]/g, " ");
    },
  );
  const syntax =
    /^[ \t]*#[^\n]*|^[ \t]*\[{1,2}[^\]\n]+\]{1,2}|:\s*register\s*\([^)]*\)|(?<!:):[ \t]*\w+[ \t]*(?=[,);{]|\n)|\b(?:groupshared|inout|out|in|nointerpolation|linear|centroid|noperspective)\b/gmu;
  const projected = code.replace(syntax, (token) => token.replace(/[^\n]/g, " "));
  const { callables } = await parseTree(projected, "cpp");
  const entries = /\b\w+\s+main\s*\(([^(){};]*)\)(?=\s*(?:\{|\w+\s+main\s*\())/gu;
  for (const match of projected.matchAll(entries)) {
    if (
      callables.some(({ start }) => start >= match.index && start < match.index + match[0].length)
    )
      continue;
    const args = match[1]?.trim();
    let parameters = !args || args === "void" ? 0 : 1;
    let depth = 0;
    for (const token of args ?? "") {
      if (token === "<") depth++;
      if (token === ">" && depth > 0) depth--;
      if (token === "," && depth === 0) parameters++;
    }
    callables.push({ start: match.index, parameters, generics: 0 });
  }
  callables.sort((a, b) => a.start - b.start);
  return { comments, callables };
}
