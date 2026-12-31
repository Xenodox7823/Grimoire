import { readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import type { Diagnostic } from "../common/diagnostics";
import {
  AssignmentExpr,
  ArrayLiteralExpr,
  AwaitExpr,
  BinaryExpr,
  CallExpr,
  CastExpr,
  GetExpr,
  GroupingExpr,
  IndexExpr,
  MemberCallExpr,
  RollExpr,
  SpawnExpr,
  StructInitExpr,
  UnaryExpr,
  type Expr,
} from "../frontend/ast/expr";
import {
  ActionDeclStmt,
  BlockStmt,
  ClearStmt,
  ComponentDeclStmt,
  DestroyStmt,
  DrawCircleStmt,
  DrawRectStmt,
  DrawStmt,
  EntityDeclStmt,
  EnumDeclStmt,
  ExpressionStmt,
  ForStmt,
  ImportStmt,
  IfStmt,
  Program,
  PrefabDeclStmt,
  ResourceDeclStmt,
  ReturnStmt,
  SpriteDecl,
  StructDeclStmt,
  SystemDeclStmt,
  TickDeclStmt,
  UseComponentStmt,
  VarDeclStmt,
  WhileStmt,
  WindowDecl,
  type EnumMember,
  type Parameter,
  type Stmt,
  type StructField,
  type TypeParameter,
  type TypeRef,
} from "../frontend/ast/stmt";
import { Scanner } from "../frontend/lexer/scanner";
import type { Token } from "../frontend/lexer/token";
import { Parser, type ParseResult } from "../frontend/parser/parser";
import { SemanticAnalyzer, type AnalyzedProgram } from "../analysis/analyzer";
import { CppGenerator } from "../backend/cpp/generator";
import { BloodGenerator } from "../backend/blood/generator";
import { BytecodeEmitter } from "../backend/bytecode/emitter";
import { getStdlibExportNames, isStdlibModulePath } from "../stdlib";

export interface CompileOptions {
  readonly emitCpp?: boolean;
  readonly emitBlood?: boolean;
  readonly emitBytecode?: boolean;
  readonly checkedMath?: boolean;
  readonly sourcePath?: string;
  readonly isDevMode?: boolean;
}

export interface ModuleUnit {
  readonly path: string;
  readonly tokens: readonly Token[];
  readonly imports: readonly ImportStmt[];
  readonly statements: readonly Stmt[];
  readonly diagnostics: readonly Diagnostic[];
  readonly exportedNames: ReadonlySet<string>;
}

export interface ModuleGraph {
  readonly rootPath: string;
  readonly units: ReadonlyMap<string, ModuleUnit>;
  readonly importTargets: ReadonlyMap<ImportStmt, string>;
  readonly nodeSourcePaths: ReadonlyMap<object, string>;
}

export interface CompilationResult {
  readonly tokens: readonly Token[];
  readonly program: Program;
  readonly diagnostics: readonly Diagnostic[];
  readonly analyzedProgram?: AnalyzedProgram;
  readonly cpp?: string;
  readonly blood?: string;
  readonly bytecode?: Uint8Array;
  readonly moduleGraph?: ModuleGraph | undefined;
}

export interface ParseOnlyResult {
  readonly tokens: readonly Token[];
  readonly program: Program;
  readonly diagnostics: readonly Diagnostic[];
  readonly moduleGraph?: ModuleGraph | undefined;
}

export function parseSource(source: string, options: CompileOptions = {}): ParseOnlyResult {
  if (options.sourcePath === undefined) {
    const scanResult = new Scanner(source).scanTokens();
    const parseResult: ParseResult = new Parser(scanResult.tokens).parse();

    return {
      tokens: scanResult.tokens,
      program: parseResult.program,
      diagnostics: [...scanResult.diagnostics, ...parseResult.diagnostics],
    };
  }

  const diagnostics: Diagnostic[] = [];
  const cache = new Map<string, ModuleUnit>();
  const importTargets = new Map<ImportStmt, string>();
  const nodeSourcePaths = new Map<object, string>();
  const rootPath = resolve(options.sourcePath);
  const rootUnit = loadModule(
    rootPath,
    source,
    cache,
    diagnostics,
    new Set<string>(),
    importTargets,
    nodeSourcePaths,
  );
  const statements: Stmt[] = [];
  const emitted = new Set<string>();
  emitModuleStatements(rootUnit, cache, statements, emitted);

  return {
    tokens: rootUnit.tokens,
    program: new Program(statements),
    diagnostics,
    moduleGraph: {
      rootPath,
      units: new Map(cache),
      importTargets: new Map(importTargets),
      nodeSourcePaths: new Map(nodeSourcePaths),
    },
  };
}

export function compileSource(
  source: string,
  options: CompileOptions = {},
): CompilationResult {
  const parseOnlyResult = parseSource(source, options);
  const syntaxDiagnostics = [...parseOnlyResult.diagnostics];

  if (syntaxDiagnostics.some((diagnostic) => diagnostic.severity === "error")) {
    return {
      tokens: parseOnlyResult.tokens,
      program: parseOnlyResult.program,
      diagnostics: syntaxDiagnostics,
      moduleGraph: parseOnlyResult.moduleGraph,
    };
  }

  const analyzedProgram = new SemanticAnalyzer().analyze(parseOnlyResult.program, {
    moduleGraph: parseOnlyResult.moduleGraph,
  });
  const diagnostics = [...syntaxDiagnostics, ...analyzedProgram.diagnostics];

  if (analyzedProgram.hasErrors()) {
    return {
      tokens: parseOnlyResult.tokens,
      program: parseOnlyResult.program,
      diagnostics,
      analyzedProgram,
      moduleGraph: parseOnlyResult.moduleGraph,
    };
  }

  const cpp = options.emitCpp === true
    ? new CppGenerator({
        ...(options.isDevMode === undefined ? {} : { isDevMode: options.isDevMode }),
        ...(options.checkedMath === undefined ? {} : { checkedMath: options.checkedMath }),
      }).generate(analyzedProgram)
    : undefined;
  const blood = options.emitBlood === true
    ? new BloodGenerator().generate(analyzedProgram)
    : undefined;
  const bytecode = options.emitBytecode === true
    ? new BytecodeEmitter().emit(analyzedProgram)
    : undefined;

  return {
    tokens: parseOnlyResult.tokens,
    program: parseOnlyResult.program,
    diagnostics,
    analyzedProgram,
    ...(cpp === undefined ? {} : { cpp }),
    ...(blood === undefined ? {} : { blood }),
    ...(bytecode === undefined ? {} : { bytecode }),
    moduleGraph: parseOnlyResult.moduleGraph,
  };
}

function loadModule(
  modulePath: string,
  source: string | undefined,
  cache: Map<string, ModuleUnit>,
  diagnostics: Diagnostic[],
  visiting: Set<string>,
  importTargets: Map<ImportStmt, string>,
  nodeSourcePaths: Map<object, string>,
): ModuleUnit {
  const resolvedPath = isStdlibModulePath(modulePath) ? modulePath : resolve(modulePath);
  const cached = cache.get(resolvedPath);

  if (cached !== undefined) {
    return cached;
  }

  if (isStdlibModulePath(resolvedPath)) {
    const exportedNames = getStdlibExportNames(resolvedPath) ?? new Set<string>();
    const stdlibUnit: ModuleUnit = {
      path: resolvedPath,
      tokens: [],
      imports: [],
      statements: [],
      diagnostics: [],
      exportedNames,
    };
    cache.set(resolvedPath, stdlibUnit);
    return stdlibUnit;
  }

  if (visiting.has(resolvedPath)) {
    const circular: ModuleUnit = {
      path: resolvedPath,
      tokens: [],
      imports: [],
      statements: [],
      diagnostics: [],
      exportedNames: new Set<string>(),
    };
    diagnostics.push({
      source: "parser",
      severity: "error",
      filePath: resolvedPath,
      line: 1,
      column: 1,
      message: `Circular import detected for '${resolvedPath}'.`,
    });
    cache.set(resolvedPath, circular);
    return circular;
  }

  const moduleSource = source ?? readModuleSource(resolvedPath, diagnostics);
  const scanResult = new Scanner(moduleSource).scanTokens();
  const parseResult: ParseResult = new Parser(scanResult.tokens).parse();
  const imports = parseResult.program.statements.filter(
    (statement): statement is ImportStmt => statement instanceof ImportStmt,
  );
  const statements = parseResult.program.statements.filter(
    (statement): statement is Stmt => !(statement instanceof ImportStmt),
  );
  indexNodeSourcePaths(parseResult.program.statements, resolvedPath, nodeSourcePaths);

  const unit: ModuleUnit = {
    path: resolvedPath,
    tokens: scanResult.tokens,
    imports,
    statements,
    diagnostics: [
      ...attachFilePath(scanResult.diagnostics, resolvedPath),
      ...attachFilePath(parseResult.diagnostics, resolvedPath),
    ],
    exportedNames: collectExportedNames(statements),
  };

  cache.set(resolvedPath, unit);
  diagnostics.push(...unit.diagnostics);
  visiting.add(resolvedPath);

  for (const importStatement of imports) {
    const importedPath = resolveImportPath(resolvedPath, String(importStatement.path.literal));
    importTargets.set(importStatement, importedPath);
    const importedUnit = loadModule(
      importedPath,
      undefined,
      cache,
      diagnostics,
      visiting,
      importTargets,
      nodeSourcePaths,
    );

    for (const specifier of importStatement.specifiers) {
      if (!importedUnit.exportedNames.has(specifier.name.lexeme)) {
        diagnostics.push({
          source: "parser",
          severity: "error",
          filePath: resolvedPath,
          line: specifier.name.line,
          column: specifier.name.column,
          message: `Module '${importedPath}' does not export '${specifier.name.lexeme}'.`,
        });
      }
    }
  }

  visiting.delete(resolvedPath);
  return unit;
}

function emitModuleStatements(
  unit: ModuleUnit,
  cache: ReadonlyMap<string, ModuleUnit>,
  target: Stmt[],
  emitted: Set<string>,
): void {
  if (emitted.has(unit.path)) {
    return;
  }

  emitted.add(unit.path);

  for (const importStatement of unit.imports) {
    const importedPath = resolveImportPath(unit.path, String(importStatement.path.literal));
    const importedUnit = cache.get(importedPath);

    if (importedUnit !== undefined) {
      emitModuleStatements(importedUnit, cache, target, emitted);
    }
  }

  target.push(...unit.statements);
}

function resolveImportPath(fromModulePath: string, importPath: string): string {
  if (isStdlibModulePath(importPath)) {
    return importPath;
  }

  return resolve(dirname(fromModulePath), importPath);
}

function collectExportedNames(statements: readonly Stmt[]): ReadonlySet<string> {
  const names = new Set<string>();

  for (const statement of statements) {
    if (
      (statement instanceof ActionDeclStmt ||
        statement instanceof ComponentDeclStmt ||
        statement instanceof EntityDeclStmt ||
        statement instanceof EnumDeclStmt ||
        statement instanceof PrefabDeclStmt ||
        statement instanceof ResourceDeclStmt ||
        statement instanceof StructDeclStmt ||
        statement instanceof SystemDeclStmt) &&
      statement.isExported
    ) {
      names.add(statement.name.lexeme);
    }
  }

  return names;
}

function attachFilePath(
  diagnostics: readonly Diagnostic[],
  filePath: string,
): readonly Diagnostic[] {
  return diagnostics.map((diagnostic) => ({
    ...diagnostic,
    filePath: diagnostic.filePath ?? filePath,
  }));
}

function readModuleSource(modulePath: string, diagnostics: Diagnostic[]): string {
  try {
    return readFileSync(modulePath, "utf8");
  } catch {
    diagnostics.push({
      source: "parser",
      severity: "error",
      filePath: modulePath,
      line: 1,
      column: 1,
      message: `Unable to read imported module '${modulePath}'.`,
    });
    return "";
  }
}

function indexNodeSourcePaths(
  statements: readonly Stmt[],
  modulePath: string,
  target: Map<object, string>,
): void {
  const visitTypeRef = (typeRef: TypeRef | undefined): void => {
    if (typeRef === undefined) {
      return;
    }

    target.set(typeRef, modulePath);
    typeRef.typeArguments.forEach(visitTypeRef);
  };

  const visitParameter = (parameter: Parameter): void => {
    target.set(parameter, modulePath);
    visitTypeRef(parameter.type);
  };

  const visitTypeParameter = (parameter: TypeParameter): void => {
    target.set(parameter, modulePath);
  };

  const visitStructField = (field: StructField): void => {
    target.set(field, modulePath);
    visitTypeRef(field.type);
  };

  const visitEnumMember = (member: EnumMember): void => {
    target.set(member, modulePath);
  };

  const visitExpression = (expression: Expr): void => {
    target.set(expression, modulePath);

    if (expression instanceof ArrayLiteralExpr) {
      expression.elements.forEach(visitExpression);
      return;
    }

    if (expression instanceof AssignmentExpr) {
      visitExpression(expression.target);
      visitExpression(expression.value);
      return;
    }

    if (expression instanceof BinaryExpr) {
      visitExpression(expression.left);
      visitExpression(expression.right);
      return;
    }

    if (expression instanceof CallExpr) {
      visitExpression(expression.callee);
      expression.args.forEach(visitExpression);
      expression.typeArguments.forEach(visitTypeRef);
      return;
    }

    if (expression instanceof AwaitExpr) {
      visitExpression(expression.expression);
      return;
    }

    if (expression instanceof CastExpr) {
      visitExpression(expression.expression);
      visitTypeRef(expression.targetType);
      return;
    }

    if (expression instanceof GetExpr) {
      visitExpression(expression.object);
      return;
    }

    if (expression instanceof GroupingExpr) {
      visitExpression(expression.expression);
      return;
    }

    if (expression instanceof IndexExpr) {
      visitExpression(expression.callee);
      visitExpression(expression.index);
      return;
    }

    if (expression instanceof MemberCallExpr) {
      visitExpression(expression.object);
      expression.args.forEach(visitExpression);
      return;
    }

    if (expression instanceof RollExpr) {
      visitExpression(expression.min);
      visitExpression(expression.max);
      return;
    }

    if (expression instanceof SpawnExpr) {
      visitTypeRef(expression.entityType);
      expression.args.forEach(visitExpression);
      return;
    }

    if (expression instanceof StructInitExpr) {
      expression.properties.forEach((property) => {
        target.set(property, modulePath);
        visitExpression(property.value);
      });
      return;
    }

    if (expression instanceof UnaryExpr) {
      visitExpression(expression.right);
    }
  };

  const visitStatement = (statement: Stmt): void => {
    target.set(statement, modulePath);

    if (statement instanceof ActionDeclStmt || statement instanceof TickDeclStmt) {
      statement.parameters.forEach(visitParameter);
      visitTypeRef(statement.returnType);
      visitStatement(statement.body);
      return;
    }

    if (statement instanceof BlockStmt) {
      statement.statements.forEach(visitStatement);
      return;
    }

    if (statement instanceof ComponentDeclStmt) {
      statement.fields.forEach(visitStatement);
      return;
    }

    if (statement instanceof DestroyStmt) {
      visitExpression(statement.target);
      return;
    }

    if (statement instanceof DrawCircleStmt) {
      visitExpression(statement.x);
      visitExpression(statement.y);
      visitExpression(statement.radius);
      if (statement.colorExpr !== undefined) {
        visitExpression(statement.colorExpr);
      }
      return;
    }

    if (statement instanceof DrawRectStmt) {
      visitExpression(statement.x);
      visitExpression(statement.y);
      visitExpression(statement.width);
      visitExpression(statement.height);
      if (statement.colorExpr !== undefined) {
        visitExpression(statement.colorExpr);
      }
      return;
    }

    if (statement instanceof DrawStmt) {
      visitExpression(statement.x);
      visitExpression(statement.y);
      return;
    }

    if (statement instanceof EntityDeclStmt) {
      statement.typeParameters.forEach(visitTypeParameter);
      statement.members.forEach(visitStatement);
      return;
    }

    if (statement instanceof EnumDeclStmt) {
      statement.members.forEach(visitEnumMember);
      return;
    }

    if (statement instanceof ExpressionStmt) {
      visitExpression(statement.expression);
      return;
    }

    if (statement instanceof ForStmt) {
      visitExpression(statement.iterable);
      visitStatement(statement.body);
      return;
    }

    if (statement instanceof IfStmt) {
      visitExpression(statement.condition);
      visitStatement(statement.thenBranch);

      if (statement.elseBranch !== undefined) {
        visitStatement(statement.elseBranch);
      }
      return;
    }

    if (statement instanceof ImportStmt) {
      statement.specifiers.forEach((specifier) => target.set(specifier, modulePath));
      return;
    }

    if (statement instanceof ResourceDeclStmt || statement instanceof SystemDeclStmt) {
      statement.members.forEach(visitStatement);
      return;
    }

    if (statement instanceof ReturnStmt) {
      if (statement.value !== undefined) {
        visitExpression(statement.value);
      }
      return;
    }

    if (statement instanceof StructDeclStmt) {
      statement.typeParameters.forEach(visitTypeParameter);
      statement.fields.forEach(visitStructField);
      return;
    }

    if (statement instanceof PrefabDeclStmt) {
      visitTypeRef(statement.entityType);
      statement.properties.forEach((property) => {
        target.set(property, modulePath);
        visitExpression(property.value);
      });
      return;
    }

    if (statement instanceof VarDeclStmt) {
      visitTypeRef(statement.declaredType);
      visitExpression(statement.initializer);
      return;
    }

    if (statement instanceof WhileStmt) {
      visitExpression(statement.condition);
      visitStatement(statement.body);
      return;
    }

    if (statement instanceof WindowDecl) {
      visitExpression(statement.width);
      visitExpression(statement.height);
      return;
    }

    if (
      statement instanceof ClearStmt ||
      statement instanceof SpriteDecl ||
      statement instanceof UseComponentStmt
    ) {
      return;
    }
  };

  statements.forEach(visitStatement);
}
