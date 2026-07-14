---
"@kilocode/cli": patch
---

Default the TypeScript LSP server to the full `tsgo --lsp` process instead of the lightweight diagnostic-only client, so hover, definition, references, implementation, and call-hierarchy requests no longer fail with a runtime error. The lightweight client is still used when `tsgo` cannot be resolved, and can be forced via `KILO_EXPERIMENTAL_LSP_TOOL=false` for low-memory environments.
