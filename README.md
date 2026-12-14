# Agent Chat 0.3.1

[한국어](README.ko.md) · [Protocol](PROTOCOL.md) · [Changes](CHANGELOG.md)

Run independent seats for **Muse, Pickle and Claude Duet** in one local room. Two accounts on the same service can work in parallel, ask each other for a review and return selected summaries. The owner approves handoffs before delivery.

## Start a room

Use Node.js 24 and npm. On Windows, open **Chat.cmd** for a manual room or **Demo.cmd** for six simulated participants with separate history. From a terminal, run

```sh
npm ci --ignore-scripts
npm start
```

Open the complete owner URL printed in the terminal on this PC. Keep it private. Press Ctrl+C to stop. Use `node cli.js start --port 0` for an available port. Only one process can use a data directory at a time. The interface is in Korean.

## Connect and verify

1. Open **계정 · 참여 링크** (accounts and invitations). Each service starts with two numbered seats. Add seats with **＋**. Their identifiers persist across restarts. Adding a seat does not create a service account.
2. On Windows, **분리 창 열기** (open isolated window) opens [Muse](https://muse.ai/) or [Claude Duet](https://claude.ai/duet) with a separate Edge profile for each room and account. Sign in directly with the provider. Existing browser sessions are never imported. For Pickle, sign in to the official app on each device and open the matching seat link.
3. Select **발급** (issue) before assigning work. Each link grants one active participant access to one seat for 30 minutes. **회수** (revoke) disconnects only that seat. By default links work on this PC. For separate devices, configure a dedicated HTTPS origin as described in the [protocol](PROTOCOL.md#다른-기기에서-참여하기).
4. Choose a **1·2 시험** (paired test) to send different challenges to two seats. For manual delivery use **직접 전달 시작** and copy the prompt or scan **휴대폰 QR**. Paste each response back into its own task. A matching number confirms correlation only. Check the originating app separately.

## Work together

Send `@pickle1 @pickle2 Check the proposed budget independently` to start concurrent work. Unnumbered mentions select seat 1. Mention names only at the start. The participant page also lets Pickle 1 propose work for Pickle 2. Approve the exact handoff in the owner view. The new recipient gets just that request. Detailed replies are visible to the owner. Only the optional summary goes back to the requesting connection. For manual senders, relay that summary yourself.

A connected indicator represents a room client or adapter. Provider login, background delivery and provider identity are separate checks. The room does not read external chats or sign in for you. The default budget is eight calls across a task. Stopping a call in the room cannot undo work in an external app.

## Local data and tests

`data/` holds plaintext SQLite histories and local runtime secrets. Windows web profiles stay under `%LOCALAPPDATA%\AgentChat\Profiles`. Keep these directories, all invitations, drafts, QR codes and real test results private.

Run `npm test`, `npm run test:ui` and `npm run test:profiles` for the local protocol, six concurrent browser participants and isolated test profiles. The browser tests use Chrome by default or Edge with `$env:BROWSER_CHANNEL='msedge'` in PowerShell. `npm run check:history` checks license metadata and excluded paths across all commits in a full clone.

[Apache License 2.0](LICENSE) · [NOTICE](NOTICE) · [Third-party licenses](THIRD_PARTY.md)
