import fs from 'node:fs';
import path from 'node:path';
import https from 'node:https';
import zlib from 'node:zlib';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_FILE = path.resolve(__dirname, '../resources/dictionaries/kanjivg-bundle.json.gz');
const KANJIVG_URL =
  'https://github.com/KanjiVG/kanjivg/releases/download/r20220427/kanjivg-20220427.xml.gz';
const UNIHAN_URL = 'https://www.unicode.org/Public/UCD/latest/ucd/Unihan.zip';

// Famously confusable Kanji pairs/groups (boosted alongside structural KanjiVG component similarity)
const CURATED_CONFUSABLES = [
  ['未', '末', '来', '本', '木'],
  ['土', '士', '王', '玉', '主'],
  ['日', '曰', '目', '白', '自', '百'],
  ['人', '入', '八', '大', '太', '犬', '天', '夫'],
  ['右', '石', '左', '友', '有'],
  ['午', '牛', '千', '干', '平', '年'],
  ['己', '已', '巳', '記', '起', '紀'],
  ['待', '持', '特', '時', '侍', '詩', '寺'],
  ['間', '問', '聞', '開', '閉', '関'],
  ['鳥', '烏', '鳴', '島', '馬'],
  ['微', '徴', '徹', '撤'],
  ['縁', '緑', '録', '線', '綿'],
  ['晴', '清', '精', '請', '情', '静', '青'],
  ['体', '休', '林', '森', '本'],
  ['買', '売', '読', '続'],
  ['銀', '根', '限', '眼', '退', '良'],
  ['議', '義', '儀', '犠', '識', '職', '織'],
  ['功', '効', '助', '励', '勤', '動', '働'],
  ['官', '管', '館', '宮', '営', '覚'],
  ['変', '恋', '湾', '赤'],
  ['折', '析', '祈', '近', '新', '聴'],
  ['氷', '永', '水', '泳', '求'],
  ['力', '刀', '刃', '万', '方'],
  ['貝', '見', '員', '負', '貨', '貸', '賃'],
  ['茶', '菜', '薬', '葉', '落', '草'],
  ['使', '便', '健', '建', '律', '筆'],
  ['候', '侯', '決', '快', '塊'],
  ['準', '雑', '離', '難', '誰', '推', '進'],
  ['壁', '癖', '避', '複', '腹', '復'],
  ['師', '帥', '帰', '帯', '常', '席'],
];

function downloadBuffer(url) {
  return new Promise((resolve, reject) => {
    const req = https.get(url, { headers: { 'User-Agent': 'Ttsu-Grammar-Reader/1.4' } }, (res) => {
      if (res.statusCode && res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        downloadBuffer(res.headers.location).then(resolve).catch(reject);
        return;
      }
      if (res.statusCode !== 200) {
        reject(new Error(`HTTP ${res.statusCode} downloading ${url}`));
        return;
      }
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => resolve(Buffer.concat(chunks)));
      res.on('error', reject);
    });
    req.on('error', reject);
  });
}

function compactPathD(d) {
  // Round SVG coordinates to 1 decimal place & collapse spaces to cut bundle size ~25% cleanly
  return d
    .replace(/\s+/g, ' ')
    .replace(/(\d+\.\d{2,})/g, (m) => {
      const n = Number(m);
      return Number.isFinite(n) ? String(Math.round(n * 10) / 10) : m;
    })
    .trim();
}

function isTargetChar(cp) {
  // Hiragana, Katakana, CJK Unified Ideographs & Extension A
  return (
    (cp >= 0x3041 && cp <= 0x3096) ||
    (cp >= 0x30a1 && cp <= 0x30fa) ||
    (cp >= 0x4e00 && cp <= 0x9fff) ||
    (cp >= 0x3400 && cp <= 0x4dbf)
  );
}

