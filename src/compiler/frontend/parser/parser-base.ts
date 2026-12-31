import { DiagnosticBag, type Diagnostic } from "../../common/diagnostics";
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
  LiteralExpr,
  MemberCallExpr,
  RollExpr,
  SpawnExpr,
  StructInitExpr,
  UnaryExpr,
  VariableExpr,
  type AssignmentTarget,
  type Expr,
} from "../ast/expr";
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
  PrefabDeclStmt,
  Program,
  ResourceDeclStmt,
  ReturnStmt,
  SpriteDecl,
  StructDeclStmt,
  SystemDeclStmt,
  TickDeclStmt,
  TypeRef,
  UseComponentStmt,
  VarDeclStmt,
  WhileStmt,
  WindowDecl,
  type EnumMember,
  type EntityMemberStmt,
  type Parameter,
  type ResourceMemberStmt,
  type Stmt,
  type StructField,
  type SystemMemberStmt,
  type TypeParameter,
} from "../ast/stmt";
import {
  KeywordTokenKind,
  LiteralTokenKind,
  OperatorTokenKind,
  PunctuationTokenKind,
  SeparatorTokenKind,
  SpecialTokenKind,
  type Token,
  type TokenKind,
} from "../lexer/token";

export class ParseAbort extends Error {}

export interface ParseResult {
  readonly program: Program;
  readonly diagnostics: readonly Diagnostic[];
}

export abstract class ParserBase {
  protected current = 0;

  constructor(
    protected readonly tokens: readonly Token[],
    protected readonly diagnostics: DiagnosticBag = new DiagnosticBag(),
  ) {}

  protected parseTypeParameters(): readonly TypeParameter[] {
    if (!this.match(OperatorTokenKind.LESS)) {
      return [];
    }

    const parameters = this.parseSeparatedList(OperatorTokenKind.GREATER, () => {
      const name = this.consume(
        SpecialTokenKind.IDENTIFIER,
        "Expected a type parameter name.",
      );
      return { name };
    });
    this.consume(OperatorTokenKind.GREATER, "Expected '>' after the type parameter list.");
    return parameters;
  }

  protected parseTypeRef(message: string): TypeRef {
    const name = this.consumeTypeName(message);
    const hasTypeArguments = this.match(OperatorTokenKind.LESS);
    const typeArguments = hasTypeArguments
      ? this.parseSeparatedList(OperatorTokenKind.GREATER, () =>
        this.parseTypeRef("Expected a type argument."),
      )
      : [];

    if (hasTypeArguments) {
      this.consume(OperatorTokenKind.GREATER, "Expected '>' after the type arguments.");
    }

    let arrayDepth = 0;

    while (this.match(PunctuationTokenKind.LEFT_BRACKET)) {
      this.consume(PunctuationTokenKind.RIGHT_BRACKET, "Expected ']' after '[' in the type.");
      arrayDepth += 1;
    }

    const nullable = this.match(PunctuationTokenKind.QUESTION);
    return new TypeRef(name, typeArguments, arrayDepth, nullable);
  }


  protected synchronize(): void {
    this.advance();

    while (!this.isAtEnd()) {
      if (
        this.previous().kind === SeparatorTokenKind.NEWLINE ||
        this.previous().kind === PunctuationTokenKind.SEMICOLON ||
        this.peek().kind === PunctuationTokenKind.RIGHT_BRACE
      ) {
        return;
      }

      switch (this.peek().kind) {
        case KeywordTokenKind.ENTITY:
        case KeywordTokenKind.PREFAB:
        case KeywordTokenKind.COMPONENT:
        case KeywordTokenKind.SYSTEM:
        case KeywordTokenKind.RESOURCE:
        case KeywordTokenKind.STRUCT:
        case KeywordTokenKind.ASYNC:
        case KeywordTokenKind.FN:
        case KeywordTokenKind.LET:
        case KeywordTokenKind.CONST:
        case KeywordTokenKind.MUT:
        case KeywordTokenKind.REF:
        case KeywordTokenKind.IF:
        case KeywordTokenKind.WHILE:
        case KeywordTokenKind.FOR:
        case KeywordTokenKind.RETURN:
        case KeywordTokenKind.TICK:
        case KeywordTokenKind.SPAWN:
        case KeywordTokenKind.DESTROY:
        case KeywordTokenKind.WINDOW:
        case KeywordTokenKind.SPRITE:
        case KeywordTokenKind.DRAW:
        case KeywordTokenKind.DRAW_RECT:
        case KeywordTokenKind.DRAW_CIRCLE:
        case KeywordTokenKind.CLEAR:
        case KeywordTokenKind.AWAIT:
          return;
        default:
          this.advance();
      }
    }
  }

