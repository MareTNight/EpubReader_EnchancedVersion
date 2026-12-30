import type { CoreVocabEngine } from './vocabEngineCore';

export interface RawKanjiVgEntry {
  /** Ordered KanjiVG SVG path `d` strings (109x109 viewBox) */
  s: string[];
  /** Primary Kangxi radical character */
  r?: string;
  /** Structural sub-components extracted from KanjiVG <g kvg:element> */
  p?: string[];
  /** Official Unicode Unihan kVietnamese (Sino-Vietnamese / Hán Việt) */
  hv?: string;
  /** Visually confusable / similar Kanji peers */
  sim?: string[];
}

export interface RawKanjiVgBundle {
  version: number;
  source: string;
  count: number;
  entries: Record<string, RawKanjiVgEntry>;
}

export interface KanjiComponentInfo {
  char: string;
  nameVi: string;
  nameEn: string;
}

export interface SimilarKanjiPeer {
  char: string;
  hanViet: string;
  meaning: string;
  radical: string;
  radicalNameVi: string;
  diffNoteVi: string;
  diffNoteEn: string;
}

export interface KanjiWritingInfo {
  char: string;
  isKana: boolean;
  strokes: string[];
  strokeCount: number;
  hanViet: string;
  on: string;
  kun: string;
  meanings: string[];
  jlpt: string;
  radical: KanjiComponentInfo | null;
  components: KanjiComponentInfo[];
  recognitionTipVi: string;
  recognitionTipEn: string;
  similarKanji: SimilarKanjiPeer[];
}

