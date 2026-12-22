// 붙임 문서(피해 경위서, 피해 명세서, 사진대지)를 HWPX 로 만든다.
import { strToU8, zipSync } from "fflate";
import { escapeXml, widthOf } from "./hwpx.js";

const LANGS = ["HANGUL", "LATIN", "HANJA", "JAPANESE", "OTHER", "SYMBOL", "USER"];
const lower = (n) => LANGS.map((l) => `${l.toLowerCase()}="${n}"`).join(" ");
const XML = '<?xml version="1.0" encoding="UTF-8" standalone="yes" ?>';
const NS = [
  ["hs", "2011/section"], ["hp", "2011/paragraph"], ["hc", "2011/core"], ["hh", "2011/head"],
].map(([p, u]) => `xmlns:${p}="http://www.hancom.co.kr/hwpml/${u}"`).join(" ");

const PAGE = { width: 59528, height: 84188, side: 5669, top: 5669, bottom: 4252, header: 2835 };
const BODY = PAGE.width - PAGE.side * 2;

// 글자 모양: [크기(1/100pt), 굵게]
const CHARS = { body: [1100, false], title: [1800, true], heading: [1200, true], label: [1000, true], cell: [1000, false], small: [900, false] };
// 문단 모양: [맞춤, 줄 간격(%), 위 여백, 아래 여백]
const PARAS = { body: ["JUSTIFY", 170, 0, 300], title: ["CENTER", 160, 400, 1200], heading: ["LEFT", 160, 900, 200], center: ["CENTER", 140, 0, 0], left: ["LEFT", 150, 0, 0], right: ["RIGHT", 170, 200, 0] };
const FILLS = [["NONE", null], ["SOLID", null], ["SOLID", "#F0F0EC"]];
const charId = (k) => Object.keys(CHARS).indexOf(k);
const paraId = (k) => Object.keys(PARAS).indexOf(k);

const face = (id, name) =>
  `<hh:font id="${id}" face="${name}" type="TTF" isEmbedded="0"><hh:typeInfo familyType="FCAT_GOTHIC" weight="6" proportion="4" contrast="0" strokeVariation="1" armStyle="1" letterform="1" midline="1" xHeight="1"/></hh:font>`;

const HEADER = `${XML}<hh:head ${NS} version="1.4" secCnt="1"><hh:beginNum page="1" footnote="1" endnote="1" pic="1" tbl="1" equation="1"/><hh:refList>
<hh:fontfaces itemCnt="7">${LANGS.map((l) => `<hh:fontface lang="${l}" fontCnt="1">${face(0, "맑은 고딕")}</hh:fontface>`).join("")}</hh:fontfaces>
<hh:borderFills itemCnt="${FILLS.length}">${FILLS.map(([type, color], i) =>
  `<hh:borderFill id="${i + 1}" threeD="0" shadow="0" centerLine="NONE" breakCellSeparateLine="0"><hh:slash type="NONE" Crooked="0" isCounter="0"/><hh:backSlash type="NONE" Crooked="0" isCounter="0"/>${
    ["left", "right", "top", "bottom"].map((s) => `<hh:${s}Border type="${type}" width="0.12 mm" color="#555555"/>`).join("")}<hh:diagonal type="SOLID" width="0.1 mm" color="#000000"/>${
    color ? `<hc:fillBrush><hc:winBrush faceColor="${color}" hatchColor="#999999" alpha="0"/></hc:fillBrush>` : ""}</hh:borderFill>`).join("")}</hh:borderFills>
<hh:charProperties itemCnt="${Object.keys(CHARS).length}">${Object.values(CHARS).map(([size, bold], i) =>
  `<hh:charPr id="${i}" height="${size}" textColor="#000000" shadeColor="none" useFontSpace="0" useKerning="0" symMark="NONE" borderFillIDRef="1"><hh:fontRef ${lower(0)}/><hh:ratio ${lower(100)}/><hh:spacing ${lower(0)}/><hh:relSz ${lower(100)}/><hh:offset ${lower(0)}/>${bold ? "<hh:bold/>" : ""}</hh:charPr>`).join("")}</hh:charProperties>
<hh:tabProperties itemCnt="1"><hh:tabPr id="0" autoTabLeft="0" autoTabRight="0"/></hh:tabProperties>
<hh:numberings itemCnt="1"><hh:numbering id="1" start="0">${[1, 2, 3, 4, 5, 6, 7].map((l) => `<hh:paraHead start="1" level="${l}" align="LEFT" useInstWidth="1" autoIndent="1" widthAdjust="0" textOffsetType="PERCENT" textOffset="50" numFormat="DIGIT" charPrIDRef="4294967295" checkable="0"/>`).join("")}</hh:numbering></hh:numberings>
<hh:paraProperties itemCnt="${Object.keys(PARAS).length}">${Object.values(PARAS).map(([align, line, prev, next], i) =>
  `<hh:paraPr id="${i}" tabPrIDRef="0" condense="0" fontLineHeight="0" snapToGrid="0" suppressLineNumbers="0" checked="0" textDir="AUTO"><hh:align horizontal="${align}" vertical="BASELINE"/><hh:heading type="NONE" idRef="0" level="0"/><hh:breakSetting breakLatinWord="KEEP_WORD" breakNonLatinWord="KEEP_WORD" widowOrphan="0" keepWithNext="${i === paraId("heading") ? 1 : 0}" keepLines="0" pageBreakBefore="0" lineWrap="BREAK"/><hh:autoSpacing eAsianEng="0" eAsianNum="0"/><hh:margin><hc:intent value="0" unit="HWPUNIT"/><hc:left value="0" unit="HWPUNIT"/><hc:right value="0" unit="HWPUNIT"/><hc:prev value="${prev}" unit="HWPUNIT"/><hc:next value="${next}" unit="HWPUNIT"/></hh:margin><hh:lineSpacing type="PERCENT" value="${line}" unit="HWPUNIT"/><hh:border borderFillIDRef="1" offsetLeft="0" offsetRight="0" offsetTop="0" offsetBottom="0" connect="0" ignoreMargin="0"/></hh:paraPr>`).join("")}</hh:paraProperties>
<hh:styles itemCnt="1"><hh:style id="0" type="PARA" name="바탕글" engName="Normal" paraPrIDRef="0" charPrIDRef="0" nextStyleIDRef="0" langID="1042" lockForm="0"/></hh:styles>
</hh:refList><hh:compatibleDocument targetProgram="HWP201X"><hh:layoutCompatibility/></hh:compatibleDocument><hh:docOption><hh:linkinfo path="" pageInherit="0" footnoteInherit="0"/></hh:docOption><hh:trackchageConfig flags="56"/></hh:head>`;