async function main() {
  const cacheDir = path.join(os.tmpdir(), 'ttsu-kanjivg-build');
  fs.mkdirSync(cacheDir, { recursive: true });

  const kvgCache = path.join(cacheDir, 'kanjivg-20220427.xml.gz');
  const unihanCache = path.join(cacheDir, 'Unihan.zip');

  if (!fs.existsSync(kvgCache)) {
    console.log('Downloading KanjiVG XML archive (3.4 MB)...');
    fs.writeFileSync(kvgCache, await downloadBuffer(KANJIVG_URL));
  } else {
    console.log('Using cached KanjiVG XML archive.');
  }

  if (!fs.existsSync(unihanCache)) {
    console.log('Downloading Unicode Unihan.zip (8.0 MB) for official kVietnamese readings...');
    fs.writeFileSync(unihanCache, await downloadBuffer(UNIHAN_URL));
  } else {
    console.log('Using cached Unihan.zip.');
  }

  // 1. Parse official Unicode kVietnamese + Traditional/Simplified variant links from Unihan.zip
  // so Japanese Shinjitai (図→圖 ĐỒ, 学→學 HỌC, 国→國 QUỐC, 駅→驛 DỊCH, 体→體 THỂ...) all get Hán Việt!
  console.log('Parsing Unicode Unihan kVietnamese + Shinjitai variants...');
  const unihanZip = await JSZip.loadAsync(fs.readFileSync(unihanCache));
  const readingsFile = unihanZip.file('Unihan_Readings.txt');
  const rawHanVietAll = new Map();
  if (readingsFile) {
    const txt = await readingsFile.async('string');
    for (const line of txt.split(/\r?\n/)) {
      if (!line || line[0] === '#' || !line.includes('\tkVietnamese\t')) continue;
      const parts = line.split('\t');
      if (parts.length < 3) continue;
      const cp = parseInt(parts[0].replace(/^U\+/i, ''), 16);
      if (!Number.isFinite(cp)) continue;
      const ch = String.fromCodePoint(cp);
      const reading = parts[2]
        .trim()
        .split(/\s+/)
        .slice(0, 3)
        .map((w) => w.toUpperCase())
        .join(', ');
      if (reading) rawHanVietAll.set(ch, reading);
    }
  }

  const variantsFile = unihanZip.file('Unihan_Variants.txt');
  const variantLinks = new Map();
  if (variantsFile) {
    const vtxt = await variantsFile.async('string');
    for (const line of vtxt.split(/\r?\n/)) {
      if (!line || line[0] === '#') continue;
      if (
        !line.includes('\tkTraditionalVariant\t') &&
        !line.includes('\tkSemanticVariant\t') &&
        !line.includes('\tkZVariant\t') &&
        !line.includes('\tkCompatibilityVariant\t') &&
        !line.includes('\tkSpoofingVariant\t')
      ) {
        continue;
      }
      const parts = line.split('\t');
      if (parts.length < 3) continue;
      const srcCp = parseInt(parts[0].replace(/^U\+/i, ''), 16);
      if (!Number.isFinite(srcCp)) continue;
      const srcCh = String.fromCodePoint(srcCp);
      const targets = parts[2].match(/U\+[0-9A-Fa-f]{4,6}/g) || [];
      if (!variantLinks.has(srcCh)) variantLinks.set(srcCh, []);
      const list = variantLinks.get(srcCh);
      for (const t of targets) {
        const tcp = parseInt(t.slice(2), 16);
        if (Number.isFinite(tcp)) list.push(String.fromCodePoint(tcp));
      }
    }
  }

  // Also add essential Japanese-only Shinjitai -> Kyujitai pairs not always flagged in kTraditionalVariant
  const JP_SHINJITAI_MAP = {
    図: '圖', 学: '學', 国: '國', 駅: '驛', 体: '體', 声: '聲', 読: '讀', 売: '賣',
    買: '買', 絵: '繪', 広: '廣', 応: '應', 気: '氣', 変: '變', 恋: '戀', 湾: '灣',
    楽: '樂', 薬: '藥', 鉄: '鐵', 銭: '錢', 鉱: '鑛', 聴: '聽', 庁: '廳', 剣: '劍',
    険: '險', 検: '檢', 験: '驗', 桜: '櫻', 沢: '澤', 訳: '譯', 釈: '釋', 択: '擇',
    昼: '晝', 画: '畫', 尽: '盡', 辺: '邊', 伝: '傳', 転: '轉', 芸: '藝', 欠: '缺',
    県: '縣', 献: '獻', 権: '權', 観: '觀', 勧: '勸', 歓: '歡', 缶: '罐', 団: '團',
    専: '專', 恵: '惠', 穂: '穗', 徳: '德', 歩: '步', 歳: '歲', 残: '殘', 浅: '淺',
    践: '踐', 桟: '棧', 戦: '戰', 単: '單', 弾: '彈', 禅: '禪', 獣: '獸', 厳: '嚴',
    宝: '寶', 実: '實', 写: '寫', 寿: '壽', 対: '對', 専: '專', 届: '屆', 属: '屬',
    層: '層', 島: '島', 巣: '巢', 巻: '卷', 圏: '圈', 帯: '帶', 帰: '歸', 庁: '廳',
    廃: '廢', 弁: '辯', 弐: '貳', 弥: '彌', 径: '徑', 従: '從', 徴: '徵', 応: '應',
    懐: '懷', 悩: '惱', 悪: '惡', 惨: '慘', 慎: '愼', 戯: '戲', 払: '拂', 抜: '拔',
    択: '擇', 担: '擔', 拠: '據', 拡: '擴', 挙: '擧', 挟: '挾', 挿: '插', 捜: '搜',
    掲: '揭', 揺: '搖', 摂: '攝', 撃: '擊', 斎: '齋', 断: '斷', 旧: '舊', 暁: '曉',
    曽: '曾', 栄: '榮', 梅: '梅', 桜: '櫻', 桟: '棧', 検: '檢', 楽: '樂', 構: '構',
    様: '樣', 権: '權', 横: '橫', 欄: '欄', 歩: '步', 歯: '齒', 歳: '歲', 歴: '歷',
    残: '殘', 毎: '每', 気: '氣', 沢: '澤', 浄: '淨', 浅: '淺', 浜: '濱', 涙: '淚',
    渇: '渴', 済: '濟', 渋: '澁', 渓: '溪', 温: '溫', 満: '滿', 滝: '瀧', 滞: '滯',
    漢: '漢', 演: '演', 潜: '潛', 潮: '潮', 澄: '澄', 激: '激', 濁: '濁', 濃: '濃',
    湿: '濕', 湾: '灣', 為: '爲', 焼: '燒', 煙: '煙', 照: '照', 煮: '煮', 営: '營',
    犠: '犧', 独: '獨', 狭: '狹', 猟: '獵', 獣: '獸', 献: '獻', 瓶: '瓶', 畳: '疊',
    発: '發', 盗: '盜', 尽: '盡', 県: '縣', 真: '眞', 砕: '碎', 研: '研', 磁: '磁',
    礼: '禮', 社: '社', 祈: '祈', 祉: '祉', 祖: '祖', 祝: '祝', 神: '神', 祥: '祥',
    票: '票', 祭: '祭', 禁: '禁', 禅: '禪', 禍: '禍', 福: '福', 秘: '秘', 称: '稱',
    稲: '稻', 穀: '穀', 穂: '穗', 穏: '穩', 穣: '穰', 突: '突', 窃: '竊', 竜: '龍',
    粋: '粹', 精: '精', 糸: '絲', 経: '經', 絵: '繪', 継: '繼', 続: '續', 総: '總',
    緑: '綠', 緒: '緒', 練: '練', 縁: '緣', 縄: '繩', 縦: '縱', 繊: '纖', 缶: '罐',
    罰: '罰', 署: '署', 翻: '翻', 聴: '聽', 職: '職', 肉: '肉', 脳: '腦', 臓: '臟',
    臨: '臨', 臭: '臭', 挙: '擧', 舗: '舖', 舞: '舞', 舟: '舟', 艦: '艦', 芸: '藝',
    茎: '莖', 荘: '莊', 華: '華', 葉: '葉', 著: '著', 葛: '葛', 葬: '葬', 蒸: '蒸',
    蓄: '蓄', 蓋: '蓋', 蔵: '藏', 薬: '藥', 薫: '薰', 薩: '薩', 蛍: '螢', 蛮: '蠻',
    虫: '蟲', 融: '融', 衛: '衛', 装: '裝', 複: '複', 褒: '褒', 襲: '襲', 覆: '覆',
    覇: '霸', 覚: '覺', 覧: '覽', 観: '觀', 触: '觸', 訳: '譯', 証: '證', 読: '讀',
    諸: '諸', 謹: '謹', 譲: '讓', 豊: '豐', 賛: '贊', 賢: '賢', 質: '質', 贈: '贈',
    践: '踐', 踊: '踊', 踏: '踏', 躍: '躍', 軽: '輕', 転: '轉', 輩: '輩', 輪: '輪',
    輸: '輸', 轄: '轄', 辞: '辭', 辺: '邊', 込: '込', 迎: '迎', 迫: '迫', 迭: '迭',
    追: '追', 退: '退', 送: '送', 逃: '逃', 逆: '逆', 透: '透', 逐: '逐', 逓: '遞',
    途: '途', 通: '通', 逝: '逝', 速: '速', 造: '造', 連: '連', 逮: '逮', 週: '週',
    進: '進', 逸: '逸', 遂: '遂', 遅: '遲', 遇: '遇', 遊: '遊', 運: '運', 遍: '遍',
    過: '過', 道: '道', 達: '達', 違: '違', 遜: '遜', 遠: '遠', 遡: '遡', 遣: '遣',
    適: '適', 遭: '遭', 遮: '遮', 遵: '遵', 遷: '遷', 選: '選', 遺: '遺', 避: '避',
    還: '還', 郎: '郎', 郷: '鄉', 酔: '醉', 酢: '酢', 酪: '酪', 酬: '酬', 酵: '酵',
    酷: '酷', 酸: '酸', 醸: '釀', 釈: '釋', 野: '野', 量: '量', 釜: '釜', 針: '針',
    釣: '釣', 鈍: '鈍', 鈴: '鈴', 鉄: '鐵', 鉛: '鉛', 鉢: '鉢', 鉱: '鑛', 銀: '銀',
    銃: '銃', 銅: '銅', 銘: '銘', 銭: '錢', 鋭: '銳', 鋳: '鑄', 鋼: '鋼', 錠: '錠',
    錦: '錦', 錬: '鍊', 錯: '錯', 録: '錄', 鍋: '鍋', 鍛: '鍛', 鍵: '鍵', 鎌: '鎌',
    鎖: '鎖', 鎮: '鎮', 鏡: '鏡', 鐘: '鐘', 鑑: '鑑', 閉: '閉', 開: '開', 閑: '閑',
    間: '間', 関: '關', 閣: '閣', 閥: '閥', 閲: '閱', 闇: '闇', 闘: '鬥', 陥: '陷',
    険: '險', 随: '隨', 隠: '隱', 隷: '隸', 雑: '雜', 離: '離', 難: '難', 霊: '靈',
    静: '靜', 響: '響', 頂: '頂', 頃: '頃', 項: '項', 順: '順', 須: '須', 預: '預',
    頑: '頑', 頒: '頒', 頓: '頓', 領: '領', 頭: '頭', 頻: '頻', 頼: '賴', 題: '題',
    額: '額', 顎: '顎', 顔: '顏', 顕: '顯', 願: '願', 類: '類', 顧: '顧', 駅: '驛',
    駆: '驅', 駐: '駐', 駒: '駒', 騎: '騎', 騒: '騷', 験: '驗', 騰: '騰', 驚: '驚',
    髄: '髓', 髪: '髮', 鬱: '鬱', 魚: '魚', 鮮: '鮮', 鯨: '鯨', 鳥: '鳥', 鳴: '鳴',
    鶏: '雞', 鶴: '鶴', 塩: '鹽', 鹿: '鹿', 麗: '麗', 麦: '麥', 麺: '麵', 麻: '麻',
    黄: '黃', 黒: '黑', 黙: '默', 鼓: '鼓', 鼻: '鼻', 斉: '齊', 齢: '齡', 龍: '龍',
    亀: '龜', 乗: '乘', 乱: '亂', 予: '豫', 争: '爭', 亜: '亞', 仏: '佛', 仮: '假',
    会: '會', 伝: '傳', 価: '價', 倹: '儉', 偽: '僞', 働: '働', 償: '償', 優: '優',
    児: '兒', 党: '黨', 兼: '兼', 両: '兩', 冊: '冊', 処: '處', 刊: '刊', 刑: '刑',
    剰: '剩', 剣: '劍', 剤: '劑', 勧: '勸', 勲: '勳', 励: '勵', 労: '勞', 効: '效',
    勅: '敕', 勇: '勇', 勉: '勉', 動: '動', 勘: '勘', 務: '務', 勝: '勝', 募: '募',
    勢: '勢', 勤: '勤', 卑: '卑', 卒: '卒', 卓: '卓', 協: '協', 博: '博', 占: '占',
    印: '印', 危: '危', 即: '即', 却: '卻', 卵: '卵', 巻: '卷', 卸: '卸', 厄: '厄',
    厘: '厘', 厚: '厚', 原: '原', 厳: '嚴', 去: '去', 参: '參', 双: '雙', 収: '收',
    叙: '敘', 台: '臺', 号: '號', 嘆: '嘆', 器: '器', 嘱: '囑', 四: '四', 回: '回',
    因: '因', 団: '團', 困: '困', 囲: '圍', 固: '固', 国: '國', 圏: '圈', 園: '園',
    圧: '壓', 塩: '鹽', 増: '增', 墨: '墨', 堕: '墮', 壇: '壇', 壊: '壞', 壌: '壤',
    壮: '壯', 声: '聲', 壱: '壹', 売: '賣', 変: '變', 夢: '夢', 奨: '獎', 奪: '奪',
    奥: '奧', 嬢: '孃', 孝: '孝', 学: '學', 孫: '孫', 宅: '宅', 宝: '寶', 実: '實',
    審: '審', 写: '寫', 寛: '寬', 寝: '寢', 対: '對', 専: '專', 尊: '尊', 尋: '尋',
    導: '導', 寿: '壽', 尚: '尚', 尽: '盡', 届: '屆', 属: '屬', 層: '層', 岳: '岳',
    峡: '峽', 峰: '峰', 島: '島', 崇: '崇', 崎: '崎', 崩: '崩', 嵐: '嵐', 巣: '巢',
    巻: '卷', 帯: '帶', 帰: '歸', 庁: '廳', 広: '廣', 応: '應', 廃: '廢', 廊: '廊',
    延: '延', 建: '建', 弁: '辯', 弐: '貳', 弥: '彌', 弾: '彈', 録: '錄', 帰: '歸',
  };

  function resolveHanViet(ch) {
    if (rawHanVietAll.has(ch)) return rawHanVietAll.get(ch);
    const sh = JP_SHINJITAI_MAP[ch];
    if (sh && rawHanVietAll.has(sh)) return rawHanVietAll.get(sh);
    const links = variantLinks.get(ch) || [];
    for (const alt of links) {
      if (rawHanVietAll.has(alt)) return rawHanVietAll.get(alt);
    }
    return '';
  }
  console.log(`Loaded ${rawHanVietAll.size} raw Unihan Hán Việt entries + ${variantLinks.size} variant links.`);

  // 2. Parse KanjiVG XML for stroke paths, radicals, and component breakdown
  console.log('Decompressing and parsing KanjiVG XML...');
  const xml = zlib.gunzipSync(fs.readFileSync(kvgCache)).toString('utf8');
  const entries = {};

  const kanjiBlockRe = /<kanji\s+id="kvg:kanji_([0-9a-fA-F]+)">([\s\S]*?)<\/kanji>/g;
  const gTagRe = /<g\b([^>]*)>/g;
  const pathRe = /<path\b[^>]*\bd="([^"]+)"[^>]*\/?>/g;

  let m;
  let totalChars = 0;
  while ((m = kanjiBlockRe.exec(xml)) !== null) {
    const cp = parseInt(m[1], 16);
    if (!Number.isFinite(cp) || !isTargetChar(cp)) continue;
    const ch = String.fromCodePoint(cp);
    const body = m[2];

    const strokes = [];
    let pm;
    pathRe.lastIndex = 0;
    while ((pm = pathRe.exec(body)) !== null) {
      const d = compactPathD(pm[1]);
      if (d) strokes.push(d);
    }
    if (strokes.length === 0) continue;

    let radical = '';
    const components = [];
    const seenComp = new Set([ch]);
    let gm;
    gTagRe.lastIndex = 0;
    while ((gm = gTagRe.exec(body)) !== null) {
      const attrs = gm[1];
      const elemMatch = attrs.match(/kvg:element="([^"]+)"/);
      const radMatch = attrs.match(/kvg:radical="([^"]+)"/);
      const origMatch = attrs.match(/kvg:original="([^"]+)"/);
      const elem = elemMatch ? elemMatch[1] : '';
      const orig = origMatch ? origMatch[1] : '';

      if (radMatch && (radMatch[1] === 'general' || radMatch[1] === 'tradit')) {
        if (!radical) radical = orig || elem;
      }
      if (elem && elem.length === 1 && !seenComp.has(elem)) {
        seenComp.add(elem);
        components.push(elem);
      } else if (orig && orig.length === 1 && !seenComp.has(orig)) {
        seenComp.add(orig);
        components.push(orig);
      }
    }

    const hv = resolveHanViet(ch);
    const rec = { s: strokes };
    if (radical) rec.r = radical;
    if (components.length > 0) rec.p = components.slice(0, 8);
    if (hv) rec.hv = hv;
    entries[ch] = rec;
    totalChars++;
  }

  // 3. Load common/JLPT Kanji set from vocab-bundle.json.gz so visually-similar suggestions prioritize useful Kanji!
  const vocabBundlePath = path.resolve(__dirname, '../resources/dictionaries/vocab-bundle.json.gz');
  const commonKanjiSet = new Set();
  if (fs.existsSync(vocabBundlePath)) {
    const vb = JSON.parse(zlib.gunzipSync(fs.readFileSync(vocabBundlePath)).toString('utf8'));
    if (vb.kanji) {
      for (const [k, info] of Object.entries(vb.kanji)) {
        // RawKanjiTuple: [on, kun, meanings, jlpt, strokes]
        const jlpt = info[3];
        if (jlpt && jlpt !== 'other') {
          commonKanjiSet.add(k);
        }
      }
    }
  }
  console.log(`Loaded ${commonKanjiSet.size} Jōyō/JLPT priority Kanji for confusable-Kanji indexing.`);

  // 4. Build structural component inverted index to find visually similar / confusable Kanji
  const compToKanji = new Map();
  const curatedMap = new Map();
  for (const grp of CURATED_CONFUSABLES) {
    for (const ch of grp) {
      if (!curatedMap.has(ch)) curatedMap.set(ch, new Set());
      for (const other of grp) {
        if (other !== ch) curatedMap.get(ch).add(other);
      }
    }
  }

  for (const [ch, rec] of Object.entries(entries)) {
    const cp = ch.codePointAt(0) || 0;
    if (cp < 0x4e00) continue;
    if (!commonKanjiSet.has(ch) && !curatedMap.has(ch)) continue;
    const comps = rec.p || [];
    for (const c of comps) {
      if (!compToKanji.has(c)) compToKanji.set(c, []);
      compToKanji.get(c).push(ch);
    }
  }

  let simCount = 0;
  for (const [ch, rec] of Object.entries(entries)) {
    const cp = ch.codePointAt(0) || 0;
    if (cp < 0x4e00) continue;

    const scores = new Map();
    const curated = curatedMap.get(ch);
    if (curated) {
      for (const other of curated) {
        if (entries[other]) scores.set(other, (scores.get(other) || 0) + 12);
      }
    }

    const myComps = rec.p || [];
    const mySet = new Set(myComps);
    const myRad = rec.r || '';
    const myStrokes = rec.s.length;

    if (myComps.length > 0 && (commonKanjiSet.has(ch) || curated)) {
      for (const c of myComps) {
        const peers = compToKanji.get(c);
        if (!peers || peers.length > 260) continue; // skip hyper-generic single strokes like 一/丨/ノ
        const weight = c === myRad ? 1.5 : 3.5; // sharing non-radical phonetic/body component is strongest visual confusion!
        for (const other of peers) {
          if (other === ch) continue;
          const oRec = entries[other];
          if (!oRec) continue;
          const strokeDiff = Math.abs(oRec.s.length - myStrokes);
          if (strokeDiff > 4) continue;
          const oComps = oRec.p || [];
          let shared = 0;
          for (const oc of oComps) if (mySet.has(oc)) shared++;
          const union = mySet.size + oComps.length - shared;
          const jaccard = union > 0 ? shared / union : 0;
          const score = weight + jaccard * 6 + Math.max(0, 3 - strokeDiff);
          scores.set(other, Math.max(scores.get(other) || 0, score));
        }
      }
    }

    if (scores.size > 0) {
      const top = [...scores.entries()]
        .filter(([, sc]) => sc >= 4.5)
        .sort((a, b) => b[1] - a[1])
        .slice(0, 6)
        .map(([k]) => k);
      if (top.length > 0) {
        rec.sim = top;
        simCount++;
      }
    }
  }

  const bundle = {
    version: 1,
    source: 'KanjiVG r20220427 (CC BY-SA 3.0) + Unicode Unihan kVietnamese',
    count: totalChars,
    entries,
  };

  const jsonBytes = Buffer.from(JSON.stringify(bundle), 'utf8');
  const gzBytes = zlib.gzipSync(jsonBytes, { level: 9 });
  fs.mkdirSync(path.dirname(OUT_FILE), { recursive: true });
  fs.writeFileSync(OUT_FILE, gzBytes);

  console.log(
    `Built ${OUT_FILE}: ${totalChars} chars (${simCount} with confusable-Kanji peers), ` +
      `${(jsonBytes.length / 1048576).toFixed(2)} MB raw -> ${(gzBytes.length / 1048576).toFixed(2)} MB gzipped.`
  );

  // Print quick verification samples
  for (const sample of ['職', '待', '図', '館', '未', 'あ', 'カ']) {
    const r = entries[sample];
    console.log(
      `  Sample ${sample}: strokes=${r?.s.length || 0}, rad=${r?.r || '-'}, hv=${r?.hv || '-'}, parts=[${(r?.p || []).join(',')}], sim=[${(r?.sim || []).join(',')}]`
    );
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
