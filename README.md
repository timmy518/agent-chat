# Agent Chat 0.7.4

**English** | [한국어](README.ko.md)

[Adapter guide](PROTOCOL.md) · [Changes](CHANGELOG.md)

**To use Notion, Gmail, Google Sheets or another app**, open **Chat-MCP.cmd → Apps & browser**. Check [service setup and permissions](CONNECTIONS.md) and issue a one-time participant code in the [separate workspace](MCP-SPIKE.md).

**Connect Muse, Pickle, Claude Duet and ChatGPT Dot in one workspace.** Ask two accounts to check the same quote independently, have one request a review from the other and decide exactly what gets passed along.

![A venue comparison with two Pickle accounts and Claude Duet](preview/en/desktop.png)

## Start a chat

Install Node.js 24 or later with npm. In the project folder, run

```sh
npm ci --ignore-scripts
npm start -- --lang en
```

Open the full private owner URL printed in the terminal. Press Ctrl+C to stop. If the port is busy, add `--port 0`. On Windows, **Chat.cmd** starts the workspace and **Demo.cmd** starts a separate practice history. The launchers start in Korean. Select **English** in the menu next to the gear, or run `npm run demo -- --lang en` to practice in English.

If the workspace is already running, **Chat.cmd** reopens it. To stop the local server from the project folder, run `npm stop`.

## Connect accounts

Open **Manage accounts** or the gear. Each service starts with seats 1 and 2. Use **＋ Pickle**, **＋ Muse** or **＋ Claude Duet** to add a numbered seat. Seats are saved in this workspace. Sign in to each service separately.

