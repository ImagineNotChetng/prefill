import type { JSONContent } from "@tiptap/react";
import { zipWriter } from "../download.ts";

const DOCX_MIME = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const attr = (s: string) => esc(s).replace(/"/g, "&quot;");

type Mark = { type?: string; attrs?: Record<string, unknown> };
type Node = JSONContent & { marks?: Mark[] };

function textRuns(text: string, marks: Mark[] = []): { xml: string; link?: string } {
  const href = marks.find((m) => m.type === "link")?.attrs?.href;
  const link = typeof href === "string" && /^(https?:|mailto:)/i.test(href) ? href : undefined;
  const props: string[] = [];
  if (marks.some((m) => m.type === "bold")) props.push("<w:b/>");
  if (marks.some((m) => m.type === "italic")) props.push("<w:i/>");
  if (marks.some((m) => m.type === "underline")) props.push('<w:u w:val="single"/>');
  if (marks.some((m) => m.type === "strike")) props.push("<w:strike/>");
  if (marks.some((m) => m.type === "code")) props.push('<w:rStyle w:val="Code"/>');
  const rPr = props.length ? `<w:rPr>${props.join("")}</w:rPr>` : "";
  const body = text
    .split("\n")
    .map((line, i) => (i ? "<w:br/>" : "") + `<w:t xml:space="preserve">${esc(line)}</w:t>`)
    .join("");
  return { xml: `<w:r>${rPr}${body}</w:r>`, link };
}

function buildDocument(title: string, root: JSONContent) {
  const links: { id: string; href: string }[] = [];
  let nextId = 3; // rId1 = styles.xml, rId2 = numbering.xml
  const relFor = (href: string) => {
    const found = links.find((l) => l.href === href);
    if (found) return found.id;
    const id = `rId${nextId++}`;
    links.push({ id, href });
    return id;
  };

  function inline(nodes: Node[] = []): string {
    return nodes
      .map((node) => {
        if (node.type === "text") {
          const run = textRuns(node.text ?? "", node.marks ?? []);
          if (run.link) return `<w:hyperlink r:id="${relFor(run.link)}" w:history="1">${run.xml}</w:hyperlink>`;
          return run.xml;
        }
        if (node.type === "hardBreak") return "<w:br/>";
        if (node.type === "code") return inline([{ ...node, type: "text", marks: [...(node.marks ?? []), { type: "code" }] }]);
        if (node.content?.length) return inline(node.content as Node[]);
        return "";
      })
      .join("");
  }

  type ParaOpts = { style?: string; numId?: number; level?: number; align?: string; border?: boolean };
  function paragraph(content: Node[] = [], opts: ParaOpts = {}): string {
    const pPr: string[] = [];
    if (opts.style) pPr.push(`<w:pStyle w:val="${opts.style}"/>`);
    if (opts.numId) {
      pPr.push(`<w:numPr><w:ilvl w:val="${opts.level ?? 0}"/><w:numId w:val="${opts.numId}"/></w:numPr>`);
    }
    if (opts.border) {
      pPr.push('<w:pBdr><w:bottom w:val="single" w:sz="6" w:space="1" w:color="999999"/></w:pBdr>');
    }
    if (opts.align && ["left", "center", "right", "justify"].includes(opts.align)) {
      pPr.push(`<w:jc w:val="${opts.align}"/>`);
    }
    return `<w:p>${pPr.length ? `<w:pPr>${pPr.join("")}</w:pPr>` : ""}${inline(content)}</w:p>`;
  }

  function plainText(node: Node): string {
    if (node.type === "text") return node.text ?? "";
    return (node.content ?? []).map((c) => plainText(c as Node)).join("");
  }

  function blocks(nodes: Node[] = [], ctx: { quote?: number; listLevel?: number } = {}): string {
    let out = "";
    for (const node of nodes) {
      const children = (node.content ?? []) as Node[];
      switch (node.type) {
        case "paragraph":
          out += paragraph(children, {
            style: ctx.quote ? "Quote" : undefined,
            align: typeof node.attrs?.textAlign === "string" ? node.attrs.textAlign : undefined,
          });
          break;
        case "heading": {
          const level = Math.min(6, Math.max(1, Number(node.attrs?.level) || 1));
          out += paragraph(children, {
            style: `Heading${level}`,
            align: typeof node.attrs?.textAlign === "string" ? node.attrs.textAlign : undefined,
          });
          break;
        }
        case "bulletList":
        case "orderedList": {
          const numId = node.type === "bulletList" ? 1 : 2;
          const level = ctx.listLevel ?? 0;
          const listItems = children.filter((c) => c.type === "listItem");
          for (const item of listItems) {
            const itemChildren = (item.content ?? []) as Node[];
            for (const child of itemChildren) {
              if (child.type === "paragraph") {
                out += paragraph((child.content ?? []) as Node[], {
                  numId,
                  level,
                  align: typeof child.attrs?.textAlign === "string" ? child.attrs.textAlign : undefined,
                });
              } else if (child.type === "bulletList" || child.type === "orderedList") {
                out += blocks([child], { ...ctx, listLevel: level + 1 });
              }
            }
          }
          break;
        }
        case "blockquote":
          out += blocks(children, { ...ctx, quote: (ctx.quote ?? 0) + 1 });
          break;
        case "codeBlock": {
          const code = plainText(node);
          const runs = code
            .split("\n")
            .map((line, i) => (i ? "<w:br/>" : "") + `<w:t xml:space="preserve">${esc(line)}</w:t>`)
            .join("");
          out += `<w:p><w:pPr><w:pStyle w:val="CodeBlock"/></w:pPr><w:r>${runs}</w:r></w:p>`;
          break;
        }
        case "horizontalRule":
          out += paragraph([], { border: true });
          break;
        case "table": {
          out += "<w:tbl>";
          out +=
            '<w:tblPr><w:tblW w:w="5000" w:type="pct"/><w:tblBorders>' +
            ["top", "left", "bottom", "right", "insideH", "insideV"]
              .map((side) => `<w:${side} w:val="single" w:sz="4" w:space="0" w:color="BFBFBF"/>`)
              .join("") +
            "</w:tblBorders></w:tblPr>";
          for (const row of children) {
            const cells = (row.content ?? []) as Node[];
            out += "<w:tr>";
            for (const cell of cells) {
              const header = cell.type === "tableHeader";
              out += "<w:tc>";
              if (header) out += '<w:tcPr><w:shd w:val="clear" w:color="auto" w:fill="F2F2F2"/></w:tcPr>';
              const cellChildren = (cell.content ?? []) as Node[];
              const cellXml = blocks(cellChildren);
              out += cellXml || paragraph([]);
              out += "</w:tc>";
            }
            out += "</w:tr>";
          }
          out += "</w:tbl>";
          // Word needs a paragraph after a table before the next block or section end.
          out += paragraph([]);
          break;
        }
        default:
          if (children.length) out += blocks(children, ctx);
      }
    }
    return out;
  }

  const titleParagraph = title.trim()
    ? `<w:p><w:pPr><w:pStyle w:val="Title"/></w:pPr><w:r><w:t xml:space="preserve">${esc(title)}</w:t></w:r></w:p>`
    : "";
  const body = titleParagraph + blocks((root.content ?? []) as Node[]) + (root.content?.length ? "" : paragraph([]));
  const documentXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
    `<w:body>${body}<w:sectPr><w:pgSz w:w="11906" w:h="16838"/><w:pgMar w:top="1440" w:right="1440" w:bottom="1440" w:left="1440" w:header="708" w:footer="708" w:gutter="0"/></w:sectPr></w:body></w:document>`;
  const relsXml =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
    '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/numbering" Target="numbering.xml"/>' +
    links
      .map(
        (l) =>
          `<Relationship Id="${l.id}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/hyperlink" Target="${attr(l.href)}" TargetMode="External"/>`,
      )
      .join("") +
    "</Relationships>";
  return { documentXml, relsXml };
}

function stylesXml(): string {
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    "<w:docDefaults><w:rPrDefault><w:rPr>" +
    '<w:rFonts w:ascii="Aptos" w:hAnsi="Aptos" w:cs="Aptos"/>' +
    '<w:sz w:val="22"/><w:szCs w:val="22"/>' +
    "</w:rPr></w:rPrDefault><w:pPrDefault><w:pPr>" +
    '<w:spacing w:after="160" w:line="276" w:lineRule="auto"/>' +
    "</w:pPr></w:pPrDefault></w:docDefaults>" +
    '<w:style w:type="paragraph" w:default="1" w:styleId="Normal"><w:name w:val="Normal"/><w:qFormat/></w:style>' +
    '<w:style w:type="paragraph" w:styleId="Title"><w:name w:val="Title"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>' +
    '<w:pPr><w:spacing w:after="280"/></w:pPr><w:rPr><w:b/><w:sz w:val="56"/><w:szCs w:val="56"/></w:rPr></w:style>' +
    [1, 2, 3, 4, 5, 6]
      .map(
        (level) =>
          `<w:style w:type="paragraph" w:styleId="Heading${level}"><w:name w:val="heading ${level}"/><w:basedOn w:val="Normal"/><w:next w:val="Normal"/><w:qFormat/>` +
          `<w:pPr><w:keepNext/><w:spacing w:before="${level === 1 ? 280 : 220}" w:after="120"/><w:outlineLvl w:val="${level - 1}"/></w:pPr>` +
          `<w:rPr><w:b/><w:sz w:val="${Math.max(22, 34 - level * 4)}"/><w:szCs w:val="${Math.max(22, 34 - level * 4)}"/></w:rPr></w:style>`,
      )
      .join("") +
    '<w:style w:type="paragraph" w:styleId="Quote"><w:name w:val="Quote"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
    '<w:pPr><w:pBdr><w:left w:val="single" w:sz="12" w:space="10" w:color="BFBFBF"/></w:pBdr><w:ind w:left="360"/></w:pPr>' +
    "<w:rPr><w:i/></w:rPr></w:style>" +
    '<w:style w:type="paragraph" w:styleId="CodeBlock"><w:name w:val="Code Block"/><w:basedOn w:val="Normal"/><w:qFormat/>' +
    '<w:pPr><w:pBdr><w:top w:val="single" w:sz="4" w:space="4" w:color="DDDDDD"/><w:left w:val="single" w:sz="4" w:space="4" w:color="DDDDDD"/><w:bottom w:val="single" w:sz="4" w:space="4" w:color="DDDDDD"/><w:right w:val="single" w:sz="4" w:space="4" w:color="DDDDDD"/></w:pBdr>' +
    '<w:shd w:val="clear" w:color="auto" w:fill="F5F5F5"/></w:pPr>' +
    '<w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/><w:sz w:val="20"/><w:szCs w:val="20"/></w:rPr></w:style>' +
    '<w:style w:type="character" w:styleId="Code"><w:name w:val="Code"/><w:rPr><w:rFonts w:ascii="Consolas" w:hAnsi="Consolas" w:cs="Consolas"/></w:rPr></w:style>' +
    "</w:styles>"
  );
}

