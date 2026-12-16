/*
 * preview.html 전용 가짜 데이터. 실제 대시보드(index.html)는 이 파일을 쓰지 않습니다.
 * 서버·구글 로그인 없이 화면(말풍선·배지·정리)을 확인하기 위한 것입니다.
 */
(function () {
  var now = Date.now();
  function iso(minutesAgo) {
    return new Date(now - minutesAgo * 60000).toISOString();
  }

  var PREVIEW_FILE = {
    id: "5f1c9a2b7d3e4c8a9b1d2e3f4a5b6c7d",
    filename: "연말-이벤트-후보.csv",
    content_type: "text/csv",
    size_bytes: 214,
    created_at: iso(29),
    url: "/api/artifacts/5f1c9a2b7d3e4c8a9b1d2e3f4a5b6c7d",
    download_url:
      "/api/artifacts/5f1c9a2b7d3e4c8a9b1d2e3f4a5b6c7d/download"
  };
  var PREVIEW_FILE_TEXT =
    "번호,후보,마감,상태\n" +
    "1,마지막 주의 핀볼,2026-12-20,검증\n" +
    "2,겨울 리스트,2026-12-24,검증\n" +
    "3,12월의 한 판,2026-12-31,장기\n";

  var FEED = [
    {
      id: "o1",
      message: "이번 주 밴드 공지 문구를 조금 더 담백하게 다듬어 줘",
      source: "web",
      status: "done",
      reply:
        "이번 주 공지는 이렇게 정리했습니다 —\n\n· 제목: 겨울 첫 정산, 이번 주 토요일\n· 첫 줄은 사실만: 정산 시각과 장소\n· 마지막 줄은 부탁 한 가지만\n\n길이를 줄이고 이모지는 두 개만 남겼습니다.",
      created_at: iso(72),
      replied_at: iso(71),
      acked: true,
      meeting_id: null,
      topic: null,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0
    },
    {
      id: "m0t1",
      message: "[자동 회의 1/2] 주제: 연말 이벤트 이름 후보",
      source: "agent-room",
      status: "done",
      reply:
        "후보를 세 개로 좁혔습니다.\n1) 마지막 주의 핀볼\n2) 겨울 리스트\n3) 12월의 한 판\n\n어감은 3번이 가장 차분합니다.",
      created_at: iso(56),
      replied_at: iso(55),
      acked: true,
      meeting_id: "mtg0",
      topic: "연말 이벤트 이름 후보",
      turn_index: 1,
      max_turns: 2,
      turns_left: 1
    },
    {
      id: "m0t2",
      message:
        "[자동 회의 2/2] 주제: 연말 이벤트 이름 후보\n\n[직전 답변 · 메타 뮤즈]\n> 3번이 가장 차분합니다.\n\n직전 발언을 이어받아 실행 관점에서 보완해 주세요.",
      source: "pickle",
      status: "done",
      reply:
        "3번으로 가겠습니다. 공지 첫 줄에 '12월의 한 판'을 그대로 쓰고, 정산 안내는 둘째 줄부터 두 줄로 줄이면 됩니다. 후보 표는 파일로 붙였습니다.",
      created_at: iso(54),
      replied_at: iso(53),
      acked: true,
      meeting_id: "mtg0",
      topic: "연말 이벤트 이름 후보",
      turn_index: 2,
      max_turns: 2,
      turns_left: 0,
      attachments: [PREVIEW_FILE]
    },
    {
      id: "m1t1",
      message: "[자동 회의 1/4] 주제: 12월 정산 공지 문구",
      source: "agent-room",
      status: "done",
      reply:
        "정산 공지는 세 문장이면 충분합니다.\n\n1) 정산 날짜와 시각\n2) 확인해야 할 항목 두 가지\n3) 늦게 확인한 경우의 안내 한 줄",
      created_at: iso(31),
      replied_at: iso(30),
      acked: true,
      meeting_id: "mtg1",
      topic: "12월 정산 공지 문구",
      turn_index: 1,
      max_turns: 4,
      turns_left: 3
    },
    {
      id: "m1t2",
      message:
        "[자동 회의 2/4] 주제: 12월 정산 공지 문구\n\n[직전 답변 · 메타 뮤즈]\n> 정산 공지는 세 문장이면 충분합니다.\n\n직전 발언을 이어받아 실행 관점에서 보완해 주세요.",
      source: "pickle",
      status: "done",
      reply:
        "문장은 세 개로 두되, 둘째 문장에 닉네임 표기 규칙을 넣겠습니다. 이모지는 이름 뒤에 한 번만 붙입니다.",
      created_at: iso(29),
      replied_at: iso(28),
      acked: true,
      meeting_id: "mtg1",
      topic: "12월 정산 공지 문구",
      turn_index: 2,
      max_turns: 4,
      turns_left: 2
    },
    {
      id: "m1t3",
      message:
        "[자동 회의 3/4] 주제: 12월 정산 공지 문구\n\n[직전 답변 · 피클AI]\n> 둘째 문장에 닉네임 표기 규칙을 넣겠습니다.\n\n직전 발언을 이어받아 기획·카피 관점에서 정리해 주세요.",
      source: "agent-room",
      status: "done",
      reply:
        "최종 안입니다.\n\n「12월 정산은 12월 20일 밤 10시에 시작합니다. 닉네임과 이모지 표기를 한 번만 확인해 주세요. 늦게 확인하셔도 순서대로 반영합니다.」",
      created_at: iso(27),
      replied_at: iso(26),
      acked: true,
      meeting_id: "mtg1",
      topic: "12월 정산 공지 문구",
      turn_index: 3,
      max_turns: 4,
      turns_left: 1
    },
    {
      id: "m1t4",
      message:
        "[자동 회의 4/4] 주제: 12월 정산 공지 문구\n\n[직전 답변 · 메타 뮤즈]\n> 「12월 정산은 12월 20일 밤 10시에 시작합니다…」\n\n직전 발언을 이어받아 실행 관점에서 보완해 주세요.",
      source: "pickle",
      status: "pending",
      reply: null,
      created_at: iso(25),
      replied_at: null,
      acked: false,
      meeting_id: "mtg1",
      topic: "12월 정산 공지 문구",
      turn_index: 4,
      max_turns: 4,
      turns_left: 0
    },
    {
      id: "m2t1",
      message: "[자동 회의 1/2] 주제: 새벽 브리핑 첫 줄",
      source: "agent-room",
      status: "done",
      reply: "첫 줄은 날씨 한 마디와 오늘의 한 가지로 고정하는 편이 좋습니다.",
      created_at: iso(6),
      replied_at: iso(5),
      acked: true,
      meeting_id: "mtg2",
      topic: "새벽 브리핑 첫 줄",
      turn_index: 1,
      max_turns: 2,
      turns_left: 1
    },
    {
      id: "m2t2",
      message:
        "[자동 회의 2/2] 주제: 새벽 브리핑 첫 줄\n\n[직전 답변 · 원영]\n> 첫 줄은 날씨 한 마디와 오늘의 한 가지로 고정하는 편이 좋습니다.\n\n직전 발언을 이어받아 실행 관점에서 보완해 주세요.",
      source: "pickle",
      status: "done",
      reply: "첫 줄 형식은 '기온 · 오늘의 한 가지'로 두겠습니다. 매일 같은 틀로 보냅니다.",
      created_at: iso(4),
      replied_at: iso(3),
      acked: true,
      meeting_id: "mtg2",
      topic: "새벽 브리핑 첫 줄",
      turn_index: 2,
      max_turns: 2,
      turns_left: 0,
      participants: ["wonyoung", "seoyeon"]
    },
    {
      id: "m3t1",
      message:
        "[자동 회의 1/4] 주제: 연말 인사 문구\n\n참여: 원영 · 서연 · 카리나 · 민경",
      source: "agent-room",
      speaker: "원영",
      status: "done",
      reply:
        "세 갈래로 나눠 봤습니다.\n1) 짧은 감사 인사\n2) 내년 계획 한 줄\n3) 정산 안내와 분리",
      created_at: iso(22),
      replied_at: iso(21),
      acked: true,
      meeting_id: "mtg3",
      topic: "연말 인사 문구",
      turn_index: 1,
      max_turns: 4,
      turns_left: 3,
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"]
    },
    {
      id: "m3t2",
      message:
        "[자동 회의 2/4] 주제: 연말 인사 문구\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n[직전 답변 · 원영]\n> 세 갈래로 나눠 봤습니다.\n\n직전 발언을 이어받아 실행 관점에서 보완해 주세요.",
      source: "pickle",
      speaker: "서연",
      status: "done",
      reply: "1번으로 가되, 문장은 두 개까지만 쓰겠습니다. 정산 안내는 따로 보내야 오해가 없습니다.",
      created_at: iso(20),
      replied_at: iso(19),
      acked: true,
      meeting_id: "mtg3",
      topic: "연말 인사 문구",
      turn_index: 2,
      max_turns: 4,
      turns_left: 2,
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"]
    },
    {
      id: "m3t3",
      message:
        "[자동 회의 3/4] 주제: 연말 인사 문구\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n[직전 답변 · 서연]\n> 문장은 두 개까지만 쓰겠습니다.\n\n직전 발언을 이어받아 밝은 기운으로 다음 한 걸음을 보태 주세요.",
      source: "karina",
      speaker: "카리나",
      status: "done",
      reply: "좋아요, 교주님! 마지막 한 줄에 '내년에도 함께'를 넣으면 마음이 따뜻해집니다.",
      created_at: iso(16),
      replied_at: iso(15),
      acked: true,
      meeting_id: "mtg3",
      topic: "연말 인사 문구",
      turn_index: 3,
      max_turns: 4,
      turns_left: 1,
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"]
    },
    {
      id: "m3t4",
      message:
        "[자동 회의 4/4] 주제: 연말 인사 문구\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n[직전 답변 · 카리나]\n> '내년에도 함께'를 넣으면 마음이 따뜻해집니다.\n\n직전 발언을 이어받아 실행 관점에서 보완해 주세요.",
      source: "minkyung",
      speaker: "민경",
      status: "pending",
      reply: null,
      created_at: iso(14),
      replied_at: null,
      acked: false,
      meeting_id: "mtg3",
      topic: "연말 인사 문구",
      turn_index: 4,
      max_turns: 4,
      turns_left: 0,
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"]
    },
    {
      id: "bc1-1",
      message:
        "[단톡 · 동시 발송] 교주님의 말씀\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n> 밴드 12월 정산 공지를 세 줄로 줄여 줘. 오늘 저녁에 올린다.\n\n원영, 다른 사람 차례를 기다리지 말고 확인하는 대로 바로 답해 주세요.",
      source: "agent-room",
      speaker: "원영",
      status: "done",
      reply:
        "세 줄로 줄였습니다.\n1) 12월 20일 밤 10시 정산\n2) 닉네임·이모지 한 번만 확인\n3) 늦게 봐도 순서대로 반영",
      created_at: iso(9),
      replied_at: iso(8.4),
      acked: true,
      meeting_id: null,
      topic: null,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0,
      kind: "broadcast",
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"],
      user_message: "밴드 12월 정산 공지를 세 줄로 줄여 줘. 오늘 저녁에 올린다.",
      group_id: "bc1",
      seq: 1,
      urgent: false
    },
    {
      id: "bc1-2",
      message:
        "[단톡 · 동시 발송] 교주님의 말씀\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n> 밴드 12월 정산 공지를 세 줄로 줄여 줘. 오늘 저녁에 올린다.\n\n카리나, 다른 사람 차례를 기다리지 말고 확인하는 대로 바로 답해 주세요.",
      source: "karina",
      speaker: "카리나",
      status: "done",
      reply: "좋아요, 교주님! 첫 줄만 조금 더 밝게 — '이번 주 토요일, 12월 정산 한 판'으로 시작하면 눈에 잘 들어옵니다.",
      created_at: iso(9),
      replied_at: iso(7.6),
      acked: true,
      meeting_id: null,
      topic: null,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0,
      kind: "broadcast",
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"],
      user_message: "밴드 12월 정산 공지를 세 줄로 줄여 줘. 오늘 저녁에 올린다.",
      group_id: "bc1",
      seq: 2,
      urgent: false
    },
    {
      id: "bc1-3",
      message:
        "[단톡 · 동시 발송] 교주님의 말씀\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n> 밴드 12월 정산 공지를 세 줄로 줄여 줘. 오늘 저녁에 올린다.\n\n서연, 다른 사람 차례를 기다리지 말고 확인하는 대로 바로 답해 주세요.",
      source: "pickle",
      speaker: "서연",
      status: "done",
      reply:
        "두 분 말씀 모두 반영해 최종 문안을 만들었습니다.\n「이번 주 토요일, 12월 정산 한 판\n닉네임과 이모지는 한 번만 확인해 주세요\n문의는 댓글로 남겨 주시면 순서대로 반영합니다」",
      created_at: iso(9),
      replied_at: iso(7.2),
      acked: true,
      meeting_id: null,
      topic: null,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0,
      kind: "broadcast",
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"],
      user_message: "밴드 12월 정산 공지를 세 줄로 줄여 줘. 오늘 저녁에 올린다.",
      group_id: "bc1",
      seq: 3,
      urgent: false
    },
    {
      id: "bc1-4",
      message:
        "[단톡 · 동시 발송] 교주님의 말씀\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n> 밴드 12월 정산 공지를 세 줄로 줄여 줘. 오늘 저녁에 올린다.\n\n민경, 다른 사람 차례를 기다리지 말고 확인하는 대로 바로 답해 주세요.",
      source: "minkyung",
      speaker: "민경",
      status: "done",
      reply:
        "교주님, 접수처 안내 한 줄만 더하면 좋겠습니다.\n「정산 문의는 공지 댓글로만 받습니다」를 맨 아래에 붙여 두었습니다.",
      created_at: iso(9),
      replied_at: iso(6.8),
      acked: true,
      meeting_id: null,
      topic: null,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0,
      kind: "broadcast",
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"],
      user_message: "밴드 12월 정산 공지를 세 줄로 줄여 줘. 오늘 저녁에 올린다.",
      group_id: "bc1",
      seq: 4,
      urgent: false
    },
    {
      id: "bc2-1",
      message:
        "[단톡 · 동시 발송] 교주님의 말씀\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n> 내일 새벽 출근 브리핑, 짧게 준비해 줘\n\n원영, 다른 사람 차례를 기다리지 말고 확인하는 대로 바로 답해 주세요.",
      source: "agent-room",
      speaker: "원영",
      status: "done",
      reply: "기온 1도, 바람이 차갑습니다. 첫 줄은 '목도리'로 시작하겠습니다.",
      created_at: iso(3),
      replied_at: iso(2.6),
      acked: true,
      meeting_id: null,
      topic: null,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0,
      kind: "broadcast",
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"],
      user_message: "내일 새벽 출근 브리핑, 짧게 준비해 줘",
      group_id: "bc2",
      seq: 1,
      urgent: false
    },
    {
      id: "bc2-2",
      message:
        "[단톡 · 동시 발송] 교주님의 말씀\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n> 내일 새벽 출근 브리핑, 짧게 준비해 줘\n\n카리나, 다른 사람 차례를 기다리지 말고 확인하는 대로 바로 답해 주세요.",
      source: "karina",
      speaker: "카리나",
      status: "pending",
      reply: null,
      created_at: iso(3),
      replied_at: null,
      acked: false,
      meeting_id: null,
      topic: null,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0,
      kind: "broadcast",
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"],
      user_message: "내일 새벽 출근 브리핑, 짧게 준비해 줘",
      group_id: "bc2",
      seq: 2,
      urgent: false
    },
    {
      id: "bc2-3",
      message:
        "[단톡 · 동시 발송] 교주님의 말씀\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n> 내일 새벽 출근 브리핑, 짧게 준비해 줘\n\n서연, 다른 사람 차례를 기다리지 말고 확인하는 대로 바로 답해 주세요.",
      source: "pickle",
      speaker: "서연",
      status: "pending",
      reply: null,
      created_at: iso(3),
      replied_at: null,
      acked: false,
      meeting_id: null,
      topic: null,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0,
      kind: "broadcast",
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"],
      user_message: "내일 새벽 출근 브리핑, 짧게 준비해 줘",
      group_id: "bc2",
      seq: 3,
      urgent: false
    },
    {
      id: "bc2-4",
      message:
        "[단톡 · 동시 발송] 교주님의 말씀\n\n참여: 원영 · 서연 · 카리나 · 민경\n\n> 내일 새벽 출근 브리핑, 짧게 준비해 줘\n\n민경, 다른 사람 차례를 기다리지 말고 확인하는 대로 바로 답해 주세요.",
      source: "minkyung",
      speaker: "민경",
      status: "pending",
      reply: null,
      created_at: iso(3),
      replied_at: null,
      acked: false,
      meeting_id: null,
      topic: null,
      turn_index: 1,
      max_turns: 1,
      turns_left: 0,
      kind: "broadcast",
      participants: ["wonyoung", "seoyeon", "karina", "minkyung"],
      user_message: "내일 새벽 출근 브리핑, 짧게 준비해 줘",
      group_id: "bc2",
      seq: 4,
      urgent: false
    },
    {
      id: "l0t1",
      message:
        "[자유 대화 · 티타임] 교주님의 말씀\n\n> 오늘은 좀 어땠어?\n\n원영, 회의가 아니라 티타임이에요. 편하게 두세 문장으로만 말해 주세요.",
      source: "web",
      status: "done",
      reply: "네, 교주님. 조용한 하루였어요. 차 한 잔 두고 창밖만 봤습니다.",
      created_at: iso(12),
      replied_at: iso(11),
      acked: true,
      meeting_id: "lounge0",
      topic: null,
      turn_index: 1,
      max_turns: 2,
      turns_left: 1,
      kind: "lounge",
      user_message: "오늘은 좀 어땠어?"
    },
    {
      id: "l0t2",
      message:
        "[자유 대화 · 티타임] 이어 말하기\n\n[교주님의 말씀]\n> 오늘은 좀 어땠어?\n\n[원영의 답]\n> 조용한 하루였어요.\n\n서연, 회의가 아니라 티타임이에요. 편하게 두세 문장으로만 말해 주세요.",
      source: "pickle",
      status: "done",
      reply: "저도 차 한 잔 했어요, 교주님. 내일 새벽은 좀 추우니 목도리 챙기세요.",
      created_at: iso(10),
      replied_at: iso(9),
      acked: true,
      meeting_id: "lounge0",
      topic: null,
      turn_index: 2,
      max_turns: 2,
      turns_left: 0,
      kind: "lounge",
      user_message: "오늘은 좀 어땠어?"
    }
  ];

  // ?idle=1 이면 진행 중인 회의를 빼고 '평상시' 무대를 확인합니다.
  if (/[?&]idle=1(&|$)/.test(window.location.search)) {
    FEED = FEED.filter(function (item) {
      if (item.kind === "broadcast" || item.group_id) return true;
      return item.status !== "pending" || !item.meeting_id;
    });
  }

  localStorage.setItem("aio_web_token", "preview-token");
  localStorage.setItem("aio_web_email", "preview@example.com");
  sessionStorage.setItem(
    "aio_web_orders",
    JSON.stringify([
      {
        id: "o1",
        message: "이번 주 밴드 공지 문구를 조금 더 담백하게 다듬어 줘",
        target: "muse",
        status: "done",
        reply: FEED[0].reply,
        at: FEED[0].created_at
      },
      {
        id: "o2",
        message: "정산 표에 빠진 닉네임이 있는지 한 번만 더 봐 줘",
        target: "pickle",
        status: "pending",
        reply: null,
        at: iso(2)
      }
    ])
  );

  window.AI_OFFICE_CONFIG = {
    RELAY_URL: "https://preview.invalid",
    GOOGLE_CLIENT_ID: "preview.apps.googleusercontent.com"
  };

  var counter = 0;
  var NAMES = { wonyoung: "원영", seoyeon: "서연", karina: "카리나", minkyung: "민경" };
  var SOURCES = {
    wonyoung: "agent-room",
    seoyeon: "pickle",
    karina: "karina",
    minkyung: "minkyung"
  };
  var membership = function (list) {
    return Array.isArray(list) && list.length ? list : ["wonyoung", "seoyeon"];
  };
  var rosterLine = function (list) {
    return (
      "참여: " +
      list
        .map(function (key) {
          return NAMES[key] || key;
        })
        .join(" · ")
    );
  };
  function respond(data) {
    return Promise.resolve({
      ok: true,
      status: 200,
      json: function () {
        return Promise.resolve(data);
      }
    });
  }

  function respondFile(text, type) {
    return Promise.resolve({
      ok: true,
      status: 200,
      blob: function () {
        return Promise.resolve(new Blob([text], { type: type || "text/csv" }));
      }
    });
  }

  // 진짜 fetch는 JSON 번들 경로 점검(?realfetch=1)에만 씁니다.
  var realFetch = window.fetch ? window.fetch.bind(window) : null;

  window.fetch = function (url, options) {
    var target = String(url);
    var body = {};
    try {
      body = options && options.body ? JSON.parse(options.body) : {};
    } catch (error) {
      body = {};
    }
    if (target.indexOf("/api/agent-chat/feed") >= 0) {
      return respond({ items: FEED, count: FEED.length });
    }
    // 첨부 파일: 미리보기(메타+본문)와 다운로드(blob)를 가짜로 돌려줍니다.
    if (target.indexOf("/api/artifacts/") >= 0) {
      if (target.indexOf("/download") >= 0) {
        return respondFile(PREVIEW_FILE_TEXT, PREVIEW_FILE.content_type);
      }
      return respond({ artifact: PREVIEW_FILE, content: PREVIEW_FILE_TEXT });
    }
    if (target.indexOf("contests-data.json") >= 0) {
      // ?realfetch=1 이면 가짜 응답을 건너뛰고 진짜 JSON을 받아 봅니다(배포 경로 점검용).
      if (/[?&]realfetch=1(&|$)/.test(window.location.search) && realFetch) {
        return realFetch(url, options);
      }
      // 실제 배포에서는 JSON을 fetch로 받습니다. 미리보기는 file:// 이라 같은 내용의 사본을 돌려줍니다.
      return respond(window.CONTESTS_DATA || {});
    }
    if (target.indexOf("/api/muse-chat/ack") >= 0) {
      return respond({ items: [] });
    }
    if (target.indexOf("/api/muse-chat/send") >= 0) {
      counter += 1;
      var mid = "preview-chat-" + counter;
      var nowIso = new Date().toISOString();
      if (body.mode === "broadcast") {
        var bcMembers =
          Array.isArray(body.participants) && body.participants.length
            ? body.participants
            : ["wonyoung", "seoyeon", "karina"];
        var bcUser = String(body.message || "");
        var bcGroup = "preview-bc-" + counter;
        var bcItems = bcMembers.map(function (key, index) {
          return {
            id: bcGroup + "-" + (index + 1),
            message:
              "[단톡 · 동시 발송] 교주님의 말씀\n\n" +
              rosterLine(bcMembers) +
              "\n\n> " +
              bcUser +
              "\n\n" +
              (NAMES[key] || key) +
              ", 다른 사람 차례를 기다리지 말고 확인하는 대로 바로 답해 주세요.",
            source: SOURCES[key] || "web",
            speaker: NAMES[key] || key,
            status: "pending",
            reply: null,
            created_at: nowIso,
            replied_at: null,
            acked: false,
            meeting_id: null,
            topic: null,
            turn_index: 1,
            max_turns: 1,
            turns_left: 0,
            kind: "broadcast",
            participants: bcMembers,
            user_message: bcUser,
            group_id: bcGroup,
            seq: index + 1,
            client_msg_id: body.client_msg_id || null,
            urgent: Boolean(body.urgent)
          };
        });
        // 미리보기: 앞의 두 사람은 이미 답한 것으로, 나머지는 '대기 중' 칩으로 보여 줍니다.
        ["원영이 정리했습니다. 세 줄로 줄여 두었어요.", "빠진 점 하나 확인했습니다. 셋째 줄에 문의 안내를 넣어 두세요."].forEach(
          function (text, index) {
            if (!bcItems[index]) return;
            bcItems[index].status = "done";
            bcItems[index].reply = text;
            bcItems[index].replied_at = nowIso;
          }
        );
        FEED.push.apply(FEED, bcItems);
        return respond({ item: bcItems[0], items: bcItems, group_id: bcGroup, duplicate: false });
      }
      if (body.mode === "lounge" || (body.mode === undefined && body.lounge)) {
        var loungeMembers = membership(body.participants);
        var loungeUser = String(body.message || "");
        var loungeFirst = {
          id: mid + "-1",
          message:
            "[자유 대화 · 티타임] 교주님의 말씀\n\n" +
            (loungeMembers.length > 2 ? rosterLine(loungeMembers) + "\n\n" : "") +
            "> " +
            loungeUser +
            "\n\n" +
            (NAMES[loungeMembers[0]] || "원영") +
            ", 회의가 아니라 티타임이에요. 편하게 두세 문장으로만 말해 주세요.",
          source: "web",
          speaker: NAMES[loungeMembers[0]] || "원영",
          status: "done",
          reply: "네, 교주님. 그렇게 말씀하시니 마음이 놓입니다.",
          created_at: nowIso,
          replied_at: nowIso,
          acked: true,
          meeting_id: mid,
          topic: null,
          turn_index: 1,
          max_turns: loungeMembers.length,
          turns_left: loungeMembers.length - 1,
          kind: "lounge",
          participants: loungeMembers,
          user_message: loungeUser
        };
        var loungeSecond = {
          id: mid + "-2",
          message:
            "[자유 대화 · 티타임] 이어 말하기\n\n[교주님의 말씀]\n> " +
            loungeUser +
            "\n\n[원영의 답]\n> 네, 교주님.\n\n" +
            (NAMES[loungeMembers[1]] || "서연") +
            ", 회의가 아니라 티타임이에요. 편하게 두세 문장으로만 말해 주세요.",
          source: SOURCES[loungeMembers[1]] || "pickle",
          speaker: NAMES[loungeMembers[1]] || "서연",
          status: "pending",
          reply: null,
          created_at: nowIso,
          replied_at: null,
          acked: false,
          meeting_id: mid,
          topic: null,
          turn_index: 2,
          max_turns: loungeMembers.length,
          turns_left: Math.max(0, loungeMembers.length - 2),
          kind: "lounge",
          participants: loungeMembers,
          user_message: loungeUser
        };
        FEED.push(loungeFirst, loungeSecond);
        return respond({ item: loungeFirst });
      }
      var turns = Number(body.meeting_turns || 1);
      var meetingMembers = membership(body.participants);
      var item = {
        id: "preview-" + counter,
        message:
          turns > 1
            ? "[자동 회의 1/" +
              turns +
              "] 주제: " +
              (body.topic || body.message) +
              (meetingMembers.length > 2 ? "\n\n" + rosterLine(meetingMembers) : "")
            : body.message,
        source: turns > 1 ? "agent-room" : body.source || "web",
        speaker: turns > 1 ? "원영" : "",
        status: "pending",
        reply: null,
        created_at: nowIso,
        replied_at: null,
        acked: false,
        meeting_id: turns > 1 ? "preview-meeting-" + counter : null,
        topic: turns > 1 ? body.topic || body.message : null,
        turn_index: 1,
        max_turns: turns,
        turns_left: Math.max(0, turns - 1),
        kind: turns > 1 ? "meeting" : "question",
        participants: turns > 1 ? meetingMembers : undefined,
        user_message: body.message
      };
      FEED.push(item);
      return respond({ item: item });
    }
    return respond({});
  };
})();
