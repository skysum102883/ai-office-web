"""공모전 탭의 정적 번들(`assets/contests-data.json`)을 만드는 스크립트.

입력
  * work/ssalmeok/data.json            — 기제출 공모전 22행(그중 1쌍은 같은 공모전 2건 제출)
  * work/contest-board/contest_data.json — 12-13 접수 4건(extra_contests)
  * work/contests/prep_*.md             — 18:00 선행 준비의 미응모·대기 후보(캠코 등)

출력
  * work/ai-office-web/assets/contests-data.json  (대시보드가 fetch)
  * work/ai-office-web/assets/contests-data.js    (같은 내용의 미리보기용 사본, file:// 대비)

원칙
  * 확인되지 않은 값은 만들지 않는다. 모르는 마감일·링크·수상 인원은 비우고 화면이 '미확인'으로 표시한다.
  * 상금 실수령은 현금 상금에만 기타소득 22%(5만 원 이하 비과세)로 계산한 **추정치**다.
  * 마감 D-day는 저장하지 않고 화면에서 오늘 날짜로 계산한다(번들이 낡아도 표시가 틀리지 않게).

  python3 work/ai-office-web/tools/build_contests.py
"""

from __future__ import annotations

import hashlib
import json
import re
from datetime import date, datetime, timedelta, timezone
from pathlib import Path

WEB = Path(__file__).resolve().parents[1]
WORK = WEB.parent
ROOT = WORK.parent

SSAL = WORK / "ssalmeok" / "data.json"
BOARD = WORK / "contest-board" / "contest_data.json"
PREP_DIR = WORK / "contests"
# 2026-12-16 기준 접수 중인 공모전을 원문(위비티 상세→주최 공식 페이지)에서 확인해 모은 목록.
# 스태프들이 다른 사이트에서 모아 온 후보도 검증 뒤 이 파일에 합친다.
OPEN = WORK / "contests" / "open-2026-12-16.json"
OUT_JSON = WEB / "assets" / "contests-data.json"
OUT_JS = WEB / "assets" / "contests-data.js"

KST = timezone(timedelta(hours=9))

