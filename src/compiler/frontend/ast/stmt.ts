import type { Token } from "../lexer/token";
import type { Expr } from "./expr";

export type BindingKind = "let" | "mut" | "const" | "ref";

export class TypeRef {
  constructor(
    public readonly name: Token,
    public readonly typeArguments: readonly TypeRef[] = [],
    public readonly arrayDepth = 0,
    public readonly nullable = false,
  ) {}

  public get displayName(): string {
    const typeArguments =
      this.typeArguments.length === 0
        ? ""
        : `<${this.typeArguments.map((argument) => argument.displayName).join(", ")}>`;
    return `${this.name.lexeme}${typeArguments}${"[]".repeat(this.arrayDepth)}${this.nullable ? "?" : ""}`;
  }
}

export interface Parameter {
  readonly name: Token;
  readonly type: TypeRef;
}

export interface StructField {
  readonly name: Token;
  readonly type: TypeRef;
}

export interface ImportSpecifier {
  readonly name: Token;
}

export interface EnumMember {
  readonly name: Token;
}

export interface TypeParameter {
  readonly name: Token;
}

export interface PrefabProperty {
  readonly name: Token;
  readonly value: Expr;
}

export abstract class Stmt {
  public abstract readonly kind: string;
}

export interface ExportableStmt {
  readonly exportKeyword?: Token;
  readonly isExported: boolean;
}

export class Program {
  constructor(public readonly statements: readonly Stmt[]) {}
}

export class ExpressionStmt extends Stmt {
  public readonly kind = "ExpressionStmt";

  constructor(public readonly expression: Expr) {
    super();
  }
}

export class BlockStmt extends Stmt {
  public readonly kind = "BlockStmt";

  constructor(
    public readonly openBrace: Token,
    public readonly statements: readonly Stmt[],
  ) {
    super();
  }
}

export class IfStmt extends Stmt {
  public readonly kind = "IfStmt";

  constructor(
    public readonly keyword: Token,
    public readonly condition: Expr,
    public readonly thenBranch: BlockStmt,
    public readonly elseBranch?: BlockStmt | IfStmt,
  ) {
    super();
  }
}

export class WhileStmt extends Stmt {
  public readonly kind = "WhileStmt";

  constructor(
    public readonly keyword: Token,
    public readonly condition: Expr,
    public readonly body: BlockStmt,
  ) {
    super();
  }
}

export class BreakStmt extends Stmt {
  public readonly kind = "BreakStmt";

  constructor(public readonly keyword: Token) {
    super();
  }
}

export class ContinueStmt extends Stmt {
  public readonly kind = "ContinueStmt";

  constructor(public readonly keyword: Token) {
    super();
  }
}

export class DeferStmt extends Stmt {
  public readonly kind = "DeferStmt";

  constructor(
    public readonly keyword: Token,
    public readonly body: Stmt,
  ) {
    super();
  }
}

export interface MatchArm {
  readonly pattern: Expr | null;
  readonly body: BlockStmt;
}

export class MatchStmt extends Stmt {
  public readonly kind = "MatchStmt";

  constructor(
    public readonly keyword: Token,
    public readonly subject: Expr,
    public readonly arms: readonly MatchArm[],
  ) {
    super();
  }
}

export class ForStmt extends Stmt {
  public readonly kind = "ForStmt";

  constructor(
    public readonly keyword: Token,
    public readonly iterator: Token,
    public readonly iterable: Expr,
    public readonly body: BlockStmt,
  ) {
    super();
  }
}

export class ReturnStmt extends Stmt {
  public readonly kind = "ReturnStmt";

  constructor(
    public readonly keyword: Token,
    public readonly value?: Expr,
  ) {
    super();
  }
}

export class VarDeclStmt extends Stmt {
  public readonly kind = "VarDeclStmt";

  constructor(
    public readonly bindingKind: BindingKind,
    public readonly keyword: Token,
    public readonly name: Token,
    public readonly initializer: Expr,
    public readonly declaredType?: TypeRef,
  ) {
    super();
  }
}

export class DestroyStmt extends Stmt {
  public readonly kind = "DestroyStmt";

  constructor(
    public readonly keyword: Token,
    public readonly target: Expr,
  ) {
    super();
  }
}

export class WindowDecl extends Stmt {
  public readonly kind = "WindowDecl";

  constructor(
    public readonly keyword: Token,
    public readonly width: Expr,
    public readonly height: Expr,
    public readonly title: Token,
  ) {
    super();
  }
}

export class SpriteDecl extends Stmt {
  public readonly kind = "SpriteDecl";

  constructor(
    public readonly keyword: Token,
    public readonly name: Token,
    public readonly path: Token,
  ) {
    super();
  }
}

export class DrawStmt extends Stmt {
  public readonly kind = "DrawStmt";

  constructor(
    public readonly keyword: Token,
    public readonly sprite: Token,
    public readonly x: Expr,
    public readonly y: Expr,
    public readonly color?: Token,
  ) {
    super();
  }
}

export class DrawRectStmt extends Stmt {
  public readonly kind = "DrawRectStmt";

  constructor(
    public readonly keyword: Token,
    public readonly x: Expr,
    public readonly y: Expr,
    public readonly width: Expr,
    public readonly height: Expr,
    public readonly color: Token | undefined,
    public readonly colorExpr?: Expr | undefined,
  ) {
    super();
  }
}