  protected skipSeparators(): void {
    while (this.match(SeparatorTokenKind.NEWLINE, PunctuationTokenKind.SEMICOLON)) {
      continue;
    }
  }

  protected consumeListComma(message: string): void {
    this.skipSeparators();
    this.consume(PunctuationTokenKind.COMMA, message);
    this.skipSeparators();
  }

  protected parseSeparatedList<T>(
    closingKind: TokenKind,
    parseItem: () => T,
  ): T[] {
    const items: T[] = [];
    this.skipSeparators();

    while (!this.check(closingKind) && !this.isAtEnd()) {
      items.push(parseItem());
      this.skipSeparators();

      if (!this.match(PunctuationTokenKind.COMMA)) {
        break;
      }

      this.skipSeparators();

      if (this.check(closingKind)) {
        break;
      }
    }

    this.skipSeparators();
    return items;
  }

  protected parseCallTypeArguments(): readonly TypeRef[] {
    this.consume(OperatorTokenKind.LESS, "Expected '<' before the generic call type arguments.");
    const typeArguments = this.parseSeparatedList(OperatorTokenKind.GREATER, () =>
      this.parseTypeRef("Expected a generic call type argument."),
    );
    this.consume(OperatorTokenKind.GREATER, "Expected '>' after the generic call type arguments.");
    return typeArguments;
  }

  protected isGenericCallAhead(): boolean {
    if (!this.check(OperatorTokenKind.LESS)) {
      return false;
    }

    let depth = 0;
    let index = this.current;

    while (index < this.tokens.length) {
      const token = this.tokens[index];

      if (token === undefined) {
        return false;
      }

      if (token.kind === SeparatorTokenKind.NEWLINE) {
        index += 1;
        continue;
      }

      if (token.kind === OperatorTokenKind.LESS) {
        depth += 1;
      } else if (token.kind === OperatorTokenKind.GREATER) {
        depth -= 1;

        if (depth === 0) {
          index += 1;

          while (this.tokens[index]?.kind === SeparatorTokenKind.NEWLINE) {
            index += 1;
          }

          return this.tokens[index]?.kind === PunctuationTokenKind.LEFT_PAREN;
        }
      }

      index += 1;
    }

    return false;
  }

  protected isLikelyTypeName(name: string): boolean {
    const firstCharacter = name[0];
    return firstCharacter !== undefined && firstCharacter >= "A" && firstCharacter <= "Z";
  }

  protected matchKeyword(...kinds: readonly KeywordTokenKind[]): boolean {
    return this.match(...kinds);
  }

  protected match(...kinds: readonly TokenKind[]): boolean {
    for (const kind of kinds) {
      if (this.check(kind)) {
        this.advance();
        return true;
      }
    }

    return false;
  }

  protected consume(kind: TokenKind, message: string): Token {
    if (this.check(kind)) {
      return this.advance();
    }

    throw this.error(this.peek(), message);
  }

  protected check(kind: TokenKind): boolean {
    if (this.isAtEnd()) {
      return kind === SpecialTokenKind.EOF;
    }

    return this.peek().kind === kind;
  }

  protected advance(): Token {
    if (!this.isAtEnd()) {
      this.current += 1;
    }

    return this.previous();
  }

  protected isAtEnd(): boolean {
    return this.peek().kind === SpecialTokenKind.EOF;
  }

  protected peek(): Token {
    return this.tokens[this.current] ?? this.tokens[this.tokens.length - 1]!;
  }

  protected previous(): Token {
    return this.tokens[this.current - 1] ?? this.tokens[0]!;
  }

  protected peekOffset(offset: number): Token | undefined {
    return this.tokens[this.current + offset];
  }

  protected consumeTypeName(message: string): Token {
    if (this.match(SpecialTokenKind.IDENTIFIER, KeywordTokenKind.COLOR)) {
      return this.previous();
    }

    throw this.error(this.peek(), message);
  }

  protected consumeTerminator(message: string): void {
    if (this.match(SeparatorTokenKind.NEWLINE, PunctuationTokenKind.SEMICOLON)) {
      this.skipSeparators();
      return;
    }

    if (this.isStatementBoundary()) {
      return;
    }

    throw this.error(this.peek(), message);
  }

  protected isStatementBoundary(): boolean {
    return (
      this.check(SeparatorTokenKind.NEWLINE) ||
      this.check(PunctuationTokenKind.SEMICOLON) ||
      this.check(PunctuationTokenKind.RIGHT_BRACE) ||
      this.check(SpecialTokenKind.EOF)
    );
  }

  protected error(token: Token, message: string): ParseAbort {
    this.diagnostics.report("parser", token.line, token.column, message);
    return new ParseAbort(message);
  }

}
