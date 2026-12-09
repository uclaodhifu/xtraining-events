# xtraining-events

X Training App「赛事」页的数据源。每周自动抓取国内健美/健身赛事，生成 `public/events.json`，
由 Vercel 发布在 https://xtraining-events.vercel.app/events.json （App 直接读这个地址，换数据不用发新版）。

## 数据从哪来
- **国内赛事（自动）**：CBCIS 中国健美赛事信息系统 open.musclegame.cn 的公开接口 `/api/events`
  （网站在 llms.txt 里公开了这个接口，robots.txt 允许抓取）。每周 1 次，翻页间隔 1.5 秒，只取文字，不取海报图片。
- **手动维护**：`data/manual.json`，放全球职业赛，以及国内需要手写简介、开赛时间、前三名成绩的比赛。
- **职业赛前三名（自动）**：比完 1–45 天的 IFBB 职业赛，去 ifbbpro.com 比赛页抓各组公开组前三（官网要求请求间隔 10 秒），存在 `data/results.json`。国内业余/商业赛官网不公布名次，抓不到。
  手动条目里的 `url` 如果是某场 musclegame 比赛的链接，就会顶替自动抓到的那一场（id 不变，用户追的赛不丢）。

## 怎么改
- 改某场比赛的简介/时间：把它复制到 `data/manual.json` 改，推送后会自动重新生成。
- 立刻更新一次：GitHub → Actions → 更新赛事 → Run workflow。
- 本地试：`python3 scripts/build.py`

## 定时任务
`.github/workflows/update.yml`：每周一次（北京时间周一 6:17），在 Linux 机器上跑，约 1 分钟，有变化才提交。
抓到的少于 20 场会当作接口出问题，不覆盖旧数据。

## 抖音热门视频榜（TikHub 全自动 / 手动均可）
- **全自动（推荐）**：
  1. 在 [TikHub](https://tikhub.io) 注册并生成 API Key。
  2. 在本仓库 GitHub → **Settings → Secrets and variables → Actions** 新增 Secret：`TIKHUB_API_KEY`。
  3. 在 `data/douyin-creators.json` 里填入你关注博主的抖音主页分享链接（`profileUrl`），推送后会自动触发 `.github/workflows/douyin-rank.yml`（每周一、周四早上 7:00 也会自动跑），拉取每位博主最热视频、缓存封面到 `public/covers/`，生成 `public/douyin-rank.json`（含 `videoId`，iOS App 点击直达抖音视频播放页）。
- **手动维护**：直接改 `data/douyin-rank.json` 并运行 `python3 scripts/build_douyin_rank.py`（加 `--auto-trend` 可自动算升降趋势）。
- 发布地址：https://xtraining-events.vercel.app/douyin-rank.json

数据地址：https://xtraining-events.vercel.app/events.json（Vercel 项目 xtraining-events，Root Directory = public）

## 内置常见食物库（饮食记录）
- **线上地址**：
  - 版本元信息：`https://events.linshan.cloud/foods/version.json`
  - 压缩食物数据：`https://events.linshan.cloud/foods/foods.json`（每 100g 可食部）
- **数据来源**：
  1. `data/foods-cn.csv`：中餐及健身日常常见食物营养事实数据，参考《中国食物成分表》（第 6 版）整理（仅收录营养事实数值，不含书本文字说明与图片）。
  2. **USDA FoodData Central（公有领域）**：来自 https://fdc.nal.usda.gov/download-datasets 的 Foundation Foods 与 SR Legacy CSV（非 Branded），筛选健身常见食材并整理为规范简体中文名与英文原名，与中餐重名时保留中餐条目。
- **如何更新**：
  1. 编辑 `data/foods-cn.csv` 新增或校正中餐条目；如需重跑 USDA 提取，可将 Foundation Foods 与 SR Legacy CSV 解压至 `.cache-usda/` 目录。
  2. 运行 `node scripts/build-foods.mjs`，脚本会自动完成数值区间与宏量一致性校验、唯一 ID 校验、生成压缩版 `public/foods/foods.json` 并自增 `public/foods/version.json` 中的 `version`。
  3. 推送到 `main` 后 Vercel 自动发布，App 在下次进入饮食页时按版本号增量拉取更新（无需发 App 新版）。
