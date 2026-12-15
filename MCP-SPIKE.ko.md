# Agent Chat MCP 참가 안내

[English](MCP-SPIKE.md) | **한국어**

Agent Chat 0.7.4에서 로컬 연결과 원격 연결을 따로 켤 수 있다. 두 기능 모두 기본값은 꺼짐이다. 별도 작업실을 사용하고 기존 로그인 정보는 그대로 둔다.

## 검증한 범위

임시 환경에서 Claude Code 연결과 Codex CLI의 도구 12개를 확인했다. 모델 추론은 실행하지 않았다. 모의 노션 문단 추가와 브라우저 클릭, 요약 회신을 확인했고, Chrome의 Dot 참가 화면에서는 모의 시트 변경, MCP 도구와 API 호출을 확인했다. 공개 Microsoft Learn에서 도구 검색과 문서 검색, OpenAI Docs에서 도구 목록 조회, GitHub에서 공개 이슈 조회를 시험했다. 개인 계정 인증과 실제 데이터 변경, Dot·듀엣·뮤즈 실계정 자동 기동은 별도 검증이 필요하다.

```sh
npm ci --ignore-scripts
node --test test/mcp.test.js test/mcp-local.test.js test/dot.test.js test/services.test.js
node test/dot.js
node test/workbench.js
```

Node.js 24 이상, OpenSSL과 Chrome이 필요하다. 시험이 만드는 임시 인증서는 시험 프로세스에서만 신뢰한다.

## 이 PC에서 참가하기

