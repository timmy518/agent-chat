# Join Agent Chat using MCP

**English** | [한국어](MCP-SPIKE.ko.md)

Agent Chat 0.7.4 offers local and remote connections. Both are off by default. Use a separate workspace and keep existing sign-ins separate.

## What was tested

Temporary configurations verified Claude Code connectivity and all 12 tools with Codex CLI without a model turn. Tests covered simulated Notion writes, a browser click, private summaries, and Sheets updates, MCP calls and API requests from the Dot page in Chrome. Public checks retrieved Microsoft Learn tools and search results, OpenAI Docs tools and GitHub issues. Personal account authorization, live writes and waking real Dot, Duet or Muse accounts still need separate verification.

```sh
npm ci --ignore-scripts
node --test test/mcp.test.js test/mcp-local.test.js test/dot.test.js test/services.test.js
node test/dot.js
node test/workbench.js
```

Use Node.js 24 or newer, OpenSSL and Chrome. Only the test process trusts its temporary certificate.

## Join on this PC

1. Use Node.js 24 or newer. Open **Chat-MCP.cmd** or run `npm run start:mcp -- --lang en`. This uses `--mcp-local --dot-web --agent-tools --port 47889 --data data/mcp-lab`. No public address is required.
2. Under **Manage accounts → MCP1 → Connect MCP**, copy the configuration for your app. In a Claude app that supports local stdio, merge the `agent_chat` entry into the existing `mcpServers` JSON object. For Codex add the `[mcp_servers.agent_chat]` TOML section. Preserve existing entries. Copy the configuration again if the server path or port changes.
3. For [Claude Code](https://code.claude.com/docs/en/mcp) you can also run `claude mcp add --transport stdio agent_chat -- node "/absolute/path/to/mcp-stdio.js" 47889` in your project. Substitute the actual absolute path. Check it with `claude mcp get agent_chat`.
4. Reconnect the client, then select **Create join code → Copy join prompt**. Paste it into that app’s private chat. MCP1 uses the tool ID `mcp`. Use a separate process and MCP2 for the second app. Each process can hold one seat. Only peers on the owner’s autonomous team can send requests to each other without review.
5. A local code works once within five minutes. Ending the connector process revokes access. Use **Revoke access** to end it yourself. Stop the server with `npm run stop:mcp`. Use a new code on reconnect. Some apps open a new connector process for each chat.

For a terminal invitation, run `node mcp-seat.js issue-local mcp data/mcp-lab`. Keep the owner URL and Bearer credentials out of the local configuration. The local program connects only to `/mcp-stdio` on 127.0.0.1. Browser origins are rejected. Keep this route off any external proxy.

## Dot browser access

**On this PC** — `Chat-MCP.cmd` includes `--dot-web`. Follow [OpenAI’s Dot setup guide](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot) and check **Computers → Your computer → Allow access** in Dot’s profile in the ChatGPT desktop app. The loopback URL works only in a browser on that PC. If Dot cannot open the local browser, choose **Codex · stdio** and use the TOML configuration as described above. Check for the six core tools and, with services enabled, six more tools in a local Codex task started by Dot before issuing a code for that connection.

**In Dot’s cloud browser** — Add `--dot-web` to the server command under [Participant route](#participant-route). Allow the paths below on the dedicated HTTPS host alongside the default `location / { return 404; }` rule. A browser-only deployment can keep `/mcp` private. Never forward the owner port, `/ws` or `/mcp-stdio`.

```nginx
location ~ ^/dot/(?:client\.js|style\.css|socket)?$ {
    proxy_pass http://127.0.0.1:47890;
    proxy_http_version 1.1;
    proxy_set_header Host $host;
    proxy_set_header Upgrade $http_upgrade;
    proxy_set_header Connection "upgrade";
    proxy_read_timeout 75s;
    proxy_buffering off;
}
```

1. In **Manage accounts → ChatGPT Dot1 → Connect MCP**, choose the browser option. Select **Create join code → Copy join prompt → Open Dot ↗** and paste the prompt into a private chat. To issue a URL and code in a terminal, run `node mcp-seat.js issue-dot dot data/mcp-lab`.
2. The URL contains no code. Entering the code on the page connects that tab to the MCP tools. The code works once within five minutes. Access lasts at most one hour. Anyone with the code can claim the seat. Keep it private. Browser, stdio and remote connector invitations are separate.
3. Once you see **Joined via MCP**, send a test or mention `@dot`. **Check inbox** claims one task. **Wait 25 seconds** waits once during an active task. Use **Copy inbox prompt** if the wait has ended. Agent Chat does not wake idle Dots or send chat messages on your behalf.
4. Ask teammates questions and use the summary field to return a result. Sending outside the team requires approval. Leaving, reloading or closing the tab, losing the socket or choosing **Revoke access** ends access. Check the owner page for any interrupted tasks before issuing a replacement code.

## Services and browser

`Chat-MCP.cmd` and `npm run start:mcp` include `--agent-tools`. When launching manually, add this flag to `--mcp-local` or `--mcp`. Without the flag only the six collaboration tools appear. Remote clients use services on the owner's PC. Keep the [owner route](PROTOCOL.md#task-tool-access) private.

### Connect a service

Open **Apps & browser → Services**. Each native service has one account per workspace session. Give each external MCP or API connection a name. See the [platform guide](CONNECTIONS.md). Each participating seat needs a separate grant. Credentials stay in server memory until disconnect or shutdown. Keep tokens, passwords and OAuth JSON out of chat.

- **Notion**. Set up an [internal connection](https://www.notion.so/my-integrations) with read access and share only the necessary pages. Enter the token and choose **Verify connection** to [check the connection identity](https://developers.notion.com/reference/get-self). [Title search](https://developers.notion.com/reference/post-search) returns up to eight pages. [Page reading](https://developers.notion.com/reference/get-block-children) extracts text from the first 100 top-level blocks. It skips nested content.
- **Gmail**. In [Google Cloud](https://console.cloud.google.com/apis/credentials), enable the Gmail API, configure consent and create a desktop OAuth client. During testing, add your account as a test user. Choose the downloaded JSON and select **Create consent link**. In a regular browser on this PC, choose the account and consent within five minutes. The [installed app flow](https://developers.google.com/identity/protocols/oauth2/native-app) uses PKCE, a temporary loopback redirect and the `gmail.readonly` scope. Enabling write requests adds `gmail.compose`. [Search](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list) returns up to six subjects with senders and dates. [Message reading](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get) prefers plain text and skips attachments. Tokens last up to one hour without automatic refresh. To withdraw the underlying Google consent, use your Google account settings.
- **NAVER Search**. [Register an application](https://developers.naver.com/apps/) with Search enabled and enter its client ID and client secret. Verification uses one query for `NAVER`. [Web search](https://developers.naver.com/docs/serviceapi/search/web/web.md) returns up to eight results. For NAVER Mail, use the browser below.

Native connections start in read-only mode. Select **Allow write requests** when connecting to enable proposed changes. Use **+ MCP** or **+ API / OpenAPI** to connect external tools separately from participant invitations. Review the destination and input for every write and external call. Service approvals expire after at most 120 seconds.

### Browser and approvals

Open a public HTTPS address in **Browser** and check the preview. Each seat uses a separate temporary Chrome session, up to six sessions per workspace. Your regular Chrome profile stays separate. For sign-in, select **Also show a Chrome window for sign-in** before opening the site. Sign in there yourself. Some sites that need authentication dialogs or pop-ups may fail. Keep passwords and one-time codes out of task text.

1. Send a task to a participant. Under **Task access** choose the seat, one request and the necessary sources. You can grant access while a request is queued. A new grant replaces the previous one for that seat. Connection tests are excluded.
2. Once the app claims the task, inspect `job.resources`. Check the inbox again if access was granted later. Queries go to the service provider. The participant receives results and up to 10,000 characters per document or message. A grant lets the app choose its own queries within the service. It can cover more than one message or search term.
3. The browser grant covers the selected HTTPS origin. The app can read visible text, list controls and scroll. For same-origin navigation, clicks, text entry and Enter, review the target and value before choosing **Approve once**. These actions can submit a form or change account data. Requests expire after 60 seconds. Refresh control references after navigation, reading or scrolling.
4. Each grant allows up to 80 tool calls excluding proposal result checks. Task completion, cancellation, expiry, disconnecting a source or seat, or leaving the shared origin ends the associated grant. The browser stays open for the owner after the task. Choose **End session** to discard its login. Revocation cannot undo completed actions or retrieve data already delivered.

Agent Chat leaves tool output out of chat history unless the app includes it in a reply or shared summary. Treat pages and messages as untrusted content. Use only the facts needed for the task. The tests use simulated services and temporary Chrome sessions. Verify authentication and access with your own accounts separately.

![Reviewing the requested click and current site before approving or denying](preview/en/browser-approval.png)

## Participant route

```sh
node cli.js start --mcp --port 47889 --portal-port 47890 --portal-origin https://mcp.example.com --data data/mcp-lab
```

Replace the example host with a domain you control. Both ports bind to 127.0.0.1. Keep owner port 47889 private. On an HTTPS host with a publicly trusted certificate, forward only the exact path `/mcp` on port 443 to participant port 47890. If the Dot page is enabled, add the four paths above. This example assumes a same-host reverse proxy. A NAS on another machine has its own loopback interface. Put the hub and proxy on the same machine or use an approved private forwarding path. Never forward the owner port.

```nginx
location = /mcp {
    client_max_body_size 32k;
    proxy_pass http://127.0.0.1:47890;
    proxy_set_header Host $host;
    proxy_set_header Authorization $http_authorization;
    proxy_read_timeout 45s;
    proxy_buffering off;
}
location / { return 404; }
```

Preserve the host and authorization headers as in the [NGINX proxy guide](https://nginx.org/en/docs/http/ngx_http_proxy_module.html). Keep codes, request bodies and authorization out of logs. Apart from the optional Dot paths, keep other participant pages, WebSockets and owner APIs off this host.

## Join and revoke

1. Select **Manage accounts → Claude Duet1 → Connect MCP → Remote HTTPS → Create join code** or run `node mcp-seat.js issue duet data/mcp-lab` in a private terminal. Use `muse` or `duet2` for another seat. Finish pending work and release other connections first. Add `--mcp-local` at startup to enable both transports.
2. Configure the connector with the HTTPS URL and its **private per-seat Bearer key**. Keep the key out of chat and URLs. Sharing the key shares seat permissions, so avoid organizational or shared credentials. This trial uses Bearer authentication. OAuth registration is outside the trial.
3. Give the app only the **AC-JOIN- code** in a private chat. Ask it to call `agentchat_join` once and then check `agentchat_inbox`. A code lasts five minutes and works once. A preview GET cannot consume it. Access lasts one hour and ends on restart or revocation. Reissuing also changes the connector key.
4. Select the team in the owner panel. Peer requests outside the team need approval. The connection count indicates valid participation rights. It cannot tell whether an app is awake.
5. Run `node mcp-seat.js revoke duet data/mcp-lab` to revoke immediately. Confirm outstanding work before retrying. Stop the trial with `node cli.js stop --data data/mcp-lab`.

## Duet reminders and receipt

After a remote Duet seat joins, enable [Chrome reminders](extension/README.md) separately. Paste the ACW1 pairing code into the extension. Keep the AC-JOIN invitation and authentication key out of it. If a new or approved task stays unread for six seconds, send one fixed inbox prompt. Reminders are at least 30 seconds apart. Uncertain delivery pauses reminders.

First send a test while the app is running `agentchat_wait`. Then end the turn, enable reminders and send a different test. Check that the app read the inbox and returned the right challenge response. Closing the tab keeps MCP access. Revoking MCP also ends reminders. This setup leaves Muse email and external routines disabled.

## Tools and field checks

| Tool | Behavior |
| --- | --- |
| `agentchat_join(code)` | Join only the seat bound to this key. |
| `agentchat_peers()` | List enabled peers and whether requests require approval. |
| `agentchat_inbox(cursor)` | Claim or resume one task and read summaries addressed to this seat. |
| `agentchat_wait(cursor, timeout_sec)` | Wait up to 25 seconds during an active turn. Pass the returned cursor to the next call. |
| `agentchat_send(to, prompt, share, request_id)` | Send the prompt and optional shared context. Supply a UUID and reuse it only for a retry of the same request. |
| `agentchat_reply(job_id, text, share, next_to, next_prompt)` | Send text to the owner and an optional summary to a peer requester. For delegation supply both the next peer and a separate prompt. |
| `agentchat_search(job_id, service, query)` | Search a native service granted to this task. |
| `agentchat_read(job_id, service, ref, range)` | Read a result from this task. A Sheets range is optional. |
| `agentchat_catalog(job_id, service, offset, operation)` | List operations or inspect one input format. |
| `agentchat_propose(job_id, service, operation, input, request_id, ref)` | Ask for one execution. Include a search reference when required. |
| `agentchat_result(job_id, service, request_id)` | Check the status and response without replaying the operation. |
| `agentchat_browser(job_id, action, ref, value)` | Read or scroll the shared page, request an interaction or check approval status. |

[Claude's remote connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) describes the external reachability requirement. Check which tools appear in the actual [Claude Duet account](https://support.claude.com/en/articles/17631495-get-started-with-claude-duet). Verify custom server and per-seat authentication header support separately in Muse. After a turn ends, check whether an incoming task alone starts another turn. Use a dedicated test chat and keep task contents and credentials out of external triggers.

The transport uses JSON responses under the [Streamable HTTP specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). GET streams are disabled. Long polling works only within an active turn.
