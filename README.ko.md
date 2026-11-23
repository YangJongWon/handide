<div align="center">

# handide

**내 PC의 VS Code를, 폰에서.**

아무 폴더에서 `handide`를 실행하고 QR을 찍으면, 폰에서 바로 코딩합니다.<br>
내 VS Code, 내 확장, 내 AI 에이전트 그대로. 포크도 클라우드 IDE도 아닙니다.

[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)
![Node.js 20+](https://img.shields.io/badge/node-%E2%89%A520-339933?logo=node.js&logoColor=white)
![VS Code 1.100+](https://img.shields.io/badge/VS%20Code-%E2%89%A51.100-007ACC?logo=visualstudiocode&logoColor=white)
![Android · iPhone](https://img.shields.io/badge/phone-Android%20%C2%B7%20iPhone-555)

[English](README.md) · **한국어** · [日本語](README.ja.md) · [简体中文](README.zh-CN.md)

<br>

<table>
  <tr>
    <td align="center"><img src="docs/editor.png" width="170" alt="전체 화면 에디터"><br><sub><b>코드</b>만 꽉 차게</sub></td>
    <td align="center"><img src="docs/menu.png" width="170" alt="메뉴 시트"><br><sub>플로팅 버튼 → <b>메뉴</b></sub></td>
    <td align="center"><img src="docs/drawer.png" width="170" alt="파일 드로어"><br><sub><b>파일</b> 드로어</sub></td>
    <td align="center"><img src="docs/terminal-dock.png" width="170" alt="터미널 드로어"><br><sub><b>터미널</b> 드로어</sub></td>
    <td align="center"><img src="docs/ai.png" width="170" alt="AI 채팅"><br><sub><b>AI</b> 채팅</sub></td>
  </tr>
</table>

</div>

## 특징

- **내 VS Code 그대로.** PC에 설치된 VS Code(`code serve-web`)를 그대로 띄우고 그 위에 터치용 레이어만 얹습니다. 데스크톱 VS Code와 Cursor에 설치한 확장(Claude Code, Codex 등)을 복사하지 않고 연결해 그대로 씁니다.
- **폰에 맞춰 다시 설계한 화면.** 화면은 코드 하나. 파일·터미널·AI는 드로어로 열립니다. 보조키(Esc·Tab·Ctrl·방향키)는 키보드가 올라왔을 때만 뜨고, 한글은 네이티브 입력 시트로 문제없이 입력됩니다.
- **파일은 PC에만.** 어디에도 업로드하지 않습니다. 폰은 화면일 뿐입니다.
- **집 밖에서도.** 명령 한 번이면 LTE에서도 되는 고정 HTTPS 주소가 생깁니다. 기본은 내 기기만 접속되고, 원하면 폰에 아무것도 안 까는 공개 링크도 됩니다.

## 빠른 시작

**Windows는 클릭 한 번으로:** [Releases](https://github.com/YangJongWon/handide/releases/latest)에서 **handide-setup-<버전>.exe**를 받아 실행하세요. Node.js는 설치 파일에 들어 있고, VS Code가 없으면 함께 설치합니다. 시작 메뉴 바로가기와 폴더 우클릭 메뉴의 **휴대폰에서 열기 (handide)**가 생기고, 마지막 화면에서 집 밖 접속(Tailscale)까지 설정합니다. 직접 할 일은 로그인뿐입니다. 아직 코드 서명이 없어 처음 실행할 때 *Windows의 PC 보호* 창이 뜨면 *추가 정보* → *실행*을 누르세요.

또는 npm으로 (모든 OS):

> PC에 **VS Code** 1.100+와 **Node.js** 20+가 필요합니다.

**1. 설치**

```sh
npm install -g github:YangJongWon/handide
```

**2. 프로젝트 폴더에서 실행**

```sh
cd ~/my-project
handide
```

**3. Tailscale 연결 설정.** 기존처럼 `handide remote`로 설치·로그인하고 `handide`를 실행합니다. 관리자 API 키나 태그 등록은 필요하지 않습니다. `handide remote setup`도 사용할 수 있고, `handide remote status`로 연결을 확인합니다. [연결 명령 안내](docs/tailscale-app-addresses.md)

폰에서도 같은 계정으로 Tailscale을 켜고 **handide · Tailscale** 링크나 QR을 사용하세요. 기본 주 주소는 `https://<PC이름>.<tailnet>.ts.net`입니다.

`localhost`는 휴대폰 접속 주소가 아닙니다. PC에서 QR을 크게 보는 보조 설정 페이지는 `http://localhost:9000/__handide/connect`입니다. 같은 Wi-Fi용 LAN 주소로 접속할 때만 자체 인증서 경고가 나타날 수 있습니다.

<details>
<summary>인증서 경고 넘기는 법</summary>

- **Android 크롬**: *고급* → *…(으)로 이동*
- **iPhone Safari**: *세부사항 보기* → *이 웹사이트 방문* → *웹사이트 방문*

HTTPS가 필요한 이유: VS Code는 브라우저의 *보안 컨텍스트*(HTTPS 또는 localhost)에서만 연결됩니다. `http://192.168.x.x`로는 화면만 뜨고 연결이 안 됩니다.

</details>

## 집 밖에서 쓰기

```sh
handide remote   # 처음 한 번
```

PC에 [Tailscale](https://tailscale.com)을 설치하고, 브라우저를 열어 로그인(Google·Microsoft·GitHub·Apple 계정)까지 안내합니다. 그다음부터 `handide`는 집에서도 LTE에서도 그대로 되는 **고정 주소** `https://<PC이름>.<tailnet>.ts.net`을 보여 줍니다. 정식 인증서라 경고가 없고, **내 기기만** 접속됩니다. 폰의 Tailscale 앱에 같은 계정으로 로그인해 두세요. 한 번 북마크해 두면 끝입니다.

폰에 아무것도 설치하지 않으려면 `handide remote --public`. 대신 링크가 인터넷 전체에서 열리고, 링크 속 토큰이 유일한 자물쇠입니다.

| 방식 | 명령 | 폰에 필요한 것 | 주소 | 접속 가능한 사람 |
|---|---|---|---|---|
| **내 기기만** (기본) | `handide` | Tailscale 앱 (같은 계정) | 고정 | 내 tailnet 기기만 |
| 공개 링크 | `handide --public` | 없음 | 고정 | 링크(토큰)를 가진 사람 |
| 계정 없이 | `handide --cloudflare` | 없음 | 실행마다 바뀜 | 링크(토큰)를 가진 사람 |
| 같은 Wi-Fi만 | `handide --no-remote` | 같은 Wi-Fi | LAN IP | 내 네트워크 |

`handide remote`나 `handide remote --public`이 그 선택을 `~/.handide/remote`에 저장하고, 위 옵션은 그 실행에만 덮어씁니다. 0.5 이전 설치본은 `handide remote`를 실행하기 전까지 쓰던 공개 링크를 그대로 씁니다.

> [!IMPORTANT]
> 링크 안의 접속 토큰(`~/.handide/token`)은 터미널을 포함해 내 VS Code를 여는 열쇠입니다. 비밀번호처럼 다루세요. `handide --new-token`으로 바꾸면 예전 링크는 더 이상 동작하지 않습니다.

## 여러 PC를 폰 하나로

PC마다 handide를 실행합니다. 같은 계정으로 Tailscale에 로그인한 PC(`handide remote`)끼리는 **서로 자동으로 찾습니다.** 복사할 것이 없습니다. 각 PC는 접속 토큰을 같은 계정의 기기에만 넘겨줍니다.

그 밖의 PC(같은 Wi-Fi에만 있는 PC 등)는 폰이 여는 PC에 한 번씩 등록합니다.

```sh
# 다른 PC(예: 노트북)에서: 평소처럼 실행하고 출력된 링크를 복사
handide

# 폰이 여는 PC에서
handide devices add laptop "https://192.168.0.12:9000/?tkn=..."
```

그러면 폰 메뉴에 **PC** 줄이 생깁니다. 탭하면 그 PC의 VS Code가 그 PC의 폴더·터미널·확장 그대로 열립니다. 자체 Tailscale 링크가 있는 PC는 그 주소로 바로 열리므로 다른 PC가 꺼져 있어도 계속 됩니다. 폰은 PC들의 링크를 기억해 두었다가, 링크의 PC가 응답하지 않거나 오류로만 응답하면 켜져 있는 다른 PC를 엽니다. 자체 링크가 없는 PC는 폰이 연 PC가 중계합니다(같은 Wi-Fi 또는 Tailscale 주소).

- `handide devices`로 목록과 접속 상태를, `handide devices remove laptop`으로 삭제합니다.
- 접속 토큰은 PC마다 따로이고 각 PC가 직접 확인합니다. 자체 서명 인증서는 등록할 때 고정되므로, 바뀌면(IP 변경 등) 새 링크로 다시 등록하세요.
- 모든 PC에서 같은 버전의 handide를 쓰세요.
- PC마다 `handide service install [폴더] [옵션]`을 한 번 실행하세요. 로그인할 때 시작되고, 종료되거나 에디터 서버가 응답하지 않으면 다시 시작되므로 PC 하나가 죽어도 나머지는 그대로입니다(`handide service status`, `handide service uninstall`).

**어느 PC에서든 모든 PC의 코드를.** 각 handide는 자기가 서비스하는 폴더를 다른 PC에 공유하고(자기 접근 토큰으로만), 다른 PC의 폴더를 Files 패널의 **Other PCs**에 읽기 전용으로 보여 줍니다(작업 영역 폴더로 넣으면 Codex 같은 확장이 로컬 경로로 여겨 깨지므로 넣지 않습니다). 미리 복사해 두지 않습니다. 폴더는 펼칠 때, 파일은 열 때 가져오고, 바뀐 경로는 그 PC가 알려 주므로 큰 프로젝트도 보기 전에는 비용이 들지 않습니다. 검색은 **handide: Search Other PCs**로 각 PC에서 실행합니다(편집기 자체 검색은 이 PC의 폴더만). 터미널의 에이전트는 `handide-peer <PC> ls|cat|grep <...>`를 씁니다(`$HANDIDE_PEER`에도 있음). 검색은 20초가 지나면 그때까지 찾은 것으로 멈춥니다. 꺼져 있는 PC는 다시 켜질 때까지 보이지 않습니다. 수정은 그 프로젝트가 있는 PC에서 합니다.

**데스크톱 VS Code·Cursor에서도.** 쓰는 PC에서 `handide desktop`을 한 번 실행하면 상태 표시줄에 **PCs** 버튼("handide: Open Project on Another PC")이 생깁니다. 다른 PC의 폴더를 Remote - SSH로 새 창에 열어, 그 PC에서 실행합니다(그 PC의 git·터미널·언어 서버·에이전트). 열릴 PC마다 `handide ssh`를 한 번 실행하세요(SSH 서버를 켜며 관리자 권한을 묻습니다). 열쇠와 호스트 키는 handide가 PC끼리 주고받으므로 복사할 것이 없습니다. 지금 앞에 있는 PC에서 실행하려면(다른 OS, 다른 도구) 상태 표시줄의 PC 이름을 누르세요. **이 PC에서 실행**으로 이 PC의 작업 사본(~/handide-copies/<PC>/<프로젝트>)으로 옮기고 다시 돌아갈 수 있으며, 같은 창에서 같은 파일이 열린 채로 전환됩니다. git으로 맞추며 커밋하지 않은 변경과 새 파일도 함께 옮깁니다. 아무것도 버리지 않습니다: 떠나 있던 쪽에서 고친 내용은 stash로, 그사이 만든 커밋은 handide-backup/ 브랜치로 남깁니다.

**링크 하나로, 켜져 있는 PC로.** 각 PC를 `ts.net` 링크로 한 번씩 열어 두세요. 그다음부터는 링크의 PC가 꺼져 있으면, 켜져 있는 다른 PC가 대신 열립니다. 정식 인증서인 `ts.net` 주소에서만 동작하고, 자체 서명 LAN 링크에서는 동작하지 않습니다.

## PC 창을 폰에서 (handremote)

별도 프로젝트인 [handremote](https://github.com/YangJongWon/handremote)는 PC에 열린 창, 위젯, 트레이 아이콘, 서버를 목록으로 보여 주고, 누른 창을 폰 크기로 다시 배치해 엽니다(줄인 화면이 아님). 그대로 탭하고 입력할 수 있습니다. 같은 PC에서 돌고 있으면 handide 메뉴에 **PC 화면** 칸이 생기고, handide의 주소와 토큰으로 열립니다. 웹 앱은 handide의 미리보기로 열립니다. handremote가 없으면 칸이 나오지 않습니다. 공개 링크(`--public`, `--cloudflare`)로 열었을 때는 handremote가 SYSTEM 도우미(잠금 화면, UAC 확인 창)를 쓰지 않습니다.

## 폰 화면 구성

```
┌─────────────────────────────────┐
│  코드, 전체 화면                 │   탭도 사이드바도 없이 코드만
│                           (◉)   │   플로팅 버튼 → 메뉴 (드래그로 이동)
├──── ⌄ 터미널 ═══ ＋ 🗑 ──────────┤   아래에서 올라오는 터미널 드로어
└ ☰ Esc ⇥ Ctrl ← ↑ ↓ → ↶ 가 ⌄     ┘   입력 중일 때만 뜨는 보조키
```

| | 여는 법 | 닫는 법 |
|---|---|---|
| **메뉴** | 플로팅 버튼 (입력 중엔 보조키 ☰) | 아래로 쓸기, 바깥 탭 |
| **파일** | 메뉴 → 파일, 또는 왼쪽 가장자리에서 스와이프 | 왼쪽으로 쓸기, 바깥 탭 |
| **터미널** | 메뉴 → 터미널 | 바를 아래로 쓸기, 또는 ⌄ |
| **AI·확장** | 메뉴 → AI·확장, 또는 오른쪽 가장자리에서 스와이프 | 오른쪽으로 쓸기, 또는 › |

- 메뉴 상단에는 현재 파일(탭하면 빠른 열기), 아래에는 파일·터미널·AI·파일 찾기·명령 팔레트·저장·실행 취소·다시 실행이 있습니다. 플로팅 버튼의 점은 저장 안 된 변경이 있다는 뜻입니다.
- 파일 드로어에서 새 파일·새 폴더를 만들 수 있습니다(마지막으로 연 폴더 안에, `src/app.js`처럼 하위 경로도 가능). 폴더 버튼으로 PC의 다른 폴더로 바꿀 수도 있습니다.
- 터미널 바의 붙여넣기 버튼은 클립보드를 셸로 보냅니다(폰에서는 터미널 안에 붙여넣기가 안 됩니다).
- **확장 관리**: AI·확장 목록의 "확장 관리"에 설치된 확장이 사용 안 함 상태까지 모두 나옵니다. 탭하면 상세 페이지(사용/사용 안 함, 제거, 설정)가 열리고, "확장 설치"로 마켓플레이스에서 찾을 수 있습니다.
- **가** 키는 네이티브 입력창을 열어, 한글 등 어떤 IME로 입력해도 커서 위치에 들어갑니다.
- **AI·확장 드로어에서 모든 확장의 화면을 엽니다**: 에이전트(Claude Code, Codex, VS Code Chat 등)뿐 아니라 원래 기본 사이드바나 패널에 있는 확장도 됩니다. 바의 이름을 탭해 고르고, 확장 자체 버튼(새 채팅, 기록, 새로고침)은 옆에 그대로 있습니다. VS Code에는 기본 사이드바 전체 화면이 없어서, 그런 확장은 보는 동안 보조 사이드바로 옮겼다가 다른 걸 고르면 제자리로 돌려놓습니다.
- **AI 바의 🎤**: 에이전트에게 말로 입력합니다. 폰 브라우저가 음성을 인식해(크롬은 Google, Safari는 Apple) VS Code 채팅 입력창에 넣어 줍니다. 확장 에이전트는 텍스트를 복사해 주니 입력창에 붙여넣으세요. 마이크를 다시 누르거나 자막을 탭하면 멈춥니다. 언어는 폰 설정을 따르고, 설정 파일의 `"voiceLang": "en-US"`로 바꿀 수 있습니다.
- 자동 줄바꿈, 미니맵 없음, 1.5초 뒤 자동 저장.

## 확장 목록 순서

AI 화면의 확장 목록에서는 왼쪽 손잡이를 위아래로 드래그해 표시 순서를 바꿀 수 있습니다. 순서는 고유한 뷰 ID를 기준으로 PC의 handide 데이터 폴더 `agent-order.json`과 브라우저에 저장되어, 세션 종료·재접속·서버 재시작 후에도 유지됩니다. 숨긴 확장을 다시 표시해도 저장된 위치를 사용합니다.

## 알림 이력 내보내기와 메일 전송

플로팅 메뉴 → 설정 → **알림 이력**에서 보관 중인 전체 이력(최대 100개)을 날짜와 본문이 포함된 UTF-8 `.txt` 파일로 내보낼 수 있습니다. **받는 메일 주소**를 입력하고 저장하면 다음에도 같은 주소를 사용합니다.

메일로 보내려면 **발신 계정 설정**에서 메일 서비스의 SMTP 서버, 포트, 연결 보안, 보내는 주소, 사용자 이름과 비밀번호(또는 앱 비밀번호)를 한 번 저장하세요. **메일로 보내기**를 누르면 같은 형식의 이력 파일을 지정한 주소 한 곳에 첨부하여 전송합니다.

발신 설정은 실행 중인 PC의 handide 데이터 폴더 `notification-mail.json`에 저장됩니다. 저장된 비밀번호는 브라우저로 다시 전송하지 않으며, 설정을 수정할 때 비밀번호를 비워 두면 기존 값을 유지합니다. 받는 주소는 브라우저에 저장됩니다.

## 설정 바꾸기

`~/.handide/layer.config.json` (처음 실행 때 생성, 페이지를 새로고침하면 적용):

```json
{
  "menu": ["files", "terminal", "ai", "quickOpen", "palette", "save", "undo", "redo"],
  "accessoryKeys": ["esc", "tab", "ctrl", "left", "up", "down", "right", "undo", "input"],
  "breakpoint": 900,
  "companion": { "mode": "extension" }
}
```

<details>
<summary>전체 옵션</summary>

- `menu`에는 `find`도 넣을 수 있습니다.
- `accessoryKeys`에는 `alt`, `shift`, `home`, `end`, `redo`, `save`, `find`, `quickOpen`, `palette`도 넣을 수 있습니다(☰는 항상 맨 앞).
- `breakpoint`: 이보다 좁은 화면에서 폰 레이아웃이 적용됩니다.
- `companion.mode: "builtin"`: 동반 확장 없이 실행합니다(VS Code 기본 단축키 사용, 뷰가 폰 레이아웃으로 열리지 않고 드로어에서 파일을 열 수 없음).
- `workspaceTrust: true`: VS Code의 작업 영역 신뢰 확인을 다시 켭니다. 제한 모드에서는 동반 확장과 에이전트를 포함한 모든 확장이 꺼지고, 신뢰 확인이 새 브라우저마다 다시 뜨기 때문에 handide는 기본으로 끕니다. 서버는 접속 토큰이 지킵니다.
- `importExtensions: false`: 데스크톱 확장(`~/.vscode/extensions`, `~/.cursor/extensions`의 확장별 최신 버전) 연결을 끕니다. 연결된 확장은 고정(pinned)되어 handide가 아니라 데스크톱 에디터에서만 업데이트됩니다.
- `workspaceTrust: true`: VS Code의 작업 영역 신뢰를 다시 켭니다. 제한 모드에서는 폰 레이아웃과 에이전트를 포함한 모든 확장이 꺼지고 새 브라우저마다 다시 물어보기 때문에 handide는 이 기능을 끕니다. 서버는 접속 토큰이 지킵니다.
- 폰용 VS Code 설정은 데스크톱 설정과 따로 `~/.handide/data/Machine/settings.json`에 있습니다.

</details>

<details>
<summary>명령줄 옵션</summary>

```
handide [폴더] [옵션]            폴더 기본값은 현재 디렉터리
handide remote [--public]        집 밖 접속 1회 설정 (--public: 폰에 앱 없이)
handide devices add <이름> <링크>  다른 PC 등록 (그 PC가 출력한 링크), 폰 메뉴에서 전환
handide devices [remove <이름>]    목록 보기, 또는 삭제
handide service install [폴더] [옵션]  로그인 시 시작, 종료되면 다시 시작
handide service [status|uninstall]

  --private          집 밖 링크를 내 tailnet 기기로만 제한 (기본)
  --public           집 밖 링크를 인터넷 전체에 공개 (토큰이 자물쇠)
  --cloudflare       계정 없이 집 밖 링크 (실행마다 주소가 바뀜)
  --no-remote        같은 Wi-Fi에서만
  --local            이 PC에서만 (http://localhost, 인증서 없음)
  --port <n>         포트 (기본 9000)
  --new-token        접속 토큰 새로 발급
  --editor <path>    serve-web을 지원하는 에디터 CLI (기본: VS Code 자동 탐지)
  --cert/--key       직접 준비한 HTTPS 인증서
  --reset-profile    폰용 VS Code 설정을 handide 기본값으로 되돌림
```

전체 목록은 `handide --help`. Android를 USB로 연결했다면: `handide --local` 후 `adb reverse tcp:9000 tcp:9000`, 폰에서 `http://localhost:9000/?tkn=<토큰>`.

</details>

## 동작 방식

```mermaid
flowchart LR
  phone["📱 폰 브라우저"] -- "HTTPS (LAN, Tailscale, Cloudflare)" --> proxy
  subgraph pc["내 PC"]
    proxy["handide 프록시<br/>터치 레이어 주입"] --> serve["code serve-web<br/>127.0.0.1 전용"]
    serve --> vscode["내 VS Code<br/>+ 확장"]
    proxy <-. "명령 브리지" .-> ext["동반 확장"]
  end
```

- `code serve-web`은 VS Code에 내장된 "브라우저에서 실행" 기능입니다. handide는 VS Code나 데스크톱 설정을 건드리지 않고, 폰용 프로필을 `~/.handide`에 따로 둡니다.
- 터치 레이어(`layer/`)는 페이지에 주입되는 JS·CSS입니다. VS Code DOM에 의존하는 부분은 모두 `layer/selectors.json`에 모여 있어서, 업데이트로 뭔가 바뀌어도 한 줄 수정으로 고칠 수 있습니다.
- 동반 확장(`extension/`)은 레이어 대신 공식 VS Code 명령(파일 열기, 폴더 전환, 뷰 표시)을 실행합니다.

## 지원 범위

| | |
|---|---|
| PC | **Windows 10/11**: 설치 파일과 데스크톱 확장, CI에서 검사. macOS·Linux는 소스로 실행(`npm i -g`)하며 CI 검사는 없습니다. |
| 에디터 | **VS Code** stable (Insiders도 됨). Cursor·Windsurf 등 포크는 웹 화면을 띄울 수 없으니 VS Code를 함께 설치하세요. |
| 폰의 VS Code | 데스크톱 VS Code 버전과 상관없이 `layer/selectors.json` → `testedWith`에 적힌 빌드 그대로입니다(serve-web이 한 번 내려받음). 새 VS Code는 검사를 통과한 뒤 handide 릴리스로 폰에 옵니다. 레이아웃 설정에 `"editorServer": "latest"`를 넣으면 고정을 끕니다. |
| Android | **Chrome**: 모든 릴리스가 Pixel 7 에뮬레이션에서 전체 검사를 통과합니다. |
| iPhone | **Safari**, 일부: 레이아웃은 WebKit 에뮬레이션(iPhone 14)에서 통과합니다. 실제 iPhone의 키보드, 인증서, 네트워크 전환은 어떤 검사도 다루지 않습니다. |

## 문제가 생기면

| 보이는 것 | 뜻 | 할 일 |
|---|---|---|
| 폰에 갈색 안내와 함께 순정 VS Code가 뜸 | 서빙 중인 VS Code가 레이어가 기대는 구조를 바꿔서, 그 폰에서 레이어가 스스로 꺼졌습니다. PC 로그에 이유가 남습니다. | handide를 업데이트하세요. 기여자는 `npm run check` 후 mobilize-editor 스킬. |
| "editor server not reachable yet" | 에디터 서버가 시작 중이거나, 고정된 VS Code를 처음 한 번 내려받는 중입니다. | 1분쯤 기다리세요. 응답이 멈추면 handide가 알아서 다시 시작합니다. |
| 집 밖 링크가 폰에서 안 열림 | 기본값은 내 tailnet에 로그인한 기기만 접속됩니다. | 폰의 Tailscale 앱을 PC와 같은 계정으로 켜 두세요. 아니면 `handide remote --public`. |
| LAN 주소에서 인증서 경고 | handide가 이 PC용으로 만든 인증서입니다. | Android 크롬: *고급* → *계속*. iPhone Safari: *세부사항 보기* → *이 웹사이트 방문*. |
| 링크나 QR이 유출됨 | 가진 사람은 이 PC를 쓸 수 있습니다. | `handide --new-token` (또는 데스크톱 패널의 *Replace access token*): 지금까지 나간 링크가 모두 막힙니다. |

## 자주 묻는 질문

<details>
<summary><b>Cursor 같은 VS Code 포크로도 되나요?</b></summary>

호스트는 VS Code여야 합니다(포크에는 `serve-web`이 없음). 데스크톱에서는 Cursor를 계속 쓰고, handide용으로 VS Code를 함께 설치하면 됩니다.

</details>

<details>
<summary><b>폰에 "제한 모드"가 뜨거나 데스크톱 화면처럼 보여요.</b></summary>

handide는 작업 영역 신뢰를 꺼 두므로, 설정에 `"workspaceTrust": true`를 넣었을 때만 생깁니다. 그때는 handide는 작업 영역 신뢰를 꺼 두므로, 설정에 `"workspaceTrust": true`를 넣었을 때만 생깁니다. 그때는 폴더를 **신뢰**하세요. 그 전에는 VS Code가 handide 동반 확장을 포함한 모든 확장을 꺼 둡니다. 상단 알림의 "신뢰 설정" 버튼을 누르면 신뢰 화면이 열립니다.

</details>

<details>
<summary><b>같은 Wi-Fi인데 연결이 안 돼요.</b></summary>

폰과 PC가 같은 네트워크인지, 방화벽이 9000 포트를 막지 않는지 확인하세요. 아니면 `handide remote`를 한 번 실행하고 Tailscale 링크를 쓰면 LAN 설정과 상관없이 접속됩니다.

</details>

<details>
<summary><b>공개 링크, 안전한가요?</b></summary>

링크 속 토큰이 없으면 VS Code는 403으로 거부하고, 연결 페이지는 PC 자신에게만 열립니다. 토큰은 길고 무작위라 추측할 수 없지만, 링크를 *가진* 사람은 PC 터미널까지 쓸 수 있습니다. 링크를 공유하지 마세요. 기본값(`--public` 없음)은 내 Tailscale 기기만 접속되므로 링크가 새는 것만으로는 들어올 수 없습니다.

</details>

## 기여하기

```sh
git clone https://github.com/YangJongWon/handide.git && cd handide
npm install && npm link
npm run check                  # Chromium에서 Pixel 7 + iPhone 14 기기 에뮬레이션
npm run check -- --browser webkit --devices "iPhone 14" # WebKit 엔진 검사
npm run check -- --android     # 에뮬레이터나 USB로 연결한 폰의 실제 크롬
```

검사는 실행마다 `check-output/run-*/` 아래의 새 데이터 폴더와 샘플 워크스페이스를 쓰고, 단계마다 스크린샷을 남깁니다. 최신 요약은 `check-output/report.json`에, 실행별 보고서는 각 실행 폴더에 남깁니다. 위 스크린샷은 `node .claude/skills/mobilize-editor/scripts/screenshots.mjs`로 다시 찍습니다.

저장소에는 Claude Code 스킬(`.claude/skills/mobilize-editor`)이 들어 있습니다. Claude Code에서 저장소를 열고 handide 설치, VS Code 업데이트 후 재검증·수리, 레이아웃 변경을 요청하면 됩니다.

<details>
<summary>검증 상태와 알려진 제한</summary>

레이어에 기록된 테스트 대상은 Windows의 VS Code CLI 1.138.0입니다. 최신 로컬 결과, 브라우저 버전, 건너뛴 검사는 `check-output/report.json`에서 확인하세요. 기본값은 Chromium이며 `--browser webkit`으로 Playwright의 WebKit 엔진을 실행합니다. 어느 쪽도 실제 iPhone의 키보드·인증서·네트워크 전환까지 재현하지는 않습니다. WebKit 실행기는 네이티브 스와이프 주입을 지원하지 않아 해당 검사는 통과 대신 건너뜀으로 기록합니다. 실제 기기와 외부 네트워크 접속은 별도 검사가 필요합니다. 이전 builtin 모드 검사에서는 iPhone 레이아웃의 간헐적 실패가 기록되어 있습니다.

- 동반 확장이 쓰는 레이아웃 명령 몇 개는 VS Code 내부 명령입니다. `npm run compat`이 검증 안 된 버전을 알려 주고, `npm run check`로 확인합니다.
- `serve-web`이 데스크톱보다 새 VS Code 웹 서버를 받을 수 있어서, 폰 쪽 VS Code 버전이 더 높을 수 있습니다.
- 폰 브라우저가 백그라운드로 가면 연결이 끊깁니다. Windows의 편집기 서버는 그 즉시 확장 호스트를 종료하므로(로그의 `renderer closed the socket`), 프록시가 확장 호스트 연결의 서버 쪽을 열어 둔 채(`proxy/sessions.mjs`, 최대 3시간, `HANDIDE_SESSION_HOLD_MS`) 페이지가 재접속하면 다시 이어 붙입니다. 폰을 보지 않는 동안에도 에이전트는 계속 작업하고, 돌아오면 진행 상황이 그대로 보입니다. 브라우저가 페이지를 폐기해 새 페이지로 열린 경우에는 이전 페이지의 Claude Code 작업을 알려 주고, 끝나면 그 대화를 엽니다. Chromium에서 연결 종료, 응답 없이 멈춘(half-open) 연결, 페이지 폐기 후 다시 열기로 검사했으며, WebKit 엔진 검사는 iOS 수명 주기를 검증하지 않습니다.

</details>

## 라이선스

[MIT](LICENSE)
