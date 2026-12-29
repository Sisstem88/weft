# Contributing to Weft

Thank you for your interest in contributing to Weft!

## Development Workflow

1. Fork the repository and create a feature branch from `main`.
2. Install frontend dependencies:
   ```bash
   npm install
   ```
3. Run the verification suite before opening a pull request:
   ```bash
   npm run typecheck
   npm test
   npm run build
   npm run test:rust
   ```

## Guidelines

- Keep Weft **100% local-first**: do not introduce cloud telemetry, external trackers, or mandatory online accounts.
- Maintain **cross-platform portability**: never hardcode user home paths or OS-specific assumptions.
- Preserve **read-only SQL safety**: any SQL query endpoint or MCP tool must reject mutating statements (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `ATTACH`, `COPY`).
- Use **UK English spelling** in user-facing copy and documentation (`colour`, `customise`, `organise`, `initialise`).

## Reporting Bugs

Please open a GitHub issue with:
- Your operating system and Weft version
- Clear steps to reproduce
- Expected vs actual behaviour
