#!/usr/bin/env node
/**
 * 构建 X Training 内置常见食物库（public/foods/foods.json + version.json）
 *
 * 数据来源：
 * 1. data/foods-cn.csv：参考《中国食物成分表》（第6版）整理的中餐及日常健身常用食物营养事实数据
 * 2. USDA FoodData Central（公有领域）：Foundation Foods + SR Legacy CSV
 *    官方下载：https://fdc.nal.usda.gov/download-datasets
 *
 * 用法：
 *   node scripts/build-foods.mjs             # 读取 data/foods-cn.csv + .cache-usda（若无则尝试读取 data/foods-usda-cache.json）
 *   node scripts/build-foods.mjs --download  # 自动从 USDA 官方下载 Foundation + SR Legacy CSV 到 .cache-usda/
 */
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..");

function parseCSVLine(line) {
  const out = [];
  let cur = "";
  let inQ = false;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === '"') {
      if (inQ && line[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQ = !inQ;
      }
    } else if (c === "," && !inQ) {
      out.push(cur);
      cur = "";
    } else {
      cur += c;
    }
  }
  out.push(cur);
  return out;
}

function loadCSV(file) {
  const text = fs.readFileSync(file, "utf8");
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  const hdr = parseCSVLine(lines[0]);
  const rows = [];
  for (let i = 1; i < lines.length; i++) {
    const cols = parseCSVLine(lines[i]);
    const o = {};
    for (let j = 0; j < hdr.length; j++) o[hdr[j]] = cols[j] ?? "";
    rows.push(o);
  }
  return rows;
}

function round1(n) {
  return Math.round(n * 10) / 10;
}

function findDirWith(baseDir, filename) {
  if (!fs.existsSync(baseDir)) return null;
  const entries = fs.readdirSync(baseDir, { withFileTypes: true });
  if (entries.some((e) => !e.isDirectory() && e.name === filename)) return baseDir;
  for (const e of entries) {
    if (e.isDirectory()) {
      const hit = findDirWith(path.join(baseDir, e.name), filename);
      if (hit) return hit;
    }
  }
  return null;
}

// MARK: - 结构化 USDA 英文描述 -> 规范简体中文翻译器（覆盖健身高频食材与部位/做法）