const SECTION_PROPS = `<hp:secPr id="" textDirection="HORIZONTAL" spaceColumns="1134" tabStop="8000" outlineShapeIDRef="1" memoShapeIDRef="0" textVerticalWidthHead="0" masterPageCnt="0"><hp:grid lineGrid="0" charGrid="0" wonggojiFormat="0"/><hp:startNum pageStartsOn="BOTH" page="0" pic="0" tbl="0" equation="0"/><hp:visibility hideFirstHeader="0" hideFirstFooter="0" hideFirstMasterPage="0" border="SHOW_ALL" fill="SHOW_ALL" hideFirstPageNum="0" hideFirstEmptyLine="0" showLineNumber="0"/><hp:pagePr landscape="WIDELY" width="${PAGE.width}" height="${PAGE.height}" gutterType="LEFT_ONLY"><hp:margin header="${PAGE.header}" footer="${PAGE.header}" gutter="0" left="${PAGE.side}" right="${PAGE.side}" top="${PAGE.top}" bottom="${PAGE.bottom}"/></hp:pagePr>${["footNotePr", "endNotePr"].map((n) =>
  `<hp:${n}><hp:autoNumFormat type="DIGIT" userChar="" prefixChar="" suffixChar=")" supscript="0"/><hp:noteLine length="-1" type="SOLID" width="0.12 mm" color="#000000"/><hp:noteSpacing betweenNotes="283" belowLine="567" aboveLine="850"/><hp:numbering type="CONTINUOUS" newNum="1"/><hp:placement place="${n === "footNotePr" ? "EACH_COLUMN" : "END_OF_DOCUMENT"}" beneathText="0"/></hp:${n}>`).join("")}</hp:secPr><hp:ctrl><hp:colPr id="" type="NEWSPAPER" layout="LEFT" colCount="1" sameSz="1" sameGap="0"/></hp:ctrl>`;

const textXml = (s) => String(s ?? "").split("\n").map(escapeXml).join("<hp:lineBreak/>");
const run = (char, inner) => `<hp:run charPrIDRef="${charId(char)}">${inner}</hp:run>`;
const para = (paraKey, inner) => `<hp:p id="0" paraPrIDRef="${paraId(paraKey)}" styleIDRef="0" pageBreak="0" columnBreak="0" merged="0">${inner}</hp:p>`;
const line = (paraKey, char, text) => para(paraKey, run(char, `<hp:t>${textXml(text)}</hp:t>`));

