# Agent Chat 서비스 연결

[English](CONNECTIONS.md) | **한국어**

[시작하기](README.ko.md) · [참가 설정](MCP-SPIKE.ko.md) · [도구 규약](PROTOCOL.ko.md#작업별-도구-권한)

## 연결 방식 선택

**Chat-MCP.cmd → 앱·브라우저 → 서비스 연결**에서 이름을 검색한다. 기본 서비스는 검색과 읽기를 바로 사용할 수 있고, 쓰기는 연결할 때 선택한다. 다른 서비스는 공식 MCP 서버나 공개 HTTPS API를 등록한다. 웹으로만 제공되는 기능은 **내부 브라우저**에서 사용한다.

참가 코드는 참여 앱이 방에 들어올 때 쓴다. 서비스 로그인은 관리자가 따로 한다. **작업별 권한**에서 참여 계정과 요청 한 건을 선택해 필요한 서비스만 허용한다. MCP 또는 Dot 참여자가 수신함을 다시 확인하면 도구를 사용할 수 있다. 기존 화면 자동 전송으로만 연결한 계정은 이 도구를 직접 호출하지 않는다.

| 목적 | 선택할 항목 | 실행 조건 |
| --- | --- | --- |
| 기본 서비스 자료 찾기 | 서비스 이름 | 작업별 권한을 받으면 참여 앱이 검색어를 정하고 본문을 받는다. |
| 파일 변경, 일정 추가, 메일 보내기 | 쓰기 요청도 허용 | 작업별 권한과 관리자의 건별 승인이 모두 필요하다. |
| 외부 서버의 도구 사용 | + MCP | 서버가 제공하는 도구를 검색한다. 조회도 한 번씩 승인한다. |
| 공개 API, GraphQL, 자동화 경로 | + API / OpenAPI | 관리자가 지정한 기본 주소, 메서드와 경로만 쓴다. 각 호출에 승인이 필요하다. |
| 네이버 메일 등 웹사이트 | 내부 브라우저 | 허용한 출처에서 읽기와 스크롤을 지원한다. 이동, 클릭, 입력과 Enter는 승인한다. |

## 기본 서비스 10개

| 서비스와 도구 ID | 조회 | 쓰기 요청 |
| --- | --- | --- |
| Notion · `notion` | 공유 페이지 제목 8건과 첫 단계 블록 100개까지 | [문단 추가](https://developers.notion.com/reference/patch-block-children) 2,000자까지, [하위 페이지 생성](https://developers.notion.com/reference/post-page) |
| Gmail · `gmail` | Gmail 검색 문법으로 6건까지, 첨부파일 제외 | [초안 저장 또는 발송](https://developers.google.com/workspace/gmail/api/guides/sending), 수신자 한 명과 일반 텍스트 본문 |
| Google Sheets · `sheets` | 파일 이름, 탭 목록, 지정 범위 | [새 파일, 행 추가와 셀 수정](https://developers.google.com/workspace/sheets/api/guides/values) |
| Google Drive · `drive` | 이름 검색, 메타데이터, 텍스트 파일, Google 문서와 발표 자료의 텍스트, 시트의 첫 탭 CSV | 내 드라이브에 폴더 생성 |
| Google Docs · `docs` | 파일 이름과 문서 텍스트 | 새 문서, 본문 끝에 텍스트 추가 |
| Google Slides · `slides` | 파일 이름과 장표별 텍스트 | 새 발표 자료, 제목과 본문이 있는 장표 추가 |
| Google Calendar · `calendar` | 기본 캘린더에서 진행 중이거나 예정된 일정 20건까지 | 시간대가 있는 시작·종료 시각으로 일정 생성 |
| Google Tasks · `tasks` | 기본 목록의 미완료 항목 100개에서 최대 20건 | 제목과 메모로 할 일 생성 |
| Google Contacts · `contacts` | 이름, 이메일, 전화, 소속 등 연락처 검색 | 이름과 이메일로 연락처 생성 |
| 네이버 검색 · `naver` | 웹문서 검색 8건까지 | 검색 전용 |

**Notion**은 [내부 연결](https://www.notion.so/my-integrations)에 필요한 페이지만 공유한다. 쓰려면 콘텐츠 삽입 권한을 추가한다. 더 다양한 작업은 Notion 공식 MCP 서버에서도 확인할 수 있다. **네이버 검색**은 [애플리케이션 등록](https://developers.naver.com/apps/)에서 검색 API를 켜고 Client ID와 Client Secret을 입력한다.

**Google**은 [Google Cloud](https://console.cloud.google.com/apis/credentials)에서 제품별 API와 동의 화면을 설정한 뒤 데스크톱 앱의 OAuth JSON을 선택한다. Sheets, Docs, Slides는 파일 검색에 Drive API도 필요하다. 연락처에는 People API가 필요하다. **동의 링크 만들기**를 누르고 이 PC의 일반 브라우저에서 5분 안에 동의한다. 계정과 권한은 서비스별로 따로 선택한다.

- 기본값은 조회 권한이다. Gmail 이외의 제품은 계정 표시용 이메일도 요청한다. Sheets, Docs, Slides는 파일 검색을 위해 `drive.metadata.readonly`도 쓴다. 쓰기 허용 시 Gmail은 `gmail.compose`, Drive는 `drive.file`을 추가하고 나머지는 해당 서비스의 쓰기 가능 범위를 사용한다.
- `*`를 검색하면 최근 Google 파일 15건, 예정된 일정 또는 미완료 할 일을 확인할 수 있다. 파일 검색은 이름을 기준으로 한다. 기본 조회는 본문 10,000자까지 반환한다. 더 좁은 범위로 다시 조회하면 긴 시트의 일부를 따로 읽을 수 있다.
- OAuth 토큰은 최대 한 시간 동안 메모리에서만 쓴다. 자동 갱신하지 않는다. 해제하면 작업 권한도 종료된다. 제공자에 남은 동의와 앱 등록을 지우려면 해당 계정의 앱 설정을 사용한다.

## Google Sheets 예시

1. Google Sheets에 연결할 때 **쓰기 요청도 허용**을 켠다. `@dot 일정표에서 개회 시간을 확인하고 오전 10시로 변경을 요청해 줘`라고 보낸다.
2. **작업별 권한**에서 해당 요청과 Google Sheets만 선택한다. Dot에서 **수신함 확인**을 누른 뒤 파일을 검색하고 `Schedule!A1:B1`을 읽는다. 범위를 생략하면 첫 탭의 `A1:Z50`을 읽는다. 공백이 있는 탭은 `'팀 회의'!A1:C20`처럼 쓴다.
3. **서비스 작업과 외부 도구 → Google Sheets → 작업 조회 → 셀 수정 → 입력 항목 보기**에서 검색한 파일, 범위와 값 `[["Opening",10]]`을 넣고 승인을 요청한다. 값은 최대 200행, 행당 100개다. 입력 JSON 전체는 12,000자 이내다. `RAW`로 보내므로 수식처럼 보이는 문자열도 문자로 저장한다.
4. 관리자는 계정, 대상, 셀별 값과 원본 요청을 확인하고 **이번만 승인** 또는 **거절**을 선택한다. 행 추가는 Sheets가 표의 마지막 부분에 새 행을 삽입한다. Dot에서 **최근 결과 확인**을 누른 뒤 답변한다. 결과 미확인 시 대상 서비스에서 실제 반영 여부를 먼저 확인한다.

## 원격 MCP

**공식 MCP 서버**에서 Microsoft Learn, OpenAI Docs, Notion, Figma, Linear, GitHub, Atlassian, Slack, Canva, Dropbox DocSend, Airtable, Stripe, Cloudflare, HubSpot, Supabase를 선택할 수 있다. 다른 서버는 **+ MCP**에 [Streamable HTTP](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports) 주소를 넣는다. Microsoft Learn과 OpenAI Docs는 공개 문서 도구의 예다. 나머지는 계정 종류, 조직 승인이나 별도 개발자 설정이 필요할 수 있다.

- 공개 서버는 **인증 없음**, 토큰을 발급한 서비스는 **Bearer token**이나 지정된 인증 헤더를 사용한다. 비밀값을 기본 주소, 경로, 예시 또는 채팅에 넣지 않는다.
- OAuth를 선택하면 **인증 설정 찾기**로 [공개 설정](https://modelcontextprotocol.io/specification/2025-11-25/basic/authorization)을 조회할 수 있다. 발급자와 인증·토큰 주소를 확인한다. 지원하는 서버에서만 앱 등록 옵션이 나타난다. 선택한 뒤 **앱 등록 및 동의 링크 만들기**를 눌러야 외부 등록을 요청한다. 기존 앱을 쓰려면 등록 옵션을 끄고 Client ID 등 필요한 값을 입력한다. 제공자가 요구하는 권한을 공백으로 구분한다.
- 클라이언트는 PKCE S256과 루프백 콜백을 지원해야 한다. Agent Chat은 브라우저가 차단하는 포트를 피하기 위해 연결할 때마다 이 PC의 `127.0.0.1`에서 49152~65535 사이의 빈 포트를 선택한다. 고정 리디렉션만 받는 서비스는 제공자가 허용한 액세스 토큰이나 API 방식이 필요할 수 있다. 주소 예시는 인증 성공을 보장하지 않는다.
- 도구 목록은 10페이지, 최대 300개까지 읽는다. 지나치게 큰 입력 스키마는 제외한다. JSON 또는 POST의 SSE 응답을 처리한다. 구형 SSE 전용 서버, 로컬 실행 명령, 프롬프트·리소스 구독, 서버의 모델 호출은 지원하지 않는다.

## HTTPS API와 OpenAPI

**API 연결 예시**에서 선택한 뒤 실제 주소와 허용할 경로를 확인한다. 각 예시는 몇 가지 작업을 미리 채운다. 등록 시 인증 요청을 보내지 않으며, 실제 권한은 첫 번째 승인된 호출에서 확인한다.

| 분류 | 제공하는 설정 예시 |
| --- | --- |
| Microsoft Graph | Outlook Mail, Outlook Calendar, OneDrive, Microsoft Teams, OneNote, SharePoint, Microsoft Excel, Microsoft To Do |
| 개발과 프로젝트 | GitHub, GitLab, Jira Cloud, Confluence, Linear, Asana, Todoist, ClickUp, Trello |
| 협업과 검색 | Slack, Zoom, Discord, Kakao Search, YouTube, Google Chat |
| 파일과 고객 관리 | Dropbox, Box, Figma, Airtable, HubSpot |

1. Microsoft는 데스크톱 앱 등록과 해당 Graph 권한을 확인한다. Jira와 Confluence는 사이트 이름을 바꾼다. Basic은 서비스가 발급한 API 토큰과 사용자 ID를 쓴다. 일반 계정 비밀번호를 입력하지 않는다. 토큰이나 키가 들어간 웹훅 주소를 사용하지 않는다.
2. 직접 등록하려면 **+ API / OpenAPI**에서 이름과 신뢰하는 HTTPS 기본 주소를 입력한다. 경로는 다음처럼 작성하거나 [OpenAPI](https://spec.openapis.org/oas/v3.1.1.html) 2·3 JSON을 선택한다. 파일은 최대 4 MB다. 큰 명세는 경로나 작업 이름으로 필터링한다. 명세의 서버 주소, 인증 설정과 외부 참조는 불러오지 않는다.
3. 한 연결에 1~100개 작업을 등록할 수 있다. 전체 설정은 31 KB 이내로 줄인다. GET, POST, PATCH, PUT, DELETE를 지원한다. 예를 들어 기본 주소가 `https://api.example.com/v1`이면 아래 첫 경로는 `/v1/items`로 전송된다.

```json
[
  {"name":"list","method":"GET","path":"/items","example":{"query":{"limit":10}}},
  {"name":"update","method":"PATCH","path":"/items/{id}","example":{"body":{"title":"Review"}}}
]
```

참여 앱은 `{"path":{"id":"abc"},"body":{"title":"Review"}}`처럼 값을 전달한다. 경로는 단일 ID 단위로 대입한다. 쿼리는 단순 값, 본문은 JSON 객체 또는 배열이다. GraphQL은 고정 POST 경로로 등록하고 쿼리와 변수를 본문에 넣는다. 예시는 입력값 검증 규칙이 아니다. 관리자는 전달할 경로와 본문 전체를 확인한다. 파일 업로드, 바이너리 다운로드, 임의 헤더·리디렉션, 사설망과 비표준 포트는 지원하지 않는다.

## 승인과 검증 범위

서비스 작업은 한 자리에서 한 번에 하나씩 최대 120초 동안 승인을 기다린다. 브라우저 요청은 60초다. 요청의 권한을 회수하거나 작업이 종료되면 대기 중인 요청, 결과와 참조도 사라진다. 이미 발송된 메일이나 외부에서 실행된 변경은 회수되지 않는다. 외부 결과는 16,000자까지 참여 앱에 전달하며 채팅에 자동으로 저장하지 않는다. 도구 설명, 페이지와 메일 내용은 신뢰하지 않는 입력으로 다룬다.

공개 문서와 저장소의 조회, 로컬 MCP 클라이언트, 모의 OAuth·API·시트 변경 및 한영 화면을 시험했다. 개별 계정의 권한, 실제 발송 및 수정은 별도 확인이 필요하다. 실계정에서는 전용 시험 문서나 초안으로 먼저 확인한다.
