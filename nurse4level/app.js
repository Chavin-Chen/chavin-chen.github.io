import { banks } from "./banks.js?v=3";
import { data, normalizeSearch as norm, searchBucket as bucket } from "./data.js?v=3";

const $ = (id) => document.getElementById(id);
const make = (tag, text = "", cls = "") =>
  Object.assign(document.createElement(tag), {
    textContent: text,
    className: cls,
  });
let m,
  q,
  revision = 0,
  dirRev = 0,
  draft = "",
  retry = false,
  page = 0,
  query = "",
  hits = [],
  candidates = [],
  scanned = 0;
const selectedBank = banks.find(
  (bank) => bank.id === new URLSearchParams(location.search).get("bank"),
);
const key = "nurse4level-v1:" + selectedBank?.id;
const questionPositions = new Map();
const state = {
  mode: "practice",
  pos: 1,
  wrongPos: 0,
  autoNext: false,
  scope: "",
  answers: {},
  read: {},
  wrong: {},
};
try {
  const saved = localStorage.getItem(key);
  const previous = !saved && selectedBank?.previousProgress;
  Object.assign(
    state,
    JSON.parse(saved ?? (previous ? localStorage.getItem(previous) : null)) || {},
  );
  if (previous) state.autoNext = false;
} catch {}
function save() {
  try {
    if (m.ids && state.wrongPos) state.wrongResume = recordKey(state.wrongPos);
    localStorage.setItem(key, JSON.stringify(state));
    $("saved").textContent = "进度已存于本机";
  } catch {
    $("saved").textContent = "浏览器无法保存进度";
  }
}
function bankData(filename) {
  const url = new URL(m.base + "/" + filename, new URL(selectedBank.manifest, location.href));
  if (m.version) url.searchParams.set("v", m.version);
  return data(url, { legacyPack: Boolean(selectedBank.previousProgress) });
}
async function item(id) {
  const chunk = Math.floor((id - 1) / m.size);
  const batch = await bankData("q" + chunk + ".json");
  const record = batch[(id - 1) % m.size];
  if (!record || (m.ids && record.id !== recordKey(id))) throw Error("分片与清单不一致");
  if (!selectedBank.supplements || !m.supplements.has(chunk)) return record;
  const extra = await data(selectedBank.supplements + "q" + chunk + ".json", { revalidate: true });
  return { ...record, ...extra[id] };
}
const recordKey = (id) => m.ids?.[id - 1] ?? String(id);
const positionOf = (key) => m.ids ? questionPositions.get(key) : Number(key);
const wrongIds = () =>
  Object.keys(state.wrong)
    .map(positionOf)
    .filter(Boolean)
    .sort((a, b) => a - b);
