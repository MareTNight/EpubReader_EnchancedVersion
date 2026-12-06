import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import JSZip from 'jszip';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const OUT_DIR = path.resolve(__dirname, '../resources/samples');
const OUT_FILE = path.join(OUT_DIR, 'sample-japanese-story.epub');

const chapter1 = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ja">
<head>
  <meta charset="UTF-8"/>
  <title>第一章 雨の日の図書館</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <h1><ruby>第一章<rt>だいいっしょう</rt></ruby> <ruby>雨<rt>あめ</rt></ruby>の<ruby>日<rt>ひ</rt></ruby>の<ruby>図書館<rt>としょかん</rt></ruby></h1>
  <p><ruby>外<rt>そと</rt></ruby>は<ruby>朝<rt>あさ</rt></ruby>からずっと<ruby>強<rt>つよ</rt></ruby>い<ruby>雨<rt>あめ</rt></ruby>が<ruby>降<rt>ふ</rt></ruby>り<ruby>続<rt>つづ</rt></ruby>いているにもかかわらず、<ruby>駅<rt>えき</rt></ruby>の<ruby>近<rt>ちか</rt></ruby>くにある<ruby>古<rt>ふる</rt></ruby>い<ruby>図書館<rt>としょかん</rt></ruby>には<ruby>思<rt>おも</rt></ruby>ったより<ruby>多<rt>おお</rt></ruby>くの<ruby>人<rt>ひと</rt></ruby>が<ruby>集<rt>あつ</rt></ruby>まっていた。</p>
  <p><ruby>私<rt>わたし</rt></ruby>は<ruby>今日<rt>きょう</rt></ruby>のうちに<ruby>レポート<rt>れぽーと</rt></ruby>を<ruby>書<rt>か</rt></ruby>き<ruby>終<rt>お</rt></ruby>えなければならないので、<ruby>窓際<rt>まどぎわ</rt></ruby>の<ruby>静<rt>しず</rt></ruby>かな<ruby>席<rt>せき</rt></ruby>を<ruby>探<rt>さが</rt></ruby>すことにした。<ruby>昨日<rt>きのう</rt></ruby>のうちに<ruby>資料<rt>しりょう</rt></ruby>を<ruby>調<rt>しら</rt></ruby>べておくつもりだったが、うっかり<ruby>寝<rt>ね</rt></ruby>ちゃったのだ。</p>
  <p>「しまった、ノートを<ruby>家<rt>いえ</rt></ruby>に<ruby>忘<rt>わす</rt></ruby>れてしまったかもしれない。」</p>
  <p><ruby>鞄<rt>かばん</rt></ruby>の<ruby>中<rt>なか</rt></ruby>を<ruby>何度<rt>なんど</rt></ruby><ruby>探<rt>さが</rt></ruby>しても<ruby>見<rt>み</rt></ruby>つからない。<ruby>諦<rt>あきら</rt></ruby>めるわけにはいかないので、<ruby>図書館<rt>としょかん</rt></ruby>の<ruby>蔵書<rt>ぞうしょ</rt></ruby>だけで<ruby>調<rt>しら</rt></ruby>べ<ruby>直<rt>なお</rt></ruby>すしかない。<ruby>幸<rt>さいわ</rt></ruby>い、この<ruby>図書館<rt>としょかん</rt></ruby>では<ruby>古<rt>ふる</rt></ruby>い<ruby>新聞<rt>しんぶん</rt></ruby>から<ruby>最新<rt>さいしん</rt></ruby>の<ruby>専門書<rt>せんもんしょ</rt></ruby>まで<ruby>自由<rt>じゆう</rt></ruby>に<ruby>読<rt>よ</rt></ruby>むことができる。</p>
  <p><ruby>本棚<rt>ほんだな</rt></ruby>の<ruby>間<rt>あいだ</rt></ruby>を<ruby>歩<rt>ある</rt></ruby>いているうちに、<ruby>見覚<rt>みおぼ</rt></ruby>えのある<ruby>青<rt>あお</rt></ruby>い<ruby>表紙<rt>ひょうし</rt></ruby>の<ruby>小説<rt>しょうせつ</rt></ruby>が<ruby>目<rt>め</rt></ruby>に<ruby>止<rt>と</rt></ruby>まった。それは<ruby>高校時代<rt>こうこうじだい</rt></ruby>に<ruby>友人<rt>ゆうじん</rt></ruby>から<ruby>勧<rt>すす</rt></ruby>められた<ruby>本<rt>ほん</rt></ruby>に<ruby>違<rt>ちが</rt></ruby>いない。<ruby>忙<rt>いそが</rt></ruby>しいからといって、<ruby>面白<rt>おもしろ</rt></ruby>そうな<ruby>本<rt>ほん</rt></ruby>を<ruby>無視<rt>むし</rt></ruby>するわけにはいかなかった。</p>
  <p><ruby>表紙<rt>ひょうし</rt></ruby>をそっと<ruby>開<rt>ひら</rt></ruby>いてみると、<ruby>最初<rt>さいしょ</rt></ruby>のページに<ruby>誰<rt>だれ</rt></ruby>かが<ruby>鉛筆<rt>えんぴつ</rt></ruby>で<ruby>書<rt>か</rt></ruby>いたらしい<ruby>小<rt>ちい</rt></ruby>さな<ruby>メモ<rt>めも</rt></ruby>が<ruby>挟<rt>はさ</rt></ruby>まっていた。<ruby>図書館<rt>としょかん</rt></ruby>の<ruby>本<rt>ほん</rt></ruby>に<ruby>書<rt>か</rt></ruby>き<ruby>込<rt>こ</rt></ruby>みをしてはいけないはずだが、それは<ruby>栞<rt>しおり</rt></ruby>のような<ruby>紙片<rt>しへん</rt></ruby>だった。</p>
  <p>「<ruby>言葉<rt>ことば</rt></ruby>というものは、<ruby>使<rt>つか</rt></ruby>えば<ruby>使<rt>つか</rt></ruby>うほど<ruby>深<rt>ふか</rt></ruby>みが<ruby>増<rt>ま</rt></ruby>していくものだ。<ruby>難<rt>むずか</rt></ruby>しい<ruby>文法<rt>ぶんぽう</rt></ruby>であっても、<ruby>物語<rt>ものがたり</rt></ruby>の<ruby>中<rt>なか</rt></ruby>で<ruby>出会<rt>であ</rt></ruby>うたびに<ruby>自然<rt>しぜん</rt></ruby>と<ruby>身<rt>み</rt></ruby>についていく。」</p>
  <p><ruby>私<rt>わたし</rt></ruby>にとって、その<ruby>一文<rt>いちぶん</rt></ruby>はまるで<ruby>自分<rt>じぶん</rt></ruby>に<ruby>向<rt>む</rt></ruby>けて<ruby>書<rt>か</rt></ruby>かれたかのように<ruby>感<rt>かん</rt></ruby>じられた。<ruby>雨音<rt>あまおと</rt></ruby>を<ruby>聞<rt>き</rt></ruby>きながら、<ruby>毎日<rt>まいにち</rt></ruby><ruby>少<rt>すこ</rt></ruby>しずつでも<ruby>日本語<rt>にほんご</rt></ruby>の<ruby>本<rt>ほん</rt></ruby>を<ruby>読<rt>よ</rt></ruby>み<ruby>続<rt>つづ</rt></ruby>けるようにしようと<ruby>心<rt>こころ</rt></ruby>に<ruby>決<rt>き</rt></ruby>めた。</p>