# ────────────────────────────────────────────────────────────── 보강 정보
# key = 공모전 이름 조각. 값은 memory/topics/contests-and-side-income/docs/submitted-contests.md
#       와 work/contests/prep_*.md 에 적힌 사실만 옮겼다.
#   category : 네이밍 / 슬로건 / 기획 / 아이디어 / 의견
#   deadline : 접수 마감(문서에 적힌 날짜)
#   method   : 접수 경로
#   mode     : 'self' = 4인이 단독으로 끝낼 수 있음 · 'master' = 대표님 손이 필요
#   winners  : 공개된 수상·추첨 인원(근거가 있는 것만)
#   url      : 공식 접수·공고 주소(문서에 남은 것만)
META = {
    "레인보우전망대": {
        "category": "네이밍",
        "deadline": "2026-12-31",
        "method": "네이버폼(비로그인) https://form.naver.com/response/GvI8lpEMbDA",
        "mode": "self",
        "mode_reason": "비로그인 네이버폼에서 바로 제출",
        "winners": 10,
        "url": "https://form.naver.com/response/GvI8lpEMbDA",
    },
    "힐링포스팅": {
        "category": "문학",
        "deadline": "2026-12-26",
        "method": "네이버폼(비로그인) https://form.naver.com/response/5l6URTTl9Jc",
        "mode": "self",
        "mode_reason": "비로그인 네이버폼에서 바로 제출",
        "winners": None,
        "url": "https://form.naver.com/response/5l6URTTl9Jc",
    },
    "생명과 돌봄": {
        "category": "문학",
        "deadline": "2026-12-22",
        "method": "이메일 접수 (신청서 HWP + 작품 → 303n94@kkot.ac.kr)",
        "mode": "master",
        "mode_reason": "메일 발송 승인 카드가 필요 · 초안·서명 완료",
        "url": "https://www.kkot.ac.kr/base/board/read?boardManagementNo=1261&boardNo=26640&searchCategory=&page=1&searchType=&searchWord=&menuLevel=3&menuNo=60",
    },
    "한전KPS": {
        "category": "아이디어",
        "deadline": "2026-12-09",
        "method": "열린KPS 1번가 게시판(비밀글) + 자필 서명 제출서류",
        "mode": "master",
        "mode_reason": "게시판 로그인과 자필 서명 PDF 첨부가 필요",
        "winners": 3,
        "url": "https://www.kps.co.kr/web/Board/49380/detailView.do?pageIndex=1&menu=2448",
    },
    "경찰청": {
        "category": "슬로건",
        "deadline": "2026-12-09",
        "method": "구글폼 (슬로건 이미지 첨부)",
        "mode": "self",
        "mode_reason": "구글 계정만 있으면 폼에서 바로 제출",
        "winners": 50,
    },
    "서울특별시 행정서식": {
        "category": "기획",
        "deadline": "2026-11-20",
        "method": "이메일 제출 (regidea@seoul.go.kr)",
        "mode": "master",
        "mode_reason": "메일 발송 승인 카드가 필요",
        "winners": None,
    },
    "한국해외인프라도시개발지원공사": {
        "category": "슬로건",
        "deadline": "2026-11-15",
        "method": "네이버폼",
        "mode": "master",
        "mode_reason": "네이버 로그인 확인이 필요",
        "winners": 100,
    },
    "KSPO": {
        "category": "슬로건",
        "deadline": "2026-11-15",
        "method": "네이버폼",
        "mode": "master",
        "mode_reason": "네이버 로그인 확인이 필요",
        "winners": 50,
    },
    "국민건강보험공단": {
        "category": "기획",
        "deadline": "2026-12-04",
        "method": "홈페이지 작품 제출 (PPTX·PDF 10매)",
        "mode": "master",
        "mode_reason": "파일 작성·업로드와 응모 확인을 대표님 계정으로 진행",
        "winners": None,
    },
    "신월곡1구역": {
        "category": "네이밍",
        "deadline": "2026-11-30",
        "method": "홈페이지 폼 (1인 1건)",
        "mode": "master",
        "mode_reason": "응모자 정보 입력이 필요",
        "winners": 500,
    },
    "국립청주해양과학관": {
        "category": "슬로건",
        "deadline": "2026-11-15",
        "method": "네이버폼",
        "mode": "master",
        "mode_reason": "네이버 로그인 확인이 필요",
        "winners": 1,
    },
    "산림복지": {
        "category": "기획",
        "deadline": "2026-11-30",
        "method": "국민제안 폼",
        "mode": "self",
        "mode_reason": "공개 폼에서 바로 제출",
        "winners": None,
    },
    "도서관의 날": {
        "category": "슬로건",
        "deadline": "2026-11-16",
        "method": "구글폼 (rlarjsdn3947@gmail.com)",
        "mode": "self",
        "mode_reason": "구글 계정만 있으면 폼에서 바로 제출",
        "winners": None,
    },
    "우체국물류지원단": {
        "category": "네이밍",
        "deadline": "2026-11-16",
        "method": "홈페이지 폼 (1인 1건)",
        "mode": "master",
        "mode_reason": "응모자 정보 입력이 필요",
        "winners": None,
    },
    "창업진흥원": {
        "category": "슬로건",
        "deadline": "2026-11-22",
        "method": "폼 제출",
        "mode": "self",
        "mode_reason": "공개 폼에서 바로 제출",
        "winners": 250,
    },
    "교육부": {
        "category": "네이밍",
        "deadline": "2026-11-18",
        "method": "폼 제출 (1인 2건)",
        "mode": "self",
        "mode_reason": "공개 폼에서 바로 제출",
        "winners": None,
    },
    "국가무형유산": {
        "category": "기획",
        "deadline": "2026-11-18",
        "method": "폼 제출",
        "mode": "self",
        "mode_reason": "공개 폼에서 바로 제출",
        "winners": None,
    },
    "핵 없는 세상": {
        "category": "네이밍",
        "deadline": "2026-11-17",
        "method": "구글폼",
        "mode": "self",
        "mode_reason": "구글 계정만 있으면 폼에서 바로 제출",
        "winners": None,
    },
    "호남권 반도체": {
        "category": "네이밍",
        "deadline": "2026-12-11",
        "method": "이메일 제출 (kbh@jntp.or.kr)",
        "mode": "master",
        "mode_reason": "메일 발송 승인 카드가 필요",
        "winners": 1,
    },
    "가평군": {
        "category": "네이밍",
        "deadline": "2026-12-14",
        "method": "이메일 제출 (kkr93@korea.kr)",
        "mode": "master",
        "mode_reason": "메일 발송 승인 카드가 필요",
        "winners": 10,
    },
    "완주공예": {
        "category": "네이밍",
        "deadline": "2026-12-20",
        "method": "네이버폼",
        "mode": "master",
        "mode_reason": "네이버 로그인 확인이 필요",
        "winners": 1,
        "url": "https://form.naver.com/response/5Zh8ATO8Ca9",
    },
    "남원 IC": {
        "category": "의견",
        "deadline": "2026-12-21",
        "method": "구글폼 (forms.gle)",
        "mode": "self",
        "mode_reason": "구글 계정만 있으면 폼에서 바로 제출",
        "winners": 155,
        "url": "https://forms.gle/YytLufREVg8Ksws5A",
    },
    "기프트하다": {
        "category": "슬로건",
        "deadline": "2026-12-31",
        "method": "이메일 제출 (theh0302@naver.com)",
        "mode": "master",
        "mode_reason": "메일 발송 승인 카드가 필요",
        "winners": 1,
        "url": "https://gifthada.kr",
    },
    "분재정원": {
        "category": "네이밍",
        "deadline": "2026-12-23",
        "method": "제안서(.hwpx) 작성 후 이메일 (jinsb0319@korea.kr)",
        "mode": "master",
        "mode_reason": "서식 작성과 메일 발송 승인이 필요",
        "winners": 4,
    },
    "국가시범도시 AI": {
        "category": "기획",
        "deadline": "2026-12-14",
        "method": "홈페이지 6개 항목 입력 + 제안서 PDF 첨부",
        "mode": "self",
        "mode_reason": "홈페이지 폼에서 바로 제출",
        "winners": 6,
        "url": "https://smartcity-ai.kr/apply",
    },
    "단종문화제": {
        "category": "슬로건",
        "deadline": "2026-12-18",
        "method": "네이버폼",
        "mode": "master",
        "mode_reason": "네이버 로그인 확인이 필요",
        "winners": 5,
        "url": "https://form.naver.com/response/49xMUzk9HxQ",
    },
    "제주중앙여자중학교": {
        "category": "네이밍",
        "deadline": "2026-12-18",
        "method": "구글폼",
        "mode": "self",
        "mode_reason": "구글 계정만 있으면 폼에서 바로 제출",
        "winners": 6,
        "url": "https://forms.gle/tj4YiPdRFieNavQZ6",
    },
    "국민추천제": {
        "category": "슬로건",
        "deadline": "2026-12-31",
        "method": "네이버폼",
        "mode": "master",
        "mode_reason": "네이버 로그인 확인이 필요",
        "winners": 170,
        "url": "https://form.naver.com/response/8KdmBcTRjYg",
    },
    "캠코": {
        "category": "네이밍",
        "deadline": "2026-12-29",
        "method": "네이버폼 (네이버 로그인 영수증 보안확인)",
        "mode": "master",
        "mode_reason": "네이버 로그인 영수증 보안확인을 대표님이 해 주셔야 접수됩니다",
        "winners": 104,
        "url": "https://form.naver.com/response/EvI2yz9ZKV7",
    },
}

