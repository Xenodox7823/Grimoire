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
  VariableExpr,
  type AssignmentTarget,
  type Expr,
} from "../../frontend/ast/expr";
import {
  ActionDeclStmt,
  BlockStmt,
  ComponentDeclStmt,
  DeferStmt,
  DestroyStmt,
  DrawCircleStmt,
  DrawRectStmt,
  DrawStmt,
  EntityDeclStmt,
  EnumDeclStmt,
  ExpressionStmt,
  ForStmt,
  IfStmt,
  ImportStmt,
  MatchStmt,
  PrefabDeclStmt,
  ResourceDeclStmt,
  ReturnStmt,
  SystemDeclStmt,
  TickDeclStmt,
  VarDeclStmt,
  WhileStmt,
  WindowDecl,
  type Stmt,
} from "../../frontend/ast/stmt";
import { type NativeBindingHandler } from "./bindings";

export function collectNativeIncludes(
statements: readonly Stmt[],
resolveBinding: (expression: CallExpr) => NativeBindingHandler | undefined,
): string[] {
  const includes = new Set<string>();

  for (const statement of statements) {
    collectNativeIncludesFromStatement(statement, includes, resolveBinding);
  }

  return [...includes].sort();
}

function collectNativeIncludesFromStatement(
statement: Stmt,
includes: Set<string>,
resolveBinding: (expression: CallExpr) => NativeBindingHandler | undefined,
): void {
  if (statement instanceof VarDeclStmt) {
    collectNativeIncludesFromExpression(statement.initializer, includes, resolveBinding);
    return;
  }

  if (statement instanceof ExpressionStmt) {
    collectNativeIncludesFromExpression(statement.expression, includes, resolveBinding);
    return;
  }

  if (statement instanceof DestroyStmt) {
    collectNativeIncludesFromExpression(statement.target, includes, resolveBinding);
    return;
  }

  if (statement instanceof WindowDecl) {
    collectNativeIncludesFromExpression(statement.width, includes, resolveBinding);
    collectNativeIncludesFromExpression(statement.height, includes, resolveBinding);
    return;
  }

  if (statement instanceof DrawStmt) {
    collectNativeIncludesFromExpression(statement.x, includes, resolveBinding);
    collectNativeIncludesFromExpression(statement.y, includes, resolveBinding);
    return;
  }

  if (statement instanceof DrawRectStmt) {
    collectNativeIncludesFromExpression(statement.x, includes, resolveBinding);
    collectNativeIncludesFromExpression(statement.y, includes, resolveBinding);
    collectNativeIncludesFromExpression(statement.width, includes, resolveBinding);
    collectNativeIncludesFromExpression(statement.height, includes, resolveBinding);
    if (statement.colorExpr !== undefined) {
      collectNativeIncludesFromExpression(statement.colorExpr, includes, resolveBinding);
    }
    return;
  }

  if (statement instanceof DrawCircleStmt) {
    collectNativeIncludesFromExpression(statement.x, includes, resolveBinding);
    collectNativeIncludesFromExpression(statement.y, includes, resolveBinding);
    collectNativeIncludesFromExpression(statement.radius, includes, resolveBinding);
    if (statement.colorExpr !== undefined) {
      collectNativeIncludesFromExpression(statement.colorExpr, includes, resolveBinding);
    }
    return;
  }

  if (statement instanceof ReturnStmt) {
    if (statement.value !== undefined) {
      collectNativeIncludesFromExpression(statement.value, includes, resolveBinding);
    }
    return;
  }

  if (statement instanceof BlockStmt) {
    for (const child of statement.statements) {
      collectNativeIncludesFromStatement(child, includes, resolveBinding);
    }
    return;
  }

  if (statement instanceof IfStmt) {
    collectNativeIncludesFromExpression(statement.condition, includes, resolveBinding);
    collectNativeIncludesFromStatement(statement.thenBranch, includes, resolveBinding);

    if (statement.elseBranch !== undefined) {
      collectNativeIncludesFromStatement(statement.elseBranch, includes, resolveBinding);
    }
    return;
  }

  if (statement instanceof WhileStmt) {
    collectNativeIncludesFromExpression(statement.condition, includes, resolveBinding);
    collectNativeIncludesFromStatement(statement.body, includes, resolveBinding);
    return;
  }

  if (statement instanceof ForStmt) {
    collectNativeIncludesFromExpression(statement.iterable, includes, resolveBinding);
    collectNativeIncludesFromStatement(statement.body, includes, resolveBinding);
    return;
  }

  if (statement instanceof DeferStmt) {
    collectNativeIncludesFromStatement(statement.body, includes, resolveBinding);
    return;
  }

  if (statement instanceof MatchStmt) {
    collectNativeIncludesFromExpression(statement.subject, includes, resolveBinding);
    for (const arm of statement.arms) {
      if (arm.pattern !== null) {
        collectNativeIncludesFromExpression(arm.pattern, includes, resolveBinding);
      }
      collectNativeIncludesFromStatement(arm.body, includes, resolveBinding);
    }
    return;
  }

  if (statement instanceof ComponentDeclStmt) {
    for (const field of statement.fields) {
      collectNativeIncludesFromExpression(field.initializer, includes, resolveBinding);
    }
    return;
  }

  if (statement instanceof PrefabDeclStmt) {
    for (const property of statement.properties) {
      collectNativeIncludesFromExpression(property.value, includes, resolveBinding);
    }
    return;
  }

  if (statement instanceof EnumDeclStmt || statement instanceof ImportStmt) {
    return;
  }

  if (
    statement instanceof EntityDeclStmt ||
    statement instanceof ResourceDeclStmt ||
    statement instanceof SystemDeclStmt
  ) {
    for (const member of statement.members) {
      collectNativeIncludesFromStatement(member, includes, resolveBinding);
    }
    return;
  }

  if (statement instanceof ActionDeclStmt || statement instanceof TickDeclStmt) {
    collectNativeIncludesFromStatement(statement.body, includes, resolveBinding);
  }
}