// Comprehensive Vietnamese + English names for Kangxi radicals & frequent KanjiVG components
const RADICAL_NAMES: Record<string, [string, string]> = {
  一: ['Nhất (số 1 / ngang)', 'one / ground'],
  丨: ['Cổn (nét sổ)', 'line / rod'],
  丶: ['Chủ (dấu chấm)', 'dot'],
  丿: ['Phiệt (nét phẩy)', 'slash'],
  乙: ['Ất (nét cong)', 'second / twist'],
  亅: ['Quyết (nét móc)', 'hook'],
  二: ['Nhị (số 2)', 'two'],
  亠: ['Đầu (nắp trên)', 'lid'],
  人: ['Nhân (người)', 'person'],
  亻: ['Nhân đứng (người)', 'person (left)'],
  儿: ['Nhi (chân người / trẻ)', 'legs / child'],
  入: ['Nhập (vào)', 'enter'],
  八: ['Bát (số 8 / chia)', 'eight / divide'],
  冂: ['Quynh (biên giới)', 'border / open box'],
  冖: ['Mịch (khăn trùm)', 'cover'],
  冫: ['Băng (nước đá)', 'ice'],
  几: ['Kỷ (cái bàn)', 'table'],
  凵: ['Khảm (hố / hộp mở)', 'open box'],
  刀: ['Đao (con dao)', 'knife / sword'],
  刂: ['Đao đứng (dao)', 'knife (right)'],
  力: ['Lực (sức mạnh)', 'power / strength'],
  勹: ['Bao (ôm bọc)', 'wrap'],
  匕: ['Chủy (cái thìa)', 'spoon'],
  匚: ['Phương (hộp vuông)', 'box'],
  十: ['Thập (số 10)', 'ten'],
  卜: ['Bốc (xem bói)', 'divination'],
  卩: ['Tiết (con dấu)', 'seal'],
  厂: ['Hán (vách đá)', 'cliff'],
  厶: ['Tư (riêng tư)', 'private'],
  又: ['Hựu (bàn tay phải / lại)', 'right hand / again'],
  口: ['Khẩu (cái miệng)', 'mouth'],
  囗: ['Vi (vây quanh / khung)', 'enclosure'],
  土: ['Thổ (đất)', 'earth / soil'],
  士: ['Sĩ (học trò / võ sĩ)', 'scholar / samurai'],
  夂: ['Trĩ (đi chậm)', 'go slowly'],
  夕: ['Tịch (buổi tối)', 'evening'],
  大: ['Đại (to lớn)', 'big'],
  女: ['Nữ (phụ nữ)', 'woman'],
  子: ['Tử (đứa trẻ)', 'child'],
  宀: ['Miên (mái nhà)', 'roof'],
  寸: ['Thốn (tấc / đo lường)', 'inch / measure'],
  小: ['Tiểu (nhỏ bé)', 'small'],
  尢: ['Uông (què)', 'lame'],
  尸: ['Thi (thân thể / xác)', 'body / corpse'],
  山: ['Sơn (ngọn núi)', 'mountain'],
  川: ['Xuyên (dòng sông)', 'river'],
  巛: ['Xuyên (dòng sông)', 'river'],
  工: ['Công (thợ / xây dựng)', 'work / craft'],
  己: ['Kỷ (bản thân)', 'self'],
  巾: ['Cân (khăn vải)', 'cloth / towel'],
  干: ['Can (khô / cái khiên)', 'dry / shield'],
  幺: ['Yêu (nhỏ nhắn)', 'tiny / thread'],
  广: ['Nghiễm (mái hiên)', 'dotted cliff / shelter'],
  廴: ['Dẫn (bước dài)', 'long stride'],
  廾: ['Củng (chắp tay)', 'two hands'],
  弋: ['Dặc (cọc / bắn tên)', 'shoot / stake'],
  弓: ['Cung (cây cung)', 'bow'],
  彐: ['Kệ (đầu lợn)', 'snout'],
  彡: ['Sam (lông / tia sáng)', 'bristle / hair'],
  彳: ['Xích (bước chân trái)', 'step / walking'],
  心: ['Tâm (trái tim / cảm xúc)', 'heart / mind'],
  忄: ['Tâm đứng (cảm xúc)', 'heart (left)'],
  㣺: ['Tâm dưới (trái tim)', 'heart (bottom)'],
  戈: ['Qua (cây giáo / vũ khí)', 'halberd / weapon'],
  戸: ['Hộ (cánh cửa)', 'door'],
  戶: ['Hộ (cánh cửa)', 'door'],
  手: ['Thủ (bàn tay)', 'hand'],
  扌: ['Thủ gảy (bàn tay)', 'hand (left)'],
  支: ['Chi (cành / chống đỡ)', 'branch'],
  攵: ['Phộc (đánh khẽ / tác động)', 'strike / action'],
  文: ['Văn (văn tự / hoa văn)', 'script / literature'],
  斗: ['Đẩu (cái đấu đong)', 'dipper'],
  斤: ['Cân (cái rìu)', 'axe'],
  方: ['Phương (phương hướng)', 'direction / square'],
  无: ['Vô (không có)', 'nothing'],
  日: ['Nhật (mặt trời / ngày)', 'sun / day'],
  曰: ['Viết (nói rằng)', 'say'],
  月: ['Nguyệt (trăng / thịt-cơ thể)', 'moon / flesh'],
  木: ['Mộc (cây cối / gỗ)', 'tree / wood'],
  欠: ['Khiếm (thiếu / ngáp)', 'lack / yawn'],
  止: ['Chỉ (dừng lại / bàn chân)', 'stop / foot'],
  歹: ['Đãi (xương / cái chết)', 'death / bones'],
  殳: ['Thù (cây gậy / binh khí)', 'weapon / lance'],
  母: ['Mẫu (người mẹ)', 'mother'],
  比: ['Tỷ (so sánh)', 'compare'],
  毛: ['Mao (lông / tóc)', 'fur / hair'],
  氏: ['Thị (họ tộc)', 'clan'],
  气: ['Khí (hơi / khí)', 'steam / air'],
  水: ['Thủy (nước)', 'water'],
  氵: ['Chấm thủy (nước)', 'water (left)'],
  火: ['Hỏa (lửa)', 'fire'],
  灬: ['Hỏa dưới (4 chấm lửa)', 'fire (bottom)'],
  爪: ['Trảo (móng vuốt)', 'claw'],
  爫: ['Trảo trên (móng tay)', 'claw (top)'],
  父: ['Phụ (người cha)', 'father'],
  爻: ['Hào (giao nhau)', 'mix / trigram'],
  片: ['Phiến (mảnh / tấm)', 'slice / plank'],
  牙: ['Nha (răng nanh)', 'fang'],
  牛: ['Ngưu (con trâu / bò)', 'cow'],
  牜: ['Ngưu đứng (trâu bò)', 'cow (left)'],
  犬: ['Khuyển (con chó)', 'dog'],
  犭: ['Khuyển đứng (thú vật)', 'dog / animal (left)'],
  玄: ['Huyền (đen / sâu thẳm)', 'dark / profound'],
  玉: ['Ngọc (đá quý)', 'jade / jewel'],
  王: ['Vương (vua / ngọc)', 'king / jewel'],
  瓜: ['Qua (quả dưa)', 'melon'],
  瓦: ['Ngõa (viên ngói)', 'tile'],
  甘: ['Cam (ngọt)', 'sweet'],
  生: ['Sinh (sống / sinh ra)', 'life / birth'],
  用: ['Dụng (dùng)', 'use'],
  田: ['Điền (ruộng đồng)', 'rice field'],
  疋: ['Sơ (tấm vải / chân)', 'bolt of cloth'],
  疒: ['Nạch (bệnh tật)', 'sickness'],
  癶: ['Bát (bước mở)', 'footsteps'],
  白: ['Bạch (màu trắng)', 'white'],
  皮: ['Bì (da)', 'skin'],
  皿: ['Mãnh (cái đĩa / bát)', 'dish'],
  目: ['Mục (con mắt)', 'eye'],
  矛: ['Mâu (ngọn giáo)', 'spear'],
  矢: ['Thỉ (mũi tên)', 'arrow'],
  石: ['Thạch (hòn đá)', 'stone'],
  示: ['Thị (thần linh / chỉ bảo)', 'spirit / altar'],
  礻: ['Thị đứng (thần linh / lễ)', 'altar / spirit (left)'],
  禾: ['Hòa (cây lúa)', 'grain'],
  穴: ['Huyệt (hang lỗ)', 'cave / hole'],
  立: ['Lập (đứng thẳng)', 'stand'],
  竹: ['Trúc (cây tre)', 'bamboo'],
  '⺮': ['Trúc trên (tre)', 'bamboo (top)'],
  米: ['Mễ (hạt gạo)', 'rice'],
  糸: ['Mịch (sợi tơ / dây)', 'silk / thread'],
  缶: ['Phẫu (cái vò)', 'jar'],
  网: ['Võng (cái lưới)', 'net'],
  罒: ['Võng trên (lưới / mắt)', 'net (top)'],
  羊: ['Dương (con cừu)', 'sheep'],
  羽: ['Vũ (lông vũ / cánh)', 'feather / wing'],
  老: ['Lão (già)', 'old'],
  而: ['Nhi (râu / mà)', 'beard / and'],
  耒: ['Lỗi (cái cày)', 'plow'],
  耳: ['Nhĩ (cái tai)', 'ear'],
  肉: ['Nhục (thịt / cơ thể)', 'meat / body'],
  臣: ['Thần (bề tôi)', 'minister'],
  自: ['Tự (tự mình / mũi)', 'self'],
  至: ['Chí (đến nơi)', 'arrive'],
  臼: ['Cữu (cái cối)', 'mortar'],
  舌: ['Thiệt (cái lưỡi)', 'tongue'],
  舟: ['Chu (con thuyền)', 'boat'],
  艮: ['Cấn (dừng / cứng)', 'stopping'],
  色: ['Sắc (màu sắc)', 'color'],
  艸: ['Thảo (cỏ cây)', 'grass'],
  艹: ['Thảo đầu (cỏ cây)', 'grass (top)'],
  虍: ['Hổ (con hổ)', 'tiger'],
  虫: ['Trùng (côn trùng)', 'insect'],
  血: ['Huyết (máu)', 'blood'],
  行: ['Hành (đi lại / phố)', 'go / row'],
  衣: ['Y (quần áo)', 'clothes'],
  衤: ['Y đứng (quần áo)', 'clothes (left)'],
  西: ['Tây (hướng tây / che)', 'west / cover'],
  見: ['Kiến (nhìn thấy)', 'see'],
  角: ['Giác (cái sừng / góc)', 'horn / corner'],
  言: ['Ngôn (lời nói)', 'speech / word'],
  谷: ['Cốc (thung lũng)', 'valley'],
  豆: ['Đậu (hạt đậu)', 'bean'],
  豕: ['Thỉ (con lợn)', 'pig'],
  貝: ['Bối (vỏ sò / tiền bạc)', 'shell / money'],
  赤: ['Xích (màu đỏ)', 'red'],
  走: ['Tẩu (chạy)', 'run'],
  足: ['Túc (bàn chân)', 'foot'],
  身: ['Thân (thân thể)', 'body'],
  車: ['Xa (xe cộ)', 'car / vehicle'],
  辛: ['Tân (cay / vất vả)', 'spicy / bitter'],
  辰: ['Thần (sao / sáng sớm)', 'morning / dragon'],
  辵: ['Sước (bước đi / con đường)', 'walk / road'],
  辶: ['Quai xước (đi / đường)', 'road / movement'],
  邑: ['Ấp (làng mạc)', 'village'],
  阝: ['Phụ/Ấp (gò đồi trái / làng phải)', 'mound (left) / city (right)'],
  酉: ['Dậu (bình rượu)', 'alcohol / jar'],
  釆: ['Biện (phân biệt)', 'distinguish'],
  里: ['Lý (làng / dặm)', 'village / mile'],
  金: ['Kim (kim loại / vàng)', 'metal / gold'],
  長: ['Trường (dài / trưởng)', 'long / chief'],
  門: ['Môn (cổng lớn)', 'gate'],
  阜: ['Phụ (gò đồi)', 'mound / hill'],
  隶: ['Đãi (kịp / nô lệ)', 'capture'],
  隹: ['Chuy (chim đuôi ngắn)', 'short-tailed bird'],
  雨: ['Vũ (mưa / thời tiết)', 'rain / weather'],
  青: ['Thanh (màu xanh)', 'blue / green'],
  非: ['Phi (không phải)', 'wrong / negative'],
  面: ['Diện (khuôn mặt)', 'face'],
  革: ['Cách (da thuộc / đổi mới)', 'leather / reform'],
  韋: ['Vi (da mềm)', 'tanned leather'],
  音: ['Âm (âm thanh)', 'sound'],
  頁: ['Hiệt (cái đầu / trang)', 'head / page'],
  風: ['Phong (gió)', 'wind'],
  飛: ['Phi (bay)', 'fly'],
  食: ['Thực (ăn uống)', 'eat / food'],
  飠: ['Thực đứng (thức ăn)', 'food (left)'],
  首: ['Thủ (cái đầu / cổ)', 'head / neck'],
  香: ['Hương (mùi thơm)', 'fragrant'],
  馬: ['Mã (con ngựa)', 'horse'],
  骨: ['Cốt (xương)', 'bone'],
  高: ['Cao (cao lớn)', 'tall / high'],
  髟: ['Tiêu (tóc dài)', 'long hair'],
  鬥: ['Đấu (chiến đấu)', 'fight'],
  鬼: ['Quỷ (ma quỷ)', 'ghost / demon'],
  魚: ['Ngư (con cá)', 'fish'],
  鳥: ['Điểu (con chim)', 'bird'],
  鹿: ['Lộc (con hươu)', 'deer'],
  麦: ['Mạch (lúa mì)', 'wheat'],
  麻: ['Ma (cây gai)', 'hemp'],
  黄: ['Hoàng (màu vàng)', 'yellow'],
  黒: ['Hắc (màu đen)', 'black'],
  歯: ['Xỉ (cái răng)', 'tooth'],
  竜: ['Long (con rồng)', 'dragon'],
  寺: ['Tự (ngôi chùa)', 'temple'],
  官: ['Quan (quan lại / cơ quan)', 'official / bureaucrat'],
  古: ['Cổ (xưa cũ)', 'old / ancient'],
  可: ['Khả (có thể)', 'possible'],
  各: ['Các (mỗi)', 'each'],
  合: ['Hợp (gộp lại)', 'fit / join'],
  同: ['Đồng (giống nhau)', 'same'],
  分: ['Phân (chia phần)', 'divide / minute'],
  反: ['Phản (ngược lại)', 'anti / reverse'],
  化: ['Hóa (biến đổi)', 'change'],
  半: ['Bán (một nửa)', 'half'],
  主: ['Chủ (người chủ)', 'master / main'],
  交: ['Giao (giao nhau)', 'mix / cross'],
  京: ['Kinh (kinh đô)', 'capital'],
  令: ['Lệnh (mệnh lệnh)', 'order'],
  付: ['Phó (gắn vào)', 'attach'],
  占: ['Chiêm (chiếm / bói)', 'occupy / fortune'],
  包: ['Bao (gói bọc)', 'wrap'],
  平: ['Bình (bằng phẳng)', 'flat / peaceful'],
  正: ['Chính (ngay thẳng)', 'correct'],
  民: ['Dân (người dân)', 'people'],
  永: ['Vĩnh (mãi mãi)', 'eternal'],
  申: ['Thân (nói rõ)', 'speak humbly'],
  由: ['Do (nguyên do)', 'reason'],
  甲: ['Giáp (mai rùa / hạng A)', 'armor / first'],
  失: ['Thất (mất)', 'lose'],
  央: ['Ương (trung tâm)', 'center'],
  世: ['Thế (thế giới / đời)', 'world / generation'],
  共: ['Cộng (cùng nhau)', 'together'],
  光: ['Quang (ánh sáng)', 'light'],
  兆: ['Triệu (điềm báo)', 'omen / trillion'],
  先: ['Tiên (đi trước)', 'ahead / previous'],
  全: ['Toàn (toàn bộ)', 'all / whole'],
  列: ['Liệt (hàng lối)', 'row'],
  成: ['Thành (hoàn thành)', 'become'],
  早: ['Tảo (sớm)', 'early'],
  有: ['Hữu (có)', 'exist / have'],
  次: ['Thứ (tiếp theo)', 'next'],
  毎: ['Mỗi (mỗi lần)', 'every'],
  求: ['Cầu (tìm cầu)', 'request / seek'],
  良: ['Lương (tốt lành)', 'good'],
  者: ['Giả (người làm)', 'person / someone'],
  直: ['Trực (thẳng)', 'straight'],
  相: ['Tương (lẫn nhau)', 'mutual'],
  真: ['Chân (chân thật)', 'true'],
  重: ['Trọng (nặng / chồng)', 'heavy / layer'],
  単: ['Đơn (một mình)', 'simple / single'],
  東: ['Đông (hướng đông)', 'east'],
  果: ['Quả (trái cây / kết quả)', 'fruit / result'],
  林: ['Lâm (rừng cây)', 'woods'],
  周: ['Chu (vòng quanh)', 'circumference'],
  品: ['Phẩm (đồ vật)', 'goods'],
  員: ['Viên (thành viên)', 'member'],
  奇: ['Kỳ (kỳ lạ)', 'strange'],
  奉: ['Phụng (dâng lên)', 'offer'],
  定: ['Định (xác định)', 'fix / decide'],
  尚: ['Thượng (cao quý)', 'esteem'],
  幸: ['Hạnh (may mắn)', 'happiness'],
  并: ['Tinh (song song)', 'line up'],
  易: ['Dịch (dễ / đổi)', 'easy / change'],
  昔: ['Tích (ngày xưa)', 'old times'],
  其: ['Kỳ (cái đó)', 'that'],
  兼: ['Kiêm (kiêm nhiệm)', 'concurrently'],
  軍: ['Quân (quân đội)', 'army'],
  専: ['Chuyên (chuyên biệt)', 'specialty'],
  莫: ['Mạc (mênh mông / không)', 'vast / not'],
  喬: ['Kiều (cao vút)', 'tall'],
  曽: ['Tằng (từng / tầng)', 'formerly'],
  番: ['Phiên (lượt / số)', 'turn / number'],
  義: ['Nghĩa (chính nghĩa)', 'righteousness'],
  僉: ['Thiêm (tất cả)', 'all'],
  戠: ['Chức (dệt / giữ việc)', 'weave / post'],
};