# 접수 경로만으로 4인 단독 / 대표님 필요를 가릴 때 쓰는 규칙 (META.mode가 없을 때만)
MASTER_HINTS = ("네이버", "이메일", "메일", "본인인증", "공동인증", "서명", "hwpx", "로그인 영수증")
SELF_HINTS = ("구글폼", "forms.gle", "홈페이지", "게시판", "공개 폼")


def meta_for(title: str) -> dict:
    for key, value in META.items():
        if key in title:
            return value
    return {}


# ────────────────────────────────────────────────────────────── 상금 해석
WON_UNIT = re.compile(r"(\d[\d,]*(?:\.\d+)?)\s*억")
MAN_UNIT = re.compile(r"(\d[\d,]*(?:\.\d+)?)\s*만")
CHEON_UNIT = re.compile(r"(\d[\d,]*(?:\.\d+)?)\s*천")
WON_ONLY = re.compile(r"(\d[\d,]{3,})\s*원")
PERSON = re.compile(r"(\d[\d,]*)\s*명")
GIFT_HINTS = (
    "상품권",
    "쿠폰",
    "기프티콘",
    "기프트콘",
    "금액권",
    "원권",
    "커피",
    "아메리카노",
    "배민",
    "스타벅스",
    "다이소",
    "메가커피",
    "공차",
)


