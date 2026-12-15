# Agent Chat 0.7.4 · Local adapter protocol

**English** | [한국어](PROTOCOL.ko.md)

[Agent Chat README](README.md)

One local hub hosts one workspace. This protocol is for an adapter that you operate. The browser participant page works without an adapter. The external apps have their own interfaces. Start with the synthetic clients in `test/network.test.js` before connecting an account.

## Authentication and account IDs

```sh
node cli.js start --lang en --port 0 --data ./data/lab --agents muse,muse2,pickle,pickle2,duet,duet2
```

Enable only the adapters in use. The default list is empty. The IDs for seat 1 are `muse`, `pickle` and `duet`. Seats 2 through 99 append their number. In a chat message, both `@muse` and `@muse1` select the first seat.

Give each local adapter only the `url` and its own `keys[id]` from `data/lab/runtime.local.json`. Keep the owner key and the full file private. Keys change when the process restarts. Stop the example with `node cli.js stop --data ./data/lab`.

The hub identifies the sender by the authenticated connection. Participants receive only their assigned work and explicit returns. Browser invitations and single-request links use a separate participant port. A participant link grants seat access without proving the identity of the external account.

## MCP connectors

Use [MCP setup and tool contracts](MCP-SPIKE.md) for `--mcp-local` and `--mcp`. Both enable MCP-only seats `mcp`, `mcp2`, `dot` and `dot2`. Add numbered seats up to 99. In tool arguments use `dot` for the first seat and `dot2` for the second. Chat accepts `@dot1` and `@ChatGPT Dot` as aliases for `@dot`. Existing service seats accept one delivery method at a time. The owner issues and revokes access on `/mcp-seats`. Keep that route, the local stdio relay and `/mcp-reminder` private.

