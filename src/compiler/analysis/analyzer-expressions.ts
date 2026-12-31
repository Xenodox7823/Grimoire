import { DiagnosticBag, type Diagnostic } from "../common/diagnostics";
import { Environment } from "./environment";
import type { ModuleGraph } from "../pipeline/compiler";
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
  PrefabDeclStmt,
  Program,
  ResourceDeclStmt,
  ReturnStmt,
  SpriteDecl,
  StructDeclStmt,
  SystemDeclStmt,
  TickDeclStmt,
  VarDeclStmt,
  WhileStmt,
  WindowDecl,
  UseComponentStmt,
  TypeRef,
  type Stmt,
  type EnumMember,
  type StructField,
  type TypeParameter,
} from "../frontend/ast/stmt";
import { OperatorTokenKind, type Token } from "../frontend/lexer/token";
import {
  getNativeBindings,
  resolveNativeBinding,
  type NativeBindingHandler,
} from "../backend/cpp/bindings";
import { getStdlibModule, isStdlibModulePath } from "../stdlib";
import {
  ArrayType,
  BOOLEAN_TYPE,
  BUILTIN_NATIVE_TYPES,
  COLOR_TYPE,
  EntityHandleType,
  ERROR_TYPE,
  FLOAT_TYPE,
  FunctionType,
  INT_TYPE,
  NULL_TYPE,
  NamedType,
  PrefabType,
  QueryType,
  SOUND_TYPE,
  SPRITE_TYPE,
  STRING_TYPE,
  TASK_TYPE,
  TaskType,
  TypeParameterType,
  NullableType,
  UNKNOWN_TYPE,
  VOID_TYPE,
  isArrayType,
  isAssignable,
  isBooleanType,
  isCastable,
  isEntityHandleType,
  isFloatType,
  isFunctionType,
  isIntType,
  isNamedType,
  isNumericType,
  isNullType,
  isPrefabType,
  isQueryBundleStructType,
  isQueryType,
  isSameType,
  isStringType,
  isTaskType,
  resolveBuiltinTypeName,
  unwrapNullableType,
  type CallableMemberInfo,
  type GrimoireType,
  type SymbolInfo,
} from "./types";
import { AnalyzerBase } from "./analyzer-base";

