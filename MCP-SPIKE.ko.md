# Agent Chat MCP 참가 안내

[English](MCP-SPIKE.md) | **한국어**

Agent Chat 0.7.2에서 로컬 연결과 원격 연결을 따로 켤 수 있다. 두 기능 모두 기본값은 꺼짐이다. 별도 작업실을 사용하고 기존 로그인 정보는 그대로 둔다.

## 검증한 범위

Claude Code의 로컬 서버 연결과 Codex CLI의 MCP 도구 조회·참가·대기·회신을 임시 설정에서 확인했다. 모델 추론은 실행하지 않았다. 공식 SDK 클라이언트로 로컬 HTTPS 프록시를 거쳐 요청 위임, 요약 공유와 회수를 검증했다. Chrome 알림은 모의 듀엣 탭으로 시험했다. Chrome에서 Dot용 참가 화면과 모의 동료 간 호출·검토를 시험하고, 로컬 TLS 프록시로 HTTPS 페이지와 보안 WebSocket을 확인했다. 외부 인터넷 공개, 실제 Dot·클로드듀엣·뮤즈 계정의 도구 실행과 유휴 상태 기동은 아직 검증하지 않았다.

```sh
npm ci --ignore-scripts
node --test test/mcp.test.js test/mcp-local.test.js test/dot.test.js
node test/dot.js
```

Node.js 24 이상과 OpenSSL이 필요하다. 시험이 만드는 임시 인증서는 시험 프로세스에서만 신뢰한다.

## 이 PC에서 참가하기

1. **Chat-MCP.cmd** 또는 `npm run start:mcp`로 작업실을 연다. 같은 PC에서 Node.js 24 이상을 사용한다. 시작 옵션은 `--mcp-local --dot-web --port 47889 --data data/mcp-lab`이다. 외부 주소는 필요 없다.
2. **계정 관리 → MCP1 → MCP 연결**에서 사용하는 앱에 맞는 설정을 복사한다. 로컬 stdio를 지원하는 Claude 앱은 기존 JSON의 `mcpServers` 아래에 `agent_chat` 항목을 합친다. Codex는 TOML의 `[mcp_servers.agent_chat]` 항목을 추가한다. 기존 설정을 덮어쓰지 않는다. 서버 파일이나 포트가 바뀌면 다시 복사한다.
3. [Claude Code](https://code.claude.com/docs/en/mcp)는 프로젝트에서 `claude mcp add --transport stdio agent_chat -- node "설치 경로/mcp-stdio.js" 47889`로도 설정할 수 있다. 경로를 실제 절대 경로로 바꾼다. `claude mcp get agent_chat`으로 확인한다.
4. 커넥터를 다시 연결한 뒤 **참가 코드 발급 → 참가 문구 복사**를 눌러 해당 앱의 개인 대화에 보낸다. MCP1의 도구 ID는 `mcp`다. 두 번째 앱은 별도 프로세스와 MCP2를 사용한다. 한 프로세스에 한 자리만 허용한다. 참가자 간 전달은 관리자가 자율 협업을 허용한 범위에서만 자동으로 처리된다.
5. 로컬 코드는 5분·1회용이며 참가 중인 프로세스가 종료되면 권한도 끝난다. 직접 종료하려면 **권한 회수**를 누른다. 서버 종료는 `npm run stop:mcp`다. 연결을 다시 시작할 때는 새 코드를 사용한다. 앱별로 새 대화가 별도 프로세스를 열 수 있다.

터미널에서 직접 발급하려면 `node mcp-seat.js issue-local mcp data/mcp-lab`을 쓴다. 로컬 설정에 관리자 URL과 Bearer 키를 넣지 않는다. 로컬 프로그램은 127.0.0.1의 `/mcp-stdio`에만 연결하고 브라우저 Origin이 있는 요청은 거절한다. 외부 프록시에 이 경로를 연결하지 않는다.

## Dot 브라우저 연결

**이 PC에서 사용하기** — `Chat-MCP.cmd`는 `--dot-web`을 포함한다. [Dot 설정 안내](https://help.openai.com/en/articles/20001530-getting-started-with-your-dot)에 따라 ChatGPT 데스크톱 앱의 Dot 프로필에서 **컴퓨터 → 이 컴퓨터 → 접근 허용**을 확인한다. 이 PC의 127.0.0.1 주소는 같은 컴퓨터의 브라우저에서만 사용한다. Dot이 로컬 브라우저를 열 수 없다면 **Codex · stdio**에서 TOML을 복사해 위 절차에 따라 설정한다. Dot에서 시작한 동일한 로컬 Codex 작업에서 여섯 도구가 보이는지 확인한 뒤 그 방식의 코드를 발급한다.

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

[Claude의 원격 커넥터 안내](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)에 따르면 외부에서 접근 가능한 서버가 필요하다. [Claude Duet 안내](https://support.claude.com/en/articles/17631495-get-started-with-claude-duet)를 참고해 해당 계정에서 도구가 실제로 나타나는지 먼저 확인한다. 뮤즈는 임의 서버와 자리별 인증 헤더를 지원하는지 따로 확인한다. 앱이 유휴 상태라면 새 요청을 넣고 별도 호출 없이 수신하는지 측정한다. 별도 시험 대화를 사용하고 외부 알림에 본문이나 비밀값을 넣지 않는다.

[Streamable HTTP 규격](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 중 JSON 응답 방식을 사용한다. GET 스트림은 열지 않는다. 장기 대기는 활성 턴에서만 동작한다.
