
# Welcome to Grimoire!

Hi! I'm your first Markdown file for **Grimoire**. If you want to learn about the Grimoire programming language, you can read me. If you want to play with the code, you can use me as a reference. Once you have finished with me, you can create new `.grim` files and compile them into high-performance C++ games.

# Architecture

Grimoire organizes game logic into an Entity-Component-System (ECS) architecture, which means all your game data and logic are separated for maximum performance and readability **out of the box!**

## Create Entities

Entities are the actors in your game. You can create a new entity using the **ENTITY** keyword. Entities can contain fields, helper actions (`fn`), and a `tick()` event handler that runs every frame.

## Create Components

Components are pure data structures. You can create them using the **COMPONENT** keyword. Unlike Entities, Components strictly contain data fields (`let` or `mut`) and cannot contain logic or functions.

## Create Systems

Systems handle global game logic. You can define them using the **SYSTEM** keyword. They process Entities by passing them as arguments into their `tick()` functions, allowing you to manipulate multiple entities at once.

## Spawn an Entity

You can bring an Entity into the game world by using the **SPAWN** keyword followed by the entity's name.

## Destroy an Entity

You can remove an active entity from the game world by using the **DESTROY** keyword. The entity will be moved out of active memory and automatically cleaned up by the engine.

# Data and Logic

Handling data is one of the biggest features of Grimoire. It enables you to declare variables using strict mutability rules with the **let** and **mut** keywords. This allows you to keep your game state predictable, avoid accidental overrides, and integrate easily into the C++ backend workflow. The transpiler evaluates these declarations in the background, merging and converting them into standard C++ types.

There are two types of variable declarations and they complement each other:

* The `let` keyword will declare an immutable (constant) variable. This will allow you to set values that never change during runtime.
> To declare a constant, just write: `let speed: number = 300`


* The `mut` keyword will declare a mutable variable. This keeps the variable flexible so you can update it during gameplay.
> Before changing a value in a tick event, you must ensure it was declared as: `mut score: number = 0`



## Primitives and Arrays

You can type a variable using standard primitives: **number**, **string**, or **boolean**. Once typed, any modification must match that type. Grimoire also supports arrays using the `[]` syntax.

## Control Flow

You can control game logic using **if**, **else if**, and **else** branches. Even if a condition is simple, you must wrap the execution block in braces `{}`. Grimoire can also loop through arrays using a `for item in array` syntax.

## Manage Math and Logic

Since game development requires heavy math, you can utilize built-in logic operators by typing `+`, `-`, `*`, or `/`. This allows you to list and calculate complex movements linked to your entities.

If you just want a random number and you want to force a dice roll, use the **ROLL(count, sides)** native function.

> **Note:** The **ROLL** function requires two arguments: the number of dice and the sides per die.

# Engine API

Rendering in Grimoire makes it simple for you to draw your game to the screen. Once you're happy with your logic, you can render it to the window using built-in functions like **DRAW_RECT**, **DRAW_CIRCLE**, and **drawText**. With Raylib integrations, you have full control over what you output.

> Before starting to render, you must initialize the screen with `WINDOW(width, height, "Title")` at the top of your file.

## Render Shapes

You can render shapes to the screen by opening a `tick()` block and calling **DRAW_RECT** or **DRAW_CIRCLE**. For these functions, you must pass the following arguments:

* X and Y coordinates: define the position on the screen,
* Dimensions: define the width/height or radius,
* Color: define the color as a string (**"RED"**, **"BLUE"**, **"GOLD"** for instance).

## Update the Screen

After rendering, Grimoire keeps your shapes on screen for exactly one frame. Once you have modified your entity positions and you want to update the screen for the next frame, use the **CLEAR("color")** function at the very beginning of your tick block.

> **Note:** The **CLEAR** function is mandatory if you want to prevent your sprites from smearing across the screen.

## Manage Input

Since games need to be interactive, you can capture keyboard and mouse states by calling **keyDown("W")**, **mouseX()**, or **mouseClicked()**. This allows you to read player inputs and link them to your entity logic.

# Advanced Mechanics

Grimoire extends standard game development paradigms by adding extra **native bindings**, providing you with some nice features for audio, delta time, and complex math.

> **ProTip:** You can utilize `getDeltaTime()` to ensure your entity movements are frame-rate independent.

## Native Operators

Grimoire converts your syntax into standard operators. For example:

|  | Syntax | Native C++ Translation |
| --- | --- | --- |
| Addition | `x = x + 1` | `x = x + 1;` |
| Equality | `if score == 10` | `if (score == 10)` |
| String Output | `toString(100)` | `std::to_string(100)` |

## Advanced Math

