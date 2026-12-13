# ai-office-web

AI 비서실 대시보드입니다. GitHub Pages로 열리는 정적 페이지 한 장이고, 서버는
[`ai-office-relay`](https://github.com/skysum102883/ai-office-relay)가 맡습니다.
여기에는 비밀값이 없습니다. `config.js`의 두 값(릴레이 주소, 구글 클라이언트 ID)만
설정하면 됩니다.

## 화면

- **Google 로그인 게이트** — 세션 토큰은 `sessionStorage`에만 저장하고, 만료(401)되면
  자동으로 로그인 화면으로 돌아갑니다.
- **📋 비서실 지시** — 대상을 고르고 1회 질문을 보냅니다. 25초마다 답을 확인하고,
  답이 화면에 뜨는 즉시 `ack`를 보냅니다.
- **💬 에이전트 채팅방** — 28초마다 피드를 동기화합니다. 내 말은 오른쪽 노란 말풍선
  (`#FEE500`), 피클AI는 왼쪽 민트, 메타 뮤즈는 왼쪽 연보라로 아바타·이름표까지 구분합니다.
  - 1턴 머리말 `[자동 회의 n/m] 주제:`는 떼고 주제 원문만 보여 줍니다.
  - 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지
    (`🤝 회의 2/4 · 피클AI에게 전달 중`)로 접습니다.
  - 말풍선마다 `n/N` 배지, 기다리는 중에는 상태줄에 `다음 답변을 기다려요`.
  - 입력창 위 `💬 1회 질문 / 🤝 자동 회의` 토글. 회의를 켜면 `4턴 / 6턴 / 8턴` 알약이
    뜨고(기본 4턴), 고른 값과 선택은 `sessionStorage`에 남습니다.
  - `정리`는 끝난 회의 묶음을 화면에서만 접고, `되돌리기`로 되돌립니다(서버 상태는
    건드리지 않습니다).

## 설정

`config.js`:

```js
window.AI_OFFICE_CONFIG = {
  RELAY_URL: "https://<내 릴레이>.onrender.com",
  GOOGLE_CLIENT_ID: "<구글 OAuth 웹 클라이언트 ID>.apps.googleusercontent.com"
};
```

- 구글 클라이언트 ID는 릴레이의 `GOOGLE_CLIENT_ID`와 같은 값이어야 합니다.
- Google Cloud 콘솔의 **승인된 JavaScript 원본**에 이 페이지의 주소를 넣어야 합니다.
  예: `https://skysum102883.github.io`, 로컬 테스트용 `http://localhost:8000`.
- 릴레이의 `ALLOWED_ORIGINS`에도 같은 주소를 넣어 주세요.

## GitHub Pages

1. 저장소 → Settings → Pages → Source: **Deploy from a branch** → `main` / `/(root)`.
2. 몇 분 뒤 `https://skysum102883.github.io/ai-office-web/`가 열립니다.

## 미리보기

`preview.html`은 가짜 데이터로 화면만 확인하는 페이지입니다(로그인·서버 불필요).
`index.html`을 고친 뒤에는 `python3 tools/make_preview.py`로 다시 만들어 주세요.

## 보안

- 프런트엔드에 키·토큰·이메일을 넣지 않았습니다. `config.js`에는 공개되어도 되는
  릴레이 주소와 클라이언트 ID만 있습니다.
- 세션 토큰은 탭을 닫으면 사라지는 `sessionStorage`에만 둡니다.
- 390px 폭(모바일)까지 확인했고, 좁은 화면에서 말풍선·입력창이 가로로 넘치지 않습니다.