function cell({ content, col, row, width, height, fill = 2 }) {
  return `<hp:tc name="" header="0" hasMargin="0" protect="0" editable="0" dirty="0" borderFillIDRef="${fill}"><hp:subList id="" textDirection="HORIZONTAL" lineWrap="BREAK" vertAlign="CENTER" linkListIDRef="0" linkListNextIDRef="0" textWidth="0" textHeight="0" hasTextRef="0" hasNumRef="0">${content}</hp:subList><hp:cellAddr colAddr="${col}" rowAddr="${row}"/><hp:cellSpan colSpan="1" rowSpan="1"/><hp:cellSz width="${width}" height="${height}"/><hp:cellMargin left="510" right="510" top="200" bottom="200"/></hp:tc>`;
}

function table(id, rows, cols) {
  const height = rows.reduce((n, r) => n + r.height, 0);
  const tbl = `<hp:tbl id="${id}" zOrder="0" numberingType="TABLE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" pageBreak="CELL" repeatHeader="1" rowCnt="${rows.length}" colCnt="${cols}" cellSpacing="0" borderFillIDRef="2" noAdjust="0"><hp:sz width="${BODY}" widthRelTo="ABSOLUTE" height="${height}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:inMargin left="510" right="510" top="141" bottom="141"/>${rows.map((r) => `<hp:tr>${r.cells}</hp:tr>`).join("")}</hp:tbl>`;
  return para("left", run("cell", `${tbl}<hp:t></hp:t>`));
}

function columnWidths(rows, cols) {
  const need = Array.from({ length: cols }, (_, c) => Math.min(44, Math.max(6, ...rows.map((r) => widthOf(String(r[c] ?? ""))))));
  const total = need.reduce((a, b) => a + b, 0);
  const widths = need.map((n) => Math.round((BODY * n) / total));
  widths[cols - 1] += BODY - widths.reduce((a, b) => a + b, 0);
  return widths;
}

function dataTable(id, block) {
  const head = block.head?.length ? [block.head] : [];
  const all = [...head, ...block.rows];
  const cols = Math.max(...all.map((r) => r.length));
  const widths = columnWidths(all, cols);
  const rows = all.map((r, row) => {
    const isHead = row < head.length;
    const lines = Math.max(1, ...widths.map((w, c) => Math.ceil((widthOf(String(r[c] ?? "")) * 520) / (w - 1100))));
    const height = 700 + lines * 1500;
    return {
      height,
      cells: widths.map((width, col) => {
        const label = isHead || (!head.length && col === 0);
        return cell({ content: line(label ? "center" : "left", label ? "label" : "cell", r[col] ?? ""), col, row, width, height, fill: label ? 3 : 2 });
      }).join(""),
    };
  });
  return table(id, rows, cols);
}

function picture(id, name, photo) {
  const maxW = BODY - 1400;
  const maxH = 25500; // 설명이 두 줄이어도 한 쪽에 두 장씩 들어간다
  const scale = Math.min(maxW / photo.width, maxH / photo.height);
  const w = Math.round(photo.width * scale);
  const h = Math.round(photo.height * scale);
  const matrix = (n) => `<hc:${n} e1="1" e2="0" e3="0" e4="0" e5="1" e6="0"/>`;
  return {
    height: h,
    xml: `<hp:pic id="${id}" zOrder="0" numberingType="PICTURE" textWrap="TOP_AND_BOTTOM" textFlow="BOTH_SIDES" lock="0" dropcapstyle="None" href="" groupLevel="0" instid="${id}" reverse="0"><hp:offset x="0" y="0"/><hp:orgSz width="${w}" height="${h}"/><hp:curSz width="${w}" height="${h}"/><hp:flip horizontal="0" vertical="0"/><hp:rotationInfo angle="0" centerX="${w >> 1}" centerY="${h >> 1}" rotateimage="1"/><hp:renderingInfo>${matrix("transMatrix")}${matrix("scaMatrix")}${matrix("rotMatrix")}</hp:renderingInfo><hc:img binaryItemIDRef="${name}" bright="0" contrast="0" effect="REAL_PIC" alpha="0"/><hp:imgRect><hc:pt0 x="0" y="0"/><hc:pt1 x="${w}" y="0"/><hc:pt2 x="${w}" y="${h}"/><hc:pt3 x="0" y="${h}"/></hp:imgRect><hp:imgClip left="0" right="${photo.width * 75}" top="0" bottom="${photo.height * 75}"/><hp:inMargin left="0" right="0" top="0" bottom="0"/><hp:imgDim dimwidth="${photo.width * 75}" dimheight="${photo.height * 75}"/><hp:effects/><hp:sz width="${w}" widthRelTo="ABSOLUTE" height="${h}" heightRelTo="ABSOLUTE" protect="0"/><hp:pos treatAsChar="1" affectLSpacing="0" flowWithText="1" allowOverlap="0" holdAnchorAndSO="0" vertRelTo="PARA" horzRelTo="COLUMN" vertAlign="TOP" horzAlign="LEFT" vertOffset="0" horzOffset="0"/><hp:outMargin left="0" right="0" top="0" bottom="0"/><hp:shapeComment/></hp:pic>`,
  };
}