You can render complex movements using trigonometric functions like `sin()` and `cos()`:

The *position* of a wave-like moving enemy satisfying $y = \sin(t)$ is calculated via the formula:

$$y_{new} = y_{base} + \sin(time) * amplitude$$

> You can find more information about the built-in math functions in the standard library bindings.

## ECS Diagrams

You can visualize the Grimoire Entity-Component-System flow using Mermaid diagrams. For example, this will produce a sequence diagram of a game loop:

```mermaid
sequenceDiagram
Engine ->> System: execute tick()
System-->>Entity: read mut x, mut y
System--x Input: check keyDown("W")
Input-x System: return true
Note right of Input: System calculates new<br/>position using<br/>getDeltaTime()

System-->Entity: update y = y - speed
Entity->Engine: render DRAW_RECT()

```

And this will produce a flow chart of the transpilation process:

```mermaid
graph LR
A[Grimoire Code .grim] -- Lexer/Parser --> B((AST))
A --> C(Semantic Analysis)
B --> D{C++ Code Generator}
C --> D
D --> E[Native C++ File .cpp]
E --> F(Executable .exe)

```

# Core Paradigms & Execution

Grimoire uses an Entity-Component-System (ECS) architecture, transpiles directly to C++, and leverages **Raylib** for high-performance rendering.

## File Extension

Grimoire stores your scripts in **`.grim`** files.

## Statement Boundaries

Grimoire does not strictly require semicolons `;`. Newlines act as statement terminators, keeping your code clean and readable.

## Execution Flow

Scripts are read top-to-bottom. Global statements (like `WINDOW` and variable declarations) run on startup. The game loop is driven automatically by `tick` blocks defined inside your Entities and Systems.

# Types & Variables

Data management is strict and predictable in Grimoire.

## Primitives

You can type your data using the following standard primitives:

* **number**: Handles both integers and floats.
* **string**: Declared using double quotes `" "`.
* **boolean**: Evaluates to `true` or `false`.

## Variables & Mutability

Grimoire enforces strict mutability at the declaration level. There are two types of variable declarations and they complement each other:

* The **let** keyword declares an immutable (Constant) variable. It cannot be reassigned.
* The **mut** keyword declares a mutable variable. It can be reassigned later in your logic.

> **Syntax:** `keyword name: type = value`

```grim
let maxSpeed: number = 300
mut score: number = 0
mut playerName: string = "Hero"
mut isAlive: boolean = true

```

## Arrays

Arrays are typed using `[]` after the primitive or struct name.

```grim
let numbers: number[] = [1, 2, 3, 4]
mut inventory: string[] = ["sword", "shield"]

```

# Control Flow & Operators

Controlling your game's logic is one of the biggest features of Grimoire. It enables you to process conditions and iterate over data seamlessly.

## Operators

* **Math**: `+`, `-`, `*`, `/`
* **Comparison**: `==`, `!=`, `>`, `<`
* **Logical**: `&&` (AND), `||` (OR)
* **Assignment**: `=`

## If / Else

You can branch your logic using standard conditional blocks:

```grim
if score > 100 {
  level = 2
} else if score > 50 {
  level = 1
} else {
  level = 0
}

```

## Loops

You can loop through logic using a **While Loop**:

```grim
mut i: number = 0
while i < 10 {
  i = i + 1
}

```

Or you can iterate over arrays using a **For-In Loop**:

```grim
for item in inventory {
  drawText(item, 10, 10, 20, "WHITE")
}

```

# Architecture: Structs & ECS

Structuring in Grimoire makes it simple for you to build scalable games using the Entity-Component-System paradigm.

## STRUCT

Used for grouping primitive data. Structs cannot contain logic.

```grim
STRUCT Vector2 {
  x: number,
  y: number
}

// Instantiation:
mut position: Vector2 = Vector2 { x: 100, y: 200 }

```

## COMPONENT

Similar to structs, but specifically flagged for the ECS engine. Components strictly contain `let` or `mut` field declarations. No logic.

```grim
COMPONENT Health {
  mut current: number = 100
  let max: number = 100
}

```

## ENTITY

The actors of the game. Entities can contain fields, helper actions (`fn`), and a `tick` event handler (which runs every frame).

```grim
ENTITY Player {
  // Fields
  mut x: number = 0
  mut y: number = 0
  
  // Actions
  fn takeDamage(amount: number) {
    x = x - amount
  }

  // Tick (Game Loop)
  tick() {
    y = y + 1 // Falls downwards every frame
  }
}

```

## SYSTEM

Systems handle global logic and process Entities. They can take specific entities as arguments in their `tick` functions.

```grim
SYSTEM GravitySystem {
  tick(player: Player) {
    if player.y > 500 {
       player.y = 500
    }
  }
}

```

