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
import { ParserBase } from "./parser-base";

export abstract class ExpressionParser extends ParserBase {
  protected parseExpression(): Expr {
    return this.parseAssignment();
  }

  protected parseAssignment(): Expr {
    const expression = this.parseNullCoalesce();

    if (
      this.match(
        OperatorTokenKind.ASSIGN,
        OperatorTokenKind.PLUS_EQUAL,
        OperatorTokenKind.MINUS_EQUAL,
        OperatorTokenKind.STAR_EQUAL,
        OperatorTokenKind.SLASH_EQUAL,
      )
    ) {
      const operator = this.previous();
      const value = this.parseAssignment();

      if (this.isAssignmentTarget(expression)) {
        return new AssignmentExpr(expression, operator, value);
      }

      throw this.error(operator, "Invalid assignment target.");
    }

    return expression;
  }

  protected parseNullCoalesce(): Expr {
    let expression = this.parseLogicalOr();

    while (this.match(OperatorTokenKind.QUESTION_QUESTION)) {
      const operator = this.previous();
      const right = this.parseLogicalOr();
      expression = new BinaryExpr(expression, operator, right);
    }

    return expression;
  }

  protected parseLogicalOr(): Expr {
    let expression = this.parseLogicalAnd();

    while (this.match(OperatorTokenKind.OR_OR)) {
      const operator = this.previous();
      const right = this.parseLogicalAnd();
      expression = new BinaryExpr(expression, operator, right);
    }

    return expression;
  }

  protected parseLogicalAnd(): Expr {
    let expression = this.parseEquality();

    while (this.match(OperatorTokenKind.AND_AND)) {
      const operator = this.previous();
      const right = this.parseEquality();
      expression = new BinaryExpr(expression, operator, right);
    }

    return expression;
  }

  protected parseEquality(): Expr {
    let expression = this.parseComparison();

    while (this.match(OperatorTokenKind.EQUAL_EQUAL, OperatorTokenKind.BANG_EQUAL)) {
      const operator = this.previous();
      const right = this.parseComparison();
      expression = new BinaryExpr(expression, operator, right);
    }

    return expression;
  }

  protected parseComparison(): Expr {
    let expression = this.parseTerm();

    while (
      this.match(
        OperatorTokenKind.GREATER,
        OperatorTokenKind.GREATER_EQUAL,
        OperatorTokenKind.LESS,
        OperatorTokenKind.LESS_EQUAL,
      )
    ) {
      const operator = this.previous();
      const right = this.parseTerm();
      expression = new BinaryExpr(expression, operator, right);
    }

    return expression;
  }

  protected parseTerm(): Expr {
    let expression = this.parseFactor();

    while (this.match(OperatorTokenKind.PLUS, OperatorTokenKind.MINUS)) {
      const operator = this.previous();
      const right = this.parseFactor();
      expression = new BinaryExpr(expression, operator, right);
    }

    return expression;
  }

  protected parseFactor(): Expr {
    let expression = this.parseCast();

    while (
      this.match(
        OperatorTokenKind.STAR,
        OperatorTokenKind.SLASH,
        OperatorTokenKind.MODULO,
      )
    ) {
      const operator = this.previous();
      const right = this.parseCast();
      expression = new BinaryExpr(expression, operator, right);
    }

    return expression;
  }

  protected parseCast(): Expr {
    let expression = this.parseUnary();

    while (this.matchKeyword(KeywordTokenKind.AS)) {
      const keyword = this.previous();
      const targetType = this.parseTypeRef("Expected a type after 'as'.");
      expression = new CastExpr(expression, keyword, targetType);
    }

    return expression;
  }

  protected parseUnary(): Expr {
    if (this.matchKeyword(KeywordTokenKind.AWAIT)) {
      const keyword = this.previous();
      return new AwaitExpr(keyword, this.parseUnary());
    }

    if (this.match(OperatorTokenKind.MINUS)) {
      const operator = this.previous();
      const right = this.parseUnary();
      return new UnaryExpr(operator, right);
    }

    return this.parseCall();
  }