const KANA_RE = /^[\u3040-\u30FF]$/;
const TARGET_CHAR_RE = /[\u3041-\u3096\u30A1-\u30FA\u4E00-\u9FFF\u3400-\u4DBF]/;

export class CoreKanjiStrokeEngine {
  private entries: Record<string, RawKanjiVgEntry> = {};
  private loaded = false;

  loadParsedBundle(bundle: RawKanjiVgBundle): void {
    this.entries = bundle.entries || {};
    this.loaded = true;
  }

  isLoaded(): boolean {
    return this.loaded;
  }

  getCount(): number {
    return Object.keys(this.entries).length;
  }

  private describeComponent(ch: string, vocabEngine?: CoreVocabEngine): KanjiComponentInfo {
    const rad = RADICAL_NAMES[ch];
    if (rad) return { char: ch, nameVi: rad[0], nameEn: rad[1] };

    const rec = this.entries[ch];
    const kInfo = vocabEngine?.getKanjiDetail(ch);
    const hv = rec?.hv ? rec.hv.split(',')[0].trim() : '';
    const enMean = kInfo?.meanings?.slice(0, 2).join('/') || '';
    const nameVi = hv
      ? `${hv}${enMean ? ` (${enMean})` : ''}`
      : enMean || 'Thành phần';
    return {
      char: ch,
      nameVi,
      nameEn: enMean || hv || 'component',
    };
  }