export class DrawCircleStmt extends Stmt {
  public readonly kind = "DrawCircleStmt";

  constructor(
    public readonly keyword: Token,
    public readonly x: Expr,
    public readonly y: Expr,
    public readonly radius: Expr,
    public readonly color: Token | undefined,
    public readonly colorExpr?: Expr | undefined,
  ) {
    super();
  }
}

export class ClearStmt extends Stmt {
  public readonly kind = "ClearStmt";

  constructor(
    public readonly keyword: Token,
    public readonly color: Token,
  ) {
    super();
  }
}

export class ActionDeclStmt extends Stmt {
  public readonly kind = "ActionDeclStmt";

  constructor(
    public readonly keyword: Token,
    public readonly name: Token,
    public readonly parameters: readonly Parameter[],
    public readonly body: BlockStmt,
    public readonly returnType?: TypeRef,
    public readonly exportKeyword?: Token,
    public readonly asyncKeyword?: Token,
  ) {
    super();
  }

  public get isExported(): boolean {
    return this.exportKeyword !== undefined;
  }

  public get isAsync(): boolean {
    return this.asyncKeyword !== undefined;
  }
}

export class TickDeclStmt extends Stmt {
  public readonly kind = "TickDeclStmt";

  constructor(
    public readonly keyword: Token,
    public readonly parameters: readonly Parameter[],
    public readonly body: BlockStmt,
    public readonly returnType?: TypeRef,
  ) {
    super();
  }
}

export class UseComponentStmt extends Stmt {
  public readonly kind = "UseComponentStmt";

  constructor(
    public readonly keyword: Token,
    public readonly componentName: Token,
  ) {
    super();
  }
}

export type EntityMemberStmt = VarDeclStmt | ActionDeclStmt | TickDeclStmt | UseComponentStmt;
export type SystemMemberStmt = VarDeclStmt | ActionDeclStmt | TickDeclStmt;
export type ResourceMemberStmt = VarDeclStmt | ActionDeclStmt;

export class EntityDeclStmt extends Stmt {
  public readonly kind = "EntityDeclStmt";

  constructor(
    public readonly keyword: Token,
    public readonly name: Token,
    public readonly typeParameters: readonly TypeParameter[],
    public readonly members: readonly EntityMemberStmt[],
    public readonly exportKeyword?: Token,
  ) {
    super();
  }

  public get isExported(): boolean {
    return this.exportKeyword !== undefined;
  }
}

export class ComponentDeclStmt extends Stmt {
  public readonly kind = "ComponentDeclStmt";

  constructor(
    public readonly keyword: Token,
    public readonly name: Token,
    public readonly fields: readonly VarDeclStmt[],
    public readonly exportKeyword?: Token,
  ) {
    super();
  }

  public get isExported(): boolean {
    return this.exportKeyword !== undefined;
  }
}

export class SystemDeclStmt extends Stmt {
  public readonly kind = "SystemDeclStmt";

  constructor(
    public readonly keyword: Token,
    public readonly name: Token,
    public readonly members: readonly SystemMemberStmt[],
    public readonly exportKeyword?: Token,
  ) {
    super();
  }

  public get isExported(): boolean {
    return this.exportKeyword !== undefined;
  }
}

export class ResourceDeclStmt extends Stmt {
  public readonly kind = "ResourceDeclStmt";

  constructor(
    public readonly keyword: Token,
    public readonly name: Token,
    public readonly members: readonly ResourceMemberStmt[],
    public readonly exportKeyword?: Token,
  ) {
    super();
  }

  public get isExported(): boolean {
    return this.exportKeyword !== undefined;
  }
}

export class EnumDeclStmt extends Stmt {
  public readonly kind = "EnumDeclStmt";

  constructor(
    public readonly keyword: Token,
    public readonly name: Token,
    public readonly members: readonly EnumMember[],
    public readonly exportKeyword?: Token,
  ) {
    super();
  }

  public get isExported(): boolean {
    return this.exportKeyword !== undefined;
  }
}

export class StructDeclStmt extends Stmt {
  public readonly kind = "StructDeclStmt";

  constructor(
    public readonly keyword: Token,
    public readonly name: Token,
    public readonly typeParameters: readonly TypeParameter[],
    public readonly fields: readonly StructField[],
    public readonly exportKeyword?: Token,
  ) {
    super();
  }

  public get isExported(): boolean {
    return this.exportKeyword !== undefined;
  }
}

export class PrefabDeclStmt extends Stmt {
  public readonly kind = "PrefabDeclStmt";

  constructor(
    public readonly keyword: Token,
    public readonly name: Token,
    public readonly entityType: TypeRef,
    public readonly properties: readonly PrefabProperty[],
    public readonly exportKeyword?: Token,
  ) {
    super();
  }

  public get isExported(): boolean {
    return this.exportKeyword !== undefined;
  }
}

export class ImportStmt extends Stmt {
  public readonly kind = "ImportStmt";

  constructor(
    public readonly keyword: Token,
    public readonly specifiers: readonly ImportSpecifier[],
    public readonly fromKeyword: Token,
    public readonly path: Token,
  ) {
    super();
  }
}