function numberingXml(): string {
  const levels = Array.from({ length: 6 }, (_, l) => {
    const left = 720 + l * 360;
    return (
      `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="bullet"/><w:lvlText w:val="•"/><w:lvlJc w:val="left"/>` +
      `<w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr>` +
      '<w:rPr><w:rFonts w:ascii="Symbol" w:hAnsi="Symbol" w:hint="default"/><w:sz w:val="20"/></w:rPr></w:lvl>'
    );
  }).join("");
  const ordered = Array.from({ length: 6 }, (_, l) => {
    const left = 720 + l * 360;
    return (
      `<w:lvl w:ilvl="${l}"><w:start w:val="1"/><w:numFmt w:val="decimal"/><w:lvlText w:val="%${l + 1}."/><w:lvlJc w:val="left"/>` +
      `<w:pPr><w:ind w:left="${left}" w:hanging="360"/></w:pPr>` +
      '<w:rPr><w:sz w:val="22"/></w:rPr></w:lvl>'
    );
  }).join("");
  return (
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<w:numbering xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">' +
    `<w:abstractNum w:abstractNumId="0">${levels}</w:abstractNum>` +
    `<w:abstractNum w:abstractNumId="1">${ordered}</w:abstractNum>` +
    '<w:num w:numId="1"><w:abstractNumId w:val="0"/></w:num>' +
    '<w:num w:numId="2"><w:abstractNumId w:val="1"/></w:num>' +
    "</w:numbering>"
  );
}