  lookupChar(ch: string, vocabEngine?: CoreVocabEngine): KanjiWritingInfo | null {
    const rec = this.entries[ch];
    if (!rec || !rec.s || rec.s.length === 0) return null;

    const isKana = KANA_RE.test(ch);
    const kDetail = vocabEngine?.getKanjiDetail(ch);
    const hanViet = rec.hv || '';
    const radical = rec.r ? this.describeComponent(rec.r, vocabEngine) : null;

    // Prioritize meaningful components (skip single-stroke filler if we already have rich parts)
    const rawParts = (rec.p || []).filter((c) => c !== ch);
    const filteredParts =
      rawParts.length > 3
        ? rawParts.filter((c) => !['一', '丨', '丶', '丿', '乙', '亅'].includes(c))
        : rawParts;
    const components = (filteredParts.length > 0 ? filteredParts : rawParts)
      .slice(0, 6)
      .map((c) => this.describeComponent(c, vocabEngine));

    // Build intuitive visual recognition cue
    let recognitionTipVi = '';
    let recognitionTipEn = '';
    if (isKana) {
      const kind = ch.codePointAt(0)! < 0x30a0 ? 'Hiragana' : 'Katakana';
      recognitionTipVi = `Chữ ${kind} (${rec.s.length} nét). Hãy luyện viết theo đúng thứ tự nét từ trái sang phải, từ trên xuống dưới.`;
      recognitionTipEn = `${kind} character (${rec.s.length} strokes). Follow stroke order top-to-bottom, left-to-right.`;
    } else {
      const partsSummaryVi = components
        .slice(0, 3)
        .map((c) => `${c.char} (${c.nameVi})`)
        .join(' + ');
      const partsSummaryEn = components
        .slice(0, 3)
        .map((c) => `${c.char} (${c.nameEn})`)
        .join(' + ');

      const piecesVi: string[] = [];
      if (hanViet) piecesVi.push(`Âm Hán Việt: ${hanViet}`);
      if (radical) piecesVi.push(`Bộ thủ chính: ${radical.char} (${radical.nameVi})`);
      if (partsSummaryVi) piecesVi.push(`Cấu tạo: ${partsSummaryVi}`);
      recognitionTipVi =
        piecesVi.join(' • ') || `Kanji ${rec.s.length} nét — chú ý cân đối bố cục từng bộ.`;

      const piecesEn: string[] = [];
      if (radical) piecesEn.push(`Radical: ${radical.char} (${radical.nameEn})`);
      if (partsSummaryEn) piecesEn.push(`Parts: ${partsSummaryEn}`);
      if (kDetail?.meanings?.length) {
        piecesEn.push(`Core sense: ${kDetail.meanings.slice(0, 3).join(', ')}`);
      }
      recognitionTipEn = piecesEn.join(' • ') || `${rec.s.length}-stroke Kanji.`;
    }

    // Build visually similar / confusable Kanji with explicit radical distinction!
    const similarKanji: SimilarKanjiPeer[] = [];
    for (const simCh of (rec.sim || []).slice(0, 5)) {
      const sRec = this.entries[simCh];
      if (!sRec) continue;
      const sK = vocabEngine?.getKanjiDetail(simCh);
      const sRadChar = sRec.r || '';
      const sRadInfo = sRadChar ? this.describeComponent(sRadChar, vocabEngine) : null;
      const sHv = sRec.hv || '';
      const sMean = sK?.meanings?.slice(0, 2).join(', ') || '';

      let diffNoteVi = '';
      let diffNoteEn = '';
      if (sRadInfo && radical && sRadChar !== radical.char) {
        diffNoteVi = `Khác bộ ${sRadInfo.char} (${sRadInfo.nameVi}) thay vì ${radical.char}`;
        diffNoteEn = `Uses ${sRadInfo.char} (${sRadInfo.nameEn}) instead of ${radical.char}`;
      } else if (sRec.s.length !== rec.s.length) {
        diffNoteVi = `${sRec.s.length} nét (chữ gốc ${rec.s.length} nét)`;
        diffNoteEn = `${sRec.s.length} strokes (vs ${rec.s.length})`;
      } else {
        diffNoteVi = sRadInfo ? `Cùng bộ ${sRadInfo.char} (${sRadInfo.nameVi})` : 'Hình dáng rất giống — chú ý nét nhỏ';
        diffNoteEn = sRadInfo ? `Shares ${sRadInfo.char} (${sRadInfo.nameEn})` : 'Very similar shape';
      }

      similarKanji.push({
        char: simCh,
        hanViet: sHv,
        meaning: sMean,
        radical: sRadChar,
        radicalNameVi: sRadInfo?.nameVi || '',
        diffNoteVi,
        diffNoteEn,
      });
    }

    return {
      char: ch,
      isKana,
      strokes: rec.s,
      strokeCount: rec.s.length,
      hanViet,
      on: kDetail?.on || '',
      kun: kDetail?.kun || '',
      meanings: kDetail?.meanings || [],
      jlpt: kDetail?.jlpt || (isKana ? 'N5' : 'other'),
      radical,
      components,
      recognitionTipVi,
      recognitionTipEn,
      similarKanji,
    };
  }

  /**
   * Looks up stroke order & recognition details for every unique Kanji/Kana in a word
   * (putting Kanji first, followed by Kana if the word contains Kana).
   */
  lookupWord(word: string, vocabEngine?: CoreVocabEngine): KanjiWritingInfo[] {
    const seen = new Set<string>();
    const kanjiChars: string[] = [];
    const kanaChars: string[] = [];

    for (const ch of Array.from(word || '')) {
      if (seen.has(ch) || !TARGET_CHAR_RE.test(ch)) continue;
      seen.add(ch);
      if (KANA_RE.test(ch)) kanaChars.push(ch);
      else kanjiChars.push(ch);
    }

    const ordered = [...kanjiChars, ...kanaChars].slice(0, 10);
    const out: KanjiWritingInfo[] = [];
    for (const ch of ordered) {
      const info = this.lookupChar(ch, vocabEngine);
      if (info) out.push(info);
    }
    return out;
  }
}
