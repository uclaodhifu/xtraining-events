#!/usr/bin/env python3
"""通过 TikHub API 按关注的博主主页自动拉取最热视频（含 videoId 直达播放页与本地缓存封面），
写入 data/douyin-rank.json 并调用 build_douyin_rank.py 生成 public/douyin-rank.json。

只用 Python 标准库。需要环境变量 TIKHUB_API_KEY（在 GitHub Secrets 里配置）。
用法：
  TIKHUB_API_KEY=xxx python3 scripts/fetch_douyin_tikhub.py
  TIKHUB_API_KEY=xxx python3 scripts/fetch_douyin_tikhub.py --no-covers
"""
import argparse
import datetime as dt
import json
import os
import re
import subprocess
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
CREATORS_FILE = ROOT / "data" / "douyin-creators.json"
RANK_FILE = ROOT / "data" / "douyin-rank.json"
COVERS_DIR = ROOT / "public" / "covers"
AVATARS_DIR = ROOT / "public" / "avatars"
BJ = dt.timezone(dt.timedelta(hours=8))

BASE_URL = os.environ.get("TIKHUB_BASE_URL", "https://api.tikhub.io").rstrip("/")
API_KEY = os.environ.get("TIKHUB_API_KEY", "").strip()


def api_get(path: str, params: dict) -> dict:
    qs = urllib.parse.urlencode(params)
    url = f"{BASE_URL}{path}?{qs}"
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {API_KEY}",
            "Accept": "application/json",
            "User-Agent": "XTrainingDouyinRank/1.0",
        },
    )
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=25) as resp:
                return json.loads(resp.read().decode("utf-8"))
        except Exception as e:
            if attempt == 2:
                raise
            print(f"请求失败({path})：{e}，重试...", file=sys.stderr)
            time.sleep(2 * (attempt + 1))
    return {}


def extract_sec_uid_local(url: str) -> str:
    m = re.search(r"/user/([A-Za-z0-9_-]{20,})", url)
    return m.group(1) if m else ""


def resolve_sec_uid(creator: dict) -> str:
    sec = str(creator.get("secUid") or "").strip()
    if sec:
        return sec
    profile_url = str(creator.get("profileUrl") or "").strip()
    if not profile_url:
        return ""
    # 从粘贴的抖音分享整段文字里提取链接
    m = re.search(r"https?://[A-Za-z0-9./?=&_%#:-]+", profile_url)
    if m:
        profile_url = m.group(0)
    local = extract_sec_uid_local(profile_url)
    if local:
        return local
    res = api_get("/api/v1/douyin/web/get_sec_user_id", {"url": profile_url})
    data = res.get("data")
    if isinstance(data, str) and len(data) > 10:
        return data
    if isinstance(data, dict):
        for k in ("sec_user_id", "sec_uid", "secUid"):
            if data.get(k):
                return str(data[k])
    return ""


def fetch_user_videos(sec_uid: str, count: int = 20) -> list[dict]:
    # TikHub 官方推荐优先使用 App V3，异常或为空时回退 Web 接口
    endpoints = [
        ("/api/v1/douyin/app/v3/fetch_user_post_videos", {"sec_user_id": sec_uid, "max_cursor": 0, "count": count}),
        ("/api/v1/douyin/web/fetch_user_post_videos", {"sec_user_id": sec_uid, "max_cursor": 0, "count": count}),
    ]
    for path, params in endpoints:
        try:
            res = api_get(path, params)
            data = res.get("data") or {}
            awemes = data.get("aweme_list") or []
            if awemes:
                return awemes
        except Exception as e:
            print(f"{path} 拉取失败({sec_uid[:12]}...)：{e}", file=sys.stderr)
    return []


def pick_cover_url(aweme: dict) -> str:
    video = aweme.get("video") or {}
    for key in ("origin_cover", "cover", "dynamic_cover"):
        obj = video.get(key) or {}
        urls = obj.get("url_list") or []
        for u in urls:
            if isinstance(u, str) and u.startswith("http"):
                return u
    return ""


