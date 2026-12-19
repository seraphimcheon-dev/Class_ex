// IndexedDB wrapper for 반짝 학급방
// Stores assignments, submissions (with Blob files), materials (with Blob files), announcements, and notifications.

const DB_NAME = "ClassroomHubDB";
const DB_VERSION = 10;

const STORES = {
  ASSIGNMENTS: "assignments",
  SUBMISSIONS: "submissions",
  MATERIALS: "materials",
  ANNOUNCEMENTS: "announcements",
  NOTIFICATIONS: "notifications",
  COMMENTS: "comments",
  ACCOUNTS: "accounts",
  DISCUSSIONS: "discussions",
  DISCUSSION_MESSAGES: "discussionMessages",
  GROUPS: "groups",
  GROUP_MESSAGES: "groupMessages",
  BOARD_POSTS: "boardPosts",
  ALBUM: "album",
  CLASSES: "classes",
  UNIT_TESTS: "unitTests",
  UNIT_TEST_SUBMISSIONS: "unitTestSubmissions",
  META: "meta"
};

function openDB(forceVersion = DB_VERSION) {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, forceVersion);

    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains(STORES.ASSIGNMENTS)) {
        db.createObjectStore(STORES.ASSIGNMENTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.SUBMISSIONS)) {
        const subStore = db.createObjectStore(STORES.SUBMISSIONS, { keyPath: "id" });
        subStore.createIndex("assignmentId", "assignmentId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.MATERIALS)) {
        db.createObjectStore(STORES.MATERIALS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.ANNOUNCEMENTS)) {
        db.createObjectStore(STORES.ANNOUNCEMENTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.NOTIFICATIONS)) {
        db.createObjectStore(STORES.NOTIFICATIONS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.COMMENTS)) {
        const commentStore = db.createObjectStore(STORES.COMMENTS, { keyPath: "id" });
        commentStore.createIndex("targetKey", "targetKey", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.ACCOUNTS)) {
        const accStore = db.createObjectStore(STORES.ACCOUNTS, { keyPath: "id" });
        accStore.createIndex("username", "username", { unique: true });
      }
      if (!db.objectStoreNames.contains(STORES.DISCUSSIONS)) {
        db.createObjectStore(STORES.DISCUSSIONS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.DISCUSSION_MESSAGES)) {
        const dmStore = db.createObjectStore(STORES.DISCUSSION_MESSAGES, { keyPath: "id" });
        dmStore.createIndex("discussionId", "discussionId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.GROUPS)) {
        db.createObjectStore(STORES.GROUPS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.GROUP_MESSAGES)) {
        const gmStore = db.createObjectStore(STORES.GROUP_MESSAGES, { keyPath: "id" });
        gmStore.createIndex("groupId", "groupId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.BOARD_POSTS)) {
        db.createObjectStore(STORES.BOARD_POSTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.ALBUM)) {
        db.createObjectStore(STORES.ALBUM, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.CLASSES)) {
        db.createObjectStore(STORES.CLASSES, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.UNIT_TESTS)) {
        db.createObjectStore(STORES.UNIT_TESTS, { keyPath: "id" });
      }
      if (!db.objectStoreNames.contains(STORES.UNIT_TEST_SUBMISSIONS)) {
        const utsStore = db.createObjectStore(STORES.UNIT_TEST_SUBMISSIONS, { keyPath: "id" });
        utsStore.createIndex("unitTestId", "unitTestId", { unique: false });
      }
      if (!db.objectStoreNames.contains(STORES.META)) {
        db.createObjectStore(STORES.META, { keyPath: "key" });
      }
    };

    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => {
        db.close();
      };
      const missing = Object.values(STORES).some((s) => !db.objectStoreNames.contains(s));
      if (missing) {
        const nextVer = db.version + 1;
        db.close();
        openDB(nextVer).then(resolve, reject);
        return;
      }
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    req.onblocked = () => {
      reject(new Error("다른 브라우저 탭에서 학급방이 열려 있어 데이터베이스 업그레이드가 대기 중입니다. 다른 탭을 닫고 새로고침해 주세요."));
    };
  });
}

async function dbGetAll(storeName) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const req = store.getAll();
    req.onsuccess = () => resolve(req.result || []);
    req.onerror = () => reject(req.error);
  });
}

async function dbGet(storeName, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readonly");
    const store = tx.objectStore(storeName);
    const req = store.get(key);
    req.onsuccess = () => resolve(req.result || null);
    req.onerror = () => reject(req.error);
  });
}