## SPAWN & DESTROY

Entities must be spawned into the world to be active. You can manage their lifecycle with the following keywords:

```grim
SPAWN Player
DESTROY Player // Removes from memory

```

## FUNCTIONS (fn)

You can define global functions or Entity/System methods using the `fn` keyword.

```grim
fn calculateDamage(base: number, multiplier: number): number {
  return base * multiplier
}

```

# Native Engine API

Grimoire extends the standard ECS syntax by adding **Native Engine APIs**, providing you with powerful built-in functions for rendering, input, and audio.

> **ProTip:** You can utilize `getDeltaTime()` to ensure your entity movements are frame-rate independent!

## Game Setup

* `WINDOW(width: number, height: number, title: string)` - Must be called at the top of the file to initialize the engine.

## 2D Rendering

* `CLEAR(color: string)` - Clears the background. Call at the start of a render tick.
* `DRAW_RECT(x: number, y: number, width: number, height: number, color: string)`
* `DRAW_CIRCLE(x: number, y: number, radius: number, color: string)`
* `drawText(text: string, x: number, y: number, fontSize: number, color: string)`

> **Note:** Colors are passed as strings matching Raylib definitions (e.g., **"RED"**, **"BLUE"**, **"DARKBLUE"**, **"LIME"**, **"GOLD"**, **"RAYWHITE"**, **"BLACK"**).

## 3D Rendering

* `drawCube(x: number, y: number, z: number, width: number, height: number, length: number, color: string)`
* `drawSphere(x: number, y: number, z: number, radius: number, color: string)`

## Input Handling

* `keyDown(keyName: string): boolean` - Evaluates keyboard state. Valid strings: **"W"**, **"A"**, **"S"**, **"D"**, **"UP"**, **"DOWN"**, **"LEFT"**, **"RIGHT"**, **"SPACE"**, **"P"**, etc.
* `mouseX(): number`
* `mouseY(): number`
* `mouseDown(button: number): boolean`
* `mouseClicked(button: number): boolean`

## Math & Utilities

* `getDeltaTime(): number` - Time since last frame (crucial for smooth movement).
* `ROLL(count: number, sides: number)` - Generates a random number (e.g., `ROLL(1, 6)` rolls a 6-sided die).
* `sin(value: number): number`
* `cos(value: number): number`
* `sqrt(value: number): number`
* `abs(value: number): number`
* `toString(value: number): string` - Casts numbers to strings for text rendering.

## Audio

* `initAudio()`
* `loadSound(path: string): Sound`
* `playSound(sound: Sound)`

# Complete Grimoire Archetype (Training Example)

Here is a complete, compile-ready example of Grimoire code to tie it all together:

```grim
// 1. Setup
WINDOW(800, 600, "Grimoire Space Defender")

// 2. Data Structures
STRUCT Point {
  x: number,
  y: number
}

// 3. Game Entities
ENTITY Ship {
  mut pos: Point = Point { x: 400, y: 500 }
  let speed: number = 300
  mut alive: boolean = true

  fn hit() {
    alive = false
  }
}

ENTITY Starfield {
  mut stars: Point[] = [
    Point { x: 100, y: 50 },
    Point { x: 400, y: 300 },
    Point { x: 700, y: 150 }
  ]
}

// 4. Logic Systems
SYSTEM InputSystem {
  tick(ship: Ship) {
    if ship.alive == false {
      return
    }

    if keyDown("A") || keyDown("LEFT") {
      ship.pos.x = ship.pos.x - (ship.speed * getDeltaTime())
    }
    if keyDown("D") || keyDown("RIGHT") {
      ship.pos.x = ship.pos.x + (ship.speed * getDeltaTime())
    }
  }
}

SYSTEM RenderSystem {
  tick(ship: Ship, bg: Starfield) {
    CLEAR("BLACK")

    // Draw background
    for star in bg.stars {
      DRAW_CIRCLE(star.x, star.y, 2, "RAYWHITE")
      star.y = star.y + (50 * getDeltaTime())
      if star.y > 600 {
        star.y = 0
        star.x = ROLL(1, 800)
      }
    }

    // Draw Ship
    if ship.alive {
      DRAW_RECT(ship.pos.x - 15, ship.pos.y, 30, 40, "SKYBLUE")
      DRAW_CIRCLE(ship.pos.x, ship.pos.y - 10, 15, "GOLD")
    } else {
      drawText("GAME OVER", 300, 250, 40, "RED")
    }
    
    drawText("A/D to Move", 10, 10, 20, "LIGHTGRAY")
  }
}

// 5. Execution
SPAWN Starfield
SPAWN Ship

```
