"""核对中级护考题目分片并重建清单、检索索引。"""

import hashlib
import json
import re
import unicodedata
from itertools import groupby
from pathlib import Path

ROOT = Path(__file__).with_name("intermediate")
CHUNK_SIZE = 16
SEARCH_BUCKETS = 8
SUBJECTS = ("基础知识", "相关专业知识", "专业知识", "专业实践能力")


def write_json(path, value):
    path.write_text(
        json.dumps(value, ensure_ascii=False, separators=(",", ":")) + "\n",
        encoding="utf-8",
    )


def keywords(text):
    normalized = unicodedata.normalize("NFKC", text).lower()
    compact = re.sub(r"\s", "", normalized)
    return set(compact) | {compact[i:i + 2] for i in range(len(compact) - 1)}


def bucket(term):
    key = 0
    for char in term:
        key = (key * 31 + ord(char)) & 0xFFFFFFFF
    return key % SEARCH_BUCKETS


def build_groups(questions):
    groups = []
    start = 1
    for (subject, chapter), chapter_items in groupby(
        questions, key=lambda question: (question["book"], question["chapter"])
    ):
        chapter_items = list(chapter_items)
        name = f"{subject} · {chapter}"
        groups.append({"name": name, "start": start, "end": start + len(chapter_items) - 1})
        for kind, kind_items in groupby(chapter_items, key=lambda question: question["type"]):
            end = start + sum(1 for _ in kind_items) - 1
            groups.append({"name": f"{name} · {kind}", "start": start, "end": end})
            start = end + 1
    if len({group["name"] for group in groups}) != len(groups):
        raise ValueError("同一科目的章节和题型应连续排布")
    return groups


def build():
    questions = []
    files = sorted(ROOT.glob("q*.json"), key=lambda path: int(path.stem[1:]))
    for offset, path in enumerate(files):
        batch = json.loads(path.read_text(encoding="utf-8"))
        if path.stem != f"q{offset}" or not 1 <= len(batch) <= CHUNK_SIZE:
            raise ValueError(f"{path.name} 分片编号或题数无效")
        if path != files[-1] and len(batch) != CHUNK_SIZE:
            raise ValueError(f"{path.name} 中间分片应有 {CHUNK_SIZE} 题")
        questions.extend(batch)

    books = []
    ids = []
    unique_ids = set()
    index = [{} for _ in range(SEARCH_BUCKETS)]
    uncertain = 0
    for position, question in enumerate(questions, 1):
        key = question["id"]
        confirmed = question["answer"]
        answer = confirmed or question.get("provisionalAnswer") or question.get("original_answer", "")
        options = question["options"]
        if key in unique_ids or not question["stem"].strip() or not options:
            raise ValueError(f"{key} 重复或题目不完整")
        if not answer or set(answer) - set(options) or answer != "".join(sorted(set(answer))):
            raise ValueError(f"{key} 的答案和选项不匹配")
        if not question["source"]["answerPage"] or not question["analysis"]["reason"]:
            raise ValueError(f"{key} 缺少原卷答案页或核对理由")
        if not books or books[-1]["name"] != question["book"]:
            books.append({"name": question["book"], "start": position})
        books[-1]["end"] = position
        ids.append(key)
        unique_ids.add(key)
        uncertain += not confirmed
        terms = set()
        for text in [question.get("case", ""), question["stem"], *options.values()]:
            terms.update(keywords(text))
        for term in sorted(terms):
            index[bucket(term)].setdefault(term, []).append(position)

    if tuple(book["name"] for book in books) != SUBJECTS:
        raise ValueError("题目应按四个考试科目的顺序排布")
    groups = build_groups(questions)
    shared = {
        key: list(items)
        for key, items in groupby(
            (q for q in questions if q.get("sharedOptions")),
            key=lambda q: q["sharedOptions"],
        )
    }
    for key, items in shared.items():
        if len(items) < 2 or any(q["options"] != items[0]["options"] for q in items):
            raise ValueError(f"{key} 的共用备选项不一致")
    for number, terms in enumerate(index):
        for term, positions in terms.items():
            terms[term] = [positions[0]] + [
                after - before for before, after in zip(positions, positions[1:])
            ]
        write_json(ROOT / f"s{number}.json", terms)

    write_json(ROOT / "manifest.json", {
        "total": len(questions),
        "size": CHUNK_SIZE,
        "base": ".",
        "version": hashlib.sha256(json.dumps(questions, ensure_ascii=False).encode()).hexdigest()[:12],
        "books": books,
        "groups": groups,
        "graded": len(questions),
        "uncertain": uncertain,
        "explained": len(questions),
        "ids": ids,
        "searchBuckets": SEARCH_BUCKETS,
    })


if __name__ == "__main__":
    build()