async function dbPut(storeName, item) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const req = store.put(item);
    req.onsuccess = () => resolve(item);
    req.onerror = () => reject(req.error);
  });
}

async function dbDelete(storeName, key) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(storeName, "readwrite");
    const store = tx.objectStore(storeName);
    const req = store.delete(key);
    req.onsuccess = () => resolve();
    req.onerror = () => reject(req.error);
  });
}

function uid(prefix = "id") {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
}

async function seedInitialDataIfNeeded() {
  const seeded = await dbGet(STORES.META, "seeded_v1");
  if (seeded) return;

  const today = new Date();
  const addDays = (d) => {
    const dt = new Date(today);
    dt.setDate(dt.getDate() + d);
    return dt.toISOString().slice(0, 10);
  };

  const sampleAssignments = [
    {
      id: uid("assign"),
      title: "내가 좋아하는 책 소개 영상 찍기",
      subject: "국어",
      dueDate: addDays(3),
      allowedTypes: ["video", "image", "pdf"],
      description: "재미있게 읽은 책을 1분~5분 이내의 짧은 영상으로 소개해 주세요. (최대 10분 이하 영상, 사진이나 PDF 독후감도 가능해요)",
      createdAt: Date.now() - 86400000 * 2
    },
    {
      id: uid("assign"),
      title: "우리 동네 봄/겨울 풍경 사진 찍기",
      subject: "과학",
      dueDate: addDays(5),
      allowedTypes: ["image", "pdf"],
      description: "주변에서 볼 수 있는 자연이나 식물의 모습을 사진으로 찍고 한 줄 설명을 적어 제출해요.",
      createdAt: Date.now() - 86400000
    },
    {
      id: uid("assign"),
      title: "분수의 덧셈 연습장 풀기",
      subject: "수학",
      dueDate: addDays(1),
      allowedTypes: ["image", "pdf"],
      description: "수학 익힘책 32~33쪽을 푼 뒤 사진이나 PDF 스캔본으로 올려주세요.",
      createdAt: Date.now() - 3600000 * 10
    }
  ];

  for (const a of sampleAssignments) {
    await dbPut(STORES.ASSIGNMENTS, a);
  }

  const sampleAnnouncements = [
    {
      id: uid("ann"),
      title: "반짝 학급방에 오신 것을 환영해요!",
      priority: "important",
      author: "담임 선생님",
      body: "이제 이곳에서 과제(10분 이하 영상, 사진, PDF)를 제출하고 학습 자료와 알림장을 확인할 수 있어요.\n오른쪽 위에서 학생/선생님 모드를 전환해 기능을 체험해 보세요!",
      createdAt: Date.now() - 3600000 * 5
    },
    {
      id: uid("ann"),
      title: "이번 주 금요일 준비물 안내",
      priority: "normal",
      author: "담임 선생님",
      body: "금요일 미술 시간에는 색연필, 가위, 풀을 꼭 챙겨와 주세요.",
      createdAt: Date.now() - 3600000 * 2
    }
  ];

  for (const ann of sampleAnnouncements) {
    await dbPut(STORES.ANNOUNCEMENTS, ann);
  }

  const sampleNotifs = [
    {
      id: uid("notif"),
      title: "📢 새 중요 알림장",
      body: "반짝 학급방에 오신 것을 환영해요!",
      targetTab: "announcements",
      read: false,
      createdAt: Date.now() - 3600000 * 5
    },
    {
      id: uid("notif"),
      title: "⏰ 내일 마감 과제",
      body: "'분수의 덧셈 연습장 풀기' 과제 마감이 내일이에요.",
      targetTab: "assignments",
      read: false,
      createdAt: Date.now() - 3600000
    }
  ];

  for (const n of sampleNotifs) {
    await dbPut(STORES.NOTIFICATIONS, n);
  }

  await dbPut(STORES.META, { key: "seeded_v1", value: true });
}

const DEFAULT_STUDENT_ROSTER = [
  "권나원", "김서현", "노은찬", "박유찬", "백현준",
  "서준우", "서현서", "신주아", "안시연", "양하영",
  "오연서", "오예준", "이민섭", "이성민", "이예진",
  "이주원", "이진원", "장선웅", "전형진", "정우제"
];

function buildDefaultStudentAccounts() {
  return DEFAULT_STUDENT_ROSTER.map((name, idx) => {
    const num = idx < 3 ? idx + 1 : idx + 2; // 4번 제외 (1~3, 5~21)
    return {
      id: `acc_stu_${num}`,
      username: `student${num}`,
      password: "1234",
      name,
      studentNumber: num,
      role: "student",
      createdAt: Date.now() + idx
    };
  });
}

