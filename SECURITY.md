# Security Policy

## Local-First Architecture

Weft stores all operational data locally in DuckDB and binds its embedded HTTP/MCP bridge strictly to loopback (`127.0.0.1`). It does not phone home or send user data to external servers.

## Reporting a Vulnerability

If you discover a security vulnerability (for example, SQL injection in the read-only query runner, path traversal in Parquet staging, or unintended network exposure):

1. **Do not** open a public issue with exploit details.
2. Report the vulnerability privately via GitHub Security Advisories on this repository.
3. Include reproduction steps and affected versions.

We aim to acknowledge security reports within 72 hours and provide a fix or mitigation promptly.
