# Agent Chat

## 0.7.4

- Keep local OAuth callbacks on browser-compatible loopback ports even when Windows assigns ports from a lower range.
- Connect ten native services, including Sheets, Drive, Docs, Slides, Calendar, Tasks and Contacts. Add opt-in writes for Google services and Notion.
- Add a Streamable HTTP MCP tools client with optional OAuth discovery and registration, 15 server presets, 28 API templates and local OpenAPI JSON import.
- Require one owner approval per write or external call. Tie operation results and references to the same connection, seat and job.
- Expose catalog, proposal and result tools in Dot, local stdio and remote MCP. Add bilingual setup instructions and approval screenshots.

## 0.7.3

- Connect Notion, Gmail and NAVER Search for read-only use. Keep service credentials in memory and bind access to one task on one seat.
- Add a temporary Chrome session per seat. The owner can preview the site and review requests to navigate, click, fill and press Enter.
- Expose the same task tools to Dot and to MCP clients with `--agent-tools`. Chat-MCP.cmd and the start:mcp script include this option.
- Add bilingual walkthroughs and tests for OAuth, result references, browser isolation, approvals, cancellation and disconnects.

## 0.7.2

- Add ChatGPT Dot seats, numbered mentions and the existing six MCP tools for local and remote connectors.
- Include a participant-only browser page in Chat-MCP.cmd. Copy a URL and a one-time code in one prompt. A second prompt checks the existing inbox without a credential.
- Isolate Dot browser codes from stdio and HTTPS connector credentials. Closing a tab or revoking access disconnects that seat.
- Test the bilingual page with a simulated participant, a local Codex client and a private HTTPS proxy. A live Dot account and idle wake-up still need verification.

## 0.7.1

- Start a separate local MCP workspace with Chat-MCP.cmd. Copy a Claude JSON or Codex TOML configuration and issue a one-time invitation in Accounts.
- Pair an optional Duet reminder tab with ACW1. The extension sends one fixed inbox prompt per eligible request and leaves delivery to MCP.
- Keep both MCP modes off in the default launcher. Real cloud account behavior still needs a test with a publicly reachable endpoint.

## 0.7.0

- Add optional Streamable HTTP on a dedicated HTTPS participant route. Keep the owner port private. Use a separate Bearer key and invitation for each remote seat.
- Add six MCP tools for joining, finding peers, reading, waiting, delegating and replying. Expiry, disconnect and revocation end access.

## 0.6.0

- Pair a signed-in Claude Duet tab with Agent Chat for Duet. Use a one-time code and confirm sending separately for each seat.
- Use Chrome for the Windows launcher, dedicated Muse and Duet windows, and browser tests. Keep previous profiles separate.
- Test the extension action, draft protection, probe and disconnect in an isolated Chrome for Testing profile. Add bilingual installation and pairing guides.

## 0.5.0

- Add an owner-selected team. Its members can initiate a conversation, delegate to peers, review a reply, ask again or conclude under a shared call limit.
- Add dedicated Muse and Claude Duet browser clients, Windows Pickle chat support, an optional chat completions endpoint and a participant client for another device.
- Separate connection setup from sending. Match app replies by request, stop on ambiguous outcomes and drop late replies after cancellation. Team permissions expire when the hub restarts.
- Cover nested calls, account isolation, invitation revocation, error handling and both interface languages.

## 0.4.3

- Match the ACC Studio language switch in both READMEs and adapter guides. Allow the Korean label only on the designated language line in English documents.

## 0.4.2

- Keep unsent drafts, account choices and continuation settings separate for each chat. Returning to a chat restores its own input in memory.
- Close the mobile accounts panel when a recipient is selected.

## 0.4.1

- Keep a dismissed handoff closed when an acknowledgement arrives late. Protect a newly opened dialog from the previous request's result.
- Exercise immediate dismissal after approval in both English and Korean.

## 0.4.0

- Adopt the ACC Studio layout, including conversation search, pinned and hidden chats, the account selector, the composer and mobile panels.
- Route messages to selected seats and group follow-ups without forwarding earlier messages. Initial mentions override the selection.
- Add English owner, participant, reply and demo screens. Run `npm start -- --lang en` for English.
- Capture separate English and Korean examples and check their language, references and responsive layout in CI.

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
