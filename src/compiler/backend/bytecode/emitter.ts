import {
  AssignmentExpr,
  BinaryExpr,
  CallExpr,
  GroupingExpr,
  LiteralExpr,
  VariableExpr,
  type Expr,
} from "../../frontend/ast/expr";
import {
  ExpressionStmt,
  IfStmt,
  VarDeclStmt,
  WhileStmt,
  type Stmt,
} from "../../frontend/ast/stmt";
import { OperatorTokenKind } from "../../frontend/lexer/token";
import { type AnalyzedProgram } from "../../analysis/analyzer";

export const GRIMVM_MAGIC = "GRIMVM01";
export const GRIMVM_VERSION = 1;

export const enum VmOpcode {
  PUSH_INT = 0x01,
  ADD = 0x02,
  SUB = 0x03,
  MUL = 0x04,
  DIV = 0x05,
  CMP_EQ = 0x06,
  CMP_LT = 0x07,
  CMP_GT = 0x08,
  LOAD_LOCAL = 0x09,
  STORE_LOCAL = 0x0a,
  JMP = 0x0b,
  JMP_IF_FALSE = 0x0c,
  HOST_DRAW_RECT = 0x0d,
  HOST_DRAW_CIRCLE = 0x0e,
  HOST_KEY_DOWN = 0x0f,
  HOST_SPAWN = 0x10,
  POP = 0x11,
  CALL = 0x12,
  RET = 0x13,
  MOD = 0x15,
  NEG = 0x16,
  HOST_VOXEL_SET = 0x17,
  HOST_VOXEL_GET = 0x18,
  HALT = 0xff,
}

export interface VmInstruction {
  readonly opcode: VmOpcode;
  readonly operand: number;
}

/**
 * Option B backend: compiles a safe subset of Grimoire expressions/statements
 * into compact binary `GRIMVM01` bytecode for sandboxed execution inside
 * `blood_engine/vm.blood` (gas-metered, zero arbitrary FFI/FS access).
 */
export class BytecodeEmitter {
  private instructions: VmInstruction[] = [];
  private locals = new Map<string, number>();

  public emit(analyzed: AnalyzedProgram): Uint8Array {
    this.instructions = [];
    this.locals = new Map<string, number>();

    for (const stmt of analyzed.program.statements) {
      this.emitStmt(stmt);
    }

    this.instructions.push({ opcode: VmOpcode.HALT, operand: 0 });
    return encodeBytecode(this.instructions);
  }

  private emitStmt(stmt: Stmt): void {
    if (stmt instanceof VarDeclStmt) {
      this.emitExpr(stmt.initializer);
      const slot = this.ensureLocal(stmt.name.lexeme);
      this.instructions.push({ opcode: VmOpcode.STORE_LOCAL, operand: slot });
      return;
    }

    if (stmt instanceof ExpressionStmt) {
      this.emitExpr(stmt.expression);
      this.instructions.push({ opcode: VmOpcode.POP, operand: 0 });
      return;
    }

    if (stmt instanceof IfStmt) {
      this.emitExpr(stmt.condition);
      const jmpIndex = this.instructions.length;
      this.instructions.push({ opcode: VmOpcode.JMP_IF_FALSE, operand: 0 });
      for (const inner of stmt.thenBranch.statements) {
        this.emitStmt(inner);
      }
      if (stmt.elseBranch !== undefined) {
        const endJmp = this.instructions.length;
        this.instructions.push({ opcode: VmOpcode.JMP, operand: 0 });
        this.patch(jmpIndex, this.instructions.length);
        if (stmt.elseBranch instanceof IfStmt) {
          this.emitStmt(stmt.elseBranch);
        } else {
          for (const inner of stmt.elseBranch.statements) {
            this.emitStmt(inner);
          }
        }
        this.patch(endJmp, this.instructions.length);
      } else {
        this.patch(jmpIndex, this.instructions.length);
      }
      return;
    }

    if (stmt instanceof WhileStmt) {
      const loopStart = this.instructions.length;
      this.emitExpr(stmt.condition);
      const exitJmp = this.instructions.length;
      this.instructions.push({ opcode: VmOpcode.JMP_IF_FALSE, operand: 0 });
      for (const inner of stmt.body.statements) {
        this.emitStmt(inner);
      }
      this.instructions.push({ opcode: VmOpcode.JMP, operand: loopStart });
      this.patch(exitJmp, this.instructions.length);
    }
  }

