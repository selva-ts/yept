# Changelog

## 0.9.0 - 2026-11-28

### Added

- Desktop HTTP client with Git-friendly Bruno OpenCollection files, local environments and secrets, and redacted request history.
- Desktop Git tools for reviewing and committing changes, fetching, pulling, syncing and switching branches.
- Collection runs with CSV or JSON data, repeat counts, delays, and JUnit XML and HTML reports.
- Digest, NTLMv2 and AWS Signature v4 authentication. OAuth2 supports client credentials, authorisation code with PKCE, the password grant and token renewal.
- Network diagnostics with reconstructed raw HTTP and code snippets for cURL, C#, PowerShell, JavaScript and Python.
- Response tools for filtering JSON, setting variables and secrets, saving response files, previewing media and comparing runs.
- VS Code extension source with shared request editing, sending and collection-runner support.
- Instructions for running collections in CI with Bruno CLI.
- Proxy settings: the system proxy (Windows settings, setup scripts and the usual environment variables), a manual HTTP proxy with a bypass list, or none, with optional Basic sign-in stored encrypted. HTTPS goes through CONNECT tunnels, and Network shows the proxy each request used.
- Client certificates for mutual TLS: a PFX, or a PEM certificate and key, per environment and host pattern, kept on this computer with the passphrase encrypted. Network shows the certificate's subject.

### Changed

- macOS CI builds Apple Silicon and Intel packages in separate jobs.
- The desktop app checks everything its window sends before acting on it, the same checks the VS Code extension uses.
- Large response bodies reach the window as a preview; the whole body is fetched only when asked.
- Starting the desktop app again shows the window that is already open.
- Secrets are redacted in URL-encoded, form-encoded and JSON-escaped forms too.
- Dependency updates for security fixes: Bruno packages, axios, follow-redirects, js-yaml, Monaco, React and Electron 43.8.13.

### Fixed

- Windows packaging checks now keep CI logs out of the app.
- Script and UI checks tolerate busy build machines more reliably.
- After an import or a .bru conversion, the app opens the new collection reliably instead of sometimes staying on the old one.