</body>
</html>`;

const chapter2 = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xml:lang="ja">
<head>
  <meta charset="UTF-8"/>
  <title>第二章 夕暮れの帰り道</title>
  <link rel="stylesheet" type="text/css" href="style.css"/>
</head>
<body>
  <h1><ruby>第二章<rt>だいにしょう</rt></ruby> <ruby>夕暮<rt>ゆうぐ</rt></ruby>れの<ruby>帰<rt>かえ</rt></ruby>り<ruby>道<rt>みち</rt></ruby></h1>
  <p><ruby>時計<rt>とけい</rt></ruby>を<ruby>見<rt>み</rt></ruby>ると、いつの<ruby>間<rt>ま</rt></ruby>にか<ruby>午後<rt>ごご</rt></ruby><ruby>六時<rt>ろくじ</rt></ruby>を<ruby>過<rt>す</rt></ruby>ぎていた。<ruby>集中<rt>しゅうちゅう</rt></ruby>していたせいで、<ruby>時間<rt>じかん</rt></ruby>が<ruby>経<rt>た</rt></ruby>つのもすっかり<ruby>忘<rt>わす</rt></ruby>れていたようだ。<ruby>完璧<rt>かんぺき</rt></ruby>に<ruby>仕上<rt>しあ</rt></ruby>がったわけではないが、<ruby>提出期限<rt>ていしゅつきげん</rt></ruby>までには<ruby>間<rt>ま</rt></ruby>に<ruby>合<rt>あ</rt></ruby>いそうなのでほっとした。</p>
  <p><ruby>外<rt>そと</rt></ruby>へ<ruby>出<rt>で</rt></ruby>た<ruby>途端<rt>とたん</rt></ruby>、<ruby>雨<rt>あめ</rt></ruby>はすっかり<ruby>止<rt>や</rt></ruby>んでおり、<ruby>西<rt>にし</rt></ruby>の<ruby>空<rt>そら</rt></ruby>がオレンジ<ruby>色<rt>いろ</rt></ruby>に<ruby>染<rt>そ</rt></ruby>まっていた。<ruby>濡<rt>ぬ</rt></ruby>れた<ruby>アスファルト<rt>あすふぁると</rt></ruby>に<ruby>街灯<rt>がいとう</rt></ruby>が<ruby>映<rt>うつ</rt></ruby>り、<ruby>美<rt>うつく</rt></ruby>しい<ruby>景色<rt>けしき</rt></ruby>に<ruby>見<rt>み</rt></ruby>とれざるを<ruby>得<rt>え</rt></ruby>なかった。</p>
  <p><ruby>駅<rt>えき</rt></ruby>に<ruby>向<rt>む</rt></ruby>かう<ruby>途中<rt>とちゅう</rt></ruby>、コーヒーの<ruby>良<rt>よ</rt></ruby>い<ruby>香<rt>かお</rt></ruby>りがする<ruby>喫茶店<rt>きっさてん</rt></ruby>の<ruby>前<rt>まえ</rt></ruby>を<ruby>通<rt>とお</rt></ruby>った。<ruby>疲<rt>つか</rt></ruby>れていることだし、<ruby>少<rt>すこ</rt></ruby>し<ruby>休憩<rt>きゅうけい</rt></ruby>してから<ruby>帰<rt>かえ</rt></ruby>ろうと<ruby>思<rt>おも</rt></ruby>ってドアを<ruby>開<rt>あ</rt></ruby>けた。</p>
  <p>「いらっしゃいませ。<ruby>雨<rt>あめ</rt></ruby>が<ruby>上<rt>あ</rt></ruby>がってよかったですね。」</p>
  <p><ruby>店主<rt>てんしゅ</rt></ruby>は<ruby>優<rt>やさ</rt></ruby>しそうに<ruby>微笑<rt>ほほえ</rt></ruby>みながら、<ruby>温<rt>あたた</rt></ruby>かいブレンドコーヒーを<ruby>運<rt>はこ</rt></ruby>んでくれた。<ruby>最初<rt>さいしょ</rt></ruby>は<ruby>大変<rt>たいへん</rt></ruby>な<ruby>一日<rt>いちにち</rt></ruby>になるかと<ruby>思<rt>おも</rt></ruby>いきや、<ruby>結果的<rt>けっかてき</rt></ruby>にはとても<ruby>充実<rt>じゅうじつ</rt></ruby>した<ruby>時間<rt>じかん</rt></ruby>を<ruby>過<rt>す</rt></ruby>ごすことができた。<ruby>明日<rt>あした</rt></ruby>からも<ruby>焦<rt>あせ</rt></ruby>らずに、一歩ずつ<ruby>前<rt>まえ</rt></ruby>へ<ruby>進<rt>すす</rt></ruby>んでいくに<ruby>限<rt>かぎ</rt></ruby>る。</p>
</body>
</html>`;

