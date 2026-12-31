import type { CoreVocabEngine } from './vocabEngineCore';
import {
  stripVietnameseDiacritics,
  toHiraganaNorm,
  type JishoKanjiCard,
  type JishoRadicalGroup,
  type JishoRadicalItem,
  type JishoRadicalKanjiHit,
  type JishoRadicalMatchResult,
  type ParsedJishoQuery,
} from './jishoSearchCore';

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
const KANJI_CHAR_RE = /[\u4E00-\u9FFF\u3400-\u4DBF]/;
const TARGET_CHAR_RE = /[\u3041-\u3096\u30A1-\u30FA\u4E00-\u9FFF\u3400-\u4DBF]/;

const JLPT_KANJI_RANK: Record<string, number> = {
  N5: 5,
  N4: 4,
  N3: 3,
  N2: 2,
  N1: 1,
  other: 0,
};

// Explicit stroke counts for Kangxi radical variants & shapes not listed as standalone KanjiVG entries
const RADICAL_STROKE_OVERRIDE: Record<string, number> = {
  一: 1, 丨: 1, 丶: 1, 丿: 1, 乙: 1, 亅: 1,
  二: 2, 亠: 2, 人: 2, 亻: 2, 儿: 2, 入: 2, 八: 2, 冂: 2, 冖: 2, 冫: 2,
  几: 2, 凵: 2, 刀: 2, 刂: 2, 力: 2, 勹: 2, 匕: 2, 匚: 2, 十: 2, 卜: 2, 卩: 2, 厂: 2, 厶: 2, 又: 2,
  口: 3, 囗: 3, 土: 3, 士: 3, 夂: 3, 夕: 3, 大: 3, 女: 3, 子: 3, 宀: 3, 寸: 3, 小: 3,
  尢: 3, 尸: 3, 山: 3, 川: 3, 巛: 3, 工: 3, 己: 3, 巾: 3, 干: 3, 幺: 3, 广: 3, 廴: 3,
  廾: 3, 弋: 3, 弓: 3, 彐: 3, 彡: 3, 彳: 3, 忄: 3, 扌: 3, 氵: 3, 犭: 3, 艹: 3, 辶: 3, 阝: 3,
  心: 4, 㣺: 4, 戈: 4, 戸: 4, 戶: 4, 手: 4, 支: 4, 攵: 4, 文: 4, 斗: 4, 斤: 4, 方: 4, 无: 4,
  日: 4, 曰: 4, 月: 4, 木: 4, 欠: 4, 止: 4, 歹: 4, 殳: 4, 母: 4, 比: 4, 毛: 4, 氏: 4, 气: 4,
  水: 4, 火: 4, 灬: 4, 爪: 4, 爫: 4, 父: 4, 爻: 4, 片: 4, 牙: 4, 牛: 4, 牜: 4, 犬: 4, 王: 4, 礻: 4,
  玄: 5, 玉: 5, 瓜: 5, 瓦: 5, 甘: 5, 生: 5, 用: 5, 田: 5, 疋: 5, 疒: 5, 癶: 5, 白: 5,
  皮: 5, 皿: 5, 目: 5, 矛: 5, 矢: 5, 石: 5, 示: 5, 禾: 5, 穴: 5, 立: 5, 罒: 5, 衤: 5,
  竹: 6, '⺮': 6, 米: 6, 糸: 6, 缶: 6, 网: 6, 羊: 6, 羽: 6, 老: 6, 而: 6, 耒: 6, 耳: 6,
  肉: 6, 臣: 6, 自: 6, 至: 6, 臼: 6, 舌: 6, 舟: 6, 艮: 6, 色: 6, 艸: 6, 虍: 6, 虫: 6, 血: 6, 行: 6, 衣: 6, 西: 6,
  見: 7, 角: 7, 言: 7, 谷: 7, 豆: 7, 豕: 7, 貝: 7, 赤: 7, 走: 7, 足: 7, 身: 7, 車: 7, 辛: 7,
  辰: 7, 辵: 7, 邑: 7, 酉: 7, 釆: 7, 里: 7, 麦: 7,
  金: 8, 長: 8, 門: 8, 阜: 8, 隶: 8, 隹: 8, 雨: 8, 青: 8, 非: 8, 飠: 8,
  面: 9, 革: 9, 韋: 9, 音: 9, 頁: 9, 風: 9, 飛: 9, 食: 9, 首: 9, 香: 9,
  馬: 10, 骨: 10, 高: 10, 髟: 10, 鬥: 10, 鬼: 10, 竜: 10,
  魚: 11, 鳥: 11, 鹿: 11, 麻: 11, 黄: 11, 黒: 11,
  歯: 12,
};

