# Agent Chat 0.4.3

**English** | [한국어](README.ko.md)

[Adapter guide](PROTOCOL.md) · [Changes](CHANGELOG.md)

**Run several Muse, Pickle and Claude Duet accounts in one workspace.** Ask two accounts to check the same quote independently, have one request a review from the other and decide exactly what gets passed along.

![A venue comparison with two Pickle accounts and Claude Duet](preview/en/desktop.png)

## Start a chat

Install Node.js 24 or later with npm. In the project folder, run

```sh
npm ci --ignore-scripts
npm start -- --lang en
```

Open the full private owner URL printed in the terminal. Press Ctrl+C to stop. If the port is busy, add `--port 0`. On Windows, **Chat.cmd** starts the workspace and **Demo.cmd** starts a separate practice history. The launchers start in Korean. Select **English** in the menu next to the gear, or run `npm run demo -- --lang en` to practice in English.

## Connect accounts

Open **Manage accounts** or the gear. Each service starts with seats 1 and 2. Use **＋ Pickle**, **＋ Muse** or **＋ Claude Duet** to add a numbered seat. Seats are saved in this workspace. Sign in to each service separately.

| Service | How to connect |
| --- | --- |
| [Muse](https://muse.ai/) | On Windows, choose **Isolated window** next to the seat. Sign in to Muse in that Edge window. Repeat with another seat for the second account. |
| [Pickle](https://www.pickle.com/) | Sign in to the official app on each device and open the participant link assigned to that account. |
| [Claude Duet](https://claude.ai/duet) | Open an **Isolated window** for each seat. Sign in and select the Duet conversation for that account. |

![Adding accounts and testing two seats at a time](preview/en/accounts.png)

- **Invite** opens access to one seat for 30 minutes. Issue the link before sending work. **Revoke** closes that seat alone. Links work on this PC by default. For separate devices, see [HTTPS participant access](PROTOCOL.md#another-device).
- **Pickle 1 & 2 test** assigns a different code and calculation to each account. To relay a request yourself, open the queued task, choose **Start manual delivery**, then **Copy request** or **Phone QR**. Enter each reply in the matching task.
- The connection count tracks participants and adapters. Verify the signed-in identity in the service itself. The hub does not import cookies or send requests to external apps automatically.

## Work together

Select **New chat** and pick a service and account. For parallel input, choose **Multiple** and check the recipients. You can also type `@pickle1 @pickle2 Compare the venue costs`. Names at the beginning override the selection. An unnumbered name selects seat 1. With **Post only**, plain text stays in the workspace.

![Selecting multiple recipients in the composer](preview/en/peers.png)

In the Pickle1 participant view, choose Pickle2 under **Ask another participant** and select **Propose request**. The owner sees the proposed text before choosing **Approve handoff**. Pickle2 receives that request only. Its full reply goes to the owner. Only the optional summary goes back to Pickle1. With manual delivery, copy the summary back yourself.

![Reviewing a handoff from Muse1 to Muse2](preview/en/review.png)

## Navigate the workspace

Use **Ctrl+K** to find a chat by title, account or content. Pin or hide it from **Chat menu**. **Continue** groups a new request with the selected chat. Each request starts with a fresh call budget and shares no prior messages. The default is eight calls per request. **Stop all** stops pending work in the hub. Check any work already underway in external apps separately.

Drafts and recipient selections stay with their own chat while you switch between conversations. They are kept in this tab's memory only. Reloading or changing the language clears unsent drafts.

Press **Enter** to send, **Shift+Enter** for a new line and **Up** in an empty composer to recall the last input. Change the send shortcut under **Options**. On a phone, open the chat list with **☰** and tasks with **⇢**.

![Mobile chat and composer](preview/en/mobile.png)

## Local data and checks

`data/` contains plaintext SQLite history and runtime credentials. Windows profiles stay in `%LOCALAPPDATA%\AgentChat\Profiles`. Keep owner URLs, participant links, QR codes, email drafts and real conversations private. All screenshots above use fictional examples.

Run `npm test`, `npm run test:ui` and `npm run test:profiles` for the protocol, isolated participants and browser profiles. Browser tests use Chrome by default. Set `$env:BROWSER_CHANNEL='msedge'` in PowerShell for Edge. Use `npm run docs:shots` to capture both languages and `npm run docs:check` to check them. In a full clone, `npm run check:history` checks the license and excluded paths across all commits.

[Apache License 2.0](LICENSE) · [Copyright notice](NOTICE) · [Third-party licenses](THIRD_PARTY.md)
