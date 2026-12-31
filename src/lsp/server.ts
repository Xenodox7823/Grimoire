import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  parseSource,
  SemanticAnalyzer,
  type Diagnostic as GrimoireDiagnostic,
} from "../compiler";

const LSP_DIAGNOSTIC_ERROR = 1;
const LSP_DIAGNOSTIC_WARNING = 2;
const LSP_COMPLETION_KIND_MODULE = 9;
const LSP_COMPLETION_KIND_KEYWORD = 14;
const LSP_MARKUP_KIND_MARKDOWN = "markdown";
const WORD_PATTERN = /[A-Za-z0-9_:]/u;

export interface LspPosition {
  readonly line: number;
  readonly character: number;
}

export interface LspRange {
  readonly start: LspPosition;
  readonly end: LspPosition;
}

export interface LspDiagnostic {
  readonly range: LspRange;
  readonly severity: number;
  readonly source: string;
  readonly message: string;
}

export interface LspCompletionItem {
  readonly label: string;
  readonly kind: number;
  readonly detail?: string;
  readonly insertText?: string;
}

export interface LspHover {
  readonly contents: {
    readonly kind: string;
    readonly value: string;
  };
  readonly range?: LspRange;
}

export interface ManagedTextDocument {
  readonly uri: string;
  readonly version: number;
  getText(): string;
}

interface DocumentCollection {
  all(): readonly ManagedTextDocument[];
  get(uri: string): ManagedTextDocument | undefined;
}

interface DiagnosticPublisher {
  sendDiagnostics(payload: {
    readonly uri: string;
    readonly diagnostics: readonly LspDiagnostic[];
  }): void;
}

interface LspRuntime {
  readonly createConnection: (...args: readonly unknown[]) => LspConnection;
  readonly TextDocuments: new (textDocumentCtor: unknown) => LspTextDocuments;
  readonly ProposedFeatures: {
    readonly all: unknown;
  };
  readonly TextDocumentSyncKind: {
    readonly Incremental: number;
  };
  readonly TextDocument: unknown;
}

interface LspConnection extends DiagnosticPublisher {
  readonly console: {
    log(message: string): void;
    error(message: string): void;
  };
  onInitialize(
    handler: (params: unknown) => {
      readonly capabilities: {
        readonly textDocumentSync: number;
        readonly completionProvider: {
          readonly resolveProvider: boolean;
        };
        readonly hoverProvider: boolean;
      };
    },
  ): void;
  onCompletion(
    handler: (params: unknown) => readonly LspCompletionItem[],
  ): void;
  onHover(
    handler: (params: {
      readonly textDocument: {
        readonly uri: string;
      };
      readonly position: LspPosition;
    }) => LspHover | null,
  ): void;
  listen(): void;
}

interface LspTextDocuments extends DocumentCollection {
  listen(connection: LspConnection): void;
  onDidOpen(handler: (change: { readonly document: ManagedTextDocument }) => void): void;
  onDidChangeContent(handler: (change: { readonly document: ManagedTextDocument }) => void): void;
  onDidClose(handler: (change: { readonly document: ManagedTextDocument }) => void): void;
}

const CORE_COMPLETIONS: readonly LspCompletionItem[] = [
  {
    label: "SPAWN",
    kind: LSP_COMPLETION_KIND_KEYWORD,
    detail: "Create an entity handle.",
    insertText: "spawn",
  },
  {
    label: "DESTROY",
    kind: LSP_COMPLETION_KIND_KEYWORD,
    detail: "Destroy an entity handle.",
    insertText: "destroy",
  },
  {
    label: "SYSTEM",
    kind: LSP_COMPLETION_KIND_KEYWORD,
    detail: "Declare a system type.",
    insertText: "system",
  },
  {
    label: "ENTITY",
    kind: LSP_COMPLETION_KIND_KEYWORD,
    detail: "Declare an entity type.",
    insertText: "entity",
  },
  {
    label: "STRUCT",
    kind: LSP_COMPLETION_KIND_KEYWORD,
    detail: "Declare a struct type.",
    insertText: "struct",
  },
  {
    label: "std:math",
    kind: LSP_COMPLETION_KIND_MODULE,
    detail: "Built-in vector, matrix, and raymath helpers.",
  },
  {
    label: "std:physics",
    kind: LSP_COMPLETION_KIND_MODULE,
    detail: "Built-in collision and raycast helpers.",
  },
] as const;

