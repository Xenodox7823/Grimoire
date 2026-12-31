export enum KeywordTokenKind {
  EXPORT = "EXPORT",
  ENTITY = "ENTITY",
  PREFAB = "PREFAB",
  COMPONENT = "COMPONENT",
  SYSTEM = "SYSTEM",
  RESOURCE = "RESOURCE",
  ENUM = "ENUM",
  IMPORT = "IMPORT",
  FROM = "FROM",
  USE = "USE",
  STRUCT = "STRUCT",
  WINDOW = "WINDOW",
  SPRITE = "SPRITE",
  DRAW = "DRAW",
  DRAW_RECT = "DRAW_RECT",
  DRAW_CIRCLE = "DRAW_CIRCLE",
  COLOR = "COLOR",
  CLEAR = "CLEAR",
  TICK = "TICK",
  SPAWN = "SPAWN",
  DESTROY = "DESTROY",
  ROLL = "ROLL",
  ASYNC = "ASYNC",
  AWAIT = "AWAIT",
  FN = "FN",
  LET = "LET",
  CONST = "CONST",
  MUT = "MUT",
  REF = "REF",
  IF = "IF",
  WHILE = "WHILE",
  FOR = "FOR",
  IN = "IN",
  ELSE = "ELSE",
  BREAK = "BREAK",
  CONTINUE = "CONTINUE",
  DEFER = "DEFER",
  MATCH = "MATCH",
  RETURN = "RETURN",
  AS = "AS",
  NULL = "NULL",
}

export enum LiteralTokenKind {
  NUMBER = "NUMBER",
  STRING = "STRING",
  BOOLEAN = "BOOLEAN",
}

export enum SeparatorTokenKind {
  NEWLINE = "NEWLINE",
}

export enum SpecialTokenKind {
  IDENTIFIER = "IDENTIFIER",
  EOF = "EOF",
}

export enum OperatorTokenKind {
  PLUS = "PLUS",
  MINUS = "MINUS",
  STAR = "STAR",
  SLASH = "SLASH",
  MODULO = "MODULO",
  ASSIGN = "ASSIGN",
  PLUS_EQUAL = "PLUS_EQUAL",
  MINUS_EQUAL = "MINUS_EQUAL",
  STAR_EQUAL = "STAR_EQUAL",
  SLASH_EQUAL = "SLASH_EQUAL",
  EQUAL_EQUAL = "EQUAL_EQUAL",
  BANG_EQUAL = "BANG_EQUAL",
  GREATER = "GREATER",
  GREATER_EQUAL = "GREATER_EQUAL",
  LESS = "LESS",
  LESS_EQUAL = "LESS_EQUAL",
  AND_AND = "AND_AND",
  OR_OR = "OR_OR",
  QUESTION_QUESTION = "QUESTION_QUESTION",
  FAT_ARROW = "FAT_ARROW",
}

export enum PunctuationTokenKind {
  LEFT_BRACE = "LEFT_BRACE",
  RIGHT_BRACE = "RIGHT_BRACE",
  LEFT_PAREN = "LEFT_PAREN",
  RIGHT_PAREN = "RIGHT_PAREN",
  LEFT_BRACKET = "LEFT_BRACKET",
  RIGHT_BRACKET = "RIGHT_BRACKET",
  COLON = "COLON",
  COMMA = "COMMA",
  DOT = "DOT",
  QUESTION = "QUESTION",
  SEMICOLON = "SEMICOLON",
}

export type TokenKind =
  | KeywordTokenKind
  | LiteralTokenKind
  | SeparatorTokenKind
  | SpecialTokenKind
  | OperatorTokenKind
  | PunctuationTokenKind;

export type TokenCategory =
  | "keyword"
  | "literal"
  | "separator"
  | "identifier"
  | "operator"
  | "punctuation"
  | "eof";

export type TokenLiteral = number | string | boolean | null;

export interface Token {
  readonly kind: TokenKind;
  readonly category: TokenCategory;
  readonly lexeme: string;
  readonly literal: TokenLiteral;
  readonly line: number;
  readonly column: number;
}

export const KEYWORD_TOKEN_MAP: ReadonlyMap<string, KeywordTokenKind | LiteralTokenKind.BOOLEAN> =
  new Map<string, KeywordTokenKind | LiteralTokenKind.BOOLEAN>([
    ["export", KeywordTokenKind.EXPORT],
    ["entity", KeywordTokenKind.ENTITY],
    ["prefab", KeywordTokenKind.PREFAB],
    ["component", KeywordTokenKind.COMPONENT],
    ["system", KeywordTokenKind.SYSTEM],
    ["resource", KeywordTokenKind.RESOURCE],
    ["enum", KeywordTokenKind.ENUM],
    ["import", KeywordTokenKind.IMPORT],
    ["from", KeywordTokenKind.FROM],
    ["use", KeywordTokenKind.USE],
    ["struct", KeywordTokenKind.STRUCT],
    ["window", KeywordTokenKind.WINDOW],
    ["sprite", KeywordTokenKind.SPRITE],
    ["draw", KeywordTokenKind.DRAW],
    ["draw_rect", KeywordTokenKind.DRAW_RECT],
    ["draw_circle", KeywordTokenKind.DRAW_CIRCLE],
    ["color", KeywordTokenKind.COLOR],
    ["clear", KeywordTokenKind.CLEAR],
    ["tick", KeywordTokenKind.TICK],
    ["spawn", KeywordTokenKind.SPAWN],
    ["destroy", KeywordTokenKind.DESTROY],
    ["roll", KeywordTokenKind.ROLL],
    ["async", KeywordTokenKind.ASYNC],
    ["await", KeywordTokenKind.AWAIT],
    ["fn", KeywordTokenKind.FN],
    ["let", KeywordTokenKind.LET],
    ["const", KeywordTokenKind.CONST],
    ["mut", KeywordTokenKind.MUT],
    ["ref", KeywordTokenKind.REF],
    ["if", KeywordTokenKind.IF],
    ["while", KeywordTokenKind.WHILE],
    ["for", KeywordTokenKind.FOR],
    ["in", KeywordTokenKind.IN],
    ["else", KeywordTokenKind.ELSE],
    ["break", KeywordTokenKind.BREAK],
    ["continue", KeywordTokenKind.CONTINUE],
    ["defer", KeywordTokenKind.DEFER],
    ["match", KeywordTokenKind.MATCH],
    ["return", KeywordTokenKind.RETURN],
    ["as", KeywordTokenKind.AS],
    ["null", KeywordTokenKind.NULL],
    ["true", LiteralTokenKind.BOOLEAN],
    ["false", LiteralTokenKind.BOOLEAN],
  ]);

const KEYWORD_VALUES = new Set<string>(Object.values(KeywordTokenKind));
const LITERAL_VALUES = new Set<string>(Object.values(LiteralTokenKind));
const SEPARATOR_VALUES = new Set<string>(Object.values(SeparatorTokenKind));
const OPERATOR_VALUES = new Set<string>(Object.values(OperatorTokenKind));

export function classifyTokenKind(kind: TokenKind): TokenCategory {
  if (kind === SpecialTokenKind.IDENTIFIER) {
    return "identifier";
  }

  if (kind === SpecialTokenKind.EOF) {
    return "eof";
  }

  if (KEYWORD_VALUES.has(kind)) {
    return "keyword";
  }

  if (LITERAL_VALUES.has(kind)) {
    return "literal";
  }

  if (SEPARATOR_VALUES.has(kind)) {
    return "separator";
  }

  if (OPERATOR_VALUES.has(kind)) {
    return "operator";
  }

  return "punctuation";
}