const current = () => (state.mode === "wrong" ? state.wrongPos : state.pos);
function answerFor(question) {
  if (question.answer) return question.answer;
  const reference = question.provisionalAnswer || question.original_answer || "";
  const letters = reference.replace(/[\s,，、./]/g, "").toUpperCase();
  return letters && [...letters].every((letter) => Object.hasOwn(question.options, letter))
    ? [...new Set(letters)].sort().join("")
    : "";
}
function adjacent(step) {
  const id = current();
  if (state.mode === "wrong") {
    const ids = wrongIds();
    return ids[ids.indexOf(id) + step];
  }
  const { start, end } = scope();
  const next = id + step;
  if (next >= start && next <= end) return next;
}
function book(id) {
  return m.books.find((b) => id >= b.start && id <= b.end);
}
function scope() {
  return m.scopes.get(state.scope) || { start: 1, end: m.total };
}
function setPosition(id) {
  state.pos = id;
  state.resume = recordKey(id);
}
function stats() {
  const studying = state.mode === "study",
    { start, end } = state.mode === "wrong" ? { start: 1, end: m.total } : scope(),
    limit = end - start + 1,
    n = Object.keys(studying ? state.read : state.answers).filter((key) => {
      const id = positionOf(key);
      return id >= start && id <= end;
    }).length;
  document.querySelector(".progress .small").textContent = studying
    ? "背题进度"
    : "做题进度";
  document.querySelector(".progressmeta span").textContent = studying
    ? "已浏览"
    : "已作答";
  $("done").textContent = n;
  $("total").textContent = "/ " + limit + " 题";
  $("bar").max = limit || 1;
  $("bar").value = n;
  $("percent").textContent = (limit ? Math.round((n * 100) / limit) : 0) + "%";
  $("wrongCount").textContent = wrongIds().length;
  for (const el of $("modes").children) {
    const active = el.dataset.mode === state.mode;
    el.classList.toggle("active", active);
    el.setAttribute("aria-pressed", active);
  }
  $("scopeLabel").textContent = "练习范围 · " + (scope().name || "全部");
}
function button(label, fn, cls = "") {
  const b = make("button", label, cls);
  b.onclick = fn;
  return b;
}
let advanceTimer;
async function load() {
  clearTimeout(advanceTimer);
  $("question").scrollTop = 0;
  const ticket = ++revision;
  retry = false;
  draft = "";
  q = null;
  stats();
  const ids = wrongIds();
  if (state.mode === "wrong" && !ids.includes(state.wrongPos))
    state.wrongPos = ids[0] || 0;
  const id = current();
  save();
  const wrap = $("question"),
    line = $("bookline");
  line.replaceChildren();
  wrap.replaceChildren();
  const inWrong = state.mode === "wrong",
    idx = inWrong ? ids.indexOf(id) : id - 1;
  $("prev").disabled = !adjacent(-1);
  $("next").disabled = !adjacent(1);
  if (!id) {
    line.textContent = "错题集";
    wrap.append(
      make("h2", "还没有错题", "empty"),
      make("p", "答错的题会自动收录在这里，可以随时回来重练。"),
    );
    return;
  }
  line.append(
    make("b", book(id).name),
    make(
      "span",
      inWrong
        ? "错题 " + (idx + 1) + " / " + ids.length
        : "第 " + id + " / " + m.total + " 题",
    ),
  );
  wrap.textContent = "正在载入题目…";
  try {
    const rec = await item(id);
    if (ticket !== revision) return;
    q = rec;
    if (state.mode === "study") {
      state.read[recordKey(id)] = 1;
      save();
      stats();
    }
    retry = inWrong;
    render();
  } catch {
    if (ticket === revision)
      wrap.replaceChildren(button("载入失败，点击重试", load));
  }
}
function studyText(value) {
  return (value || "")
    .replace(/原文选项跨题错位，已按共用备选项组[（(]原题\s*\d+[）)]复原。/g, "")
    .replace(/在原文中|根据 AARC 人工气道吸引指南，/g, "")
    .replace(/AARC 人工气道吸引指南建议/g, "")
    .replace(/WHO 将暴露按类别处理，/g, "按暴露类别处理。")
    .replace(/WHO 建议限制/g, "应限制")
    .replace(/题目未列所指 WHO 文献或年份/g, "题目未明确采用的分类标准及年份")
    .replace(/GINA 不推荐/g, "现行建议不采用")
    .replace(/CDC 列为标准预防/g, "适用标准预防")
    .replace(/相同题目的原文答案互相矛盾/g, "题目答案存在分歧")
    .replace(/原答案/g, "题中判断")
    .replace(/原文|原卷|原题/g, "本题")
    .replace(/[，,；;。\s]*(?:维持|继续)?(?:暂停|暂缓)判分[。\s]*/g, "。")
    .replace(/^。+/, "")
    .trim();
}

function uncertaintyNote(question) {
  for (const text of [question.uncertainty, question.note, question.analysis?.reason, question.explanation]) {
    const reason = studyText(text).match(/^[^。！？；]+/)?.[0];
    if (reason) return reason.length > 56 ? reason.slice(0, 55).replace(/[，、\s]+$/, "") + "…" : reason;
  }
  return "现有题设或选项不足以唯一确定答案";
}

function stemText(record) {
  return record.stem.replaceAll("［原文缺失］", "［信息缺失］");
}