const HOVER_CONTENT = new Map<string, string>([
  [
    "spawn",
    "```grim\nspawn Entity()\n```\nCreates an entity handle using Grimoire's ECS runtime.",
  ],
  [
    "destroy",
    "```grim\ndestroy handle\n```\nDestroys an entity handle and invalidates future access.",
  ],
  [
    "system",
    "```grim\nsystem Combat { }\n```\nDeclares a system that can own fields, actions, and `tick` handlers.",
  ],
  [
    "entity",
    "```grim\nentity Player { }\n```\nDeclares an ECS entity type with fields, actions, and component composition.",
  ],
  [
    "struct",
    "```grim\nstruct Vector { x: float, y: float }\n```\nDeclares a value type used for plain data.",
  ],
  [
    "std:math",
    "Built-in math module exposing `Vector2`, `Vector3`, `Matrix4x4`, `normalize`, `dot`, `cross`, and `lerp`.",
  ],
  [
    "std:physics",
    "Built-in physics module exposing `CheckCollision`, `CircleOverlap`, and `Raycast3D`.",
  ],
] as const);

export function getCompletionItems(): readonly LspCompletionItem[] {
  return CORE_COMPLETIONS;
}

export function uriToFilePath(uri: string): string | undefined {
  if (!uri.startsWith("file://")) {
    return undefined;
  }

  try {
    return resolve(fileURLToPath(uri));
  } catch {
    return undefined;
  }
}

export function normalizeFilePath(filePath: string | undefined): string | undefined {
  if (filePath === undefined || filePath.length === 0) {
    return undefined;
  }

  return resolve(filePath).replace(/\\/gu, "/").toLowerCase();
}

export function diagnosticToLspDiagnostic(
  diagnostic: GrimoireDiagnostic,
  sourceText: string,
): LspDiagnostic {
  return {
    range: rangeFromLineColumn(sourceText, diagnostic.line, diagnostic.column),
    severity:
      diagnostic.severity === "warning"
        ? LSP_DIAGNOSTIC_WARNING
        : LSP_DIAGNOSTIC_ERROR,
    source: `grimoire:${diagnostic.source}`,
    message: diagnostic.message,
  };
}

export function rangeFromLineColumn(
  sourceText: string,
  line: number,
  column: number,
): LspRange {
  const lines = sourceText.split(/\r?\n/u);
  const safeLine = clamp(line - 1, 0, Math.max(lines.length - 1, 0));
  const lineText = lines[safeLine] ?? "";
  const safeCharacter = clamp(column - 1, 0, lineText.length);
  const endCharacter =
    lineText.length === 0
      ? safeCharacter
      : clamp(safeCharacter + 1, 0, lineText.length);

  return {
    start: {
      line: safeLine,
      character: safeCharacter,
    },
    end: {
      line: safeLine,
      character: endCharacter,
    },
  };
}

export function getWordRangeAtPosition(
  sourceText: string,
  position: LspPosition,
): LspRange | undefined {
  const lines = sourceText.split(/\r?\n/u);
  const lineText = lines[position.line];

  if (lineText === undefined || position.character < 0 || position.character > lineText.length) {
    return undefined;
  }

  let start = position.character;
  let end = position.character;

  while (start > 0 && WORD_PATTERN.test(lineText[start - 1] ?? "")) {
    start -= 1;
  }

  while (end < lineText.length && WORD_PATTERN.test(lineText[end] ?? "")) {
    end += 1;
  }

  if (start === end) {
    return undefined;
  }

  return {
    start: {
      line: position.line,
      character: start,
    },
    end: {
      line: position.line,
      character: end,
    },
  };
}

export function createHover(
  sourceText: string,
  position: LspPosition,
): LspHover | null {
  const range = getWordRangeAtPosition(sourceText, position);

  if (range === undefined) {
    return null;
  }

  const lines = sourceText.split(/\r?\n/u);
  const lineText = lines[range.start.line] ?? "";
  const token = lineText
    .slice(range.start.character, range.end.character)
    .trim()
    .toLowerCase();
  const value = HOVER_CONTENT.get(token);

  if (value === undefined) {
    return null;
  }

  return {
    contents: {
      kind: LSP_MARKUP_KIND_MARKDOWN,
      value,
    },
    range,
  };
}

