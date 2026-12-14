# Agent Chat

## 0.3.1

- Keep a dismissed invitation dialog closed when revocation finishes. Wait for the server and the panel to acknowledge revocation before testing the next request.

## 0.3.0

- Run multiple Muse, Pickle and Claude Duet seats and approve requests between accounts on the same service.
- Isolate each queue, invitation and return stream. Match account-specific test responses and render prompts as offline QR codes.
- Open separate Windows Edge profiles for Muse and Claude Duet. Support a dedicated HTTPS participant origin behind an operator-managed proxy.
- Test simultaneous requests, privacy boundaries, restarts and license history with synthetic data.

## 0.2.1

- Initial local relay with a SQLite history, WebSocket and HTTP adapters, restricted participant pages and a separate simulation.
- [Apache-2.0](LICENSE) from the first commit.
