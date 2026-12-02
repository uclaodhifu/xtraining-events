#!/usr/bin/env python3
"""将 data/douyin-rank.json 校验、计算热度与升降趋势，生成 public/douyin-rank.json。

支持自定义 boards（榜单名称、数量、副标题、是否显示升降趋势、是否包含全部视频）以及 cover 封面图链接。
只用 Python 标准库，GitHub Actions 直接能跑。
用法：
  python3 scripts/build_douyin_rank.py                # 生成 public/douyin-rank.json
  python3 scripts/build_douyin_rank.py --auto-trend   # 按上一次 public/douyin-rank.json 的首个趋势榜名次自动算 trend / isNew
"""
import argparse
import datetime as dt
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "data" / "douyin-rank.json"
OUT = ROOT / "public" / "douyin-rank.json"
BJ = dt.timezone(dt.timedelta(hours=8))


def compute_hot(item: dict) -> int:
    if item.get("hot") is not None:
        return int(item["hot"])
    likes = int(item.get("likes") or 0)
    collects = int(item.get("collects") or 0)
    comments = int(item.get("comments") or 0)
    return likes + collects * 2 + comments * 3


def default_boards(week_label: str) -> list[dict]:
    return [
        {"id": "weekly", "title": "周榜", "subtitle": f"{week_label} · 健身热门", "showTrend": True},
        {"id": "all", "title": "总榜", "subtitle": "历史高赞高藏总榜", "showTrend": False, "includeAll": True},
    ]


def load_prev_ranks(board_id: str) -> dict[str, int]:
    if not OUT.exists():
        return {}
    try:
        prev = json.loads(OUT.read_text(encoding="utf-8"))
        items = [
            x for x in prev.get("items", [])
            if board_id in (x.get("boards") or (["weekly"] if x.get("weekly") else []))
        ]
        items.sort(key=lambda x: int(x.get("hot") or 0), reverse=True)
        return {x["id"]: idx + 1 for idx, x in enumerate(items) if x.get("id")}
    except Exception:
        return {}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--auto-trend", action="store_true", help="根据上次生成的趋势榜名次自动计算 trend 和 isNew")
    args = ap.parse_args()

    raw = json.loads(SRC.read_text(encoding="utf-8"))
    items = raw.get("items") or []
    if not items:
        print("data/douyin-rank.json 里没有 items", file=sys.stderr)
        sys.exit(1)

    now_bj = dt.datetime.now(BJ)
    iso = now_bj.isocalendar()
    week_label = raw.get("weekLabel") or f"{iso.year}年第{iso.week}周"

    raw_boards = raw.get("boards") or default_boards(week_label)
    boards = []
    board_ids = set()
    for b in raw_boards:
        bid = str(b.get("id") or "").strip()
        title = str(b.get("title") or "").strip()
        if not bid or not title or bid in board_ids:
            continue
        board_ids.add(bid)
        entry = {"id": bid, "title": title}
        if b.get("subtitle"):
            entry["subtitle"] = str(b["subtitle"]).strip()
        if b.get("showTrend") is not None:
            entry["showTrend"] = bool(b["showTrend"])
        if b.get("includeAll"):
            entry["includeAll"] = True
        boards.append(entry)

    if not boards:
        boards = default_boards(week_label)

    trend_board_id = next((b["id"] for b in boards if b.get("showTrend")), boards[0]["id"])
    prev_ranks = load_prev_ranks(trend_board_id) if args.auto_trend else {}

    cleaned = []
    seen = set()
    for it in items:
        vid = str(it.get("id") or "").strip()
        title = str(it.get("title") or "").strip()
        creator = str(it.get("creator") or "").strip()
        if not vid or not title or not creator:
            print(f"跳过缺少必填字段的条目：{it}", file=sys.stderr)
            continue
        if vid in seen:
            print(f"重复 id：{vid}", file=sys.stderr)
            sys.exit(1)
        seen.add(vid)

        if "boards" in it and isinstance(it["boards"], list):
            item_boards = [str(x).strip() for x in it["boards"] if str(x).strip()]
        else:
            item_boards = ["weekly"] if it.get("weekly", True) else []

        entry = {
            "id": vid,
            "title": title,
            "creator": creator,
            "category": str(it.get("category") or "健身综合").strip(),
            "boards": item_boards,
            "weekly": "weekly" in item_boards,
            "likes": max(0, int(it.get("likes") or 0)),
            "collects": max(0, int(it.get("collects") or 0)),
            "comments": max(0, int(it.get("comments") or 0)),
            "hot": compute_hot(it),
        }
        for opt in ("creatorTag", "url", "videoId", "cover", "creatorAvatar", "creatorLink", "published", "duration"):
            if it.get(opt):
                val = str(it[opt]).strip()
                if val:
                    entry[opt] = val
        if "videoId" not in entry and entry.get("url"):
            import re
            m = re.search(r"/(?:video|note|share/video)/(\d{15,22})", entry["url"])
            if m:
                entry["videoId"] = m.group(1)
        if it.get("trend") is not None:
            entry["trend"] = int(it["trend"])
        if it.get("isNew") is not None:
            entry["isNew"] = bool(it["isNew"])
        cleaned.append(entry)

    cleaned.sort(key=lambda x: (-x["hot"], -x["likes"], x["id"]))

    if args.auto_trend and prev_ranks:
        trend_items = [x for x in cleaned if trend_board_id in x["boards"]]
        for idx, x in enumerate(trend_items, start=1):
            old_rank = prev_ranks.get(x["id"])
            if old_rank is None:
                x["isNew"] = True
                x.pop("trend", None)
            else:
                x["isNew"] = False
                x["trend"] = old_rank - idx

    out = {
        "updated": now_bj.strftime("%Y-%m-%d"),
        "weekLabel": week_label,
        "boards": boards,
        "items": cleaned,
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(out, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"已生成 {OUT}（共 {len(boards)} 个榜单，{len(cleaned)} 条视频）")


if __name__ == "__main__":
    main()
