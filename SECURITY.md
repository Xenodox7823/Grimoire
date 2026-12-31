# Security Policy

## Supported Versions

Grimoire is currently maintained on the `main` branch (`1.x`). Security fixes are applied to the latest commit on `main`.

| Version | Supported |
| --- | --- |
| `main` / latest `1.x` | Yes |
| Older commits / snapshots | No |

## Reporting a Vulnerability

Please **do not** report security vulnerabilities through public GitHub issues.

Instead, report them privately using GitHub's Private Vulnerability Reporting:

- https://github.com/Xenodox7823/Grimoire/security/advisories/new

Include as much detail as possible to help reproduce and assess the issue:

- Affected component (compiler, CLI, LSP server, asset bundler, VFS, or hot-reload runtime)
- Minimal `.grim` snippet, archive, or steps to reproduce
- Expected vs. actual behavior
- OS, Node.js version, and C++ compiler version (if applicable)

## Response Expectations

Maintainers aim to acknowledge new reports promptly, evaluate severity, and coordinate a fix before public disclosure.

## Note on Scope

Grimoire compiles `.grim` code to native C++ executables. Compiling and running untrusted `.grim` files executes native code with the permissions of the user running the build or executable.
