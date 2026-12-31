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
  type Expr,
} from "./expr";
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
  Program,
  PrefabDeclStmt,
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
  type Parameter,
  type Stmt,
  type TypeParameter,
} from "./stmt";

export function printAst(program: Program): string {
  return JSON.stringify(serializeProgram(program), null, 2);
}

function serializeProgram(program: Program): object {
  return {
    kind: "Program",
    statements: program.statements.map((statement) => serializeStmt(statement)),
  };
}

function serializeStmt(statement: Stmt): object {
  if (statement instanceof ExpressionStmt) {
    return {
      kind: statement.kind,
      expression: serializeExpr(statement.expression),
    };
  }

  if (statement instanceof BlockStmt) {
    return {
      kind: statement.kind,
      statements: statement.statements.map((child) => serializeStmt(child)),
    };
  }

  if (statement instanceof IfStmt) {
    return {
      kind: statement.kind,
      condition: serializeExpr(statement.condition),
      thenBranch: serializeStmt(statement.thenBranch),
      elseBranch: statement.elseBranch === undefined ? null : serializeStmt(statement.elseBranch),
    };
  }

  if (statement instanceof WhileStmt) {
    return {
      kind: statement.kind,
      condition: serializeExpr(statement.condition),
      body: serializeStmt(statement.body),
    };
  }

  if (statement instanceof ForStmt) {
    return {
      kind: statement.kind,
      iterator: statement.iterator.lexeme,
      iterable: serializeExpr(statement.iterable),
      body: serializeStmt(statement.body),
    };
  }

  if (statement instanceof BreakStmt || statement instanceof ContinueStmt) {
    return {
      kind: statement.kind,
    };
  }

  if (statement instanceof DeferStmt) {
    return {
      kind: statement.kind,
      body: serializeStmt(statement.body),
    };
  }

  if (statement instanceof MatchStmt) {
    return {
      kind: statement.kind,
      subject: serializeExpr(statement.subject),
      arms: statement.arms.map((arm) => ({
        pattern: arm.pattern === null ? "_" : serializeExpr(arm.pattern),
        body: serializeStmt(arm.body),
      })),
    };
  }

  if (statement instanceof ReturnStmt) {
    return {
      kind: statement.kind,
      value: statement.value === undefined ? null : serializeExpr(statement.value),
    };
  }

  if (statement instanceof VarDeclStmt) {
    return {
      kind: statement.kind,
      bindingKind: statement.bindingKind,
      name: statement.name.lexeme,
      declaredType: statement.declaredType === undefined ? null : serializeTypeRef(statement.declaredType),
      initializer: serializeExpr(statement.initializer),
    };
  }

  if (statement instanceof DestroyStmt) {
    return {
      kind: statement.kind,
      target: serializeExpr(statement.target),
    };
  }

  if (statement instanceof WindowDecl) {
    return {
      kind: statement.kind,
      width: serializeExpr(statement.width),
      height: serializeExpr(statement.height),
      title: statement.title.literal,
    };
  }

  if (statement instanceof SpriteDecl) {
    return {
      kind: statement.kind,
      name: statement.name.lexeme,
      path: statement.path.literal,
    };
  }

  if (statement instanceof DrawStmt) {
    return {
      kind: statement.kind,
      sprite: statement.sprite.lexeme,
      x: serializeExpr(statement.x),
      y: serializeExpr(statement.y),
      color: statement.color?.literal ?? statement.color?.lexeme ?? null,
    };
  }

  if (statement instanceof DrawRectStmt) {
    return {
      kind: statement.kind,
      x: serializeExpr(statement.x),
      y: serializeExpr(statement.y),
      width: serializeExpr(statement.width),
      height: serializeExpr(statement.height),
      color: statement.colorExpr
        ? serializeExpr(statement.colorExpr)
        : statement.color?.literal ?? statement.color?.lexeme ?? null,
    };
  }

  if (statement instanceof DrawCircleStmt) {
    return {
      kind: statement.kind,
      x: serializeExpr(statement.x),
      y: serializeExpr(statement.y),
      radius: serializeExpr(statement.radius),
      color: statement.colorExpr
        ? serializeExpr(statement.colorExpr)
        : statement.color?.literal ?? statement.color?.lexeme ?? null,
    };
  }

  if (statement instanceof ClearStmt) {
    return {
      kind: statement.kind,
      color: statement.color.literal ?? statement.color.lexeme,
    };
  }

  if (statement instanceof ActionDeclStmt) {
    return {
      kind: statement.kind,
      exported: statement.isExported,
      async: statement.isAsync,
      name: statement.name.lexeme,
      parameters: statement.parameters.map((parameter) => serializeParameter(parameter)),
      returnType: statement.returnType === undefined ? null : serializeTypeRef(statement.returnType),
      body: serializeStmt(statement.body),
    };
  }

  if (statement instanceof TickDeclStmt) {
    return {
      kind: statement.kind,
      parameters: statement.parameters.map((parameter) => serializeParameter(parameter)),
      returnType: statement.returnType === undefined ? null : serializeTypeRef(statement.returnType),
      body: serializeStmt(statement.body),
    };
  }

  if (statement instanceof EntityDeclStmt) {
    return {
      kind: statement.kind,
      exported: statement.isExported,
      name: statement.name.lexeme,
      typeParameters: statement.typeParameters.map((parameter) => serializeTypeParameter(parameter)),
      members: statement.members.map((member) => serializeStmt(member)),
    };
  }

  if (statement instanceof ComponentDeclStmt) {
    return {
      kind: statement.kind,
      exported: statement.isExported,
      name: statement.name.lexeme,
      fields: statement.fields.map((field) => serializeStmt(field)),
    };
  }

  if (statement instanceof SystemDeclStmt) {
    return {
      kind: statement.kind,
      exported: statement.isExported,
      name: statement.name.lexeme,
      members: statement.members.map((member) => serializeStmt(member)),
    };
  }

  if (statement instanceof ResourceDeclStmt) {
    return {
      kind: statement.kind,
      exported: statement.isExported,
      name: statement.name.lexeme,
      members: statement.members.map((member) => serializeStmt(member)),
    };
  }

  if (statement instanceof EnumDeclStmt) {
    return {
      kind: statement.kind,
      exported: statement.isExported,
      name: statement.name.lexeme,
      members: statement.members.map((member) => member.name.lexeme),
    };
  }

  if (statement instanceof StructDeclStmt) {
    return {
      kind: statement.kind,
      exported: statement.isExported,
      name: statement.name.lexeme,
      typeParameters: statement.typeParameters.map((parameter) => serializeTypeParameter(parameter)),
      fields: statement.fields.map((field) => ({
        name: field.name.lexeme,
        type: serializeTypeRef(field.type),
      })),
    };
  }

  if (statement instanceof PrefabDeclStmt) {
    return {
      kind: statement.kind,
      exported: statement.isExported,
      name: statement.name.lexeme,
      entityType: serializeTypeRef(statement.entityType),
      properties: statement.properties.map((property) => ({
        name: property.name.lexeme,
        value: serializeExpr(property.value),
      })),
    };
  }

  if (statement instanceof ImportStmt) {
    return {
      kind: statement.kind,
      specifiers: statement.specifiers.map((specifier) => specifier.name.lexeme),
      path: statement.path.literal,
    };
  }

  if (statement instanceof UseComponentStmt) {
    return {
      kind: statement.kind,
      componentName: statement.componentName.lexeme,
    };
  }

  return {
    kind: statement.kind,
  };
}