def _num(raw: str) -> float:
    return float(raw.replace(",", ""))


def _clean(text: str) -> str:
    """문서에서 옮긴 문구의 마크다운 강조(**·백틱)를 걷어 낸다."""
    return re.sub(r"\*\*|`", "", text or "").strip()


def _amounts(segment: str) -> list[int]:
    values: list[float] = []
    for pattern, scale in (
        (WON_UNIT, 100_000_000),
        (MAN_UNIT, 10_000),
        (CHEON_UNIT, 1_000),
        (WON_ONLY, 1),
    ):
        for match in pattern.finditer(segment):
            # "총 200만 원"처럼 앞에 총이 붙은 금액은 상금 총액이라 1인 금액에서 뺀다.
            if "총" in segment[max(0, match.start() - 8) : match.start()]:
                continue
            values.append(_num(match.group(1)) * scale)
    return [int(value) for value in values if value > 0]


def prize_max_krw(text: str) -> tuple[int, str]:
    """상금 문구에서 '한 사람이 받는 가장 큰 금액'과 그 종류(cash/gift/mixed)를 뽑는다.

    문구를 , · / + 로 나눠 조각마다 금액과 상품 단어를 함께 보므로
    '대상 100만 / 참가상 100명 공차 5천원권' 같은 혼합 문구도 구분됩니다.
    """
    text = _clean(text)
    segments = [part for part in re.split(r"[/·,+]|\s{2,}", text) if part.strip()]
    if not segments:
        segments = [text]
    best = 0
    best_kind = "unknown"
    has_gift = False
    for segment in segments:
        amounts = _amounts(segment)
        gift = any(hint in segment for hint in GIFT_HINTS)
        if gift and amounts:
            has_gift = True
        if not amounts:
            continue
        top = max(amounts)
        if top > best:
            best = top
            best_kind = "gift" if gift else "cash"
    if best == 0:
        return 0, "unknown"
    # '… 20만 원 상당 1004섬신안 상품권'처럼 상품권 상당액으로 적힌 공모전은 전부 상품권으로 본다.
    if re.search(r"상당[^,]{0,12}상품권", text):
        return best, "gift"
    if best_kind == "cash" and has_gift:
        return best, "mixed"
    return best, best_kind


def evidence_text(prize_text: str, winners: "int | None" = None) -> str:
    """'당첨 가능성' 옆에 붙일 근거 한 줄.

    추첨·참가상처럼 응모자 전체가 대상인 조항이 있으면 그 조항을 그대로 쓰고,
    없으면 공개된 수상 인원만 적는다. 둘 다 없으면 빈 문자열(화면은 '미확인').
    """
    text = _clean(prize_text)
    for piece in re.split(r"[/+,·]", text):
        if any(word in piece for word in ("참가상", "추첨", "참여자", "응모자")):
            cleaned = piece.strip(" ()")
            if "명" in cleaned:
                return cleaned[:60]
    if winners:
        return f"수상·추첨 {winners}명"
    return ""


def winners_from_prize(text: str) -> "tuple[int | None, str]":
    """공개된 수상·추첨 인원 (없으면 None)."""
    text = _clean(text)
    # '총 5명' 처럼 총 인원이 적혀 있으면 그것을 쓴다.
    totals = [
        int(_num(match.group(1)))
        for match in PERSON.finditer(text)
        if "총" in text[max(0, match.start() - 12) : match.start()]
    ]
    if totals:
        return max(totals), ""
    counts = [int(_num(match.group(1))) for match in PERSON.finditer(text)]
    counts = [value for value in counts if 0 < value <= 5000]
    if not counts:
        return None, ""
    return sum(counts), ""


def format_krw(value: int) -> str:
    if value <= 0:
        return ""
    if value >= 10_000:
        man = value / 10_000
        text = f"{man:,.1f}".rstrip("0").rstrip(".")
        return text + "만 원"
    return f"{value:,}원"


