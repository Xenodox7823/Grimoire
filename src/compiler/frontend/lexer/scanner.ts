import { DiagnosticBag, type Diagnostic } from "../../common/diagnostics";
import {
  classifyTokenKind,
  KEYWORD_TOKEN_MAP,
  KeywordTokenKind,
  LiteralTokenKind,
  OperatorTokenKind,
  PunctuationTokenKind,
  SeparatorTokenKind,
  SpecialTokenKind,
  type Token,
  type TokenKind,
  type TokenLiteral,
} from "./token";

export interface ScanResult {
  readonly tokens: readonly Token[];
  readonly diagnostics: readonly Diagnostic[];
}

export class Scanner {
  private readonly diagnostics: DiagnosticBag;
  private readonly tokens: Token[] = [];
  private start = 0;
  private current = 0;
  private line = 1;
  private column = 1;
  private tokenLine = 1;
  private tokenColumn = 1;

  constructor(
    private readonly source: string,
    diagnostics: DiagnosticBag = new DiagnosticBag(),
  ) {
    this.diagnostics = diagnostics;
  }

  public scanTokens(): ScanResult {
    while (!this.isAtEnd()) {
      this.start = this.current;
      this.tokenLine = this.line;
      this.tokenColumn = this.column;
      this.scanToken();
    }

    this.tokens.push({
      kind: SpecialTokenKind.EOF,
      category: "eof",
      lexeme: "",
      literal: null,
      line: this.line,
      column: this.column,
    });

    return {
      tokens: this.tokens.slice(),
      diagnostics: this.diagnostics.all(),
    };
  }

  private scanToken(): void {
    const character = this.advance();

    switch (character) {
      case "(":
        this.addToken(PunctuationTokenKind.LEFT_PAREN);
        return;
      case ")":
        this.addToken(PunctuationTokenKind.RIGHT_PAREN);
        return;
      case "[":
        this.addToken(PunctuationTokenKind.LEFT_BRACKET);
        return;
      case "]":
        this.addToken(PunctuationTokenKind.RIGHT_BRACKET);
        return;
      case "{":
        this.addToken(PunctuationTokenKind.LEFT_BRACE);
        return;
      case "}":
        this.addToken(PunctuationTokenKind.RIGHT_BRACE);
        return;
      case ":":
        this.addToken(PunctuationTokenKind.COLON);
        return;
      case ",":
        this.addToken(PunctuationTokenKind.COMMA);
        return;
      case ".":
        this.addToken(PunctuationTokenKind.DOT);
        return;
      case "?":
        this.addToken(
          this.match("?") ? OperatorTokenKind.QUESTION_QUESTION : PunctuationTokenKind.QUESTION,
        );
        return;
      case ";":
        this.addToken(PunctuationTokenKind.SEMICOLON);
        return;
      case "%":
        this.addToken(OperatorTokenKind.MODULO);
        return;
      case "+":
        this.addToken(this.match("=") ? OperatorTokenKind.PLUS_EQUAL : OperatorTokenKind.PLUS);
        return;
      case "-":
        this.addToken(this.match("=") ? OperatorTokenKind.MINUS_EQUAL : OperatorTokenKind.MINUS);
        return;
      case "*":
        this.addToken(this.match("=") ? OperatorTokenKind.STAR_EQUAL : OperatorTokenKind.STAR);
        return;
      case "/":
        if (this.match("/")) {
          while (this.peek() !== "\n" && !this.isAtEnd()) {
            this.advance();
          }

          return;
        }

        if (this.match("*")) {
          this.scanBlockComment();
          return;
        }

        this.addToken(this.match("=") ? OperatorTokenKind.SLASH_EQUAL : OperatorTokenKind.SLASH);
        return;
      case "=":
        if (this.match(">")) {
          this.addToken(OperatorTokenKind.FAT_ARROW);
          return;
        }
        this.addToken(
          this.match("=") ? OperatorTokenKind.EQUAL_EQUAL : OperatorTokenKind.ASSIGN,
        );
        return;
      case "!":
        if (this.match("=")) {
          this.addToken(OperatorTokenKind.BANG_EQUAL);
          return;
        }

        this.report("Unexpected '!'. Grimoire only supports '!=' as a bang operator.");
        return;
      case ">":
        this.addToken(
          this.match("=") ? OperatorTokenKind.GREATER_EQUAL : OperatorTokenKind.GREATER,
        );
        return;
      case "<":
        this.addToken(this.match("=") ? OperatorTokenKind.LESS_EQUAL : OperatorTokenKind.LESS);
        return;
      case "&":
        if (this.match("&")) {
          this.addToken(OperatorTokenKind.AND_AND);
          return;
        }

        this.report("Unexpected '&'. Use '&&' for logical AND.");
        return;
      case "|":
        if (this.match("|")) {
          this.addToken(OperatorTokenKind.OR_OR);
          return;
        }

        this.report("Unexpected '|'. Use '||' for logical OR.");
        return;
      case "\"":
        this.scanString();
        return;
      case " ":
      case "\r":
      case "\t":
      case "\u00a0":
      case "\ufeff":
        return;
      case "\n":
        this.addToken(SeparatorTokenKind.NEWLINE);
        return;
      default:
        if (this.isDigit(character)) {
          this.scanNumber();
          return;
        }

        if (this.isAlpha(character)) {
          this.scanIdentifier();
          return;
        }

        this.report(`Unexpected character '${character}'.`);
    }
  }