export class CoreKanjiStrokeEngine {
  private entries: Record<string, RawKanjiVgEntry> = {};
  private loaded = false;
  private radicalToKanji = new Map<string, Set<string>>();
  private kanjiToRadicals = new Map<string, Set<string>>();
  private cachedRadicalCatalog: JishoRadicalGroup[] | null = null;

  loadParsedBundle(bundle: RawKanjiVgBundle): void {
    this.entries = bundle.entries || {};
    this.loaded = true;
    this.buildRadicalIndex();
  }

  private buildRadicalIndex(): void {
    this.radicalToKanji.clear();
    this.kanjiToRadicals.clear();
    this.cachedRadicalCatalog = null;

    for (const [ch, rec] of Object.entries(this.entries)) {
      if (!KANJI_CHAR_RE.test(ch) || !rec.s?.length) continue;
      const rads = new Set<string>();
      if (rec.r && RADICAL_NAMES[rec.r]) rads.add(rec.r);
      if (RADICAL_NAMES[ch]) rads.add(ch);
      for (const p of rec.p || []) {
        if (RADICAL_NAMES[p]) rads.add(p);
      }
      if (rads.size === 0) continue;
      this.kanjiToRadicals.set(ch, rads);
      for (const r of rads) {
        let bucket = this.radicalToKanji.get(r);
        if (!bucket) {
          bucket = new Set<string>();
          this.radicalToKanji.set(r, bucket);
        }
        bucket.add(ch);
      }
    }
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

  /**
   * Returns all Kangxi radicals & common KanjiVG components grouped by stroke count (1-17)
   * to power the offline Jisho-style Multi-Radical Picker.
   */
  getRadicalCatalog(): JishoRadicalGroup[] {
    if (this.cachedRadicalCatalog) return this.cachedRadicalCatalog;

    const groups = new Map<number, JishoRadicalItem[]>();
    for (const [rad, [nameVi, nameEn]] of Object.entries(RADICAL_NAMES)) {
      const bucket = this.radicalToKanji.get(rad);
      if (!bucket || bucket.size === 0) continue;
      const strokes =
        RADICAL_STROKE_OVERRIDE[rad] ??
        this.entries[rad]?.s?.length ??
        0;
      if (strokes <= 0 || strokes > 17) continue;

      let list = groups.get(strokes);
      if (!list) {
        list = [];
        groups.set(strokes, list);
      }
      list.push({
        char: rad,
        strokes,
        nameVi,
        nameEn,
        count: bucket.size,
      });
    }

    const result: JishoRadicalGroup[] = Array.from(groups.entries())
      .sort((a, b) => a[0] - b[0])
      .map(([strokes, radicals]) => ({
        strokes,
        radicals: radicals.sort((a, b) => b.count - a.count),
      }));

    this.cachedRadicalCatalog = result;
    return result;
  }

  /**
   * Jisho-style Multi-Radical Narrowing:
   * Intersects Kanji containing ALL selected radicals and computes the remaining
   * co-occurring radicals so impossible radicals can be dimmed live.
   */
  findKanjiByRadicals(
    selectedRadicals: string[],
    vocabEngine?: CoreVocabEngine
  ): JishoRadicalMatchResult {
    const cleanSelected = Array.from(
      new Set((selectedRadicals || []).filter((r) => this.radicalToKanji.has(r)))
    );

    if (cleanSelected.length === 0) {
      return {
        selectedRadicals: [],
        kanji: [],
        availableRadicals: Array.from(this.radicalToKanji.keys()),
        totalCount: 0,
      };
    }

    // Start from smallest set for speed
    const sets = cleanSelected
      .map((r) => this.radicalToKanji.get(r)!)
      .sort((a, b) => a.size - b.size);

    const matchedChars: string[] = [];
    for (const ch of sets[0]) {
      let ok = true;
      for (let i = 1; i < sets.length; i++) {
        if (!sets[i].has(ch)) {
          ok = false;
          break;
        }
      }
      if (ok) matchedChars.push(ch);
    }

    const availableSet = new Set<string>(cleanSelected);
    for (const ch of matchedChars) {
      const rads = this.kanjiToRadicals.get(ch);
      if (!rads) continue;
      for (const r of rads) availableSet.add(r);
    }

    const hits: JishoRadicalKanjiHit[] = matchedChars.map((ch) => {
      const rec = this.entries[ch];
      const kd = vocabEngine?.getKanjiDetail(ch);
      return {
        char: ch,
        strokes: rec?.s?.length || kd?.strokes || 0,
        jlpt: kd?.jlpt || 'other',
        hanViet: rec?.hv || '',
        meaning: kd?.meanings?.slice(0, 2).join(', ') || '',
      };
    });

    hits.sort((a, b) => {
      const ja = JLPT_KANJI_RANK[a.jlpt] || 0;
      const jb = JLPT_KANJI_RANK[b.jlpt] || 0;
      if (a.strokes !== b.strokes) return a.strokes - b.strokes;
      if (jb !== ja) return jb - ja;
      return a.char.localeCompare(b.char);
    });

    return {
      selectedRadicals: cleanSelected,
      kanji: hits.slice(0, 240),
      availableRadicals: Array.from(availableSet),
      totalCount: hits.length,
    };
  }

  /**
   * Builds a rich Jisho-grade Kanji card combining KanjiVG stroke order, Hán Việt,
   * Kangxi radical/parts, visually confusable peers, AND top JMdict compound words.
   */
  getKanjiCard(
    ch: string,
    vocabEngine?: CoreVocabEngine,
    matchedBy: JishoKanjiCard['matchedBy'] = 'char'
  ): JishoKanjiCard | null {
    const base = this.lookupChar(ch, vocabEngine);
    if (!base) return null;
    const compounds = vocabEngine ? vocabEngine.getKanjiCompounds(ch, 10) : [];
    return {
      ...base,
      compounds,
      matchedBy,
    };
  }

  /**
   * Unified Jisho `#kanji` Search:
   *  1) Explicit Kanji characters in query (e.g. "心配 #kanji" -> 心, 配 in exact order!)
   *  2) Vietnamese Hán Việt search (diacritic-insensitive, single or multi-word like "tâm phối")
   *  3) On/Kun readings (Kana or Romaji, e.g. "kokoro", "しん")
   *  4) English meanings (e.g. "heart", "distribute")
   *  5) Filter-only browsing (#kanji #jlpt-n4, #kanji #strokes:4)
   */
  searchKanjiJisho(
    parsed: ParsedJishoQuery,
    vocabEngine?: CoreVocabEngine,
    fallbackWordKanji?: string[],
    limit = 20
  ): { cards: JishoKanjiCard[]; matchedHanVietChars: string[] } {
    if (!this.loaded) return { cards: [], matchedHanVietChars: [] };

    const term = parsed.cleanTerm;
    const explicitKanji: string[] = [];
    const seenExplicit = new Set<string>();
    for (const ch of Array.from(term)) {
      if (KANJI_CHAR_RE.test(ch) && !seenExplicit.has(ch)) {
        seenExplicit.add(ch);
        explicitKanji.push(ch);
      }
    }

    // 1. Explicit Kanji characters in query (exact Jisho "心配 #kanji" behavior!)
    if (explicitKanji.length > 0) {
      const cards: JishoKanjiCard[] = [];
      for (const ch of explicitKanji) {
        const card = this.getKanjiCard(ch, vocabEngine, 'char');
        if (!card) continue;
        if (parsed.jlpt && card.jlpt !== parsed.jlpt) continue;
        if (parsed.strokeFilter && card.strokeCount !== parsed.strokeFilter) continue;
        cards.push(card);
        if (cards.length >= limit) break;
      }
      return { cards, matchedHanVietChars: [] };
    }

    // 2. Empty text term -> Filter-only Kanji browse (e.g. "#kanji #jlpt-n5" or "#kanji #strokes:4")
    if (!term) {
      if (!parsed.jlpt && !parsed.strokeFilter && parsed.mode !== 'kanji') {
        return { cards: [], matchedHanVietChars: [] };
      }
      const candidates: Array<{ ch: string; rank: number; strokes: number }> = [];
      for (const [ch, rec] of Object.entries(this.entries)) {
        if (!KANJI_CHAR_RE.test(ch) || !rec.s?.length) continue;
        const kd = vocabEngine?.getKanjiDetail(ch);
        const jlpt = kd?.jlpt || 'other';
        if (parsed.jlpt && jlpt !== parsed.jlpt) continue;
        if (parsed.strokeFilter && rec.s.length !== parsed.strokeFilter) continue;
        if (!parsed.jlpt && !parsed.strokeFilter && jlpt === 'other') continue;
        candidates.push({
          ch,
          rank: JLPT_KANJI_RANK[jlpt] || 0,
          strokes: rec.s.length,
        });
      }
      candidates.sort((a, b) => {
        if (b.rank !== a.rank) return b.rank - a.rank;
        return a.strokes - b.strokes;
      });
      const cards: JishoKanjiCard[] = [];
      for (const item of candidates.slice(0, limit)) {
        const card = this.getKanjiCard(item.ch, vocabEngine, 'filter');
        if (card) cards.push(card);
      }
      return { cards, matchedHanVietChars: [] };
    }

    // 3. Semantic / Hán Việt / Reading / English search across all Kanji
    const termLower = term.toLowerCase();
    const termNoDiacritics = stripVietnameseDiacritics(term);
    const hvTokensRaw = termLower.split(/[\s,;/-]+/).filter((t) => t.length >= 2);
    const hvTokensNorm = termNoDiacritics.split(/[\s,;/-]+/).filter((t) => t.length >= 2);
    const readingNeedle = toHiraganaNorm(parsed.romajiKana || term).replace(/[*?＊？\s]/g, '');

    const scored: Array<{
      ch: string;
      score: number;
      matchedBy: JishoKanjiCard['matchedBy'];
      isHv: boolean;
    }> = [];

    for (const [ch, rec] of Object.entries(this.entries)) {
      if (!KANJI_CHAR_RE.test(ch) || !rec.s?.length) continue;
      if (parsed.strokeFilter && rec.s.length !== parsed.strokeFilter) continue;

      const kd = vocabEngine?.getKanjiDetail(ch);
      const jlpt = kd?.jlpt || 'other';
      if (parsed.jlpt && jlpt !== parsed.jlpt) continue;

      let score = 0;
      let matchedBy: JishoKanjiCard['matchedBy'] = 'meaning';
      let isHv = false;

      // 3a. Vietnamese Hán Việt match (unique feature!)
      if (rec.hv) {
        const hvParts = rec.hv.split(/[,/]/).map((p) => p.trim()).filter(Boolean);
        for (const hp of hvParts) {
          const hpLower = hp.toLowerCase();
          const hpNorm = stripVietnameseDiacritics(hp);
          if (hpLower === termLower) {
            score = Math.max(score, 160);
            matchedBy = 'hanviet';
            isHv = true;
          } else if (hpNorm === termNoDiacritics && termNoDiacritics.length >= 2) {
            score = Math.max(score, 130);
            matchedBy = 'hanviet';
            isHv = true;
          } else if (hvTokensRaw.length > 1 && hvTokensRaw.includes(hpLower)) {
            score = Math.max(score, 125);
            matchedBy = 'hanviet';
            isHv = true;
          } else if (hvTokensNorm.length > 1 && hvTokensNorm.includes(hpNorm)) {
            score = Math.max(score, 105);
            matchedBy = 'hanviet';
            isHv = true;
          }
        }
      }

      // 3b. On'yomi / Kun'yomi reading match
      if (kd && readingNeedle && /^[\u3040-\u309Fー]+$/.test(readingNeedle)) {
        const readings = [...(kd.on || '').split(/[、,\s]+/), ...(kd.kun || '').split(/[、,\s]+/)]
          .map((r) => toHiraganaNorm(r.replace(/[-.()]/g, '').trim()))
          .filter(Boolean);
        for (const r of readings) {
          if (r === readingNeedle) {
            score = Math.max(score, 135);
            matchedBy = 'reading';
          } else if (r.startsWith(readingNeedle) && readingNeedle.length >= 2) {
            score = Math.max(score, 85);
            matchedBy = 'reading';
          }
        }
      }

      // 3c. English meaning match
      if (kd?.meanings?.length && /^[a-z0-9\s'-]+$/i.test(term)) {
        for (const m of kd.meanings) {
          const ml = m.toLowerCase();
          if (ml === termLower) {
            score = Math.max(score, 145);
            matchedBy = 'meaning';
          } else if (
            termLower.length >= 3 &&
            new RegExp(`\\b${termLower.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`).test(ml)
          ) {
            score = Math.max(score, 100);
            matchedBy = 'meaning';
          } else if (termLower.length >= 4 && ml.includes(termLower)) {
            score = Math.max(score, 55);
            matchedBy = 'meaning';
          }
        }
      }

      if (score > 0) {
        score += (JLPT_KANJI_RANK[jlpt] || 0) * 6;
        if (rec.s.length <= 16) score += 2;
        scored.push({ ch, score, matchedBy, isHv });
      }
    }

    scored.sort((a, b) => b.score - a.score);
    const matchedHanVietChars = scored
      .filter((s) => s.isHv)
      .slice(0, 12)
      .map((s) => s.ch);

    const cards: JishoKanjiCard[] = [];
    const seenCard = new Set<string>();
    for (const item of scored.slice(0, limit)) {
      const card = this.getKanjiCard(item.ch, vocabEngine, item.matchedBy);
      if (card) {
        cards.push(card);
        seenCard.add(item.ch);
      }
    }

    // 4. Jisho sidebar enrichment: if we have room and words contained relevant Kanji, append them
    if (cards.length < 6 && fallbackWordKanji && fallbackWordKanji.length > 0 && parsed.mode !== 'kanji') {
      for (const ch of fallbackWordKanji) {
        if (seenCard.has(ch) || !KANJI_CHAR_RE.test(ch)) continue;
        const card = this.getKanjiCard(ch, vocabEngine, 'word');
        if (!card) continue;
        if (parsed.jlpt && card.jlpt !== parsed.jlpt) continue;
        if (parsed.strokeFilter && card.strokeCount !== parsed.strokeFilter) continue;
        seenCard.add(ch);
        cards.push(card);
        if (cards.length >= 10) break;
      }
    }

    return { cards, matchedHanVietChars };
  }
}