def download_cover(url: str, video_id: str) -> bool:
    COVERS_DIR.mkdir(parents=True, exist_ok=True)
    dst = COVERS_DIR / f"{video_id}.jpg"
    if dst.exists() and dst.stat().st_size > 1024:
        return True
    if not url:
        return False
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = resp.read()
        if len(data) < 1024:
            return False
        dst.write_bytes(data)
        return True
    except Exception as e:
        print(f"封面下载失败({video_id})：{e}", file=sys.stderr)
        return False


def pick_avatar_url(aweme: dict) -> str:
    author = aweme.get("author") or {}
    for key in ("avatar_thumb", "avatar_medium", "avatar_larger"):
        obj = author.get(key) or {}
        urls = obj.get("url_list") or []
        for u in urls:
            if isinstance(u, str) and u.startswith("http"):
                return u
    return ""


def download_avatar(url: str, key: str) -> bool:
    AVATARS_DIR.mkdir(parents=True, exist_ok=True)
    dst = AVATARS_DIR / f"{key}.jpg"
    if dst.exists() and dst.stat().st_size > 512:
        return True
    if not url:
        return False
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0"})
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            data = resp.read()
        if len(data) < 512:
            return False
        dst.write_bytes(data)
        return True
    except Exception as e:
        print(f"头像下载失败({key})：{e}", file=sys.stderr)
        return False