const BASE_SUBJECT_MAP = [
  // 禽类
  [/^chicken, broilers or fryers, breast/i, "鸡胸肉"],
  [/^chicken, broilers or fryers, thigh/i, "鸡腿肉"],
  [/^chicken, broilers or fryers, drumstick/i, "鸡琵琶腿"],
  [/^chicken, broilers or fryers, wing/i, "鸡翅"],
  [/^chicken, broilers or fryers, leg/i, "鸡全腿"],
  [/^chicken, broilers or fryers, back/i, "鸡背肉"],
  [/^chicken, broilers or fryers, dark meat/i, "鸡深色肉"],
  [/^chicken, broilers or fryers, light meat/i, "鸡白肉"],
  [/^chicken, broilers or fryers, meat only/i, "鸡肉（去皮）"],
  [/^chicken, broilers or fryers, meat and skin/i, "鸡肉（带皮）"],
  [/^chicken, broilers or fryers, gizzard/i, "鸡胗"],
  [/^chicken, broilers or fryers, heart/i, "鸡心"],
  [/^chicken, broilers or fryers, liver/i, "鸡肝"],
  [/^chicken, breast/i, "鸡胸肉"],
  [/^chicken, broiler or fryers, breast/i, "鸡胸肉"],
  [/^chicken, ground/i, "鸡肉末"],
  [/^chicken, roasting/i, "烤鸡肉"],
  [/^chicken, stewing/i, "炖鸡肉"],
  [/^chicken, canned/i, "鸡肉罐头"],
  [/^chicken, thigh/i, "鸡腿肉"],
  [/^chicken, drumstick/i, "鸡琵琶腿"],
  [/^chicken, wing/i, "鸡翅"],
  [/^turkey, all classes, breast/i, "火鸡胸肉"],
  [/^turkey, all classes, leg/i, "火鸡腿肉"],
  [/^turkey, all classes, wing/i, "火鸡翅"],
  [/^turkey, all classes, dark meat/i, "火鸡深色肉"],
  [/^turkey, all classes, light meat/i, "火鸡白肉"],
  [/^turkey, all classes, back/i, "火鸡背肉"],
  [/^turkey, whole, breast/i, "火鸡胸肉"],
  [/^turkey, whole, meat/i, "火鸡肉"],
  [/^turkey, ground/i, "火鸡肉末"],
  [/^turkey, retail parts, breast/i, "火鸡胸肉"],
  [/^turkey, retail parts, thigh/i, "火鸡腿肉"],
  [/^turkey, retail parts, drumstick/i, "火鸡琵琶腿"],
  [/^turkey, retail parts, wing/i, "火鸡翅"],
  [/^turkey, breast/i, "火鸡胸肉"],
  [/^duck, domesticated/i, "鸭肉"],
  [/^duck, wild/i, "野鸭肉"],
  [/^goose, domesticated/i, "鹅肉"],
  [/^quail/i, "鹌鹑肉"],
  [/^pheasant/i, "野鸡肉"],

  // 牛肉
  [/^beef, ground, (\d+)% lean/i, (m) => `牛肉末（${m[1]}%瘦）`],
  [/^beef, tenderloin/i, "牛里脊（菲力）"],
  [/^beef, top sirloin/i, "牛上脑西冷"],
  [/^beef, sirloin/i, "西冷牛排"],
  [/^beef, rib eye/i, "眼肉牛排"],
  [/^beef, ribeye/i, "眼肉牛排"],
  [/^beef, rib, /i, "牛肋排肉"],
  [/^beef, short loin, porterhouse/i, "红屋牛排"],
  [/^beef, short loin, t-bone/i, "T骨牛排"],
  [/^beef, short loin, top loin/i, "西冷牛排"],
  [/^beef, short loin/i, "牛前腰脊肉"],
  [/^beef, chuck, mock tender/i, "牛肩嫩肉"],
  [/^beef, chuck, blade/i, "牛肩胛肉"],
  [/^beef, chuck, arm/i, "牛肩臂肉"],
  [/^beef, chuck, under blade/i, "牛肩下肉"],
  [/^beef, chuck, short ribs/i, "牛仔骨"],
  [/^beef, chuck/i, "牛肩肉"],
  [/^beef, round, eye of round/i, "牛小米龙（眼肉）"],
  [/^beef, round, top round/i, "牛后腿上肉"],
  [/^beef, round, bottom round/i, "牛后腿下肉"],
  [/^beef, round, tip round/i, "牛霖（膝圆肉）"],
  [/^beef, round/i, "牛后腿肉"],
  [/^beef, flank/i, "牛侧腹肉"],
  [/^beef, brisket/i, "牛腩（胸肉）"],
  [/^beef, plate/i, "牛五花（胸腹肉）"],
  [/^beef, shank/i, "牛腱子"],
  [/^beef, loin, top loin/i, "西冷牛排"],
  [/^beef, loin, tenderloin/i, "牛里脊（菲力）"],
  [/^beef, loin/i, "牛腰肉"],
  [/^beef, variety meats and by-products, liver/i, "牛肝"],
  [/^beef, variety meats and by-products, tongue/i, "牛舌"],
  [/^beef, variety meats and by-products, heart/i, "牛心"],
  [/^beef, variety meats and by-products, tripe/i, "牛肚"],
  [/^beef, variety meats and by-products, kidney/i, "牛腰"],
  [/^beef, cured, corned beef/i, "咸牛肉"],
  [/^beef, cured, dried/i, "风干牛肉"],
  [/^beef, cured, pastrami/i, "熏牛肉"],

  // 猪肉
  [/^pork, fresh, loin, tenderloin/i, "猪里脊"],
  [/^pork, fresh, loin, center loin/i, "猪大排（中段里脊）"],
  [/^pork, fresh, loin, top loin/i, "猪外脊"],
  [/^pork, fresh, loin, sirloin/i, "猪后腰脊肉"],
  [/^pork, fresh, loin, blade/i, "猪梅花肉"],
  [/^pork, fresh, loin, country-style ribs/i, "猪脊骨排"],
  [/^pork, fresh, loin, backribs/i, "猪肋排"],
  [/^pork, fresh, loin/i, "猪通脊肉"],
  [/^pork, fresh, shoulder, boston butt/i, "猪梅花肩肉"],
  [/^pork, fresh, shoulder, picnic/i, "猪前腿肩肉"],
  [/^pork, fresh, shoulder/i, "猪肩肉"],
  [/^pork, fresh, leg \(ham\)/i, "猪后腿肉"],
  [/^pork, fresh, spareribs/i, "猪肋排"],
  [/^pork, fresh, belly/i, "猪五花肉"],
  [/^pork, fresh, ground/i, "猪肉末"],
  [/^pork, fresh, composite/i, "鲜猪肉"],
  [/^pork, cured, bacon/i, "培根"],
  [/^pork, cured, ham/i, "火腿肉"],
  [/^pork, cured, canadian-style bacon/i, "加拿大瘦培根"],
  [/^pork, ground/i, "猪肉末"],
  [/^pork, loin/i, "猪通脊肉"],

  // 羊/小牛/野味
  [/^lamb, domestic, leg/i, "羊腿肉"],
  [/^lamb, domestic, loin/i, "羊腰肉"],
  [/^lamb, domestic, rib/i, "羊肋排"],
  [/^lamb, domestic, shoulder/i, "羊肩肉"],
  [/^lamb, domestic, foreshank/i, "羊前腱"],
  [/^lamb, domestic, ground/i, "羊肉末"],
  [/^lamb, new zealand, imported, leg/i, "新西兰羊腿肉"],
  [/^lamb, new zealand, imported, loin/i, "新西兰羊腰肉"],
  [/^lamb, new zealand, imported, rack/i, "新西兰法式羊排"],
  [/^lamb, new zealand, imported, shoulder/i, "新西兰羊肩肉"],
  [/^lamb, ground/i, "羊肉末"],
  [/^veal, leg/i, "小牛腿肉"],
  [/^veal, loin/i, "小牛腰肉"],
  [/^veal, rib/i, "小牛排"],
  [/^veal, shoulder/i, "小牛肩肉"],
  [/^veal, sirloin/i, "小牛西冷"],
  [/^veal, ground/i, "小牛肉末"],
  [/^game meat, bison/i, "美洲野牛肉"],
  [/^game meat, deer/i, "鹿肉"],
  [/^game meat, elk/i, "麋鹿肉"],
  [/^game meat, rabbit/i, "兔肉"],
  [/^game meat, buffalo/i, "水牛肉"],
  [/^game meat, ostrich/i, "鸵鸟肉"],

  // 水产海鲜
  [/^fish, salmon, atlantic, farmed/i, "大西洋养殖三文鱼"],
  [/^fish, salmon, atlantic, wild/i, "大西洋野生三文鱼"],
  [/^fish, salmon, chinook/i, "帝王三文鱼"],
  [/^fish, salmon, coho/i, "银三文鱼"],
  [/^fish, salmon, pink/i, "粉红三文鱼"],
  [/^fish, salmon, sockeye/i, "红三文鱼"],
  [/^fish, salmon, chum/i, "大马哈鱼"],
  [/^fish, salmon/i, "三文鱼"],
  [/^fish, tuna, light, canned in water/i, "水浸浅色金枪鱼罐头"],
  [/^fish, tuna, light, canned in oil/i, "油浸浅色金枪鱼罐头"],
  [/^fish, tuna, white, canned in water/i, "水浸长鳍金枪鱼罐头"],
  [/^fish, tuna, white, canned in oil/i, "油浸长鳍金枪鱼罐头"],
  [/^fish, tuna, fresh, bluefin/i, "蓝鳍金枪鱼"],
  [/^fish, tuna, fresh, yellowfin/i, "黄鳍金枪鱼"],
  [/^fish, tuna, fresh, skipjack/i, "鲣鱼（金枪鱼）"],
  [/^fish, tuna/i, "金枪鱼"],
  [/^fish, cod, atlantic/i, "大西洋真鳕鱼"],
  [/^fish, cod, pacific/i, "太平洋真鳕鱼"],
  [/^fish, cod/i, "鳕鱼"],
  [/^fish, tilapia/i, "罗非鱼"],
  [/^fish, halibut/i, "大比目鱼"],
  [/^fish, haddock/i, "黑线鳕"],
  [/^fish, pollock/i, "狭鳕鱼"],
  [/^fish, mackerel, atlantic/i, "大西洋鲭鱼"],
  [/^fish, mackerel, pacific/i, "太平洋青花鱼"],
  [/^fish, mackerel/i, "青花鱼（鲭鱼）"],
  [/^fish, sardine/i, "沙丁鱼"],
  [/^fish, herring/i, "鲱鱼"],
  [/^fish, trout, rainbow/i, "虹鳟鱼"],
  [/^fish, trout/i, "鳟鱼"],
  [/^fish, catfish/i, "鲶鱼"],
  [/^fish, snapper/i, "红鲷鱼"],
  [/^fish, grouper/i, "石斑鱼"],
  [/^fish, sea bass/i, "海鲈鱼"],
  [/^fish, bass/i, "鲈鱼"],
  [/^fish, flatfish/i, "比目鱼"],
  [/^fish, mahimahi/i, "鬼头刀鱼"],
  [/^fish, swordfish/i, "剑鱼"],
  [/^fish, perch/i, "河鲈鱼"],
  [/^fish, carp/i, "鲤鱼"],
  [/^fish, eel/i, "鳗鱼"],
  [/^fish, anchovy/i, "凤尾鱼（鳀鱼）"],
  [/^fish, sablefish/i, "银鳕鱼（裸盖鱼）"],
  [/^fish, whitefish/i, "白鲑鱼"],
  [/^fish, pike/i, "狗鱼"],
  [/^fish, sole/i, "龙利比目鱼"],
  [/^fish, whiting/i, "牙鳕鱼"],
  [/^fish, monkfish/i, "安康鱼"],
  [/^fish, orange roughy/i, "红罗非海鱼"],
  [/^crustaceans, shrimp/i, "虾"],
  [/^crustaceans, crab, alaska king/i, "阿拉斯加帝王蟹"],
  [/^crustaceans, crab, blue/i, "蓝蟹"],
  [/^crustaceans, crab, dungeness/i, "珍宝蟹"],
  [/^crustaceans, crab, queen/i, "雪蟹"],
  [/^crustaceans, crab/i, "螃蟹"],
  [/^crustaceans, lobster/i, "龙虾"],
  [/^crustaceans, crayfish/i, "小龙虾"],
  [/^mollusks, oyster/i, "生蚝（牡蛎）"],
  [/^mollusks, clam/i, "蛤蜊"],
  [/^mollusks, mussel/i, "青口贝（贻贝）"],
  [/^mollusks, scallop/i, "扇贝"],
  [/^mollusks, squid/i, "鱿鱼"],
  [/^mollusks, octopus/i, "章鱼"],
  [/^mollusks, abalone/i, "鲍鱼"],
  [/^mollusks, cuttlefish/i, "墨鱼"],

  // 蛋奶
  [/^egg, whole/i, "全鸡蛋"],
  [/^egg, white/i, "鸡蛋清"],
  [/^egg, yolk/i, "鸡蛋黄"],
  [/^egg, duck/i, "鸭蛋"],
  [/^egg, goose/i, "鹅蛋"],
  [/^egg, quail/i, "鹌鹑蛋"],
  [/^egg, turkey/i, "火鸡蛋"],
  [/^milk, whole/i, "全脂牛奶"],
  [/^milk, reduced fat/i, "低脂牛奶（2%）"],
  [/^milk, lowfat/i, "低脂牛奶（1%）"],
  [/^milk, nonfat/i, "脱脂牛奶"],
  [/^milk, buttermilk/i, "酪乳"],
  [/^milk, chocolate/i, "巧克力牛奶"],
  [/^milk, goat/i, "羊奶"],
  [/^milk, dry, nonfat/i, "脱脂奶粉"],
  [/^milk, dry, whole/i, "全脂奶粉"],
  [/^milk, canned, evaporated/i, "淡奶（炼奶无糖）"],
  [/^milk, canned, condensed/i, "甜炼乳"],
  [/^milk, soy/i, "豆奶"],
  [/^milk, almond/i, "巴旦木奶"],
  [/^milk, oat/i, "燕麦奶"],
  [/^milk, coconut/i, "椰奶"],
  [/^yogurt, greek, plain, nonfat/i, "0脂原味希腊酸奶"],
  [/^yogurt, greek, plain, lowfat/i, "低脂原味希腊酸奶"],
  [/^yogurt, greek, plain, whole/i, "全脂原味希腊酸奶"],
  [/^yogurt, greek, strawberry/i, "草莓味希腊酸奶"],
  [/^yogurt, greek, vanilla/i, "香草味希腊酸奶"],
  [/^yogurt, greek/i, "希腊酸奶"],
  [/^yogurt, plain, skim/i, "脱脂原味酸奶"],
  [/^yogurt, plain, low fat/i, "低脂原味酸奶"],
  [/^yogurt, plain, whole/i, "全脂原味酸奶"],
  [/^yogurt, plain/i, "原味酸奶"],
  [/^yogurt, fruit/i, "果味酸奶"],
  [/^yogurt, vanilla/i, "香草酸奶"],
  [/^yogurt, chocolate/i, "巧克力酸奶"],
  [/^cheese, cheddar/i, "切达奶酪"],
  [/^cheese, mozzarella/i, "马苏里拉奶酪"],
  [/^cheese, cottage/i, "茅屋奶酪"],
  [/^cheese, parmesan/i, "帕玛森奶酪"],
  [/^cheese, swiss/i, "瑞士奶酪"],
  [/^cheese, feta/i, "菲达奶酪"],
  [/^cheese, ricotta/i, "瑞可塔奶酪"],
  [/^cheese, gouda/i, "高达奶酪"],
  [/^cheese, brie/i, "布里奶酪"],
  [/^cheese, camembert/i, "卡门贝尔奶酪"],
  [/^cheese, blue/i, "蓝纹奶酪"],
  [/^cheese, cream/i, "奶油奶酪"],
  [/^cheese, goat/i, "山羊奶酪"],
  [/^cheese, provolone/i, "波伏洛奶酪"],
  [/^cheese, monterey/i, "蒙特雷杰克奶酪"],
  [/^cheese, colby/i, "科尔比奶酪"],
  [/^cheese, edam/i, "埃丹奶酪"],
  [/^cheese, gruyere/i, "格鲁耶尔奶酪"],
  [/^cheese, havarti/i, "哈瓦蒂奶酪"],
  [/^cheese, muenster/i, "明斯特奶酪"],
  [/^cheese, romano/i, "罗马诺奶酪"],
  [/^cheese, american/i, "美式奶酪"],
  [/^cheese, pasteurized process, american/i, "美式再制奶酪"],
  [/^cheese, mexican/i, "墨西哥混合奶酪"],
  [/^cheese, mascarpone/i, "马斯卡彭奶酪"],
  [/^cheese, queso/i, "墨西哥鲜奶酪"],
  [/^butter, salted/i, "有盐黄油"],
  [/^butter, without salt/i, "无盐黄油"],
  [/^butter, whipped/i, "打发黄油"],
  [/^butter, light/i, "轻脂黄油"],
  [/^cream, fluid, heavy/i, "重奶油（淡奶油）"],
  [/^cream, fluid, light/i, "轻奶油"],
  [/^cream, half and half/i, "半脂淡奶油"],
  [/^cream, sour/i, "酸奶油"],
  [/^whey, sweet/i, "甜乳清"],
  [/^kefir/i, "开菲尔发酵乳"],

  // 谷物 / 麦片 / 面包 / 意面
  [/^oats/i, "燕麦"],
  [/^cereals, oats/i, "燕麦片"],
  [/^cereals ready-to-eat, granola/i, "烘焙燕麦脆"],
  [/^cereals ready-to-eat, corn flakes/i, "玉米片"],
  [/^cereals ready-to-eat, bran flakes/i, "麦麸谷物片"],
  [/^cereals ready-to-eat, puffed rice/i, "膨化米脆"],
  [/^cereals ready-to-eat, shredded wheat/i, "全麦丝麦片"],
  [/^rice, white, long-grain/i, "白长粒米"],
  [/^rice, white, medium-grain/i, "白中粒米"],
  [/^rice, white, short-grain/i, "白短粒米"],
  [/^rice, white, glutinous/i, "糯米"],
  [/^rice, brown, long-grain/i, "长粒糙米"],
  [/^rice, brown, medium-grain/i, "中粒糙米"],
  [/^rice, brown/i, "糙米"],
  [/^rice, wild/i, "野生黑米（菰米）"],
  [/^quinoa/i, "藜麦"],
  [/^barley, pearled/i, "去壳大麦仁"],
  [/^barley, hulled/i, "整粒大麦"],
  [/^buckwheat groats/i, "荞麦仁"],
  [/^buckwheat/i, "荞麦"],
  [/^bulgur/i, "布格麦（碎全麦）"],
  [/^couscous/i, "库斯库斯（北非小米）"],
  [/^millet/i, "小米"],
  [/^sorghum/i, "高粱米"],
  [/^amaranth/i, "苋籽"],
  [/^farro/i, "法罗小麦"],
  [/^spelt/i, "斯佩尔特小麦"],
  [/^teff/i, "苔麸"],
  [/^rye grain/i, "黑麦粒"],
  [/^wheat, hard/i, "硬质小麦"],
  [/^wheat, soft/i, "软质小麦"],
  [/^wheat, kamut/i, "卡姆小麦"],
  [/^wheat bran/i, "小麦麸皮"],
  [/^wheat germ/i, "小麦胚芽"],
  [/^wheat flour, whole-grain/i, "全麦面粉"],
  [/^wheat flour, white/i, "白小麦面粉"],
  [/^cornmeal/i, "玉米面"],
  [/^corn flour/i, "玉米粉"],
  [/^oat flour/i, "燕麦粉"],
  [/^rye flour/i, "黑麦粉"],
  [/^rice flour, brown/i, "糙米粉"],
  [/^rice flour, white/i, "白米粉"],
  [/^pasta, whole-wheat/i, "全麦意大利面"],
  [/^pasta, cooked/i, "意大利面"],
  [/^pasta, dry/i, "干意大利面"],
  [/^pasta, fresh-refrigerated/i, "鲜意大利面"],
  [/^pasta, gluten-free/i, "无麸质意大利面"],
  [/^spaghetti, whole-wheat/i, "全麦直意面"],
  [/^spaghetti/i, "意大利直面"],
  [/^macaroni/i, "通心粉"],
  [/^noodles, egg/i, "鸡蛋面"],
  [/^noodles, japanese, soba/i, "日式荞麦面"],
  [/^noodles, japanese, somen/i, "日式素面"],
  [/^noodles, rice/i, "米粉"],
  [/^bread, whole-wheat/i, "全麦面包"],
  [/^bread, white/i, "白面包"],
  [/^bread, rye/i, "黑麦面包"],
  [/^bread, pumpernickel/i, "黑裸麦面包"],
  [/^bread, french or vienna/i, "法棍面包"],
  [/^bread, italian/i, "意式面包"],
  [/^bread, multi-grain/i, "杂粮面包"],
  [/^bread, oat bran/i, "燕麦麸面包"],
  [/^bread, pita, whole-wheat/i, "全麦皮塔饼"],
  [/^bread, pita, white/i, "白皮塔饼"],
  [/^bread, cornbread/i, "玉米面包"],
  [/^bread, banana/i, "香蕉面包"],
  [/^bread, raisin/i, "葡萄干面包"],
  [/^bread, sourdough/i, "酸种面包"],
  [/^bread, naan/i, "印度烤馕"],
  [/^bagels, plain/i, "原味贝果"],
  [/^bagels, whole grain/i, "全麦贝果"],
  [/^bagels, cinnamon-raisin/i, "肉桂葡萄干贝果"],
  [/^bagels, oat bran/i, "燕麦麸贝果"],
  [/^english muffins, whole-wheat/i, "全麦英式松饼"],
  [/^english muffins, plain/i, "原味英式松饼"],
  [/^tortillas, ready-to-bake or -fry, flour/i, "小麦卷饼皮"],
  [/^tortillas, ready-to-bake or -fry, corn/i, "玉米卷饼皮"],
  [/^tortillas, whole wheat/i, "全麦卷饼皮"],
  [/^croissants, butter/i, "黄油可颂"],
  [/^muffins, blueberry/i, "蓝莓玛芬"],
  [/^muffins, oat bran/i, "燕麦麸玛芬"],
  [/^muffins, corn/i, "玉米玛芬"],
  [/^muffins, chocolate/i, "巧克力玛芬"],
  [/^crackers, whole-wheat/i, "全麦苏打饼干"],
  [/^crackers, saltines/i, "咸苏打饼干"],
  [/^crackers, rye/i, "黑麦脆饼"],
  [/^crackers, graham/i, "全麦格雷厄姆饼干"],
  [/^rice cakes, brown rice/i, "糙米膨化米饼"],

  // 豆类与植物蛋白
  [/^beans, black/i, "黑芸豆"],
  [/^beans, kidney, red/i, "红腰豆"],
  [/^beans, kidney, white/i, "白芸豆"],
  [/^beans, kidney/i, "芸豆"],
  [/^beans, pinto/i, "斑豆"],
  [/^beans, navy/i, "海军白豆"],
  [/^beans, great northern/i, "大白豆"],
  [/^beans, lima/i, "利马豆"],
  [/^beans, adzuki/i, "红小豆"],
  [/^beans, mung/i, "绿豆"],
  [/^beans, fava/i, "蚕豆"],
  [/^beans, garbanzo/i, "鹰嘴豆"],
  [/^chickpeas/i, "鹰嘴豆"],
  [/^lentils, pink or red/i, "红扁豆"],
  [/^lentils/i, "小扁豆"],
  [/^peas, split/i, "干豌豆瓣"],
  [/^peas, green/i, "青豌豆"],
  [/^soybeans, green/i, "青毛豆"],
  [/^soybeans, mature/i, "黄豆"],
  [/^edamame/i, "毛豆"],
  [/^tofu, firm/i, "老豆腐"],
  [/^tofu, extra firm/i, "超硬老豆腐"],
  [/^tofu, soft/i, "嫩豆腐"],
  [/^tofu, silken/i, "内酯绢豆腐"],
  [/^tofu, raw/i, "豆腐"],
  [/^tempeh/i, "天贝（发酵大豆饼）"],
  [/^natto/i, "纳豆"],
  [/^miso/i, "味噌"],
  [/^hummus/i, "鹰嘴豆泥"],
  [/^falafel/i, "鹰嘴豆丸（法拉费）"],
  [/^peanut butter, smooth/i, "顺滑花生酱"],
  [/^peanut butter, chunk/i, "颗粒花生酱"],
  [/^peanut butter/i, "花生酱"],
  [/^peanuts, all types/i, "花生"],
  [/^peanuts, spanish/i, "红衣花生"],
  [/^peanuts, valencia/i, "瓦伦西亚花生"],
  [/^peanuts, virginia/i, "弗吉尼亚花生"],
  [/^peanuts/i, "花生"],
  [/^soy protein isolate/i, "大豆分离蛋白粉"],
  [/^soy protein concentrate/i, "大豆浓缩蛋白"],
  [/^soy flour/i, "黄豆粉"],
  [/^lupins/i, "羽扇豆"],
  [/^cowpeas/i, "豇豆粒"],

  // 坚果与种子
  [/^nuts, almonds/i, "巴旦木（杏仁）"],
  [/^nuts, almond butter/i, "巴旦木酱"],
  [/^nuts, walnuts, english/i, "核桃仁"],
  [/^nuts, walnuts, black/i, "黑核桃仁"],
  [/^nuts, cashew nuts/i, "腰果"],
  [/^nuts, cashew butter/i, "腰果酱"],
  [/^nuts, pistachio nuts/i, "开心果"],
  [/^nuts, macadamia nuts/i, "夏威夷果"],
  [/^nuts, pecans/i, "碧根果"],
  [/^nuts, hazelnuts/i, "榛子"],
  [/^nuts, brazilnuts/i, "巴西坚果"],
  [/^nuts, pine nuts/i, "松子仁"],
  [/^nuts, chestnuts/i, "板栗"],
  [/^nuts, coconut meat/i, "椰子肉"],
  [/^nuts, coconut milk/i, "椰浆"],
  [/^nuts, coconut water/i, "椰子水"],
  [/^nuts, mixed nuts/i, "混合坚果"],
  [/^seeds, chia/i, "奇亚籽"],
  [/^seeds, flaxseed/i, "亚麻籽"],
  [/^seeds, hemp/i, "大麻籽仁"],
  [/^seeds, pumpkin and squash seed kernels/i, "南瓜子仁"],
  [/^seeds, sunflower seed kernels/i, "葵花籽仁"],
  [/^seeds, sesame seeds/i, "芝麻"],
  [/^seeds, sesame butter, tahini/i, "中东芝麻酱"],
  [/^seeds, poppy/i, "罂粟籽"],
  [/^seeds, lotus/i, "莲子"],
  [/^seeds, watermelon/i, "西瓜子仁"],

  // 蔬菜
  [/^broccoli, /i, "西兰花"],
  [/^broccolini/i, "西兰苔"],
  [/^cauliflower/i, "花菜"],
  [/^spinach/i, "菠菜"],
  [/^kale/i, "羽衣甘蓝"],
  [/^cabbage, red/i, "紫甘蓝"],
  [/^cabbage, savoy/i, "皱叶甘蓝"],
  [/^cabbage, chinese \(pak-choi\)/i, "小白菜（上海青）"],
  [/^cabbage, chinese \(pe-tsai\)/i, "大白菜"],
  [/^cabbage/i, "卷心菜（包菜）"],
  [/^brussels sprouts/i, "孢子甘蓝"],
  [/^asparagus/i, "芦笋"],
  [/^carrots, baby/i, "水果小胡萝卜"],
  [/^carrots/i, "胡萝卜"],
  [/^tomatoes, red, ripe/i, "西红柿"],
  [/^tomatoes, grape/i, "圣女果（葡萄番茄）"],
  [/^tomatoes, roma/i, "罗马番茄"],
  [/^tomatoes, green/i, "青番茄"],
  [/^tomatoes, sun-dried/i, "晒干番茄"],
  [/^tomatoes, orange/i, "黄番茄"],
  [/^tomatoes/i, "番茄"],
  [/^cucumber, with peel/i, "带皮黄瓜"],
  [/^cucumber, peeled/i, "去皮黄瓜"],
  [/^cucumber/i, "黄瓜"],
  [/^lettuce, cos or romaine/i, "罗马生菜"],
  [/^lettuce, iceberg/i, "结球生菜"],
  [/^lettuce, green leaf/i, "绿叶生菜"],
  [/^lettuce, red leaf/i, "红叶生菜"],
  [/^lettuce, butterhead/i, "奶油生菜"],
  [/^arugula/i, "芝麻菜"],
  [/^watercress/i, "西洋菜"],
  [/^chard, swiss/i, "瑞士甜菜"],
  [/^collards/i, "宽叶羽衣甘蓝"],
  [/^mustard greens/i, "芥菜叶"],
  [/^turnip greens/i, "芜菁叶"],
  [/^beet greens/i, "甜菜叶"],
  [/^endive/i, "苦苣"],
  [/^chicory greens/i, "菊苣叶"],
  [/^celery/i, "西芹"],
  [/^peppers, sweet, red/i, "红甜椒"],
  [/^peppers, sweet, yellow/i, "黄甜椒"],
  [/^peppers, sweet, green/i, "青甜椒"],
  [/^peppers, sweet, orange/i, "橙甜椒"],
  [/^peppers, jalapeno/i, "墨西哥青辣椒"],
  [/^peppers, hot chili/i, "辣椒"],
  [/^onions, red/i, "紫洋葱"],
  [/^onions, yellow/i, "黄洋葱"],
  [/^onions, white/i, "白洋葱"],
  [/^onions, sweet/i, "甜洋葱"],
  [/^onions, spring or scallions/i, "小葱"],
  [/^onions/i, "洋葱"],
  [/^shallots/i, "红葱头"],
  [/^leeks/i, "大葱（韭葱）"],
  [/^garlic/i, "大蒜"],
  [/^ginger root/i, "生姜"],
  [/^potatoes, russet/i, "褐皮土豆"],
  [/^potatoes, red/i, "红皮土豆"],
  [/^potatoes, white/i, "白皮土豆"],
  [/^potatoes, gold/i, "黄心土豆"],
  [/^potatoes, mashed/i, "土豆泥"],
  [/^potatoes, french fried/i, "炸薯条"],
  [/^potatoes/i, "土豆"],
  [/^sweet potato/i, "红薯"],
  [/^yam/i, "山药"],
  [/^taro/i, "芋头"],
  [/^cassava/i, "木薯"],
  [/^corn, sweet, yellow/i, "黄甜玉米"],
  [/^corn, sweet, white/i, "白甜玉米"],
  [/^corn, sweet/i, "甜玉米"],
  [/^pumpkin/i, "南瓜"],
  [/^squash, winter, butternut/i, "奶油南瓜"],
  [/^squash, winter, acorn/i, "橡果南瓜"],
  [/^squash, winter, spaghetti/i, "金丝南瓜"],
  [/^squash, winter, hubbard/i, "哈伯德南瓜"],
  [/^squash, summer, zucchini/i, "西葫芦"],
  [/^squash, summer, crookneck/i, "黄皮西葫芦"],
  [/^squash, summer/i, "嫩西葫芦"],
  [/^eggplant/i, "茄子"],
  [/^beans, snap, green/i, "四季豆"],
  [/^beans, snap, yellow/i, "黄豆角"],
  [/^peas, edible-podded/i, "荷兰豆"],
  [/^okra/i, "秋葵"],
  [/^artichokes/i, "洋蓟"],
  [/^beets/i, "甜菜根"],
  [/^radishes/i, "小萝卜"],
  [/^turnips/i, "芜菁"],
  [/^rutabagas/i, "芜菁甘蓝"],
  [/^parsnips/i, "欧洲防风根"],
  [/^jicama/i, "豆薯（凉薯）"],
  [/^celeriac/i, "块根芹"],
  [/^fennel, bulb/i, "球茎茴香"],
  [/^kohlrabi/i, "苤蓝"],
  [/^bamboo shoots/i, "竹笋"],
  [/^lotus root/i, "莲藕"],
  [/^waterchestnuts/i, "荸荠（马蹄）"],
  [/^alfalfa seeds, sprouted/i, "苜蓿芽"],
  [/^mung beans, mature seeds, sprouted/i, "绿豆芽"],
  [/^soybeans, mature seeds, sprouted/i, "黄豆芽"],
  [/^mushrooms, white/i, "白口蘑"],
  [/^mushrooms, brown, italian, or crimini/i, "棕口蘑"],
  [/^mushrooms, portabella/i, "大褐菇（波特贝拉）"],
  [/^mushrooms, shiitake/i, "香菇"],
  [/^mushrooms, oyster/i, "平菇"],
  [/^mushrooms, enoki/i, "金针菇"],
  [/^mushrooms, maitake/i, "灰树花（舞茸）"],
  [/^mushrooms, chanterelle/i, "鸡油菌"],
  [/^mushrooms, morel/i, "羊肚菌"],
  [/^mushrooms/i, "蘑菇"],
  [/^seaweed, kelp/i, "海带"],
  [/^seaweed, wakame/i, "裙带菜"],
  [/^seaweed, laver/i, "紫菜"],
  [/^seaweed, spirulina/i, "螺旋藻"],
  [/^pickles, cucumber/i, "酸黄瓜"],
  [/^sauerkraut/i, "德式酸菜"],
  [/^kimchi/i, "韩式泡菜"],
  [/^olives, ripe/i, "黑橄榄"],
  [/^olives, pickled/i, "腌绿橄榄"],

  // 水果
  [/^apples, raw, fuji/i, "红富士苹果"],
  [/^apples, raw, gala/i, "嘎啦苹果"],
  [/^apples, raw, granny smith/i, "青苹果"],
  [/^apples, raw, honeycrisp/i, "蜜脆苹果"],
  [/^apples, raw, red delicious/i, "蛇果"],
  [/^apples/i, "苹果"],
  [/^applesauce/i, "苹果泥"],
  [/^bananas/i, "香蕉"],
  [/^plantains/i, "大蕉（煮食蕉）"],
  [/^oranges, raw, navels/i, "脐橙"],
  [/^oranges, raw, valencias/i, "瓦伦西亚甜橙"],
  [/^oranges/i, "橙子"],
  [/^tangerines/i, "橘子"],
  [/^clementines/i, "克莱门氏小柑橘"],
  [/^grapefruit, raw, pink and red/i, "红西柚"],
  [/^grapefruit, raw, white/i, "白西柚"],
  [/^grapefruit/i, "西柚"],
  [/^pummelo/i, "柚子"],
  [/^lemons/i, "柠檬"],
  [/^limes/i, "青柠"],
  [/^pears, raw, bartlett/i, "巴特利特梨"],
  [/^pears, raw, bosc/i, "博斯克梨"],
  [/^pears, raw, anjou/i, "安茹梨"],
  [/^pears, asian/i, "亚洲雪梨"],
  [/^pears/i, "梨"],
  [/^peaches, yellow/i, "黄桃"],
  [/^peaches, white/i, "水蜜桃"],
  [/^peaches/i, "桃子"],
  [/^nectarines/i, "油桃"],
  [/^apricots/i, "杏"],
  [/^plums/i, "李子"],
  [/^prunes/i, "西梅干"],
  [/^cherries, sweet/i, "甜樱桃（车厘子）"],
  [/^cherries, sour/i, "酸樱桃"],
  [/^grapes, red or green/i, "葡萄"],
  [/^grapes, muscadine/i, "圆叶葡萄"],
  [/^grapes/i, "葡萄"],
  [/^raisins, dark/i, "黑葡萄干"],
  [/^raisins, golden/i, "金葡萄干"],
  [/^raisins/i, "葡萄干"],
  [/^strawberries/i, "草莓"],
  [/^blueberries/i, "蓝莓"],
  [/^raspberries/i, "树莓"],
  [/^blackberries/i, "黑莓"],
  [/^cranberries/i, "蔓越莓"],
  [/^gooseberries/i, "醋栗"],
  [/^currants/i, "黑加仑"],
  [/^mulberries/i, "桑葚"],
  [/^watermelon/i, "西瓜"],
  [/^melons, cantaloupe/i, "哈密瓜"],
  [/^melons, honeydew/i, "白兰蜜瓜"],
  [/^melons, casaba/i, "冬甜瓜"],
  [/^mangos/i, "芒果"],
  [/^pineapple/i, "菠萝"],
  [/^papayas/i, "木瓜"],
  [/^kiwifruit, green/i, "绿心奇异果"],
  [/^kiwifruit, gold/i, "金心奇异果"],
  [/^kiwifruit/i, "猕猴桃"],
  [/^avocados/i, "牛油果"],
  [/^pomegranates/i, "石榴"],
  [/^figs/i, "无花果"],
  [/^dates, medjool/i, "帝王椰枣"],
  [/^dates, deglet noor/i, "德格莱特椰枣"],
  [/^persimmons/i, "柿子"],
  [/^guavas/i, "番石榴"],
  [/^litchis/i, "荔枝"],
  [/^longans/i, "龙眼"],
  [/^passion-fruit/i, "百香果"],
  [/^carambola/i, "杨桃"],
  [/^durian/i, "榴莲"],
  [/^jackfruit/i, "菠萝蜜"],
  [/^kumquats/i, "金桔"],
  [/^rambutan/i, "红毛丹"],
  [/^tamarinds/i, "酸角"],
  [/^jujube/i, "红枣"],
  [/^orange juice/i, "橙汁"],
  [/^apple juice/i, "苹果汁"],
  [/^grape juice/i, "葡萄汁"],
  [/^grapefruit juice/i, "西柚汁"],
  [/^pineapple juice/i, "菠萝汁"],
  [/^cranberry juice/i, "蔓越莓汁"],
  [/^pomegranate juice/i, "石榴汁"],
  [/^tomato juice/i, "番茄汁"],
  [/^carrot juice/i, "胡萝卜汁"],

  // 油脂 / 酱料 / 饮品 / 零食
  [/^oil, olive/i, "橄榄油"],
  [/^oil, canola/i, "低芥酸菜籽油"],
  [/^oil, coconut/i, "椰子油"],
  [/^oil, avocado/i, "牛油果油"],
  [/^oil, peanut/i, "花生油"],
  [/^oil, sesame/i, "芝麻油"],
  [/^oil, soybean/i, "大豆油"],
  [/^oil, sunflower/i, "葵花籽油"],
  [/^oil, corn/i, "玉米油"],
  [/^oil, flaxseed/i, "亚麻籽油"],
  [/^oil, walnut/i, "核桃油"],
  [/^oil, safflower/i, "红花籽油"],
  [/^oil, grapeseed/i, "葡萄籽油"],
  [/^oil, almond/i, "杏仁油"],
  [/^oil, rice bran/i, "米糠油"],
  [/^oil, palm/i, "棕榈油"],
  [/^lard/i, "猪油"],
  [/^ghee/i, "酥油（澄清黄油）"],
  [/^salad dressing, caesar/i, "凯撒沙拉酱"],
  [/^salad dressing, ranch/i, "田园沙拉酱"],
  [/^salad dressing, italian/i, "意式油醋沙拉酱"],
  [/^salad dressing, thousand island/i, "千岛酱"],
  [/^salad dressing, blue or roquefort/i, "蓝纹奶酪沙拉酱"],
  [/^salad dressing, french/i, "法式沙拉酱"],
  [/^salad dressing, honey mustard/i, "蜂蜜芥末酱"],
  [/^salad dressing, mayonnaise/i, "蛋黄酱"],
  [/^sauce, salsa/i, "墨西哥莎莎酱"],
  [/^sauce, pasta, spaghetti/i, "意面番茄酱"],
  [/^sauce, barbecue/i, "烧烤酱"],
  [/^sauce, teriyaki/i, "照烧酱"],
  [/^sauce, soy/i, "酱油"],
  [/^sauce, worcestershire/i, "伍斯特辣酱油"],
  [/^sauce, oyster/i, "蚝油"],
  [/^sauce, fish/i, "鱼露"],
  [/^sauce, hoisin/i, "海鲜酱"],
  [/^sauce, pesto/i, "意式青酱"],
  [/^catsup/i, "番茄沙司"],
  [/^mustard, prepared, yellow/i, "黄芥末酱"],
  [/^mustard, prepared, dijon/i, "第戎芥末酱"],
  [/^vinegar, balsamic/i, "意大利黑醋"],
  [/^vinegar, cider/i, "苹果醋"],
  [/^vinegar, red wine/i, "红酒醋"],
  [/^honey/i, "蜂蜜"],
  [/^syrups, maple/i, "枫糖浆"],
  [/^molasses/i, "黑糖蜜"],
  [/^cocoa, dry powder/i, "纯可可粉"],
  [/^chocolate, dark, 70-85%/i, "黑巧克力（70-85%）"],
  [/^chocolate, dark, 60-69%/i, "黑巧克力（60-69%）"],
  [/^chocolate, dark, 45-59%/i, "半甜黑巧克力"],
  [/^candies, milk chocolate/i, "牛奶巧克力"],
  [/^candies, white chocolate/i, "白巧克力"],
  [/^ice creams, vanilla/i, "香草冰淇淋"],
  [/^ice creams, chocolate/i, "巧克力冰淇淋"],
  [/^ice creams, strawberry/i, "草莓冰淇淋"],
  [/^beverages, coffee, brewed/i, "现煮黑咖啡"],
  [/^beverages, coffee, espresso/i, "意式浓缩咖啡"],
  [/^beverages, tea, green, brewed/i, "绿茶"],
  [/^beverages, tea, black, brewed/i, "红茶"],
  [/^beverages, tea, oolong/i, "乌龙茶"],
  [/^beverages, whey protein/i, "乳清蛋白饮品"],
  [/^beverages, protein powder whey/i, "乳清蛋白粉"],
  [/^beverages, protein powder soy/i, "大豆蛋白粉"],
  [/^beverages, almond milk/i, "巴旦木奶"],
  [/^beverages, soy milk/i, "豆奶"],
  [/^beverages, coconut milk/i, "椰奶饮品"],
  [/^beverages, rice milk/i, "米浆饮品"],
  [/^beverages, chocolate/i, "巧克力饮品"],
  [/^beverages, carbonated, cola/i, "可乐"],
  [/^beverages, alcoholic, beer, light/i, "低度淡啤"],
  [/^beverages, alcoholic, beer, regular/i, "普通啤酒"],
  [/^beverages, alcoholic, wine, table, red/i, "干红葡萄酒"],
  [/^beverages, alcoholic, wine, table, white/i, "干白葡萄酒"],
  [/^snacks, popcorn, air-popped/i, "无油空气爆米花"],
  [/^snacks, popcorn, oil-popped/i, "油爆米花"],
  [/^snacks, potato chips/i, "薯片"],
  [/^snacks, tortilla chips/i, "玉米片（墨西哥脆片）"],
  [/^snacks, pretzels/i, "蝴蝶脆饼"],
  [/^snacks, trail mix/i, "坚果果干混合零食"],
  [/^snacks, granola bars/i, "燕麦能量棒"],
  [/^snacks, beef jerky/i, "牛肉干"],
  [/^snacks, pork skins/i, "脆炸猪皮"],
  [/^frankfurter, beef/i, "牛肉热狗肠"],
  [/^frankfurter, chicken/i, "鸡肉热狗肠"],
  [/^frankfurter, turkey/i, "火鸡热狗肠"],
  [/^frankfurter, pork/i, "猪肉热狗肠"],
  [/^sausage, italian, pork/i, "意式猪肉香肠"],
  [/^sausage, italian, turkey/i, "意式火鸡香肠"],
  [/^sausage, pork/i, "猪肉香肠"],
  [/^sausage, turkey/i, "火鸡香肠"],
  [/^sausage, chicken/i, "鸡肉香肠"],
  [/^sausage, beef/i, "牛肉香肠"],
  [/^salami/i, "萨拉米香肠"],
  [/^pepperoni/i, "意式辣香肠"],
  [/^chorizo/i, "西班牙辣肠"],
  [/^bologna/i, "博洛尼亚香肠"],
  [/^pastrami/i, "烟熏牛肉片"],
  [/^prosciutto/i, "帕尔马火腿"],
];