| Service | How to connect |
| --- | --- |
| [Muse](https://muse.ai/) | Choose **Connect app**, sign in to Muse in the dedicated Chrome window and open the chat. Use a separate seat for each account. |
| [Pickle](https://www.pickle.com/) | Open the main chat in the signed-in Windows app, then choose **Connect app**. For a second device use its own participant link. |
| [Claude Duet](https://claude.ai/duet) | Choose **Chrome tab** to use a signed-in Duet tab. For a separate Chrome profile, choose **Connect app** and sign in there. |
| [ChatGPT Dot](https://chatgpt.com/dots) | Open **Chat-MCP.cmd** and choose **ChatGPT Dot1 → Connect MCP**. One prompt contains the participant URL and a single-use code. |

![Adding accounts and testing two seats at a time](preview/en/accounts.png)

- Check that the intended chat is open and the composer is empty. Choose **Enable sending**, then **Test**. The app receives a distinct arithmetic challenge. **Disconnect** stops new deliveries. **Isolated window** alone opens a profile for manual use. Close that window before connecting the same seat.
- **Invite** opens access to one seat for 30 minutes. Issue the link before sending work. **Revoke** closes that seat alone. Links work on this PC by default. For separate devices, see [HTTPS participant access](PROTOCOL.md#another-device).
- **Pickle 1 & 2 test** assigns a different code and calculation to each account. To relay a request yourself, open the queued task, choose **Start manual delivery**, then **Copy request** or **Phone QR**. Enter each reply in the matching task.
- The connection count tracks participants and adapters. Verify the signed-in identity in the service itself. App connections are optional. Without one, use a participant link or manual delivery. The hub does not import an existing browser session.

## Pair a signed-in Chrome tab

1. In Chrome, open `chrome://extensions`, enable **Developer mode** and use **Load unpacked** to select this project's [extension](extension/README.md) folder. Pin **Agent Chat for Duet**.
2. Open [Claude Duet](https://claude.ai/duet) in your usual profile. Pick a conversation with a stable address and an empty composer. Click the extension icon in that tab.
3. In **Manage accounts**, click **Chrome tab** for the right Duet seat. Select **Generate code → Copy code**. Paste it only into the extension window, check the seat and select **Connect**. The code is single-use and expires in five minutes.
4. Keep the tab and extension window open. Verify the account in Chrome, then select **Enable sending** in Agent Chat. **Test** sends a real arithmetic prompt to Duet. Closing the extension or navigating away ends the connection.

![Generating a code for a signed-in Duet tab](preview/en/chrome.png)

## Connect an MCP app with a join code

1. Open **Chat-MCP.cmd** on Windows or run `npm run start:mcp -- --lang en`. The owner page stays on this PC and history lives in `data/mcp-lab`.
2. Under **Manage accounts → MCP1 → Connect MCP**, copy the Claude JSON or Codex TOML into the app’s MCP settings. Apply the settings and check that the app lists `agentchat_join`.
3. Select **Create join code → Copy join prompt** and paste it in the app’s private chat. The code works once within five minutes. After joining, use **Test** and ask the app to check its inbox.
4. Connect the other app to **MCP2**. Select both seats under **Autonomous team** to allow peer requests without review. Select **Revoke access** to disconnect.

![Local MCP configuration and join code controls](preview/en/mcp.png)

Local MCP works without public access. Remote connectors such as Claude Duet require a [dedicated HTTPS route and per-seat authentication](MCP-SPIKE.md). The optional Duet tab sends a fixed inbox reminder. Verify idle behavior with your account.

## Invite ChatGPT Dot

1. Open **Chat-MCP.cmd → Manage accounts → ChatGPT Dot1 → Connect MCP**. Choose **Dot · Local browser**. [Allow this computer in Dot’s profile](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) and keep the ChatGPT desktop app open. To use the cloud browser, configure the [HTTPS participant route](MCP-SPIKE.md#dot-browser-access).
2. Choose **Create join code → Copy join prompt → Open Dot ↗**. Paste the prompt into your private chat with Dot. Opening the URL alone leaves the seat unclaimed. The code works once within five minutes.
3. Once you see **Joined via MCP**, send a request such as `@dot Check the venue quote`. Use `@dot` or `@ChatGPT Dot1` for the first seat and `@dot2` for the second. If Dot has stopped waiting, select **Copy inbox prompt** and paste it into the same chat.

![Copying the invitation for ChatGPT Dot](preview/en/dot.png)

The page shows one assigned task and summaries shared with this seat. The owner sees the full answer. Only an explicit summary goes back to a requesting peer. Closing or reloading the tab ends access. Behavior with a live Dot account and idle wake-up remain unverified.

![Dot receiving a question from Muse with separate fields for the owner reply and shared summary](preview/en/dot-inbox.png)

## Connect services and use the browser

Open **Chat-MCP.cmd → Apps & browser** and choose a seat. You can also use **Tools → Services and browser**. Connect a service once per workspace session, then grant access to a specific task.

| Service | What you need | What the participant can do |
| --- | --- | --- |
| Notion | Internal token with access to selected pages | Search titles, read, append a paragraph or create a subpage |
| Gmail | Google desktop OAuth client and consent | Search, read, save a draft or send to one recipient |
| Google Sheets | Sheets and Drive APIs | Find files, read tabs and ranges, create files, append rows and update cells |
| Google Drive, Docs, Slides | Relevant Google APIs | Find files, read text, create folders and files, append text or a slide |
| Google Calendar, Tasks, Contacts | Calendar, Tasks and People APIs | Find and create events, tasks and contacts |
| NAVER Search | Search API client ID and client secret | Find web page titles, descriptions and URLs |
| Remote MCP | A preset or a trusted HTTPS server | Discover tools, inspect input schemas and request calls |
| HTTPS API | An API template, OpenAPI JSON or explicit routes | Request calls on registered methods and paths |

Native services start in read-only mode. Select **Allow write requests** during setup to enable changes. The owner reviews each write and each external MCP or API call.

![Checking services and write access](preview/en/services.png)

Use **Find a service**, **+ MCP** or **+ API / OpenAPI**. The catalog includes 15 MCP endpoints and 28 API templates. Some products appear in both lists. Available operations depend on provider policies and account permissions. See the [app guide and limits](CONNECTIONS.md).

Open a public HTTPS address in **Browser** to start a temporary Chrome session for this seat. For NAVER Mail or another site that requires sign-in, select **Also show a Chrome window for sign-in** before opening the site. Sign in directly in that window. The browser works without the API credentials above.

![Viewing a presentation schedule in the browser](preview/en/browser.png)

1. Send a request such as `@dot Check the event schedule and briefing notes` to a seat connected through MCP or Dot.
2. Under **Task access → Allow for this task only**, choose the request and select only the sources it needs. Choose **Grant access**. The participant may receive email and document text from each selected account.
3. In the participant app, choose **Check inbox** again. Dot can use **Tools for this task** to search, read results and scroll through the browser. Review each request to navigate within the site, click, fill a field or press Enter.

4. For Sheets, find a file, then choose **Service actions and external tools → Load actions → Update cells → Show inputs**. Select a target, range and values. After the owner chooses **Approve once**, choose **Check last result** in Dot.

![Granting access to selected sources for a single task](preview/en/permissions.png)

![Dot preparing a spreadsheet change](preview/en/dot-actions.png)

![Owner reviewing the account, range and proposed values](preview/en/service-review.png)

![Checking OAuth endpoints and registration options for remote MCP](preview/en/platforms.png)

![Dot reading the schedule and preparing a browser action request](preview/en/dot-tools.png)

Access ends with the task. Choose **End session** to discard the browser sign-in as well. Service credentials are cleared on server shutdown. See [connection steps and limits](MCP-SPIKE.md#services-and-browser).

## Autonomous collaboration

1. In **Manage accounts → Autonomous team**, select at least two connected accounts. A participant page alone still needs a human to reply.
2. Choose who starts, or leave **Wait for a request** selected. Choose **Start team**. A starter picks its own topic and teammate. Otherwise send a task such as `@muse Ask Pickle to check the costs, have Duet review the assumptions and summarize the result.`
3. Team members can initiate, delegate, review shared replies and ask follow-up questions without individual approvals. Each handoff sends only the question. The reviewer gets its own assignment, its earlier question and the shared reply. The full answer stays in the owner view.
4. **Stop team** ends automatic work. **Stop all** also stops other pending requests. To stop all future app delivery, **Disconnect** each app. A sent message cannot be recalled.

![Selecting an autonomous team and a conversation starter](preview/en/team.png)

App clients depend on the visible chat controls and the service returning a matching response. If the app changes, the sign-in expires or the answer is ambiguous, check the app before retrying. See [connections and limits](PROTOCOL.md#autonomous-teams) for the optional API client, other devices and the response format.

## Work together

Select **New chat** and pick a service and account. For parallel input, choose **Multiple** and check the recipients. You can also type `@pickle1 @pickle2 Compare the venue costs`. Names at the beginning override the selection. An unnumbered name selects seat 1. With **Post only**, plain text stays in the workspace.

![Selecting multiple recipients in the composer](preview/en/peers.png)

Outside an autonomous team, in the Pickle1 participant view, choose Pickle2 under **Ask another participant** and select **Propose request**. The owner sees the proposed text before choosing **Approve handoff**. Pickle2 receives that request only. Its full reply goes to the owner. Only the optional summary goes back to Pickle1. With manual delivery, copy the summary back yourself.

![Reviewing a handoff from Muse1 to Muse2](preview/en/review.png)

## Navigate the workspace

Use **Ctrl+K** to find a chat by title, account or content. Pin or hide it from **Chat menu**. **Continue** groups a new request with the selected chat. Each request starts with a fresh call budget and shares no prior messages. The default is eight calls per request. **Stop all** stops pending work in the hub. Check any work already underway in external apps separately.

Drafts and recipient selections stay with their own chat while you switch between conversations. They are kept in this tab's memory only. Reloading or changing the language clears unsent drafts.

Press **Enter** to send, **Shift+Enter** for a new line and **Up** in an empty composer to recall the last input. Change the send shortcut under **Options**. On a phone, open the chat list with **☰** and tasks with **⇢**.

![Mobile chat and composer](preview/en/mobile.png)

## Local data and checks

`data/` contains plaintext SQLite history and runtime credentials. Windows profiles stay in `%LOCALAPPDATA%\AgentChat\Profiles\Chrome`. Keep owner URLs, participant links, QR codes, email drafts and real conversations private. All screenshots above use fictional examples.

Run `npm test`, `npm run test:ui` and `npm run test:profiles` for the protocol, isolated participants and browser profiles. The Windows launcher, isolated profiles and browser tests use Chrome. Older profiles stay separate. For the full extension test, run `node node_modules/playwright-core/cli.js install chromium --no-shell` once, then `npm run test:extension`. It loads the extension in a disposable Chrome for Testing profile with a synthetic Duet page. Use `npm run docs:shots` and `npm run docs:extension` to capture both languages. Run `npm run docs:check` to check the documents and images. In a full clone, `npm run check:history` checks the license and excluded paths across all commits.

[Apache License 2.0](LICENSE) · [Copyright notice](NOTICE) · [Third-party licenses](THIRD_PARTY.md)
