export type SyntaxTokenKind =
  | "comment"
  | "string"
  | "keyword"
  | "type"
  | "function"
  | "number"
  | "property"
  | "decorator"
  | "tag"
  | "operator"
  | "plain";

export type SyntaxToken = {
  kind: SyntaxTokenKind;
  text: string;
};

const COMMON_KEYWORDS = new Set([
  "as",
  "async",
  "await",
  "break",
  "case",
  "catch",
  "class",
  "const",
  "continue",
  "default",
  "def",
  "defer",
  "delete",
  "do",
  "elif",
  "else",
  "enum",
  "except",
  "export",
  "extends",
  "false",
  "False",
  "finally",
  "fn",
  "for",
  "from",
  "func",
  "function",
  "go",
  "if",
  "impl",
  "import",
  "in",
  "interface",
  "is",
  "lambda",
  "let",
  "loop",
  "match",
  "mod",
  "mut",
  "namespace",
  "new",
  "nil",
  "None",
  "not",
  "null",
  "of",
  "or",
  "package",
  "pass",
  "private",
  "protected",
  "pub",
  "public",
  "raise",
  "readonly",
  "ref",
  "return",
  "satisfies",
  "select",
  "self",
  "Self",
  "static",
  "struct",
  "super",
  "switch",
  "then",
  "this",
  "throw",
  "trait",
  "true",
  "True",
  "try",
  "type",
  "typeof",
  "undefined",
  "union",
  "unsafe",
  "use",
  "using",
  "var",
  "void",
  "where",
  "while",
  "with",
  "yield",
]);

const SQL_KEYWORDS = new Set([
  "select",
  "from",
  "where",
  "insert",
  "into",
  "values",
  "update",
  "set",
  "delete",
  "create",
  "table",
  "index",
  "drop",
  "alter",
  "join",
  "left",
  "right",
  "inner",
  "outer",
  "on",
  "group",
  "by",
  "order",
  "asc",
  "desc",
  "limit",
  "offset",
  "having",
  "distinct",
  "and",
  "or",
  "not",
  "null",
  "as",
  "case",
  "when",
  "then",
  "else",
  "end",
  "coalesce",
  "count",
  "sum",
  "avg",
  "primary",
  "key",
  "foreign",
  "references",
  "returning",
]);

const SHELL_KEYWORDS = new Set([
  "if",
  "then",
  "else",
  "elif",
  "fi",
  "for",
  "in",
  "do",
  "done",
  "case",
  "esac",
  "while",
  "function",
  "export",
  "local",
  "readonly",
  "return",
  "exit",
  "echo",
  "cd",
  "git",
  "bun",
  "npm",
  "pnpm",
  "npx",
  "curl",
  "sudo",
]);

const BUILTIN_TYPES = new Set([
  "any",
  "bigint",
  "bool",
  "boolean",
  "byte",
  "char",
  "dict",
  "double",
  "error",
  "f32",
  "f64",
  "float",
  "i8",
  "i16",
  "i32",
  "i64",
  "i128",
  "int",
  "isize",
  "list",
  "map",
  "never",
  "number",
  "object",
  "Option",
  "Promise",
  "Record",
  "Result",
  "set",
  "str",
  "string",
  "String",
  "symbol",
  "tuple",
  "u8",
  "u16",
  "u32",
  "u64",
  "u128",
  "uint",
  "unknown",
  "usize",
  "Vec",
]);

type LanguageMode = "cstyle" | "hash" | "sql" | "json" | "markup" | "plain";

function detectLanguageMode(rawLang: string): {
  lang: string;
  mode: LanguageMode;
} {
  const lang = rawLang.trim().toLowerCase();

  if (!lang || lang === "text" || lang === "txt" || lang === "plaintext") {
    return { lang, mode: "plain" };
  }
  if (lang === "json" || lang === "jsonc") {
    return { lang, mode: "json" };
  }
  if (lang === "sql" || lang === "pgsql" || lang === "postgres" || lang === "sqlite") {
    return { lang, mode: "sql" };
  }
  if (
    lang === "html" ||
    lang === "xml" ||
    lang === "svg"
  ) {
    return { lang, mode: "markup" };
  }
  if (
    lang === "py" ||
    lang === "python" ||
    lang === "sh" ||
    lang === "bash" ||
    lang === "zsh" ||
    lang === "shell" ||
    lang === "powershell" ||
    lang === "ps1" ||
    lang === "yaml" ||
    lang === "yml" ||
    lang === "toml" ||
    lang === "dockerfile" ||
    lang === "rb" ||
    lang === "ruby"
  ) {
    return { lang, mode: "hash" };
  }
  return { lang, mode: "cstyle" };
}