async function seedDefaultAccountsIfNeeded() {
  const existing = await dbGetAll(STORES.ACCOUNTS);
  if (existing.length > 0) return;

  const defaults = [
    { id: "acc_teacher", username: "teacher", password: "1234", name: "담임 선생님", role: "teacher", createdAt: Date.now() },
    ...buildDefaultStudentAccounts()
  ];

  for (const acc of defaults) {
    await dbPut(STORES.ACCOUNTS, acc);
  }
}

async function seedDefaultDiscussionsIfNeeded() {
  const existing = await dbGetAll(STORES.DISCUSSIONS);
  if (existing.length > 0) return;

  const sampleRoom = {
    id: "disc_sample_1",
    title: "초등학생의 스마트폰 사용, 어떻게 생각하나요?",
    mode: "debate", // "debate" | "free"
    description: "찬성 또는 반대 입장을 선택하고, 그 이유를 친구들과 예의를 지켜 이야기해 봅시다!",
    creator: "담임 선생님",
    isOpen: true,
    createdAt: Date.now() - 3600000
  };
  await dbPut(STORES.DISCUSSIONS, sampleRoom);

  const sampleMessages = [
    {
      id: "dmsg_1",
      discussionId: "disc_sample_1",
      author: "담임 선생님",
      authorRole: "teacher",
      stance: "free",
      text: "토론방이 열렸어요! 자신의 생각과 근거를 한 가지 이상 꼭 적어주세요.",
      fileBlob: null,
      fileName: "",
      fileSize: 0,
      category: "",
      duration: null,
      createdAt: Date.now() - 3500000
    }
  ];
  for (const m of sampleMessages) {
    await dbPut(STORES.DISCUSSION_MESSAGES, m);
  }
}

async function seedDefaultGroupsIfNeeded() {
  const existing = await dbGetAll(STORES.GROUPS);
  if (existing.length > 0) return;

  const sampleGroups = [
    {
      id: "grp_1",
      name: "1모둠 (해바라기)",
      topic: "과학 발표 자료 역할 나누기",
      members: ["권나원", "김서현"],
      memo: "발표 자료 조사: 나원 / 그림 및 PPT 정리: 서현",
      createdAt: Date.now() - 3600000 * 2
    },
    {
      id: "grp_2",
      name: "2모둠 (푸른별)",
      topic: "모둠 독서 신문 만들기 회의",
      members: ["노은찬", "박유찬", "백현준"],
      memo: "이번 주 금요일까지 각자 읽은 책 한 줄 평 모으기",
      createdAt: Date.now() - 3600000
    }
  ];

  for (const g of sampleGroups) {
    await dbPut(STORES.GROUPS, g);
  }

  await dbPut(STORES.GROUP_MESSAGES, {
    id: "gmsg_1",
    groupId: "grp_1",
    author: "담임 선생님",
    authorRole: "teacher",
    text: "1모둠 친구들, 이곳에서 과학 발표 역할을 자유롭게 의논해 보세요!",
    fileBlob: null,
    fileName: "",
    fileSize: 0,
    category: "",
    duration: null,
    createdAt: Date.now() - 3500000
  });
}

async function seedDefaultBoardPostsIfNeeded() {
  const existing = await dbGetAll(STORES.BOARD_POSTS);
  if (existing.length > 0) return;

  await dbPut(STORES.BOARD_POSTS, {
    id: "bpost_1",
    title: "1모둠 과학 발표 활동 계획서",
    groupName: "1모둠 (해바라기)",
    author: "권나원",
    authorRole: "student",
    mentions: ["권나원", "김서현"],
    body: "1. 일시: 이번 주 목요일 점심시간\n2. 장소: 과학실 앞 모둠 책상\n3. 준비물: 색지, 싸인펜, 조사한 자료\n@김서현 친구는 발표 그림 자료를 가져와 주세요!",
    fileBlob: null,
    fileName: "",
    fileSize: 0,
    category: "",
    duration: null,
    createdAt: Date.now() - 1800000
  });
}

const DEFAULT_CLASS_ID = "cls_2026";

async function seedDefaultClassesIfNeeded() {
  const existing = await dbGetAll(STORES.CLASSES);
  if (existing.length > 0) return;

  await dbPut(STORES.CLASSES, {
    id: DEFAULT_CLASS_ID,
    year: 2026,
    name: "2026학년도 우리반",
    isArchived: false,
    createdAt: Date.now()
  });
}