def receipt_line(prize_text: str, prize_max: int, kind: str) -> str:
    """화면에 그대로 쓰는 '상금(실수령)' 한 줄."""
    if not prize_text:
        return "상금 규모 미공개"
    if prize_max <= 0:
        return prize_text
    top = format_krw(prize_max)
    # 현금 상금: 기타소득 22% 원천징수, 5만 원 이하는 과세최저한으로 비과세.
    net = prize_max if prize_max <= 50_000 else int(round(prize_max * 0.78 / 1000.0)) * 1000
    if kind == "gift":
        return f"1인 최대 {top} · 상품권(비과세)"
    if kind == "mixed":
        return f"현금 최대 {top} · 실수령 약 {format_krw(net)} (+상품)"
    return f"1인 최대 {top} · 실수령 약 {format_krw(net)}"


def odds_of(winners: "int | None", prize_text: str) -> "tuple[str, str]":
    """(등급, 근거). 근거가 없으면 ('unknown', '')."""
    if winners is None:
        return "unknown", ""
    if winners >= 100:
        level = "high"
    elif winners >= 10:
        level = "mid"
    else:
        level = "low"
    return level, evidence_text(prize_text, winners)


# ────────────────────────────────────────────────────────────── 상태 판정
def status_of(raw_status: str, submitted_at: str | None) -> tuple[str, str]:
    text = raw_status or ""
    if "미선정" in text or "미당첨" in text:
        return "lost", "미선정"
    if "지연" in text:
        return "delayed", "발표 지연"
    if "확인" in text:
        return "delayed", "발표 확인 필요"
    if submitted_at:
        return "submitted", "발표 대기"
    return "submitted", "접수 완료"


def mode_of(method: str, meta: dict) -> tuple[str, str]:
    if meta.get("mode") in ("self", "master"):
        return meta["mode"], meta.get("mode_reason", "")
    text = method or ""
    if any(hint in text for hint in MASTER_HINTS):
        return "master", "로그인·메일 발송 등 대표님 확인이 필요한 접수"
    if any(hint in text for hint in SELF_HINTS):
        return "self", "공개 폼에서 바로 제출"
    return "master", "접수 경로 확인 필요"


def norm(text: str) -> str:
    return re.sub(r"[^0-9a-z가-힣]", "", (text or "").lower())


STOPWORDS = {"공모", "공모전", "모집", "이벤트", "신규", "보관", "마감"}


def tokens(text: str) -> set[str]:
    """제목 비교용 낱말 집합. 한두 글자 낱말과 흔한 머리말은 뺀다."""
    cleaned = re.sub(r"[「」『』\"'“”‘’()\[\]{}<>·ㆍ,.]", " ", text or "")
    raw = re.findall(r"[0-9A-Za-z가-힣]{2,}", cleaned)
    return {token.lower() for token in raw if token not in STOPWORDS}


def similar(a: str, b: str) -> bool:
    """두 제목이 같은 공모전을 가리키는지 (낱말 겹침 비율)."""
    left, right = tokens(a), tokens(b)
    if not left or not right:
        return False
    shared = left & right
    return len(shared) / min(len(left), len(right)) >= 0.6 and len(shared) >= 2


def same_contest(a: str, b: str) -> bool:
    """원문 확인분 병합용 보수적 중복 판정.

    `similar()`는 낱말 2개만 겹쳐도 같은 건으로 보기 때문에 '키위 웹소설'과 '키위 웹툰',
    '상상인 신춘문예'와 '시산맥 신춘문예'처럼 다른 공모전을 지워 버린다.
    손으로 검증한 목록을 합칠 때는 더 엄격하게(겹침 80% 이상 + 낱말 3개 이상,
    또는 한 제목이 다른 제목을 통째로 포함) 본다.
    """
    left, right = tokens(a), tokens(b)
    if not left or not right:
        return False
    short, long = (left, right) if len(left) <= len(right) else (right, left)
    if short and short <= long:
        return len(short) >= 2
    shared = left & right
    return len(shared) >= 3 and len(shared) / min(len(left), len(right)) >= 0.8


def clean_title(title: str) -> str:
    """prep 제목에서 번호·[꼬리표]·끝의 (D-day)를 떼어 낸다."""
    text = re.sub(r"^\s*\d+\.\s*", "", (title or "").strip())
    text = re.sub(r"^(\[[^\]]*\]\s*)+", "", text)
    text = re.sub(r"\s*\((?:D[-+]\d+[^)]*|[^)]*마감[^)]*|[^)]*보류[^)]*)\)\s*$", "", text)
    text = text.split(" — ")[0].strip()
    return text.strip()


# ────────────────────────────────────────────────────────────── prep 파서
BLOCK = re.compile(r"^###\s+(.*)$")
FIELD = re.compile(r"^-\s*\*\*(.+?)\*\*\s*:?\s*(.*)$")


