export type DiagnosticSeverity = "error" | "warning";
export type DiagnosticSource = "scanner" | "parser" | "analyzer" | "codegen" | "native";

export interface Diagnostic {
  readonly source: DiagnosticSource;
  readonly severity: DiagnosticSeverity;
  readonly line: number;
  readonly column: number;
  readonly message: string;
  readonly filePath?: string | undefined;
  readonly hint?: string | undefined;
}

export interface DiagnosticFormatOptions {
  readonly filePath?: string | undefined;
  readonly sourceText?: string | undefined;
}

export class DiagnosticBag {
  private readonly diagnostics: Diagnostic[] = [];

  public report(
    source: DiagnosticSource,
    line: number,
    column: number,
    message: string,
    severity: DiagnosticSeverity = "error",
    filePath?: string,
    hint?: string,
  ): void {
    this.diagnostics.push({
      source,
      severity,
      line,
      column,
      message,
      filePath,
      hint,
    });
  }

  public hasErrors(): boolean {
    return this.diagnostics.some((diagnostic) => diagnostic.severity === "error");
  }

  public all(): readonly Diagnostic[] {
    return this.diagnostics.slice();
  }
}

export function formatDiagnostic(
  diagnostic: Diagnostic,
  options: DiagnosticFormatOptions = {},
): string {
  const resolvedFilePath = diagnostic.filePath ?? options.filePath;
  const location = resolvedFilePath === undefined
    ? `${diagnostic.line}:${diagnostic.column}`
    : `${resolvedFilePath}:${diagnostic.line}:${diagnostic.column}`;
  const header = `${location} ${diagnostic.severity} ${diagnostic.source}: ${diagnostic.message}`;

  if (options.sourceText === undefined) {
    return header;
  }

  const sourceLine = getSourceLine(options.sourceText, diagnostic.line);

  if (sourceLine === undefined) {
    return header;
  }

  const caretPadding = " ".repeat(Math.max(0, diagnostic.column - 1));
  const lines = [header, sourceLine, `${caretPadding}^`];
  if (diagnostic.hint !== undefined && diagnostic.hint.length > 0) {
    lines.push(`  hint: ${diagnostic.hint}`);
  }
  return lines.join("\n");
}

function getSourceLine(sourceText: string, line: number): string | undefined {
  const lines = sourceText.split(/\r?\n/u);
  return lines[line - 1];
}

const SOURCE_MARKER_PREFIX = "// grim-source:";

export interface SourceMarker {
  readonly filePath: string;
  readonly line: number;
  readonly column: number;
}

export function createSourceMarker(marker: SourceMarker): string {
  return `${SOURCE_MARKER_PREFIX} ${JSON.stringify(marker)}`;
}

export function parseSourceMarker(line: string): SourceMarker | undefined {
  const trimmed = line.trim();

  if (!trimmed.startsWith(SOURCE_MARKER_PREFIX)) {
    return undefined;
  }

  try {
    const payload = trimmed.slice(SOURCE_MARKER_PREFIX.length).trim();
    const parsed = JSON.parse(payload) as Partial<SourceMarker>;

    if (
      typeof parsed.filePath === "string" &&
      typeof parsed.line === "number" &&
      typeof parsed.column === "number"
    ) {
      return {
        filePath: parsed.filePath,
        line: parsed.line,
        column: parsed.column,
      };
    }
  } catch {
    return undefined;
  }

  return undefined;
}

export function mapGeneratedLineToSource(
  generatedSource: string,
  generatedLine: number,
): SourceMarker | undefined {
  const lines = generatedSource.split(/\r?\n/u);

  for (let index = Math.min(generatedLine - 1, lines.length - 1); index >= 0; index -= 1) {
    const marker = parseSourceMarker(lines[index] ?? "");

    if (marker !== undefined) {
      return marker;
    }
  }

  return undefined;
}

const NATIVE_DIAGNOSTIC_PATTERN =
  /^(?<file>.*):(?<line>\d+):(?<column>\d+):\s*(?<severity>fatal error|error|warning|note):\s*(?<message>.*)$/u;

export function parseNativeCompilerDiagnostics(
  stderr: string,
  generatedSource: string,
): readonly Diagnostic[] {
  const diagnostics: Diagnostic[] = [];

  for (const line of stderr.split(/\r?\n/u)) {
    const match = line.match(NATIVE_DIAGNOSTIC_PATTERN);

    if (match?.groups === undefined) {
      continue;
    }

    const generatedLine = Number(match.groups.line);
    const generatedColumn = Number(match.groups.column);
    const severity =
      match.groups.severity === "warning" ? "warning" : "error";
    const marker = mapGeneratedLineToSource(generatedSource, generatedLine);

    diagnostics.push({
      source: "native",
      severity,
      line: marker?.line ?? generatedLine,
      column: marker?.column ?? generatedColumn,
      filePath: marker?.filePath,
      message: marker === undefined
        ? `Native compiler ${match.groups.severity}: ${match.groups.message}`
        : `Native build failed for this Grimoire statement: ${match.groups.message}`,
    });
  }

  return diagnostics;
}