  protected parseCall(): Expr {
    let expression = this.parsePrimary();

    while (true) {
      if (
        expression instanceof VariableExpr &&
        this.isLikelyTypeName(expression.name.lexeme) &&
        this.check(OperatorTokenKind.LESS) &&
        this.isGenericCallAhead()
      ) {
        const typeArguments = this.parseCallTypeArguments();
        this.consume(
          PunctuationTokenKind.LEFT_PAREN,
          "Expected '(' after the generic type arguments.",
        );
        expression = this.finishCall(expression, typeArguments);
        continue;
      }

      if (this.match(PunctuationTokenKind.LEFT_PAREN)) {
        expression = this.finishCall(expression);
        continue;
      }

      if (this.match(PunctuationTokenKind.LEFT_BRACKET)) {
        expression = this.finishIndex(expression);
        continue;
      }

      if (this.match(PunctuationTokenKind.DOT)) {
        const name = this.consumeMemberName("Expected a member name after '.'.");

        if (this.check(PunctuationTokenKind.LEFT_PAREN)) {
          expression = this.finishMemberCall(expression, name);
        } else {
          expression = new GetExpr(expression, name);
        }

        continue;
      }

      break;
    }

    return expression;
  }

  protected finishCall(callee: Expr, typeArguments: readonly TypeRef[] = []): Expr {
    const args = this.parseSeparatedList(PunctuationTokenKind.RIGHT_PAREN, () =>
      this.parseExpression(),
    );
    const closingParen = this.consume(
      PunctuationTokenKind.RIGHT_PAREN,
      "Expected ')' after the argument list.",
    );

    return new CallExpr(callee, closingParen, args, typeArguments);
  }

  protected finishMemberCall(object: Expr, name: Token): Expr {
    this.consume(
      PunctuationTokenKind.LEFT_PAREN,
      "Expected '(' after the member name.",
    );
    const args = this.parseSeparatedList(PunctuationTokenKind.RIGHT_PAREN, () =>
      this.parseExpression(),
    );
    const closingParen = this.consume(
      PunctuationTokenKind.RIGHT_PAREN,
      "Expected ')' after the argument list.",
    );

    return new MemberCallExpr(object, name, closingParen, args);
  }

  protected finishIndex(callee: Expr): Expr {
    this.skipSeparators();
    const index = this.parseExpression();
    this.skipSeparators();
    const closingBracket = this.consume(
      PunctuationTokenKind.RIGHT_BRACKET,
      "Expected ']' after the index expression.",
    );
    return new IndexExpr(callee, index, closingBracket);
  }

  protected parsePrimary(): Expr {
    if (
      this.match(
        LiteralTokenKind.NUMBER,
        LiteralTokenKind.STRING,
        LiteralTokenKind.BOOLEAN,
      )
    ) {
      return new LiteralExpr(this.previous(), this.previous().literal);
    }

    if (this.matchKeyword(KeywordTokenKind.NULL)) {
      return new LiteralExpr(this.previous(), null);
    }

    if (this.match(PunctuationTokenKind.LEFT_BRACKET)) {
      return this.parseArrayLiteral();
    }

    if (this.matchKeyword(KeywordTokenKind.SPAWN)) {
      return this.parseSpawnExpression(this.previous());
    }

    if (this.match(SpecialTokenKind.IDENTIFIER, KeywordTokenKind.COLOR)) {
      const name = this.previous();

      if (this.isStructInitializerStart()) {
        this.advance();
        return this.finishStructInit(name);
      }

      return new VariableExpr(name);
    }

    if (this.matchKeyword(KeywordTokenKind.ROLL)) {
      const keyword = this.previous();
      this.consume(PunctuationTokenKind.LEFT_PAREN, "Expected '(' after 'ROLL'.");
      this.skipSeparators();
      const min = this.parseExpression();
      this.consumeListComma("Expected ',' between roll arguments.");
      const max = this.parseExpression();
      this.skipSeparators();
      this.consume(PunctuationTokenKind.RIGHT_PAREN, "Expected ')' after 'ROLL'.");
      return new RollExpr(keyword, min, max);
    }

    if (this.match(PunctuationTokenKind.LEFT_PAREN)) {
      const expression = this.parseExpression();
      this.consume(PunctuationTokenKind.RIGHT_PAREN, "Expected ')' after the expression.");
      return new GroupingExpr(expression);
    }

    throw this.error(this.peek(), "Expected an expression.");
  }