def parse_prep(path: Path) -> list[dict]:
    """prep_*.md의 `### N. 제목` 묶음에서 마감·시상·접수·주최를 뽑는다."""
    blocks: list[dict] = []
    current: dict | None = None
    for line in path.read_text(encoding="utf-8").splitlines():
        head = BLOCK.match(line.strip())
        if head:
            current = {"title_line": head.group(1).strip(), "fields": {}, "path": path.name}
            blocks.append(current)
            continue
        if current is None:
            continue
        field = FIELD.match(line.strip())
        if field:
            current["fields"][field.group(1).strip()] = field.group(2).strip()
    return blocks


def _field(fields: dict, *names: str) -> str:
    for name in names:
        value = (fields.get(name) or "").strip()
        if value:
            return value
    return ""


def prep_candidates(today: date) -> list[dict]:
    """접수 완료 표시가 없고 마감이 지나지 않은 prep 후보를 제목 기준으로 합친다."""
    blocks: list[dict] = []
    for path in sorted(PREP_DIR.glob("prep_*.md")):
        for block in parse_prep(path):
            title_line = block["title_line"]
            fields = block["fields"]
            if "접수 완료" in title_line or "✅" in title_line:
                continue
            title = clean_title(title_line)
            if not title:
                continue
            deadline_raw = _field(fields, "마감")
            found = re.search(r"(20\d\d)-(\d\d)-(\d\d)", deadline_raw)
            deadline = (
                date(int(found.group(1)), int(found.group(2)), int(found.group(3)))
                if found
                else None
            )
            if deadline and deadline < today:
                continue
            blocks.append(
                {
                    "title": title,
                    "org": _field(fields, "주최").split("(")[0].strip(),
                    "deadline": deadline.isoformat() if deadline else None,
                    "prize": _field(fields, "시상", "상금", "혜택"),
                    "method": _field(fields, "접수", "접수처", "자격/접수"),
                    "note": _field(fields, "상태"),
                    "path": block["path"],
                }
            )

    merged: list[dict] = []
    for block in blocks:
        hit = next((item for item in merged if similar(item["title"], block["title"])), None)
        if hit is None:
            merged.append(dict(block))
            continue
        # 같은 공모전이 여러 날 적혀 있으면 빈 칸만 채우고, 마감이 더 정확한 쪽을 남긴다.
        for key in ("org", "prize", "method", "note"):
            if not hit.get(key):
                hit[key] = block[key]
        if block["deadline"] and (not hit["deadline"] or block["deadline"] > hit["deadline"]):
            hit["deadline"] = block["deadline"]
    return merged


