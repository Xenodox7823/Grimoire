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
  BreakStmt,
  ClearStmt,
  ComponentDeclStmt,
  ContinueStmt,
  DeferStmt,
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
  MatchStmt,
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
  type MatchArm,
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
import { ParseAbort, type ParseResult } from "./parser-base";
import { ExpressionParser } from "./parser-expressions";

export { type ParseResult } from "./parser-base";

export class Parser extends ExpressionParser {
  public parse(): ParseResult {
    const statements: Stmt[] = [];

    this.skipSeparators();

    while (!this.isAtEnd()) {
      const statement = this.parseTopLevelDeclaration();

      if (statement !== null) {
        statements.push(statement);
      }

      this.skipSeparators();
    }

    return {
      program: new Program(statements),
      diagnostics: this.diagnostics.all(),
    };
  }

  private parseTopLevelDeclaration(): Stmt | null {
    try {
      const exportKeyword = this.matchKeyword(KeywordTokenKind.EXPORT)
        ? this.previous()
        : undefined;

      if (this.matchKeyword(KeywordTokenKind.IMPORT)) {
        if (exportKeyword !== undefined) {
          throw this.error(exportKeyword, "Import statements cannot be exported.");
        }
        return this.parseImportDeclaration(this.previous());
      }

      if (this.matchKeyword(KeywordTokenKind.ENTITY)) {
        return this.parseEntityDeclaration(this.previous(), exportKeyword);
      }

      if (this.matchKeyword(KeywordTokenKind.PREFAB)) {
        return this.parsePrefabDeclaration(this.previous(), exportKeyword);
      }

      if (this.matchKeyword(KeywordTokenKind.COMPONENT)) {
        return this.parseComponentDeclaration(this.previous(), exportKeyword);
      }

      if (this.matchKeyword(KeywordTokenKind.SYSTEM)) {
        return this.parseSystemDeclaration(this.previous(), exportKeyword);
      }

      if (this.matchKeyword(KeywordTokenKind.RESOURCE)) {
        return this.parseResourceDeclaration(this.previous(), exportKeyword);
      }

      if (this.matchKeyword(KeywordTokenKind.ENUM)) {
        return this.parseEnumDeclaration(this.previous(), exportKeyword);
      }

      if (this.matchKeyword(KeywordTokenKind.STRUCT)) {
        return this.parseStructDeclaration(this.previous(), exportKeyword);
      }

      if (this.matchKeyword(KeywordTokenKind.FN)) {
        return this.parseActionDeclaration(this.previous(), exportKeyword);
      }

      if (this.matchKeyword(KeywordTokenKind.ASYNC)) {
        const asyncKeyword = this.previous();
        const fnKeyword = this.consume(
          KeywordTokenKind.FN,
          "Expected 'fn' after 'async'.",
        );
        return this.parseActionDeclaration(fnKeyword, exportKeyword, asyncKeyword);
      }

      if (
        this.matchKeyword(
          KeywordTokenKind.LET,
          KeywordTokenKind.MUT,
          KeywordTokenKind.CONST,
          KeywordTokenKind.REF,
        )
      ) {
        if (exportKeyword !== undefined) {
          throw this.error(
            exportKeyword,
            "Only top-level types, prefabs, resources, systems, and actions can be exported.",
          );
        }
        return this.parseVariableDeclaration(this.previous());
      }

      if (exportKeyword !== undefined) {
        throw this.error(
          exportKeyword,
          "Only top-level types, prefabs, resources, systems, and actions can be exported.",
        );
      }

      return this.parseStatement();
    } catch (error) {
      if (error instanceof ParseAbort) {
        this.synchronize();
        return null;
      }

      throw error;
    }
  }

  private parseBlockItem(): Stmt | null {
    try {
      if (
        this.matchKeyword(
          KeywordTokenKind.LET,
          KeywordTokenKind.MUT,
          KeywordTokenKind.CONST,
          KeywordTokenKind.REF,
        )
      ) {
        return this.parseVariableDeclaration(this.previous());
      }

      return this.parseStatement();
    } catch (error) {
      if (error instanceof ParseAbort) {
        this.synchronize();
        return null;
      }

      throw error;
    }
  }