function render() {
  const id = current(),
    wrap = $("question"),
    ans = answerFor(q),
    uncertain = !q.answer,
    study = state.mode === "study",
    prior = state.answers[recordKey(id)];
  const show = study || (!retry && !!prior),
    multi = q.section?.includes("多选") || ans.length > 1;
  wrap.replaceChildren();
  const meta = make("div", "", "qmeta");
  meta.append(
    make("span", q.type || (multi ? "多选题" : "单选题"), "tag"),
  );
  if (q.chapter) meta.append(make("span", q.chapter));
  wrap.append(meta);
  if (q.case) wrap.append(make("p", q.case, "case-material"));
  if (q.sharedOptions) wrap.append(make("p", "配伍题组 · 共用备选项", "muted"));
  wrap.append(make("h2", stemText(q), "stem"));
  const choices = make("div", "", "choices");
  wrap.append(choices);
  for (const [letter, label] of Object.entries(q.options)) {
    const live = !show,
      el = make(live ? "button" : "div", "", "choice");
    el.append(make("span", letter, "letter"), make("span", label));
    if (show && ans.includes(letter)) el.classList.add("right");
    if (show && ans && !study && prior?.includes(letter) && !ans.includes(letter))
      el.classList.add("bad");
    if (live) {
      if (multi) {
        el.classList.toggle("selected", draft.includes(letter));
        el.setAttribute("aria-pressed", draft.includes(letter));
      }
      el.onclick = () => {
        if (!multi) return submit(letter);
        draft = draft.includes(letter)
          ? draft.replace(letter, "")
          : [...draft, letter].sort().join("");
        render();
      };
    }
    choices.append(el);
  }
  if (!show && multi) {
    const b = button("提交所选答案", () => submit(draft), "primary");
    b.disabled = !draft;
    wrap.append(b);
  }
  if (show) {
    const f = make("div", "", "feedback");
    let title = !ans
      ? study ? "暂无参考答案" : "已记录你的选择"
      : study
        ? "参考答案 " + ans
        : prior === ans
          ? "回答正确 · " + ans
          : "回答有误 · 参考答案 " + ans;
    f.append(make("strong", title));
    if (show && !study && ans && prior !== ans)
      f.append(make("p", "你的选择 " + prior));
    const details = make("details");
    details.open = study || uncertain || prior !== ans;
    details.append(make("summary", "查看答案解析"));
    const warning = uncertain ? uncertaintyNote(q) : "";
    if (warning) details.append(make("p", "答案存疑 · " + warning, "answer-uncertainty"));
    const explanation = studyText(q.explanation);
    if (explanation && explanation.replace(/。$/, "") !== warning)
      details.append(make("p", explanation, "explanation-text"));
    if (!uncertain && !explanation && !q.analysis?.reason)
      details.append(
        make("p", "解析待补充。"),
      );
    if (q.analysis) {
      for (const [field, label] of [
        ["reason", "判断依据"],
        ["pitfall", "易混点"],
        ["transfer", "联想迁移"],
      ]) {
        const value = studyText(q.analysis[field]);
        if (value && value.replace(/。$/, "") !== warning) {
          details.append(make("h3", label), make("p", value));
        }
      }
    }
    const extraNote = studyText(q.note);
    if (
      !uncertain &&
      extraNote &&
      (!q.explanation || !q.note.startsWith(q.explanation)) &&
      (!q.explanation || !ans || !q.source_url)
    ) {
      details.append(make("p", extraNote));
    }
    if (q.topic) details.append(button("考点解析", () => openTopic(q.topic), "topic-link"));
    f.append(details);
    wrap.append(f);
    if (!study)
      wrap.append(
        button(
          "重新作答",
          () => {
            clearTimeout(advanceTimer);
            retry = true;
            draft = "";
            render();
          },
          "retry",
        ),
      );
    if (state.mode === "wrong" && prior === ans && !retry)
      wrap.append(
        button(
          "移出错题集",
          () => {
            delete state.wrong[recordKey(id)];
            load();
          },
          "retry",
        ),
      );
  }
}
function submit(value) {
  if (!q || !value) return;
  const id = current(), answer = answerFor(q);
  state.answers[recordKey(id)] = value;
  if (answer && value !== answer) state.wrong[recordKey(id)] = 1;
  retry = false;
  save();
  stats();
  render();
  if (value === answer && state.autoNext && adjacent(1)) {
    advanceTimer = setTimeout(() => move(1), 750);
  }
}
$("autoNext").onchange = () => {
  state.autoNext = $("autoNext").checked;
  clearTimeout(advanceTimer);
  save();
};
$("question").addEventListener("click", (e) => {
  if (e.target.closest("summary")) clearTimeout(advanceTimer);
});
function move(step) {
  const next = adjacent(step);
  if (!next) return;
  if (state.mode === "wrong") state.wrongPos = next;
  else setPosition(next);
  load();
  window.scrollTo(0, 0);
}
$("prev").onclick = () => move(-1);
$("next").onclick = () => move(1);
const titles = { practice: "做题模式", study: "背题模式", wrong: "错题集" };
function route() {
  if (!m) return;
  clearTimeout(advanceTimer);
  ++revision;
  ++dirRev;
  const mode = location.hash.slice(1);
  const inside = Object.hasOwn(titles, mode);
  $("home").hidden = inside;
  $("switchBank").hidden = inside;
  $("session").hidden = $("catalog").hidden = $("homeButton").hidden = !inside;
  $("modeTitle").textContent = inside ? selectedBank.name + " · " + titles[mode] : "练习室";
  if ($("drawer").open) $("drawer").close();
  if (inside) {
    state.mode = mode;
    $("autoLabel").hidden = mode === "study";
    $("autoNext").checked = state.autoNext;
    load();
  } else {
    stats();
    save();
  }
}
window.addEventListener("hashchange", route);
$("homeButton").onclick = () => {
  location.hash = "";
};
$("modes").onclick = (e) => {
  const mode = e.target.closest("button")?.dataset.mode;
  if (mode) location.hash = mode;
};
function jump(id, directoryGroup) {
  if (state.mode === "wrong" && !state.wrong[recordKey(id)]) state.mode = "practice";
  if (state.mode === "wrong") state.wrongPos = id;
  else {
    const { start, end } = scope();
    if (directoryGroup) state.scope = directoryGroup;
    else if (id < start || id > end) state.scope = book(id).name;
    setPosition(id);
  }
  $("drawer").close();
  if (location.hash.slice(1) !== state.mode) location.hash = state.mode;
  else load();
  window.scrollTo(0, 0);
}
function limits() {
  return m.scopes.get($("books").value) || { start: 1, end: m.total };
}
async function startDir(near = false) {
  const ticket = ++dirRev;
  page = 0;
  query = norm($("term").value);
  hits = [];
  scanned = 0;
  candidates = [];
  $("rows").replaceChildren();
  $("indexInfo").textContent = "正在查找…";
  $("indexPrev").disabled = $("indexNext").disabled = true;
  try {
    const { start, end } = limits();
    const prompt =
      start === 1 && end === m.total
        ? "搜索病例、题干、选项或总题号"
        : "搜索病例、题干、选项或本组序号";
    $("term").placeholder = prompt;
    $("term").setAttribute("aria-label", prompt);
    if (/^\d+$/.test(query)) {
      const id = Number(query) + start - 1;
      if (id >= start && id <= end) hits = [id];
    } else if (query) {
      const chars = Array.from(query),
        grams =
          chars.length === 1
            ? chars
            : [...new Set(chars.slice(1).map((c, i) => chars[i] + c))];
      // 分段选取检索词，限制极长输入造成的索引请求数。
      const selected =
        grams.length <= 6
          ? grams
          : Array.from(
              { length: 6 },
              (_, i) => grams[Math.round((i * (grams.length - 1)) / 5)],
            );
      let matching = null;
      for (const gram of selected) {
        const d = await bankData("s" + (bucket(gram) % (m.searchBuckets ?? 128)) + ".json");
        if (ticket !== dirRev) return;
        let id = 0;
        const ids = (d[gram] || [])
          .map((delta) => (id += delta))
          .filter((n) => n >= start && n <= end);
        if (matching === null) matching = ids;
        else {
          const wanted = new Set(ids);
          matching = matching.filter((n) => wanted.has(n));
        }
        if (!matching.length) break;
      }
      candidates = matching || [];
    } else {
      hits = Array.from({ length: end - start + 1 }, (_, i) => start + i);
      if (near && current() >= start && current() <= end)
        page = Math.floor((current() - start) / 10);
    }
    await list(ticket);
  } catch {
    if (ticket === dirRev)
      $("rows").replaceChildren(button("目录载入失败，重试", () => startDir()));
  }
}
async function list(ticket) {
  const end = (page + 1) * 10;
  $("indexPrev").disabled = $("indexNext").disabled = true;
  while (hits.length <= end && scanned < candidates.length) {
    const id = candidates[scanned++],
      rec = await item(id);
    if (ticket !== dirRev) return;
    if (
      [rec.case || "", rec.stem, ...Object.values(rec.options)].some((t) =>
        norm(t).includes(query),
      )
    )
      hits.push(id);
  }
  const visible = hits.slice(end - 10, end);
  const records = await Promise.all(visible.map(item));
  if (ticket !== dirRev) return;
  $("indexInfo").textContent = visible.length
    ? "第 " +
      (end - 9) +
      "–" +
      (end - 10 + visible.length) +
      " 项" +
      (scanned === candidates.length ? " / 共 " + hits.length + " 项" : "")
    : "未找到匹配题目";
  $("rows").replaceChildren();
  records.forEach((rec, i) => {
    const id = visible[i],
      key = recordKey(id),
      b = button("", () => jump(id, $("books").value), "row");
    b.append(
      make("b", "#" + id),
      make("span", stemText(rec)),
      make(
        "em",
        state.wrong[key]
          ? "错题"
          : state.answers[key]
            ? "已答"
            : state.read[key]
              ? "已背"
              : "",
      ),
    );
    $("rows").append(b);
  });
  $("indexPrev").disabled = !page;
  $("indexNext").disabled = hits.length <= end && scanned === candidates.length;
}
async function dirPage(delta) {
  page += delta;
  const ticket = ++dirRev;
  try {
    await list(ticket);
  } catch {
    if (ticket === dirRev)
      $("rows").replaceChildren(button("载入失败，重试", () => dirPage(0)));
  }
}
$("indexPrev").onclick = () => dirPage(-1);
$("indexNext").onclick = () => dirPage(1);
$("catalog").onclick = () => {
  if (!m) return;
  clearTimeout(advanceTimer);
  $("term").value = "";
  $("books").value = state.scope;
  $("drawer").showModal();
  startDir(true);
};
$("close").onclick = () => $("drawer").close();
$("search").onsubmit = (e) => {
  e.preventDefault();
  startDir();
};
$("books").onchange = () => startDir();