# ────────────────────────────────────────────────────────────── 조립
def build() -> dict:
    today = datetime.now(KST).date()
    items: list[dict] = []

    data = json.loads(SSAL.read_text(encoding="utf-8"))
    merged: dict[str, dict] = {}
    for row in data.get("contests", []):
        title = (row.get("name") or "").strip()
        key = norm(title)
        if key in merged:  # 같은 공모전에 2건 제출한 경우
            merged[key]["count"] += 1
            if row.get("entry") and row["entry"] not in merged[key]["entries"]:
                merged[key]["entries"].append(row["entry"])
            continue
        merged[key] = {
            "title": title,
            "org": (row.get("org") or "").strip(),
            "prize_text": (row.get("prize") or "").strip(),
            "announce": (row.get("announce") or "").strip(),
            "status_raw": (row.get("status") or "").strip(),
            "submitted_at": row.get("submitted_at"),
            "entries": [row.get("entry")] if row.get("entry") else [],
            "note": (row.get("note") or "").strip(),
            "count": 1,
            "sources": ["ssalmeok/data.json"],
        }

    if BOARD.exists():
        board = json.loads(BOARD.read_text(encoding="utf-8"))
        for row in board.get("extra_contests", []):
            title = (row.get("title") or "").strip()
            key = norm(title)
            if key in merged:
                continue
            merged[key] = {
                "title": title,
                "org": (row.get("org") or "").strip(),
                "prize_text": (row.get("prize") or "").strip(),
                "announce": (row.get("announce") or row.get("announce_label") or "").strip(),
                "status_raw": "접수완료",
                "submitted_at": row.get("applied_at") or row.get("deadline"),
                "entries": [row.get("entry")] if row.get("entry") else [],
                "note": (row.get("note") or "").strip(),
                "count": 1,
                "sources": ["contest-board/contest_data.json"],
                "deadline_hint": (row.get("deadline") or "")[:10],
                "method_hint": row.get("method") or "",
                "url_hint": row.get("url") or "",
                "category_hint": row.get("category") or "",
            }

    # prep 후보 중 아직 위 목록에 없는 것 = 미응모·대기
    submitted_titles = [row["title"] for row in merged.values()]
    pending_blocks = [
        candidate
        for candidate in prep_candidates(today)
        if not any(similar(candidate["title"], title) for title in submitted_titles)
    ]

    for row in merged.values():
        title = row["title"]
        meta = meta_for(title)
        method = meta.get("method") or row.get("method_hint") or ""
        mode, reason = mode_of(method, meta)
        deadline = meta.get("deadline") or row.get("deadline_hint") or None
        status, status_label = status_of(row["status_raw"], row["submitted_at"])
        prize_max, kind = prize_max_krw(row["prize_text"])
        winners = meta.get("winners")
        winner_evidence = ""
        if winners is None:
            winners, winner_evidence = winners_from_prize(row["prize_text"])
        level, evidence = odds_of(winners, row["prize_text"])
        items.append(
            {
                "id": "ct-" + hashlib.md5(norm(title).encode("utf-8")).hexdigest()[:8],
                "title": title,
                "org": row["org"],
                "category": meta.get("category") or row.get("category_hint") or "기타",
                "status": status,
                "status_label": status_label,
                "mode": mode,
                "mode_label": "4인 단독 가능" if mode == "self" else "대표님 필요",
                "mode_reason": reason,
                "method": method,
                "submitted_at": row["submitted_at"],
                "deadline": deadline,
                "announce": row["announce"],
                "prize_text": _clean(row["prize_text"]),
                "prize_max": prize_max,
                "prize_kind": kind,
                "prize_receipt": receipt_line(row["prize_text"], prize_max, kind),
                "winners": winners,
                "winners_evidence": evidence or winner_evidence,
                "odds": level,
                "entry": row["entries"][0] if row["entries"] else "",
                "entries": row["entries"],
                "count": row["count"],
                "url": meta.get("url") or row.get("url_hint") or "",
                "note": row["note"],
                "sources": row["sources"],
            }
        )

    # 검증된 진행 중 공모전(원문 확인분) — 제출 완료·이미 있는 후보와 겹치면 뺀다.
    open_rows: list[dict] = []
    if OPEN.exists():
        known = [row["title"] for row in merged.values()] + [c["title"] for c in pending_blocks]
        for row in json.loads(OPEN.read_text(encoding="utf-8")).get("items", []):
            title = (row.get("title") or "").strip()
            if not title:
                continue
            if any(same_contest(title, other) for other in known):
                continue
            deadline = (row.get("deadline") or "")[:10]
            if deadline and deadline < today.isoformat():
                continue
            open_rows.append(row)
            known.append(title)

    for candidate in pending_blocks:
        title = candidate["title"]
        meta = meta_for(title)
        method = meta.get("method") or candidate["method"]
        mode, reason = mode_of(method, meta)
        deadline = meta.get("deadline") or candidate["deadline"]
        prize_text = candidate["prize"] or ""
        prize_max, kind = prize_max_krw(prize_text)
        winners = meta.get("winners")
        winner_evidence = ""
        if winners is None:
            winners, winner_evidence = winners_from_prize(prize_text)
        level, evidence = odds_of(winners, prize_text)
        items.append(
            {
                "id": "ct-" + hashlib.md5(norm(title).encode("utf-8")).hexdigest()[:8],
                "title": title,
                "org": candidate["org"],
                "category": meta.get("category") or "기타",
                "status": "pending",
                "status_label": "미응모·접수중",
                "mode": mode,
                "mode_label": "4인 단독 가능" if mode == "self" else "대표님 필요",
                "mode_reason": reason,
                "method": method,
                "submitted_at": None,
                "deadline": deadline,
                "announce": "",
                "prize_text": _clean(prize_text),
                "prize_max": prize_max,
                "prize_kind": kind,
                "prize_receipt": receipt_line(prize_text, prize_max, kind),
                "winners": winners,
                "winners_evidence": evidence or winner_evidence,
                "odds": level,
                "entry": "",
                "entries": [],
                "count": 1,
                "url": meta.get("url") or "",
                "note": _clean(candidate["note"]) or "",
                "sources": ["contests/" + candidate["path"]],
            }
        )

    for row in open_rows:
        title = row["title"]
        prize_text = _clean(row.get("prize_text") or "")
        prize_max = int(row.get("prize_max") or 0)
        kind = row.get("prize_kind") or "unknown"
        if not prize_max:
            parsed_max, parsed_kind = prize_max_krw(prize_text)
            prize_max, kind = parsed_max, (kind if kind != "unknown" else parsed_kind)
        winners = row.get("winners")
        level, evidence = odds_of(winners, prize_text)
        note_parts = [part for part in (row.get("eligibility"), row.get("note")) if part]
        items.append(
            {
                "id": "ct-" + hashlib.md5(norm(title).encode("utf-8")).hexdigest()[:8],
                "title": title,
                "org": row.get("org") or "",
                "category": row.get("category") or "기타",
                "status": "pending",
                "status_label": "미응모·접수중",
                "mode": row.get("mode") if row.get("mode") in ("self", "master") else "master",
                "mode_label": "4인 단독 가능" if row.get("mode") == "self" else "대표님 필요",
                "mode_reason": row.get("mode_reason") or "",
                "method": row.get("method") or "",
                "submitted_at": None,
                "deadline": row.get("deadline") or None,
                "announce": row.get("announce") or "",
                "prize_text": prize_text,
                "prize_max": prize_max,
                "prize_kind": kind,
                "prize_receipt": receipt_line(prize_text, prize_max, kind),
                "winners": winners,
                "winners_evidence": evidence,
                "odds": level,
                "entry": "",
                "entries": [],
                "count": 1,
                "url": row.get("url") or row.get("source_url") or "",
                "source_url": row.get("source_url") or "",
                "eligibility": row.get("eligibility") or "",
                "verified_at": row.get("verified_at") or "",
                "note": " · ".join(note_parts),
                "sources": ["contests/open-2026-12-16.json"],
            }
        )

    def sort_key(item: dict):
        return (item["deadline"] or "9999-99-99", item["title"])

    items.sort(key=sort_key)
    submitted = [item for item in items if item["status"] != "pending"]
    pending = [item for item in items if item["status"] == "pending"]

    return {
        "schema": 1,
        "built_at": datetime.now(KST).isoformat(timespec="seconds"),
        "source_note": (
            "출처: ssalmeok/data.json · contest-board/contest_data.json · contests/prep_*.md · "
            "contests/open-2026-12-16.json(원문 확인분)"
        ),
        "notice": (
            "실수령은 현금 상금에 기타소득 22%(5만 원 이하 비과세)를 적용한 추정치입니다. "
            "상품권·기프티콘은 액면가, 확인되지 않은 값은 '미확인'으로 표시합니다."
        ),
        "counts": {
            "total": len(items),
            "submitted": len(submitted),
            "pending": len(pending),
            "self": len([item for item in items if item["mode"] == "self"]),
            "master": len([item for item in items if item["mode"] == "master"]),
            "lost": len([item for item in items if item["status"] == "lost"]),
        },
        "items": items,
    }


def main() -> None:
    payload = build()
    # 2026-12-19: 아르카(ARCA) 개편 — 원천 자료에 남은 옛 호칭 '교주님'을 화면 표기 '대표님'으로 통일합니다.
    text = json.dumps(payload, ensure_ascii=False, indent=1).replace("교주님", "대표님")
    OUT_JSON.parent.mkdir(parents=True, exist_ok=True)
    OUT_JSON.write_text(text + "\n", encoding="utf-8")
    OUT_JS.write_text(
        "/* 미리보기(file://)·오프라인용 사본입니다. 원본은 contests-data.json —\n"
        "   tools/build_contests.py 가 둘을 함께 만듭니다. 직접 고치지 마세요. */\n"
        "window.CONTESTS_DATA = "
        + text
        + ";\n",
        encoding="utf-8",
    )
    counts = payload["counts"]
    print(
        "wrote", OUT_JSON.name, "and", OUT_JS.name, "—",
        counts["total"], "items (",
        counts["submitted"], "submitted /", counts["pending"], "pending ·",
        counts["self"], "self /", counts["master"], "master )",
    )


if __name__ == "__main__":
    main()