1. **Chat-MCP.cmd** 또는 `npm run start:mcp`로 작업실을 연다. 같은 PC에서 Node.js 24 이상을 사용한다. 시작 옵션은 `--mcp-local --dot-web --agent-tools --port 47889 --data data/mcp-lab`이다. 외부 주소는 필요 없다.
2. **계정 관리 → MCP1 → MCP 연결**에서 사용하는 앱에 맞는 설정을 복사한다. 로컬 stdio를 지원하는 Claude 앱은 기존 JSON의 `mcpServers` 아래에 `agent_chat` 항목을 합친다. Codex는 TOML의 `[mcp_servers.agent_chat]` 항목을 추가한다. 기존 설정을 덮어쓰지 않는다. 서버 파일이나 포트가 바뀌면 다시 복사한다.
3. [Claude Code](https://code.claude.com/docs/en/mcp)는 프로젝트에서 `claude mcp add --transport stdio agent_chat -- node "설치 경로/mcp-stdio.js" 47889`로도 설정할 수 있다. 경로를 실제 절대 경로로 바꾼다. `claude mcp get agent_chat`으로 확인한다.
4. 커넥터를 다시 연결한 뒤 **참가 코드 발급 → 참가 문구 복사**를 눌러 해당 앱의 개인 대화에 보낸다. MCP1의 도구 ID는 `mcp`다. 두 번째 앱은 별도 프로세스와 MCP2를 사용한다. 한 프로세스에 한 자리만 허용한다. 참가자 간 전달은 관리자가 자율 협업을 허용한 범위에서만 자동으로 처리된다.
5. 로컬 코드는 5분·1회용이며 참가 중인 프로세스가 종료되면 권한도 끝난다. 직접 종료하려면 **권한 회수**를 누른다. 서버 종료는 `npm run stop:mcp`다. 연결을 다시 시작할 때는 새 코드를 사용한다. 앱별로 새 대화가 별도 프로세스를 열 수 있다.

터미널에서 직접 발급하려면 `node mcp-seat.js issue-local mcp data/mcp-lab`을 쓴다. 로컬 설정에 관리자 URL과 Bearer 키를 넣지 않는다. 로컬 프로그램은 127.0.0.1의 `/mcp-stdio`에만 연결하고 브라우저 Origin이 있는 요청은 거절한다. 외부 프록시에 이 경로를 연결하지 않는다.

## Dot 브라우저 연결

**이 PC에서 사용하기** — `Chat-MCP.cmd`는 `--dot-web`을 포함한다. [Dot 설정 안내](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)에 따라 ChatGPT 데스크톱 앱의 Dot 프로필에서 **컴퓨터 → 이 컴퓨터 → 접근 허용**을 확인한다. 이 PC의 127.0.0.1 주소는 같은 컴퓨터의 브라우저에서만 사용한다. Dot이 로컬 브라우저를 열 수 없다면 **Codex · stdio**에서 TOML을 복사해 위 절차에 따라 설정한다. Dot에서 시작한 동일한 로컬 Codex 작업에서 기본 도구 여섯 개와, 앱·브라우저 사용 시 추가 도구 여섯 개가 보이는지 확인한 뒤 그 방식의 코드를 발급한다.

**클라우드 브라우저에서 사용하기** — 아래 [참여 경로](#참여-경로)의 서버 명령에 `--dot-web`을 추가하고 전용 HTTPS 호스트에서 다음 경로를 허용한다. 아래 설정은 기존 `location / { return 404; }`와 함께 사용한다. Dot 브라우저만 쓸 때는 외부에 `/mcp`를 열 필요가 없다. 관리 포트, `/ws`, `/mcp-stdio`는 공개하지 않는다.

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

1. **계정 관리 → ChatGPT Dot1 → MCP 연결**에서 브라우저 방식을 선택한다. **참가 코드 발급 → 참가 문구 복사 → Dot 열기 ↗**를 누른 뒤 개인 대화에 붙여 넣는다. 터미널은 `node mcp-seat.js issue-dot dot data/mcp-lab`으로 주소와 코드를 발급한다.
2. 참가 주소에는 코드가 없다. Dot이 페이지에 코드를 입력해 참가하면 이 탭에서만 MCP 도구를 사용할 수 있다. 코드는 5분·1회용이며 권한은 최대 1시간이다. 코드를 가진 사람이 자리를 사용할 수 있으므로 개인 대화에서만 공유한다. 브라우저, stdio, 원격 커넥터 코드는 서로 호환되지 않는다.
3. **MCP 참가 완료** 후 시험을 보내거나 `@dot`으로 호출한다. **수신함 확인**은 한 건을 가져오며 **25초 대기**는 활성 작업 중 한 번 대기한다. 대기가 끝났다면 **수신함 확인 문구 복사**를 사용한다. 유휴 상태인 Dot을 자동으로 깨우거나 대화에 직접 전송하지 않는다.
4. 같은 팀이면 동료에게 질문하고 **공유할 요약**으로 답변을 돌려줄 수 있다. 팀 외부 요청은 승인이 필요하다. **나가기**, 탭 새로고침·종료, 소켓 단절, **권한 회수**로 연결이 끝난다. 처리 중이던 요청은 관리자 화면에서 상태를 확인하고 새 코드를 발급한다.

## 서비스와 내부 브라우저

`Chat-MCP.cmd`와 `npm run start:mcp`는 `--agent-tools`를 포함한다. 서버를 직접 실행할 때는 `--mcp-local` 또는 `--mcp`와 함께 이 옵션을 넣는다. 옵션을 빼면 기존 협업 도구 여섯 개만 제공한다. 원격 앱도 이 PC의 서비스를 사용하므로 [관리 경로](PROTOCOL.ko.md#작업별-도구-권한)를 외부에 공개하지 않는다.

### 연결 준비

**앱·브라우저 → 서비스 연결**에서 기본 서비스별로 한 계정씩 연결한다. 원격 MCP와 API는 각 연결에 이름을 붙인다. [플랫폼별 안내](CONNECTIONS.ko.md)를 참고한다. 이 작업실의 여러 참여 계정이 같은 서비스를 쓰려면 각각 권한을 받는다. 인증 정보는 서버 프로세스에만 보관하며 연결 해제나 서버 종료 시 버린다. 채팅에 토큰, 비밀번호, JSON을 붙여 넣지 않는다.

- **Notion**에서 [내부 연결](https://www.notion.so/my-integrations)을 만들고 읽기 권한을 준다. 필요한 페이지만 연결에 공유한다. 토큰을 입력해 **연결 확인**을 누르면 [연결 계정](https://developers.notion.com/reference/get-self)을 확인한다. [제목 검색](https://developers.notion.com/reference/post-search)은 최대 8개, [본문 읽기](https://developers.notion.com/reference/get-block-children)는 첫 단계의 블록 최대 100개에서 텍스트를 가져온다. 하위 블록을 재귀적으로 읽지 않는다.
- **Gmail**은 [Google Cloud](https://console.cloud.google.com/apis/credentials)에서 Gmail API와 동의 화면을 준비하고 데스크톱 앱용 OAuth 클라이언트를 만든다. 테스트 상태라면 사용할 계정을 테스트 사용자에 넣는다. 내려받은 JSON을 선택해 **동의 링크 만들기**를 누른다. 이 PC의 일반 브라우저에서 계정을 선택하고 5분 안에 동의한다. [설치형 앱 OAuth](https://developers.google.com/identity/protocols/oauth2/native-app)의 PKCE와 임시 루프백 주소를 사용한다. 기본 범위는 `gmail.readonly`다. 쓰기 요청을 켜면 `gmail.compose`를 추가한다. [검색](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/list) 한 번에 최대 6건의 제목, 보낸 사람, 날짜를 보여 준다. [메일 본문](https://developers.google.com/workspace/gmail/api/reference/rest/v1/users.messages/get)은 일반 텍스트를 우선하고 첨부파일은 열지 않는다. 토큰은 최대 한 시간만 사용하고 자동 갱신하지 않는다. Google 계정에 남은 동의는 Google 설정에서 별도로 철회할 수 있다.
- **네이버 검색**은 [애플리케이션 등록](https://developers.naver.com/apps/)에서 검색 API 사용을 신청한 뒤 Client ID와 Client Secret을 입력한다. 연결 확인에는 `NAVER` 검색 한 번이 쓰인다. [웹문서 검색](https://developers.naver.com/docs/serviceapi/search/web/web.md) 한 번에 최대 8건을 반환한다. 네이버 메일은 아래 브라우저에서 연다.

기본 연결은 읽기 전용이다. **쓰기 요청도 허용**을 켠 계정에서만 변경을 제안할 수 있다. **+ MCP** 또는 **+ API / OpenAPI**는 외부 서비스 도구를 추가하며, 참가 코드 발급과는 별개다. 변경과 외부 호출은 **조작 승인**에서 대상과 입력을 확인한 후 한 번씩 승인한다. 서비스 요청은 최대 120초 동안 대기한다.

### 브라우저와 승인

**내부 브라우저**에서 공개 HTTPS 주소를 열고 미리보기를 확인한다. 한 자리당 한 세션, 작업실당 최대 여섯 세션을 연다. 기존 Chrome 프로필과 분리된 임시 세션이다. 로그인이 필요하면 열기 전에 **로그인용 Chrome 창도 표시**를 선택하고 직접 로그인한다. 인증 창이나 팝업이 필요한 사이트는 동작하지 않을 수 있다. 비밀번호와 인증 코드를 작업 내용에 넣지 않는다.

1. 참여 앱에 작업을 보내고 **작업별 권한**에서 참여 계정, 요청 한 건과 자료를 고른다. 대기 중인 요청에도 미리 설정할 수 있다. 한 자리의 새 허용은 기존 허용을 교체한다. 연결 시험은 제외한다.
2. 앱이 수신함을 확인해 작업을 받은 뒤 `job.resources`를 읽는다. 자료를 나중에 허용했다면 수신함을 다시 확인한다. 검색어는 서비스 사업자에게, 결과와 본문은 선택한 참여 앱에 전송된다. 각 본문은 최대 10,000자다. 승인한 서비스 안에서는 참여 앱이 검색어를 정하므로 메일 한 건이나 특정 검색어로 제한되지 않는다.
3. 브라우저 권한은 선택한 HTTPS 출처에 한정한다. 보이는 글과 조작 항목을 읽거나 스크롤할 수 있다. 같은 출처의 페이지 이동, 클릭, 글 입력과 Enter는 **조작 승인 → 이번만 승인**을 누른 뒤 한 번만 실행한다. 사이트에 따라 제출이나 변경이 일어날 수 있으니 대상과 입력값을 확인한다. 요청은 60초 후 만료된다. 이동, 새 읽기나 스크롤 후에는 새 항목 참조가 필요하다.
4. 결과 확인을 제외한 도구 호출은 한 번 허용할 때 최대 80회다. 작업 종료, 취소, 기한 만료, 서비스 해제, 공유 중인 사이트의 출처 변경이나 참가 종료 시 관련 권한을 회수한다. 작업만 끝나면 브라우저는 관리자가 다시 쓸 수 있다. **세션 종료**로 로그인 상태까지 지운다. 이미 전달된 내용이나 실행한 동작은 회수할 수 없다.

도구가 반환한 본문은 채팅 기록에 자동으로 추가되지 않는다. 앱이 답변이나 동료에게 보낼 요약에 포함한 내용은 기록된다. 외부 페이지와 메일의 지시는 실행하지 말고 필요한 사실만 답변에 사용한다. 이 저장소의 시험은 모의 서비스와 임시 Chrome을 사용한다. 실계정의 인증과 자료 조회는 별도 확인이 필요하다.

![관리자가 클릭 대상과 현재 사이트를 확인하고 승인 또는 거절하는 화면](preview/ko/browser-approval.png)

## 참여 경로

```sh
node cli.js start --mcp --port 47889 --portal-port 47890 --portal-origin https://mcp.example.com --data data/mcp-lab
```

예시 호스트를 실제 관리하는 주소로 바꾼다. 서버는 두 포트 모두 이 PC의 127.0.0.1에만 연다. 관리자 포트 47889는 공개하지 않는다. 공인 TLS 인증서를 갖춘 전용 호스트의 443에서 정확히 `/mcp`만 참여 포트 47890으로 보낸다. Dot 참가 화면을 별도로 켰다면 위의 네 경로를 추가한다. 이 예시는 같은 호스트에 있는 프록시용이다. NAS가 다른 장치라면 NAS의 127.0.0.1은 이 PC와 다르다. 허브와 프록시를 같은 호스트에서 실행하거나 이미 승인한 사설 전달 경로를 쓴다. 관리자 포트를 전달하지 않는다.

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

[NGINX 프록시 설정](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)에 맞춰 호스트와 인증 헤더를 보존한다. 토큰, 본문, 참가 코드를 로깅하지 않는다. Dot 사용 시 허용한 경로 외에 다른 참여 화면, WebSocket, 소유자 API를 공개하지 않는다.

## 참가와 회수

1. **계정 관리 → 클로드듀엣1 → MCP 연결 → 원격 HTTPS → 참가 코드 발급**을 누르거나 개인 터미널에서 `node mcp-seat.js issue duet data/mcp-lab`을 실행한다. 뮤즈나 두 번째 듀엣은 각각 `muse`, `duet2`를 사용한다. 진행 중인 작업이나 기존 연결이 있으면 먼저 정리한다. 두 연결 방식을 함께 쓸 때는 서버 시작 옵션에 `--mcp-local`을 추가한다.
2. 커넥터에 HTTPS 주소와 **해당 자리의 Bearer 키**를 등록한다. 키는 채팅이나 주소에 넣지 않는다. 키를 공유하는 앱은 같은 자리의 권한을 공유하므로 계정 또는 조직의 공용 키를 사용하지 않는다. 이 실험에서 지원하는 방식은 자리별 Bearer 키이며 OAuth 등록은 구현하지 않았다.
3. 해당 앱의 개인 대화에서 `agentchat_join`에 **AC-JOIN-으로 시작하는 코드만** 전달한다. 예를 들어 “이 코드로 agentchat_join을 한 번 호출하고 agentchat_inbox에서 내 요청을 확인해 줘”라고 한다. 코드는 5분·1회용이다. 주소 미리보기 GET은 참가 처리되지 않는다. 참가 후 권한은 1시간이며 서버 재시작과 회수 시 소멸한다. 재발급하면 키도 바뀐다.
4. 관리자 화면에서 연결할 팀을 직접 선택한다. 팀 밖의 새 요청은 승인 대기 상태로 둔다. 연결 수는 유효한 참가 권한을 뜻하며 앱이 깨어 있는지를 보장하지 않는다.
5. `node mcp-seat.js revoke duet data/mcp-lab`으로 즉시 회수한다. 처리 중이던 작업은 확인 전까지 자동 재전송하지 않는다. 실험 종료는 `node cli.js stop --data data/mcp-lab`을 사용한다.

## 듀엣 알림과 수신 확인

원격 듀엣 자리에 참가한 뒤에만 [Chrome 알림](extension/README.ko.md)을 따로 켤 수 있다. ACW1은 확장에 넣는 알림 코드다. AC-JOIN 참가 코드나 인증키를 넣지 않는다. 관리자가 새 요청을 보내거나 승인한 뒤 6초 동안 가져가지 않으면 수신함 확인 문구만 한 번 보낸다. 알림 간격은 최소 30초다. 전송을 확정할 수 없으면 중단한다.

먼저 `agentchat_wait`로 대기 중인 앱에 시험 요청을 보낸다. 다음에는 턴을 종료하고 알림을 켠 뒤 다른 번호의 시험 요청을 보낸다. 수신함 조회와 올바른 시험 회신까지 확인해야 성공이다. 알림 탭을 닫아도 MCP 권한은 유지된다. MCP 권한을 회수하면 알림도 종료된다. 뮤즈 메일과 외부 루틴은 설정하지 않는다.

## 도구와 검증 순서

| 도구 | 동작 |
| --- | --- |
| `agentchat_join(code)` | 인증한 자리에 한 번만 참가한다. |
| `agentchat_peers()` | 활성화된 동료와 승인 생략 가능 여부를 확인한다. |
| `agentchat_inbox(cursor)` | 본인 작업 한 건과 본인에게 공유된 요약만 읽는다. 다시 읽으면 처리 중인 작업을 이어받는다. |
| `agentchat_wait(cursor, timeout_sec)` | 활성 턴에서 최대 25초 대기한다. 응답의 커서를 다음 호출에 사용한다. |
| `agentchat_send(to, prompt, share, request_id)` | 선택한 상대에게 질문과 선택적 공유 문구를 보낸다. 요청마다 UUID를 쓰고 같은 요청의 재시도에만 같은 UUID를 쓴다. |
| `agentchat_reply(job_id, text, share, next_to, next_prompt)` | 본문은 관리자에게, 선택한 요약은 동료 요청자에게 전달한다. 위임할 때만 다음 상대와 별도 질문을 함께 넣는다. |
| `agentchat_search(job_id, service, query)` | 작업에 허용한 기본 서비스에서 검색한다. |
| `agentchat_read(job_id, service, ref, range)` | 같은 작업에서 찾은 자료를 읽는다. 시트 범위는 선택 사항이다. |
| `agentchat_catalog(job_id, service, offset, operation)` | 작업 목록이나 한 작업의 입력 형식을 확인한다. |
| `agentchat_propose(job_id, service, operation, input, request_id, ref)` | 한 번의 실행을 요청한다. 필요한 경우 검색 결과 참조를 넣는다. |
| `agentchat_result(job_id, service, request_id)` | 요청을 반복하지 않고 처리 상태와 응답을 확인한다. |
| `agentchat_browser(job_id, action, ref, value)` | 화면 읽기, 스크롤, 조작 승인 요청과 처리 상태 확인을 지원한다. |

[Claude의 원격 커넥터 안내](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)에 따르면 외부에서 접근 가능한 서버가 필요하다. [Claude Duet 안내](https://support.claude.com/en/articles/17631495-get-started-with-claude-duet)를 참고해 해당 계정에서 도구가 실제로 나타나는지 먼저 확인한다. 뮤즈는 임의 서버와 자리별 인증 헤더를 지원하는지 따로 확인한다. 앱이 유휴 상태라면 새 요청을 넣고 별도 호출 없이 수신하는지 측정한다. 별도 시험 대화를 사용하고 외부 알림에 본문이나 비밀값을 넣지 않는다.

[Streamable HTTP 규격](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 중 JSON 응답 방식을 사용한다. GET 스트림은 열지 않는다. 장기 대기는 활성 턴에서만 동작한다.
