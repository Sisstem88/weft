# Changelog

All notable changes to Weft are documented in this file.

## [0.1.0] - 2026-12-30

### Added
- **Blank-slate first launch** with explicit **Load Demo Workspace** and **Wipe / Reset Workspace** controls.
- **Full data lifecycle deletion** for trackers, columns/fields, and shared entities across the UI, REST API, Tauri IPC, and MCP (19 tools total).
- **1-click Starter Templates** in Builder (**Inventory**, **Sales Log**, **RMA Tracker**, **Coaching Feedback**, **Disciplinary Log**) pre-wired with shared entity types (`product`, `supplier`, `customer`, `staff`).
- **Visual Weave Map** (`Directory | Weave Map` toggle inside Entities) showing live connections between trackers and shared entities.
- **Portable `.weft.json` workspace backup & restore** (`weft.workspace.v1` bundle format).
- **Sanzo Wada Theme Studio** with all 348 2-, 3-, and 4-colour combinations, Dark Ink / Washi Paper polarities, and a theme-reactive 4-strand SVG logo.
- **Plain-English Builder UX** with collapsible Advanced sections for Field Key, Regex Pattern, and `v_<slug>` views.
- **In-app Guide modal** and comprehensive `docs/WEFT_USER_GUIDE.md`.
- **Vitest frontend test suite** and GitHub Actions CI, cross-platform Tauri Release, and GitHub Pages workflows.