export abstract class ExpressionAnalyzer extends AnalyzerBase {
  protected analyzeExpression(expression: Expr, scope: Environment<SymbolInfo>): GrimoireType {
    if (expression instanceof LiteralExpr) {
      let inferred: GrimoireType;

      switch (typeof expression.value) {
        case "number":
          inferred = expression.token.lexeme.includes(".") ? FLOAT_TYPE : INT_TYPE;
          break;
        case "string":
          inferred = STRING_TYPE;
          break;
        case "boolean":
          inferred = BOOLEAN_TYPE;
          break;
        default:
          inferred = expression.value === null ? NULL_TYPE : VOID_TYPE;
      }

      this.nodeTypes.set(expression, inferred);
      return inferred;
    }

    if (expression instanceof ArrayLiteralExpr) {
      if (expression.elements.length === 0) {
        const type = new ArrayType(UNKNOWN_TYPE);
        this.nodeTypes.set(expression, type);
        return type;
      }

      const elementTypes = expression.elements.map((element) => this.analyzeExpression(element, scope));
      let elementType = elementTypes[0] ?? UNKNOWN_TYPE;

      for (const candidate of elementTypes.slice(1)) {
        if (!isSameType(elementType, candidate)) {
          this.report(
            expression.closingBracket,
            `Array elements must share the same type, received '${elementType.displayName}' and '${candidate.displayName}'.`,
          );
          elementType = ERROR_TYPE;
          break;
        }
      }

      const type = new ArrayType(elementType);
      this.nodeTypes.set(expression, type);
      return type;
    }

    if (expression instanceof GroupingExpr) {
      const type = this.analyzeExpression(expression.expression, scope);
      this.nodeTypes.set(expression, type);
      return type;
    }

    if (expression instanceof VariableExpr) {
      const symbol = scope.lookup(expression.name.lexeme);

      if (symbol === undefined) {
        this.report(expression.name, `Undefined symbol '${expression.name.lexeme}'.`);
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      this.nodeSymbols.set(expression, symbol);
      this.nodeTypes.set(expression, symbol.type);
      return symbol.type;
    }

    if (expression instanceof UnaryExpr) {
      const rightType = this.analyzeExpression(expression.right, scope);

      if (expression.operator.kind === OperatorTokenKind.MINUS && !isNumericType(rightType)) {
        this.report(
          expression.operator,
          `Unary '-' expects an int or float, received '${rightType.displayName}'.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      this.nodeTypes.set(expression, rightType);
      return rightType;
    }

    if (expression instanceof RollExpr) {
      const minType = this.analyzeExpression(expression.min, scope);
      const maxType = this.analyzeExpression(expression.max, scope);

      if (!isIntType(minType) || !isIntType(maxType)) {
        this.report(expression.keyword, "ROLL(min, max) expects int arguments.");
      }

      this.nodeTypes.set(expression, INT_TYPE);
      return INT_TYPE;
    }

    if (expression instanceof GetExpr) {
      const objectType = this.analyzeExpression(expression.object, scope);
      const memberOwnerType = this.resolveMemberOwnerType(objectType);

      if (memberOwnerType === undefined) {
        this.report(
          expression.name,
          `Only named game objects expose members, received '${objectType.displayName}'.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      const field = memberOwnerType.fields.get(expression.name.lexeme);

      if (field !== undefined) {
        const symbol: SymbolInfo = {
          name: field.name,
          kind: "field",
          type: field.type,
          mutable: field.mutable,
          declaration: field.declaration,
          owner: memberOwnerType,
        };
        this.nodeSymbols.set(expression, symbol);
        this.nodeTypes.set(expression, field.type);
        return field.type;
      }

      const callable = memberOwnerType.callables.get(expression.name.lexeme);

      if (callable !== undefined) {
        const symbol: SymbolInfo = {
          name: callable.name,
          kind: callable.kind,
          type: callable.type,
          mutable: false,
          declaration: callable.declaration,
          owner: memberOwnerType,
        };
        this.nodeSymbols.set(expression, symbol);
        this.nodeTypes.set(expression, callable.type);
        return callable.type;
      }

      this.report(
        expression.name,
        `'${memberOwnerType.displayName}' has no member named '${expression.name.lexeme}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    if (expression instanceof MemberCallExpr) {
      return this.analyzeMemberCall(expression, scope);
    }

    if (expression instanceof IndexExpr) {
      const calleeType = this.analyzeExpression(expression.callee, scope);
      const indexType = this.analyzeExpression(expression.index, scope);
      const elementType = this.vectorLikeElementType(calleeType);

      if (!isIntType(indexType)) {
        this.report(
          expression.closingBracket,
          `Array indices must be ints, received '${indexType.displayName}'.`,
        );
      }

      if (elementType === undefined) {
        this.report(
          expression.closingBracket,
          `Only arrays and query results can be indexed, received '${calleeType.displayName}'.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      this.nodeTypes.set(expression, elementType);
      return elementType;
    }

    if (expression instanceof CastExpr) {
      const sourceType = this.analyzeExpression(expression.expression, scope);
      const targetType = this.resolveTypeRef(expression.targetType);

      if (!isCastable(targetType, sourceType)) {
        this.report(
          expression.keyword,
          `Cannot cast '${sourceType.displayName}' to '${targetType.displayName}'.`,
        );
      }

      this.nodeTypes.set(expression, targetType);
      return targetType;
    }

    if (expression instanceof AwaitExpr) {
      return this.analyzeAwaitExpression(expression, scope);
    }

    if (expression instanceof SpawnExpr) {
      const targetType = this.resolvePrefabEntityType(expression.entityType);

      if (targetType === undefined || targetType.kind !== "entity") {
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      if (expression.args.length > 0) {
        for (const argument of expression.args) {
          this.analyzeExpression(argument, scope);
        }

        this.report(
          expression.keyword,
          "SPAWN does not accept constructor arguments yet. Use field defaults and component defaults.",
        );
      }

      const handleType = new EntityHandleType(targetType);
      this.nodeTypes.set(expression, handleType);
      return handleType;
    }

    if (expression instanceof StructInitExpr) {
      const structType = this.resolveVisibleNamedType(expression.structName.lexeme);

      if (structType === undefined || structType.kind !== "struct") {
        this.report(
          expression.structName,
          `'${expression.structName.lexeme}' is not a declared struct type.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      if (structType.typeParameters.length > 0) {
        this.report(
          expression.structName,
          `Generic struct '${structType.name}' requires explicit type arguments and is not yet supported in brace initializers.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      const seenProperties = new Set<string>();

      for (const property of expression.properties) {
        if (seenProperties.has(property.name.lexeme)) {
          this.report(property.name, `Duplicate struct property '${property.name.lexeme}'.`);
          continue;
        }

        seenProperties.add(property.name.lexeme);
        const field = structType.fields.get(property.name.lexeme);

        if (field === undefined) {
          this.report(
            property.name,
            `'${structType.displayName}' has no field named '${property.name.lexeme}'.`,
          );
          continue;
        }

        const valueType = this.analyzeExpression(property.value, scope);

        if (!isAssignable(field.type, valueType)) {
          this.report(
            property.name,
            `Cannot assign '${valueType.displayName}' to '${field.type.displayName}'.`,
          );
        }
      }

      this.nodeTypes.set(expression, structType);
      return structType;
    }

    if (expression instanceof CallExpr) {
      if (expression.typeArguments.length > 0) {
        return this.analyzeTypeConstructorCall(expression, scope) ?? ERROR_TYPE;
      }

      if (expression.callee instanceof VariableExpr) {
        const intrinsicType = this.analyzeCompilerIntrinsicCall(expression, scope);

        if (intrinsicType !== undefined) {
          return intrinsicType;
        }

        const nativeBindings = getNativeBindings(expression.callee.name.lexeme);

        if (nativeBindings.length > 0) {
          return this.analyzeNativeCall(expression, scope, nativeBindings);
        }

        const constructorType = this.analyzeTypeConstructorCall(expression, scope);

        if (constructorType !== undefined) {
          return constructorType;
        }
      }

      const calleeType = this.analyzeExpression(expression.callee, scope);

      if (!isFunctionType(calleeType)) {
        this.report(
          expression.closingParen,
          `Only callable actions can be invoked, received '${calleeType.displayName}'.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      this.validateCallArguments(
        expression.closingParen,
        expression.args,
        calleeType.parameters,
        scope,
      );
      const callType = calleeType.isAsync ? new TaskType(calleeType.returnType) : calleeType.returnType;
      this.nodeTypes.set(expression, callType);
      return callType;
    }

    if (expression instanceof AssignmentExpr) {
      return this.analyzeAssignmentExpression(expression, scope);
    }

    if (expression instanceof BinaryExpr) {
      const leftType = this.analyzeExpression(expression.left, scope);
      const rightType = this.analyzeExpression(expression.right, scope);
      const resultType = this.resolveBinaryType(leftType, rightType, expression.operator);
      this.nodeTypes.set(expression, resultType);
      return resultType;
    }

    this.nodeTypes.set(expression, ERROR_TYPE);
    return ERROR_TYPE;
  }

  protected analyzeCompilerIntrinsicCall(
    expression: CallExpr,
    scope: Environment<SymbolInfo>,
  ): GrimoireType | undefined {
    if (!(expression.callee instanceof VariableExpr)) {
      return undefined;
    }

    const calleeName = expression.callee.name.lexeme;

    if (calleeName === "wait") {
      expression.args.forEach((argument) => this.analyzeExpression(argument, scope));
      this.report(
        expression.closingParen,
        "'wait' can only be used as 'await wait(seconds)' inside an async fn.",
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    if (calleeName !== "instantiate" && calleeName !== "clone") {
      return undefined;
    }

    if (expression.args.length !== 1) {
      this.report(
        expression.closingParen,
        `'${calleeName}' expects exactly one prefab argument.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    const prefabType = this.analyzeExpression(expression.args[0] ?? expression.callee, scope);

    if (!isPrefabType(prefabType)) {
      this.report(
        expression.closingParen,
        `'${calleeName}' expects a prefab value, received '${prefabType.displayName}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    const handleType = new EntityHandleType(prefabType.entityType);
    this.nodeTypes.set(expression, handleType);
    return handleType;
  }

  protected analyzeAwaitExpression(
    expression: AwaitExpr,
    scope: Environment<SymbolInfo>,
  ): GrimoireType {
    const callableContext = this.callableStack[this.callableStack.length - 1];

    if (callableContext === undefined || !callableContext.isAsync) {
      this.report(expression.keyword, "'await' can only be used inside an async fn.");
    }

    if (
      expression.expression instanceof CallExpr &&
      expression.expression.callee instanceof VariableExpr &&
      expression.expression.callee.name.lexeme === "wait"
    ) {
      const waitCall = expression.expression;

      if (waitCall.args.length !== 1) {
        this.report(waitCall.closingParen, "'wait' expects exactly one seconds argument.");
      }

      const secondsType =
        waitCall.args[0] === undefined
          ? ERROR_TYPE
          : this.analyzeExpression(waitCall.args[0], scope);

      if (!isFloatType(secondsType) && !isIntType(secondsType)) {
        this.report(waitCall.closingParen, "'wait' expects an int or float seconds argument.");
      }

      this.nodeTypes.set(waitCall, new TaskType(VOID_TYPE));
      this.nodeTypes.set(expression, VOID_TYPE);
      return VOID_TYPE;
    }

    const awaitedType = this.analyzeExpression(expression.expression, scope);

    if (!isTaskType(awaitedType)) {
      this.report(
        expression.keyword,
        `await expects an async task or wait(seconds), received '${awaitedType.displayName}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    this.nodeTypes.set(expression, awaitedType.resultType);
    return awaitedType.resultType;
  }

  protected analyzeTypeConstructorCall(
    expression: CallExpr,
    scope: Environment<SymbolInfo>,
  ): GrimoireType | undefined {
    if (!(expression.callee instanceof VariableExpr)) {
      return undefined;
    }

    const symbol = scope.lookup(expression.callee.name.lexeme) ?? this.globalScope.lookup(expression.callee.name.lexeme);
    const namedType = symbol?.type instanceof NamedType ? symbol.type : undefined;

    if (namedType === undefined) {
      if (expression.typeArguments.length > 0) {
        this.report(
          expression.closingParen,
          `'${expression.callee.name.lexeme}' is not a generic type constructor.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      return undefined;
    }

    if (namedType.kind !== "struct" && namedType.kind !== "entity") {
      if (expression.typeArguments.length > 0) {
        this.report(
          expression.closingParen,
          `'${namedType.displayName}' cannot be constructed with type arguments.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      return undefined;
    }

    if (expression.args.length !== 0) {
      expression.args.forEach((argument) => this.analyzeExpression(argument, scope));
      this.report(
        expression.closingParen,
        "Type constructors currently do not accept positional arguments. Use field initializers instead.",
      );
    }

    const targetType = this.resolveTypeRef(
      new TypeRef(expression.callee.name, expression.typeArguments),
    );
    const valueType =
      targetType instanceof EntityHandleType ? targetType.entityType : targetType;

    if (!(valueType instanceof NamedType)) {
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    if (symbol === undefined) {
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    this.nodeSymbols.set(expression.callee, symbol);
    this.nodeTypes.set(expression.callee, symbol.type);
    this.nodeTypes.set(expression, valueType);
    return valueType;
  }

  protected analyzeMemberCall(
    expression: MemberCallExpr,
    scope: Environment<SymbolInfo>,
  ): GrimoireType {
    const objectType = this.analyzeExpression(expression.object, scope);

    if (isArrayType(objectType) || isQueryType(objectType)) {
      return this.analyzeArrayMemberCall(expression, scope, objectType);
    }

    const memberOwnerType = this.resolveMemberOwnerType(objectType);

    if (memberOwnerType === undefined) {
      this.report(
        expression.name,
        `Only arrays and named game objects expose methods, received '${objectType.displayName}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    const callable = memberOwnerType.callables.get(expression.name.lexeme);

    if (callable === undefined) {
      this.report(
        expression.name,
        `'${memberOwnerType.displayName}' has no method named '${expression.name.lexeme}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    this.validateCallArguments(
      expression.closingParen,
      expression.args,
      callable.type.parameters,
      scope,
    );

    const symbol: SymbolInfo = {
      name: callable.name,
      kind: callable.kind,
      type: callable.type,
      mutable: false,
      declaration: callable.declaration,
      owner: memberOwnerType,
    };

    this.nodeSymbols.set(expression, symbol);
    const callType = callable.type.isAsync
      ? new TaskType(callable.type.returnType)
      : callable.type.returnType;
    this.nodeTypes.set(expression, callType);
    return callType;
  }

  protected resolveMemberOwnerType(type: GrimoireType): NamedType | undefined {
    if (isEntityHandleType(type)) {
      return type.entityType;
    }

    return type instanceof NamedType ? type : undefined;
  }

  protected vectorLikeElementType(type: GrimoireType): GrimoireType | undefined {
    if (type instanceof ArrayType) {
      return type.elementType;
    }

    if (type instanceof QueryType) {
      return new EntityHandleType(type.entityType);
    }

    return undefined;
  }

  protected analyzeArrayMemberCall(
    expression: MemberCallExpr,
    scope: Environment<SymbolInfo>,
    arrayType: ArrayType | QueryType,
  ): GrimoireType {
    const elementType =
      arrayType instanceof ArrayType
        ? arrayType.elementType
        : new EntityHandleType(arrayType.entityType);

    switch (expression.name.lexeme) {
      case "push": {
        if (expression.args.length !== 1) {
          this.report(expression.closingParen, "Array method 'push' expects exactly 1 argument.");
        }

        const valueType =
          expression.args[0] === undefined
            ? ERROR_TYPE
            : this.analyzeExpression(expression.args[0], scope);

        if (!isAssignable(elementType, valueType)) {
          this.report(
            expression.closingParen,
            `Array method 'push' expects '${elementType.displayName}' but received '${valueType.displayName}'.`,
          );
        }

        this.ensureMutableReceiver(expression.object, scope, expression.name);
        this.nodeTypes.set(expression, VOID_TYPE);
        return VOID_TYPE;
      }
      case "pop":
      case "clear":
        if (expression.args.length !== 0) {
          this.report(
            expression.closingParen,
            `Array method '${expression.name.lexeme}' does not accept arguments.`,
          );
        }

        this.ensureMutableReceiver(expression.object, scope, expression.name);
        this.nodeTypes.set(expression, VOID_TYPE);
        return VOID_TYPE;
      case "length":
        if (expression.args.length !== 0) {
          this.report(expression.closingParen, "Array method 'length' does not accept arguments.");
        }

        this.nodeTypes.set(expression, INT_TYPE);
        return INT_TYPE;
      default:
        this.report(
          expression.name,
          `Unknown array method '${expression.name.lexeme}'. Supported methods are push, pop, clear, and length.`,
        );
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
    }
  }

  protected analyzeAssignmentExpression(
    expression: AssignmentExpr,
    scope: Environment<SymbolInfo>,
  ): GrimoireType {
    const valueType = this.analyzeExpression(expression.value, scope);

    if (expression.target instanceof VariableExpr) {
      const symbol = scope.lookup(expression.target.name.lexeme);

      if (symbol === undefined) {
        this.report(expression.target.name, `Undefined symbol '${expression.target.name.lexeme}'.`);
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      if (!symbol.mutable) {
        this.report(expression.target.name, `'${symbol.name}' is immutable.`);
      }

      const resultType = this.applyAssignmentOperator(
        expression.operator,
        symbol.type,
        valueType,
      );
      this.nodeSymbols.set(expression.target, symbol);
      this.nodeTypes.set(expression, resultType);
      return resultType;
    }

    if (expression.target instanceof IndexExpr) {
      const arrayType = this.analyzeExpression(expression.target.callee, scope);
      const indexType = this.analyzeExpression(expression.target.index, scope);
      const elementType = this.vectorLikeElementType(arrayType);

      if (!isIntType(indexType)) {
        this.report(
          expression.operator,
          `Array indices must be ints, received '${indexType.displayName}'.`,
        );
      }

      if (elementType === undefined) {
        this.report(expression.operator, "Only array and query elements can be assigned through indexing.");
        this.nodeTypes.set(expression, ERROR_TYPE);
        return ERROR_TYPE;
      }

      const resultType = this.applyAssignmentOperator(
        expression.operator,
        elementType,
        valueType,
      );
      this.nodeTypes.set(expression, resultType);
      return resultType;
    }

    const objectType = this.analyzeExpression(expression.target.object, scope);
    const memberOwnerType = this.resolveMemberOwnerType(objectType);

    if (memberOwnerType === undefined) {
      this.report(expression.operator, "Only entity/component/system/resource fields can be assigned.");
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    const field = memberOwnerType.fields.get(expression.target.name.lexeme);

    if (field === undefined) {
      this.report(
        expression.target.name,
        `'${memberOwnerType.displayName}' has no mutable field '${expression.target.name.lexeme}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    if (!field.mutable) {
      this.report(expression.target.name, `'${field.name}' is immutable.`);
    }

    const resultType = this.applyAssignmentOperator(expression.operator, field.type, valueType);
    this.nodeTypes.set(expression, resultType);
    return resultType;
  }

  protected applyAssignmentOperator(
    operator: Token,
    targetType: GrimoireType,
    valueType: GrimoireType,
  ): GrimoireType {
    if (operator.kind === OperatorTokenKind.ASSIGN) {
      if (!isAssignable(targetType, valueType)) {
        this.report(
          operator,
          `Cannot assign '${valueType.displayName}' to '${targetType.displayName}'.`,
        );
      }

      return targetType;
    }

    const binaryOperator = this.compoundToBinaryOperator(operator.kind as OperatorTokenKind);
    const resultType = this.resolveBinaryType(targetType, valueType, {
      ...operator,
      kind: binaryOperator,
    });

    if (!isAssignable(targetType, resultType)) {
      this.report(
        operator,
        `Result of '${operator.lexeme}' is '${resultType.displayName}', which cannot be assigned to '${targetType.displayName}'.`,
      );
    }

    return targetType;
  }

  protected compoundToBinaryOperator(kind: OperatorTokenKind): OperatorTokenKind {
    switch (kind) {
      case OperatorTokenKind.PLUS_EQUAL:
        return OperatorTokenKind.PLUS;
      case OperatorTokenKind.MINUS_EQUAL:
        return OperatorTokenKind.MINUS;
      case OperatorTokenKind.STAR_EQUAL:
        return OperatorTokenKind.STAR;
      case OperatorTokenKind.SLASH_EQUAL:
        return OperatorTokenKind.SLASH;
      default:
        return kind;
    }
  }

  protected resolveBinaryType(
    leftType: GrimoireType,
    rightType: GrimoireType,
    operator: Token,
  ): GrimoireType {
    switch (operator.kind) {
      case OperatorTokenKind.PLUS:
        if (isStringType(leftType) && isStringType(rightType)) {
          return STRING_TYPE;
        }

        if (isNumericType(leftType) && isNumericType(rightType) && isSameType(leftType, rightType)) {
          return leftType;
        }

        this.report(
          operator,
          `Operator '+' expects strings or matching numeric types, received '${leftType.displayName}' and '${rightType.displayName}'.`,
        );
        return ERROR_TYPE;
      case OperatorTokenKind.MINUS:
      case OperatorTokenKind.STAR:
      case OperatorTokenKind.SLASH:
        if (isNumericType(leftType) && isNumericType(rightType) && isSameType(leftType, rightType)) {
          return leftType;
        }

        this.report(
          operator,
          `Operator '${operator.lexeme}' expects matching int or float operands.`,
        );
        return ERROR_TYPE;
      case OperatorTokenKind.MODULO:
        if (isIntType(leftType) && isIntType(rightType)) {
          return INT_TYPE;
        }

        this.report(operator, "Operator '%' expects int operands.");
        return ERROR_TYPE;
      case OperatorTokenKind.GREATER:
      case OperatorTokenKind.GREATER_EQUAL:
      case OperatorTokenKind.LESS:
      case OperatorTokenKind.LESS_EQUAL:
        if (isNumericType(leftType) && isNumericType(rightType) && isSameType(leftType, rightType)) {
          return BOOLEAN_TYPE;
        }

        this.report(
          operator,
          `Comparison '${operator.lexeme}' expects matching int or float operands.`,
        );
        return ERROR_TYPE;
      case OperatorTokenKind.EQUAL_EQUAL:
      case OperatorTokenKind.BANG_EQUAL:
        if (
          (isAssignable(leftType, rightType) && isAssignable(rightType, leftType)) ||
          this.canCompareNullableEquality(leftType, rightType)
        ) {
          return BOOLEAN_TYPE;
        }

        this.report(
          operator,
          `Cannot compare '${leftType.displayName}' with '${rightType.displayName}'.`,
        );
        return ERROR_TYPE;
      case OperatorTokenKind.QUESTION_QUESTION: {
        if (leftType === NULL_TYPE) {
          return rightType;
        }

        if (leftType === ERROR_TYPE || leftType === UNKNOWN_TYPE) {
          return rightType;
        }

        if (!(leftType instanceof NullableType)) {
          this.report(
            operator,
            `Null-coalescing operator '??' expects a nullable left-hand side, received '${leftType.displayName}'.`,
          );
          return ERROR_TYPE;
        }

        const innerType = leftType.baseType;
        if (isAssignable(rightType, innerType)) {
          return rightType;
        }

        if (isAssignable(innerType, rightType)) {
          return innerType;
        }

        this.report(
          operator,
          `Null-coalescing operator '??' fallback '${rightType.displayName}' is incompatible with '${innerType.displayName}'.`,
        );
        return ERROR_TYPE;
      }
      case OperatorTokenKind.AND_AND:
      case OperatorTokenKind.OR_OR:
        if (isBooleanType(leftType) && isBooleanType(rightType)) {
          return BOOLEAN_TYPE;
        }

        this.report(
          operator,
          `Logical operator '${operator.lexeme}' expects boolean operands.`,
        );
        return ERROR_TYPE;
      default:
        return ERROR_TYPE;
    }
  }

  protected validateCallArguments(
    closingToken: Token,
    args: readonly Expr[],
    parameterTypes: readonly GrimoireType[],
    scope: Environment<SymbolInfo>,
  ): void {
    if (parameterTypes.length !== args.length) {
      this.report(
        closingToken,
        `Expected ${parameterTypes.length} arguments but received ${args.length}.`,
      );
    }

    args.forEach((arg, index) => {
      const argumentType = this.analyzeExpression(arg, scope);
      const parameterType = parameterTypes[index];

      if (parameterType !== undefined && !isAssignable(parameterType, argumentType)) {
        this.report(
          closingToken,
          `Argument ${index + 1} expects '${parameterType.displayName}' but received '${argumentType.displayName}'.`,
        );
      }
    });
  }

  protected ensureMutableReceiver(
    receiver: Expr,
    scope: Environment<SymbolInfo>,
    token: Token,
  ): void {
    if (receiver instanceof VariableExpr) {
      const symbol = scope.lookup(receiver.name.lexeme);

      if (symbol !== undefined && !symbol.mutable) {
        this.report(token, `'${symbol.name}' is immutable.`);
      }

      return;
    }

    if (receiver instanceof GetExpr) {
      const objectType = this.analyzeExpression(receiver.object, scope);
      const memberOwnerType = this.resolveMemberOwnerType(objectType);

      if (memberOwnerType !== undefined) {
        const field = memberOwnerType.fields.get(receiver.name.lexeme);

        if (field !== undefined && !field.mutable) {
          this.report(token, `'${field.name}' is immutable.`);
        }
      }

      return;
    }

    this.report(token, "This array method requires a mutable array variable or field.");
  }

  protected analyzeNativeCall(
    expression: CallExpr,
    scope: Environment<SymbolInfo>,
    bindings: readonly NativeBindingHandler[],
  ): GrimoireType {
    const argumentTypes = expression.args.map((arg) => this.analyzeExpression(arg, scope));
    const calleeName =
      expression.callee instanceof VariableExpr ? expression.callee.name.lexeme : "native";
    const binding = resolveNativeBinding(calleeName, argumentTypes) ?? bindings[0];

    if (binding === undefined) {
      this.report(
        expression.closingParen,
        `Unknown native overload for '${calleeName}'.`,
      );
      this.nodeTypes.set(expression, ERROR_TYPE);
      return ERROR_TYPE;
    }

    const calleeType = new FunctionType(
      calleeName,
      binding.parameterTypes,
      binding.returnType,
    );
    this.nodeTypes.set(expression.callee, calleeType);

    if (binding.parameterTypes.length !== expression.args.length) {
      this.report(
        expression.closingParen,
        `Expected ${binding.parameterTypes.length} arguments but received ${expression.args.length}.`,
      );
    }

    argumentTypes.forEach((argumentType, index) => {
      const arg = expression.args[index];
      const parameterType = binding.parameterTypes[index];

      if (parameterType !== undefined && !isAssignable(parameterType, argumentType)) {
        this.report(
          expression.closingParen,
          `Argument ${index + 1} expects '${parameterType.displayName}' but received '${argumentType.displayName}'.`,
        );
      }

      if (
        (binding.literalArgumentIndexes?.includes(index) ?? false) &&
        !(arg instanceof LiteralExpr && typeof arg.value === "string")
      ) {
        this.report(
          expression.closingParen,
          `Native function '${calleeName}' currently requires string literal arguments.`,
        );
      }
    });

    this.nodeTypes.set(expression, binding.returnType);
    return binding.returnType;
  }

  protected canCompareNullableEquality(leftType: GrimoireType, rightType: GrimoireType): boolean {
    return (
      (leftType instanceof NullableType && (rightType === NULL_TYPE || isAssignable(leftType, rightType))) ||
      (rightType instanceof NullableType && (leftType === NULL_TYPE || isAssignable(rightType, leftType)))
    );
  }

}