const css = `
body { font-family: serif; line-height: 1.9; }
h1 { font-size: 1.4em; margin-bottom: 1em; }
p { text-indent: 1em; margin: 0.4em 0; }
`;

const coverSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="420" height="600" viewBox="0 0 420 600">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0%" stop-color="#1e293b"/>
      <stop offset="100%" stop-color="#0f766e"/>
    </linearGradient>
  </defs>
  <rect width="420" height="600" fill="url(#bg)"/>
  <rect x="24" y="24" width="372" height="552" fill="none" stroke="rgba(255,255,255,0.28)" stroke-width="2" rx="8"/>
  <text x="210" y="210" text-anchor="middle" fill="#f8fafc" font-size="38" font-family="serif" font-weight="bold">雨の日の図書館</text>
  <text x="210" y="265" text-anchor="middle" fill="#99f6e4" font-size="18" font-family="sans-serif">日本語文法サンプル小説</text>
  <text x="210" y="510" text-anchor="middle" fill="#cbd5e1" font-size="14" font-family="sans-serif">Ttsu Grammar Reader Sample EPUB</text>
</svg>`;

const containerXml = `<?xml version="1.0" encoding="UTF-8"?>
<container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container">
  <rootfiles>
    <rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/>
  </rootfiles>
</container>`;

const contentOpf = `<?xml version="1.0" encoding="UTF-8"?>
<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="bookid">
  <metadata xmlns:dc="http://purl.org/dc/elements/1.1/">
    <dc:identifier id="bookid">urn:uuid:ttsu-grammar-sample-001</dc:identifier>
    <dc:title>雨の日の図書館 (Sample Japanese EPUB)</dc:title>
    <dc:creator>Ttsu Grammar Reader</dc:creator>
    <dc:language>ja</dc:language>
    <meta property="dcterms:modified">2026-12-05T10:00:00Z</meta>
    <meta name="cover" content="cover-image"/>
  </metadata>
  <manifest>
    <item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/>
    <item id="css" href="style.css" media-type="text/css"/>
    <item id="cover-image" href="cover.svg" media-type="image/svg+xml" properties="cover-image"/>
    <item id="ch1" href="chapter1.xhtml" media-type="application/xhtml+xml"/>
    <item id="ch2" href="chapter2.xhtml" media-type="application/xhtml+xml"/>
  </manifest>
  <spine page-progression-direction="rtl">
    <itemref idref="ch1"/>
    <itemref idref="ch2"/>
  </spine>
</package>`;

const navXhtml = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE html>
<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops" xml:lang="ja">
<head><meta charset="UTF-8"/><title>目次</title></head>
<body>
  <nav epub:type="toc" id="toc">
    <h1>目次</h1>
    <ol>
      <li><a href="chapter1.xhtml">第一章 雨の日の図書館</a></li>
      <li><a href="chapter2.xhtml">第二章 夕暮れの帰り道</a></li>
    </ol>
  </nav>
</body>
</html>`;

const zip = new JSZip();
zip.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
zip.file('META-INF/container.xml', containerXml);
zip.file('OEBPS/content.opf', contentOpf);
zip.file('OEBPS/nav.xhtml', navXhtml);
zip.file('OEBPS/style.css', css);
zip.file('OEBPS/cover.svg', coverSvg);
zip.file('OEBPS/chapter1.xhtml', chapter1);
zip.file('OEBPS/chapter2.xhtml', chapter2);

fs.mkdirSync(OUT_DIR, { recursive: true });
const buf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
fs.writeFileSync(OUT_FILE, buf);
console.log(`Built sample EPUB: ${OUT_FILE} (${buf.length} bytes)`);
