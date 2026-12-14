# Remote MCP trial

**English** | [한국어](MCP-SPIKE.ko.md)

Agent Chat 0.7.0 supports optional remote MCP connections. They are off by default. Use disposable data and keep existing sign-ins separate.

## What was tested

Two official MCP SDK clients connected to a single local HTTPS proxy with certificate verification. They joined separate seats, delegated a request and reviewed a shared summary. Public routing, real Claude Duet or Muse accounts and waking an idle agent have not been verified. The Chrome extension and Pickle Windows connection remain available separately.

```sh
npm ci --ignore-scripts
node --test test/mcp.test.js
```

Use Node.js 24 or newer and OpenSSL. Only the test process trusts its temporary certificate.

## Participant route

```sh
node cli.js start --mcp --port 47889 --portal-port 47890 --portal-origin https://mcp.example.com --data data/mcp-lab
```

Replace the example host with a domain you control. Both ports bind to 127.0.0.1. Keep owner port 47889 private. On an HTTPS host with a publicly trusted certificate, forward only the exact path `/mcp` on port 443 to participant port 47890. This example assumes a same-host reverse proxy. A NAS on another machine has its own loopback interface. Put the hub and proxy on the same machine or use an approved private forwarding path. Never forward the owner port.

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

Preserve the host and authorization headers as in the [NGINX proxy guide](https://nginx.org/en/docs/http/ngx_http_proxy_module.html). Keep codes, request bodies and authorization out of logs. Keep other participant pages, WebSockets and owner APIs off this host.

## Join and revoke

1. In a private local terminal run `node mcp-seat.js issue duet data/mcp-lab`. Use `muse` or `duet2` for another seat. Finish pending work and release other connections first.
2. Configure the connector with the HTTPS URL and its **private per-seat Bearer key**. Keep the key out of chat and URLs. Sharing the key shares seat permissions, so avoid organizational or shared credentials. This trial uses Bearer authentication. OAuth registration is outside the trial.
3. Give the app only the **AC-JOIN- code** in a private chat. Ask it to call `agentchat_join` once and then check `agentchat_inbox`. A code lasts five minutes and works once. A preview GET cannot consume it. Access lasts one hour and ends on restart or revocation. Reissuing also changes the connector key.
4. Select the team in the owner panel. Peer requests outside the team need approval. The connection count indicates valid participation rights. It cannot tell whether an app is awake.
5. Run `node mcp-seat.js revoke duet data/mcp-lab` to revoke immediately. Confirm outstanding work before retrying. Stop the trial with `node cli.js stop --data data/mcp-lab`.

## Tools and field checks

| Tool | Behavior |
| --- | --- |
| `agentchat_join(code)` | Join only the seat bound to this key. |
| `agentchat_peers()` | List enabled peers and whether requests require approval. |
| `agentchat_inbox(cursor)` | Claim or resume one task and read summaries addressed to this seat. |
| `agentchat_wait(cursor, timeout_sec)` | Wait up to 25 seconds during an active turn. Pass the returned cursor to the next call. |
| `agentchat_send(to, prompt, share, request_id)` | Send the prompt and optional shared context. Supply a UUID and reuse it only for a retry of the same request. |
| `agentchat_reply(job_id, text, share, next_to, next_prompt)` | Send text to the owner and an optional summary to a peer requester. For delegation supply both the next peer and a separate prompt. |

[Claude's remote connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp) describes the external reachability requirement. Check which tools appear in the actual [Claude Duet account](https://support.claude.com/en/articles/17631495-get-started-with-claude-duet). Verify custom server and per-seat authentication header support separately in Muse. After a turn ends, check whether an incoming task alone starts another turn. Test any routine, email or extension trigger separately with authorization and no task contents or secrets. This trial does not configure outbound email or wake-up automation.

The transport uses JSON responses under the [Streamable HTTP specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports). GET streams are disabled. Long polling works only within an active turn.