  protected parseSpawnExpression(keyword: Token): SpawnExpr {
    const entityType = this.parseTypeRef("Expected an entity name after 'spawn'.");

    if (!this.match(PunctuationTokenKind.LEFT_PAREN)) {
      return new SpawnExpr(keyword, entityType, []);
    }
    const args = this.parseSeparatedList(PunctuationTokenKind.RIGHT_PAREN, () =>
      this.parseExpression(),
    );
    const closingParen = this.consume(
      PunctuationTokenKind.RIGHT_PAREN,
      "Expected ')' after the spawn arguments.",
    );
    return new SpawnExpr(keyword, entityType, args, closingParen);
  }

  protected parseArrayLiteral(): ArrayLiteralExpr {
    const elements = this.parseSeparatedList(PunctuationTokenKind.RIGHT_BRACKET, () =>
      this.parseExpression(),
    );
    const closingBracket = this.consume(
      PunctuationTokenKind.RIGHT_BRACKET,
      "Expected ']' after the array literal.",
    );
    return new ArrayLiteralExpr(closingBracket, elements);
  }

  protected finishStructInit(structName: Token): StructInitExpr {
    const properties: Array<{ name: Token; value: Expr }> = [];
    this.skipSeparators();

    while (!this.check(PunctuationTokenKind.RIGHT_BRACE) && !this.isAtEnd()) {
      const propertyName = this.consume(
        SpecialTokenKind.IDENTIFIER,
        "Expected a property name inside the struct initializer.",
      );
      this.consume(PunctuationTokenKind.COLON, "Expected ':' after the property name.");
      const value = this.parseExpression();
      properties.push({ name: propertyName, value });

      if (this.match(PunctuationTokenKind.COMMA)) {
        this.skipSeparators();
        continue;
      }

      if (!this.check(PunctuationTokenKind.RIGHT_BRACE)) {
        this.consumeTerminator("Expected a comma or newline after the struct property.");
      }
    }

    const closingBrace = this.consume(
      PunctuationTokenKind.RIGHT_BRACE,
      "Expected '}' after the struct initializer.",
    );
    return new StructInitExpr(structName, closingBrace, properties);
  }

  protected consumeMemberName(message: string): Token {
    if (this.match(SpecialTokenKind.IDENTIFIER, KeywordTokenKind.CLEAR)) {
      return this.previous();
    }

    throw this.error(this.peek(), message);
  }

  protected isStructInitializerStart(): boolean {
    if (!this.check(PunctuationTokenKind.LEFT_BRACE)) {
      return false;
    }

    let lookahead = 1;

    while (this.peekOffset(lookahead)?.kind === SeparatorTokenKind.NEWLINE) {
      lookahead += 1;
    }

    const next = this.peekOffset(lookahead);

    if (next?.kind === PunctuationTokenKind.RIGHT_BRACE) {
      return true;
    }

    if (next?.kind !== SpecialTokenKind.IDENTIFIER && next?.kind !== KeywordTokenKind.COLOR) {
      return false;
    }

    lookahead += 1;

    while (this.peekOffset(lookahead)?.kind === SeparatorTokenKind.NEWLINE) {
      lookahead += 1;
    }

    return this.peekOffset(lookahead)?.kind === PunctuationTokenKind.COLON;
  }

  protected isAssignmentTarget(expression: Expr): expression is AssignmentTarget {
    return (
      expression instanceof VariableExpr ||
      expression instanceof GetExpr ||
      expression instanceof IndexExpr
    );
  }
}