  private scanString(): void {
    while (!this.isAtEnd()) {
      const character = this.peek();

      if (character === "\"") {
        break;
      }

      if (character === "\\") {
        this.advance();

        if (!this.isAtEnd()) {
          this.advance();
        }

        continue;
      }

      this.advance();
    }

    if (this.isAtEnd()) {
      this.report("Unterminated string literal.");
      return;
    }

    this.advance();

    const rawValue = this.source.slice(this.start + 1, this.current - 1);
    const value = this.unescapeString(rawValue);
    this.addToken(LiteralTokenKind.STRING, value);
  }

  private scanBlockComment(): void {
    while (!this.isAtEnd()) {
      if (this.peek() === "*" && this.peekNext() === "/") {
        this.advance();
        this.advance();
        return;
      }

      this.advance();
    }

    this.report("Unterminated block comment.");
  }

  private scanNumber(): void {
    while (this.isDigit(this.peek())) {
      this.advance();
    }

    if (this.peek() === "." && this.isDigit(this.peekNext())) {
      this.advance();

      while (this.isDigit(this.peek())) {
        this.advance();
      }
    }

    const lexeme = this.source.slice(this.start, this.current);
    this.addToken(LiteralTokenKind.NUMBER, Number(lexeme));
  }

  private scanIdentifier(): void {
    while (this.isAlphaNumeric(this.peek())) {
      this.advance();
    }

    const lexeme = this.source.slice(this.start, this.current);
    const keywordKind = this.resolveIdentifierKind(lexeme);

    if (keywordKind === LiteralTokenKind.BOOLEAN) {
      this.addToken(LiteralTokenKind.BOOLEAN, lexeme.toLowerCase() === "true");
      return;
    }

    if (keywordKind !== undefined) {
      this.addToken(keywordKind);
      return;
    }

    this.addToken(SpecialTokenKind.IDENTIFIER);
  }

  private resolveIdentifierKind(
    lexeme: string,
  ): KeywordTokenKind | LiteralTokenKind.BOOLEAN | undefined {
    return KEYWORD_TOKEN_MAP.get(lexeme.toLowerCase());
  }

  private addToken(kind: TokenKind, literal: TokenLiteral = null): void {
    this.tokens.push({
      kind,
      category: classifyTokenKind(kind),
      lexeme: this.source.slice(this.start, this.current),
      literal,
      line: this.tokenLine,
      column: this.tokenColumn,
    });
  }

  private report(message: string): void {
    this.diagnostics.report("scanner", this.tokenLine, this.tokenColumn, message);
  }

  private isAtEnd(): boolean {
    return this.current >= this.source.length;
  }

  private advance(): string {
    const character = this.source[this.current] ?? "\0";
    this.current += 1;

    if (character === "\n") {
      this.line += 1;
      this.column = 1;
    } else {
      this.column += 1;
    }

    return character;
  }

  private match(expected: string): boolean {
    if (this.isAtEnd() || this.source[this.current] !== expected) {
      return false;
    }

    this.advance();
    return true;
  }

  private peek(): string {
    if (this.isAtEnd()) {
      return "\0";
    }

    return this.source[this.current] ?? "\0";
  }

  private peekNext(): string {
    if (this.current + 1 >= this.source.length) {
      return "\0";
    }

    return this.source[this.current + 1] ?? "\0";
  }

  private isDigit(character: string): boolean {
    return character >= "0" && character <= "9";
  }

  private isAlpha(character: string): boolean {
    return (
      (character >= "a" && character <= "z") ||
      (character >= "A" && character <= "Z") ||
      character === "_"
    );
  }

  private isAlphaNumeric(character: string): boolean {
    return this.isAlpha(character) || this.isDigit(character);
  }

  private unescapeString(rawValue: string): string {
    return rawValue.replace(/\\(["\\nrt])/gu, (match, escape: string) => {
      switch (escape) {
        case "\"":
          return "\"";
        case "\\":
          return "\\";
        case "n":
          return "\n";
        case "r":
          return "\r";
        case "t":
          return "\t";
        default:
          return match;
      }
    });
  }
}

export function scanSource(source: string): ScanResult {
  return new Scanner(source).scanTokens();
}