function serializeExpr(expression: Expr): object {
  if (expression instanceof LiteralExpr) {
    return {
      kind: expression.kind,
      value: expression.value,
    };
  }

  if (expression instanceof VariableExpr) {
    return {
      kind: expression.kind,
      name: expression.name.lexeme,
    };
  }

  if (expression instanceof ArrayLiteralExpr) {
    return {
      kind: expression.kind,
      elements: expression.elements.map((element) => serializeExpr(element)),
    };
  }

  if (expression instanceof GroupingExpr) {
    return {
      kind: expression.kind,
      expression: serializeExpr(expression.expression),
    };
  }

  if (expression instanceof UnaryExpr) {
    return {
      kind: expression.kind,
      operator: expression.operator.lexeme,
      right: serializeExpr(expression.right),
    };
  }

  if (expression instanceof CastExpr) {
    return {
      kind: expression.kind,
      expression: serializeExpr(expression.expression),
      targetType: serializeTypeRef(expression.targetType),
    };
  }

  if (expression instanceof AwaitExpr) {
    return {
      kind: expression.kind,
      expression: serializeExpr(expression.expression),
    };
  }

  if (expression instanceof SpawnExpr) {
    return {
      kind: expression.kind,
      entityType: serializeTypeRef(expression.entityType),
      args: expression.args.map((arg) => serializeExpr(arg)),
    };
  }

  if (expression instanceof BinaryExpr) {
    return {
      kind: expression.kind,
      operator: expression.operator.lexeme,
      left: serializeExpr(expression.left),
      right: serializeExpr(expression.right),
    };
  }

  if (expression instanceof RollExpr) {
    return {
      kind: expression.kind,
      min: serializeExpr(expression.min),
      max: serializeExpr(expression.max),
    };
  }

  if (expression instanceof GetExpr) {
    return {
      kind: expression.kind,
      object: serializeExpr(expression.object),
      name: expression.name.lexeme,
    };
  }

  if (expression instanceof IndexExpr) {
    return {
      kind: expression.kind,
      callee: serializeExpr(expression.callee),
      index: serializeExpr(expression.index),
    };
  }

  if (expression instanceof CallExpr) {
    return {
      kind: expression.kind,
      callee: serializeExpr(expression.callee),
      args: expression.args.map((arg) => serializeExpr(arg)),
      typeArguments: expression.typeArguments.map((argument) => serializeTypeRef(argument)),
    };
  }

  if (expression instanceof MemberCallExpr) {
    return {
      kind: expression.kind,
      object: serializeExpr(expression.object),
      name: expression.name.lexeme,
      args: expression.args.map((arg) => serializeExpr(arg)),
    };
  }

  if (expression instanceof StructInitExpr) {
    return {
      kind: expression.kind,
      structName: expression.structName.lexeme,
      properties: expression.properties.map((property) => ({
        name: property.name.lexeme,
        value: serializeExpr(property.value),
      })),
    };
  }

  if (expression instanceof AssignmentExpr) {
    return {
      kind: expression.kind,
      target: serializeExpr(expression.target),
      value: serializeExpr(expression.value),
    };
  }

  return {
    kind: expression.kind,
  };
}

function serializeTypeRef(typeRef: TypeRef): object {
  return {
    name: typeRef.name.lexeme,
    typeArguments: typeRef.typeArguments.map((argument) => serializeTypeRef(argument)),
    arrayDepth: typeRef.arrayDepth,
    nullable: typeRef.nullable,
  };
}

function serializeParameter(parameter: Parameter): object {
  return {
    name: parameter.name.lexeme,
    type: serializeTypeRef(parameter.type),
  };
}

function serializeTypeParameter(parameter: TypeParameter): object {
  return {
    name: parameter.name.lexeme,
  };
}