/** Build a Word .docx file from a Tiptap JSON document, with the page title as the title. */
export function docxBlob(title: string, root: JSONContent): Blob {
  const { documentXml, relsXml } = buildDocument(title, root);
  const zip = zipWriter();
  const enc = new TextEncoder();
  const now = new Date();
  const iso = now.toISOString().replace(/\.\d{3}Z$/, "Z");
  zip.add(
    "[Content_Types].xml",
    enc.encode(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>' +
        '<Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>' +
        '<Override PartName="/word/numbering.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.numbering+xml"/>' +
        '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
        '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
        "</Types>",
    ),
    now,
  );
  zip.add(
    "_rels/.rels",
    enc.encode(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>' +
        '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
        '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
        "</Relationships>",
    ),
    now,
  );
  zip.add("word/document.xml", enc.encode(documentXml), now);
  zip.add("word/_rels/document.xml.rels", enc.encode(relsXml), now);
  zip.add("word/styles.xml", enc.encode(stylesXml()), now);
  zip.add("word/numbering.xml", enc.encode(numberingXml()), now);
  zip.add(
    "docProps/core.xml",
    enc.encode(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" ' +
        'xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" ' +
        'xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
        `<dc:title>${esc(title)}</dc:title><dc:creator>prefill Docs</dc:creator>` +
        `<dcterms:created xsi:type="dcterms:W3CDTF">${iso}</dcterms:created>` +
        `<dcterms:modified xsi:type="dcterms:W3CDTF">${iso}</dcterms:modified>` +
        "</cp:coreProperties>",
    ),
    now,
  );
  zip.add(
    "docProps/app.xml",
    enc.encode(
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties">' +
        "<Application>prefill Docs</Application></Properties>",
    ),
    now,
  );
  return new Blob([zip.finish()], { type: DOCX_MIME });
}