export function collectDocumentDiagnostics(
  textDocument: ManagedTextDocument,
): readonly GrimoireDiagnostic[] {
  const sourcePath = uriToFilePath(textDocument.uri);
  const parseResult = sourcePath === undefined
    ? parseSource(textDocument.getText())
    : parseSource(textDocument.getText(), {
      sourcePath,
    });
  const diagnostics = [...parseResult.diagnostics];

  if (!diagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    const analyzedProgram = new SemanticAnalyzer().analyze(parseResult.program, {
      moduleGraph: parseResult.moduleGraph,
    });
    diagnostics.push(...analyzedProgram.diagnostics);
  }

  return diagnostics;
}

export function publishDiagnosticsForDocument(
  connection: DiagnosticPublisher,
  documents: DocumentCollection,
  textDocument: ManagedTextDocument,
  diagnostics: readonly GrimoireDiagnostic[],
): void {
  const sourceText = textDocument.getText();
  const currentPath = normalizeFilePath(uriToFilePath(textDocument.uri));
  const grouped = new Map<string, LspDiagnostic[]>();
  grouped.set(textDocument.uri, []);

  const openDocuments = new Map<string, ManagedTextDocument>();
  for (const document of documents.all()) {
    const documentPath = normalizeFilePath(uriToFilePath(document.uri));

    if (documentPath !== undefined) {
      openDocuments.set(documentPath, document);
    }
  }

  for (const diagnostic of diagnostics) {
    const diagnosticPath = normalizeFilePath(diagnostic.filePath) ?? currentPath;
    const targetDocument =
      diagnosticPath === undefined || diagnosticPath === currentPath
        ? textDocument
        : openDocuments.get(diagnosticPath);

    if (targetDocument === undefined) {
      continue;
    }

    const targetSource =
      targetDocument.uri === textDocument.uri
        ? sourceText
        : targetDocument.getText();
    const mappedDiagnostic = diagnosticToLspDiagnostic(diagnostic, targetSource);
    const bucket = grouped.get(targetDocument.uri) ?? [];
    bucket.push(mappedDiagnostic);
    grouped.set(targetDocument.uri, bucket);
  }

  for (const [uri, documentDiagnostics] of grouped) {
    connection.sendDiagnostics({
      uri,
      diagnostics: documentDiagnostics,
    });
  }
}

function createInternalErrorDiagnostic(error: unknown): LspDiagnostic {
  const message =
    error instanceof Error
      ? error.message
      : "Unknown internal compiler failure.";

  return {
    range: {
      start: { line: 0, character: 0 },
      end: { line: 0, character: 0 },
    },
    severity: LSP_DIAGNOSTIC_ERROR,
    source: "grimoire:lsp",
    message: `Internal compiler error: ${message}`,
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function loadLspRuntime(): LspRuntime {
  const lsp = require("vscode-languageserver/node") as Omit<LspRuntime, "TextDocument">;
  const textDocument = require("vscode-languageserver-textdocument") as {
    readonly TextDocument: unknown;
  };

  return {
    ...lsp,
    TextDocument: textDocument.TextDocument,
  };
}

export function startServer(): void {
  const {
    createConnection,
    ProposedFeatures,
    TextDocument,
    TextDocuments,
    TextDocumentSyncKind,
  } = loadLspRuntime();

  const connection = createConnection(ProposedFeatures.all);
  const documents = new TextDocuments(TextDocument);

  async function validateTextDocument(textDocument: ManagedTextDocument): Promise<void> {
    try {
      const diagnostics = collectDocumentDiagnostics(textDocument);
      publishDiagnosticsForDocument(connection, documents, textDocument, diagnostics);
    } catch (error) {
      connection.console.error(
        error instanceof Error ? error.stack ?? error.message : String(error),
      );
      connection.sendDiagnostics({
        uri: textDocument.uri,
        diagnostics: [createInternalErrorDiagnostic(error)],
      });
    }
  }

  connection.onInitialize(() => ({
    capabilities: {
      textDocumentSync: TextDocumentSyncKind.Incremental,
      completionProvider: {
        resolveProvider: false,
      },
      hoverProvider: true,
    },
  }));

  documents.onDidOpen((change) => {
    void validateTextDocument(change.document);
  });

  documents.onDidChangeContent((change) => {
    void validateTextDocument(change.document);
  });

  documents.onDidClose((change) => {
    connection.sendDiagnostics({
      uri: change.document.uri,
      diagnostics: [],
    });
  });

  connection.onCompletion(() => getCompletionItems());

  connection.onHover((params) => {
    const document = documents.get(params.textDocument.uri);

    if (document === undefined) {
      return null;
    }

    return createHover(document.getText(), params.position);
  });

  documents.listen(connection);
  connection.listen();
}

if (require.main === module) {
  startServer();
}
