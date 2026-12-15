# Connect services to Agent Chat

**English** | [한국어](CONNECTIONS.ko.md)

[Getting started](README.md) · [Join a workspace](MCP-SPIKE.md) · [Tool protocol](PROTOCOL.md#task-tool-access)

## Choose a connection

Open **Chat-MCP.cmd → Apps & browser → Services** and search for the product. Native services start with search and read access. Enable writes during setup if needed. Other services can use a hosted MCP server, a public HTTPS API or the separate **Browser**.

A participant code connects an app to the room. The owner signs in to services separately. Under **Task access**, select one seat, one request and only the necessary sources. The MCP or Dot participant checks its inbox again to see available tools. Seats using only the existing UI automation bridge cannot call these tools directly.

| Goal | Choose | When the app can act |
| --- | --- | --- |
| Find data in a native service | Service name | Once granted, the participant chooses queries and receives results. |
| Change files, add events or send email | Allow write requests | Both the task grant and a separate owner approval are required. |
| Use tools from a server | + MCP | Discover available tools. Each call requires approval, including reads. |
| Call an API, GraphQL or an automation endpoint | + API / OpenAPI | Only the configured base URL, methods and paths are available. Approve each call. |
| Use a site such as NAVER Mail | Browser | Read and scroll within the granted origin. Review navigation, clicks, text entry and Enter. |

## Ten native services

| Service and tool ID | Reads | Proposed writes |
| --- | --- | --- |
| Notion · `notion` | Eight shared page titles and up to 100 top-level blocks | [Append a paragraph](https://developers.notion.com/reference/patch-block-children) up to 2,000 characters or [create a subpage](https://developers.notion.com/reference/post-page) |
| Gmail · `gmail` | Gmail search syntax, up to six messages, no attachments | [Save a draft or send](https://developers.google.com/workspace/gmail/api/guides/sending) plain text to one recipient |
| Google Sheets · `sheets` | File names, tabs, selected ranges | [Create a spreadsheet, append rows or update cells](https://developers.google.com/workspace/sheets/api/guides/values) |
| Google Drive · `drive` | Names, metadata, text files, text from Docs and Slides, first Sheets tab as CSV | Create a folder in My Drive |
| Google Docs · `docs` | File names and document text | Create a document or append text |
| Google Slides · `slides` | File names and text by slide | Create a presentation or add a slide with a title and text |
| Google Calendar · `calendar` | Up to 20 current or upcoming events on the primary calendar | Create an event with time zone offsets on both timestamps |
| Google Tasks · `tasks` | Up to 20 matches among the first 100 open items in the default list | Create a task with a title and notes |
| Google Contacts · `contacts` | Search contacts, including name, email, phone and organization | Create a contact with name and email |
| NAVER Search · `naver` | Up to eight web results | Search only |

For **Notion**, share only necessary pages with an [internal connection](https://www.notion.so/my-integrations). Enable insert content for writes. The official Notion MCP server may expose additional operations. For **NAVER Search**, [register an app](https://developers.naver.com/apps/) with Search enabled and enter its client ID and client secret.

For **Google**, enable each relevant API and configure consent in [Google Cloud](https://console.cloud.google.com/apis/credentials). Select a desktop OAuth client JSON. Sheets, Docs and Slides also use the Drive API for file search. Contacts uses the People API. Select **Create consent link** and finish within five minutes in your regular browser on this PC. Select the account and access level separately for each service.

- The default is read-only. Products other than Gmail also request account email for display. Sheets, Docs and Slides use `drive.metadata.readonly` for file search. Enabling writes adds `gmail.compose` for Gmail or `drive.file` for Drive. Other products request their respective writable scopes.
- Search for `*` to see up to 15 recent Google files, upcoming events or open tasks. File search uses names. Native reads return up to 10,000 characters. Select smaller ranges to read other parts of a long sheet.
- OAuth tokens stay in memory for up to one hour without automatic refresh. Disconnect ends the related grants. To withdraw provider consent or remove an app registration, use the provider's account settings.

## Google Sheets example

1. Connect Sheets with **Allow write requests**. Send `@dot Check the opening time in Schedule and request a change to 10 AM`.
2. Under **Task access**, select that request and Google Sheets. In Dot, choose **Check inbox**, find the file and read `Schedule!A1:B1`. The default is `A1:Z50` on the first tab. For names with spaces use a range like `'Team meeting'!A1:C20`.
3. Under **Service actions and external tools → Google Sheets → Load actions → Update cells → Show inputs**, select the search result and enter the range and values such as `[["Opening",10]]`. Request approval. Values can contain up to 200 rows and 100 cells per row. Input JSON is limited to 12,000 characters. Sheets receives `RAW` values so strings resembling formulas remain text.
4. The owner checks the account, destination, cells and raw request before choosing **Approve once** or **Deny**. For appends, Sheets determines where to insert rows after the table. In Dot, select **Check last result** before replying. If the result is unconfirmed, check the target service first.

## Remote MCP

Under **Official MCP servers**, select Microsoft Learn, OpenAI Docs, Notion, Figma, Linear, GitHub, Atlassian, Slack, Canva, Dropbox DocSend, Airtable, Stripe, Cloudflare, HubSpot or Supabase. Use **+ MCP** for another trusted [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) endpoint. Microsoft Learn and OpenAI Docs offer public documentation tools. Other servers may need specific accounts, administrator approval or developer setup.

- Choose **None** for a public server. Use **Bearer token** or the provider's supported authentication header for tokens. Keep secrets out of URLs, paths, examples and chat.
- With OAuth, choose **Discover OAuth settings** to look up [public metadata](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization). Verify the issuer and both endpoints. A registration option appears only when supported. External registration requires selecting the option and clicking **Register and create consent link**. For an existing client, leave it unchecked and provide its client ID and other required fields. Separate scopes with spaces.
- The client must support PKCE S256 and a loopback callback. To avoid ports blocked by browsers, Agent Chat picks an available port from 49152 to 65535 on `127.0.0.1` for each connection. A service requiring a fixed redirect may need a provider-approved token or a different API connection. An endpoint preset cannot guarantee sign-in.
- Discovery reads up to 10 pages and 300 tools. Oversized input schemas are skipped. Responses may use JSON or SSE on a POST. Legacy SSE-only servers, local command execution, prompts, resource subscriptions and server-initiated model calls are unsupported.

## HTTPS APIs and OpenAPI

Choose an **API template** and review its base URL and allowed routes. Each template prefills a few operations. Registration sends no test request to the API. The first approved call checks actual access.

| Area | Templates |
| --- | --- |
| Microsoft Graph | Outlook Mail, Outlook Calendar, OneDrive, Microsoft Teams, OneNote, SharePoint, Microsoft Excel, Microsoft To Do |
| Development and project management | GitHub, GitLab, Jira Cloud, Confluence, Linear, Asana, Todoist, ClickUp, Trello |
| Collaboration and search | Slack, Zoom, Discord, Kakao Search, YouTube, Google Chat |
| Files and customer management | Dropbox, Box, Figma, Airtable, HubSpot |

1. For Microsoft, check desktop app registration and Graph permissions. For Jira and Confluence replace the example site name. For Basic, use a provider-issued API token and username. Keep account passwords and webhook URLs containing credentials out of the form.
2. To add an API, choose **+ API / OpenAPI**, enter a name and trusted HTTPS base URL, then enter routes as below or select [OpenAPI](https://spec.openapis.org/oas/v3.1.1.html) 2 or 3 JSON up to 4 MB. Filter a large spec by path or operation name. Server URLs, security settings and external references are ignored.
3. Configure 1–100 operations per connection. Keep the complete configuration under 31 KB. GET, POST, PATCH, PUT and DELETE are supported. For example, if the base URL is `https://api.example.com/v1`, the first route below calls `/v1/items`.

```json
[
  {"name":"list","method":"GET","path":"/items","example":{"query":{"limit":10}}},
  {"name":"update","method":"PATCH","path":"/items/{id}","example":{"body":{"title":"Review"}}}
]
```

The participant provides arguments such as `{"path":{"id":"abc"},"body":{"title":"Review"}}`. Each path substitution is a single ID. Queries accept scalar values and bodies accept JSON objects or arrays. For GraphQL use a fixed POST route with a query and variables in the body. Examples do not validate the input. Review the entire destination and payload. File uploads, binary downloads, arbitrary headers, redirects, private networks and nonstandard ports are unsupported.

## Approval and test coverage

Each seat can have one pending approval. Service calls wait up to 120 seconds and browser actions up to 60 seconds. Ending the grant or task discards pending operations, results and references. Revocation cannot recall sent mail or undo external changes. The participant receives up to 16,000 characters per external result. Agent Chat does not automatically add these results to chat history. Treat tool descriptions, pages and messages as untrusted input.

Checks covered public docs and repository reads, local MCP clients, simulated OAuth, APIs and spreadsheet changes, and both UI languages. Account permissions, live sending and writes require separate verification. Use a dedicated test document or a draft before making changes to real data.
