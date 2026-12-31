import type { Token, TokenLiteral } from "../lexer/token";
import type { TypeRef } from "./stmt";

export abstract class Expr {
  public abstract readonly kind: string;
}

export class BinaryExpr extends Expr {
  public readonly kind = "BinaryExpr";

  constructor(
    public readonly left: Expr,
    public readonly operator: Token,
    public readonly right: Expr,
  ) {
    super();
  }
}

export class GroupingExpr extends Expr {
  public readonly kind = "GroupingExpr";

  constructor(public readonly expression: Expr) {
    super();
  }
}

export class LiteralExpr extends Expr {
  public readonly kind = "LiteralExpr";

  constructor(
    public readonly token: Token,
    public readonly value: TokenLiteral,
  ) {
    super();
  }
}

export class VariableExpr extends Expr {
  public readonly kind = "VariableExpr";

  constructor(public readonly name: Token) {
    super();
  }
}

export class UnaryExpr extends Expr {
  public readonly kind = "UnaryExpr";

  constructor(
    public readonly operator: Token,
    public readonly right: Expr,
  ) {
    super();
  }
}

export class CastExpr extends Expr {
  public readonly kind = "CastExpr";

  constructor(
    public readonly expression: Expr,
    public readonly keyword: Token,
    public readonly targetType: TypeRef,
  ) {
    super();
  }
}

export class AwaitExpr extends Expr {
  public readonly kind = "AwaitExpr";

  constructor(
    public readonly keyword: Token,
    public readonly expression: Expr,
  ) {
    super();
  }
}

export class SpawnExpr extends Expr {
  public readonly kind = "SpawnExpr";

  constructor(
    public readonly keyword: Token,
    public readonly entityType: TypeRef,
    public readonly args: readonly Expr[],
    public readonly closingParen?: Token,
  ) {
    super();
  }
}

export class GetExpr extends Expr {
  public readonly kind = "GetExpr";

  constructor(
    public readonly object: Expr,
    public readonly name: Token,
  ) {
    super();
  }
}

export interface StructInitProperty {
  readonly name: Token;
  readonly value: Expr;
}

export class CallExpr extends Expr {
  public readonly kind = "CallExpr";

  constructor(
    public readonly callee: Expr,
    public readonly closingParen: Token,
    public readonly args: readonly Expr[],
    public readonly typeArguments: readonly TypeRef[] = [],
  ) {
    super();
  }
}

export class MemberCallExpr extends Expr {
  public readonly kind = "MemberCallExpr";

  constructor(
    public readonly object: Expr,
    public readonly name: Token,
    public readonly closingParen: Token,
    public readonly args: readonly Expr[],
  ) {
    super();
  }
}

export class ArrayLiteralExpr extends Expr {
  public readonly kind = "ArrayLiteralExpr";

  constructor(
    public readonly closingBracket: Token,
    public readonly elements: readonly Expr[],
  ) {
    super();
  }
}

export class IndexExpr extends Expr {
  public readonly kind = "IndexExpr";

  constructor(
    public readonly callee: Expr,
    public readonly index: Expr,
    public readonly closingBracket: Token,
  ) {
    super();
  }
}

export class StructInitExpr extends Expr {
  public readonly kind = "StructInitExpr";

  constructor(
    public readonly structName: Token,
    public readonly closingBrace: Token,
    public readonly properties: readonly StructInitProperty[],
  ) {
    super();
  }
}

export class RollExpr extends Expr {
  public readonly kind = "RollExpr";

  constructor(
    public readonly keyword: Token,
    public readonly min: Expr,
    public readonly max: Expr,
  ) {
    super();
  }
}

export type AssignmentTarget = VariableExpr | GetExpr | IndexExpr;

export class AssignmentExpr extends Expr {
  public readonly kind = "AssignmentExpr";

  constructor(
    public readonly target: AssignmentTarget,
    public readonly operator: Token,
    public readonly value: Expr,
  ) {
    super();
  }
}