function pushToken(tokens: SyntaxToken[], kind: SyntaxTokenKind, text: string) {
  if (!text) return;
  const prev = tokens[tokens.length - 1];
  if (prev && prev.kind === kind) {
    prev.text += text;
  } else {
    tokens.push({ kind, text });
  }
}

function isIdentStart(ch: string) {
  return /[A-Za-z_$]/.test(ch);
}

function isIdentChar(ch: string) {
  return /[A-Za-z0-9_$]/.test(ch);
}

/**
 * Lightweight zero-WASM lexical highlighter safe for Cloudflare Workers 3 MiB budget.
 */
export function tokenizeCodeLines(
  code: string,
  rawLanguage: string,
): SyntaxToken[][] {
  const { lang, mode } = detectLanguageMode(rawLanguage);
  const lines = code.split("\n");

  if (mode === "plain") {
    return lines.map((line) => [{ kind: "plain", text: line }]);
  }

  let inBlockComment = false;
  let inTemplateString: "`" | null = null;
  const isShell =
    lang === "sh" ||
    lang === "bash" ||
    lang === "zsh" ||
    lang === "shell" ||
    lang === "powershell" ||
    lang === "ps1";

  return lines.map((line) => {
    const tokens: SyntaxToken[] = [];
    let i = 0;
    const len = line.length;

    while (i < len) {
      if (inBlockComment) {
        const endIdx = line.indexOf("*/", i);
        if (endIdx === -1) {
          pushToken(tokens, "comment", line.slice(i));
          i = len;
        } else {
          pushToken(tokens, "comment", line.slice(i, endIdx + 2));
          i = endIdx + 2;
          inBlockComment = false;
        }
        continue;
      }

      if (inTemplateString) {
        let j = i;
        while (j < len) {
          if (line[j] === "\\") {
            j += 2;
            continue;
          }
          if (line[j] === "`") {
            j += 1;
            inTemplateString = null;
            break;
          }
          j += 1;
        }
        pushToken(tokens, "string", line.slice(i, j));
        i = j;
        continue;
      }

      const ch = line[i];
      const next = line[i + 1] ?? "";

      // Whitespace
      if (/\s/.test(ch)) {
        let j = i + 1;
        while (j < len && /\s/.test(line[j])) j += 1;
        pushToken(tokens, "plain", line.slice(i, j));
        i = j;
        continue;
      }

      // HTML / XML comments & tags
      if (mode === "markup" && line.startsWith("<!--", i)) {
        const endIdx = line.indexOf("-->", i + 4);
        if (endIdx === -1) {
          pushToken(tokens, "comment", line.slice(i));
          i = len;
        } else {
          pushToken(tokens, "comment", line.slice(i, endIdx + 3));
          i = endIdx + 3;
        }
        continue;
      }

      // Line / block comments
      if (
        (mode === "cstyle" || mode === "json") &&
        ch === "/" &&
        next === "/"
      ) {
        pushToken(tokens, "comment", line.slice(i));
        break;
      }
      if (mode === "cstyle" && ch === "/" && next === "*") {
        const endIdx = line.indexOf("*/", i + 2);
        if (endIdx === -1) {
          pushToken(tokens, "comment", line.slice(i));
          inBlockComment = true;
          break;
        }
        pushToken(tokens, "comment", line.slice(i, endIdx + 2));
        i = endIdx + 2;
        continue;
      }
      if (mode === "hash" && ch === "#") {
        pushToken(tokens, "comment", line.slice(i));
        break;
      }
      if (mode === "sql" && ch === "-" && next === "-") {
        pushToken(tokens, "comment", line.slice(i));
        break;
      }

      // Strings
      if (ch === '"' || ch === "'" || (mode === "cstyle" && ch === "`")) {
        const quote = ch;
        let j = i + 1;
        let closed = false;
        while (j < len) {
          if (line[j] === "\\") {
            j += 2;
            continue;
          }
          if (line[j] === quote) {
            j += 1;
            closed = true;
            break;
          }
          j += 1;
        }
        if (quote === "`" && !closed) {
          inTemplateString = "`";
        }
        const rawStr = line.slice(i, j);
        // JSON property key detection ("key":)
        let afterWs = j;
        while (afterWs < len && /\s/.test(line[afterWs])) afterWs += 1;
        if (mode === "json" && quote === '"' && line[afterWs] === ":") {
          pushToken(tokens, "property", rawStr);
        } else {
          pushToken(tokens, "string", rawStr);
        }
        i = j;
        continue;
      }

      // Decorators / Rust attributes / Shell variables
      if (
        (ch === "@" && isIdentStart(next)) ||
        (ch === "#" && next === "[") ||
        (isShell && ch === "$" && /[A-Za-z0-9_{]/.test(next))
      ) {
        let j = i + 1;
        if (ch === "#" && next === "[") {
          while (j < len && line[j] !== "]") j += 1;
          if (j < len) j += 1;
        } else {
          while (j < len && /[A-Za-z0-9_{}.-]/.test(line[j])) j += 1;
        }
        pushToken(tokens, "decorator", line.slice(i, j));
        i = j;
        continue;
      }

      // JSX / HTML opening & closing tags (<Component or </div)
      if (
        (mode === "markup" ||
          lang === "tsx" ||
          lang === "jsx" ||
          lang === "html") &&
        ch === "<" &&
        (next === "/" ? /[A-Za-z]/.test(line[i + 2] ?? "") : /[A-Za-z]/.test(next))
      ) {
        let j = i + (next === "/" ? 2 : 1);
        while (j < len && /[A-Za-z0-9_.:-]/.test(line[j])) j += 1;
        pushToken(tokens, "operator", next === "/" ? "</" : "<");
        pushToken(tokens, "tag", line.slice(i + (next === "/" ? 2 : 1), j));
        i = j;
        continue;
      }

      // Numbers
      if (/\d/.test(ch)) {
        let j = i + 1;
        while (j < len && /[0-9a-fA-FxXoObB_.]/.test(line[j])) j += 1;
        pushToken(tokens, "number", line.slice(i, j));
        i = j;
        continue;
      }

      // Identifiers / Keywords / Types / Function calls / Properties
      if (isIdentStart(ch)) {
        let j = i + 1;
        while (j < len && (isIdentChar(line[j]) || (isShell && line[j] === "-"))) {
          j += 1;
        }
        const word = line.slice(i, j);
        let afterWs = j;
        while (afterWs < len && /\s/.test(line[afterWs])) afterWs += 1;
        const following = line[afterWs] ?? "";

        if (mode === "sql" && SQL_KEYWORDS.has(word.toLowerCase())) {
          pushToken(tokens, "keyword", word);
        } else if (isShell && SHELL_KEYWORDS.has(word)) {
          pushToken(tokens, "keyword", word);
        } else if (COMMON_KEYWORDS.has(word)) {
          pushToken(tokens, "keyword", word);
        } else if (
          BUILTIN_TYPES.has(word) ||
          (/^[A-Z][A-Za-z0-9_]*$/.test(word) && following !== "(")
        ) {
          pushToken(tokens, "type", word);
        } else if (following === "(" || (line[j] === "!" && line[j + 1] === "(")) {
          pushToken(tokens, "function", word);
        } else if (following === ":" && line[afterWs + 1] !== ":") {
          pushToken(tokens, "property", word);
        } else {
          pushToken(tokens, "plain", word);
        }
        i = j;
        continue;
      }

      // Operators & Punctuation
      if (/[=+\-*/%&|^!<>?:;.,()[\]{}]/.test(ch)) {
        pushToken(tokens, "operator", ch);
        i += 1;
        continue;
      }

      pushToken(tokens, "plain", ch);
      i += 1;
    }

    return tokens.length > 0 ? tokens : [{ kind: "plain", text: "" }];
  });
}