function chooseScope(entry) {
  state.scope = entry?.name ?? "";
  setPosition(entry?.start ?? 1);
  location.hash = "practice";
}

function renderBooks() {
  $("bookCards").replaceChildren();
  if (!selectedBank.groups) {
    const all = button("", () => chooseScope(), "book-card");
    all.append(make("strong", "全部题目"), make("span", m.total + " 题"));
    $("bookCards").append(all);
  }
  for (const entry of m.books) {
    const card = button("", () => chooseScope(entry), "book-card");
    card.append(
      make("strong", entry.name),
      make("span", entry.end - entry.start + 1 + " 题"),
    );
    $("bookCards").append(card);
  }
}

function renderGroups() {
  const chapters = m.groups || [];
  $("books").replaceChildren(
    new Option("全部题目", ""),
    ...Array.from(m.scopes.keys(), (name) => new Option(name, name)),
  );
  $("chapterForm").hidden = !chapters.length;
  $("chapterPicker").replaceChildren(
    new Option("选择章节或题型", ""),
    ...chapters.map(({ name }) => new Option(name, name)),
  );
  $("chapterPicker").value = chapters.some(({ name }) => name === state.scope) ? state.scope : "";
}
$("chapterForm").onsubmit = (event) => {
  event.preventDefault();
  const group = m.scopes.get($("chapterPicker").value);
  if (group) chooseScope(group);
};

