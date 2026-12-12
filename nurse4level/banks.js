export const banks = [
  {
    id: "basics",
    name: "护理三基",
    description: "护理基础知识与操作要点",
    manifest: "../nursing-practice/manifest.json",
    groups: [
      { name: "单选题", start: 1, end: 3868 },
      { name: "多选题", start: 3869, end: 4658 },
    ],
    topics: "./basics-topics.json",
    supplements: "./basics-supplements/",
    legacyEntry: "../nurse3test.html",
    previousProgress: "nurse-practice-v1",
  },
  {
    id: "intermediate",
    name: "中级护考",
    description: "基础知识、相关专业知识、专业知识、专业实践能力",
    manifest: "./intermediate/manifest.json",
    topics: "./intermediate/topics.json",
  },
];