function photoTable(id, block, image) {
  const pic = picture(id + 500, image.name, image.photo);
  const captionHeight = 700 + Math.max(1, Math.ceil((widthOf(block.caption || "") * 520) / (BODY - 1100))) * 1500;
  return table(id, [
    { height: pic.height + 800, cells: cell({ content: para("center", run("cell", `${pic.xml}<hp:t></hp:t>`)), col: 0, row: 0, width: BODY, height: pic.height + 800 }) },
    { height: captionHeight, cells: cell({ content: line("center", "cell", block.caption || ""), col: 0, row: 1, width: BODY, height: captionHeight, fill: 3 }) },
  ], 1);
}

/**
 * doc: { title, blocks: [{type:"heading"|"text", text} | {type:"table", head?, rows} | {type:"photo", photo, caption} | {type:"sign", date, name}] }
 * photos: { [사진 번호]: { bytes(JPEG), width, height } }
 */
export function buildAttachment(doc, photos) {
  const images = [];
  const body = [];
  let id = 1000;
  for (const b of doc.blocks) {
    id += 1;
    if (b.type === "heading") body.push(line("heading", "heading", b.text));
    else if (b.type === "text") body.push(...String(b.text).split(/\n{2,}/).map((t) => line("body", "body", t)));
    else if (b.type === "table" && b.rows?.length) body.push(dataTable(id, b), line("left", "small", ""));
    else if (b.type === "sign") body.push(line("right", "body", b.date), line("right", "body", `작성인   ${b.name || "              "}   (서명 또는 인)`));
    else if (b.type === "photo" && photos[b.photo]) {
      const image = { name: `image${images.length + 1}`, photo: photos[b.photo] };
      images.push(image);
      body.push(photoTable(id, b, image), line("left", "small", ""));
    }
  }
  // 끝에 남은 빈 줄이 빈 쪽을 만들지 않게 한다.
  const gap = line("left", "small", "");
  while (body.at(-1) === gap) body.pop();
  const title = para("title", run("title", `${SECTION_PROPS}<hp:t>${textXml(doc.title)}</hp:t>`));
  const item = (key, href, type, extra = "") => `<opf:item id="${key}" href="${href}" media-type="${type}"${extra}/>`;
  const files = {
    mimetype: [strToU8("application/hwp+zip"), { level: 0 }],
    "version.xml": strToU8(`${XML}<hv:HCFVersion xmlns:hv="http://www.hancom.co.kr/hwpml/2011/version" tagetApplication="WORDPROCESSOR" major="5" minor="1" micro="0" buildNumber="1" os="1" xmlVersion="1.4" application="ilson" appVersion="1.0"/>`),
    "META-INF/container.xml": strToU8(`${XML}<ocf:container xmlns:ocf="urn:oasis:names:tc:opendocument:xmlns:container" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf"><ocf:rootfiles><ocf:rootfile full-path="Contents/content.hpf" media-type="application/hwpml-package+xml"/></ocf:rootfiles></ocf:container>`),
    "Contents/content.hpf": strToU8(`${XML}<opf:package xmlns:opf="http://www.idpf.org/2007/opf/" xmlns:hpf="http://www.hancom.co.kr/schema/2011/hpf" version="" unique-identifier="" id=""><opf:metadata><opf:title>${escapeXml(doc.title)}</opf:title><opf:language>ko</opf:language></opf:metadata><opf:manifest>${item("header", "Contents/header.xml", "application/xml")}${images.map((i) => item(i.name, `BinData/${i.name}.jpg`, "image/jpeg", ' isEmbeded="1"')).join("")}${item("section0", "Contents/section0.xml", "application/xml")}</opf:manifest><opf:spine><opf:itemref idref="header" linear="yes"/><opf:itemref idref="section0" linear="yes"/></opf:spine></opf:package>`),
    "Contents/header.xml": strToU8(HEADER),
    "Contents/section0.xml": strToU8(`${XML}<hs:sec ${NS}>${title}${body.join("")}</hs:sec>`),
  };
  for (const i of images) files[`BinData/${i.name}.jpg`] = [i.photo.bytes, { level: 0 }];
  return zipSync(files, { level: 6 });
}