let topicRevision = 0;
async function openTopic(id) {
  clearTimeout(advanceTimer);
  const dialog = $("topicDrawer");
  const ticket = ++topicRevision;
  const content = $("topicContent");
  $("activeTopic").textContent = "知识专题";
  content.textContent = "正在载入…";
  if (!dialog.open) dialog.showModal();
  try {
    const topics = await data(selectedBank.topics);
    if (ticket !== topicRevision || !dialog.open) return;
    const topic = topics[id];
    if (!topic) throw Error("找不到知识专题");
    $("activeTopic").textContent = topic.title;
    content.replaceChildren();
    for (const section of topic.sections) {
      content.append(make("h3", section.title), make("p", section.text));
    }
    const related = (topic.related || []).map(positionOf).filter((position) => book(position));
    if (related.length) {
      content.append(make("h3", "同考点练习"));
      const links = make("div", "", "topic-questions");
      for (const position of related) {
        links.append(button("第 " + position + " 题", () => {
          dialog.close();
          jump(position);
        }));
      }
      content.append(links);
    }
    const sources = make("div", "", "topic-sources");
    for (const source of topic.sources || []) {
      if (!/^https?:\/\//.test(source.url)) continue;
      const link = make("a", source.label || source.title);
      link.title = source.title;
      link.href = source.url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      sources.append(link);
    }
    if (sources.childElementCount) content.append(sources);
  } catch {
    if (ticket === topicRevision && dialog.open) {
      content.replaceChildren(button("专题载入失败，点击重试", () => openTopic(id)));
    }
  }
}
$("closeTopic").onclick = () => $("topicDrawer").close();

function renderTopics() {
  const topics = Object.entries(m.topics);
  if (!topics.length) return;
  $("topicPanel").hidden = false;
  $("topicCards").replaceChildren(...topics.map(([id, { title }]) =>
    button(title, () => openTopic(id), "book-card"),
  ));
}

function renderBanks() {
  for (const bank of banks) {
    const card = make("a", "", "bank-card");
    card.href = "?bank=" + bank.id;
    const title = make("h2", bank.name);
    const arrow = make("span", "→", "bank-arrow");
    arrow.setAttribute("aria-hidden", "true");
    card.append(title, make("p", bank.description), arrow);
    $("bankCards").append(card);
  }
}

async function init() {
  try {
    const revalidate = { revalidate: true };
    const attachments = { ...revalidate, optional: Boolean(selectedBank.legacyEntry) };
    const [manifest, supplements, topics] = await Promise.all([
      data(selectedBank.manifest, revalidate),
      selectedBank.supplements ? data(selectedBank.supplements + "manifest.json", attachments) : null,
      selectedBank.topics ? data(selectedBank.topics, attachments) : {},
    ]);
    if (selectedBank.legacyEntry && (!supplements || !topics)) {
      location.replace(selectedBank.legacyEntry);
      return;
    }
    m = manifest;
    if (selectedBank.groups) m.books = selectedBank.groups;
    m.scopes = new Map([...m.books, ...(m.groups || [])].map((group) => [group.name, group]));
    m.supplements = new Set(supplements?.chunks);
    m.topics = topics;
    questionPositions.clear();
    m.ids?.forEach((id, index) => questionPositions.set(id, index + 1));
    for (const entries of [state.answers, state.wrong, state.read]) {
      for (const key of Object.keys(entries)) {
        const id = positionOf(key);
        if (!book(id)) delete entries[key];
      }
    }
    if (!m.scopes.has(state.scope)) state.scope = "";
    const position = state.resume ? positionOf(state.resume) : state.pos;
    const { start, end } = scope();
    setPosition(position >= start && position <= end ? position : start);
    if (m.ids) state.wrongPos = positionOf(state.wrongResume) || 0;
    $("coverage").textContent = "已收录 " + m.total + " 题";
    $("practicePanel").hidden = false;
    $("homeError").replaceChildren();
    renderBooks();
    renderGroups();
    renderTopics();
    route();
  } catch {
    m = null;
    $("coverage").textContent = "";
    $("homeError").replaceChildren(button("题库载入失败，点击重试", init));
  }
}

if (selectedBank) {
  $("chooseBank").hidden = true;
  $("home").hidden = $("switchBank").hidden = false;
  $("bankTitle").textContent = selectedBank.name;
  $("coverage").textContent = "正在载入题库…";
  document.title = selectedBank.name + " · 护理刷题工作台";
  init();
} else {
  renderBanks();
}
