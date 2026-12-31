# Grimoire Setup And Usage

## Requirements

- Node.js 22 or newer
- npm 10 or newer
- A C++17-or-newer compiler such as MSVC, `clang++`, or `g++`

## Workspace Setup

```powershell
npm install
npm test
```

`npm test` builds the TypeScript compiler and compiles every checked-in `.grim` example.

## CLI Commands

Scan tokens:

```powershell
npm run grim -- scan examples/combat.grim
```

Print the parsed AST:

```powershell
npm run grim -- ast examples/combat.grim
```

Run syntax and semantic checks without emitting C++:

```powershell
npm run grim -- check examples/combat.grim
```

Transpile Grimoire to C++:

```powershell
npm run grim -- build examples/combat.grim -o build/combat.cpp
```

## Compiling The Generated C++

MSVC Developer Prompt:

```powershell
cl /std:c++20 /EHsc build\combat.cpp
```

Clang or GCC:

```powershell
clang++ -std=c++20 -O2 build/combat.cpp -o build/combat
```

## Language Shape

Core declarations:

- `entity`: gameplay state and methods
- `component`: plain data definitions
- `system`: orchestration logic over entities
- `fn`: callable action
- `tick`: event/update entrypoint
- `spawn` and `destroy`: world lifecycle operations

Primitive types:

- `number`
- `string`
- `boolean`
- `void`

Statements can be terminated by a newline or `;`.

Comments:

- Line comment: `// comment`
- Block comment: `/* comment */`

## Example

```grim
entity Goblin {
  mut health: number = 30

  fn attack(power: number): number {
    return ROLL(1, 6) + power
  }
}

system CombatSystem {
  tick(enemy: Goblin) {
    if enemy.health > 0 {
      enemy.attack(2)
    }
  }
}

spawn Goblin
```

## Project Layout

- `src/compiler/frontend`: lexer, AST, parser
- `src/compiler/analysis`: semantic analysis and type system
- `src/compiler/backend/cpp`: C++ transpiler
- `src/compiler/pipeline`: compile pipeline orchestration
- `src/cli/grim.ts`: command-line interface
- `examples/`: sample Grimoire programs
- `tests/`: lexer, parser, compiler, and example coverage

## Current Backend Model

The generated C++ runtime currently provides:

- A minimal `World` with typed entity pools
- Entity spawning and destroying
- `tick` execution for systems across matching entity pools
- `ROLL(count, sides)` translation to fast thread-local RNG

This is a strong compiler baseline for gameplay scripting and transpilation. If you want to evolve it further, the next major steps are richer ECS composition, asset pipelines, module/package support, and native engine bindings.
