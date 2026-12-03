import { richToMarkdown } from "./rich-to-markdown.js";
import { renderSnapshot } from "./chatgpt-to-markdown.js";

test("groups rows, preserves arrows, and renders cards and lists", () => {
  const md = richToMarkdown('<box gap={2}><row><box>**main.py**<caption>Entry point</caption></box><caption>50 lines</caption></row><row><box>**test.py**<caption>Tests</caption></box></row><icon name="arrow-down"/><card><title>Next</title><text>Deploy</text></card></box>');
  expect(md).toContain("**main.py**");
  expect(md).toContain("Entry point");
  expect(md).toContain("50 lines");
  expect(md).toContain("↓");
  expect(md).toMatch(/^<box data-markdown>\n\n[\s\S]*\n\n<\/box>$/);
  expect(md).not.toMatch(/<row|<caption|<icon|<card/);
  expect(richToMarkdown('<list marker="number"><list-item>First</list-item><list-item>Second</list-item></list>')).toMatch(/1\. First\n2\. Second/);
});

test("expands nested loops and selected answers without invoking callbacks", () => {
  const source = '{@body const questions=[{title:"Color?",options:["Red","Blue"],def:"Red"}]}\n{@body const [answers,setAnswers]=DIL.useState(questions.map(q=>q.def))}\n<card gap={2}>{#each questions as q,i}<box><title>{q.title}</title><radio-group value={answers[i]} onChange={v=>setAnswers(v)}>{#each q.options as opt}<radio value={opt}>{opt}</radio>{/each}</radio-group></box>{/each}</card>';
  const md = richToMarkdown(source, {view_state:{root:{answers:["Blue"]}}});
  expect(md).toContain("Color?");
  expect(md).toMatch(/Red.*recommended/i);
  expect(md).toMatch(/Blue.*selected/i);
  expect(md).not.toMatch(/\{@body|\{#each|setAnswers/);
});

test("evaluates bounded pure table expressions", () => {
  const source = '{@body const rows=[["A",4,3],["B",2,2]]}\n{@body const sorted=[...rows].sort((a,b)=>b[2]/b[1]-a[2]/a[1])}\n<table>{#each [["Name","Opened","Scored"]] as h}<table-row>{#each h as v}<table-cell>{v}</table-cell>{/each}</table-row>{/each}{#each sorted as t}<table-row><table-cell>{t[0]}</table-cell><table-cell>{t[1]}</table-cell><table-cell>{Math.round(100*t[2]/t[1])}%</table-cell></table-row>{/each}</table>';
  expect(richToMarkdown(source)).toContain("| B | 2 | 100% |\n| A | 4 | 75% |");
});

test("charts retain exact data and units; code and plain XML are protected", () => {
  const md = richToMarkdown('<Chart content={{"chartType":"bar","xKey":"name","series":[{"dataKey":"cost","label":"Cost","valuePrefix":"$"}],"data":[{"name":"A","cost":0.007621}]}}/>');
  expect(md).toContain("| A | $0.007621 |");
  for (const s of ['`<box gap={2}>literal</box>`','```xml\n<box gap={2}>literal</box>\n```','<box id="42"><text>XML</text></box>']) expect(richToMarkdown(s)).toBe(s);
  expect(richToMarkdown('<WritingBlock id="1"># Heading\n\nLiteral `<box>`</WritingBlock>')).toBe("<writing-block data-markdown>\n\n# Heading\n\nLiteral `<box>`\n\n</writing-block>");
  expect(richToMarkdown('<CodeBlock language="js">console.log("<box>");</CodeBlock>')).toBe('<code-block data-markdown>\n\n```js\nconsole.log("<box>");\n```\n\n</code-block>');
});

test("unsafe or unsupported programs are inert and preserved in a fenced fallback", () => {
  const input = '{@body const x=globalThis.process.exit(1)}\n<box gap={1}><text>{x}</text></box>';
  const md = richToMarkdown(input);
  expect(md).toContain("globalThis.process.exit");
  expect(md).toMatch(/\x60{3}/);
  expect(richToMarkdown('<Link url="javascript:alert(1)" title="Unsafe"/>')).not.toContain("](javascript:");
});

test("native snapshot converter normalizes assistant markup, not user code", () => {
  const messages = ["user","assistant"].map((role,i)=>({id:String(i),author:{role},content:{content_type:"text",parts:['<box gap={1}><text>Example</text></box>']},status:"finished_successfully"}));
  const md = renderSnapshot({title:"Test",conversation_id:"test",current_node:"1",page_info:{has_previous_page:false,has_next_page:false},messages});
  expect(md).toContain("# User\n\n<box gap={1}><text>Example</text></box>");
  expect(md).toContain("# ChatGPT\n\n<box data-markdown>\n\nExample\n\n</box>");
});

test("resolved sources, captured map names and unknown refs are not invented", () => {
  const metadata = { model_dil_v2: { appData: { opGenui: { componentResults: {
    c: { status:"resolved", state:{items:[{ref_id:"turn1search0",source_label:"Example",url:"https://example.com"}]}}
  }}}}, content_references:[{category:"map",matched_text:'genui{"map_widget_v2":{"points":[{"ref":"turn1business0"}]}}',data:{points:[{name:"Shop",address:"1 Main Street"}]}}]};
  expect(richToMarkdown('Claim. <Cite refs={["turn1search0","turn2search0"]}/>',metadata)).toBe('Claim. [Example](<https://example.com>), [Source reference unavailable]');
  expect(richToMarkdown('<MapWidgetV2 points={[{"ref":"turn1business0"}]}/>',metadata)).toContain("Shop — 1 Main Street");
});

test("leaves indented literal source untouched and keeps list continuation indentation", () => {
  expect(richToMarkdown('    <box gap={2}>literal</box>')).toBe('    <box gap={2}>literal</box>');
  expect(richToMarkdown('<list marker="number"><list-item>First\n\nSecond paragraph</list-item><list-item>Next</list-item></list>')).toContain('1. First\n   \n   Second paragraph\n2. Next');
});

test("retains only outer boundaries, with blank lines and no layout or executable attributes", () => {
  const raw = 'Before\n<box gap={2} onClick={x=>x}><card><title>Ready</title><text>Now</text></card></box>\nAfter';
  const wrapped = richToMarkdown(raw);
  expect(wrapped).toBe("Before\n\n<box data-markdown>\n\n**Ready**\n\nNow\n\n</box>\n\nAfter");
  expect(richToMarkdown(wrapped)).toBe(wrapped);
  expect(richToMarkdown(wrapped, {}, {wrappers:false})).toBe(richToMarkdown(raw, {}, {wrappers:false}));
  expect(richToMarkdown('<Chart content={{xKey:"x",series:[{dataKey:"y"}],data:[{x:"A",y:2}]}}/>')).toMatch(/^<chart data-markdown>\n\n\| x \| y \|[\s\S]*\n\n<\/chart>$/);
});

test("normalized wrappers preserve literal code, XML and Markdown without reinterpreting them", () => {
  const body = 'A draft.\n\n' + "~~~xml\n</writing-block>\n<box gap={1}>Example</box>\n~~~\n\n<box gap={1}>Literal</box>\n\nDone.";
  const wrapped = richToMarkdown("<WritingBlock>" + body + "</WritingBlock>");
  expect(richToMarkdown(wrapped)).toBe(wrapped);
  expect(richToMarkdown(wrapped, {}, {wrappers:false})).toBe(body);
  const code = "~~~html\n<box data-markdown>\n\nLiteral\n\n</box>\n~~~";
  expect(richToMarkdown(code, {}, {wrappers:false})).toBe(code);
});