function extractModifiers(desc) {
  const d = desc.toLowerCase();
  const mods = [];

  // 去皮/带皮/瘦肉率
  if (d.includes("meat only") || d.includes("skinless") || d.includes("without skin")) mods.push("去皮");
  else if (d.includes("meat and skin") || d.includes("with skin")) mods.push("带皮");

  if (d.includes("separable lean only")) mods.push("纯瘦");
  else if (d.includes("separable lean and fat")) mods.push("带肥瘦");

  if (d.includes("select")) mods.push("精选级");
  else if (d.includes("choice")) mods.push("特选级");
  else if (d.includes("prime")) mods.push("极佳级");

  // 脱脂/低脂/减糖/无盐
  if (d.includes("fat free") || d.includes("nonfat") || d.includes("skim")) mods.push("脱脂");
  else if (d.includes("reduced fat") || d.includes("lowfat") || d.includes("low-fat") || d.includes("low fat") || d.includes("2% milkfat") || d.includes("1% milkfat")) mods.push("低脂");

  if (d.includes("unsweetened") || d.includes("without added sugar") || d.includes("no sugar added")) mods.push("无糖");
  else if (d.includes("sweetened")) mods.push("含糖");

  if (d.includes("without salt") || d.includes("no salt added") || d.includes("unsalted") || d.includes("low sodium")) mods.push("无盐");
  else if (d.includes("with salt") || d.includes("salted")) mods.push("含盐");

  // 加工/烹调状态
  if (d.includes("raw")) mods.push("生");
  else if (d.includes("roasted") || d.includes("baked")) mods.push("烤");
  else if (d.includes("grilled") || d.includes("broiled")) mods.push("炙烤");
  else if (d.includes("braised") || d.includes("stewed") || d.includes("simmered")) mods.push("炖/焖");
  else if (d.includes("boiled") || d.includes("poached")) mods.push("水煮");
  else if (d.includes("steamed")) mods.push("清蒸");
  else if (d.includes("pan-fried") || d.includes("pan-browned") || d.includes("sauteed")) mods.push("煎");
  else if (d.includes("deep-fried") || d.includes("fried")) mods.push("炸");
  else if (d.includes("smoked")) mods.push("烟熏");
  else if (d.includes("canned")) mods.push("罐头");
  else if (d.includes("frozen")) mods.push("冷冻");
  else if (d.includes("dried") || d.includes("dehydrated")) mods.push("干");
  else if (d.includes("cooked")) mods.push("熟");

  if (d.includes("dry heat")) {
    if (!mods.includes("烤") && !mods.includes("炙烤") && !mods.includes("煎")) mods.push("干烤");
  } else if (d.includes("moist heat")) {
    if (!mods.includes("炖/焖") && !mods.includes("水煮") && !mods.includes("清蒸")) mods.push("湿炖");
  }

  if (d.includes("boneless")) mods.push("无骨");
  if (d.includes("enriched")) mods.push("营养强化");
  if (d.includes("drained")) mods.push("沥干");
  if (d.includes("instant")) mods.push("即食");
  if (d.includes("regular")) mods.push("常规");
  if (d.includes("whole grain") || d.includes("whole-grain")) mods.push("全谷物");
  if (d.includes("chopped")) mods.push("切碎");
  if (d.includes("sliced")) mods.push("切片");
  if (d.includes("grated") || d.includes("shredded")) mods.push("碎");
  if (d.includes("crumbles") || d.includes("patty")) mods.push("肉饼");
  if (d.includes("rotisserie")) mods.push("旋转烤");
  if (d.includes("marinated")) mods.push("腌制");
  if (d.includes("breaded") || d.includes("battered")) mods.push("裹粉");

  // 过滤冗余，最多保留 3 个核心修饰词
  const uniq = [...new Set(mods)];
  return uniq.slice(0, 3);
}