  private emitExpr(expr: Expr): void {
    if (expr instanceof LiteralExpr) {
      if (typeof expr.value === "number") {
        this.instructions.push({ opcode: VmOpcode.PUSH_INT, operand: Math.trunc(expr.value) });
        return;
      }
      if (typeof expr.value === "boolean") {
        this.instructions.push({ opcode: VmOpcode.PUSH_INT, operand: expr.value ? 1 : 0 });
        return;
      }
      this.instructions.push({ opcode: VmOpcode.PUSH_INT, operand: 0 });
      return;
    }

    if (expr instanceof VariableExpr) {
      const slot = this.locals.get(expr.name.lexeme) ?? 0;
      this.instructions.push({ opcode: VmOpcode.LOAD_LOCAL, operand: slot });
      return;
    }

    if (expr instanceof GroupingExpr) {
      this.emitExpr(expr.expression);
      return;
    }

    if (expr instanceof AssignmentExpr && expr.target instanceof VariableExpr) {
      this.emitExpr(expr.value);
      const slot = this.ensureLocal(expr.target.name.lexeme);
      if (expr.operator.kind !== OperatorTokenKind.ASSIGN) {
        this.instructions.push({ opcode: VmOpcode.LOAD_LOCAL, operand: slot });
        switch (expr.operator.kind) {
          case OperatorTokenKind.PLUS_EQUAL:
            this.instructions.push({ opcode: VmOpcode.ADD, operand: 0 });
            break;
          case OperatorTokenKind.MINUS_EQUAL:
            this.instructions.push({ opcode: VmOpcode.SUB, operand: 0 });
            break;
          case OperatorTokenKind.STAR_EQUAL:
            this.instructions.push({ opcode: VmOpcode.MUL, operand: 0 });
            break;
          case OperatorTokenKind.SLASH_EQUAL:
            this.instructions.push({ opcode: VmOpcode.DIV, operand: 0 });
            break;
          default:
            break;
        }
      }
      this.instructions.push({ opcode: VmOpcode.STORE_LOCAL, operand: slot });
      this.instructions.push({ opcode: VmOpcode.LOAD_LOCAL, operand: slot });
      return;
    }

    if (expr instanceof BinaryExpr) {
      this.emitExpr(expr.left);
      this.emitExpr(expr.right);
      switch (expr.operator.kind) {
        case OperatorTokenKind.PLUS:
          this.instructions.push({ opcode: VmOpcode.ADD, operand: 0 });
          return;
        case OperatorTokenKind.MINUS:
          this.instructions.push({ opcode: VmOpcode.SUB, operand: 0 });
          return;
        case OperatorTokenKind.STAR:
          this.instructions.push({ opcode: VmOpcode.MUL, operand: 0 });
          return;
        case OperatorTokenKind.SLASH:
          this.instructions.push({ opcode: VmOpcode.DIV, operand: 0 });
          return;
        case OperatorTokenKind.MODULO:
          this.instructions.push({ opcode: VmOpcode.MOD, operand: 0 });
          return;
        case OperatorTokenKind.EQUAL_EQUAL:
          this.instructions.push({ opcode: VmOpcode.CMP_EQ, operand: 0 });
          return;
        case OperatorTokenKind.LESS:
          this.instructions.push({ opcode: VmOpcode.CMP_LT, operand: 0 });
          return;
        case OperatorTokenKind.GREATER:
          this.instructions.push({ opcode: VmOpcode.CMP_GT, operand: 0 });
          return;
        default:
          return;
      }
    }

    if (expr instanceof CallExpr && expr.callee instanceof VariableExpr) {
      const name = expr.callee.name.lexeme;
      for (const arg of expr.args) {
        this.emitExpr(arg);
      }
      if (name === "drawRectVm") {
        this.instructions.push({ opcode: VmOpcode.HOST_DRAW_RECT, operand: 0 });
        this.instructions.push({ opcode: VmOpcode.PUSH_INT, operand: 0 });
        return;
      }
      if (name === "drawCircleVm") {
        this.instructions.push({ opcode: VmOpcode.HOST_DRAW_CIRCLE, operand: 0 });
        this.instructions.push({ opcode: VmOpcode.PUSH_INT, operand: 0 });
        return;
      }
      if (name === "keyDownVm") {
        this.instructions.push({ opcode: VmOpcode.HOST_KEY_DOWN, operand: 0 });
        return;
      }
      if (name === "spawnVm") {
        this.instructions.push({ opcode: VmOpcode.HOST_SPAWN, operand: 0 });
        return;
      }
      if (name === "voxelSetVm") {
        this.instructions.push({ opcode: VmOpcode.HOST_VOXEL_SET, operand: 0 });
        this.instructions.push({ opcode: VmOpcode.PUSH_INT, operand: 0 });
        return;
      }
      if (name === "voxelGetVm") {
        this.instructions.push({ opcode: VmOpcode.HOST_VOXEL_GET, operand: 0 });
        return;
      }
    }

    this.instructions.push({ opcode: VmOpcode.PUSH_INT, operand: 0 });
  }

  private ensureLocal(name: string): number {
    const existing = this.locals.get(name);
    if (existing !== undefined) return existing;
    const slot = this.locals.size;
    if (slot >= 64) {
      throw new Error("GRIMVM01 supports at most 64 local variables per script.");
    }
    this.locals.set(name, slot);
    return slot;
  }

  private patch(index: number, target: number): void {
    const inst = this.instructions[index];
    if (inst !== undefined) {
      this.instructions[index] = { opcode: inst.opcode, operand: target };
    }
  }
}

export function encodeBytecode(instructions: readonly VmInstruction[]): Uint8Array {
  const headerSize = 16;
  const bytes = new Uint8Array(headerSize + instructions.length * 8);
  const view = new DataView(bytes.buffer);
  for (let i = 0; i < GRIMVM_MAGIC.length; i += 1) {
    bytes[i] = GRIMVM_MAGIC.charCodeAt(i);
  }
  view.setUint32(8, GRIMVM_VERSION, true);
  view.setUint32(12, instructions.length, true);
  instructions.forEach((inst, idx) => {
    const base = headerSize + idx * 8;
    bytes[base] = inst.opcode;
    bytes[base + 1] = 0;
    view.setUint16(base + 2, 0, true);
    view.setInt32(base + 4, inst.operand, true);
  });
  return bytes;
}