function collectNativeIncludesFromExpression(
expression: Expr,
includes: Set<string>,
resolveBinding: (expression: CallExpr) => NativeBindingHandler | undefined,
): void {
  if (expression instanceof ArrayLiteralExpr) {
    for (const element of expression.elements) {
      collectNativeIncludesFromExpression(element, includes, resolveBinding);
    }
    return;
  }

  if (expression instanceof GroupingExpr) {
    collectNativeIncludesFromExpression(expression.expression, includes, resolveBinding);
    return;
  }

  if (expression instanceof UnaryExpr) {
    collectNativeIncludesFromExpression(expression.right, includes, resolveBinding);
    return;
  }

  if (expression instanceof CastExpr) {
    collectNativeIncludesFromExpression(expression.expression, includes, resolveBinding);
    return;
  }

  if (expression instanceof AwaitExpr) {
    collectNativeIncludesFromExpression(expression.expression, includes, resolveBinding);
    return;
  }

  if (expression instanceof BinaryExpr) {
    collectNativeIncludesFromExpression(expression.left, includes, resolveBinding);
    collectNativeIncludesFromExpression(expression.right, includes, resolveBinding);
    return;
  }

  if (expression instanceof RollExpr) {
    collectNativeIncludesFromExpression(expression.min, includes, resolveBinding);
    collectNativeIncludesFromExpression(expression.max, includes, resolveBinding);
    return;
  }

  if (expression instanceof SpawnExpr) {
    for (const argument of expression.args) {
      collectNativeIncludesFromExpression(argument, includes, resolveBinding);
    }
    return;
  }

  if (expression instanceof GetExpr) {
    collectNativeIncludesFromExpression(expression.object, includes, resolveBinding);
    return;
  }

  if (expression instanceof MemberCallExpr) {
    collectNativeIncludesFromExpression(expression.object, includes, resolveBinding);

    for (const argument of expression.args) {
      collectNativeIncludesFromExpression(argument, includes, resolveBinding);
    }

    return;
  }

  if (expression instanceof IndexExpr) {
    collectNativeIncludesFromExpression(expression.callee, includes, resolveBinding);
    collectNativeIncludesFromExpression(expression.index, includes, resolveBinding);
    return;
  }

  if (expression instanceof AssignmentExpr) {
    collectNativeIncludesFromAssignmentTarget(expression.target, includes, resolveBinding);
    collectNativeIncludesFromExpression(expression.value, includes, resolveBinding);
    return;
  }

  if (expression instanceof StructInitExpr) {
    for (const property of expression.properties) {
      collectNativeIncludesFromExpression(property.value, includes, resolveBinding);
    }
    return;
  }

  if (expression instanceof CallExpr) {
    if (expression.callee instanceof VariableExpr) {
      const nativeBinding = resolveBinding(expression);

      if (nativeBinding !== undefined) {
        for (const include of nativeBinding.requiredIncludes ?? []) {
          includes.add(include);
        }
      }
    } else {
      collectNativeIncludesFromExpression(expression.callee, includes, resolveBinding);
    }

    for (const argument of expression.args) {
      collectNativeIncludesFromExpression(argument, includes, resolveBinding);
    }
  }
}

function collectNativeIncludesFromAssignmentTarget(
target: AssignmentTarget,
includes: Set<string>,
resolveBinding: (expression: CallExpr) => NativeBindingHandler | undefined,
): void {
  if (target instanceof VariableExpr) {
    return;
  }

  if (target instanceof GetExpr) {
    collectNativeIncludesFromExpression(target.object, includes, resolveBinding);
    return;
  }

  collectNativeIncludesFromExpression(target.callee, includes, resolveBinding);
  collectNativeIncludesFromExpression(target.index, includes, resolveBinding);
}