function translateUSDADesc(desc) {
  for (const [re, target] of BASE_SUBJECT_MAP) {
    const m = desc.match(re);
    if (m) {
      const rawBase = typeof target === "function" ? target(m) : target;
      const mods = extractModifiers(desc);
      // 去掉 rawBase 里已经包含的修饰词
      const filteredMods = mods.filter((x) => !rawBase.includes(x));
      if (filteredMods.length === 0) return rawBase;
      // 若 rawBase 自带括号（如 "牛霖（膝圆肉）"），避免出现双括号，取主名拼接修饰词
      const cleanBase = rawBase.replace(/（[^）]*）/g, "").trim();
      return `${cleanBase}（${filteredMods.join("，")}）`;
    }
  }
  return null;
}

function loadUSDADataset(dir, dataType) {
  const foods = loadCSV(path.join(dir, "food.csv")).filter((r) => r.data_type === dataType);
  const idSet = new Set(foods.map((r) => r.fdc_id));
  const nutrients = new Map();
  const lines = fs.readFileSync(path.join(dir, "food_nutrient.csv"), "utf8").split(/\r?\n/);
  const hdr = parseCSVLine(lines[0]);
  const idxFdc = hdr.indexOf("fdc_id");
  const idxN = hdr.indexOf("nutrient_id");
  const idxAmt = hdr.indexOf("amount");
  const want = new Set(["1008", "2047", "2048", "1003", "1004", "1005", "1093"]);
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l) continue;
    const cols = parseCSVLine(l);
    const fid = cols[idxFdc];
    if (!idSet.has(fid)) continue;
    const nid = cols[idxN];
    if (!want.has(nid)) continue;
    const amt = parseFloat(cols[idxAmt]);
    if (!Number.isFinite(amt)) continue;
    let m = nutrients.get(fid);
    if (!m) {
      m = {};
      nutrients.set(fid, m);
    }
    m[nid] = amt;
  }

  // 加载常见 portion（可选）
  const portions = new Map();
  const portionPath = path.join(dir, "food_portion.csv");
  if (fs.existsSync(portionPath)) {
    const plines = fs.readFileSync(portionPath, "utf8").split(/\r?\n/);
    const phdr = parseCSVLine(plines[0]);
    const pFdc = phdr.indexOf("fdc_id");
    const pDesc = phdr.indexOf("portion_description");
    const pMod = phdr.indexOf("modifier");
    const pGram = phdr.indexOf("gram_weight");
    const pAmt = phdr.indexOf("amount");
    for (let i = 1; i < plines.length; i++) {
      const l = plines[i];
      if (!l) continue;
      const cols = parseCSVLine(l);
      const fid = cols[pFdc];
      if (!idSet.has(fid) || portions.has(fid)) continue;
      const gw = parseFloat(cols[pGram]);
      const amt = parseFloat(cols[pAmt]);
      if (!Number.isFinite(gw) || gw < 5 || gw > 600) continue;
      if (Number.isFinite(amt) && Math.abs(amt - 1) > 0.05) continue;
      const raw = `${cols[pDesc] || ""} ${cols[pMod] || ""}`.toLowerCase();
      let unit = null;
      if (raw.includes("cup")) unit = "杯";
      else if (raw.includes("tbsp") || raw.includes("tablespoon")) unit = "勺";
      else if (raw.includes("slice")) unit = "片";
      else if (raw.includes("medium") || raw.includes("large") || raw.includes("each") || raw.includes("whole") || raw.includes("fruit")) unit = "个";
      else if (raw.includes("breast") || raw.includes("fillet") || raw.includes("steak") || raw.includes("patty") || raw.includes("piece")) unit = "块";
      else if (raw.includes("bar") || raw.includes("link") || raw.includes("stick")) unit = "根";
      else if (raw.includes("can")) unit = "罐";
      else if (raw.includes("serving")) unit = "份";
      if (unit) portions.set(fid, { unit, unitGrams: Math.round(gw) });
    }
  }

  // 排除婴儿食品、原住民冷门食品、质控材料
  const excludedCats = new Set(["3", "24", "26", "27"]);

  const out = [];
  for (const f of foods) {
    if (excludedCats.has(f.food_category_id)) continue;
    const m = nutrients.get(f.fdc_id);
    if (!m) continue;
    const kcal = m["1008"] ?? m["2047"] ?? m["2048"];
    const protein = m["1003"];
    const fat = m["1004"];
    const carb = m["1005"];
    if (!Number.isFinite(kcal) || !Number.isFinite(protein) || !Number.isFinite(fat) || !Number.isFinite(carb)) continue;
    if (kcal < 0 || kcal > 905 || protein < 0 || protein > 100 || fat < 0 || fat > 100 || carb < 0 || carb > 100) continue;
    const sodium = Number.isFinite(m["1093"]) ? Math.round(m["1093"]) : null;
    const p = portions.get(f.fdc_id);
    out.push({
      fdc_id: f.fdc_id,
      desc: f.description,
      catId: f.food_category_id,
      kcal: Math.round(kcal),
      protein: round1(protein),
      fat: round1(fat),
      carb: round1(carb),
      sodium,
      unit: p?.unit ?? null,
      unitGrams: p?.unitGrams ?? null,
    });
  }
  return out;
}