def fmt_duration(ms: int) -> str:
    sec = max(0, int(ms or 0) // 1000)
    if sec == 0:
        return ""
    return f"{sec // 60:02d}:{sec % 60:02d}"


def clean_title(desc: str, fallback: str) -> str:
    s = re.sub(r"\s+", " ", (desc or "").strip())
    return s[:90] if s else fallback


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--no-covers", action="store_true", help="不下载封面图到 public/covers/")
    args = ap.parse_args()

    if not CREATORS_FILE.exists():
        print(f"找不到 {CREATORS_FILE}", file=sys.stderr)
        sys.exit(1)

    cfg = json.loads(CREATORS_FILE.read_text(encoding="utf-8"))
    creators = cfg.get("creators") or []
    active = [c for c in creators if str(c.get("secUid") or "").strip() or str(c.get("profileUrl") or "").strip()]

    if not API_KEY:
        print("未配置 TIKHUB_API_KEY，跳过自动拉取（保留现有榜单数据）")
        return
    if not active:
        print("data/douyin-creators.json 里还没有填写 profileUrl 或 secUid，跳过自动拉取")
        return

    now_bj = dt.datetime.now(BJ)
    weekly_days = int(cfg.get("weeklyDays") or 14)
    default_top_n = int(cfg.get("defaultTopN") or 3)
    cover_base = str(cfg.get("coverBaseUrl") or "https://events.linshan.cloud/covers").rstrip("/")
    avatar_base = cover_base[:-len("/covers")] + "/avatars" if cover_base.endswith("/covers") else "https://events.linshan.cloud/avatars"
    cutoff_ts = int((now_bj - dt.timedelta(days=weekly_days)).timestamp())

    all_items = []
    used_covers = set()
    used_avatars = set()
    cfg_dirty = False

    for c in active:
        name = str(c.get("name") or "").strip()
        category = str(c.get("category") or "健身综合").strip()
        tag = str(c.get("tag") or "").strip()
        extra_boards = [str(x).strip() for x in (c.get("extraBoards") or []) if str(x).strip()]
        top_n = int(c.get("topN") or default_top_n)

        sec_uid = resolve_sec_uid(c)
        if not sec_uid:
            print(f"无法解析 {name} 的 sec_uid，跳过", file=sys.stderr)
            continue
        if not c.get("secUid"):
            c["secUid"] = sec_uid
            cfg_dirty = True

        awemes = fetch_user_videos(sec_uid, count=20)
        if not awemes:
            print(f"{name or sec_uid[:12]} 未拉到作品，跳过", file=sys.stderr)
            continue

        first_author = awemes[0].get("author") or {}
        if not name:
            nick = str(first_author.get("nickname") or "").strip()
            if nick:
                name = nick
                c["name"] = nick
                cfg_dirty = True

        avatar_key = re.sub(r"[^A-Za-z0-9_-]", "", str(first_author.get("uid") or sec_uid[:20])) or sec_uid[:16]
        creator_avatar_url = ""
        if not args.no_covers:
            av_src = pick_avatar_url(awemes[0])
            if download_avatar(av_src, avatar_key):
                creator_avatar_url = f"{avatar_base}/{avatar_key}.jpg"
                used_avatars.add(f"{avatar_key}.jpg")

        parsed = []
        for a in awemes:
            vid = str(a.get("aweme_id") or "").strip()
            if not vid:
                continue
            stats = a.get("statistics") or {}
            likes = int(stats.get("digg_count") or 0)
            collects = int(stats.get("collect_count") or 0)
            comments = int(stats.get("comment_count") or 0)
            hot = likes + collects * 2 + comments * 3
            ctime = int(a.get("create_time") or 0)
            published = dt.datetime.fromtimestamp(ctime, BJ).strftime("%Y-%m-%d") if ctime else ""
            duration = fmt_duration((a.get("video") or {}).get("duration") or 0)
            author_name = name or str((a.get("author") or {}).get("nickname") or "健身博主").strip()

            boards = list(extra_boards)
            if ctime >= cutoff_ts and "weekly" not in boards:
                boards.insert(0, "weekly")

            entry = {
                "id": f"dy-{vid}",
                "videoId": vid,
                "title": clean_title(a.get("desc") or "", f"{author_name} 的热门视频"),
                "creator": author_name,
                "creatorTag": tag,
                "category": category,
                "boards": boards,
                "url": f"https://www.douyin.com/video/{vid}",
                "creatorLink": str(c.get("profileUrl") or "").strip() or author_name,
                "likes": likes,
                "collects": collects,
                "comments": comments,
                "hot": hot,
                "published": published,
                "duration": duration,
                "_ctime": ctime,
                "_coverSrc": pick_cover_url(a),
            }
            if creator_avatar_url:
                entry["creatorAvatar"] = creator_avatar_url
            parsed.append(entry)

        # 0) 近期新发（供今日更新使用）：保留近 3 天内所有新发视频，避免刚发点赞少被筛掉
        today_cutoff = int((now_bj - dt.timedelta(hours=24)).timestamp())
        recent3d_cutoff = int((now_bj - dt.timedelta(days=3)).timestamp())
        today_str = now_bj.strftime("%Y-%m-%d")
        fresh_picks = [x for x in parsed if x["_ctime"] >= recent3d_cutoff or x["published"] == today_str]
        for x in fresh_picks:
            if x["_ctime"] >= today_cutoff or x["published"] == today_str:
                if "today" not in x["boards"]:
                    x["boards"].insert(0, "today")

        # 1) 近期热门（进周榜）：先找近 weekly_days 天内最热的 2 条；若该博主近期没更，再看近 30 天内最热的 1 条
        recent = [x for x in parsed if x["_ctime"] >= cutoff_ts]
        if recent:
            recent.sort(key=lambda x: (-x["hot"], -x["likes"]))
            weekly_picks = recent[:2]
        else:
            month_cutoff = int((now_bj - dt.timedelta(days=30)).timestamp())
            recent30 = [x for x in parsed if x["_ctime"] >= month_cutoff]
            recent30.sort(key=lambda x: (-x["hot"], -x["likes"]))
            weekly_picks = recent30[:1]
        for x in weekly_picks:
            if "weekly" not in x["boards"]:
                x["boards"].insert(0, "weekly")

        # 2) 总榜高赞：取热度最高的 top_n 条，与今日/周榜合并去重
        parsed.sort(key=lambda x: (-x["hot"], -x["likes"]))
        chosen_map = {}
        for item in fresh_picks + weekly_picks + parsed[:top_n]:
            vid = item["videoId"]
            if vid not in chosen_map:
                chosen_map[vid] = item
            else:
                for b in item["boards"]:
                    if b not in chosen_map[vid]["boards"]:
                        chosen_map[vid]["boards"].append(b)
        chosen = list(chosen_map.values())

        for item in chosen:
            cover_src = item.pop("_coverSrc", "")
            if not args.no_covers and download_cover(cover_src, item["videoId"]):
                item["cover"] = f"{cover_base}/{item['videoId']}.jpg"
                used_covers.add(f"{item['videoId']}.jpg")
            all_items.append(item)
        print(f"已拉取 {name}：{len(chosen)} 条（今日 {sum(1 for x in chosen if 'today' in x['boards'])} / 周榜 {sum(1 for x in chosen if 'weekly' in x['boards'])}）")
        time.sleep(0.5)

    if not all_items:
        print("本次未拉取到任何有效视频，保留旧榜单", file=sys.stderr)
        sys.exit(1)

    # 今日更新兜底：若近 24 小时没人发新片，则取近 3 天新片；若仍为空，取最新发布的 5 条
    boards_out = [dict(b) for b in (cfg.get("boards") or [])]
    today_items = [x for x in all_items if "today" in x.get("boards", [])]
    if not today_items:
        recent3d_cutoff = int((now_bj - dt.timedelta(days=3)).timestamp())
        fallback3d = [x for x in all_items if (x.get("_ctime") or 0) >= recent3d_cutoff]
        fallback_list = fallback3d if fallback3d else sorted(all_items, key=lambda i: (i.get("published") or "", i["hot"]), reverse=True)[:5]
        for x in fallback_list:
            if "today" not in x["boards"]:
                x["boards"].insert(0, "today")
        for b in boards_out:
            if b.get("id") == "today":
                b["subtitle"] = "近3天最新更新" if fallback3d else "近期最新更新"
    else:
        for b in boards_out:
            if b.get("id") == "today":
                b["subtitle"] = f"今日新发 {len(today_items)} 条"

    # 兜底：若周榜仍为空，按发布日期取最新的 10 条进周榜
    if not any("weekly" in x.get("boards", []) for x in all_items):
        for x in sorted(all_items, key=lambda i: (i.get("published") or "", i["hot"]), reverse=True)[:10]:
            x["boards"].insert(0, "weekly")

    for x in all_items:
        x.pop("_ctime", None)

    # 缓存解析好的 secUid，下次少花一次 API 请求
    if cfg_dirty:
        CREATORS_FILE.write_text(json.dumps(cfg, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 清理不再上榜的旧封面图和旧头像
    if not args.no_covers and COVERS_DIR.exists():
        for f in COVERS_DIR.glob("*.jpg"):
            if f.name not in used_covers:
                f.unlink(missing_ok=True)
    if not args.no_covers and AVATARS_DIR.exists():
        for f in AVATARS_DIR.glob("*.jpg"):
            if f.name not in used_avatars:
                f.unlink(missing_ok=True)

    iso = now_bj.isocalendar()
    rank_doc = {
        "weekLabel": f"{iso.year}年第{iso.week}周",
        "boards": boards_out,
        "items": all_items,
    }
    RANK_FILE.write_text(json.dumps(rank_doc, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"已写入 {RANK_FILE}（共 {len(all_items)} 条）")

    subprocess.run([sys.executable, str(ROOT / "scripts" / "build_douyin_rank.py"), "--auto-trend"], check=True)


if __name__ == "__main__":
    main()
