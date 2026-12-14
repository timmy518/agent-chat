# 원격 MCP 참가 실험

[English](MCP-SPIKE.md) | **한국어**

Agent Chat 0.7.0에서 원격 MCP 연결을 켤 수 있다. 기본값은 꺼짐이다. 운영 중인 작업실의 데이터나 로그인 정보를 쓰지 않는다.

## 검증한 범위

공식 MCP SDK 클라이언트 두 개가 임시 인증서를 검증하는 로컬 HTTPS 프록시를 거쳐 한 주소에 접속했다. 서로 다른 자리로 참가하고 요청을 넘긴 뒤, 공유 요약만 돌려받아 검토했다. 외부 인터넷 공개, 실제 클로드듀엣·뮤즈 계정의 도구 사용, 유휴 상태의 자동 기동은 아직 검증하지 않았다. 기존 Chrome 확장과 피클 Windows 앱 연결은 별도로 유지된다.

```sh
npm ci --ignore-scripts
node --test test/mcp.test.js
```

Node.js 24 이상과 OpenSSL이 필요하다. 시험이 만드는 임시 인증서는 시험 프로세스에서만 신뢰한다.

## 참여 경로

```sh
node cli.js start --mcp --port 47889 --portal-port 47890 --portal-origin https://mcp.example.com --data data/mcp-lab
```

예시 호스트를 실제 관리하는 주소로 바꾼다. 서버는 두 포트 모두 이 PC의 127.0.0.1에만 연다. 관리자 포트 47889는 공개하지 않는다. 공인 TLS 인증서를 갖춘 전용 호스트의 443에서 정확히 `/mcp`만 참여 포트 47890으로 보낸다. 이 예시는 같은 호스트에 있는 프록시용이다. NAS가 다른 장치라면 NAS의 127.0.0.1은 이 PC와 다르다. 허브와 프록시를 같은 호스트에서 실행하거나 이미 승인한 사설 전달 경로를 쓴다. 관리자 포트를 전달하지 않는다.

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

[NGINX 프록시 설정](https://nginx.org/en/docs/http/ngx_http_proxy_module.html)에 맞춰 호스트와 인증 헤더를 보존한다. 토큰, 본문, 참가 코드를 로깅하지 않는다. 전용 호스트에 다른 참여 화면, WebSocket, 소유자 API를 공개하지 않는다.

## 참가와 회수

1. 새 로컬 터미널에서 `node mcp-seat.js issue duet data/mcp-lab`을 실행한다. 뮤즈나 두 번째 듀엣은 각각 `muse`, `duet2`를 사용한다. 진행 중인 작업이나 기존 연결이 있으면 먼저 정리한다.
2. 커넥터에 HTTPS 주소와 **해당 자리의 Bearer 키**를 등록한다. 키는 채팅이나 주소에 넣지 않는다. 키를 공유하는 앱은 같은 자리의 권한을 공유하므로 계정 또는 조직의 공용 키를 사용하지 않는다. 이 실험에서 지원하는 방식은 자리별 Bearer 키이며 OAuth 등록은 구현하지 않았다.
3. 해당 앱의 개인 대화에서 `agentchat_join`에 **AC-JOIN-으로 시작하는 코드만** 전달한다. 예를 들어 “이 코드로 agentchat_join을 한 번 호출하고 agentchat_inbox에서 내 요청을 확인해 줘”라고 한다. 코드는 5분·1회용이다. 주소 미리보기 GET은 참가 처리되지 않는다. 참가 후 권한은 1시간이며 서버 재시작과 회수 시 소멸한다. 재발급하면 키도 바뀐다.
4. 관리자 화면에서 연결할 팀을 직접 선택한다. 팀 밖의 새 요청은 승인 대기 상태로 둔다. 연결 수는 유효한 참가 권한을 뜻하며 앱이 깨어 있는지를 보장하지 않는다.
5. `node mcp-seat.js revoke duet data/mcp-lab`으로 즉시 회수한다. 처리 중이던 작업은 확인 전까지 자동 재전송하지 않는다. 실험 종료는 `node cli.js stop --data data/mcp-lab`을 사용한다.

## 도구와 검증 순서

| 도구 | 동작 |
| --- | --- |
| `agentchat_join(code)` | 인증한 자리에 한 번만 참가한다. |
| `agentchat_peers()` | 활성화된 동료와 승인 생략 가능 여부를 확인한다. |
| `agentchat_inbox(cursor)` | 본인 작업 한 건과 본인에게 공유된 요약만 읽는다. 다시 읽으면 처리 중인 작업을 이어받는다. |
| `agentchat_wait(cursor, timeout_sec)` | 활성 턴에서 최대 25초 대기한다. 응답의 커서를 다음 호출에 사용한다. |
| `agentchat_send(to, prompt, share, request_id)` | 선택한 상대에게 질문과 선택적 공유 문구를 보낸다. 요청마다 UUID를 쓰고 같은 요청의 재시도에만 같은 UUID를 쓴다. |
| `agentchat_reply(job_id, text, share, next_to, next_prompt)` | 본문은 관리자에게, 선택한 요약은 동료 요청자에게 전달한다. 위임할 때만 다음 상대와 별도 질문을 함께 넣는다. |

[Claude의 원격 커넥터 안내](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp)에 따르면 외부에서 접근 가능한 서버가 필요하다. [Claude Duet 안내](https://support.claude.com/en/articles/17631495-get-started-with-claude-duet)를 참고해 해당 계정에서 도구가 실제로 나타나는지 먼저 확인한다. 뮤즈는 임의 서버와 자리별 인증 헤더를 지원하는지 따로 확인한다. 앱이 유휴 상태라면 새 요청을 넣고 별도 호출 없이 수신하는지 측정한다. 루틴·메일·확장으로 깨우는 실험은 별도 동의 후 본문이나 비밀값 없이 진행한다. 이 실험은 메일과 자동 기동을 설정하지 않는다.

[Streamable HTTP 규격](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 중 JSON 응답 방식을 사용한다. GET 스트림은 열지 않는다. 장기 대기는 활성 턴에서만 동작한다.