function normKey(name) {
  return name.replace(/[（）()，,\s·・/]/g, "").toLowerCase();
}

function main() {
  const cnPath = path.join(ROOT, "data/foods-cn.csv");
  const cnRows = loadCSV(cnPath);

  const items = [];
  const usedNames = new Set();
  const usedNorm = new Set();

  // 1. 加载中餐常用食物（优先保留）
  let cnSeq = 0;
  for (const r of cnRows) {
    const name = r.name.trim();
    if (!name || usedNames.has(name)) continue;
    const kcal = Math.round(parseFloat(r.kcal));
    const protein = round1(parseFloat(r.protein));
    const fat = round1(parseFloat(r.fat));
    const carb = round1(parseFloat(r.carb));
    const sodium = r.sodium !== "" ? round1(parseFloat(r.sodium)) : null;
    const unit = r.unit?.trim() || null;
    const unitGrams = r.unitGrams !== "" ? Math.round(parseFloat(r.unitGrams)) : null;
    const alias = (r.alias || "").split("|").map((s) => s.trim()).filter(Boolean);
    const en = r.en?.trim() || "";

    cnSeq++;
    const obj = {
      id: `cn-${String(cnSeq).padStart(4, "0")}`,
      name,
      ...(alias.length ? { alias } : {}),
      ...(en ? { en } : {}),
      kcal,
      protein,
      fat,
      carb,
      ...(sodium !== null && Number.isFinite(sodium) ? { sodium } : {}),
      ...(unit && unitGrams ? { unit, unitGrams } : {}),
      src: "cn",
    };
    items.push(obj);
    usedNames.add(name);
    usedNorm.add(normKey(name));
  }
  console.log(`Loaded CN foods: ${items.length}`);

  // 2. 加载 USDA Foundation Foods + SR Legacy
  const cacheDir = path.join(ROOT, ".cache-usda");
  const fDir = findDirWith(path.join(cacheDir, "foundation2"), "food.csv")
    || findDirWith(path.join(cacheDir, "foundation"), "food.csv");
  const sDir = findDirWith(path.join(cacheDir, "sr_legacy"), "food.csv");

  if (!fDir || !sDir) {
    console.error("Missing USDA CSV datasets in .cache-usda/ (need foundation + sr_legacy).");
    process.exit(1);
  }

  const fList = loadUSDADataset(fDir, "foundation_food");
  const sList = loadUSDADataset(sDir, "sr_legacy_food");
  console.log(`USDA raw valid: Foundation=${fList.length}, SR Legacy=${sList.length}`);

  // 合并 Foundation 优先于 SR Legacy
  const allUSDA = [...fList, ...sList];
  const usdaMapRows = ["fdc_id,name,en,kcal,protein,fat,carb,sodium,unit,unitGrams"];

  let usdaCount = 0;
  const TARGET_USDA = 1200;
  // 按类别控制配额，避免某单一肉类切块占满
  const catQuota = {
    "1": 160,  // Dairy & Egg
    "4": 50,   // Fats & Oils
    "5": 160,  // Poultry
    "6": 60,   // Soups/Sauces
    "7": 60,   // Sausages
    "8": 50,   // Breakfast Cereals
    "9": 180,  // Fruits
    "10": 130, // Pork
    "11": 240, // Vegetables
    "12": 80,  // Nuts & Seeds
    "13": 180, // Beef
    "14": 60,  // Beverages
    "15": 150, // Fish & Shellfish
    "16": 120, // Legumes
    "17": 80,  // Lamb/Veal/Game
    "18": 90,  // Baked
    "19": 40,  // Sweets
    "20": 90,  // Cereal Grains & Pasta
    "23": 40,  // Snacks
  };
  const catUsed = {};

  for (const row of allUSDA) {
    if (usdaCount >= TARGET_USDA) break;
    // 跳过太长或含品牌全大写特征的条目
    if (row.desc.length > 110) continue;
    if (/fast foods|mcdonald|burger king|wendy|kfc|taco bell|domino|pizza hut|papa john|subway|kellogg|general mills|post,|nabisco|campbell|kraft|oscar mayer|hormel|tyson|jimmy dean/i.test(row.desc)) continue;

    const zh = translateUSDADesc(row.desc);
    if (!zh) continue;
    // 确保中文名里没有漏翻的英文单词（允许 T骨牛排 中的单独 T）
    if (/[a-zA-Z]{2,}/.test(zh)) continue;

    const nk = normKey(zh);
    if (usedNames.has(zh) || usedNorm.has(nk)) continue;

    const quota = catQuota[row.catId] ?? 40;
    if ((catUsed[row.catId] || 0) >= quota) continue;

    // 宏量一致性快速过滤极端异常
    const est = row.protein * 4 + row.carb * 4 + row.fat * 9;
    if (row.kcal > 40 && Math.abs(est - row.kcal) / row.kcal > 0.35 && row.catId !== "14") {
      continue;
    }

    usdaCount++;
    catUsed[row.catId] = (catUsed[row.catId] || 0) + 1;
    usedNames.add(zh);
    usedNorm.add(nk);

    // 提取英文核心别名便于英文/中文搜索
    const shortEn = row.desc.split(",").slice(0, 2).join(", ").trim();
    const alias = [];
    if (shortEn && shortEn.toLowerCase() !== row.desc.toLowerCase()) alias.push(shortEn);

    items.push({
      id: `usda-${row.fdc_id}`,
      name: zh,
      ...(alias.length ? { alias } : {}),
      en: row.desc,
      kcal: row.kcal,
      protein: row.protein,
      fat: row.fat,
      carb: row.carb,
      ...(row.sodium !== null ? { sodium: row.sodium } : {}),
      ...(row.unit && row.unitGrams ? { unit: row.unit, unitGrams: row.unitGrams } : {}),
      src: "usda",
    });

    const esc = (v) => {
      const s = v === null || v === undefined ? "" : String(v);
      return s.includes(",") || s.includes('"') ? `"${s.replace(/"/g, '""')}"` : s;
    };
    usdaMapRows.push([row.fdc_id, zh, row.desc, row.kcal, row.protein, row.fat, row.carb, row.sodium ?? "", row.unit ?? "", row.unitGrams ?? ""].map(esc).join(","));
  }

  console.log(`Selected USDA foods: ${usdaCount}`);
  console.log("USDA by category:", catUsed);
  console.log(`Total foods: ${items.length}`);

  // 3. 终检
  const idSet = new Set();
  let mismatchCount = 0;
  for (const it of items) {
    if (idSet.has(it.id)) throw new Error(`Duplicate id: ${it.id}`);
    idSet.add(it.id);
    if (it.kcal < 0 || it.kcal > 905) throw new Error(`Invalid kcal: ${it.id} ${it.name} ${it.kcal}`);
    if (it.protein < 0 || it.protein > 100 || it.fat < 0 || it.fat > 100 || it.carb < 0 || it.carb > 100) {
      throw new Error(`Invalid macro: ${it.id} ${it.name}`);
    }
    const est = it.protein * 4 + it.carb * 4 + it.fat * 9;
    if (it.kcal > 40 && Math.abs(est - it.kcal) / it.kcal > 0.35) {
      console.warn(`[CHECK >35%] ${it.id} ${it.name}: kcal=${it.kcal}, est=${est.toFixed(1)}`);
      mismatchCount++;
    }
  }
  console.log(`Integrity check passed (unique IDs=${idSet.size}, macro >35% warnings=${mismatchCount})`);

  // 4. 输出文件
  const outDir = path.join(ROOT, "public/foods");
  fs.mkdirSync(outDir, { recursive: true });
  const foodsJson = JSON.stringify(items);
  fs.writeFileSync(path.join(outDir, "foods.json"), foodsJson, "utf8");

  const verPath = path.join(outDir, "version.json");
  let nextVer = 1;
  if (fs.existsSync(verPath) && !process.argv.includes("--keep-version")) {
    try {
      const prev = JSON.parse(fs.readFileSync(verPath, "utf8"));
      if (typeof prev.version === "number") nextVer = prev.version + 1;
    } catch {}
  }
  const today = new Date().toISOString().slice(0, 10);
  const verObj = { version: nextVer, count: items.length, updated: today };
  fs.writeFileSync(verPath, JSON.stringify(verObj) + "\n", "utf8");

  // 保存选中的 USDA 映射记录供审阅
  fs.writeFileSync(path.join(ROOT, "data/foods-usda-selected.csv"), usdaMapRows.join("\n") + "\n", "utf8");

  const sizeKB = (Buffer.byteLength(foodsJson, "utf8") / 1024).toFixed(1);
  console.log(`Wrote public/foods/foods.json (${sizeKB} KB, ${items.length} items) & version.json (v${nextVer})`);
}

main();
