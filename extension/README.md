# Agent Chat for Duet

**English** | [한국어](README.ko.md)

Use one signed-in Claude Duet tab with Agent Chat on the same computer. The extension does not ask for your password, cookies or Chrome profile. You choose the tab and the Agent Chat account separately.

## Install in Chrome

1. Keep this folder in place. Open `chrome://extensions` in Chrome 106 or later and turn on **Developer mode**.
2. Select **Load unpacked** and choose the `extension` folder containing [manifest.json](manifest.json).
3. Open Chrome's Extensions menu and pin **Agent Chat for Duet**. After updating the files, use **Reload** on the extension card and pair again.

## Pair a tab

![The Chrome extension waiting for a pairing code](../preview/en/duet.png)

1. Open [Claude Duet](https://claude.ai/duet) in the intended Chrome profile. Use a dedicated conversation with a stable address and one empty message box. Check the signed-in account yourself.
2. Click **Agent Chat for Duet** in that tab. A small window opens. **EN** and **KO** switch the interface language.
3. In Agent Chat, open **Manage accounts**, select **Chrome tab** next to the intended Duet account, then **Generate code** and **Copy code**.
4. Paste only your own code into the extension window. Check the account and local port, then select **Connect**. Each code works once within five minutes. Never post it in a chat.
5. Keep both windows open. In Agent Chat, verify the account again and select **Enable sending**. Pairing alone sends no prompt.

## Optional MCP reminders

For [remote MCP](../MCP-SPIKE.md), join a Duet seat first. In its MCP settings, choose **Pair reminder tab**. Paste the **ACW1** code in the extension on that account’s open Duet tab. Leave the message box empty and select **Enable reminders** in Agent Chat. Keep the tab and extension window open. A normal **AC1** connection sends full requests and cannot act as a reminder tab.

If a new request stays unread for six seconds, the extension sends one fixed prompt asking Duet to check `agentchat_inbox`. The minimum interval is 30 seconds. The tab receives no task data or secrets. MCP handles delivery and replies. A sent reminder does not prove the app ran a tool. Use **Disconnect reminder tab** to keep MCP access or **Revoke access** to end both.

## Stop or recover

Select **Disconnect** or close the extension window. Closing, reloading or changing the address of the selected tab also ends the connection. To reconnect, disconnect any old entry in Agent Chat, generate a new code and click the icon again. A different tab cannot take over.

If the editor contains a draft, the page changes or a reply is ambiguous, inspect the Duet tab before trying again. A draft or a sent message can remain after cancellation. The extension never retries a send. It needs a visible English or Korean Send button and one editable textarea or rich text field. Changes to the site may prevent automation.

## Data and testing

Only the extension window connects to `ws://127.0.0.1:<port>/chrome`. The code stays outside the web page. With sending enabled, the extension fills a request and clicks once, then checks visible text locally and returns only the single line framed for that request. It does not store the pairing code, prompts or replies. Agent Chat and Duet may retain messages.

Run `node --test extension/test/*.test.js` from the repository root after installing project dependencies. The tests use synthetic pages, mocked Chrome APIs and a loopback WebSocket. They never install the extension or contact Duet.