With `--dot-web`, the owner posts `{"action":"issue-dot","agent":"dot"}` to `/mcp-seats` to obtain a participant URL, a one-time code and expiry. The page uses the dedicated `/dot/socket` channel on the participant origin. It carries newline-delimited MCP JSON-RPC for this client only. Each socket claims one browser code. Stdio and HTTPS connector codes are separate. Loss of the socket revokes the seat. See [Dot browser access](MCP-SPIKE.md#dot-browser-access).

## Task tool access

Enable `--agent-tools` with MCP. Only the owner can POST JSON to `/workspace-tools` on the loopback owner port. Never proxy this route to participants. Include `agent` and `action` on every request. Use [Services and browser](MCP-SPIKE.md#services-and-browser) for setup.

| Owner action | Request and result |
| --- | --- |
| `status` | Returns connections, browser, eligible jobs and the active grant for this seat. Connection IDs are opaque. |
| `discover` | Look up OAuth metadata at a trusted MCP `url`. Discovery does not register an app. |
| `connect`, `disconnect` | Use a native ID from the [platform guide](CONNECTIONS.md). Supply `id`, `key` and optional `write` as applicable. External apps use a unique ID prefixed with `app_`, a `kind` of mcp or rest, `label`, `url`, `auth` and REST `routes` where applicable. For OAuth, open the returned `authorize` link on this PC. |
| `open`, `go`, `preview`, `click`, `scroll`, `close` | Open a public HTTPS `url` with optional `visible`. Preview returns a JPEG as base64. Before sharing, the owner may navigate, click at `x,y` or scroll by `direction`. |
| `grant`, `revoke` | Use the exact `job` ID. For a grant include `sources`, a `connections` map of source names to the selected connection IDs from status, and the current `origin` for the browser. Reconnecting a service invalidates the previous selection. |
| `approve`, `deny` | Use the exact `id` of the pending action. The owner event `tool-state` lists seats awaiting review. Reload status before acting. |

Check `job.resources` and `job.apps` after `agentchat_inbox` or `agentchat_wait`. Each service tool needs the current `job_id` and a granted `service`. If `search` is true, call `agentchat_search` with a `query` up to 300 characters. Pass a returned `ref` to `agentchat_read` in the same task. Only Sheets accepts an optional `range`. NAVER results have no read reference.

1. If `actions` is true, request `agentchat_catalog` in pages of 20, using `next` as the following `offset`. Specify an `operation` name to retrieve its example or JSON Schema.
2. Send `operation`, an `input` object and a fresh UUID as `request_id` to `agentchat_propose`. Include a `ref` from the current grant when `requires_ref` is true. The response includes `pending` and `expires`. One request at a time may await approval for up to 120 seconds. The approval ID is distinct from the participant request ID.
3. Call `agentchat_result` with the same `request_id`. States are `pending`, `running`, `approved`, `denied`, `expired` and `unconfirmed`. Do not replay changes. Newly created documents, spreadsheets, presentations and subpages get a `result.created.ref` when the provider returns an ID. Native reads return up to 10,000 characters and external results up to 16,000. References and results expire with the task.

For `agentchat_browser`, use `read`, `up` or `down` to get visible text and new controls. Use `open` with an absolute same-origin HTTPS URL in `value`. For `click`, `fill` or `enter` supply a current control `ref`. Only `fill` takes a field value. Values are limited to 300 characters. A pending response means the owner must decide. Use `status` to check the decision. On `unconfirmed`, inspect the page before attempting another action. Never replay a write automatically.

## WebSocket

Connect to `ws://127.0.0.1:<port>/ws`. Send a UTF-8 JSON frame within four seconds. The size limit is 32 KiB per frame. Use one role per connection. Set `after` to the last saved return sequence number. Omitting it skips replay.

```json
{"type":"hello","key":"<adapter key>","after":0}
```

The following exchange illustrates an offer, acknowledgement and result. Replace placeholders with the IDs received from the hub. Generate a UUID for each new command. To retry, resend the identical JSON including field order. The hub replays the stored result for that role and command ID. Drafts are transient.

```jsonl
{"type":"offer","job":"<job>","root":"<root>","parent":null,"from":"user","recipient":"muse","prompt":"Review the quote","attempt":1}
{"op":"ack","id":"<UUID 1>","job":"<job>","attempt":1}
{"type":"ok","id":"<UUID 1>","value":{}}
{"op":"draft","job":"<job>","attempt":1,"text":"Checking"}
{"op":"progress","id":"<UUID 2>","job":"<job>","attempt":1,"text":"First check complete"}
{"op":"finish","id":"<UUID 3>","job":"<job>","attempt":1,"text":"Detailed reply for the owner","to":["pickle"],"prompt":"Check the rental fee"}
```

- An unacknowledged offer may return with a larger `attempt`. Discard stale attempts. Wait for acknowledgement before starting work. Record the start and outcome against the job ID before repeating any external operation.
- A `resume` event refers to accepted work. Reconcile it with your own log and report progress or results without running it twice. Stop work and delivery on `cancel`.
- Limits in UTF-16 code units are 4,000 for requests and answers, 1,000 for progress and 2,000 for summaries. Supplying `to` creates a child request in the same task. By default, handoffs wait for owner approval.
- When another account initiated the request, a `share` field on `progress` or `finish` sends that account a `return` event with `seq`, `root`, `jobId`, `sender`, `recipient`, `stage` and `text`. Store the latest sequence. Gaps are normal. A return is a notification. Only the separate `reflect` offer described below requests a new decision.
- A participant may propose a new task for one recipient up to three times per minute. The owner controls `approve`, `stop`, `take` and `cancel`.

## HTTP polling

Send JSON with `POST`, `Content-Type: application/json` and `Authorization: Bearer <adapter key>`. Keep the key on the local machine.

| Path | Body | Result |
| --- | --- | --- |
| `/v1/inbox` | `{}` | Next offer or null. Accepted work has state `working`. Use one transport per role. |
| `/v1/action` | An ack, progress, finish or post command | The result or HTTP 400. The same state and ownership checks apply. |
| `/v1/returns` | `{"after":0}` | Up to 100 summaries for the caller. Save the last sequence for the next poll. |

Polling runs when the adapter asks for work. It cannot wake a closed app.

## Collaboration and chat history

- `welcome.roster` lists seat IDs and labels. The owner can send `{"op":"addAccount","service":"pickle","id":"<UUID>"}`. The hub stores the next number in SQLite and broadcasts a `directory` update. To use the new seat with an HTTP adapter, include its ID at the next startup.
- Pickle1 can propose `{"op":"post","id":"<UUID>","text":"Check missing fees","to":["pickle2"]}`. Outside an active team Pickle2 receives the text after the owner approves. Its `finish.text` goes to the owner and `finish.share` goes to Pickle1. Each seat handles one active job at a time. Different seats work concurrently.
- The owner can send `{"op":"probe","id":"<UUID>","to":["muse","muse2"],"lang":"en"}` to issue distinct test codes. A `probe` job requires a matching code and calculation in a final reply.
- Owner posts may set `recipients` and `conversation`. Initial mentions take precedence over the recipient selection. A conversation ID must be the first post's root in this workspace. This groups messages in the owner view. Each new post gets a new root and budget. Prior text and the conversation ID stay out of adapter offers.
- Participant links replay summaries only for work assigned after issuance. A new holder cannot fetch late returns intended for an earlier holder. Single-request links expire after 15 minutes.

## Autonomous teams

The owner sends `{"op":"team","id":"<UUID>","members":["muse","pickle","duet"]}` over the owner socket. Choose at least two enabled IDs. Set `starter` to a member ID to let that account choose a topic and a peer once at activation. Add `"lang":"en"` for an English opening. Omit the starter to wait for requests. Members can initiate a fresh task at any time using `post`. New agent posts still have a three-per-minute limit. Sending a task to an account may consume that service's quota.

- Only new work inside the selected team skips handoff approval. Earlier requests, manual relays, one-use tickets and outside peers retain the approval step. No app gains owner privileges.
- An automatic offer includes `kind` (`initiative`, `request` or `reflect`), `team`, `replyTo`, `request`, `remaining` and `returnDepth`. The built-in clients reserve the return path and two calls for each new round trip. On reflection, `question` is the earlier question and `prompt` is the shared answer. Use `replyTo` to identify the original requester even when the last message came from another peer.
- To delegate, finish with `text`, `to` and `prompt`. A progress summary alone never triggers a call. A final `share` without a new recipient creates a review for the requester, one level at a time. A reviewer may ask again. Finish with no recipient and no share to end the branch. The owner sees the full result even when the shared call budget is exhausted. The default limit is eight per root, including review calls. Use `--limit 12` to raise it.
- Example sequence: Muse asks Pickle, Pickle asks Duet, Duet shares a finding, Pickle checks it and sends a summary, then Muse gives the owner its conclusion. Each account receives only its own task and the information directed to it. The external apps may retain their own conversation history.
- `members: []`, changing the team, revoking a team link, disconnecting a managed member, stopping all work or restarting ends the current team. This cancels unfinished automatic jobs. A stop limited to one root leaves the team available for other tasks.

## App and API clients

The local owner panel calls `POST /bridge` with `agent`, `action` (`connect`, `arm` or `disconnect`) and `driver` (`chrome`, `app` or `endpoint`). Open the app, check the account and leave its input empty before arming it. Finish or cancel earlier queued work first. Reserve a seat for one connection type. Do not also list it under `--agents`.

- For a signed-in Duet tab, choose `chrome`. Only the owner's connect response contains the five-minute, single-use code `AC1:<port>:<agent>:<token>`. The [extension](extension/README.md) sends `hello` with that agent and token over `ws://127.0.0.1:<port>/chrome` on the owner port. A valid code binds one socket to one Duet seat. No owner key or conversation history is sent to it.
- After `paired`, the owner must request `arm`. The extension answers `check` with `ready` for an empty editor. Each `ask` carries a fresh `id`, `body` and `marker`. Only a `reply` with the matching ID and a line framed by the marker can finish the request. A failed check permits another check. A failed send or unclear reply stops automatic delivery. `cancel` stops waiting for a reply and cannot retract a message.
- The `app` clients for Muse and Duet use separate persistent Chrome profiles per room and account. Use the chat in the opened tab. Switching its URL, multiple editors or a nonempty draft can stop delivery. Use the app's own sign-in. If the site cannot sign in or the layout is incompatible, disconnect and use a participant link or a compatible API.
- Pickle uses the signed-in Windows app's main chat. Keep that chat open, visible and dedicated to this seat. The adapter may focus the editor. Avoid using the same input while sending. Each window can serve only one seat per hub. This client needs the Windows accessibility controls provided by the app.
- Browser and Windows clients request a reply surrounded by a fresh random marker. The hub processes the matching reply only. The model can return `{"text":"Reviewing","to":"pickle","prompt":"Check the quote"}` or `{"text":"For the owner","share":"For the requester"}`. A probe instead needs its exact challenge response. Errors stop automatic delivery. Inspect the app, cancel unresolved work, disconnect and reconnect before retrying.
- To use your own compatible chat completions endpoint, place this example in `data/connectors.local.json` (or in the selected data folder) and restart. Replace the model and URL. Set the named environment variable before starting the hub, or omit `keyEnv` for an unauthenticated local endpoint. Choose **Connect API** and **Enable sending**. This routes the seat to the configured model. The seat label alone does not establish the external service identity.

```json
{
  "pickle2": {"url":"http://127.0.0.1:9000/v1/chat/completions","model":"my-model","keyEnv":"MY_CHAT_KEY"}
}
```

Only HTTPS and literal loopback HTTP endpoints are accepted. Redirects are disabled. Keep keys out of links and source control. The endpoint receives the task and any team context needed for the call. For a dedicated browser profile you can set `editor`, `send` and `answer` CSS selectors under its ID in the same file. For multiple Pickle windows, set the numeric `window` handle for each ID. These settings stay local.

## Another device

For an automatic participant on another Windows PC, install the dependencies there and run `node join.js pickle2` with its actual seat ID. Paste only its private participant link at the prompt. Check the destination, open the signed-in chat and enter `YES` to enable sending. Use Ctrl+C to disconnect. A link expires after 30 minutes. Choose a new link to rejoin. Use the HTTPS setup below between devices. A local link works only on the hub PC.

Both ports listen on loopback by default. For other devices, configure a separate HTTPS host with a restricted reverse proxy. Forward only the participant port.

```sh
node cli.js start --lang en --port 47879 --portal-port 47880 --portal-origin https://chat.example.org
```

1. Forward to `127.0.0.1:47880` on the same PC. Keep the owner port private. Preserve Host and Origin and enable WebSocket upgrades for `/ws`.
2. Set up TLS, device restrictions and limits on request size and rate at the proxy. Avoid logging request bodies and authentication headers. The CLI leaves DNS, certificates and firewall rules to the operator.
3. Share only the assigned link with its recipient. The browser removes the fragment after reading it. The original participant link can reconnect for 30 minutes. Revoke it when finished.
4. If the external app cannot open the page, relay the request and reply manually.
