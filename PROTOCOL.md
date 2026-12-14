# Agent Chat 0.4.3 · Local adapter protocol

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
- Limits in UTF-16 code units are 4,000 for requests and answers, 1,000 for progress and 2,000 for summaries. Supplying `to` creates a child request in the same task. Handoffs wait for owner approval in manual mode.
- When another account initiated the request, a `share` field on `progress` or `finish` sends that account a `return` event with `seq`, `root`, `jobId`, `sender`, `recipient`, `stage` and `text`. Store the latest sequence. Gaps are normal. A return does not request a new call.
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
- Pickle1 can propose `{"op":"post","id":"<UUID>","text":"Check missing fees","to":["pickle2"]}`. Pickle2 receives the text after the owner approves. Its `finish.text` goes to the owner and `finish.share` goes to Pickle1. Each seat handles one active job at a time. Different seats work concurrently.
- The owner can send `{"op":"probe","id":"<UUID>","to":["muse","muse2"],"lang":"en"}` to issue distinct test codes. A `probe` job requires a matching code and calculation in a final reply.
- Owner posts may set `recipients` and `conversation`. Initial mentions take precedence over the recipient selection. A conversation ID must be the first post's root in this workspace. This groups messages in the owner view. Each new post gets a new root and budget. Prior text and the conversation ID stay out of adapter offers.
- Participant links replay summaries only for work assigned after issuance. A new holder cannot fetch late returns intended for an earlier holder. Single-request links expire after 15 minutes.

## Another device

Both ports listen on loopback by default. For other devices, configure a separate HTTPS host with a restricted reverse proxy. Forward only the participant port.

```sh
node cli.js start --lang en --port 47879 --portal-port 47880 --portal-origin https://chat.example.org
```

1. Forward to `127.0.0.1:47880` on the same PC. Keep the owner port private. Preserve Host and Origin and enable WebSocket upgrades for `/ws`.
2. Set up TLS, device restrictions and limits on request size and rate at the proxy. Avoid logging request bodies and authentication headers. The CLI leaves DNS, certificates and firewall rules to the operator.
3. Share only the assigned link with its recipient. The browser removes the fragment after reading it. The original participant link can reconnect for 30 minutes. Revoke it when finished.
4. If the external app cannot open the page, relay the request and reply manually.