  private parseImportDeclaration(keyword: Token): ImportStmt {
    this.consume(
      PunctuationTokenKind.LEFT_BRACE,
      "Expected '{' after 'import'.",
    );
    const specifiers = this.parseSeparatedList(PunctuationTokenKind.RIGHT_BRACE, () => {
      const name = this.consume(
        SpecialTokenKind.IDENTIFIER,
        "Expected an imported declaration name.",
      );
      return { name };
    });

    this.consume(
      PunctuationTokenKind.RIGHT_BRACE,
      "Expected '}' after the import list.",
    );
    const fromKeyword = this.consume(
      KeywordTokenKind.FROM,
      "Expected 'from' after the import list.",
    );
    const path = this.consume(
      LiteralTokenKind.STRING,
      "Expected a string module path after 'from'.",
    );
    this.consumeTerminator("Expected a newline after the import statement.");
    return new ImportStmt(keyword, specifiers, fromKeyword, path);
  }

  private parseEntityDeclaration(keyword: Token, exportKeyword?: Token): EntityDeclStmt {
    const name = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected an entity name after 'entity'.",
    );
    const typeParameters = this.parseTypeParameters();
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.LEFT_BRACE,
      "Expected '{' after the entity name.",
    );

    const members: EntityMemberStmt[] = [];
    this.skipSeparators();

    while (!this.check(PunctuationTokenKind.RIGHT_BRACE) && !this.isAtEnd()) {
      const member = this.parseEntityMember();

      if (member !== null) {
        members.push(member);
      }

      this.skipSeparators();
    }

    this.consume(PunctuationTokenKind.RIGHT_BRACE, "Expected '}' after the entity body.");
    return new EntityDeclStmt(keyword, name, typeParameters, members, exportKeyword);
  }

  private parsePrefabDeclaration(keyword: Token, exportKeyword?: Token): PrefabDeclStmt {
    const name = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected a prefab name after 'prefab'.",
    );
    this.consume(PunctuationTokenKind.COLON, "Expected ':' after the prefab name.");
    const entityType = this.parseTypeRef("Expected an entity type after ':'.");
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.LEFT_BRACE,
      "Expected '{' after the prefab target type.",
    );

    const properties: Array<{ name: Token; value: Expr }> = [];
    this.skipSeparators();

    while (!this.check(PunctuationTokenKind.RIGHT_BRACE) && !this.isAtEnd()) {
      this.skipSeparators();

      if (this.check(PunctuationTokenKind.RIGHT_BRACE)) {
        break;
      }

      const propertyName = this.consume(
        SpecialTokenKind.IDENTIFIER,
        "Expected a field name inside the prefab body.",
      );
      this.consume(PunctuationTokenKind.COLON, "Expected ':' after the prefab field name.");
      const value = this.parseExpression();
      properties.push({ name: propertyName, value });
      this.skipSeparators();

      if (this.match(PunctuationTokenKind.COMMA)) {
        this.skipSeparators();
        continue;
      }

      if (!this.check(PunctuationTokenKind.RIGHT_BRACE)) {
        this.consumeTerminator("Expected a comma or newline after the prefab field.");
      }
    }

    this.consume(PunctuationTokenKind.RIGHT_BRACE, "Expected '}' after the prefab body.");
    return new PrefabDeclStmt(keyword, name, entityType, properties, exportKeyword);
  }

  private parseEntityMember(): EntityMemberStmt | null {
    try {
      if (this.matchKeyword(KeywordTokenKind.USE)) {
        return this.parseUseComponentStatement(this.previous());
      }

      if (
        this.matchKeyword(
          KeywordTokenKind.LET,
          KeywordTokenKind.MUT,
          KeywordTokenKind.CONST,
          KeywordTokenKind.REF,
        )
      ) {
        return this.parseVariableDeclaration(this.previous());
      }

      if (this.matchKeyword(KeywordTokenKind.FN)) {
        return this.parseActionDeclaration(this.previous());
      }

      if (this.matchKeyword(KeywordTokenKind.ASYNC)) {
        const asyncKeyword = this.previous();
        const fnKeyword = this.consume(
          KeywordTokenKind.FN,
          "Expected 'fn' after 'async'.",
        );
        return this.parseActionDeclaration(fnKeyword, undefined, asyncKeyword);
      }

      if (this.matchKeyword(KeywordTokenKind.TICK)) {
        return this.parseTickDeclaration(this.previous());
      }

      throw this.error(
        this.peek(),
        "Entities only allow fields, fn actions, and tick event handlers.",
      );
    } catch (error) {
      if (error instanceof ParseAbort) {
        this.synchronize();
        return null;
      }

      throw error;
    }
  }

  private parseUseComponentStatement(keyword: Token): UseComponentStmt {
    const componentName = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected a component name after 'use'.",
    );
    this.consumeTerminator("Expected a newline after the component use statement.");
    return new UseComponentStmt(keyword, componentName);
  }

  private parseComponentDeclaration(keyword: Token, exportKeyword?: Token): ComponentDeclStmt {
    const name = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected a component name after 'component'.",
    );
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.LEFT_BRACE,
      "Expected '{' after the component name.",
    );

    const fields: VarDeclStmt[] = [];
    this.skipSeparators();

    while (!this.check(PunctuationTokenKind.RIGHT_BRACE) && !this.isAtEnd()) {
      try {
        if (
          !this.matchKeyword(
            KeywordTokenKind.LET,
            KeywordTokenKind.MUT,
            KeywordTokenKind.CONST,
            KeywordTokenKind.REF,
          )
        ) {
          throw this.error(this.peek(), "Components only allow let/mut/const/ref field declarations.");
        }

        fields.push(this.parseVariableDeclaration(this.previous()));
      } catch (error) {
        if (error instanceof ParseAbort) {
          this.synchronize();
        } else {
          throw error;
        }
      }

      this.skipSeparators();
    }

    this.consume(
      PunctuationTokenKind.RIGHT_BRACE,
      "Expected '}' after the component body.",
    );

    return new ComponentDeclStmt(keyword, name, fields, exportKeyword);
  }

  private parseSystemDeclaration(keyword: Token, exportKeyword?: Token): SystemDeclStmt {
    const name = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected a system name after 'system'.",
    );
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.LEFT_BRACE,
      "Expected '{' after the system name.",
    );

    const members: SystemMemberStmt[] = [];
    this.skipSeparators();

    while (!this.check(PunctuationTokenKind.RIGHT_BRACE) && !this.isAtEnd()) {
      const member = this.parseSystemMember();

      if (member !== null) {
        members.push(member);
      }

      this.skipSeparators();
    }

    this.consume(PunctuationTokenKind.RIGHT_BRACE, "Expected '}' after the system body.");
    return new SystemDeclStmt(keyword, name, members, exportKeyword);
  }

  private parseSystemMember(): SystemMemberStmt | null {
    try {
      if (
        this.matchKeyword(
          KeywordTokenKind.LET,
          KeywordTokenKind.MUT,
          KeywordTokenKind.CONST,
          KeywordTokenKind.REF,
        )
      ) {
        return this.parseVariableDeclaration(this.previous());
      }

      if (this.matchKeyword(KeywordTokenKind.FN)) {
        return this.parseActionDeclaration(this.previous());
      }

      if (this.matchKeyword(KeywordTokenKind.ASYNC)) {
        const asyncKeyword = this.previous();
        const fnKeyword = this.consume(
          KeywordTokenKind.FN,
          "Expected 'fn' after 'async'.",
        );
        return this.parseActionDeclaration(fnKeyword, undefined, asyncKeyword);
      }

      if (this.matchKeyword(KeywordTokenKind.TICK)) {
        return this.parseTickDeclaration(this.previous());
      }

      throw this.error(
        this.peek(),
        "Systems only allow fields, fn actions, and tick event handlers.",
      );
    } catch (error) {
      if (error instanceof ParseAbort) {
        this.synchronize();
        return null;
      }

      throw error;
    }
  }

  private parseResourceDeclaration(keyword: Token, exportKeyword?: Token): ResourceDeclStmt {
    const name = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected a resource name after 'resource'.",
    );
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.LEFT_BRACE,
      "Expected '{' after the resource name.",
    );

    const members: ResourceMemberStmt[] = [];
    this.skipSeparators();

    while (!this.check(PunctuationTokenKind.RIGHT_BRACE) && !this.isAtEnd()) {
      const member = this.parseResourceMember();

      if (member !== null) {
        members.push(member);
      }

      this.skipSeparators();
    }

    this.consume(PunctuationTokenKind.RIGHT_BRACE, "Expected '}' after the resource body.");
    return new ResourceDeclStmt(keyword, name, members, exportKeyword);
  }

  private parseEnumDeclaration(keyword: Token, exportKeyword?: Token): EnumDeclStmt {
    const name = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected an enum name after 'enum'.",
    );
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.LEFT_BRACE,
      "Expected '{' after the enum name.",
    );

    const members: EnumMember[] = [];
    this.skipSeparators();

    while (!this.check(PunctuationTokenKind.RIGHT_BRACE) && !this.isAtEnd()) {
      this.skipSeparators();

      if (this.check(PunctuationTokenKind.RIGHT_BRACE)) {
        break;
      }

      const memberName = this.consume(
        SpecialTokenKind.IDENTIFIER,
        "Expected an enum member name.",
      );
      members.push({ name: memberName });
      this.skipSeparators();

      if (this.match(PunctuationTokenKind.COMMA)) {
        this.skipSeparators();
        continue;
      }

      if (!this.check(PunctuationTokenKind.RIGHT_BRACE)) {
        this.consumeTerminator("Expected a comma or newline after the enum member.");
      }
    }

    this.consume(PunctuationTokenKind.RIGHT_BRACE, "Expected '}' after the enum body.");
    return new EnumDeclStmt(keyword, name, members, exportKeyword);
  }

  private parseResourceMember(): ResourceMemberStmt | null {
    try {
      if (
        this.matchKeyword(
          KeywordTokenKind.LET,
          KeywordTokenKind.MUT,
          KeywordTokenKind.CONST,
          KeywordTokenKind.REF,
        )
      ) {
        return this.parseVariableDeclaration(this.previous());
      }

      if (this.matchKeyword(KeywordTokenKind.FN)) {
        return this.parseActionDeclaration(this.previous());
      }

      if (this.matchKeyword(KeywordTokenKind.ASYNC)) {
        const asyncKeyword = this.previous();
        const fnKeyword = this.consume(
          KeywordTokenKind.FN,
          "Expected 'fn' after 'async'.",
        );
        return this.parseActionDeclaration(fnKeyword, undefined, asyncKeyword);
      }

      throw this.error(this.peek(), "Resources only allow fields and fn actions.");
    } catch (error) {
      if (error instanceof ParseAbort) {
        this.synchronize();
        return null;
      }

      throw error;
    }
  }

  private parseActionDeclaration(
    keyword: Token,
    exportKeyword?: Token,
    asyncKeyword?: Token,
  ): ActionDeclStmt {
    const name = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected an action name after 'fn'.",
    );
    const parameters = this.parseParameters();
    const returnType = this.match(PunctuationTokenKind.COLON)
      ? this.parseTypeRef("Expected a return type after ':'.")
      : undefined;
    this.skipSeparators();
    const body = this.parseBraceBlock("Expected '{' before the action body.");
    return new ActionDeclStmt(
      keyword,
      name,
      parameters,
      body,
      returnType,
      exportKeyword,
      asyncKeyword,
    );
  }

  private parseTickDeclaration(keyword: Token): TickDeclStmt {
    const parameters = this.check(PunctuationTokenKind.LEFT_PAREN) ? this.parseParameters() : [];
    const returnType = this.match(PunctuationTokenKind.COLON)
      ? this.parseTypeRef("Expected a tick return type after ':'.")
      : undefined;
    this.skipSeparators();
    const body = this.parseBraceBlock("Expected '{' before the tick body.");
    return new TickDeclStmt(keyword, parameters, body, returnType);
  }

  private parseParameters(): readonly Parameter[] {
    this.consume(PunctuationTokenKind.LEFT_PAREN, "Expected '(' before the parameter list.");
    const parameters = this.parseSeparatedList(PunctuationTokenKind.RIGHT_PAREN, () => {
      const name = this.consume(
        SpecialTokenKind.IDENTIFIER,
        "Expected a parameter name.",
      );
      this.consume(PunctuationTokenKind.COLON, "Expected ':' after the parameter name.");
      const type = this.parseTypeRef("Expected a parameter type.");
      return { name, type };
    });
    this.consume(PunctuationTokenKind.RIGHT_PAREN, "Expected ')' after the parameter list.");
    return parameters;
  }


  private parseVariableDeclaration(keyword: Token): VarDeclStmt {
    const name = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected a variable name after the binding keyword.",
    );
    const declaredType = this.match(PunctuationTokenKind.COLON)
      ? this.parseTypeRef("Expected a type after ':'.")
      : undefined;

    this.consume(OperatorTokenKind.ASSIGN, "Expected '=' after the variable name.");
    const initializer = this.parseExpression();
    this.consumeTerminator("Expected a newline after the variable declaration.");

    return new VarDeclStmt(
      keyword.kind === KeywordTokenKind.MUT
        ? "mut"
        : keyword.kind === KeywordTokenKind.CONST
          ? "const"
          : keyword.kind === KeywordTokenKind.REF
            ? "ref"
            : "let",
      keyword,
      name,
      initializer,
      declaredType,
    );
  }

  private parseStatement(): Stmt {
    if (this.match(PunctuationTokenKind.LEFT_BRACE)) {
      return this.finishBlock(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.IF)) {
      return this.parseIfStatement(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.WHILE)) {
      return this.parseWhileStatement(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.FOR)) {
      return this.parseForStatement(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.BREAK)) {
      const keyword = this.previous();
      this.consumeTerminator("Expected a newline or ';' after 'break'.");
      return new BreakStmt(keyword);
    }

    if (this.matchKeyword(KeywordTokenKind.CONTINUE)) {
      const keyword = this.previous();
      this.consumeTerminator("Expected a newline or ';' after 'continue'.");
      return new ContinueStmt(keyword);
    }

    if (this.matchKeyword(KeywordTokenKind.DEFER)) {
      const keyword = this.previous();
      const body = this.check(PunctuationTokenKind.LEFT_BRACE)
        ? this.parseBraceBlock("Expected '{' for defer block.")
        : this.parseStatement();
      return new DeferStmt(keyword, body);
    }

    if (this.matchKeyword(KeywordTokenKind.MATCH)) {
      return this.parseMatchStatement(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.RETURN)) {
      return this.parseReturnStatement(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.DESTROY)) {
      return this.parseDestroyStatement(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.WINDOW)) {
      return this.parseWindowDeclaration(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.SPRITE)) {
      return this.parseSpriteDeclaration(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.DRAW)) {
      return this.parseDrawStatement(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.DRAW_RECT)) {
      return this.parseDrawRectStatement(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.DRAW_CIRCLE)) {
      return this.parseDrawCircleStatement(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.CLEAR)) {
      return this.parseClearStatement(this.previous());
    }

    if (this.matchKeyword(KeywordTokenKind.STRUCT)) {
      return this.parseStructDeclaration(this.previous());
    }

    return this.parseExpressionStatement();
  }

  private parseMatchStatement(keyword: Token): MatchStmt {
    const subject = this.parseExpression();
    this.consume(PunctuationTokenKind.LEFT_BRACE, "Expected '{' after match subject.");
    const arms: MatchArm[] = [];
    this.skipSeparators();

    while (!this.check(PunctuationTokenKind.RIGHT_BRACE) && !this.isAtEnd()) {
      let pattern: Expr | null = null;
      if (this.check(SpecialTokenKind.IDENTIFIER) && this.peek().lexeme === "_") {
        this.advance();
      } else {
        pattern = this.parseExpression();
      }

      this.consume(OperatorTokenKind.FAT_ARROW, "Expected '=>' after match pattern.");
      const body = this.parseBraceBlock("Expected '{' for match arm body.");
      arms.push({ pattern, body });
      this.match(PunctuationTokenKind.COMMA);
      this.skipSeparators();
    }

    this.consume(PunctuationTokenKind.RIGHT_BRACE, "Expected '}' after match arms.");
    return new MatchStmt(keyword, subject, arms);
  }

  private parseIfStatement(keyword: Token): IfStmt {
    const condition = this.parseExpression();
    const thenBranch = this.parseBraceBlock("Expected '{' after the if condition.");
    let elseBranch: BlockStmt | IfStmt | undefined;

    if (this.matchKeyword(KeywordTokenKind.ELSE)) {
      if (this.matchKeyword(KeywordTokenKind.IF)) {
        elseBranch = this.parseIfStatement(this.previous());
      } else {
        elseBranch = this.parseBraceBlock("Expected '{' after 'else'.");
      }
    }

    return new IfStmt(keyword, condition, thenBranch, elseBranch);
  }

  private parseWhileStatement(keyword: Token): WhileStmt {
    const condition = this.parseExpression();
    const body = this.parseBraceBlock("Expected '{' after the while condition.");
    return new WhileStmt(keyword, condition, body);
  }

  private parseForStatement(keyword: Token): ForStmt {
    const iterator = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected an iterator name after 'for'.",
    );
    this.consume(KeywordTokenKind.IN, "Expected 'in' after the iterator name.");
    const iterable = this.parseExpression();
    const body = this.parseBraceBlock("Expected '{' after the for-in iterable.");
    return new ForStmt(keyword, iterator, iterable, body);
  }

  private parseReturnStatement(keyword: Token): ReturnStmt {
    const value = this.isStatementBoundary() ? undefined : this.parseExpression();
    this.consumeTerminator("Expected a newline after the return statement.");
    return new ReturnStmt(keyword, value);
  }

  private parseDestroyStatement(keyword: Token): DestroyStmt {
    const target = this.parseExpression();
    this.consumeTerminator("Expected a newline after the destroy statement.");
    return new DestroyStmt(keyword, target);
  }

  private parseWindowDeclaration(keyword: Token): WindowDecl {
    this.consume(
      PunctuationTokenKind.LEFT_PAREN,
      "Expected '(' after 'WINDOW'.",
    );
    this.skipSeparators();
    const width = this.parseExpression();
    this.consumeListComma("Expected ',' after the window width.");
    const height = this.parseExpression();
    this.consumeListComma("Expected ',' after the window height.");
    const title = this.consume(
      LiteralTokenKind.STRING,
      "Expected a window title string after the window size.",
    );
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.RIGHT_PAREN,
      "Expected ')' after the WINDOW arguments.",
    );
    this.consumeTerminator("Expected a newline after the window declaration.");
    return new WindowDecl(keyword, width, height, title);
  }

  private parseSpriteDeclaration(keyword: Token): SpriteDecl {
    const name = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected a sprite name after 'sprite'.",
    );
    this.consume(OperatorTokenKind.ASSIGN, "Expected '=' after the sprite name.");
    const path = this.consume(
      LiteralTokenKind.STRING,
      "Expected a sprite file path string after '='.",
    );
    this.consumeTerminator("Expected a newline after the sprite declaration.");
    return new SpriteDecl(keyword, name, path);
  }

  private parseDrawStatement(keyword: Token): DrawStmt {
    this.consume(
      PunctuationTokenKind.LEFT_PAREN,
      "Expected '(' after 'DRAW'.",
    );
    this.skipSeparators();
    const sprite = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected a sprite identifier after 'DRAW('.",
    );
    this.consumeListComma("Expected ',' after the sprite identifier.");
    const x = this.parseExpression();
    this.consumeListComma("Expected ',' after the x coordinate.");
    const y = this.parseExpression();
    this.skipSeparators();
    const color = this.match(PunctuationTokenKind.COMMA)
      ? this.parseColorArgument(
          "Expected a Raylib color name or string after the sprite coordinates.",
        )
      : undefined;
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.RIGHT_PAREN,
      "Expected ')' after the DRAW arguments.",
    );
    this.consumeTerminator("Expected a newline after the draw statement.");
    return new DrawStmt(keyword, sprite, x, y, color);
  }

  private parseDrawRectStatement(keyword: Token): DrawRectStmt {
    this.consume(
      PunctuationTokenKind.LEFT_PAREN,
      "Expected '(' after 'DRAW_RECT'.",
    );
    this.skipSeparators();
    const x = this.parseExpression();
    this.consumeListComma("Expected ',' after the x coordinate.");
    const y = this.parseExpression();
    this.consumeListComma("Expected ',' after the y coordinate.");
    const width = this.parseExpression();
    this.consumeListComma("Expected ',' after the rectangle width.");
    const height = this.parseExpression();
    this.consumeListComma("Expected ',' after the rectangle height.");
    const colorArg = this.parseDrawColorArgument(
      "Expected a Raylib color name, string, or color expression after the rectangle dimensions.",
    );
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.RIGHT_PAREN,
      "Expected ')' after the DRAW_RECT arguments.",
    );
    this.consumeTerminator("Expected a newline after the DRAW_RECT statement.");
    return new DrawRectStmt(keyword, x, y, width, height, colorArg.token, colorArg.expr);
  }

  private parseDrawCircleStatement(keyword: Token): DrawCircleStmt {
    this.consume(
      PunctuationTokenKind.LEFT_PAREN,
      "Expected '(' after 'DRAW_CIRCLE'.",
    );
    this.skipSeparators();
    const x = this.parseExpression();
    this.consumeListComma("Expected ',' after the x coordinate.");
    const y = this.parseExpression();
    this.consumeListComma("Expected ',' after the y coordinate.");
    const radius = this.parseExpression();
    this.consumeListComma("Expected ',' after the circle radius.");
    const colorArg = this.parseDrawColorArgument(
      "Expected a Raylib color name, string, or color expression after the circle radius.",
    );
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.RIGHT_PAREN,
      "Expected ')' after the DRAW_CIRCLE arguments.",
    );
    this.consumeTerminator("Expected a newline after the DRAW_CIRCLE statement.");
    return new DrawCircleStmt(keyword, x, y, radius, colorArg.token, colorArg.expr);
  }

  private parseDrawColorArgument(message: string): { token: Token | undefined; expr?: Expr | undefined } {
    if (this.check(LiteralTokenKind.STRING)) {
      const next = this.peekNextNonSeparator();
      if (next?.kind === PunctuationTokenKind.RIGHT_PAREN) {
        return { token: this.advance() };
      }
    }

    if (this.check(SpecialTokenKind.IDENTIFIER)) {
      const currentToken = this.peek();
      const next = this.peekNextNonSeparator();
      if (
        next?.kind === PunctuationTokenKind.RIGHT_PAREN &&
        currentToken.lexeme === currentToken.lexeme.toUpperCase()
      ) {
        return { token: this.advance() };
      }
    }

    if (
      this.check(KeywordTokenKind.COLOR) ||
      this.check(SpecialTokenKind.IDENTIFIER) ||
      this.check(PunctuationTokenKind.LEFT_PAREN)
    ) {
      return { token: undefined, expr: this.parseExpression() };
    }

    throw this.error(this.peek(), message);
  }

  private peekNextNonSeparator(): Token | undefined {
    let offset = this.current + 1;
    while (offset < this.tokens.length) {
      const candidate = this.tokens[offset];
      if (candidate === undefined || candidate.kind !== SeparatorTokenKind.NEWLINE) {
        return candidate;
      }
      offset += 1;
    }
    return undefined;
  }

  private parseColorArgument(message: string): Token {
    if (this.match(LiteralTokenKind.STRING, SpecialTokenKind.IDENTIFIER)) {
      return this.previous();
    }

    throw this.error(this.peek(), message);
  }

  private parseClearStatement(keyword: Token): ClearStmt {
    this.consume(
      PunctuationTokenKind.LEFT_PAREN,
      "Expected '(' after 'CLEAR'.",
    );
    this.skipSeparators();
    const color = this.parseColorArgument(
      "Expected a Raylib color name or string inside CLEAR(...).",
    );
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.RIGHT_PAREN,
      "Expected ')' after the CLEAR arguments.",
    );
    this.consumeTerminator("Expected a newline after the CLEAR statement.");
    return new ClearStmt(keyword, color);
  }

  private parseStructDeclaration(keyword: Token, exportKeyword?: Token): StructDeclStmt {
    const name = this.consume(
      SpecialTokenKind.IDENTIFIER,
      "Expected a struct name after 'struct'.",
    );
    const typeParameters = this.parseTypeParameters();
    this.skipSeparators();
    this.consume(
      PunctuationTokenKind.LEFT_BRACE,
      "Expected '{' after the struct name.",
    );

    const fields: StructField[] = [];
    this.skipSeparators();

    while (!this.check(PunctuationTokenKind.RIGHT_BRACE) && !this.isAtEnd()) {
      this.skipSeparators();

      if (this.check(PunctuationTokenKind.RIGHT_BRACE)) {
        break;
      }

      const fieldName = this.consume(
        SpecialTokenKind.IDENTIFIER,
        "Expected a field name inside the struct body.",
      );
      this.consume(PunctuationTokenKind.COLON, "Expected ':' after the struct field name.");
      const type = this.parseTypeRef("Expected a field type inside the struct body.");
      fields.push({ name: fieldName, type });
      this.skipSeparators();

      if (this.match(PunctuationTokenKind.COMMA)) {
        this.skipSeparators();
        continue;
      }

      this.consumeTerminator("Expected a comma or newline after the struct field.");
    }

    this.consume(PunctuationTokenKind.RIGHT_BRACE, "Expected '}' after the struct body.");
    return new StructDeclStmt(keyword, name, typeParameters, fields, exportKeyword);
  }

  private parseExpressionStatement(): ExpressionStmt {
    const expression = this.parseExpression();
    this.consumeTerminator("Expected a newline after the expression.");
    return new ExpressionStmt(expression);
  }

  private parseBraceBlock(message: string): BlockStmt {
    const openBrace = this.consume(PunctuationTokenKind.LEFT_BRACE, message);
    return this.finishBlock(openBrace);
  }

  private finishBlock(openBrace: Token): BlockStmt {
    const statements: Stmt[] = [];
    this.skipSeparators();

    while (!this.check(PunctuationTokenKind.RIGHT_BRACE) && !this.isAtEnd()) {
      const statement = this.parseBlockItem();

      if (statement !== null) {
        statements.push(statement);
      }

      this.skipSeparators();
    }

    this.consume(PunctuationTokenKind.RIGHT_BRACE, "Expected '}' after the block.");
    return new BlockStmt(openBrace, statements);
  }

}
